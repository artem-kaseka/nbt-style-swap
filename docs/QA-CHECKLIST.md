# QA & Release Checklist — nbt-style-swap ("Your Mug Is Now a Game")

Use this checklist before lifting HOLD dry-run signoff and again as the **mandatory pre-recording gate** after NB3 clearance.

---

## 1. NB3 & HOLD Compliance
- [ ] **During HOLD**: Zero NB3 image calls executed; all NB3 asset entries in `art/asset-manifest.json` carry `placeholder: true`.
- [ ] **No API Key Leakage**: Zero reads of `~/.config/gemini-api/config.yaml` anywhere in the repo.
- [ ] **No External Publishing**: Zero git remotes, zero pushes, zero deployments, zero modifications outside `/home/artem/.t3/projects/nbt-style-swap/`.
- [ ] **Post-Clearance Only**: `node scripts/generate-visual-audit.mjs --strict` exits `0` (`0` placeholders remaining, every NB3 asset present on disk, every style `<= 3` NB3 sheet calls, `anchorChainDepth <= 2`).
- [ ] **No Procedural Substitutes**: Every visual surface NB3 can make (cabinet bezel, dropzone slot, starter moodboard swatches, sprite sheets, parallax backdrops, terrain strips, end-card backdrop) is a real NB3 image, never canvas-drawn placeholder art.

---

## 2. Core Gameplay & Zero-Pause Style Swap
- [ ] **Instant Playable Hook**: Page boots straight into playable `ballpoint-doodle` at 60 fps (no blocking start modal).
- [ ] **Mid-Jump Swap**: Dropping a moodboard card (`delft-porcelain`, `comic-halftone`, `felt-patch`) while the hero is airborne transforms the world smoothly via directional/radial wipe **without pausing, resetting, or teleporting physics**.
- [ ] **Physics Feel Differentiation**: Each style smoothly interpolates its Neon-tuned physics (`gravity`, `jumpVelocity`, `moveSpeed`, squash/stretch, velocity tilt) without mid-air glitches.
- [ ] **Cut-Out Fidelity**: CIE-LAB flood-fill + edge erosion + spill suppression + 6 px cream die-cut sticker border (or palette ink outline) produces clean sprites with **zero matte/JPG fringing** on every sheet.
- [ ] **Hit-Stop & Goal Loop**: Hazard contact triggers brief tactile hit-stop + audio bonk; landing the goal totem triggers celebratory hit-stop + fanfare + victory state.

---

## 3. Pipeline, Caching & Live Mode
- [ ] **Disk Cache Keying**: Every generated sheet is cached by SHA-256 `hash(prompt + inputs)` under `assets/cache/`.
- [ ] **Live Mode Works**: Switching to LIVE mode and dropping a custom image calls `POST /api/style-swap`, streams manifest + sheet arrival events, updates the manifest ticker and sheet-thumbnail strip, and displays an **honest real latency badge** (`ms` / `s`).
- [ ] **Sheet Strip & Manifest Ticker**: 2–3 sheet thumbnails visibly light up under the cabinet as each sheet arrives; Neon manifest ticker shows palette, anti-palette matte chip, line weight, and prompts.
- [ ] **Seam Check**: `node scripts/verify-seams.mjs` exits `0`, `npm run build` and `npm test` pass with zero errors.

---

## 4. Web Audio Synthesis
- [ ] **Zero Sample Files**: 100% synthesized via Web Audio API (no `.mp3`/`.wav`/`.ogg` assets).
- [ ] **Every Interaction Sounds**: Jump, land, footstep, card hover/drop slam, manifest tick, sheet arrival ping, style-swap chord, hazard bonk, and goal fanfare all synthesize distinct audio.
- [ ] **Per-Style Timbre Switch**: Audibly distinct material timbres across Ballpoint (paper scratch), Delft Porcelain (ceramic bell/clink), Halftone Comic (punchy FM zap), and Stitched Felt (warm muffled marimba/thump).
- [ ] **Offline WAV Export**: `window.__STYLE_SWAP__.renderRecordedAudioWav()` returns valid PCM WAV aligned to the exact frame timestamps.

---

## 5. Demo Video Quality Gate (`demo/nbt-style-swap.mp4`)
- [ ] **Resolution & Framerate**: `1920x1080` @ `60 fps` (verified via `ffprobe`).
- [ ] **Codec & Container**: H.264 High (`libx264`, `-profile:v high`), `yuv420p`, CRF `>= 20`, `+faststart`, AAC audio muxed.
- [ ] **File Size**: Strictly **under 40 MB**.
- [ ] **Duration**: **20–40 seconds** (target ~27.2 s).
- [ ] **Hook < 2 s**: Already playing at `0.0 s`; first moodboard mug slam transforms the live world mid-jump before `2.0 s`.
- [ ] **3 Styles + Goal + HyperFrames End Card**: Ballpoint -> Delft -> Comic -> Felt -> goal hit-stop -> hard-cut HyperFrames kinetic end card.
- [ ] **Honest Wait Badges**: Any sped-up live waits are explicitly badged; cached swaps are honestly badged.
- [ ] **Visual Spot-Check**: Inspect extracted keyframes (hook @ 1.5 s, each style swap, sheet strip, end card) to confirm zero clipping, zero text overlap, zero JPG matte fringe, and crisp legibility.
