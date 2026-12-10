# Visual Audit — nbt-style-swap ("Your Mug Is Now a Game")

- **Generated**: 2026-12-10T10:02:21.709Z
- **Source Manifest**: `art/asset-manifest.json`
- **NB3 HOLD Status**: `CLEARED`
- **NB3 Visual Assets**: 23 total (23 final NB3, 0 placeholder)
- **Code Visual / Audio Layers**: 7 (all justified as motion/compositing/typography/synth)
- **Styles Indexed**: 5
- **UI Manifest Loaded**: yes
- **Pre-Recording Gate**: PASS

## 1. Per-Style NB3 Sheet Budget (Target: 2–3 calls/style)

| Style ID | NB3 Sheet Calls | Budget Status |
|---|---:|---|
| `ballpoint-doodle` | 3 | OK (<= 3) |
| `delft-porcelain` | 3 | OK (<= 3) |
| `comic-halftone` | 3 | OK (<= 3) |
| `felt-patch` | 3 | OK (<= 3) |
| `desk-platformer` | 3 | OK (<= 3) |

## 2. NB3 Visual Assets Inventory

| Asset ID | Category | Style | Dimensions | Anchor Depth | Placeholder | On Disk | Path |
|---|---|---|---|---:|---|---|---|
| `ui__cabinetFrame` | ui | `ui` | 1920x1080 | 0 | no | 1231.5 KB (+keyed) | `assets/ui/cabinet-frame.png` |
| `ui__dropzoneCard` | ui | `ui` | 1024x384 | 0 | no | 1605.6 KB | `assets/ui/dropzone-slot.png` |
| `ui__endCardBackdrop` | ui | `ui` | 1920x1080 | 0 | no | 1777.4 KB | `assets/ui/end-card.png` |
| `ref-ballpoint-doodle` | reference | `ballpoint-doodle` | 768x768 | 0 | no | 1824.3 KB | `assets/references/ballpoint-doodle.png` |
| `ref-delft-porcelain` | reference | `delft-porcelain` | 768x768 | 0 | no | 1908.5 KB | `assets/references/delft-porcelain.png` |
| `ref-comic-halftone` | reference | `comic-halftone` | 768x768 | 0 | no | 2675.3 KB | `assets/references/comic-halftone.png` |
| `ref-felt-patch` | reference | `felt-patch` | 768x768 | 0 | no | 2891.1 KB | `assets/references/felt-patch.png` |
| `ref-desk-platformer` | reference | `desk-platformer` | 1024x576 | 0 | no | 1347.1 KB | `assets/references/desk-platformer.png` |
| `ballpoint-doodle__spriteSheet` | style | `ballpoint-doodle` | 1536x768 | 1 | no | 1167.3 KB (+keyed) | `assets/styles/ballpoint-doodle/sheet.png` |
| `ballpoint-doodle__backdropStrip` | style | `ballpoint-doodle` | 1792x768 | 1 | no | 1689.2 KB | `assets/styles/ballpoint-doodle/backdrop.png` |
| `ballpoint-doodle__terrainStrip` | style | `ballpoint-doodle` | 1536x384 | 1 | no | 2310.2 KB | `assets/styles/ballpoint-doodle/terrain.png` |
| `delft-porcelain__spriteSheet` | style | `delft-porcelain` | 1536x768 | 1 | no | 1185.7 KB (+keyed) | `assets/styles/delft-porcelain/sheet.png` |
| `delft-porcelain__backdropStrip` | style | `delft-porcelain` | 1792x768 | 1 | no | 2166.9 KB | `assets/styles/delft-porcelain/backdrop.png` |
| `delft-porcelain__terrainStrip` | style | `delft-porcelain` | 1536x384 | 1 | no | 1713.6 KB | `assets/styles/delft-porcelain/terrain.png` |
| `comic-halftone__spriteSheet` | style | `comic-halftone` | 1536x768 | 1 | no | 1172.1 KB (+keyed) | `assets/styles/comic-halftone/sheet.png` |
| `comic-halftone__backdropStrip` | style | `comic-halftone` | 1792x768 | 1 | no | 2805.7 KB | `assets/styles/comic-halftone/backdrop.png` |
| `comic-halftone__terrainStrip` | style | `comic-halftone` | 1536x384 | 1 | no | 2678.5 KB | `assets/styles/comic-halftone/terrain.png` |
| `felt-patch__spriteSheet` | style | `felt-patch` | 1536x768 | 1 | no | 1099.4 KB (+keyed) | `assets/styles/felt-patch/sheet.png` |
| `felt-patch__backdropStrip` | style | `felt-patch` | 1792x768 | 1 | no | 2293.2 KB | `assets/styles/felt-patch/backdrop.png` |
| `felt-patch__terrainStrip` | style | `felt-patch` | 1536x384 | 1 | no | 2719.9 KB | `assets/styles/felt-patch/terrain.png` |
| `desk-platformer__spriteSheet` | style | `desk-platformer` | 1536x768 | 1 | no | 999.1 KB (+keyed) | `assets/styles/desk-platformer/sheet.png` |
| `desk-platformer__backdropStrip` | style | `desk-platformer` | 1792x768 | 1 | no | 1928.8 KB | `assets/styles/desk-platformer/backdrop.png` |
| `desk-platformer__terrainStrip` | style | `desk-platformer` | 1536x384 | 1 | no | 2203.7 KB | `assets/styles/desk-platformer/terrain.png` |

## 3. Code-Rendered Layers (Justification Required)

| Layer ID | Category | Why Code (Not NB3) |
|---|---|---|
| `code-hero-kinematics` | procedural-motion | Real-time 60 fps squash-and-stretch matrix, velocity tilt, jump anticipation, and hit-stop freeze applied to NB3 hero cutouts (art itself is NB3). |
| `code-style-swap-wipe` | shader-compositor | Zero-pause 60 fps directional/radial transition mask compositing old and new NB3 worlds mid-jump without halting physics. |
| `code-lab-cutout-sticker` | shader-compositor | CIE-LAB border-seeded flood-fill, edge erosion, spill suppression, and 6 px cream die-cut sticker border / palette outline composited onto opaque NB3 JPG sheets. |
| `code-micro-particles` | micro-particles | Physics-driven transient impact dots/sparks (< 6 px) for footsteps, jump dust, card-slam shockwave, and goal celebration. |
| `code-dropzone-glow` | shader-compositor | Interactive drag-over CSS/canvas glow pulse and bounding highlight over the NB3 dropzone slot. |
| `code-hud-typography` | kinetic-typography | Dynamic live-updating text strings: Neon manifest JSON ticker, real-latency badge (ms / CACHED / LIVE), FPS telemetry, and HyperFrames kinetic captions. |
| `code-webaudio-synth` | audio-synth | 100% procedural Web Audio API per-material synthesizer (standing rule: no audio samples; every interaction has synthesized sound). |

## 4. Audit Findings & Gate Checklist

- [x] All NB3 assets generated (`placeholder: false`), present on disk, and within the 2–3 sheets/style budget.
- [x] Zero procedural/canvas imagery substituting for NB3 art.
- [x] Ready to record `demo/nbt-style-swap.mp4`.
