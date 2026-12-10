# Game Engine & Style Pack Contract (`docs/CONTRACT-game.md`)

> Proposed by `worker-game` while `docs/CONTRACT.md` is not yet present. If `lead` publishes `docs/CONTRACT.md`, `worker-game` will align to it.

## 1. Ownership Boundaries

- **`worker-game` owns**: `package.json`, `index.html`, `vite.config.ts`, `tsconfig.json`, `src/app/`, `src/game/`, `src/audio/`, `src/ui/`, `status/worker-game.md`, `docs/CONTRACT-game.md`.
- **`worker-pipeline` owns** (proposed): `src/pipeline/`, `scripts/`, `public/assets/styles/`, `public/assets/ui/`, `status/worker-pipeline.md`.
- **`lead` owns** (proposed): `docs/CONTRACT.md`, `docs/VISUAL-AUDIT.md`, `demo/`, integration glue, `status/lead.md`.

Dev server port: **5415** (`http://localhost:5415`).

---

## 2. Core Data Interfaces (exported from `src/game/types.ts`)

### 2.1 `SpriteId` & `SpriteSheetAsset`

The structured NB3 sprite sheet contains a minimum of 6 cells (optionally 7-8 with a dedicated goal totem and landing pose):

```ts
export type SpriteId =
  | 'hero_idle'
  | 'hero_jump'
  | 'hazard_1'
  | 'hazard_2'
  | 'hazard_3'
  | 'platform_tile'
  | 'goal_totem';

export interface SpriteRegion {
  /** Normalized 0..1 coordinates within the sprite sheet image */
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface SpriteSheetAsset {
  /** Image URL (relative to public/, e.g. '/assets/styles/delft-porcelain/sheet.png') or data URL. Null when placeholder. */
  url: string | null;
  /** Optional pre-keyed transparent PNG produced by LAB flood-fill + erosion + spill suppression + 6px die-cut border */
  keyedUrl?: string | null;
  /** MUST be true until replaced by genuine NB3 output */
  placeholder: boolean;
  /** Text label rendered on neutral placeholder tile while on HOLD */
  label: string;
  /** Anti-palette solid matte hex chosen by Neon for keying */
  matteColor: string;
  /** Whether the runtime should apply die-cut sticker border compositing (when not already baked into keyedUrl) */
  applyDieCutBorder?: boolean;
  grid: {
    cols: number;
    rows: number;
  };
  regions: Record<SpriteId, SpriteRegion>;
}
```

### 2.2 `StripAsset` (Parallax Backdrop & Optional Terrain/Foreground)

```ts
export interface StripAsset {
  url: string | null;
  placeholder: boolean;
  label: string;
  /** 0.0 = static sky, 0.25 = mid parallax, 0.5 = near parallax, 1.15 = foreground */
  parallaxFactor: number;
  /** Tile horizontally seamlessly */
  seamlessX: boolean;
}
```

### 2.3 `StyleManifest` (Neon Synchronized Rules)

```ts
export interface StylePalette {
  primary: string;
  secondary: string;
  accent: string;
  ink: string;
  surface: string;
  stickerBorder: string;
}

export interface StyleManifest {
  heroSilhouette: string;
  poseList: string[];
  obstacleSet: [string, string, string];
  platformStyle: string;
  parallaxLayers: string[];
  palette: StylePalette;
  antiPaletteMatte: string;
  stickerBorderPx: number;
  prompts: {
    spriteSheet: string;
    backdropStrip: string;
    terrainStrip?: string;
  };
}
```

### 2.4 `StylePhysics` & `StyleSynthProfile`

```ts
export interface StylePhysics {
  gravity: number;         // px/s^2 (e.g. 1700)
  jumpVelocity: number;    // negative px/s (e.g. -640)
  moveSpeed: number;       // px/s (e.g. 310)
  airControl: number;      // 0..1
  groundAccel: number;     // px/s^2
  groundFriction: number;  // 0..1 per 60hz tick
  maxFallSpeed: number;    // px/s
  coyoteTimeMs: number;    // ms
  jumpBufferMs: number;    // ms
  squashJump: [number, number];
  squashLand: [number, number];
  maxTiltRad: number;
}

export type SynthPresetId = 'ballpoint' | 'porcelain' | 'comic' | 'felt' | 'custom';

export interface StyleSynthProfile {
  preset: SynthPresetId;
  materialLabel: string;
  baseFreqHz: number;
  oscType: OscillatorType;
  harmonicRatio: number;
  filterFreqHz: number;
  filterQ: number;
  attackMs: number;
  decayMs: number;
  noiseMix: number;      // 0..1
  detuneCents: number;
  scale: number[];       // semitone offsets
}
```

