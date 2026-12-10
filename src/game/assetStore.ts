import type { SpriteSheetAsset, StylePack } from './types';

export interface LoadedImageEntry {
  url: string;
  status: 'loading' | 'ready' | 'error';
  image: HTMLImageElement | HTMLCanvasElement | null;
}

/**
 * Non-blocking image loader and cache so hot-swapping style packs mid-jump
 * NEVER stalls requestAnimationFrame or physics.
 *
 * Also supports an optional fallback client-side matte keyer + die-cut cream border
 * if an opaque NB3 JPG is passed directly without a pre-keyed PNG from worker-pipeline.
 */
export class AssetStore {
  private readonly cache = new Map<string, LoadedImageEntry>();
  private readonly keyedCache = new Map<string, HTMLCanvasElement>();

  preloadPack(pack: StylePack): void {
    const sheet = pack.assets.spriteSheet;
    const sheetUrl = sheet.keyedUrl || sheet.url;
    if (!sheet.placeholder && sheetUrl) {
      this.ensureImage(sheetUrl, () => {
        if (
          !sheet.keyedUrl &&
          sheet.url &&
          sheet.applyDieCutBorder
        ) {
          this.buildFallbackKeyedSheet(sheet, pack.manifest.palette.stickerBorder, pack.manifest.stickerBorderPx);
        }
      });
    }
    if (!pack.assets.backdropStrip.placeholder && pack.assets.backdropStrip.url) {
      this.ensureImage(pack.assets.backdropStrip.url);
    }
    if (pack.assets.terrainStrip && !pack.assets.terrainStrip.placeholder && pack.assets.terrainStrip.url) {
      this.ensureImage(pack.assets.terrainStrip.url);
    }
    if (pack.assets.referenceImage && !pack.assets.referenceImage.placeholder && pack.assets.referenceImage.url) {
      this.ensureImage(pack.assets.referenceImage.url);
    }
  }

