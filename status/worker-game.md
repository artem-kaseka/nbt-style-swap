# Status: worker-game

READY, WAITING FOR NB3 CLEARANCE

- **State**: READY, WAITING FOR NB3 CLEARANCE
- **Port**: `5415` (`http://127.0.0.1:5415`, verified serving `/` and `/assets/styles/index.json`)
- **NB3 HOLD**: STRICTLY RESPECTED — zero NB3 image generation calls made; all placeholder tiles are flat neutral tiles with clear text labels flagged `placeholder: true` (zero procedural artwork).

## Delivered Scope (Owned Paths Only)
- **Vite + TypeScript + Vitest scaffold**:
  - `package.json`, `tsconfig.json`, `vite.config.ts` (serves `/assets/*` from project-root `assets/` and proxies `/api/*` to `127.0.0.1:5416` on port `5415`), `index.html`
- **2D Platformer Engine, Physics, Animation & Zero-Pause Hot-Swap** (`src/game/`):
  - `src/game/types.ts` — contract-aligned TypeScript types (`StylePack`, `StyleManifest`, `SpriteSheetAsset`, `StripAsset`, `StylePhysics`, `StyleSynthProfile`, `LevelDefinition`, `GameSnapshot`)
  - `src/game/levels.ts` — `DEFAULT_LEVEL` (`Tabletop Sprint`, tuned to both manual play and the 24s `scripts/record-demo.py` choreography), `DESK_PLATFORMER_LEVEL` (`Desk Platformer`), and strict `parseLevelJson` loader
  - `src/game/placeholders.ts` — neutral `placeholder: true` fallback packs (`ballpoint-doodle`, `delft-porcelain`, `comic-halftone`, `felt-patch`) and `DEFAULT_UI_ASSETS_MANIFEST`
  - `src/game/physics.ts` — fixed 60 fps deterministic platformer simulation with coyote time, jump buffering, variable jump height, one-way/solid platforms, patrolling hazards, hit-stop freeze frames, spring-damped hero squash & stretch, velocity tilt, and zero-pause mid-jump style physics switching
  - `src/game/assetStore.ts` — non-blocking image preloader/cache + fallback client matte-keyer/die-cut sticker border compositor
  - `src/game/renderer.ts` — 2D canvas renderer supporting parallax backdrop & terrain strips, 4×2 sprite sheets, die-cut sticker drop shadows, kinetic diagonal clip-wipe mid-jump swap transition + shockwave ring, drag-over canvas drop reticle, and neutral labeled placeholder tiles while on HOLD
  - `src/game/engine.ts` — fixed-timestep RAF loop + deterministic `stepFrame(dtMs)` clock mode, staged sheet-by-sheet arrival & live streaming hooks
- **Pure Web Audio Per-Style Synthesizer** (`src/audio/`):
  - `src/audio/synth.ts` — zero-sample material-aware Web Audio synth (`ballpoint`, `porcelain`, `comic`, `felt`, `custom`) with dedicated voices for every game & UI interaction + timestamped event logging + deterministic `OfflineAudioContext` WAV renderer for Playwright -> ffmpeg AAC muxing
  - `src/audio/wavEncoder.ts` — 16-bit PCM stereo RIFF/WAVE encoder
- **Cabinet Frame UI, Dropzone, Live Sheet Strip & Automation Bridge** (`src/ui/`, `src/app/`):
  - `src/ui/CabinetUI.ts` & `src/ui/styles.css` — 1920×1080-tuned cabinet bezel (NB3 surface slot), glowing dropzone slot + direct drag-and-drop onto live canvas, quick-slam preset cards (keys `1`–`4`), 3-slot live sprite-sheet arrival strip, live Gemini Neon manifest ticker, real-latency badge (`CACHED` / `LIVE`), level switcher, synth mute toggle, and hit-stop victory end card
  - `src/app/styleCatalog.ts` — loads `/assets/styles/index.json` & `/assets/ui/manifest.json` with reconciled style ID aliases (`delft-mug` ↔ `delft-porcelain`, `comic-panel` ↔ `comic-halftone`, `stitched-felt` ↔ `felt-patch`)
  - `src/app/pipelineClient.ts` — `POST /api/style-swap` HTTP/SSE live client + `registerStylePipeline` hook + graceful offline HOLD fallback
  - `src/app/main.ts` — app bootstrapper + `window.__STYLE_SWAP__` Playwright recording bridge matching `docs/CONTRACT.md` §6 and `scripts/record-demo.py`
- **Docs**: `docs/CONTRACT-game.md` (reconciled into Lead's `docs/CONTRACT.md`)

## Verification
- `npm run typecheck` (`tsc --noEmit`): **PASS** (0 errors)
- `npm test` (`vitest run`): **PASS** (5/5 test files, 26/26 tests passing — including exact 1,440-frame `record-demo.py` mid-jump choreography verification against both built-in placeholder packs and `assets/styles/index.json`)
- `npm run build`: **PASS** (`dist/` built cleanly in ~197 ms)
- `node scripts/verify-seams.mjs`: **PASS** (14/14 checks passed)
- Vite dev server smoke test on `http://127.0.0.1:5415`: **PASS** (serves `/` and `/assets/styles/index.json` HTTP 200)
