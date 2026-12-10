# Architecture — Style-Locked Micro-Game ("Your Mug Is Now a Game")

- **Slug**: `nbt-style-swap`
- **Project Root**: `/home/artem/.t3/projects/nbt-style-swap/`
- **Dev Server Port**: `5415` (Vite)
- **Demo Target**: `demo/nbt-style-swap.mp4` (1920x1080 @ 60 fps, H.264 High, `yuv420p`, CRF 20+, `< 40 MB`, `+faststart`, Web Audio AAC mux)

---

## 1. Core Experience & Visual Pillar

The user opens the page and is **already playing** a responsive 2D platformer rendered in a cached **Ballpoint Doodle** style inside a physical tabletop arcade cabinet frame. Without pausing physics—even **mid-jump**—the user drops (or clicks/slams) a moodboard image onto the live game canvas (a Delft porcelain mug photo, a halftone comic panel, a stitched felt swatch, or any custom image):

1. **Gemini Neon** turns the reference image + one-line game pitch into a synchronized **Style Manifest**: hero silhouette/poses, 3 hazards, platform block, goal beacon, parallax backdrop description, palette rules, an **anti-palette solid matte colour**, per-asset style-locked prompts, level layout JSON, physics feel parameters, and Web Audio synth timbre parameters.
2. **Nano Banana 3 (NB3)** generates **2–3 sheets per style** (never 9):
   - Sheet 1 (`sprite-sheet.jpg`): 4x2 structured grid on the Neon-chosen anti-palette solid matte colour (`hero_idle`, `hero_jump`, `platform_tile`, `goal_beacon`, `hazard_1`, `hazard_2`, `hazard_3`, `prop_accent`).
   - Sheet 2 (`backdrop-strip.jpg`): wide seamless horizontal-tiling parallax backdrop strip.
   - Sheet 3 (`foreground-strip.jpg`, optional): ground/foreground parallax detail strip on the anti-palette matte.
3. **Cutout & Sticker Engine** keys out the opaque NB3 JPG using CIE LAB border-seeded flood-fill + 1–2 px edge erosion + chroma spill suppression + die-cut sticker border (6 px cream edge + soft shadow) or palette-matched ink outline, eliminating JPG fringing completely.
4. **Zero-Pause Live Swap**: A directional wipe sweeps across the live playfield (~280 ms) while physics keeps running at 60 fps. Physics feel smoothly interpolates over 250 ms; Web Audio timbre switches immediately with a tactile material swap sound; the sprite-sheet strip under the cabinet lights up thumbnail-by-thumbnail; the manifest ticker scrolls the Neon JSON fields; the latency badge reports honest real timing (`CACHED 0ms` or `LIVE 4.2s`).

### Optional Stretch Mode: Desk Platformer
Dropping a photo of a real desk in `"desk-platformer"` mode runs Neon vision to detect physical objects as platform rectangles (`LevelLayout`) and repaints the desk via NB3 into a playable stage. Both `"style-swap"` and `"desk-platformer"` share the same `StyleBundle` and `LevelLayout` schemas.

---

## 2. Directory & Ownership Boundaries

Three parallel threads share `/home/artem/.t3/projects/nbt-style-swap/`. **Never edit outside your owned paths.**

