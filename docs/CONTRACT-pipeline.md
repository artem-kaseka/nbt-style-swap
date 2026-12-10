# Neon Manifest & NB3 Style Pipeline Contract (`docs/CONTRACT-pipeline.md`)

> Authored by `worker-pipeline`, aligned with `docs/CONTRACT-game.md` (pending or complementing `docs/CONTRACT.md` from `lead`).

## 1. Scope & Ownership

`worker-pipeline` owns:
- `src/neon/` — Gemini Neon planning layer: pitch + reference image -> synchronized `StyleManifest`, anti-palette solid matte selector, `LevelDefinition` JSON (including Desk Platformer stretch mode), `StylePhysics`, and `StyleSynthProfile`.
- `src/pipeline/` — NB3 prompt builders (2-3 calls/style anchored to the dropped reference), CIE-LAB flood-fill + edge erosion + spill suppression + 6 px cream die-cut sticker border cut-out processor, SHA-256 prompt+input cache keyer, PNG codec, and browser/Node live-mode pipeline orchestrator.
- `server/` — Disk cache store (`assets/cache/`) and local HTTP/SSE API server (default port `5416`, or mountable into Vite dev server middleware on port `5415`).
- `art/` — Master NB3 asset manifest (`art/asset-manifest.json`) with `placeholder: true` flags, placeholder tile generator (`art/generate-placeholders.mjs`), cut-out CLI (`art/run-cutout.mjs`), and HOLD-gated batch NB3 generator (`art/generate-nb3.mjs`).
- `assets/` — Placeholder/final style & UI assets (`assets/styles/`, `assets/ui/`, `assets/references/`, `assets/cache/`), plus `assets/styles/index.json` and `assets/ui/manifest.json` matching `docs/CONTRACT-game.md` §3.

---

## 2. Compatibility with `docs/CONTRACT-game.md`

All exported types in `src/neon/types.ts` and `src/pipeline/types.ts` are structurally identical to `docs/CONTRACT-game.md`:
- `SpriteId`: `'hero_idle' | 'hero_jump' | 'hazard_1' | 'hazard_2' | 'hazard_3' | 'platform_tile' | 'goal_totem'`
- `SpriteSheetAsset`: 4x2 grid (`cols: 4, rows: 2`), normalized `0..1` `regions` for all 7 `SpriteId`s (cell `(3,1)` reserved as palette swatch / matte calibration patch).
- `StripAsset`, `StylePalette`, `StyleManifest`, `StylePhysics`, `StyleSynthProfile`, `StylePack`, `LevelDefinition`.

---

## 3. Core Module Exports

### 3.1 `src/neon/`
- `src/neon/antiPalette.ts`
  - `rgbToLab(r, g, b)` / `hexToRgb(hex)` / `deltaE76(labA, labB)` / `deltaE2000(labA, labB)`
  - `pickAntiPaletteMatte(paletteHexes: string[]): AntiPaletteSelection` — selects the high-chroma solid matte hex maximizing minimum perceptual Delta-E distance from every color in the style palette (guaranteeing clean chroma/LAB flood-fill separation).
  - `extractDominantPalette(rgba: Uint8ClampedArray, width: number, height: number, count?: number): string[]` — median-cut / quantized dominant color extractor for arbitrary dropped images in live mode.
- `src/neon/presets.ts`
  - Curated Neon plans for the 4 core demo styles (`ballpoint-doodle`, `delft-porcelain`, `comic-panel`, `felt-patch`) + `desk-platformer` stretch mode, each with synchronized line weight, shading, material rules, anti-palette matte color, tuned `StylePhysics`, `StyleSynthProfile`, and `LevelDefinition`.
- `src/neon/planner.ts`
  - `planStyleFromPitch(input: NeonPlanInput): Promise<NeonPlanResult>` — converts a one-line pitch + optional dropped reference image (or style preset hint) into a complete `{ pack, manifest, physics, synth, level, artDirection, latencyMs }`.
  - `planDeskLevelFromVision(input: DeskVisionInput): Promise<LevelDefinition>` — validates/normalizes Desk Platformer platform rects from Neon vision JSON (with playable jump-reach validation and safe fallback).

### 3.2 `src/pipeline/`
- `src/pipeline/promptBuilder.ts`
  - Enforces **2-3 NB3 calls per style** (`spriteSheet`, `backdropStrip`, optional `terrainStrip`) plus UI/cabinet/end-card prompts.
  - Anchors every style call directly to the original dropped reference (`anchorChainDepth: 1`, never exceeding 2 chained full-frame edits).
  - `buildStylePrompts(manifest, artDirection, referenceAnchor): NB3StylePromptBundle`
  - `buildUiPrompts(): NB3AssetSpec[]` (cabinet frame, glowing dropzone slot, end card, demo reference cards).
