import { describe, expect, it } from 'vitest';
import { DEFAULT_UI_ASSETS_MANIFEST, PLACEHOLDER_STYLE_PACKS } from '@/game/placeholders';
import { StyleCatalog } from './styleCatalog';

describe('StyleCatalog & Contract Alias Reconciliation', () => {
  it('resolves all canonical style IDs and reconciled aliases from docs/CONTRACT.md', () => {
    const catalog = new StyleCatalog();

    expect(catalog.resolveStyle('ballpoint-doodle')?.id).toBe('ballpoint-doodle');
    expect(catalog.resolveStyle('delft-porcelain')?.id).toBe('delft-porcelain');
    expect(catalog.resolveStyle('delft-mug')?.id).toBe('delft-porcelain');
    expect(catalog.resolveStyle('comic-halftone')?.id).toBe('comic-halftone');
    expect(catalog.resolveStyle('comic-panel')?.id).toBe('comic-halftone');
    expect(catalog.resolveStyle('halftone-comic')?.id).toBe('comic-halftone');
    expect(catalog.resolveStyle('felt-patch')?.id).toBe('felt-patch');
    expect(catalog.resolveStyle('stitched-felt')?.id).toBe('felt-patch');
  });

  it('flags all built-in assets as placeholder:true while NB3 HOLD is active', () => {
    for (const pack of PLACEHOLDER_STYLE_PACKS) {
      expect(pack.placeholder).toBe(true);
      expect(pack.assets.spriteSheet.placeholder).toBe(true);
      expect(pack.assets.backdropStrip.placeholder).toBe(true);
      if (pack.assets.terrainStrip) {
        expect(pack.assets.terrainStrip.placeholder).toBe(true);
      }
    }
    expect(DEFAULT_UI_ASSETS_MANIFEST.cabinetFrame.placeholder).toBe(true);
    expect(DEFAULT_UI_ASSETS_MANIFEST.dropzoneCard.placeholder).toBe(true);
    expect(DEFAULT_UI_ASSETS_MANIFEST.endCardBackdrop.placeholder).toBe(true);
  });
});
