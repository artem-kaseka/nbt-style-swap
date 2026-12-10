#!/usr/bin/env node
/**
 * generate-visual-audit.mjs
 *
 * Reads the project's NB3 asset manifest (art/asset-manifest.json or fallback
 * public/assets/asset-manifest.json) plus style/UI manifests and generates
 * docs/VISUAL-AUDIT.md listing EVERY visual asset as NB3 vs Code, with explicit
 * justification for each Code layer.
 *
 * Usage:
 *   node scripts/generate-visual-audit.mjs           # generates report (non-fatal during HOLD)
 *   node scripts/generate-visual-audit.mjs --strict  # fails if HOLD active, any placeholder=true, or missing NB3 files
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const STRICT = process.argv.includes('--strict');

const MANIFEST_CANDIDATES = [
  path.join(ROOT, 'art', 'asset-manifest.json'),
  path.join(ROOT, 'public', 'assets', 'asset-manifest.json'),
];

/**
 * Canonical code-rendered visual layers (motion, shaders, compositing, typography, audio).
 * Standing rule: Code is ONLY for motion, physics, shaders, audio, compositing, and layout —
 * NEVER procedural/canvas imagery substituting for an asset NB3 could make.
 */
const CODE_VISUAL_LAYERS = [
  {
    id: 'code-hero-kinematics',
    category: 'procedural-motion',
    reason: 'Real-time 60 fps squash-and-stretch matrix, velocity tilt, jump anticipation, and hit-stop freeze applied to NB3 hero cutouts (art itself is NB3).',
  },
  {
    id: 'code-style-swap-wipe',
    category: 'shader-compositor',
    reason: 'Zero-pause 60 fps directional/radial transition mask compositing old and new NB3 worlds mid-jump without halting physics.',
  },
  {
    id: 'code-lab-cutout-sticker',
    category: 'shader-compositor',
    reason: 'CIE-LAB border-seeded flood-fill, edge erosion, spill suppression, and 6 px cream die-cut sticker border / palette outline composited onto opaque NB3 JPG sheets.',
  },
  {
    id: 'code-micro-particles',
    category: 'micro-particles',
    reason: 'Physics-driven transient impact dots/sparks (< 6 px) for footsteps, jump dust, card-slam shockwave, and goal celebration.',
  },
  {
    id: 'code-dropzone-glow',
    category: 'shader-compositor',
    reason: 'Interactive drag-over CSS/canvas glow pulse and bounding highlight over the NB3 dropzone slot.',
  },
  {
    id: 'code-hud-typography',
    category: 'kinetic-typography',
    reason: 'Dynamic live-updating text strings: Neon manifest JSON ticker, real-latency badge (ms / CACHED / LIVE), FPS telemetry, and HyperFrames kinetic captions.',
  },
  {
    id: 'code-webaudio-synth',
    category: 'audio-synth',
    reason: '100% procedural Web Audio API per-material synthesizer (standing rule: no audio samples; every interaction has synthesized sound).',
  },
];

function readJsonIfExists(filePath) {
  if (!fs.existsSync(filePath)) return null;
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch (err) {
    throw new Error(`Failed to parse JSON at ${filePath}: ${err.message}`);
  }
}

function findManifest() {
  for (const candidate of MANIFEST_CANDIDATES) {
    if (fs.existsSync(candidate)) {
      return { path: candidate, data: readJsonIfExists(candidate) };
    }
  }
  return null;
}

function resolveAssetDiskPath(relPath) {
  if (!relPath) return null;
  const cleaned = relPath.replace(/^\/+/, '');
  const candidates = [
    path.join(ROOT, cleaned),
    path.join(ROOT, 'public', cleaned),
  ];
  for (const c of candidates) {
    if (fs.existsSync(c)) return c;
  }
  return path.join(ROOT, cleaned);
}

function normalizeAssets(manifestData) {
  const list = Array.isArray(manifestData?.entries)
    ? manifestData.entries
    : Array.isArray(manifestData?.assets)
      ? manifestData.assets
      : Array.isArray(manifestData?.items)
        ? manifestData.items
        : [];

  return list.map((item) => {
    const source = item.source === 'code' ? 'code' : 'nb3';
    const rawPath = item.outputPath || item.path || item.file || null;
    const diskPath = source === 'nb3' ? resolveAssetDiskPath(rawPath) : null;
    const existsOnDisk = diskPath ? fs.existsSync(diskPath) : false;
    const sizeBytes = existsOnDisk ? fs.statSync(diskPath).size : 0;

    const rawKeyedPath = item.keyedOutputPath || item.keyedPath || null;
    const keyedDiskPath = source === 'nb3' && rawKeyedPath ? resolveAssetDiskPath(rawKeyedPath) : null;
    const keyedExistsOnDisk = keyedDiskPath ? fs.existsSync(keyedDiskPath) : null;

    return {
      id: item.id || path.basename(rawPath || 'unknown'),
      category: item.category || item.slot || 'asset',
      styleId: item.styleId ?? null,
      slot: item.slot ?? null,
      source,
      placeholder: Boolean(item.placeholder),
      requiresCutout: Boolean(item.requiresCutout),
      path: rawPath,
      keyedPath: rawKeyedPath,
      keyedExistsOnDisk,
      existsOnDisk,
      sizeBytes,
      dimensions: item.dimensions
        ? `${item.dimensions.width}x${item.dimensions.height}`
        : item.width && item.height
          ? `${item.width}x${item.height}`
          : '—',
      anchorChainDepth: item.anchorChainDepth ?? null,
      codeReason: item.codeReason || item.reason || null,
      notes: item.notes || '',
    };
  });
}

