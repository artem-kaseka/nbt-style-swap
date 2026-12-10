import type { AntiPaletteSelection, LabColor, RgbColor } from './types.ts';

/**
 * Curated candidate solid matte colors designed for high-chroma LAB flood-fill
 * separation against stylized art sheets (porcelain blues, comic reds/yellows,
 * warm craft felt, ballpoint inks, earthy desk tones).
 */
const CANDIDATE_MATTES: ReadonlyArray<{ name: string; hex: string }> = [
  { name: 'Chroma Electric Lime', hex: '#00ff3b' },
  { name: 'Chroma Vivid Magenta', hex: '#ff00d4' },
  { name: 'Chroma Neon Cyan', hex: '#00f0ff' },
  { name: 'Chroma Acid Chartreuse', hex: '#ccff00' },
  { name: 'Chroma Hot Pink', hex: '#ff148a' },
  { name: 'Chroma Hyper Violet', hex: '#7a00ff' },
  { name: 'Chroma Cobalt Screen', hex: '#0048ff' },
  { name: 'Chroma Signal Orange', hex: '#ff5e00' },
];

export function normalizeHex(hex: string): string {
  const cleaned = hex.trim().replace(/^#/, '');
  if (cleaned.length === 3) {
    return (
      '#' +
      cleaned[0] +
      cleaned[0] +
      cleaned[1] +
      cleaned[1] +
      cleaned[2] +
      cleaned[2]
    ).toLowerCase();
  }
  if (cleaned.length === 6 && /^[0-9a-fA-F]{6}$/.test(cleaned)) {
    return ('#' + cleaned).toLowerCase();
  }
  return '#808080';
}

export function hexToRgb(hex: string): RgbColor {
  const norm = normalizeHex(hex).slice(1);
  return {
    r: parseInt(norm.slice(0, 2), 16),
    g: parseInt(norm.slice(2, 4), 16),
    b: parseInt(norm.slice(4, 6), 16),
  };
}

export function rgbToHex(r: number, g: number, b: number): string {
  const clamp = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
  return (
    '#' +
    clamp(r).toString(16).padStart(2, '0') +
    clamp(g).toString(16).padStart(2, '0') +
    clamp(b).toString(16).padStart(2, '0')
  );
}

function srgbChannelToLinear(channel255: number): number {
  const v = channel255 / 255;
  return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
}

function labPivot(t: number): number {
  return t > 0.008856451679 ? Math.cbrt(t) : 7.787037037 * t + 16 / 116;
}

/**
 * Converts sRGB (0..255) to CIE L*a*b* (D65 illuminant, 2-degree observer).
 */
export function rgbToLab(r: number, g: number, b: number): LabColor {
  const rl = srgbChannelToLinear(r);
  const gl = srgbChannelToLinear(g);
  const bl = srgbChannelToLinear(b);

  // sRGB -> XYZ (D65)
  const x = (rl * 0.4124564 + gl * 0.3575761 + bl * 0.1804375) / 0.95047;
  const y = (rl * 0.2126729 + gl * 0.7151522 + bl * 0.0721750) / 1.0;
  const z = (rl * 0.0193339 + gl * 0.1191920 + bl * 0.9503041) / 1.08883;

  const fx = labPivot(x);
  const fy = labPivot(y);
  const fz = labPivot(z);

  return {
    l: 116 * fy - 16,
    a: 500 * (fx - fy),
    b: 200 * (fy - fz),
  };
}

export function hexToLab(hex: string): LabColor {
  const rgb = hexToRgb(hex);
  return rgbToLab(rgb.r, rgb.g, rgb.b);
}

/**
 * Fast CIE76 Euclidean distance in CIE L*a*b* space.
 */
export function deltaE76(a: LabColor, b: LabColor): number {
  const dl = a.l - b.l;
  const da = a.a - b.a;
  const db = a.b - b.b;
  return Math.sqrt(dl * dl + da * da + db * db);
}

/**
 * Perceptual CIEDE2000 distance for accurate anti-palette matte selection.
 */
export function deltaE2000(c1: LabColor, c2: LabColor): number {
  const rad = Math.PI / 180;
  const deg = 180 / Math.PI;

  const avgL = (c1.l + c2.l) * 0.5;
  const C1 = Math.sqrt(c1.a * c1.a + c1.b * c1.b);
  const C2 = Math.sqrt(c2.a * c2.a + c2.b * c2.b);
  const avgC = (C1 + C2) * 0.5;

  const avgC7 = Math.pow(avgC, 7);
  const G = 0.5 * (1 - Math.sqrt(avgC7 / (avgC7 + Math.pow(25, 7))));

  const a1p = (1 + G) * c1.a;
  const a2p = (1 + G) * c2.a;
  const C1p = Math.sqrt(a1p * a1p + c1.b * c1.b);
  const C2p = Math.sqrt(a2p * a2p + c2.b * c2.b);
  const avgCp = (C1p + C2p) * 0.5;

  const atanDeg = (y: number, x: number): number => {
    if (x === 0 && y === 0) return 0;
    const angle = Math.atan2(y, x) * deg;
    return angle >= 0 ? angle : angle + 360;
  };

  const h1p = atanDeg(c1.b, a1p);
  const h2p = atanDeg(c2.b, a2p);

  const dLp = c2.l - c1.l;
  const dCp = C2p - C1p;

  let dhp = 0;
  if (C1p * C2p !== 0) {
    if (Math.abs(h2p - h1p) <= 180) {
      dhp = h2p - h1p;
    } else if (h2p - h1p > 180) {
      dhp = h2p - h1p - 360;
    } else {
      dhp = h2p - h1p + 360;
    }
  }
  const dHp = 2 * Math.sqrt(C1p * C2p) * Math.sin((dhp * 0.5) * rad);

  let avgHp = h1p + h2p;
  if (C1p * C2p !== 0) {
    if (Math.abs(h1p - h2p) <= 180) {
      avgHp = (h1p + h2p) * 0.5;
    } else if (h1p + h2p < 360) {
      avgHp = (h1p + h2p + 360) * 0.5;
    } else {
      avgHp = (h1p + h2p - 360) * 0.5;
    }
  }

  const T =
    1 -
    0.17 * Math.cos((avgHp - 30) * rad) +
    0.24 * Math.cos((2 * avgHp) * rad) +
    0.32 * Math.cos((3 * avgHp + 6) * rad) -
    0.2 * Math.cos((4 * avgHp - 63) * rad);

  const avgLMinus50Sq = (avgL - 50) * (avgL - 50);
  const SL = 1 + (0.015 * avgLMinus50Sq) / Math.sqrt(20 + avgLMinus50Sq);
  const SC = 1 + 0.045 * avgCp;
  const SH = 1 + 0.015 * avgCp * T;

  const dTheta = 30 * Math.exp(-Math.pow((avgHp - 275) / 25, 2));
  const avgCp7 = Math.pow(avgCp, 7);
  const RC = 2 * Math.sqrt(avgCp7 / (avgCp7 + Math.pow(25, 7)));
  const RT = -RC * Math.sin((2 * dTheta) * rad);

  const termL = dLp / SL;
  const termC = dCp / SC;
  const termH = dHp / SH;

  return Math.sqrt(
    termL * termL + termC * termC + termH * termH + RT * termC * termH,
  );
}

/**
 * Selects the optimal solid matte background color for an NB3 sprite sheet
 * by maximizing the minimum CIEDE2000 perceptual distance from every color
 * in the style's palette (with average distance as tiebreaker).
 */
export function pickAntiPaletteMatte(
  paletteHexes: readonly string[],
): AntiPaletteSelection {
  const paletteLabs = (paletteHexes.length > 0 ? paletteHexes : ['#222222', '#f5f5f5']).map(
    hexToLab,
  );

  let best: AntiPaletteSelection | null = null;

  for (const candidate of CANDIDATE_MATTES) {
    const rgb = hexToRgb(candidate.hex);
    const lab = rgbToLab(rgb.r, rgb.g, rgb.b);

    let minDe = Number.POSITIVE_INFINITY;
    let sumDe = 0;

    for (const pLab of paletteLabs) {
      const de = deltaE2000(lab, pLab);
      if (de < minDe) minDe = de;
      sumDe += de;
    }

    const avgDe = sumDe / paletteLabs.length;
    if (
      !best ||
      minDe > best.minDeltaE + 1e-6 ||
      (Math.abs(minDe - best.minDeltaE) <= 1e-6 && avgDe > best.averageDeltaE)
    ) {
      best = {
        hex: candidate.hex,
        rgb,
        lab,
        name: candidate.name,
        minDeltaE: Number(minDe.toFixed(2)),
        averageDeltaE: Number(avgDe.toFixed(2)),
      };
    }
  }

  return best!;
}

/**
 * Extracts dominant palette colors from a dropped reference image's RGBA pixels
 * using quantized 4-bit color buckets merged by CIE-LAB distance so Neon can
 * lock palette + anti-palette matte in <5 ms without external libraries.
 */
export function extractDominantPalette(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  count = 5,
): string[] {
  const totalPixels = width * height;
  if (totalPixels <= 0 || rgba.length < 4) {
    return ['#2b4c7e', '#d9a441', '#e85d4a', '#1d1f24', '#f7f1e3'];
  }

  const stride = Math.max(1, Math.floor(Math.sqrt(totalPixels / 2500)));
  const buckets = new Map<
    number,
    { r: number; g: number; b: number; weight: number }
  >();

  for (let y = 0; y < height; y += stride) {
    for (let x = 0; x < width; x += stride) {
      const idx = (y * width + x) * 4;
      const a = rgba[idx + 3];
      if (a < 128) continue;

      const r = rgba[idx];
      const g = rgba[idx + 1];
      const b = rgba[idx + 2];

      const key = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4);
      const entry = buckets.get(key);
      if (entry) {
        entry.r += r;
        entry.g += g;
        entry.b += b;
        entry.weight += 1;
      } else {
        buckets.set(key, { r, g, b, weight: 1 });
      }
    }
  }

  const sorted = [...buckets.values()]
    .map((entry) => {
      const r = entry.r / entry.weight;
      const g = entry.g / entry.weight;
      const b = entry.b / entry.weight;
      return {
        hex: rgbToHex(r, g, b),
        lab: rgbToLab(r, g, b),
        weight: entry.weight,
      };
    })
    .sort((a, b) => b.weight - a.weight);

  const selected: Array<{ hex: string; lab: LabColor }> = [];
  const minSeparation = 18;

  for (const item of sorted) {
    if (selected.length >= count) break;
    const isDistinct = selected.every(
      (existing) => deltaE76(existing.lab, item.lab) >= minSeparation,
    );
    if (isDistinct) {
      selected.push({ hex: item.hex, lab: item.lab });
    }
  }

  // Relax threshold if image is very monochromatic
  if (selected.length < count) {
    for (const item of sorted) {
      if (selected.length >= count) break;
      if (!selected.some((s) => s.hex === item.hex)) {
        selected.push({ hex: item.hex, lab: item.lab });
      }
    }
  }

  return selected.map((s) => s.hex);
}
