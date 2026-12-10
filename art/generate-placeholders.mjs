#!/usr/bin/env node
/**
 * Generates temporary flat neutral labeled placeholder tiles while NB3 HOLD is active,
 * builds `art/asset-manifest.json`, `assets/styles/index.json`, `assets/ui/manifest.json`,
 * and pre-runs the LAB flood-fill + die-cut sticker cut-out on matte-keyed placeholders
 * so the full game + pipeline works end-to-end with `placeholder: true`.
 *
 * STRICT HOLD COMPLIANCE:
 * - Zero NB3 image generation calls.
 * - Strictly flat neutral tiles with text labels (never procedural artwork).
 */

import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { hexToRgb } from '../src/neon/antiPalette.ts';
import { planStyleFromPitch } from '../src/neon/planner.ts';
import { CURATED_STYLE_PRESETS, DEMO_STYLE_ORDER } from '../src/neon/presets.ts';
import { SPRITE_IDS } from '../src/neon/types.ts';
import { computeAssetCacheKey, shortCacheKey } from '../src/pipeline/cache.ts';
import {
  cutoutCabinetWindow,
  cutoutSpriteSheet,
} from '../src/pipeline/cutout.ts';
import {
  buildStyleNb3Specs,
  buildUiAndReferenceNb3Specs,
  DEFAULT_SPRITE_GRID,
  DEFAULT_SPRITE_REGIONS,
} from '../src/pipeline/promptBuilder.ts';
import { DiskCacheStore } from '../server/cacheStore.ts';
import { writeRgbaAsPng } from '../server/imageIo.ts';
import {
  drawBitmapTextCentered,
  fillRect,
} from '../server/pngCodec.ts';

const PROJECT_ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));

function createNeutralTile(
  width,
  height,
  titleLine,
  subLine,
  footerLine,
) {
  const data = new Uint8ClampedArray(width * height * 4);
  const img = { width, height, data };

  // Flat neutral light grey tile (#d4d4d8)
  fillRect(img, 0, 0, width, height, 212, 212, 216, 255);
  // Subtle neutral 4px border (#71717a)
  fillRect(img, 0, 0, width, 4, 113, 113, 122, 255);
  fillRect(img, 0, height - 4, width, 4, 113, 113, 122, 255);
  fillRect(img, 0, 0, 4, height, 113, 113, 122, 255);
  fillRect(img, width - 4, 0, 4, height, 113, 113, 122, 255);

  const scale = Math.max(2, Math.min(4, Math.floor(Math.min(width, height) / 140)));
  drawBitmapTextCentered(
    img,
    'PLACEHOLDER - NB3 HOLD',
    width / 2,
    height / 2 - scale * 14,
    scale,
    82,
    82,
    91,
  );
  drawBitmapTextCentered(
    img,
    titleLine,
    width / 2,
    height / 2,
    scale,
    24,
    24,
    27,
  );
  drawBitmapTextCentered(
    img,
    subLine,
    width / 2,
    height / 2 + scale * 13,
    Math.max(1, scale - 1),
    63,
    63,
    70,
  );
  if (footerLine) {
    drawBitmapTextCentered(
      img,
      footerLine,
      width / 2,
      height - scale * 10,
      Math.max(1, scale - 1),
      82,
      82,
      91,
    );
  }
  return img;
}

/**
 * Flat neutral labeled placeholder sprite sheet on Neon's solid anti-palette matte
 * so LAB flood-fill + erosion + spill suppression + 6px die-cut sticker border
 * can be exercised deterministically while on HOLD.
 */
