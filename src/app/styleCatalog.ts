import {
  cloneStylePack,
  DEFAULT_UI_ASSETS_MANIFEST,
  PLACEHOLDER_STYLE_PACKS,
} from '@/game/placeholders';
import type { StylePack, UiAssetsManifest } from '@/game/types';

/**
 * Reconciled style ID alias map matching docs/CONTRACT.md §2.
 * Ensures both `comic-halftone` and `comic-panel`, `delft-porcelain` and `delft-mug`,
 * `felt-patch` and `stitched-felt` resolve seamlessly regardless of caller naming.
 */
export const STYLE_ALIASES: Record<string, string[]> = {
  'ballpoint-doodle': ['ballpoint-doodle'],
  'delft-porcelain': ['delft-porcelain', 'delft-mug'],
  'delft-mug': ['delft-porcelain', 'delft-mug'],
  'comic-halftone': ['comic-halftone', 'comic-panel', 'halftone-comic'],
  'comic-panel': ['comic-panel', 'comic-halftone', 'halftone-comic'],
  'halftone-comic': ['comic-halftone', 'comic-panel', 'halftone-comic'],
  'felt-patch': ['felt-patch', 'stitched-felt'],
  'stitched-felt': ['felt-patch', 'stitched-felt'],
  'desk-platformer': ['desk-platformer'],
};

function getBasePrefix(): string {
  const raw = (import.meta as unknown as { env?: { BASE_URL?: string } }).env?.BASE_URL;
  if (!raw || raw === './') return './';
  return raw.endsWith('/') ? raw : `${raw}/`;
}

export function resolveAssetUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  if (/^(https?:|data:|blob:|\.)/i.test(url)) return url;
  const base = getBasePrefix();
  const stripped = url.replace(/^\/+/, '');
  return `${base}${stripped}`;
}

function normalizeStylePackUrls(pack: StylePack): StylePack {
  const copy = cloneStylePack(pack);
  if (copy.assets.referenceImage) {
    copy.assets.referenceImage.url = resolveAssetUrl(copy.assets.referenceImage.url);
  }
  copy.assets.spriteSheet.url = resolveAssetUrl(copy.assets.spriteSheet.url);
  copy.assets.spriteSheet.keyedUrl = resolveAssetUrl(copy.assets.spriteSheet.keyedUrl);
  copy.assets.backdropStrip.url = resolveAssetUrl(copy.assets.backdropStrip.url);
  if (copy.assets.terrainStrip) {
    copy.assets.terrainStrip.url = resolveAssetUrl(copy.assets.terrainStrip.url);
  }
  return copy;
}

function normalizeUiAssetsUrls(manifest: UiAssetsManifest): UiAssetsManifest {
  return {
    cabinetFrame: {
      ...manifest.cabinetFrame,
      url: resolveAssetUrl(manifest.cabinetFrame.url),
    },
    dropzoneCard: {
      ...manifest.dropzoneCard,
      url: resolveAssetUrl(manifest.dropzoneCard.url),
    },
    endCardBackdrop: {
      ...manifest.endCardBackdrop,
      url: resolveAssetUrl(manifest.endCardBackdrop.url),
    },
  };
}

export interface LoadedCatalog {
  defaultStyleId: string;
  styles: StylePack[];
  uiAssets: UiAssetsManifest;
}

export class StyleCatalog {
  private styles: StylePack[];
  private uiAssets: UiAssetsManifest;
  private defaultStyleId: string;

  constructor(initialStyles: StylePack[] = PLACEHOLDER_STYLE_PACKS) {
    this.styles = initialStyles.map(cloneStylePack);
    this.uiAssets = structuredClone(DEFAULT_UI_ASSETS_MANIFEST);
    this.defaultStyleId = this.styles[0]?.id ?? 'ballpoint-doodle';
  }

  getStyles(): StylePack[] {
    return this.styles;
  }

  getDefaultStyleId(): string {
    return this.defaultStyleId;
  }

