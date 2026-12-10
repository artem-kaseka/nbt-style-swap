import { describe, expect, it } from 'vitest';
import { hexToRgb } from '../../neon/antiPalette.ts';
import { planStyleFromPitch } from '../../neon/planner.ts';
import { SPRITE_IDS } from '../../neon/types.ts';
import { computeAssetCacheKey } from '../cache.ts';
import {
  cutoutCabinetWindow,
  cutoutSingleSprite,
  cutoutSpriteSheet,
} from '../cutout.ts';
import { StyleSwapPipeline } from '../orchestrator.ts';
import {
  assertValidAnchorChainDepth,
  buildStyleNb3Specs,
  DEFAULT_SPRITE_REGIONS,
} from '../promptBuilder.ts';
import type { Nb3ProviderAdapter, PipelineProgressEvent, RgbaImage } from '../types.ts';

function makeSolidImage(w: number, h: number, hex: string): RgbaImage {
  const { r, g, b } = hexToRgb(hex);
  const data = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    data[i * 4] = r;
    data[i * 4 + 1] = g;
    data[i * 4 + 2] = b;
    data[i * 4 + 3] = 255;
  }
  return { width: w, height: h, data };
}

function paintRect(
  img: RgbaImage,
  x0: number,
  y0: number,
  w: number,
  h: number,
  r: number,
  g: number,
  b: number,
) {
  for (let y = y0; y < y0 + h; y++) {
    for (let x = x0; x < x0 + w; x++) {
      if (x < 0 || y < 0 || x >= img.width || y >= img.height) continue;
      const p = (y * img.width + x) * 4;
      img.data[p] = r;
      img.data[p + 1] = g;
      img.data[p + 2] = b;
      img.data[p + 3] = 255;
    }
  }
}

describe('NB3 Prompt Builders & Anchor Chain Rules', () => {
  it('emits 2 or 3 NB3 calls per style anchored to original reference', async () => {
    const plan = await planStyleFromPitch({
      pitch: 'Delft porcelain mug hero',
      styleIdHint: 'delft-porcelain',
    });

    const bundle3 = buildStyleNb3Specs(plan, { includeTerrainStrip: true });
    expect(bundle3.callCount).toBe(3);
    expect(bundle3.specs).toHaveLength(3);
    expect(bundle3.spriteSheet.requiresCutout).toBe(true);
    expect(bundle3.spriteSheet.matteColor).toBe(plan.manifest.antiPaletteMatte);
    expect(bundle3.spriteSheet.anchorChainDepth).toBe(1);
    expect(bundle3.spriteSheet.placeholder).toBe(true);

    const bundle2 = buildStyleNb3Specs(plan, { includeTerrainStrip: false });
    expect(bundle2.callCount).toBe(2);
    expect(bundle2.terrainStrip).toBeUndefined();
  });

  it('rejects anchorChainDepth > 2 per standing rule', () => {
    expect(() => assertValidAnchorChainDepth(0)).not.toThrow();
    expect(() => assertValidAnchorChainDepth(2)).not.toThrow();
    expect(() => assertValidAnchorChainDepth(3)).toThrow(/anchorChainDepth/);
  });

  it('produces deterministic SHA-256 disk-cache keys for hash(prompt + inputs)', async () => {
    const base = {
      model: 'nano-banana-3',
      slot: 'spriteSheet' as const,
      styleId: 'delft-porcelain',
      prompt: 'Delft sprite sheet prompt',
      negativePrompt: 'no text',
      matteColor: '#ff148a',
      referenceHash: 'abc123',
      aspectRatio: '2:1',
      width: 1536,
      height: 768,
    };

    const k1 = await computeAssetCacheKey(base);
    const k2 = await computeAssetCacheKey({ ...base, matteColor: '#FF148A' });
    const k3 = await computeAssetCacheKey({ ...base, referenceHash: 'different' });

    expect(k1).toMatch(/^[0-9a-f]{64}$/);
    expect(k1).toBe(k2);
    expect(k1).not.toBe(k3);
  });
});