| Owner | Owned Paths | Responsibilities |
|---|---|---|
| **Lead** | `docs/`, `scripts/`, `demo/`, `hyperframes/`, `status/lead.md` | Architecture & contract, JSON schemas, HyperFrames title/end-card templates, Playwright 60 fps recorder + ffmpeg mux, `VISUAL-AUDIT.md` generator, QA checklist, seam integration, post-clearance audit & demo capture. |
| **Worker A (`worker-game`)** | `package.json`, `tsconfig.json`, `vite.config.ts`, `index.html`, `src/main.ts`, `src/App.*`, `src/game/`, `src/audio/`, `src/ui/`, `src/styles/`, `status/worker-game.md` | Vite + TypeScript app scaffold, 60 fps fixed-timestep 2D platformer physics & collision, hero procedural motion (squash/stretch, velocity tilt, hit-stop, particles), zero-pause style transition renderer, cabinet UI + dropzone + sheet strip + manifest ticker + latency badge, Web Audio synth engine + `OfflineAudioContext` WAV exporter, `window.__STYLE_SWAP__` capture hook. |
| **Worker B (`worker-pipeline`)** | `src/pipeline/`, `server/`, `public/assets/`, `status/worker-pipeline.md` | TypeScript contract types (`src/pipeline/types.ts`), Neon manifest & prompt builder (`src/pipeline/neonManifest.ts`), content-hash disk cache (`src/pipeline/cache.ts`), NB3 style sheet orchestration + placeholder generator while on HOLD (`src/pipeline/nb3Client.ts`), CIE LAB matte cutout + erosion + spill suppression + die-cut sticker border (`src/pipeline/cutout.ts`), Vite server middleware (`src/pipeline/vitePlugin.ts`), browser pipeline client (`src/pipeline/client.ts`), canonical `public/assets/asset-manifest.json`, and 4 cached style packs under `public/assets/styles/`. |

---

## 3. System Dataflow

```mermaid
flowchart LR
    Ref["Dropped Moodboard / Swatch"] --> UI["UI Dropzone & Cabinet (worker-game)"]
    UI --> Client["StylePipelineClient (worker-pipeline)"]
    Client -->|"Cache hit (hash)"| Cache["public/assets/styles/<id>/bundle.json"]
    Client -->|"Live mode POST /api/pipeline/swap"| MW["Vite Pipeline Middleware (worker-pipeline)"]
    MW --> Neon["Neon Manifest & Level Builder"]
    Neon --> NB3["NB3 Sheet Generator (2-3 calls / HOLD placeholders)"]
    NB3 --> DiskCache["SHA-256 Disk Cache"]
    DiskCache --> Client
    Cache --> Client
    Client --> Cutout["LAB Flood-Fill + Erosion + Die-Cut Border (worker-pipeline)"]
    Cutout -->|"StyleRuntimeAssets + events"| Game["60 fps Platformer Engine (worker-game)"]
    Neon -->|"AudioTimbreSpec"| Audio["Web Audio Synth Engine (worker-game)"]
    Game -->|"window.__STYLE_SWAP__"| Rec["Playwright Frame Recorder + ffmpeg (lead)"]
    Audio -->|"OfflineAudioContext WAV"| Rec
    HF["HyperFrames Title & End Card (lead)"] --> Rec
```

---

## 4. NB3 vs Code Responsibility Split (Standing Rule)

**NB3 makes the visuals; code makes motion, physics, shaders, audio, compositing, and layout.**

### Assets Owned by NB3 (must be NB3 JPGs post-clearance; flat labelled placeholders while on HOLD)
1. **Cabinet & Chrome Surfaces** (`public/assets/ui/`):
   - `cabinet-frame.jpg` — Tabletop arcade cabinet surround/bezel artwork
   - `dropzone-slot.jpg` — Tactile drop-slot frame surface
   - `manifest-card-bg.jpg` — Manifest ticker & sheet strip recessed backing texture
   - `title-card-bg.jpg` — HyperFrames opening sting visual surface
   - `end-card-bg.jpg` — HyperFrames closing end-card visual surface
2. **Starter Reference Moodboard Swatches** (`public/assets/refs/`):
   - `ref-ballpoint-doodle.jpg` — Notebook ballpoint pen doodle page
   - `ref-delft-mug.jpg` — Blue-and-white Delft porcelain coffee mug studio photo
   - `ref-comic-panel.jpg` — Retro CMYK halftone comic action panel
   - `ref-felt-patch.jpg` — Hand-stitched craft felt applique swatch
