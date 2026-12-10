import { cloneStylePack, PLACEHOLDER_STYLE_PACKS } from '@/game/placeholders';
import type {
  SheetSlot,
  SpriteSheetAsset,
  StripAsset,
  StyleManifest,
  StylePack,
  StylePhysics,
  StylePipelineAdapter,
  StylePipelineCallbacks,
  StyleSynthProfile,
} from '@/game/types';

let registeredAdapter: StylePipelineAdapter | null = null;

/**
 * Extension hook allowing worker-pipeline or lead integration code to plug in
 * a custom in-browser StylePipelineAdapter without editing worker-game files.
 */
export function registerStylePipeline(adapter: StylePipelineAdapter): void {
  registeredAdapter = adapter;
}

export function getRegisteredStylePipeline(): StylePipelineAdapter | null {
  return registeredAdapter;
}

/**
 * Default Live-Mode pipeline client:
 * 1. Uses a registered in-process adapter if present.
 * 2. Otherwise calls `POST /api/style-swap` (SSE `text/event-stream` or JSON) matching docs/CONTRACT.md §5.
 * 3. If the API server is unreachable (offline dev / HOLD mode), falls back gracefully to a
 *    local placeholder style pack anchored to the user's dropped reference image (with `placeholder: true`
 *    on NB3 sheet slots — never substituting procedural art).
 */
export class LiveStylePipelineClient implements StylePipelineAdapter {
  readonly name = 'http-sse-style-pipeline';
  private readonly endpoint: string;

  constructor(endpoint = '/api/style-swap') {
    this.endpoint = endpoint;
  }

  async generateFromImage(
    file: File | Blob,
    pitch: string,
    callbacks: StylePipelineCallbacks,
  ): Promise<void> {
    if (registeredAdapter) {
      return registeredAdapter.generateFromImage(file, pitch, callbacks);
    }

    const startedAt = performance.now();
    const fileName = file instanceof File ? file.name : 'dropped-reference.png';

    try {
      const dataUrl = await blobToDataUrl(file);
      const res = await fetch(this.endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'text/event-stream, application/json',
        },
        body: JSON.stringify({
          pitch,
          referenceName: fileName,
          referenceDataUrl: dataUrl,
          live: true,
        }),
      });

      if (!res.ok) {
        throw new Error(`Pipeline API returned ${res.status}`);
      }

      const contentType = res.headers.get('content-type') || '';
      if (contentType.includes('text/event-stream') && res.body) {
        await this.consumeSseStream(res.body, startedAt, callbacks);
        return;
      }

      const json = (await res.json()) as {
        pack?: StylePack;
        manifest?: StyleManifest;
        physics?: StylePhysics;
        synth?: StyleSynthProfile;
        latencyMs?: number;
      };
      const totalMs = Math.round(json.latencyMs ?? performance.now() - startedAt);
      if (json.pack) {
        const pack: StylePack = { ...json.pack, source: 'live', latencyMs: totalMs };
        callbacks.onManifest(pack.manifest, pack.physics, pack.synth, Math.round(totalMs * 0.3));
        callbacks.onAssetReady('spriteSheet', pack.assets.spriteSheet, Math.round(totalMs * 0.65));
        callbacks.onAssetReady('backdropStrip', pack.assets.backdropStrip, Math.round(totalMs * 0.9));
        if (pack.assets.terrainStrip) {
          callbacks.onAssetReady('terrainStrip', pack.assets.terrainStrip, totalMs);
        }
        callbacks.onComplete(pack, totalMs);
        return;
      }

