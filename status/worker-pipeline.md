# Status: worker-pipeline

READY, WAITING FOR NB3 CLEARANCE

- **State**: READY, WAITING FOR NB3 CLEARANCE
- **Port**: Dev server `5415` (Vite, verified free; `createPipelineMiddleware()` mountable directly on `5415`), standalone Pipeline API server default `5416` (`PIPELINE_PORT`)
- **NB3 HOLD**: ACTIVE — zero NB3 image generation calls executed; all 23 NB3-targeted assets are temporary flat neutral labeled placeholder tiles flagged `placeholder: true` in `art/asset-manifest.json`, `assets/styles/index.json`, and `assets/ui/manifest.json`.
- **Reconciled Contract**: Aligned with `docs/CONTRACT.md` (`ballpoint-doodle`, `delft-porcelain`, `comic-halftone` + `comic-panel` alias, `felt-patch`, `desk-platformer`).

## Delivered Deliverables (Owned Paths Only)
- `src/neon/`:
  - `src/neon/types.ts` — Shared `StylePack`, `StyleManifest`, `SpriteSheetAsset`, `StripAsset`, `StylePhysics`, `StyleSynthProfile`, `LevelDefinition`, `ArtDirectionSpec`, `DeskVisionInput`.
  - `src/neon/antiPalette.ts` — sRGB ↔ CIE-LAB, CIE76 & CIEDE2000 Delta-E, `pickAntiPaletteMatte()`, `extractDominantPalette()`.
  - `src/neon/presets.ts` — Curated Neon plans for `ballpoint-doodle`, `delft-porcelain`, `comic-halftone`, `felt-patch`, `desk-platformer`, plus `STYLE_ID_ALIASES` & `resolveStyleAlias()`.
  - `src/neon/planner.ts` — `planStyleFromPitch()` (curated + arbitrary custom pitch/palette synthesis + optional pluggable LLM adapter) and `planDeskLevelFromVision()` (Desk Platformer vision JSON normalizer & jump-gap bridger).
  - `src/neon/__tests__/neon.test.ts` — 7 Vitest unit tests.
- `src/pipeline/`:
  - `src/pipeline/types.ts` — NB3 prompt specs, cutout options/results, cache keys, progressive SSE/JSON events, HOLD-gated provider interface.
  - `src/pipeline/promptBuilder.ts` — 2–3 NB3 calls per style (`spriteSheet` 4x2 grid on Neon anti-palette matte, seamless `backdropStrip`, optional `terrainStrip`) strictly anchored to the dropped reference (`anchorChainDepth <= 2`), plus UI (`cabinetFrame`, `dropzoneCard`, `endCardBackdrop`) and original reference cards.
  - `src/pipeline/cutout.ts` — Pure TypeScript border-calibrated CIE-LAB flood-fill + morphological edge erosion + LAB chroma spill suppression + exact 2-pass Felzenszwalb Euclidean Distance Transform rendering a 6 px cream die-cut sticker border + soft drop shadow (or palette outline), 4x2 sheet slicer, and center-window cabinet bezel cutout.
  - `src/pipeline/cache.ts` — Canonical SHA-256 `hash(prompt + inputs)` keyer using Web Crypto.
  - `src/pipeline/orchestrator.ts` — `StyleSwapPipeline` (enforcing `nb3HoldActive: true`) and `createHttpStylePipelineAdapter()` (SSE + JSON live mode with real wall-clock latency reporting).
  - `src/pipeline/__tests__/pipeline.test.ts` — 8 Vitest unit tests.
- `server/`:
  - `server/pngCodec.ts` — Zero-dependency RGBA PNG encoder/decoder + 5x7 bitmap text labeler for neutral HOLD placeholder tiles.
  - `server/imageIo.ts` — Native PNG + `ffmpeg`-backed opaque JPG/WebP RGBA decoder/writer.
  - `server/cacheStore.ts` — Persistent SHA-256 disk cache at `assets/cache/`.
  - `server/index.ts` — `createPipelineMiddleware()` & `startPipelineServer()` (`/api/health`, `/api/styles`, `/api/manifest`, `/api/cache`, `POST /api/neon/plan`, `POST /api/style-swap` JSON & SSE, `POST /api/cutout`, `GET /assets/*` with alias resolution).
  - `server/pipeline.test.mjs` — 4 Node integration tests (PNG codec, disk cache, live HTTP/SSE server, HOLD guard).
- `art/` & `assets/`:
  - `art/generate-placeholders.mjs` — Generates flat neutral labeled placeholder tiles, pre-runs LAB cutout on matte-keyed placeholders, and writes `art/asset-manifest.json`, `assets/styles/index.json`, `assets/ui/manifest.json`, and `assets/cache/`.
  - `art/run-cutout.mjs` — CLI post-processor for opaque NB3 sprite sheet JPGs and cabinet bezel window.
  - `art/generate-nb3.mjs` — HOLD-gated batch NB3 generator & post-processor (dry-run verified; strictly exits with code 2 unless `--cleared --confirm-hold-lifted`; exits with code 42 on 429/quota errors to wait for reset without procedural fallback).
  - `art/asset-manifest.json` — 23 NB3 asset entries (5 references, 3 UI surfaces, 5×3 style sheets/strips), all `placeholder: true`.
  - `assets/styles/index.json`, `assets/ui/manifest.json`, `assets/styles/*`, `assets/ui/*`, `assets/references/*`, `assets/cache/*`.

## Verification Results
- `node art/generate-placeholders.mjs`: PASS (23 labeled placeholder entries, 5 style packs, 23 disk cache entries)
- `node art/generate-nb3.mjs --dry-run`: PASS (23 pending entries ordered references -> UI -> style sheets/strips; HOLD active)
- `npx vitest run src/neon src/pipeline`: PASS (2 files, 15/15 tests passed)
- `node --test server/pipeline.test.mjs`: PASS (4/4 tests passed, including live SSE `/api/style-swap`, cached hit, `/api/cutout`, static keyed PNG serving, and HOLD block exit code 2)
- `node scripts/verify-seams.mjs`: PASS (14/14 seam checks passed)
- `npm run build` (`tsc --noEmit && vite build`): PASS (0 TypeScript errors, production bundle built cleanly)

## Next Step After Clearance
Once the exact message `"You are cleared to generate NB3 now; HOLD lifted for this build only."` arrives:
1. Generate all 23 assets in `art/asset-manifest.json` using Antigravity's built-in NB3 (references first, then UI frames, then 2–3 anchored calls per style; wait on 429/quota resets and retry).
2. Run `node art/generate-nb3.mjs --cleared --confirm-hold-lifted --ingest-dir <staging-dir>` to run LAB flood-fill + edge erosion + spill suppression + 6 px die-cut sticker border on every sprite sheet and cabinet window, write SHA-256 disk cache entries, and flip `placeholder: false` across `art/asset-manifest.json`, `assets/styles/index.json`, and `assets/ui/manifest.json`.