describe('LAB Flood-Fill + Erosion + Spill Suppression + Die-Cut Sticker Cutout', () => {
  it('removes noisy matte, protects enclosed interior matte-colored spots, suppresses spill, and draws 6px cream sticker border', () => {
    const img = makeSolidImage(96, 96, '#00ff3b');

    // Simulate JPG compression jitter on the matte background
    for (let i = 0; i < 96 * 96; i++) {
      const jitter = ((i * 17) % 9) - 4;
      img.data[i * 4] = Math.max(0, Math.min(255, img.data[i * 4] + jitter));
      img.data[i * 4 + 1] = Math.max(0, Math.min(255, img.data[i * 4 + 1] - Math.abs(jitter)));
    }

    // Draw dark cobalt sprite body centered at (26..70, 26..70)
    paintRect(img, 26, 26, 44, 44, 27, 71, 147);

    // Add a 2px green spill fringe on the sprite boundary (simulating JPG matte bleed!)
    paintRect(img, 26, 26, 44, 2, 30, 175, 90);

    // Paint an ENCLOSED interior emerald gem (#00ff3b) right in the center of the sprite!
    // Border-seeded LAB flood-fill MUST NOT punch a hole through this enclosed interior region.
    paintRect(img, 44, 44, 8, 8, 0, 255, 59);

    const result = cutoutSingleSprite(img, {
      matteColor: '#00ff3b',
      borderMode: 'sticker',
      stickerBorderPx: 6,
      stickerBorderColor: '#f7f1e3',
      erodeRadiusPx: 1.5,
      spillBandPx: 3,
      shadowEnabled: true,
    });

    // 1. Far corner is completely transparent (matte removed)
    expect(result.image.data[(2 * 96 + 2) * 4 + 3]).toBe(0);

    // 2. Enclosed interior emerald pixel stays 100% opaque!
    const centerIdx = (48 * 96 + 48) * 4;
    expect(result.image.data[centerIdx + 3]).toBe(255);

    // 3. 3px outside the eroded sprite edge is cream die-cut sticker border (#f7f1e3)!
    const borderIdx = (48 * 96 + 24) * 4;
    expect(result.image.data[borderIdx + 3]).toBeGreaterThan(240);
    expect(result.image.data[borderIdx]).toBeGreaterThan(230); // warm cream R
    expect(result.image.data[borderIdx + 1]).toBeGreaterThan(225); // warm cream G
    expect(result.image.data[borderIdx + 2]).toBeGreaterThan(210); // warm cream B

    // 4. Removed matte & suppressed spill telemetry recorded
    expect(result.removedMattePixels).toBeGreaterThan(3000);
    expect(result.despilledPixels).toBeGreaterThan(0);
    expect(result.bounds.opaquePixels).toBeGreaterThan(1500);
  });

  it('cleanly keys every high-chroma anti-palette matte color (magenta, pink, violet, cobalt, cyan, green)', () => {
    const mattes = ['#00ff3b', '#ff00d4', '#ff148a', '#7a00ff', '#0048ff', '#00f0ff'];
    for (const matteHex of mattes) {
      const img = makeSolidImage(64, 64, matteHex);
      paintRect(img, 20, 20, 24, 24, 220, 180, 60); // warm ochre sprite
      const cut = cutoutSingleSprite(img, {
        matteColor: matteHex,
        borderMode: 'sticker',
        stickerBorderPx: 5,
      });
      // Outer corner is completely keyed out (alpha = 0)
      expect(cut.image.data[3]).toBe(0);
      // Center of sprite remains 100% opaque
      expect(cut.image.data[(32 * 64 + 32) * 4 + 3]).toBe(255);
      // Cream die-cut border exists 3px outside sprite edge
      expect(cut.image.data[(32 * 64 + 17) * 4 + 3]).toBeGreaterThan(240);
    }
  });

  it('slices and keys all 7 SpriteIds across a 4x2 structured sprite sheet', () => {
    const sheet = makeSolidImage(256, 128, '#ff00d4');
    for (const id of SPRITE_IDS) {
      const r = DEFAULT_SPRITE_REGIONS[id];
      const cx = Math.round(r.x * 256) + 16;
      const cy = Math.round(r.y * 128) + 16;
      paintRect(sheet, cx, cy, 32, 32, 24, 52, 118);
    }

    const res = cutoutSpriteSheet(sheet, {
      matteColor: '#ff00d4',
      borderMode: 'sticker',
      stickerBorderPx: 4,
    });

    for (const id of SPRITE_IDS) {
      expect(res.sprites[id].bounds.opaquePixels).toBeGreaterThan(600);
    }
    // Cell (3,1) is empty matte calibration square -> remains transparent
    const calCorner = (110 * 256 + 240) * 4;
    expect(res.keyedSheet.data[calCorner + 3]).toBe(0);
  });

  it('punches out the center matte screen window of the cabinet bezel while keeping bezel opaque', () => {
    const bezel = makeSolidImage(160, 90, '#443322');
    paintRect(bezel, 24, 12, 112, 56, 0, 255, 59); // #00ff3b screen cutout
    const keyed = cutoutCabinetWindow(bezel, '#00ff3b');

    // Center pixel is transparent
    expect(keyed.data[(40 * 160 + 80) * 4 + 3]).toBe(0);
    // Outer walnut cabinet frame corner stays opaque
    expect(keyed.data[(4 * 160 + 4) * 4 + 3]).toBe(255);
  });
});

describe('StyleSwapPipeline HOLD Enforcement & Progressive Streaming', () => {
  it('blocks custom NB3 provider while nb3HoldActive is true and streams ordered events', async () => {
    let illegalNb3Calls = 0;
    const fakeNb3: Nb3ProviderAdapter = {
      name: 'should-never-be-called',
      isPlaceholderOnly: false,
      async generate() {
        illegalNb3Calls++;
        return { latencyMs: 100, placeholder: false, provider: 'fake' };
      },
    };

    const pipeline = new StyleSwapPipeline({
      nb3HoldActive: true,
      nb3Provider: fakeNb3,
    });

    const events: PipelineProgressEvent[] = [];
    const result = await pipeline.run(
      { styleIdHint: 'delft-porcelain', live: true },
      (ev) => events.push(ev),
    );

    expect(illegalNb3Calls).toBe(0);
    expect(result.pack.placeholder).toBe(true);
    expect(result.pack.id).toBe('delft-porcelain');
    expect(events[0].type).toBe('manifest');
    expect(events.filter((e) => e.type === 'asset')).toHaveLength(3);
    expect(events[events.length - 1].type).toBe('complete');
    expect(result.stageTimings.totalMs).toBeGreaterThanOrEqual(0);
  });
});