  getUiAssets(): UiAssetsManifest {
    return this.uiAssets;
  }

  listStyleIds(): string[] {
    return this.styles.map((s) => s.id);
  }

  upsertStyle(pack: StylePack): void {
    const idx = this.styles.findIndex((s) => s.id === pack.id);
    if (idx >= 0) {
      this.styles[idx] = cloneStylePack(pack);
    } else {
      this.styles.push(cloneStylePack(pack));
    }
  }

  /**
   * Resolves a style pack by exact ID or reconciled alias (docs/CONTRACT.md §2).
   */
  resolveStyle(idOrAlias: string): StylePack | null {
    const clean = idOrAlias.trim().toLowerCase();
    const direct = this.styles.find((s) => s.id.toLowerCase() === clean);
    if (direct) return direct;

    const candidates = STYLE_ALIASES[clean] ?? [];
    for (const candidate of candidates) {
      const hit = this.styles.find((s) => s.id.toLowerCase() === candidate);
      if (hit) return hit;
    }

    return null;
  }

  /**
   * Fetches `/assets/styles/index.json` and `/assets/ui/manifest.json` from the Vite
   * dev server (port 5415) or pipeline server. Merges seamlessly while retaining
   * canonical fallback packs if the files are not yet generated.
   */
  async loadFromAssets(): Promise<LoadedCatalog> {
    await Promise.all([this.loadStylesIndex(), this.loadUiManifest()]);
    return {
      defaultStyleId: this.defaultStyleId,
      styles: this.styles,
      uiAssets: this.uiAssets,
    };
  }

  private async loadStylesIndex(): Promise<void> {
    try {
      const indexUrl = resolveAssetUrl('/assets/styles/index.json') ?? './assets/styles/index.json';
      const res = await fetch(indexUrl, { cache: 'no-cache' });
      if (!res.ok) return;
      const payload = (await res.json()) as {
        defaultStyleId?: string;
        styles?: Array<StylePack | string>;
      };
      if (!payload || !Array.isArray(payload.styles) || payload.styles.length === 0) return;

      const loaded: StylePack[] = [];
      for (const entry of payload.styles) {
        if (typeof entry === 'string') {
          const rawUrl = entry.startsWith('/') ? entry : `/assets/styles/${entry}`;
          const url = resolveAssetUrl(rawUrl) ?? rawUrl;
          const itemRes = await fetch(url, { cache: 'no-cache' });
          if (itemRes.ok) {
            loaded.push(normalizeStylePackUrls((await itemRes.json()) as StylePack));
          }
        } else if (entry && typeof entry === 'object' && typeof entry.id === 'string') {
          loaded.push(normalizeStylePackUrls(entry));
        }
      }

      if (loaded.length > 0) {
        this.styles = loaded;
        if (payload.defaultStyleId && this.resolveStyle(payload.defaultStyleId)) {
          this.defaultStyleId = this.resolveStyle(payload.defaultStyleId)!.id;
        } else {
          this.defaultStyleId = loaded[0].id;
        }
      }
    } catch {
      // Retain built-in placeholder packs cleanly
    }
  }

  private async loadUiManifest(): Promise<void> {
    try {
      const uiUrl = resolveAssetUrl('/assets/ui/manifest.json') ?? './assets/ui/manifest.json';
      const res = await fetch(uiUrl, { cache: 'no-cache' });
      if (!res.ok) return;
      const manifest = (await res.json()) as Partial<UiAssetsManifest>;
      this.uiAssets = normalizeUiAssetsUrls({
        cabinetFrame: manifest.cabinetFrame ?? this.uiAssets.cabinetFrame,
        dropzoneCard: manifest.dropzoneCard ?? this.uiAssets.dropzoneCard,
        endCardBackdrop: manifest.endCardBackdrop ?? this.uiAssets.endCardBackdrop,
      });
    } catch {
      // Retain default placeholder UI surface manifest
    }
  }
}