function createNeutralSpriteSheet(spec) {
  // Compact 1024x512 placeholder dimensions (scales cleanly to normalized 0..1 regions)
  const width = 1024;
  const height = 512;
  const data = new Uint8ClampedArray(width * height * 4);
  const img = { width, height, data };

  const matte = hexToRgb(spec.matteColor || '#00ff3b');
  fillRect(img, 0, 0, width, height, matte.r, matte.g, matte.b, 255);

  for (const spriteId of SPRITE_IDS) {
    const reg = DEFAULT_SPRITE_REGIONS[spriteId];
    const cx0 = Math.round(reg.x * width);
    const cy0 = Math.round(reg.y * height);
    const cw = Math.round(reg.w * width);
    const ch = Math.round(reg.h * height);

    const padX = Math.round(cw * 0.16);
    const padY = Math.round(ch * 0.16);
    const bx = cx0 + padX;
    const by = cy0 + padY;
    const bw = cw - padX * 2;
    const bh = ch - padY * 2;

    // Flat neutral tile box with clean dark neutral outline
    fillRect(img, bx, by, bw, bh, 113, 113, 122, 255);
    fillRect(img, bx + 3, by + 3, bw - 6, bh - 6, 212, 212, 216, 255);

    drawBitmapTextCentered(
      img,
      spriteId.replace('_', ' '),
      cx0 + cw / 2,
      cy0 + ch / 2 - 12,
      2,
      24,
      24,
      27,
    );
    drawBitmapTextCentered(
      img,
      'PLACEHOLDER',
      cx0 + cw / 2,
      cy0 + ch / 2 + 12,
      1,
      82,
      82,
      91,
    );
  }

  return img;
}

/**
 * Flat neutral cabinet bezel placeholder with solid #00ff3b center screen window
 * so `cutoutCabinetWindow()` produces a transparent center screen cutout.
 */
function createNeutralCabinetFrame(spec) {
  const width = 960;
  const height = 540;
  const img = createNeutralTile(
    width,
    height,
    'CABINET FRAME BEZEL',
    'FLAT NEUTRAL PLACEHOLDER',
    `KEYED SCREEN WINDOW ${spec.matteColor || '#00ff3b'}`,
  );

  const matte = hexToRgb(spec.matteColor || '#00ff3b');
  const winX = Math.round(width * 0.12);
  const winY = Math.round(height * 0.1);
  const winW = Math.round(width * 0.76);
  const winH = Math.round(height * 0.68);
  fillRect(img, winX, winY, winW, winH, matte.r, matte.g, matte.b, 255);

  // Move top label onto upper marquee strip
  fillRect(img, winX, 8, winW, winY - 12, 212, 212, 216, 255);
  drawBitmapTextCentered(
    img,
    'PLACEHOLDER NB3 CABINET FRAME BEZEL',
    width / 2,
    Math.round(winY / 2),
    2,
    24,
    24,
    27,
  );
  return img;
}

