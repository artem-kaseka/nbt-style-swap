#!/usr/bin/env node
/**
 * HOLD-gated NB3 Asset Batch Generator & Post-Processor (`art/generate-nb3.mjs`).
 *
 * SAFETY & STANDING RULES:
 * 1. MUST NOT run while NB3 HOLD is active. Refuses execution unless invoked with
 *    BOTH `--cleared` AND `--confirm-hold-lifted` after receiving the exact clearance message.
 * 2. NEVER reads `~/.config/gemini-api/config.yaml`. NB3 is built into Antigravity.
 * 3. Respects disk cache keyed by `hash(prompt + inputs)` under `assets/cache/`.
 * 4. Processes reference cards first, then UI frames, then 2-3 NB3 calls per style
 *    (strictly enforcing `anchorChainDepth <= 2`).
 * 5. Runs LAB flood-fill + edge erosion + spill suppression + 6px die-cut sticker border
 *    on opaque NB3 sprite sheet JPGs and cabinet window cutout on `cabinetFrame`.
 * 6. On 429 / quota errors, exits with code 42 and prints the reset wait hint so the
 *    caller can schedule ONE wakeup for the reset time and retry (never substituting procedural art).
 *
 * Usage (ONLY AFTER HOLD IS LIFTED):
 *   # Dry-run inspection of generation order and cache status (safe even during HOLD):
 *   node art/generate-nb3.mjs --dry-run
 *
 *   # Ingest NB3 outputs saved by Antigravity image-generator into a staging folder
 *   # (named `<entry.id>.jpg` or `<entry.id>.png`), run LAB cutout, cache, and flip placeholder:false:
 *   node art/generate-nb3.mjs --cleared --confirm-hold-lifted --ingest-dir art/nb3-staging
 *
 *   # Or execute with a custom cleared NB3 runner module exporting `async function generateNb3(entry)`:
 *   node art/generate-nb3.mjs --cleared --confirm-hold-lifted --runner ./path/to/runner.mjs
 */

import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  cutoutCabinetWindow,
  cutoutSpriteSheet,
} from '../src/pipeline/cutout.ts';
import { assertValidAnchorChainDepth } from '../src/pipeline/promptBuilder.ts';
import { DiskCacheStore } from '../server/cacheStore.ts';
import { readImageAsRgba, writeRgbaAsPng } from '../server/imageIo.ts';

const PROJECT_ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const MANIFEST_PATH = join(PROJECT_ROOT, 'art', 'asset-manifest.json');
const STYLES_INDEX_PATH = join(PROJECT_ROOT, 'assets', 'styles', 'index.json');
const UI_MANIFEST_PATH = join(PROJECT_ROOT, 'assets', 'ui', 'manifest.json');

function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i];
    if (k.startsWith('--')) {
      const name = k.slice(2);
      const next = argv[i + 1];
      if (next && !next.startsWith('--')) {
        args[name] = next;
        i++;
      } else {
        args[name] = 'true';
      }
    }
  }
  return args;
}

/**
 * Sorts NB3 entries so original reference anchors are always generated BEFORE
 * style sheets & strips that anchor to them.
 */
function orderEntries(entries) {
  const rank = { reference: 0, ui: 1, style: 2 };
  const slotRank = {
    referenceImage: 0,
    cabinetFrame: 1,
    dropzoneCard: 2,
    endCardBackdrop: 3,
    spriteSheet: 4,
    backdropStrip: 5,
    terrainStrip: 6,
  };
  return [...entries].sort((a, b) => {
    const cr = (rank[a.category] ?? 9) - (rank[b.category] ?? 9);
    if (cr !== 0) return cr;
    const sr = (slotRank[a.slot] ?? 9) - (slotRank[b.slot] ?? 9);
    if (sr !== 0) return sr;
    return a.id.localeCompare(b.id);
  });
}