- `src/pipeline/cutout.ts`
  - Pure TypeScript RGBA processor (works in both Browser `ImageData` and Node.js buffers):
  - `cutoutSpriteSheet(image: RgbaImage, options: CutoutOptions): CutoutSheetResult`
  - `cutoutSingleSprite(image: RgbaImage, options: CutoutOptions): CutoutSpriteResult`
  - Pipeline stages per cell:
    1. Auto-calibrate rendered matte LAB color from cell outer border against Neon's `antiPaletteMatte` (absorbs JPG compression drift).
    2. Border-seeded CIE-LAB flood-fill with soft feather ramp (`innerDeltaE`, `outerDeltaE`) so enclosed interior sprite colors are never punched out.
    3. Morphological alpha edge erosion (`erodeRadiusPx`, default `1.5` px) removing JPG ringing halos.
    4. LAB chromaticity spill suppression (`spillBandPx`, `spillStrength`) neutralizing matte bounce on edge pixels.
    5. Exact 2-pass Euclidean Distance Transform (`Meijster / Felzenszwalb` $O(W \times H)$) rendering either:
       - `'sticker'`: **6 px cream die-cut sticker border** (`#f7f1e3` or palette `stickerBorder`) + crisp anti-aliased outer edge + subtle drop shadow (`shadowOffsetY: 3`, `shadowBlur: 4`).
       - `'palette-outline'`: 2-3 px ink outline matched to `palette.ink`.
       - `'clean'`: eroded + despilled alpha cutout only.
- `src/pipeline/cache.ts`
  - `computeAssetCacheKey(input: CacheKeyInput): Promise<string>` — canonical SHA-256 hex digest of `hash(prompt + inputs)` using Web Crypto / `node:crypto`.
- `src/pipeline/pngCodec.ts`
  - Zero-dependency pure TypeScript PNG encoder & decoder (RGBA 8-bit, zlib deflate/inflate, CRC32) for Node.js scripts and server cutout caching.
- `src/pipeline/orchestrator.ts`
  - `StyleSwapPipeline`: unified cached + live pipeline runner that emits progressive events matching `docs/CONTRACT-game.md` §3:
    - `{ type: 'manifest', manifest, physics, synth, latencyMs }`
    - `{ type: 'asset', slot: 'spriteSheet' | 'backdropStrip' | 'terrainStrip', asset, latencyMs }`
    - `{ type: 'complete', pack, latencyMs }`
  - `createHttpStylePipelineAdapter(baseUrl?: string)` — browser-ready adapter calling `POST /api/style-swap` (SSE or JSON) with graceful local fallback if the API server isn't running.

### 3.3 `server/`
- `server/cacheStore.ts` — disk-backed cache at `assets/cache/` keyed by `hash(prompt + inputs)`, persisting `<hash>.json` metadata + `<hash>.png` image bytes and `assets/cache/index.json`.
- `server/index.ts` — standalone HTTP server (port `5416` by default) AND exportable `createPipelineMiddleware()` (compatible with Vite `server.middlewares.use` on port `5415`):
  - `GET /api/health` — `{ ok, holdActive, cacheEntries, stylesCount, port }`
  - `GET /api/styles` — `assets/styles/index.json` payload
  - `GET /api/manifest` — `art/asset-manifest.json` payload
  - `POST /api/neon/plan` — runs `planStyleFromPitch`, returns manifest + level + physics + synth + `latencyMs`
  - `POST /api/style-swap` — supports `Accept: text/event-stream` (progressive SSE) and `application/json`; checks disk cache by `hash(prompt+inputs)`, runs Neon -> NB3 adapter (or HOLD placeholder) -> LAB cutout -> cache write, returns exact `latencyMs` & `cacheHit`.
  - `GET /assets/*` — static serving of `assets/` with CORS.

---

## 4. NB3 Asset Manifest & HOLD Discipline

- Master manifest: `art/asset-manifest.json`
- Every NB3-targeted asset has: `id`, `category` (`style` | `ui` | `reference`), `styleId`, `slot`, `path`, `keyedPath?`, `width`, `height`, `aspectRatio`, `prompt`, `negativePrompt`, `matteColor?`, `referenceAnchorId?`, `anchorChainDepth`, `cacheKey`, `placeholder: true`, `generatedAt: null`.
- While HOLD is active:
  - `art/generate-placeholders.mjs` populates flat neutral labeled placeholder PNGs (`placeholder: true`).
  - `art/generate-nb3.mjs` refuses to invoke NB3 unless explicitly passed `--cleared --confirm-hold-lifted`.
- Once cleared:
  - Running `node art/generate-nb3.mjs --cleared --confirm-hold-lifted` processes all `placeholder: true` items through the configured NB3 provider, caches raw & keyed PNGs by `hash(prompt+inputs)`, handles 429/quota resets cleanly without substituting procedural art, runs `cutoutSpriteSheet`, and flips `placeholder: false` in both `art/asset-manifest.json` and `assets/styles/index.json` / `assets/ui/manifest.json`.