      throw new Error('Unexpected pipeline response shape');
    } catch {
      // Offline / HOLD graceful fallback: preserve dropped image as reference thumbnail,
      // flag NB3 slots clearly as placeholder: true so HOLD rule is strictly respected.
      await this.runLocalPlaceholderFallback(file, fileName, pitch, startedAt, callbacks);
    }
  }

  private async consumeSseStream(
    stream: ReadableStream<Uint8Array>,
    startedAt: number,
    callbacks: StylePipelineCallbacks,
  ): Promise<void> {
    const reader = stream.getReader();
    const decoder = new TextDecoder();
    let buffer = '';

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });

      const chunks = buffer.split('\n\n');
      buffer = chunks.pop() ?? '';

      for (const chunk of chunks) {
        const dataLines = chunk
          .split('\n')
          .filter((l) => l.startsWith('data:'))
          .map((l) => l.slice(5).trim());
        if (dataLines.length === 0) continue;

        try {
          const evt = JSON.parse(dataLines.join('\n')) as {
            type: string;
            manifest?: StyleManifest;
            physics?: StylePhysics;
            synth?: StyleSynthProfile;
            slot?: SheetSlot;
            asset?: SpriteSheetAsset | StripAsset;
            pack?: StylePack;
            latencyMs?: number;
            error?: string;
          };
          const elapsed = Math.round(evt.latencyMs ?? performance.now() - startedAt);
          if (evt.type === 'manifest' && evt.manifest && evt.physics && evt.synth) {
            callbacks.onManifest(evt.manifest, evt.physics, evt.synth, elapsed);
          } else if (evt.type === 'asset' && evt.slot && evt.asset) {
            callbacks.onAssetReady(evt.slot, evt.asset, elapsed);
          } else if (evt.type === 'complete' && evt.pack) {
            callbacks.onComplete({ ...evt.pack, source: 'live', latencyMs: elapsed }, elapsed);
          } else if (evt.type === 'error') {
            callbacks.onError(new Error(evt.error || 'Pipeline error'));
          }
        } catch {
          // Ignore malformed SSE comment/heartbeat chunks
        }
      }
    }
  }

  private async runLocalPlaceholderFallback(
    file: File | Blob,
    fileName: string,
    pitch: string,
    startedAt: number,
    callbacks: StylePipelineCallbacks,
  ): Promise<void> {
    const lower = `${fileName} ${pitch}`.toLowerCase();
    const template =
      lower.includes('comic') || lower.includes('halftone') || lower.includes('pop')
        ? PLACEHOLDER_STYLE_PACKS[2]
        : lower.includes('felt') || lower.includes('wool') || lower.includes('patch')
          ? PLACEHOLDER_STYLE_PACKS[3]
          : lower.includes('doodle') || lower.includes('pen') || lower.includes('notebook')
            ? PLACEHOLDER_STYLE_PACKS[0]
            : PLACEHOLDER_STYLE_PACKS[1];

    const pack = cloneStylePack(template);
    const cleanName = fileName.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' ').trim();
    pack.id = `live-${Date.now().toString(36)}`;
    pack.name = cleanName ? `${cleanName} (Live HOLD)` : `${template.name} (Live HOLD)`;
    pack.pitch = pitch.trim() || template.pitch;
    pack.source = 'live';
    pack.placeholder = true;

    const refUrl = typeof URL !== 'undefined' && URL.createObjectURL ? URL.createObjectURL(file) : null;
    pack.assets.referenceImage = {
      url: refUrl,
      placeholder: !refUrl,
      label: `DROPPED REF · ${fileName}`,
    };
    pack.assets.spriteSheet.label = `NB3 HOLD PLACEHOLDER · ${pack.name.toUpperCase()} SHEET`;
    pack.assets.backdropStrip.label = `NB3 HOLD PLACEHOLDER · ${pack.name.toUpperCase()} BACKDROP`;
    if (pack.assets.terrainStrip) {
      pack.assets.terrainStrip.label = `NB3 HOLD PLACEHOLDER · ${pack.name.toUpperCase()} TERRAIN`;
    }

    await delay(110);
    callbacks.onManifest(pack.manifest, pack.physics, pack.synth, Math.round(performance.now() - startedAt));

    await delay(140);
    callbacks.onAssetReady('spriteSheet', pack.assets.spriteSheet, Math.round(performance.now() - startedAt));

    await delay(140);
    callbacks.onAssetReady('backdropStrip', pack.assets.backdropStrip, Math.round(performance.now() - startedAt));

    if (pack.assets.terrainStrip) {
      await delay(120);
      callbacks.onAssetReady('terrainStrip', pack.assets.terrainStrip, Math.round(performance.now() - startedAt));
    }

    const totalMs = Math.round(performance.now() - startedAt);
    pack.latencyMs = totalMs;
    callbacks.onComplete(pack, totalMs);
  }
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Failed to read image file'));
    reader.readAsDataURL(blob);
  });
}
