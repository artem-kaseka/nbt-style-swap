import {
  deltaE76,
  hexToLab,
  hexToRgb,
  rgbToHex,
  rgbToLab,
} from '../neon/antiPalette.ts';
import { SPRITE_IDS, type SpriteId, type SpriteRegion } from '../neon/types.ts';
import { DEFAULT_SPRITE_GRID, DEFAULT_SPRITE_REGIONS } from './promptBuilder.ts';
import type {
  CutoutOptions,
  CutoutSheetResult,
  CutoutSpriteResult,
  RgbaImage,
  SpriteBounds,
} from './types.ts';

function nowMs(): number {
  return typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now()
    : Date.now();
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function clamp255(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : Math.round(v);
}

/**
 * 1D squared Euclidean distance transform (Felzenszwalb & Huttenlocher, 2012)
 * in O(n) time. Used in 2 passes (columns then rows) to compute exact 2D EDT.
 */
function edt1d(
  f: Float32Array,
  n: number,
  out: Float32Array,
  v: Int32Array,
  z: Float32Array,
): void {
  const INF = 1e12;
  let k = 0;
  v[0] = 0;
  z[0] = -INF;
  z[1] = INF;

  for (let q = 1; q < n; q++) {
    let s =
      ((f[q] + q * q) - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
    while (s <= z[k]) {
      k--;
      s =
        ((f[q] + q * q) - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
    }
    k++;
    v[k] = q;
    z[k] = s;
    z[k + 1] = INF;
  }

  k = 0;
  for (let q = 0; q < n; q++) {
    while (z[k + 1] < q) {
      k++;
    }
    const dx = q - v[k];
    out[q] = dx * dx + f[v[k]];
  }
}

/**
 * Exact 2D Euclidean Distance Transform from a binary mask (1 = inside, 0 = outside).
 * Returns Euclidean pixel distance from every pixel to the nearest `mask[i] === 1` pixel.
 */
export function computeEuclideanDistanceField(
  mask: Uint8Array,
  width: number,
  height: number,
): Float32Array {
  const INF = 1e12;
  const total = width * height;
  const tmp = new Float32Array(total);
  const dist = new Float32Array(total);

  const maxDim = Math.max(width, height);
  const f = new Float32Array(maxDim);
  const out = new Float32Array(maxDim);
  const v = new Int32Array(maxDim);
  const z = new Float32Array(maxDim + 1);

  // Pass 1: columns
  for (let x = 0; x < width; x++) {
    for (let y = 0; y < height; y++) {
      f[y] = mask[y * width + x] ? 0 : INF;
    }
    edt1d(f, height, out, v, z);
    for (let y = 0; y < height; y++) {
      tmp[y * width + x] = out[y];
    }
  }

  // Pass 2: rows
  for (let y = 0; y < height; y++) {
    const rowOff = y * width;
    for (let x = 0; x < width; x++) {
      f[x] = tmp[rowOff + x];
    }
    edt1d(f, width, out, v, z);
    for (let x = 0; x < width; x++) {
      dist[rowOff + x] = Math.sqrt(out[x]);
    }
  }

  return dist;
}

/**
 * Calibrates the actual rendered solid matte color from the outer 2px border
 * of an image or sprite cell to absorb JPG quantization drift from NB3 output.
 */
function calibrateMatteFromBorder(
  image: RgbaImage,
  declaredMatteHex: string,
): { r: number; g: number; b: number; l: number; a: number; bLab: number; hex: string } {
  const declaredRgb = hexToRgb(declaredMatteHex);
  const declaredLab = hexToLab(declaredMatteHex);
  const { width, height, data } = image;

  let sumR = 0;
  let sumG = 0;
  let sumB = 0;
  let count = 0;

  const samplePixel = (x: number, y: number) => {
    const idx = (y * width + x) * 4;
    if (data[idx + 3] < 128) return;
    const r = data[idx];
    const g = data[idx + 1];
    const b = data[idx + 2];
    const lab = rgbToLab(r, g, b);
    if (deltaE76(lab, declaredLab) <= 44) {
      sumR += r;
      sumG += g;
      sumB += b;
      count++;
    }
  };

  const borderDepth = Math.min(2, Math.floor(Math.min(width, height) / 4));
  for (let d = 0; d < borderDepth; d++) {
    for (let x = d; x < width - d; x++) {
      samplePixel(x, d);
      samplePixel(x, height - 1 - d);
    }
    for (let y = d + 1; y < height - 1 - d; y++) {
      samplePixel(d, y);
      samplePixel(width - 1 - d, y);
    }
  }

  if (count < 8) {
    return {
      r: declaredRgb.r,
      g: declaredRgb.g,
      b: declaredRgb.b,
      l: declaredLab.l,
      a: declaredLab.a,
      bLab: declaredLab.b,
      hex: declaredMatteHex.toLowerCase(),
    };
  }

  const r = sumR / count;
  const g = sumG / count;
  const b = sumB / count;
  const lab = rgbToLab(r, g, b);
  return {
    r,
    g,
    b,
    l: lab.l,
    a: lab.a,
    bLab: lab.b,
    hex: rgbToHex(r, g, b),
  };
}

/**
 * Performs morphological alpha edge erosion to shave off compressed JPG matte ringing.
 */
function erodeAlpha(
  alpha: Float32Array,
  width: number,
  height: number,
  radiusPx: number,
): Float32Array {
  if (radiusPx <= 0.01) return alpha;

  const rInt = Math.floor(radiusPx);
  const frac = radiusPx - rInt;
  const rMax = Math.ceil(radiusPx);

  const offsetsInt: Array<[number, number]> = [];
  const offsetsCeil: Array<[number, number]> = [];

  for (let dy = -rMax; dy <= rMax; dy++) {
    for (let dx = -rMax; dx <= rMax; dx++) {
      const d = Math.hypot(dx, dy);
      if (d <= rInt + 0.001) offsetsInt.push([dx, dy]);
      if (d <= rMax + 0.001) offsetsCeil.push([dx, dy]);
    }
  }

  const out = new Float32Array(width * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = y * width + x;
      const center = alpha[idx];
      if (center <= 0.001) {
        out[idx] = 0;
        continue;
      }

      let minInt = center;
      if (rInt > 0) {
        for (let k = 0; k < offsetsInt.length; k++) {
          const nx = x + offsetsInt[k][0];
          const ny = y + offsetsInt[k][1];
          const val =
            nx < 0 || nx >= width || ny < 0 || ny >= height
              ? 0
              : alpha[ny * width + nx];
          if (val < minInt) minInt = val;
        }
      }

      if (frac <= 0.001) {
        out[idx] = minInt;
      } else {
        let minCeil = minInt;
        for (let k = 0; k < offsetsCeil.length; k++) {
          const nx = x + offsetsCeil[k][0];
          const ny = y + offsetsCeil[k][1];
          const val =
            nx < 0 || nx >= width || ny < 0 || ny >= height
              ? 0
              : alpha[ny * width + nx];
          if (val < minCeil) minCeil = val;
        }
        out[idx] = minInt * (1 - frac) + minCeil * frac;
      }
    }
  }

  return out;
}

/**
 * Runs the complete LAB flood-fill + edge erosion + chroma spill suppression +
 * die-cut sticker border (or palette outline) cut-out pipeline on a single sprite image.
 */
export function cutoutSingleSprite(
  image: RgbaImage,
  options: CutoutOptions,
): CutoutSpriteResult {
  const t0 = nowMs();
  const { width, height, data } = image;
  const total = width * height;

  const innerDeltaE = options.innerDeltaE ?? 18;
  const outerDeltaE = Math.max(innerDeltaE + 4, options.outerDeltaE ?? 34);
  const erodeRadiusPx = options.erodeRadiusPx ?? 1.5;
  const spillBandPx = options.spillBandPx ?? 3;
  const spillStrength = options.spillStrength ?? 0.85;
  const removeInteriorMatteHoles = options.removeInteriorMatteHoles ?? false;
  const borderMode = options.borderMode ?? 'sticker';
  const stickerBorderPx = options.stickerBorderPx ?? 6;
  const stickerBorderRgb = hexToRgb(options.stickerBorderColor ?? '#f7f1e3');
  const outlineRgb = hexToRgb(options.outlineColor ?? '#1a1a24');
  const outlinePx = options.outlinePx ?? 3;
  const shadowEnabled = options.shadowEnabled ?? true;
  const shadowOffsetX = options.shadowOffsetX ?? 0;
  const shadowOffsetY = options.shadowOffsetY ?? 3;
  const shadowBlurPx = options.shadowBlurPx ?? 4;
  const shadowAlpha = options.shadowAlpha ?? 0.28;

  // 1. Calibrate rendered matte LAB from cell outer border
  const matte = calibrateMatteFromBorder(image, options.matteColor);
  const matteLab = { l: matte.l, a: matte.a, b: matte.bLab };

  // Precompute LAB distance to calibrated matte for all pixels
  const distToMatte = new Float32Array(total);
  const labA = new Float32Array(total);
  const labB = new Float32Array(total);

  for (let i = 0; i < total; i++) {
    const p = i * 4;
    if (data[p + 3] < 16) {
      distToMatte[i] = 0;
      continue;
    }
    const lab = rgbToLab(data[p], data[p + 1], data[p + 2]);
    labA[i] = lab.a;
    labB[i] = lab.b;
    distToMatte[i] = deltaE76(lab, matteLab);
  }

  // 2. Border-seeded CIE-LAB flood-fill (protects enclosed interior regions!)
  const visited = new Uint8Array(total);
  const queue = new Int32Array(total);
  let qHead = 0;
  let qTail = 0;

  const trySeed = (x: number, y: number) => {
    const idx = y * width + x;
    if (visited[idx]) return;
    if (distToMatte[idx] <= outerDeltaE) {
      visited[idx] = 1;
      queue[qTail++] = idx;
    }
  };

  for (let x = 0; x < width; x++) {
    trySeed(x, 0);
    trySeed(x, height - 1);
  }
  for (let y = 1; y < height - 1; y++) {
    trySeed(0, y);
    trySeed(width - 1, y);
  }

  while (qHead < qTail) {
    const cur = queue[qHead++];
    const cx = cur % width;
    const cy = (cur - cx) / width;

    if (cx > 0) {
      const n = cur - 1;
      if (!visited[n] && distToMatte[n] <= outerDeltaE) {
        visited[n] = 1;
        queue[qTail++] = n;
      }
    }
    if (cx + 1 < width) {
      const n = cur + 1;
      if (!visited[n] && distToMatte[n] <= outerDeltaE) {
        visited[n] = 1;
        queue[qTail++] = n;
      }
    }
    if (cy > 0) {
      const n = cur - width;
      if (!visited[n] && distToMatte[n] <= outerDeltaE) {
        visited[n] = 1;
        queue[qTail++] = n;
      }
    }
    if (cy + 1 < height) {
      const n = cur + width;
      if (!visited[n] && distToMatte[n] <= outerDeltaE) {
        visited[n] = 1;
        queue[qTail++] = n;
      }
    }
  }

  const rawAlpha = new Float32Array(total);
  let removedMattePixels = 0;
  for (let i = 0; i < total; i++) {
    const srcA = data[i * 4 + 3] / 255;
    const d = distToMatte[i];
    const isMatteHole = removeInteriorMatteHoles && !visited[i] && d <= outerDeltaE;
    if (!visited[i] && !isMatteHole) {
      rawAlpha[i] = srcA;
    } else {
      if (d <= innerDeltaE) {
        rawAlpha[i] = 0;
        removedMattePixels++;
      } else {
        const feather = clamp01((d - innerDeltaE) / (outerDeltaE - innerDeltaE));
        rawAlpha[i] = srcA * feather;
        if (feather < 0.5) removedMattePixels++;
      }
    }
  }

  // 3. Morphological alpha edge erosion (shaves off JPG edge halos)
  const fgAlpha = erodeAlpha(rawAlpha, width, height, erodeRadiusPx);

  // Build transparent matte mask & solid foreground mask
  const matteMask = new Uint8Array(total);
  const fgMask = new Uint8Array(total);
  for (let i = 0; i < total; i++) {
    if (fgAlpha[i] < 0.15) matteMask[i] = 1;
    if (fgAlpha[i] >= 0.45) fgMask[i] = 1;
  }

  // 4. LAB Chromaticity Spill Suppression along boundary band
  const distFromMatte = computeEuclideanDistanceField(matteMask, width, height);
  const fgRgb = new Uint8ClampedArray(data); // working copy
  let despilledPixels = 0;

  const matteChromaLen = Math.hypot(matte.a, matte.bLab);
  const matteDirA = matteChromaLen > 1e-4 ? matte.a / matteChromaLen : 0;
  const matteDirB = matteChromaLen > 1e-4 ? matte.bLab / matteChromaLen : 0;

  if (spillBandPx > 0 && spillStrength > 0 && matteChromaLen > 10) {
    const searchR = Math.max(2, Math.ceil(spillBandPx) + 1);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const i = y * width + x;
        if (fgAlpha[i] <= 0.05) continue;
        const dMatte = distFromMatte[i];
        if (dMatte > spillBandPx) continue;

        // Project pixel's (a, b) chromaticity onto matte chromaticity direction
        const proj = labA[i] * matteDirA + labB[i] * matteDirB;
        if (proj <= 6) continue;

        const proximity = 1 - dMatte / (spillBandPx + 0.5);
        const spillFactor = clamp01(
          (proj / matteChromaLen) * proximity * spillStrength * 1.4,
        );
        if (spillFactor <= 0.04) continue;

        // Sample nearest clean interior foreground pixels (outside spill band)
        let nr = 0;
        let ng = 0;
        let nb = 0;
        let nWeight = 0;

        for (let dy = -searchR; dy <= searchR; dy++) {
          const ny = y + dy;
          if (ny < 0 || ny >= height) continue;
          for (let dx = -searchR; dx <= searchR; dx++) {
            const nx = x + dx;
            if (nx < 0 || nx >= width) continue;
            const ni = ny * width + nx;
            if (fgAlpha[ni] > 0.85 && distFromMatte[ni] > spillBandPx * 0.85) {
              const w = 1 / (1 + dx * dx + dy * dy);
              nr += data[ni * 4] * w;
              ng += data[ni * 4 + 1] * w;
              nb += data[ni * 4 + 2] * w;
              nWeight += w;
            }
          }
        }

        const p = i * 4;
        if (nWeight > 0) {
          const ir = nr / nWeight;
          const ig = ng / nWeight;
          const ib = nb / nWeight;
          fgRgb[p] = clamp255(data[p] * (1 - spillFactor) + ir * spillFactor);
          fgRgb[p + 1] = clamp255(
            data[p + 1] * (1 - spillFactor) + ig * spillFactor,
          );
          fgRgb[p + 2] = clamp255(
            data[p + 2] * (1 - spillFactor) + ib * spillFactor,
          );
        } else {
          // Neutralize toward luminance when sprite is very thin
          const luma = 0.299 * data[p] + 0.587 * data[p + 1] + 0.114 * data[p + 2];
          fgRgb[p] = clamp255(data[p] * (1 - spillFactor) + luma * spillFactor);
          fgRgb[p + 1] = clamp255(
            data[p + 1] * (1 - spillFactor) + luma * spillFactor,
          );
          fgRgb[p + 2] = clamp255(
            data[p + 2] * (1 - spillFactor) + luma * spillFactor,
          );
        }
        despilledPixels++;
      }
    }
  }

  // 5. Die-cut sticker border (6 px cream edge + shadow) or palette outline via exact 2D EDT
  const outData = new Uint8ClampedArray(total * 4);
  const distFromFg =
    borderMode === 'clean'
      ? null
      : computeEuclideanDistanceField(fgMask, width, height);

  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;
  let opaquePixels = 0;

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      const p = i * 4;
      const fa = fgAlpha[i];

      let compR = 0;
      let compG = 0;
      let compB = 0;
      let compA = 0;

      if (borderMode === 'sticker' && distFromFg) {
        // Layer 0: Soft drop shadow beneath die-cut sticker
        if (shadowEnabled) {
          const sx = Math.round(x - shadowOffsetX);
          const sy = Math.round(y - shadowOffsetY);
          if (sx >= 0 && sx < width && sy >= 0 && sy < height) {
            const sd = distFromFg[sy * width + sx];
            const shadowDist = sd - stickerBorderPx;
            if (shadowDist < shadowBlurPx) {
              const sFactor =
                shadowDist <= 0
                  ? 1
                  : Math.pow(1 - shadowDist / shadowBlurPx, 1.8);
              const sa = sFactor * shadowAlpha;
              compR = 16;
              compG = 18;
              compB = 28;
              compA = sa;
            }
          }
        }

        // Layer 1: Crisp anti-aliased 6px cream die-cut sticker edge
        const dFg = distFromFg[i];
        const borderA = clamp01(stickerBorderPx + 0.5 - dFg);
        if (borderA > 0) {
          const invB = 1 - borderA;
          const outA = borderA + compA * invB;
          if (outA > 0) {
            compR =
              (stickerBorderRgb.r * borderA + compR * compA * invB) / outA;
            compG =
              (stickerBorderRgb.g * borderA + compG * compA * invB) / outA;
            compB =
              (stickerBorderRgb.b * borderA + compB * compA * invB) / outA;
            compA = outA;
          }
        }
      } else if (borderMode === 'palette-outline' && distFromFg) {
        const dFg = distFromFg[i];
        const borderA = clamp01(outlinePx + 0.5 - dFg);
        if (borderA > 0) {
          compR = outlineRgb.r;
          compG = outlineRgb.g;
          compB = outlineRgb.b;
          compA = borderA;
        }
      }

      // Layer 2: Eroded + despilled foreground art over sticker/outline
      if (fa > 0) {
        const invF = 1 - fa;
        const outA = fa + compA * invF;
        if (outA > 0) {
          compR = (fgRgb[p] * fa + compR * compA * invF) / outA;
          compG = (fgRgb[p + 1] * fa + compG * compA * invF) / outA;
          compB = (fgRgb[p + 2] * fa + compB * compA * invF) / outA;
          compA = outA;
        }
      }

      const finalA = clamp255(compA * 255);
      outData[p] = clamp255(compR);
      outData[p + 1] = clamp255(compG);
      outData[p + 2] = clamp255(compB);
      outData[p + 3] = finalA;

      if (finalA > 16) {
        opaquePixels++;
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
      }
    }
  }

  const bounds: SpriteBounds =
    opaquePixels > 0
      ? {
          x: minX,
          y: minY,
          w: maxX - minX + 1,
          h: maxY - minY + 1,
          pivotX: Number((((minX + maxX) * 0.5) / width).toFixed(4)),
          pivotY: Number(((maxY + 1) / height).toFixed(4)),
          opaquePixels,
        }
      : {
          x: 0,
          y: 0,
          w: 0,
          h: 0,
          pivotX: 0.5,
          pivotY: 1,
          opaquePixels: 0,
        };

  return {
    image: { width, height, data: outData },
    calibratedMatteHex: matte.hex,
    bounds,
    removedMattePixels,
    despilledPixels,
    elapsedMs: Number((nowMs() - t0).toFixed(2)),
  };
}