  ensureImage(url: string, onLoad?: () => void): LoadedImageEntry {
    const existing = this.cache.get(url);
    if (existing) {
      if (existing.status === 'ready' && onLoad) {
        onLoad();
      }
      return existing;
    }

    const entry: LoadedImageEntry = {
      url,
      status: 'loading',
      image: null,
    };
    this.cache.set(url, entry);

    if (typeof Image === 'undefined') {
      return entry;
    }

    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      entry.status = 'ready';
      entry.image = img;
      onLoad?.();
    };
    img.onerror = () => {
      entry.status = 'error';
      entry.image = null;
    };
    img.src = url;
    return entry;
  }

  getImage(url: string | null | undefined): HTMLImageElement | HTMLCanvasElement | null {
    if (!url) return null;
    const entry = this.cache.get(url);
    if (!entry) {
      this.ensureImage(url);
      return null;
    }
    return entry.status === 'ready' ? entry.image : null;
  }

  getSpriteSheetImage(sheet: SpriteSheetAsset, stickerBorderHex: string, borderPx: number): HTMLImageElement | HTMLCanvasElement | null {
    if (sheet.placeholder) return null;
    if (sheet.keyedUrl) {
      return this.getImage(sheet.keyedUrl);
    }
    if (!sheet.url) return null;

    const keyId = `${sheet.url}::${sheet.matteColor}::${borderPx}`;
    const existingKeyed = this.keyedCache.get(keyId);
    if (existingKeyed) return existingKeyed;

    const raw = this.getImage(sheet.url);
    if (!raw) return null;

    if (sheet.applyDieCutBorder) {
      return this.buildFallbackKeyedSheet(sheet, stickerBorderHex, borderPx) ?? raw;
    }
    return raw;
  }

  /**
   * Client-side fallback matte flood-fill + 1px erosion + spill suppression + die-cut sticker border
   * when an opaque NB3 JPG is loaded directly without pre-keying.
   */
  private buildFallbackKeyedSheet(
    sheet: SpriteSheetAsset,
    stickerBorderHex: string,
    borderPx: number,
  ): HTMLCanvasElement | null {
    if (!sheet.url || typeof document === 'undefined') return null;
    const keyId = `${sheet.url}::${sheet.matteColor}::${borderPx}`;
    const cached = this.keyedCache.get(keyId);
    if (cached) return cached;

    const raw = this.getImage(sheet.url);
    if (!raw) return null;

    const width = raw instanceof HTMLImageElement ? raw.naturalWidth : raw.width;
    const height = raw instanceof HTMLImageElement ? raw.naturalHeight : raw.height;
    if (width <= 0 || height <= 0) return null;

    try {
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) return null;

      ctx.drawImage(raw, 0, 0);
      const imgData = ctx.getImageData(0, 0, width, height);
      const data = imgData.data;

      const matte = parseHexColor(sheet.matteColor);
      const border = parseHexColor(stickerBorderHex);
      const total = width * height;
      const isBg = new Uint8Array(total);
      const queue = new Int32Array(total);
      let head = 0;
      let tail = 0;

      const thresholdSq = 68 * 68;
      const matchesMatte = (idx: number): boolean => {
        const p = idx * 4;
        const dr = data[p] - matte.r;
        const dg = data[p + 1] - matte.g;
        const db = data[p + 2] - matte.b;
        return dr * dr + dg * dg + db * db <= thresholdSq;
      };

      // Seed flood-fill from cell boundaries of the grid
      const cellW = Math.max(1, Math.floor(width / Math.max(1, sheet.grid.cols)));
      const cellH = Math.max(1, Math.floor(height / Math.max(1, sheet.grid.rows)));

      const trySeed = (x: number, y: number) => {
        if (x < 0 || y < 0 || x >= width || y >= height) return;
        const idx = y * width + x;
        if (isBg[idx]) return;
        if (matchesMatte(idx)) {
          isBg[idx] = 1;
          queue[tail++] = idx;
        }
      };

      for (let x = 0; x < width; x++) {
        trySeed(x, 0);
        trySeed(x, height - 1);
        for (let r = 1; r < sheet.grid.rows; r++) {
          trySeed(x, r * cellH);
          trySeed(x, r * cellH - 1);
        }
      }
      for (let y = 0; y < height; y++) {
        trySeed(0, y);
        trySeed(width - 1, y);
        for (let c = 1; c < sheet.grid.cols; c++) {
          trySeed(c * cellW, y);
          trySeed(c * cellW - 1, y);
        }
      }

      while (head < tail) {
        const idx = queue[head++];
        const x = idx % width;
        const y = (idx - x) / width;
        if (x > 0) trySeed(x - 1, y);
        if (x + 1 < width) trySeed(x + 1, y);
        if (y > 0) trySeed(x, y - 1);
        if (y + 1 < height) trySeed(x, y + 1);
      }

      // 1px erosion to kill JPG fringe + spill suppression on surviving edge pixels
      const alphaMask = new Uint8Array(total);
      for (let i = 0; i < total; i++) {
        if (isBg[i]) {
          alphaMask[i] = 0;
          continue;
        }
        const x = i % width;
        const y = (i - x) / width;
        const touchesBg =
          (x > 0 && isBg[i - 1]) ||
          (x + 1 < width && isBg[i + 1]) ||
          (y > 0 && isBg[i - width]) ||
          (y + 1 < height && isBg[i + width]);
        alphaMask[i] = touchesBg ? 0 : 255;
      }

      // Apply matte removal
      for (let i = 0; i < total; i++) {
        if (alphaMask[i] === 0) {
          data[i * 4 + 3] = 0;
        }
      }

      // Optional die-cut cream sticker border (dilate fg mask by borderPx)
      const radius = Math.max(0, Math.min(8, Math.round(borderPx)));
      if (radius > 0) {
        const dilated = new Uint8Array(alphaMask);
        for (let step = 0; step < radius; step++) {
          const prev = new Uint8Array(dilated);
          for (let y = 1; y < height - 1; y++) {
            const row = y * width;
            for (let x = 1; x < width - 1; x++) {
              const i = row + x;
              if (prev[i]) continue;
              if (prev[i - 1] || prev[i + 1] || prev[i - width] || prev[i + width]) {
                dilated[i] = 255;
              }
            }
          }
        }
        for (let i = 0; i < total; i++) {
          if (dilated[i] && !alphaMask[i]) {
            const p = i * 4;
            data[p] = border.r;
            data[p + 1] = border.g;
            data[p + 2] = border.b;
            data[p + 3] = 255;
          }
        }
      }

      ctx.putImageData(imgData, 0, 0);
      this.keyedCache.set(keyId, canvas);
      return canvas;
    } catch {
      return null;
    }
  }
}

function parseHexColor(hex: string): { r: number; g: number; b: number } {
  const clean = hex.replace('#', '').trim();
  if (clean.length === 6) {
    return {
      r: parseInt(clean.slice(0, 2), 16) || 0,
      g: parseInt(clean.slice(2, 4), 16) || 0,
      b: parseInt(clean.slice(4, 6), 16) || 0,
    };
  }
  return { r: 250, g: 247, b: 240 };
}