### 2.5 `StylePack`

```ts
export interface StylePack {
  id: string;
  name: string;
  pitch: string;
  materialTag: SynthPresetId;
  source: 'cached' | 'live';
  latencyMs: number;
  placeholder: boolean;
  manifest: StyleManifest;
  physics: StylePhysics;
  synth: StyleSynthProfile;
  assets: {
    referenceImage?: { url: string | null; placeholder: boolean; label: string };
    spriteSheet: SpriteSheetAsset;
    backdropStrip: StripAsset;
    terrainStrip?: StripAsset;
  };
  /** Optional level override (e.g. Desk Platformer vision JSON) */
  levelOverride?: LevelDefinition;
}
```

### 2.6 `LevelDefinition` (JSON Level Loader)

```ts
export interface PlatformRect {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  kind?: 'solid' | 'oneway' | 'goal_pad';
}

export interface HazardDef {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  sprite: 'hazard_1' | 'hazard_2' | 'hazard_3';
  patrol?: { axis: 'x' | 'y'; range: number; speed: number; phase?: number };
}

export interface LevelDefinition {
  id: string;
  name: string;
  width: number;
  height: number;
  spawn: { x: number; y: number };
  goal: { x: number; y: number; w: number; h: number };
  platforms: PlatformRect[];
  hazards: HazardDef[];
}
```

---

## 3. Pipeline Integration & Disk Cache Convention

`worker-game` automatically fetches `/assets/styles/index.json` (if present in `public/assets/styles/index.json`) and `/assets/ui/manifest.json` (if present in `public/assets/ui/manifest.json`) on startup:

- **`public/assets/styles/index.json`**:
  ```json
  {
    "defaultStyleId": "ballpoint-doodle",
    "styles": [ /* StylePack[] or relative JSON paths */ ]
  }
  ```
- **`public/assets/ui/manifest.json`**:
  ```json
  {
    "cabinetFrame": { "url": null, "placeholder": true, "label": "NB3 CABINET FRAME" },
    "dropzoneCard": { "url": null, "placeholder": true, "label": "NB3 DROPZONE SLOT" },
    "endCardBackdrop": { "url": null, "placeholder": true, "label": "NB3 END CARD" }
  }
  ```

For live mode, `worker-pipeline` can register a live provider via `registerStylePipeline(adapter)` (exported from `src/app/pipelineRegistry.ts`) or expose a local Vite middleware endpoint `POST /api/style-swap` returning SSE/JSON events:
- `{ type: 'manifest', manifest, physics, synth, latencyMs }`
- `{ type: 'asset', slot: 'spriteSheet' | 'backdropStrip' | 'terrainStrip', asset, latencyMs }`
- `{ type: 'complete', pack, latencyMs }`

---

## 4. Playwright / Recording Automation Bridge (`window.__STYLE_SWAP__`)

Exposed on `window.__STYLE_SWAP__` for deterministic tests and 60 fps Playwright frame-by-frame recording:

- `getState()`: snapshot of hero physics, active style, transition progress, level progress, FPS, virtual clock
- `setInput(partial)`: drive `{ left, right, jump }` programmatically
- `resetLevel()`: reset hero to spawn without changing style
- `swapStyle(styleIdOrPack, options?)`: trigger zero-pause mid-jump swap (supports `{ staged?: boolean; stageIntervalMs?: number }`)
- `dropFileMock(styleId, options?)`: simulate dropping a moodboard card onto the canvas with glowing dropzone visual feedback
- `setDeterministicClock(enabled)`: switch engine between `requestAnimationFrame` and manual `stepFrame(dtMs)`
- `stepFrame(dtMs)`: advance physics + animations + transition + audio event clock by exact `dtMs` and render one frame
- `getAudioLog()` / `clearAudioLog()` / `renderRecordedAudioWav(durationSec?)`: export exact-sync synthesized Web Audio WAV for ffmpeg muxing