/**
 * Extracts a sub-rectangle from an RGBA image.
 */
export function cropRgbaRegion(
  sheet: RgbaImage,
  region: SpriteRegion,
): { cell: RgbaImage; px: number; py: number } {
  const px = Math.max(0, Math.round(region.x * sheet.width));
  const py = Math.max(0, Math.round(region.y * sheet.height));
  const cw = Math.max(1, Math.min(sheet.width - px, Math.round(region.w * sheet.width)));
  const ch = Math.max(1, Math.min(sheet.height - py, Math.round(region.h * sheet.height)));

  const cellData = new Uint8ClampedArray(cw * ch * 4);
  for (let y = 0; y < ch; y++) {
    const srcStart = ((py + y) * sheet.width + px) * 4;
    const dstStart = y * cw * 4;
    cellData.set(sheet.data.subarray(srcStart, srcStart + cw * 4), dstStart);
  }

  return {
    cell: { width: cw, height: ch, data: cellData },
    px,
    py,
  };
}

/**
 * Slices a 4x2 structured NB3 sprite sheet, runs LAB flood-fill + edge erosion +
 * spill suppression + die-cut sticker border independently on every sprite cell,
 * and reassembles both individual sprite cut-outs and a full pre-keyed transparent sheet.
 */
export function cutoutSpriteSheet(
  sheet: RgbaImage,
  options: CutoutOptions,
): CutoutSheetResult {
  const t0 = nowMs();
  const regions = options.regions ?? DEFAULT_SPRITE_REGIONS;
  const keyedData = new Uint8ClampedArray(sheet.width * sheet.height * 4);
  const sprites = {} as Record<SpriteId, CutoutSpriteResult>;
  let calibratedMatteHex = options.matteColor.toLowerCase();

  for (const spriteId of SPRITE_IDS) {
    const region = regions[spriteId];
    const { cell, px, py } = cropRgbaRegion(sheet, region);

    // Platform tile looks crisper with a tighter 3px sticker/outline or full 6px die-cut
    const cellResult = cutoutSingleSprite(cell, options);
    sprites[spriteId] = cellResult;
    if (spriteId === 'hero_idle') {
      calibratedMatteHex = cellResult.calibratedMatteHex;
    }

    // Blit processed cell back into full transparent keyed sheet
    for (let y = 0; y < cell.height; y++) {
      const srcStart = y * cell.width * 4;
      const dstStart = ((py + y) * sheet.width + px) * 4;
      keyedData.set(
        cellResult.image.data.subarray(srcStart, srcStart + cell.width * 4),
        dstStart,
      );
    }
  }

  return {
    keyedSheet: {
      width: sheet.width,
      height: sheet.height,
      data: keyedData,
    },
    sprites,
    calibratedMatteHex,
    totalElapsedMs: Number((nowMs() - t0).toFixed(2)),
  };
}