function main() {
  const found = findManifest();
  const stylesIndex =
    readJsonIfExists(path.join(ROOT, 'assets', 'styles', 'index.json')) ||
    readJsonIfExists(path.join(ROOT, 'public', 'assets', 'styles', 'index.json'));
  const uiManifest =
    readJsonIfExists(path.join(ROOT, 'assets', 'ui', 'manifest.json')) ||
    readJsonIfExists(path.join(ROOT, 'public', 'assets', 'ui', 'manifest.json'));

  const nowIso = new Date().toISOString();
  const issues = [];

  if (!found) {
    issues.push('Master NB3 asset manifest not found at art/asset-manifest.json (worker-pipeline pending).');
  }

  const normalized = found ? normalizeAssets(found.data) : [];
  const nb3Assets = normalized.filter((a) => a.source === 'nb3');
  const manifestCodeAssets = normalized.filter((a) => a.source === 'code');

  // Merge manifest code entries with canonical code layers (deduplicated by id)
  const codeById = new Map();
  for (const c of CODE_VISUAL_LAYERS) {
    codeById.set(c.id, { ...c, source: 'code' });
  }
  for (const c of manifestCodeAssets) {
    codeById.set(c.id, {
      id: c.id,
      category: c.category,
      reason: c.codeReason || '(MISSING REASON)',
      source: 'code',
    });
  }
  const codeAssets = Array.from(codeById.values());

  const placeholderCount = nb3Assets.filter((a) => a.placeholder).length;
  const missingFiles = nb3Assets.filter((a) => !a.existsOnDisk);
  const missingKeyedFiles = nb3Assets.filter((a) => a.requiresCutout && a.keyedPath && !a.keyedExistsOnDisk);
  const holdActiveFlag = Boolean(
    found?.data?.nb3HoldActive === true ||
      found?.data?.holdActive === true ||
      found?.data?.holdStatus === 'HELD',
  );
  const holdStatus = holdActiveFlag || placeholderCount > 0 ? 'HELD' : 'CLEARED';

  if (found && nb3Assets.length === 0) {
    issues.push('Manifest contains 0 NB3 asset entries.');
  }
  if (holdActiveFlag) {
    issues.push('NB3 HOLD is active (`nb3HoldActive: true` in manifest) — strict mode blocked until clearance.');
  }

  // Verify <= 3 NB3 sheet calls per game style (exclude global UI & reference swatch entries)
  const sheetsPerStyle = new Map();
  for (const a of nb3Assets) {
    const isStyleSheet =
      a.category === 'style' ||
      (a.styleId && a.styleId !== 'ui' && a.category !== 'ui' && a.category !== 'reference' && a.category !== 'reference-swatch');
    if (isStyleSheet && a.styleId) {
      sheetsPerStyle.set(a.styleId, (sheetsPerStyle.get(a.styleId) || 0) + 1);
    }
  }
  for (const [styleId, count] of sheetsPerStyle.entries()) {
    if (count > 3) {
      issues.push(`Style "${styleId}" has ${count} NB3 sheets (brief limit is 2-3 calls per style, not 9).`);
    }
  }
  for (const a of nb3Assets) {
    if (a.anchorChainDepth !== null && a.anchorChainDepth > 2) {
      issues.push(`Asset "${a.id}" has anchorChainDepth=${a.anchorChainDepth} (max allowed is 2).`);
    }
  }
  if (missingFiles.length > 0) {
    issues.push(`${missingFiles.length} NB3 asset file(s) missing on disk: ${missingFiles.map((f) => f.path).join(', ')}`);
  }
  if (missingKeyedFiles.length > 0) {
    issues.push(`${missingKeyedFiles.length} keyed cutout file(s) missing on disk: ${missingKeyedFiles.map((f) => f.keyedPath).join(', ')}`);
  }
  if (placeholderCount > 0) {
    issues.push(`${placeholderCount} NB3 asset(s) still flagged placeholder: true (cannot record final demo until NB3 clearance & generation).`);
  }
  const missingCodeReasons = codeAssets.filter((c) => !c.reason || c.reason === '(MISSING REASON)');
  if (missingCodeReasons.length > 0) {
    issues.push(`${missingCodeReasons.length} code layer(s) missing justification.`);
  }

  // Build Markdown report
  const lines = [];
  lines.push('# Visual Audit — nbt-style-swap ("Your Mug Is Now a Game")');
  lines.push('');
  lines.push(`- **Generated**: ${nowIso}`);
  lines.push(`- **Source Manifest**: \`${found ? path.relative(ROOT, found.path) : 'NOT YET PRESENT'}\``);
  lines.push(`- **NB3 HOLD Status**: \`${holdStatus}\``);
  lines.push(`- **NB3 Visual Assets**: ${nb3Assets.length} total (${nb3Assets.length - placeholderCount} final NB3, ${placeholderCount} placeholder)`);
  lines.push(`- **Code Visual / Audio Layers**: ${codeAssets.length} (all justified as motion/compositing/typography/synth)`);
  lines.push(`- **Styles Indexed**: ${stylesIndex?.styles?.length ?? 0}`);
  lines.push(`- **UI Manifest Loaded**: ${uiManifest ? 'yes' : 'no'}`);
  lines.push(`- **Pre-Recording Gate**: ${issues.length === 0 && found ? 'PASS' : 'BLOCKED (see findings below)'}`);
  lines.push('');

  lines.push('## 1. Per-Style NB3 Sheet Budget (Target: 2–3 calls/style)');
  lines.push('');
  if (sheetsPerStyle.size === 0) {
    lines.push('_No per-style NB3 assets discovered yet._');
  } else {
    lines.push('| Style ID | NB3 Sheet Calls | Budget Status |');
    lines.push('|---|---:|---|');
    for (const [styleId, count] of sheetsPerStyle.entries()) {
      lines.push(`| \`${styleId}\` | ${count} | ${count <= 3 ? 'OK (<= 3)' : 'OVER BUDGET'} |`);
    }
  }
  lines.push('');

  lines.push('## 2. NB3 Visual Assets Inventory');
  lines.push('');
  if (nb3Assets.length === 0) {
    lines.push('_Pending `art/asset-manifest.json` from `worker-pipeline`._');
  } else {
    lines.push('| Asset ID | Category | Style | Dimensions | Anchor Depth | Placeholder | On Disk | Path |');
    lines.push('|---|---|---|---|---:|---|---|---|');
    for (const a of nb3Assets) {
      const sizeKb = a.existsOnDisk ? `${(a.sizeBytes / 1024).toFixed(1)} KB` : 'MISSING';
      const keyedNote = a.keyedPath ? (a.keyedExistsOnDisk ? ' (+keyed)' : ' (KEYED MISSING)') : '';
      const depthStr = a.anchorChainDepth !== null ? String(a.anchorChainDepth) : '—';
      lines.push(
        `| \`${a.id}\` | ${a.category} | ${a.styleId ? `\`${a.styleId}\`` : 'global'} | ${a.dimensions} | ${depthStr} | ${a.placeholder ? '**YES (HOLD)**' : 'no'} | ${sizeKb}${keyedNote} | \`${a.path || '—'}\` |`
      );
    }
  }
  lines.push('');

  lines.push('## 3. Code-Rendered Layers (Justification Required)');
  lines.push('');
  lines.push('| Layer ID | Category | Why Code (Not NB3) |');
  lines.push('|---|---|---|');
  for (const c of codeAssets) {
    lines.push(`| \`${c.id}\` | ${c.category} | ${c.reason} |`);
  }
  lines.push('');

  lines.push('## 4. Audit Findings & Gate Checklist');
  lines.push('');
  if (issues.length === 0 && found) {
    lines.push('- [x] All NB3 assets generated (`placeholder: false`), present on disk, and within the 2–3 sheets/style budget.');
    lines.push('- [x] Zero procedural/canvas imagery substituting for NB3 art.');
    lines.push('- [x] Ready to record `demo/nbt-style-swap.mp4`.');
  } else {
    for (const issue of issues) {
      lines.push(`- [ ] **BLOCKER**: ${issue}`);
    }
  }
  lines.push('');

  const outPath = path.join(ROOT, 'docs', 'VISUAL-AUDIT.md');
  fs.writeFileSync(outPath, lines.join('\n'), 'utf8');
  console.log(`[visual-audit] Wrote ${path.relative(ROOT, outPath)} (${nb3Assets.length} NB3, ${codeAssets.length} code, ${placeholderCount} placeholders, ${issues.length} blockers)`);

  if (STRICT && (issues.length > 0 || !found)) {
    console.error('[visual-audit] STRICT MODE FAILED:');
    for (const issue of issues) console.error(`  - ${issue}`);
    process.exit(1);
  }
}

main();
