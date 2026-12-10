import { describe, expect, it } from 'vitest';
import {
  deltaE2000,
  extractDominantPalette,
  hexToLab,
  pickAntiPaletteMatte,
} from '../antiPalette.ts';
import { planDeskLevelFromVision, planStyleFromPitch } from '../planner.ts';
import { CURATED_STYLE_PRESETS, DEMO_STYLE_ORDER } from '../presets.ts';

describe('Neon Anti-Palette Matte Selection', () => {
  it('picks a high-separation matte color for every curated demo style', () => {
    for (const styleId of DEMO_STYLE_ORDER) {
      const preset = CURATED_STYLE_PRESETS[styleId];
      const paletteHexes = Object.values(preset.palette);
      const selection = pickAntiPaletteMatte(paletteHexes);

      expect(selection.hex).toMatch(/^#[0-9a-f]{6}$/);
      expect(selection.minDeltaE).toBeGreaterThan(28);

      for (const hex of paletteHexes) {
        const de = deltaE2000(selection.lab, hexToLab(hex));
        expect(de).toBeGreaterThanOrEqual(selection.minDeltaE - 0.1);
      }
    }
  });

  it('avoids green matte when the style palette is lush forest green', () => {
    const forestPalette = ['#00b833', '#15803d', '#4ade80', '#14532d', '#ecfdf5'];
    const selection = pickAntiPaletteMatte(forestPalette);
    expect(selection.hex).not.toBe('#00ff3b');
    expect(selection.hex).not.toBe('#ccff00');
    expect(selection.minDeltaE).toBeGreaterThan(35);
  });

  it('extracts dominant palette colors from a dropped reference RGBA image', () => {
    const w = 40;
    const h = 40;
    const data = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const idx = (y * w + x) * 4;
        if (x < 20) {
          // Delft cobalt blue
          data[idx] = 27;
          data[idx + 1] = 71;
          data[idx + 2] = 147;
          data[idx + 3] = 255;
        } else {
          // Warm cream
          data[idx] = 244;
          data[idx + 1] = 240;
          data[idx + 2] = 230;
          data[idx + 3] = 255;
        }
      }
    }

    const extracted = extractDominantPalette(data, w, h, 3);
    expect(extracted.length).toBeGreaterThanOrEqual(2);
    const hasBlue = extracted.some((hex) => deltaE2000(hexToLab(hex), hexToLab('#1b4793')) < 15);
    const hasCream = extracted.some((hex) => deltaE2000(hexToLab(hex), hexToLab('#f4f0e6')) < 15);
    expect(hasBlue).toBe(true);
    expect(hasCream).toBe(true);
  });
});

describe('Neon Manifest & Level Planner', () => {
  it('generates synchronized manifests, physics, and synth profiles for all 4 core demo styles', async () => {
    for (const styleId of DEMO_STYLE_ORDER) {
      const plan = await planStyleFromPitch({
        pitch: CURATED_STYLE_PRESETS[styleId].pitch,
        styleIdHint: styleId,
      });

      expect(plan.styleId).toBe(styleId);
      expect(plan.manifest.obstacleSet).toHaveLength(3);
      expect(plan.manifest.poseList).toContain('idle');
      expect(plan.manifest.poseList).toContain('jump');
      expect(plan.manifest.prompts.spriteSheet).toContain(plan.manifest.antiPaletteMatte);
      expect(plan.manifest.prompts.backdropStrip).toContain('seamless');
      expect(plan.physics.gravity).toBeGreaterThan(1000);
      expect(plan.physics.jumpVelocity).toBeLessThan(-400);
      expect(plan.synth.scale.length).toBeGreaterThanOrEqual(5);
      expect(plan.level.platforms.length).toBeGreaterThanOrEqual(5);
      expect(plan.level.hazards.length).toBeGreaterThanOrEqual(3);
    }
  });

  it('synthesizes bespoke manifest + anti-palette matte for arbitrary custom pitches', async () => {
    const plan = await planStyleFromPitch({
      pitch: 'An origami brass beetle glides across folded copper paper clouds',
      referenceName: 'copper-origami.jpg',
      referencePaletteHexes: ['#b45309', '#f59e0b', '#1c1917', '#fef3c7'],
    });

    expect(plan.source).toBe('heuristic-neon');
    expect(plan.styleId).toBe('copper-origami');
    expect(plan.manifest.antiPaletteMatte).toMatch(/^#[0-9a-f]{6}$/);
    expect(plan.antiPalette.minDeltaE).toBeGreaterThan(30);
    expect(plan.manifest.prompts.spriteSheet).toContain(plan.manifest.antiPaletteMatte);
  });

  it('resolves reconciled docs/CONTRACT.md style aliases seamlessly', async () => {
    const comicAlias = await planStyleFromPitch({ pitch: '', styleIdHint: 'comic-panel' });
    const delftAlias = await planStyleFromPitch({ pitch: '', styleIdHint: 'delft-mug' });
    const feltAlias = await planStyleFromPitch({ pitch: '', styleIdHint: 'stitched-felt' });

    expect(comicAlias.styleId).toBe('comic-halftone');
    expect(delftAlias.styleId).toBe('delft-porcelain');
    expect(feltAlias.styleId).toBe('felt-patch');
  });

  it('converts Desk Platformer vision JSON into playable bridged LevelDefinition', () => {
    const level = planDeskLevelFromVision({
      deskName: 'Artem Studio Desk',
      normalizedCoords: true,
      targetWidth: 2000,
      targetHeight: 600,
      platforms: [
        { label: 'Keyboard', x: 0.05, y: 0.78, w: 0.2, h: 0.08 },
        // Deliberate huge jump gap (> 230px) to verify automatic bridge insertion
        { label: 'Sketchbook Stack', x: 0.65, y: 0.62, w: 0.25, h: 0.12 },
      ],
      hazards: [{ label: 'Pencil', x: 0.72, y: 0.54, w: 0.03, h: 0.06 }],
    });

    expect(level.width).toBe(2000);
    expect(level.platforms.some((p) => p.kind === 'goal_pad')).toBe(true);
    // Automatic coaster bridge platforms inserted between x=500 and x=1300
    expect(level.platforms.length).toBeGreaterThan(2);
    expect(level.hazards).toHaveLength(1);
    expect(level.goal.w).toBeGreaterThanOrEqual(56);
  });
});
