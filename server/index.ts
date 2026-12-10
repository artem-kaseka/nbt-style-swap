import { existsSync, readFileSync, statSync } from 'node:fs';
import {
  createServer,
  type IncomingMessage,
  type ServerResponse,
} from 'node:http';
import { extname, join, normalize, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { extractDominantPalette } from '../src/neon/antiPalette.ts';
import { planDeskLevelFromVision, planStyleFromPitch } from '../src/neon/planner.ts';
import { resolveStyleAlias } from '../src/neon/presets.ts';
import type { DeskVisionInput } from '../src/neon/types.ts';
import { cutoutSingleSprite, cutoutSpriteSheet } from '../src/pipeline/cutout.ts';
import { StyleSwapPipeline } from '../src/pipeline/orchestrator.ts';
import type {
  CutoutOptions,
  Nb3ProviderAdapter,
  PipelineProgressEvent,
  StyleSwapRequest,
} from '../src/pipeline/types.ts';
import { DiskCacheStore } from './cacheStore.ts';
import { decodeDataUrlBytes, decodeImageBytesAsRgba } from './imageIo.ts';
import { encodePng } from './pngCodec.ts';

const MIME_TYPES: Readonly<Record<string, string>> = {
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.txt': 'text/plain; charset=utf-8',
};

export interface PipelineServerOptions {
  projectRoot?: string;
  port?: number;
  host?: string;
  /** Defaults to true while HOLD is active; flips false only after explicit NB3 clearance */
  nb3HoldActive?: boolean;
  nb3Provider?: Nb3ProviderAdapter;
}

function readJsonBody<T>(req: IncomingMessage): Promise<T> {
  return new Promise((resolveBody, rejectBody) => {
    const chunks: Buffer[] = [];
    let total = 0;
    const MAX_BYTES = 20 * 1024 * 1024; // 20 MB image upload ceiling

    req.on('data', (chunk: Buffer) => {
      total += chunk.length;
      if (total > MAX_BYTES) {
        rejectBody(new Error('Request body exceeds 20 MB limit'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        const raw = Buffer.concat(chunks).toString('utf8').trim();
        resolveBody((raw ? JSON.parse(raw) : {}) as T);
      } catch (err) {
        rejectBody(err);
      }
    });
    req.on('error', rejectBody);
  });
}

function sendJson(res: ServerResponse, status: number, payload: unknown): void {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Accept',
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

/**
 * Connect/Vite-compatible middleware handling `/api/*` and `/assets/*`.
 * Can be mounted directly into Vite's dev server on port 5415 OR run standalone
 * via `startPipelineServer()` on port 5416.
 */
export function createPipelineMiddleware(options: PipelineServerOptions = {}) {
  const projectRoot = resolve(
    options.projectRoot ?? join(fileURLToPath(new URL('..', import.meta.url))),
  );
  const assetsDir = join(projectRoot, 'assets');
  const artDir = join(projectRoot, 'art');
  const cacheStore = new DiskCacheStore(join(assetsDir, 'cache'));
  const nb3HoldActive = options.nb3HoldActive ?? true;

  const pipeline = new StyleSwapPipeline({
    nb3HoldActive,
    nb3Provider: options.nb3Provider,
    cache: cacheStore,
    publicBaseUrl: '/assets',
    diskBaseDir: 'assets',
  });

  return async function pipelineMiddleware(
    req: IncomingMessage,
    res: ServerResponse,
    next?: () => void,
  ): Promise<void> {
    const method = req.method ?? 'GET';
    const urlObj = new URL(req.url ?? '/', 'http://127.0.0.1');
    const pathname = urlObj.pathname;

    if (method === 'OPTIONS' && pathname.startsWith('/api/')) {
      res.writeHead(204, {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type, Accept',
      });
      res.end();
      return;
    }

    try {
      // GET /api/health
      if (method === 'GET' && pathname === '/api/health') {
        const stylesIndexPath = join(assetsDir, 'styles', 'index.json');
        let stylesCount = 0;
        if (existsSync(stylesIndexPath)) {
          const parsed = JSON.parse(readFileSync(stylesIndexPath, 'utf8')) as {
            styles?: unknown[];
          };
          stylesCount = parsed.styles?.length ?? 0;
        }
        const cacheStats = cacheStore.getStats();
        sendJson(res, 200, {
          ok: true,
          service: 'nbt-style-swap-pipeline',
          holdActive: nb3HoldActive,
          nb3HoldActive,
          cacheEntries: cacheStats.entryCount,
          cache: cacheStats,
          stylesCount,
          port: options.port ?? Number(process.env.PIPELINE_PORT ?? 5416),
        });
        return;
      }

      // GET /api/styles
      if (method === 'GET' && pathname === '/api/styles') {
        const p = join(assetsDir, 'styles', 'index.json');
        if (!existsSync(p)) {
          sendJson(res, 404, { error: 'styles/index.json not generated yet' });
          return;
        }
        sendJson(res, 200, JSON.parse(readFileSync(p, 'utf8')));
        return;
      }

      // GET /api/manifest
      if (method === 'GET' && pathname === '/api/manifest') {
        const p = join(artDir, 'asset-manifest.json');
        if (!existsSync(p)) {
          sendJson(res, 404, { error: 'art/asset-manifest.json not generated yet' });
          return;
        }
        sendJson(res, 200, JSON.parse(readFileSync(p, 'utf8')));
        return;
      }

      // GET /api/cache
      if (method === 'GET' && pathname === '/api/cache') {
        sendJson(res, 200, cacheStore.rebuildIndex());
        return;
      }

      // POST /api/neon/plan
      if (method === 'POST' && pathname === '/api/neon/plan') {
        const body = await readJsonBody<{
          pitch?: string;
          styleIdHint?: string;
          referenceName?: string;
          referenceDataUrl?: string;
          referencePaletteHexes?: string[];
          mode?: 'platformer' | 'desk';
          deskVision?: DeskVisionInput;
        }>(req);

        let referenceSample:
          | { width: number; height: number; data: Uint8ClampedArray }
          | undefined;
        if (body.referenceDataUrl) {
          const bytes = decodeDataUrlBytes(body.referenceDataUrl);
          if (bytes) {
            referenceSample = decodeImageBytesAsRgba(bytes);
          }
        }

        const plan = await planStyleFromPitch({
          pitch: body.pitch ?? '',
          styleIdHint: body.styleIdHint,
          referenceName: body.referenceName,
          referenceSample,
          referencePaletteHexes: body.referencePaletteHexes,
          mode: body.mode ?? 'platformer',
        });

        if (body.deskVision) {
          plan.level = planDeskLevelFromVision(body.deskVision);
        }

        sendJson(res, 200, plan);
        return;
      }

      // POST /api/style-swap (supports progressive SSE or JSON response)
      if (method === 'POST' && pathname === '/api/style-swap') {
        const rawBody = await readJsonBody<
          StyleSwapRequest & { fileName?: string; imageDataUrl?: string }
        >(req);
        const body: StyleSwapRequest = {
          ...rawBody,
          referenceName: rawBody.referenceName ?? rawBody.fileName,
          referenceDataUrl: rawBody.referenceDataUrl ?? rawBody.imageDataUrl,
        };

        // Extract dominant palette from uploaded reference image data URL when present
        if (body.referenceDataUrl && !body.referencePaletteHexes?.length) {
          try {
            const bytes = decodeDataUrlBytes(body.referenceDataUrl);
            if (bytes) {
              const rgba = decodeImageBytesAsRgba(bytes);
              body.referencePaletteHexes = extractDominantPalette(
                rgba.data,
                rgba.width,
                rgba.height,
                5,
              );
            }
          } catch {
            // Keep graceful default palette extraction if image bytes are invalid
          }
        }

        const wantsSse = (req.headers.accept ?? '').includes('text/event-stream');

        if (wantsSse) {
          res.writeHead(200, {
            'Content-Type': 'text/event-stream; charset=utf-8',
            'Cache-Control': 'no-cache',
            Connection: 'keep-alive',
            'Access-Control-Allow-Origin': '*',
          });
          await pipeline.run(body, (event: PipelineProgressEvent) => {
            res.write(`data: ${JSON.stringify(event)}\n\n`);
          });
          res.end();
          return;
        }

        const events: PipelineProgressEvent[] = [];
        const result = await pipeline.run(body, (ev) => events.push(ev));
        sendJson(res, 200, {
          pack: result.pack,
          cacheKeys: result.cacheKeys,
          stageTimings: result.stageTimings,
          cacheHit: result.cacheHit,
          events,
        });
        return;
      }

      // POST /api/cutout (LAB flood-fill + erosion + spill suppression + die-cut sticker border)
      if (method === 'POST' && pathname === '/api/cutout') {
        const body = await readJsonBody<{
          imageDataUrl: string;
          mode?: 'sheet' | 'single';
          options: CutoutOptions;
        }>(req);

        const bytes = decodeDataUrlBytes(body.imageDataUrl ?? '');
        if (!bytes) {
          sendJson(res, 400, { error: 'Missing or invalid imageDataUrl' });
          return;
        }

        const rgba = decodeImageBytesAsRgba(bytes);
        if (body.mode === 'single') {
          const cut = cutoutSingleSprite(rgba, body.options);
          const png = encodePng(cut.image);
          sendJson(res, 200, {
            pngDataUrl: `data:image/png;base64,${Buffer.from(png).toString('base64')}`,
            calibratedMatteHex: cut.calibratedMatteHex,
            bounds: cut.bounds,
            removedMattePixels: cut.removedMattePixels,
            despilledPixels: cut.despilledPixels,
            elapsedMs: cut.elapsedMs,
          });
          return;
        }

        const cutSheet = cutoutSpriteSheet(rgba, body.options);
        const png = encodePng(cutSheet.keyedSheet);
        sendJson(res, 200, {
          pngDataUrl: `data:image/png;base64,${Buffer.from(png).toString('base64')}`,
          calibratedMatteHex: cutSheet.calibratedMatteHex,
          totalElapsedMs: cutSheet.totalElapsedMs,
          spriteBounds: Object.fromEntries(
            Object.entries(cutSheet.sprites).map(([id, s]) => [id, s.bounds]),
          ),
        });
        return;
      }

      // GET /assets/* static serving (safe path traversal guard + style alias resolution)
      if (method === 'GET' && pathname.startsWith('/assets/')) {
        let decodedRel = pathname.slice('/assets/'.length);
        try {
          decodedRel = decodeURIComponent(decodedRel);
        } catch {
          // Keep raw path segment if URI component is malformed
        }
        let rel = normalize(decodedRel).replace(/^(\.\.[/\\])+/, '');
        let fullPath = resolve(assetsDir, rel);
        if (!existsSync(fullPath)) {
          const styleMatch = /^styles\/([^/]+)\/(.+)$/.exec(rel);
          if (styleMatch) {
            const canonical = resolveStyleAlias(styleMatch[1]);
            if (canonical !== styleMatch[1]) {
              rel = `styles/${canonical}/${styleMatch[2]}`;
              fullPath = resolve(assetsDir, rel);
            }
          }
        }
        if (
          !fullPath.startsWith(assetsDir) ||
          !existsSync(fullPath) ||
          !statSync(fullPath).isFile()
        ) {
          if (next) {
            next();
            return;
          }
          sendJson(res, 404, { error: 'Asset not found' });
          return;
        }
        const ext = extname(fullPath).toLowerCase();
        const content = readFileSync(fullPath);
        res.writeHead(200, {
          'Content-Type': MIME_TYPES[ext] ?? 'application/octet-stream',
          'Access-Control-Allow-Origin': '*',
          'Cache-Control': ext === '.json' ? 'no-cache' : 'public, max-age=3600',
        });
        res.end(content);
        return;
      }

      if (next) {
        next();
        return;
      }
      sendJson(res, 404, { error: `Unknown route: ${method} ${pathname}` });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      sendJson(res, 500, { error: message });
    }
  };
}

export function startPipelineServer(options: PipelineServerOptions = {}) {
  const port = options.port ?? Number(process.env.PIPELINE_PORT ?? 5416);
  const host = options.host ?? '127.0.0.1';
  const middleware = createPipelineMiddleware(options);

  const server = createServer((req, res) => {
    void middleware(req, res);
  });

  return new Promise<{ server: ReturnType<typeof createServer>; port: number; url: string }>(
    (resolveServer, rejectServer) => {
      server.once('error', rejectServer);
      server.listen(port, host, () => {
        const addr = server.address();
        const actualPort = typeof addr === 'object' && addr ? addr.port : port;
        resolveServer({
          server,
          port: actualPort,
          url: `http://${host}:${actualPort}`,
        });
      });
    },
  );
}

// Run standalone when invoked directly (`node server/index.ts`)
const isDirectEntry =
  process.argv[1] &&
  resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url));

if (isDirectEntry) {
  startPipelineServer()
    .then(({ url }) => {
      console.log(`[pipeline-server] Listening on ${url} (NB3 HOLD ACTIVE)`);
    })
    .catch((err) => {
      console.error('[pipeline-server] Failed to start:', err);
      process.exitCode = 1;
    });
}
