#!/usr/bin/env node
/**
 * verify-seams.mjs
 *
 * Lead integration verification script. Checks all seams between:
 *  - worker-game (Vite app on 5415, src/game/, src/app/, src/audio/, src/ui/)
 *  - worker-pipeline (src/neon/, src/pipeline/, server/, art/, assets/)
 *  - lead (hyperframes/, scripts/, docs/)
 *
 * Exits 0 if all seams pass, non-zero if any required seam is broken.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

const results = [];
function check(name, ok, detail) {
  results.push({ name, ok, detail });
  const icon = ok ? 'PASS' : 'FAIL';
  console.log(`[${icon}] ${name}: ${detail}`);
}

function readJson(rel) {
  const full = path.join(ROOT, rel);
  if (!fs.existsSync(full)) return null;
  return JSON.parse(fs.readFileSync(full, 'utf8'));
}

// 1. Check required files exist
check('package.json present', fs.existsSync(path.join(ROOT, 'package.json')), 'worker-game root config');
check('vite.config.ts present', fs.existsSync(path.join(ROOT, 'vite.config.ts')), 'Vite dev server config');
check('art/asset-manifest.json present', fs.existsSync(path.join(ROOT, 'art/asset-manifest.json')), 'worker-pipeline master NB3 manifest');
check('assets/styles/index.json present', fs.existsSync(path.join(ROOT, 'assets/styles/index.json')), 'worker-pipeline cached styles index');
check('assets/ui/manifest.json present', fs.existsSync(path.join(ROOT, 'assets/ui/manifest.json')), 'worker-pipeline UI surface manifest');
check('server/index.ts present', fs.existsSync(path.join(ROOT, 'server/index.ts')), 'worker-pipeline HTTP/SSE middleware');
check('hyperframes/end-card/index.html present', fs.existsSync(path.join(ROOT, 'hyperframes/end-card/index.html')), 'Lead HyperFrames end card');
check('hyperframes/kinetic-overlay/index.html present', fs.existsSync(path.join(ROOT, 'hyperframes/kinetic-overlay/index.html')), 'Lead HyperFrames kinetic overlay');

// 2. Check style packs in assets/styles/index.json
const stylesIdx = readJson('assets/styles/index.json');
if (stylesIdx && Array.isArray(stylesIdx.styles)) {
  const ids = stylesIdx.styles.map((s) => (typeof s === 'string' ? s : s.id));
  check('Style index has >= 4 demo styles', ids.length >= 4, `found [${ids.join(', ')}]`);
  const hasBallpoint = ids.includes('ballpoint-doodle');
  const hasDelft = ids.includes('delft-porcelain');
  const hasComic = ids.includes('comic-halftone') || ids.includes('comic-panel');
  const hasFelt = ids.includes('felt-patch') || ids.includes('stitched-felt');
  check(
    'Core 4 demo styles covered',
    hasBallpoint && hasDelft && hasComic && hasFelt,
    `ballpoint=${hasBallpoint}, delft=${hasDelft}, comic=${hasComic}, felt=${hasFelt}`
  );
} else {
  check('Style index parseable', false, 'assets/styles/index.json missing or invalid');
}

// 3. Check Vite asset/API serving seam
const viteCfgPath = path.join(ROOT, 'vite.config.ts');
if (fs.existsSync(viteCfgPath)) {
  const viteSrc = fs.readFileSync(viteCfgPath, 'utf8');
  const hasPort = viteSrc.includes('5415');
  const mountsAssetsOrApi =
    viteSrc.includes('createPipelineMiddleware') ||
    viteSrc.includes('/api') ||
    viteSrc.includes('/assets') ||
    fs.existsSync(path.join(ROOT, 'public/assets/styles/index.json'));
  check('Vite port configured to 5415', hasPort, 'port 5415 in vite.config.ts');
  check(
    'Vite serves /assets & /api pipeline seam',
    mountsAssetsOrApi,
    mountsAssetsOrApi
      ? 'Vite middleware/proxy or public/assets present'
      : 'SEAM GAP: vite.config.ts does not mount server/index.ts middleware or proxy /assets & /api yet'
  );
}

// 4. Check window.__STYLE_SWAP__ bridge exists in src/
function grepDir(dir, needle) {
  if (!fs.existsSync(dir)) return false;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (grepDir(p, needle)) return true;
    } else if (/\.(ts|tsx|js|mjs)$/.test(entry.name)) {
      if (fs.readFileSync(p, 'utf8').includes(needle)) return true;
    }
  }
  return false;
}
check(
  'Playwright automation bridge window.__STYLE_SWAP__ implemented',
  grepDir(path.join(ROOT, 'src'), '__STYLE_SWAP__'),
  'Required by scripts/record-demo.py'
);

// 5. Check NB3 HOLD safety: verify no code reads ~/.config/gemini-api/config.yaml (ignore comments)
function grepCodeDir(dir, needle) {
  if (!fs.existsSync(dir)) return false;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (grepCodeDir(p, needle)) return true;
    } else if (/\.(ts|tsx|js|mjs)$/.test(entry.name)) {
      const stripped = fs
        .readFileSync(p, 'utf8')
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/\/\/.*$/gm, '');
      if (stripped.includes(needle)) return true;
    }
  }
  return false;
}
const touchesForbiddenKey =
  grepCodeDir(path.join(ROOT, 'src'), '.config/gemini-api') ||
  grepCodeDir(path.join(ROOT, 'server'), '.config/gemini-api') ||
  grepCodeDir(path.join(ROOT, 'art'), '.config/gemini-api');
check('Zero code reads of ~/.config/gemini-api/config.yaml', !touchesForbiddenKey, 'Standing rule compliance');

const failed = results.filter((r) => !r.ok);
console.log(`\n[verify-seams] ${results.length - failed.length}/${results.length} checks passed.`);
if (failed.length > 0) {
  process.exit(1);
}