3. **Per-Style Game Sheets** (`public/assets/styles/<styleId>/`, 2–3 NB3 calls per style):
   - `sprite-sheet.jpg` (4x2 structured grid on Neon anti-palette matte)
   - `backdrop-strip.jpg` (wide seamless parallax backdrop strip)
   - `foreground-strip.jpg` (optional wide ground/foreground strip on anti-palette matte)

### Strictly Code-Only Layers (documented in `VISUAL-AUDIT.md`)
- Hero kinematics & deformation (squash/stretch matrix, velocity tilt, jump anticipation, hit-stop freeze)
- Style-swap directional wipe / radial shockwave compositor mask
- Subtle additive dust/spark/confetti micro-particles (< 6 px geometric dots/lines driven by physics)
- Dynamic typography (manifest JSON ticker text, latency badge text, HyperFrames kinetic text overlays)
- Web Audio synthesizer (100% procedural Web Audio oscillators, filters, envelopes, noise bursts)
- LAB matte keyer, edge erosion, spill suppression, and die-cut border compositing

---

## 5. Preset Styles & Demo Choreography

| Order | `styleId` | Reference | Anti-Palette Matte | Edge Treatment | Physics Feel | Audio Timbre |
|---|---|---|---|---|---|---|
| 0 (Boot) | `ballpoint-doodle` | `ref-ballpoint-doodle.jpg` | `#FF00CC` (hot magenta) | `palette-outline` (`#1C3A7A`, 3px) | Crisp notebook hop | Scratchy paper/pen pluck |
| 1 (1.5s) | `delft-porcelain` | `ref-delft-mug.jpg` | `#00FF66` (vivid green) | `die-cut-sticker` (6px `#FBF8F1`) | Buoyant ceramic glide | Glazed porcelain bell / clink |
| 2 (9.5s) | `halftone-comic` | `ref-comic-panel.jpg` | `#00E5A8` (mint cyan) | `palette-outline` (`#111111`, 4px) | Snappy superhero pop | Punchy FM comic/arcade zap |
| 3 (17.5s) | `stitched-felt` | `ref-felt-patch.jpg` | `#00E5FF` (electric cyan) | `die-cut-sticker` (6px `#F7F1E3`) | Soft bouncy craft hop | Warm filtered felt marimba/thump |

Target demo runtime: **24–30 seconds** total:
- `0.0–1.5 s`: Already playing `ballpoint-doodle` mid-jump, immediately slamming `ref-delft-mug.jpg` onto the canvas -> world transforms mid-jump before 2.0 s!
- `1.5–9.5 s`: Play through porcelain section; sheet thumbnails light up; manifest ticker updates; latency badge visible.
- `9.5–17.5 s`: Slam `ref-comic-panel.jpg` mid-air -> halftone comic takeover + synth timbre switch.
- `17.5–23.5 s`: Slam `ref-felt-patch.jpg` -> stitched felt takeover + dash to goal beacon + hit-stop celebration!
- `23.5–27.0 s`: HyperFrames kinetic end card (beat-synced cut on goal impact).

---

## 6. HOLD Discipline

While NB3 is on HOLD:
- **Zero** NB3 image generation calls are made by any thread.
- `worker-pipeline` generates deterministic flat neutral placeholder JPGs with centered text labels (e.g. `PLACEHOLDER: delft-porcelain / sprite-sheet`) on the style's exact anti-palette matte color so the LAB keyer, grid slicer, parallax scroller, UI thumbnails, and recording pipeline are 100% tested end-to-end.
- Every placeholder entry in `public/assets/asset-manifest.json` MUST carry `"placeholder": true`.
- Once `"You are cleared to generate NB3 now; HOLD lifted for this build only."` arrives, placeholders are replaced with NB3 outputs and flipped to `"placeholder": false`, `scripts/generate-visual-audit.mjs` is executed and verified with 0 remaining placeholders, and the final demo MP4 is recorded.