function syncPublicManifests(masterManifest) {
  const byId = new Map(masterManifest.entries.map((e) => [e.id, e]));

  // Sync assets/ui/manifest.json
  if (existsSync(UI_MANIFEST_PATH)) {
    const ui = JSON.parse(readFileSync(UI_MANIFEST_PATH, 'utf8'));
    for (const entry of masterManifest.entries) {
      if (entry.category === 'ui' && ui[entry.slot]) {
        ui[entry.slot].placeholder = entry.placeholder;
        ui[entry.slot].url = entry.keyedPublicUrl || entry.publicUrl;
        ui[entry.slot].rawUrl = entry.publicUrl;
      }
    }
    writeFileSync(UI_MANIFEST_PATH, JSON.stringify(ui, null, 2) + '\n');
  }

  // Sync assets/styles/index.json & per-style pack.json
  if (existsSync(STYLES_INDEX_PATH)) {
    const stylesIndex = JSON.parse(readFileSync(STYLES_INDEX_PATH, 'utf8'));
    stylesIndex.nb3HoldActive = masterManifest.nb3HoldActive;

    for (const pack of stylesIndex.styles) {
      const sheetEntry = byId.get(`${pack.id}__spriteSheet`);
      const backdropEntry = byId.get(`${pack.id}__backdropStrip`);
      const terrainEntry = byId.get(`${pack.id}__terrainStrip`);
      const refEntry = byId.get(`ref-${pack.id}`);

      if (sheetEntry) {
        pack.assets.spriteSheet.placeholder = sheetEntry.placeholder;
        pack.assets.spriteSheet.url = sheetEntry.publicUrl;
        pack.assets.spriteSheet.keyedUrl = sheetEntry.keyedPublicUrl || null;
      }
      if (backdropEntry) {
        pack.assets.backdropStrip.placeholder = backdropEntry.placeholder;
        pack.assets.backdropStrip.url = backdropEntry.publicUrl;
      }
      if (terrainEntry && pack.assets.terrainStrip) {
        pack.assets.terrainStrip.placeholder = terrainEntry.placeholder;
        pack.assets.terrainStrip.url = terrainEntry.publicUrl;
      }
      if (refEntry && pack.assets.referenceImage) {
        pack.assets.referenceImage.placeholder = refEntry.placeholder;
        pack.assets.referenceImage.url = refEntry.publicUrl;
      }

      const anyPlaceholder = Boolean(
        pack.assets.spriteSheet.placeholder ||
          pack.assets.backdropStrip.placeholder ||
          (pack.assets.terrainStrip && pack.assets.terrainStrip.placeholder),
      );
      pack.placeholder = anyPlaceholder;

      const perStylePath = join(
        PROJECT_ROOT,
        'assets',
        'styles',
        pack.id,
        'pack.json',
      );
      if (existsSync(perStylePath)) {
        writeFileSync(perStylePath, JSON.stringify(pack, null, 2) + '\n');
      }
    }

    writeFileSync(STYLES_INDEX_PATH, JSON.stringify(stylesIndex, null, 2) + '\n');
  }
}