async function main() {
  const cacheStore = new DiskCacheStore(join(PROJECT_ROOT, 'assets', 'cache'));
  const manifestEntries = [];
  const stylePacks = [];

  // 1. UI & Reference specs
  const uiAndRefSpecs = buildUiAndReferenceNb3Specs('/assets', 'assets');
  const uiManifest = {};

  for (const spec of uiAndRefSpecs) {
    const cacheKey = await computeAssetCacheKey({
      model: 'nano-banana-3',
      slot: spec.slot,
      styleId: spec.styleId,
      prompt: spec.prompt,
      negativePrompt: spec.negativePrompt,
      matteColor: spec.matteColor,
      referenceHash: spec.referenceAnchorId,
      aspectRatio: spec.aspectRatio,
      width: spec.width,
      height: spec.height,
    });

    const absOut = join(PROJECT_ROOT, spec.outputPath);
    let rawImg;
    let keyedBytes;

    if (spec.slot === 'cabinetFrame') {
      rawImg = createNeutralCabinetFrame(spec);
      const rawBytes = writeRgbaAsPng(absOut, rawImg);
      const keyed = cutoutCabinetWindow(rawImg, spec.matteColor || '#00ff3b');
      if (spec.keyedOutputPath) {
        keyedBytes = writeRgbaAsPng(join(PROJECT_ROOT, spec.keyedOutputPath), keyed);
      }
      await cacheStore.set(cacheKey, {
        spec,
        imageBytes: rawBytes,
        keyedBytes,
        publicUrl: spec.publicUrl,
        keyedPublicUrl: spec.keyedPublicUrl,
        placeholder: true,
        latencyMs: 0,
        provider: 'nb3-hold-placeholder',
      });
    } else {
      const pw = Math.min(768, Math.max(384, Math.round(spec.width / 2)));
      const ph = Math.min(540, Math.max(192, Math.round(spec.height / 2)));
      rawImg = createNeutralTile(
        pw,
        ph,
        spec.label,
        `${spec.width}X${spec.height} (${spec.aspectRatio})`,
        `CACHE ${shortCacheKey(cacheKey)}`,
      );
      const rawBytes = writeRgbaAsPng(absOut, rawImg);
      await cacheStore.set(cacheKey, {
        spec,
        imageBytes: rawBytes,
        publicUrl: spec.publicUrl,
        placeholder: true,
        latencyMs: 0,
        provider: 'nb3-hold-placeholder',
      });
    }

    if (spec.category === 'ui') {
      uiManifest[spec.slot] = {
        url: spec.keyedPublicUrl || spec.publicUrl,
        rawUrl: spec.publicUrl,
        placeholder: true,
        label: spec.label,
        cacheKey,
      };
    }

    manifestEntries.push({
      ...spec,
      cacheKey,
      placeholder: true,
      generatedAt: null,
      provider: 'nb3-hold-placeholder',
      latencyMs: null,
    });
  }

  // 2. All curated styles (4 demo styles + desk-platformer)
  const styleOrder = [...DEMO_STYLE_ORDER, 'desk-platformer'];
  for (const styleId of styleOrder) {
    const preset = CURATED_STYLE_PRESETS[styleId];
    const plan = await planStyleFromPitch({
      pitch: preset.pitch,
      styleIdHint: styleId,
      referenceName: preset.displayName,
      mode: styleId === 'desk-platformer' ? 'desk' : 'platformer',
    });

    const bundle = buildStyleNb3Specs(plan, {
      includeTerrainStrip: true,
      publicBaseUrl: '/assets',
      diskBaseDir: 'assets',
    });

    for (const spec of bundle.specs) {
      const cacheKey = await computeAssetCacheKey({
        model: 'nano-banana-3',
        slot: spec.slot,
        styleId: spec.styleId,
        prompt: spec.prompt,
        negativePrompt: spec.negativePrompt,
        matteColor: spec.matteColor,
        referenceHash: spec.referenceAnchorId,
        aspectRatio: spec.aspectRatio,
        width: spec.width,
        height: spec.height,
      });

      const absOut = join(PROJECT_ROOT, spec.outputPath);
      if (spec.slot === 'spriteSheet') {
        const rawSheet = createNeutralSpriteSheet(spec);
        const rawBytes = writeRgbaAsPng(absOut, rawSheet);
        const cut = cutoutSpriteSheet(rawSheet, {
          matteColor: plan.manifest.antiPaletteMatte,
          stickerBorderPx: plan.manifest.stickerBorderPx,
          stickerBorderColor: plan.manifest.palette.stickerBorder,
          outlineColor: plan.manifest.palette.ink,
          borderMode: 'sticker',
        });
        const keyedBytes = writeRgbaAsPng(
          join(PROJECT_ROOT, spec.keyedOutputPath),
          cut.keyedSheet,
        );
        await cacheStore.set(cacheKey, {
          spec,
          imageBytes: rawBytes,
          keyedBytes,
          publicUrl: spec.publicUrl,
          keyedPublicUrl: spec.keyedPublicUrl,
          placeholder: true,
          latencyMs: cut.totalElapsedMs,
          provider: 'nb3-hold-placeholder',
        });
      } else {
        const pw = spec.slot === 'backdropStrip' ? 896 : 768;
        const ph = spec.slot === 'backdropStrip' ? 384 : 192;
        const tile = createNeutralTile(
          pw,
          ph,
          spec.label,
          `${spec.width}X${spec.height} SEAMLESS STRIP`,
          `MATTE LOCK ${plan.manifest.antiPaletteMatte} / ${shortCacheKey(cacheKey)}`,
        );
        const rawBytes = writeRgbaAsPng(absOut, tile);
        await cacheStore.set(cacheKey, {
          spec,
          imageBytes: rawBytes,
          publicUrl: spec.publicUrl,
          placeholder: true,
          latencyMs: 0,
          provider: 'nb3-hold-placeholder',
        });
      }

      manifestEntries.push({
        ...spec,
        cacheKey,
        placeholder: true,
        generatedAt: null,
        provider: 'nb3-hold-placeholder',
        latencyMs: null,
      });
    }

    const pack = {
      id: plan.styleId,
      name: plan.displayName,
      pitch: plan.pitch,
      materialTag: plan.materialTag,
      source: 'cached',
      latencyMs: 0,
      placeholder: true,
      manifest: plan.manifest,
      physics: plan.physics,
      synth: plan.synth,
      assets: {
        referenceImage: {
          url: `/assets/references/${plan.styleId}.png`,
          placeholder: true,
          label: `REF CARD: ${plan.displayName.toUpperCase()}`,
        },
        spriteSheet: {
          url: bundle.spriteSheet.publicUrl,
          keyedUrl: bundle.spriteSheet.keyedPublicUrl,
          placeholder: true,
          label: bundle.spriteSheet.label,
          matteColor: plan.manifest.antiPaletteMatte,
          applyDieCutBorder: false, // already baked into keyedUrl by LAB cutout
          grid: { ...DEFAULT_SPRITE_GRID },
          regions: { ...DEFAULT_SPRITE_REGIONS },
        },
        backdropStrip: {
          url: bundle.backdropStrip.publicUrl,
          placeholder: true,
          label: bundle.backdropStrip.label,
          parallaxFactor: 0.25,
          seamlessX: true,
        },
        terrainStrip: bundle.terrainStrip
          ? {
              url: bundle.terrainStrip.publicUrl,
              placeholder: true,
              label: bundle.terrainStrip.label,
              parallaxFactor: 0.85,
              seamlessX: true,
            }
          : undefined,
      },
      levelOverride: styleId === 'desk-platformer' ? plan.level : undefined,
    };

    stylePacks.push(pack);

    // Also write per-style pack.json for direct inspection
    const packDir = join(PROJECT_ROOT, 'assets', 'styles', plan.styleId);
    mkdirSync(packDir, { recursive: true });
    writeFileSync(
      join(packDir, 'pack.json'),
      JSON.stringify(pack, null, 2) + '\n',
    );
  }

  // 3. Write master NB3 asset manifest (`art/asset-manifest.json`)
  const masterManifest = {
    version: 1,
    projectSlug: 'nbt-style-swap',
    nb3HoldActive: true,
    updatedAt: new Date().toISOString(),
    entries: manifestEntries,
  };
  mkdirSync(join(PROJECT_ROOT, 'art'), { recursive: true });
  writeFileSync(
    join(PROJECT_ROOT, 'art', 'asset-manifest.json'),
    JSON.stringify(masterManifest, null, 2) + '\n',
  );

  // 4. Write `assets/styles/index.json` & `assets/ui/manifest.json` matching docs/CONTRACT-game.md
  mkdirSync(join(PROJECT_ROOT, 'assets', 'styles'), { recursive: true });
  writeFileSync(
    join(PROJECT_ROOT, 'assets', 'styles', 'index.json'),
    JSON.stringify(
      {
        version: 1,
        nb3HoldActive: true,
        defaultStyleId: 'ballpoint-doodle',
        demoOrder: [...DEMO_STYLE_ORDER],
        styles: stylePacks,
      },
      null,
      2,
    ) + '\n',
  );

  mkdirSync(join(PROJECT_ROOT, 'assets', 'ui'), { recursive: true });
  writeFileSync(
    join(PROJECT_ROOT, 'assets', 'ui', 'manifest.json'),
    JSON.stringify(uiManifest, null, 2) + '\n',
  );

  const cacheStats = cacheStore.getStats();
  console.log(
    `[placeholders] Generated ${manifestEntries.length} labeled placeholder entries (placeholder: true), ${stylePacks.length} style packs, and ${cacheStats.entryCount} disk cache entries.`,
  );
}

main().catch((err) => {
  console.error('[placeholders] Error:', err);
  process.exitCode = 1;
});
