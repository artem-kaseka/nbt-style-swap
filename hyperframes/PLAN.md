# HyperFrames Motion-Graphics Plan — nbt-style-swap

**Motion Direction**: Fast, tactile, dynamic, kinetic type, hard cuts, beat-synced at **128 BPM** (`1 beat = 468.75 ms = 28.125 frames @ 60 fps`). Never a calm narrative. Cold open straight into live mid-jump gameplay so the **first transformation lands inside 1.5 seconds**.

---

## Master Demo Timeline (27.2 s @ 60 fps = 1,632 frames)

| Time (s) | Frames | Beat | Layer | Action |
|---|---|---|---|---|
| `0.00–0.85` | `0–51` | B0–B1 | Live Game + HF Overlay | **COLD OPEN**: Already running & leaping in `ballpoint-doodle`. Kinetic corner flash: `LIVE PLAY · BALLPOINT DOODLE`. |
| `0.85–1.45` | `51–87` | B2–B3 | Live Game + HF Overlay | **HOOK SLAM #1**: `ref-delft-mug.jpg` slams onto live canvas **mid-jump**. Directional wipe sweeps across playfield without pausing physics! Kinetic punch: `DROP A MUG → ZERO PAUSE`. |
| `1.45–8.50` | `87–510` | B3–B18 | Live Game + HF Overlay | Playing in `delft-porcelain`: porcelain chime audio, 3 NB3 sheet thumbnails light up under cabinet (`SPRITE SHEET` / `BACKDROP` / `FOREGROUND`), Neon manifest ticker streams palette + anti-palette matte `#00FF66`, latency badge visible. |
| `8.50–9.20` | `510–552` | B18–B20 | Live Game + HF Overlay | **SWAP #2**: `ref-comic-panel.jpg` slams mid-air → `halftone-comic` takeover + punchy arcade FM audio switch. Kinetic stamp: `COMIC PANEL · 2–3 SHEETS`. |
| `9.20–16.00` | `552–960` | B20–B34 | Live Game + HF Overlay | High-energy comic platforming over patrolling hazards, die-cut outlines popping cleanly over parallax strip, real-latency badge toggle visible. |
| `16.00–16.70` | `960–1002` | B34–B36 | Live Game + HF Overlay | **SWAP #3**: `ref-felt-patch.jpg` slams mid-jump → `stitched-felt` takeover + warm felt marimba timbre. Kinetic stamp: `FELT SWATCH · LIVE TIMBRE`. |
| `16.70–23.20` | `1002–1392` | B36–B49 | Live Game | Final sprint through felt obstacles → leaps into **Goal Beacon** at `22.60 s` → **60 ms hit-stop** + celebration burst + goal fanfare! |
| `23.20–24.00` | `1392–1440` | B50–B51 | Live Game | Victory settle (0.8 s beat hold). |
| `24.00–27.20` | `1440–1632` | B51–B58 | **HF End Card** | **HARD CUT** to HyperFrames `end-card` (`3.2 s`): NB3 `end-card-bg.jpg` backdrop + kinetic title `YOUR MUG IS NOW A GAME.` + 4-style swatch lockup + `GEMINI 4 NEON × NANO BANANA 3` spec bar. |

---

## HyperFrames Compositions

1. **`hyperframes/kinetic-overlay/index.html`**
   - Canvas: `1920x1080`, `60 fps`, `24.0 s` (`1440` frames), **transparent background** (`rgba(0,0,0,0)`).
   - Renders snappy beat-synced kinetic captions & hard-cut corner callouts that composite cleanly over the gameplay recording (`overlay=0:0:shortest=1` in ffmpeg).
   - Never covers the hero, dropzone, sheet strip, or manifest ticker (anchored to crisp top-left / top-center punch zones).

2. **`hyperframes/end-card/index.html`**
   - Canvas: `1920x1080`, `60 fps`, `3.2 s` (`192` frames), opaque composition backed by NB3 `public/assets/ui/end-card-bg.jpg`.
   - Displays all 4 starter moodboard reference cards (`ref-ballpoint-doodle.jpg`, `ref-delft-mug.jpg`, `ref-comic-panel.jpg`, `ref-felt-patch.jpg`) snapping into place on 128 BPM beats, locked under kinetic display typography (`YOUR MUG IS NOW A GAME.`).

---

## Render Modes

Both compositions implement:
- Standard HyperFrames metadata attributes (`data-composition-id`, `data-width`, `data-height`, `data-fps`, `data-duration`) and `window.__hyperframesSeek(seconds)` deterministic frame-seeking.
- Rendering via `npx -y hyperframes render` **OR** via Lead's `scripts/render-hyperframes.mjs` (Playwright deterministic frame capture -> ffmpeg PNG sequence / ProRes/VP9 alpha overlay -> final mux), ensuring zero timing drift at 60 fps.