async function postProcessEntry(entry, rawImagePath, cacheStore, latencyMs, providerName) {
  const absOut = join(PROJECT_ROOT, entry.outputPath);
  mkdirSync(dirname(absOut), { recursive: true });

  // Transcode / normalize raw opaque JPG or PNG to canonical RGBA PNG on disk
  const rawRgba = readImageAsRgba(rawImagePath);
  const rawBytes = writeRgbaAsPng(absOut, rawRgba);

  let keyedBytes;
  if (entry.requiresCutout && entry.keyedOutputPath) {
    const absKeyed = join(PROJECT_ROOT, entry.keyedOutputPath);
    if (entry.cutoutMode === 'window') {
      const keyed = cutoutCabinetWindow(rawRgba, entry.matteColor || '#00ff3b');
      keyedBytes = writeRgbaAsPng(absKeyed, keyed);
    } else {
      const cut = cutoutSpriteSheet(rawRgba, {
        matteColor: entry.matteColor || '#00ff3b',
        innerDeltaE: 22,
        outerDeltaE: 40,
        erodeRadiusPx: 1.5,
        spillBandPx: 4,
        spillStrength: 0.92,
        removeInteriorMatteHoles: true,
        stickerBorderPx: entry.stickerBorderPx ?? 6,
        stickerBorderColor: '#f7f1e3',
        outlineColor: entry.outlineColor || '#1a1a24',
        borderMode:
          entry.cutoutMode === 'palette-outline'
            ? 'palette-outline'
            : entry.cutoutMode === 'clean'
              ? 'clean'
              : 'sticker',
      });
      keyedBytes = writeRgbaAsPng(absKeyed, cut.keyedSheet);
    }
  }

  await cacheStore.set(entry.cacheKey, {
    spec: entry,
    imageBytes: rawBytes,
    keyedBytes,
    publicUrl: entry.publicUrl,
    keyedPublicUrl: entry.keyedPublicUrl,
    placeholder: false,
    latencyMs,
    provider: providerName,
  });

  entry.placeholder = false;
  entry.generatedAt = new Date().toISOString();
  entry.provider = providerName;
  entry.latencyMs = latencyMs;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (!existsSync(MANIFEST_PATH)) {
    console.error(
      '[generate-nb3] Missing art/asset-manifest.json. Run `node art/generate-placeholders.mjs` first.',
    );
    process.exit(1);
  }

  const master = JSON.parse(readFileSync(MANIFEST_PATH, 'utf8'));
  const ordered = orderEntries(master.entries);
  const filterStyle = args.style || null;
  const targets = ordered.filter(
    (e) =>
      (!filterStyle || e.styleId === filterStyle) &&
      (args.force === 'true' || e.placeholder === true),
  );

  if (args['dry-run'] === 'true') {
    console.log(
      `[generate-nb3] DRY RUN — NB3 HOLD=${master.nb3HoldActive}, total=${ordered.length}, pending=${targets.length}`,
    );
    for (const [idx, e] of targets.entries()) {
      assertValidAnchorChainDepth(e.anchorChainDepth);
      console.log(
        `  ${String(idx + 1).padStart(2, '0')}. [${e.category}/${e.slot}] ${e.id} -> ${e.outputPath} (${e.width}x${e.height}, chain=${e.anchorChainDepth}, matte=${e.matteColor || 'opaque'}, cache=${e.cacheKey.slice(0, 12)})`,
      );
    }
    return;
  }

  // STRICT HOLD GATE: never allow NB3 generation while HOLD is active
  if (args.cleared !== 'true' || args['confirm-hold-lifted'] !== 'true') {
    console.error(
      '[generate-nb3] BLOCKED: NB3 HOLD IS ACTIVE. Refusing to generate NB3 images until explicitly cleared with `--cleared --confirm-hold-lifted`.',
    );
    process.exit(2);
  }

  const cacheStore = new DiskCacheStore(join(PROJECT_ROOT, 'assets', 'cache'));
  const ingestDir = args['ingest-dir'] ? resolve(args['ingest-dir']) : null;
  let customRunner = null;

  if (args.runner) {
    const mod = await import(pathToFileURL(resolve(args.runner)).href);
    if (typeof mod.generateNb3 !== 'function') {
      throw new Error(`Runner module ${args.runner} must export async function generateNb3(entry)`);
    }
    customRunner = mod.generateNb3;
  }

  if (!ingestDir && !customRunner) {
    console.error(
      '[generate-nb3] Cleared mode requires either `--ingest-dir <dir>` (populated by Antigravity image-generator) or `--runner <module.mjs>`.',
    );
    process.exit(1);
  }

  let completed = 0;
  let skipped = 0;

  for (const entry of targets) {
    assertValidAnchorChainDepth(entry.anchorChainDepth);

    // Check disk cache for an existing non-placeholder artifact first
    if (args.force !== 'true') {
      const cached = await cacheStore.get(entry.cacheKey);
      if (cached && cached.placeholder === false) {
        const cachedPng = join(PROJECT_ROOT, 'assets', 'cache', `${entry.cacheKey}.png`);
        if (existsSync(cachedPng)) {
          copyFileSync(cachedPng, join(PROJECT_ROOT, entry.outputPath));
          const cachedKeyed = join(
            PROJECT_ROOT,
            'assets',
            'cache',
            `${entry.cacheKey}-keyed.png`,
          );
          if (entry.keyedOutputPath && existsSync(cachedKeyed)) {
            copyFileSync(cachedKeyed, join(PROJECT_ROOT, entry.keyedOutputPath));
          }
          entry.placeholder = false;
          entry.provider = 'disk-cache';
          skipped++;
          continue;
        }
      }
    }

    const t0 = performance.now();
    try {
      if (ingestDir) {
        const candidates = [
          join(ingestDir, `${entry.id}.jpg`),
          join(ingestDir, `${entry.id}.jpeg`),
          join(ingestDir, `${entry.id}.png`),
          join(ingestDir, `${entry.id}.webp`),
        ];
        const found = candidates.find((p) => existsSync(p));
        if (!found) {
          console.log(`[generate-nb3] Waiting on staged NB3 output for ${entry.id}`);
          continue;
        }
        await postProcessEntry(
          entry,
          found,
          cacheStore,
          Number((performance.now() - t0).toFixed(2)),
          'nano-banana-3-antigravity',
        );
        completed++;
        console.log(`[generate-nb3] Processed & cached ${entry.id}`);
      } else if (customRunner) {
        const result = await customRunner(entry);
        const latencyMs =
          result.latencyMs ?? Number((performance.now() - t0).toFixed(2));
        await postProcessEntry(
          entry,
          result.filePath,
          cacheStore,
          latencyMs,
          result.provider || 'nano-banana-3',
        );
        completed++;
        console.log(
          `[generate-nb3] Generated & cutout ${entry.id} in ${latencyMs}ms`,
        );
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (/429|quota|rate limit|resource_exhausted/i.test(msg)) {
        console.error(
          `[generate-nb3] QUOTA / 429 HIT on ${entry.id}: ${msg}. Saving partial progress — WAIT for reset and retry (never substitute procedural imagery).`,
        );
        master.updatedAt = new Date().toISOString();
        writeFileSync(MANIFEST_PATH, JSON.stringify(master, null, 2) + '\n');
        syncPublicManifests(master);
        process.exit(42);
      }
      throw err;
    }
  }

  const remainingPlaceholders = master.entries.filter((e) => e.placeholder).length;
  master.nb3HoldActive = remainingPlaceholders > 0;
  master.updatedAt = new Date().toISOString();
  writeFileSync(MANIFEST_PATH, JSON.stringify(master, null, 2) + '\n');
  syncPublicManifests(master);

  console.log(
    `[generate-nb3] Done: completed=${completed}, cacheHits=${skipped}, remainingPlaceholders=${remainingPlaceholders}`,
  );
}

main().catch((err) => {
  console.error('[generate-nb3] Fatal error:', err);
  process.exitCode = 1;
});