/**
 * Center-seeded LAB flood-fill cutout for the NB3 arcade cabinet frame bezel:
 * punches out the central solid matte screen window cleanly while preserving
 * the entire outer cabinet frame opaque.
 */
export function cutoutCabinetWindow(
  image: RgbaImage,
  matteColorHex = '#00ff3b',
  innerDeltaE = 20,
  outerDeltaE = 36,
): RgbaImage {
  const { width, height, data } = image;
  const total = width * height;
  const declaredLab = hexToLab(matteColorHex);

  const cx = Math.floor(width / 2);
  const cy = Math.floor(height * 0.44);
  const centerIdx = (cy * width + cx) * 4;
  const seedLab = rgbToLab(data[centerIdx], data[centerIdx + 1], data[centerIdx + 2]);
  const matteLab =
    deltaE76(seedLab, declaredLab) <= 45 ? seedLab : declaredLab;

  const dist = new Float32Array(total);
  for (let i = 0; i < total; i++) {
    const p = i * 4;
    dist[i] = deltaE76(rgbToLab(data[p], data[p + 1], data[p + 2]), matteLab);
  }

  const visited = new Uint8Array(total);
  const queue = new Int32Array(total);
  let head = 0;
  let tail = 0;

  const seed = cy * width + cx;
  if (dist[seed] <= outerDeltaE) {
    visited[seed] = 1;
    queue[tail++] = seed;
  }

  while (head < tail) {
    const cur = queue[head++];
    const x = cur % width;
    const y = (cur - x) / width;
    const neighbors = [
      x > 0 ? cur - 1 : -1,
      x + 1 < width ? cur + 1 : -1,
      y > 0 ? cur - width : -1,
      y + 1 < height ? cur + width : -1,
    ];
    for (let k = 0; k < 4; k++) {
      const n = neighbors[k];
      if (n >= 0 && !visited[n] && dist[n] <= outerDeltaE) {
        visited[n] = 1;
        queue[tail++] = n;
      }
    }
  }

  const rawAlpha = new Float32Array(total);
  for (let i = 0; i < total; i++) {
    if (!visited[i]) {
      rawAlpha[i] = data[i * 4 + 3] / 255;
    } else {
      const d = dist[i];
      rawAlpha[i] =
        d <= innerDeltaE
          ? 0
          : clamp01((d - innerDeltaE) / (outerDeltaE - innerDeltaE));
    }
  }

  const eroded = erodeAlpha(rawAlpha, width, height, 2.0);
  const out = new Uint8ClampedArray(data);
  for (let i = 0; i < total; i++) {
    out[i * 4 + 3] = clamp255(eroded[i] * 255);
  }

  return { width, height, data: out };
}

export { DEFAULT_SPRITE_GRID, DEFAULT_SPRITE_REGIONS };
