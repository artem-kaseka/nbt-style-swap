/**
 * Core shared types for the Gemini Neon planning layer and NB3 style pipeline.
 * Structurally aligned with `docs/CONTRACT-game.md` so `src/game/` and `src/pipeline/`
 * interoperate directly without translation boilerplate.
 */

export type SpriteId =
  | 'hero_idle'
  | 'hero_jump'
  | 'hazard_1'
  | 'hazard_2'
  | 'hazard_3'
  | 'platform_tile'
  | 'goal_totem';

export const SPRITE_IDS: readonly SpriteId[] = [
  'hero_idle',
  'hero_jump',
  'hazard_1',
  'hazard_2',
  'hazard_3',
  'platform_tile',
  'goal_totem',
] as const;

export interface SpriteRegion {
  /** Normalized 0..1 coordinates within the sprite sheet image */
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface SpriteSheetAsset {
  /** Image URL (e.g. '/assets/styles/delft-porcelain/sheet.png') or data URL. Null when placeholder fallback only. */
  url: string | null;
  /** Pre-keyed transparent PNG produced by LAB flood-fill + erosion + spill suppression + 6px die-cut border */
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

export interface StripAsset {
  url: string | null;
  placeholder: boolean;
  label: string;
  /** 0.0 = static sky, 0.25 = mid parallax, 0.5 = near parallax, 1.15 = foreground */
  parallaxFactor: number;
  /** Tile horizontally seamlessly */
  seamlessX: boolean;
}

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

export interface StylePhysics {
  gravity: number;
  jumpVelocity: number;
  moveSpeed: number;
  airControl: number;
  groundAccel: number;
  groundFriction: number;
  maxFallSpeed: number;
  coyoteTimeMs: number;
  jumpBufferMs: number;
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
  noiseMix: number;
  detuneCents: number;
  scale: number[];
}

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
  levelOverride?: LevelDefinition;
}

/**
 * Synchronized art-direction lock emitted by Neon and shared across all 2-3 NB3 prompts
 * for a single style so sprite sheet, parallax backdrop, and terrain strip match seamlessly.
 */
export interface ArtDirectionSpec {
  medium: string;
  lineWeight: string;
  shading: string;
  surfaceTexture: string;
  lighting: string;
  paletteRules: string;
  negativeConstraints: string[];
  goalTotemDescription: string;
  backdropTheme: string;
  terrainTheme: string;
}

export interface RgbColor {
  r: number;
  g: number;
  b: number;
}

export interface LabColor {
  l: number;
  a: number;
  b: number;
}

export interface AntiPaletteSelection {
  hex: string;
  rgb: RgbColor;
  lab: LabColor;
  name: string;
  minDeltaE: number;
  averageDeltaE: number;
}

export interface NeonPlanInput {
  pitch: string;
  styleIdHint?: string;
  referenceName?: string;
  referenceHash?: string;
  /** Optional RGBA sample extracted from a dropped reference image for live palette lock */
  referenceSample?: {
    width: number;
    height: number;
    data: Uint8ClampedArray;
  };
  /** Optional pre-extracted hex palette from the dropped image */
  referencePaletteHexes?: string[];
  /** 'platformer' (standard) or 'desk' (Desk Platformer stretch mode) */
  mode?: 'platformer' | 'desk';
  /** Optional external Neon LLM adapter (never uses ~/.config/gemini-api/config.yaml) */
  llmAdapter?: NeonLlmAdapter;
}

export interface NeonPlanResult {
  styleId: string;
  displayName: string;
  pitch: string;
  materialTag: SynthPresetId;
  manifest: StyleManifest;
  artDirection: ArtDirectionSpec;
  antiPalette: AntiPaletteSelection;
  physics: StylePhysics;
  synth: StyleSynthProfile;
  level: LevelDefinition;
  latencyMs: number;
  source: 'preset' | 'heuristic-neon' | 'llm-neon';
}

export interface NeonLlmAdapter {
  plan(input: NeonPlanInput): Promise<Partial<NeonPlanResult> | null>;
}

export interface DeskVisionPlatformCandidate {
  label?: string;
  /** Normalized 0..1 or pixel coordinates */
  x: number;
  y: number;
  w: number;
  h: number;
  kind?: 'solid' | 'oneway' | 'goal_pad';
  confidence?: number;
}

export interface DeskVisionHazardCandidate {
  label?: string;
  x: number;
  y: number;
  w: number;
  h: number;
  sprite?: 'hazard_1' | 'hazard_2' | 'hazard_3';
}

export interface DeskVisionInput {
  deskName?: string;
  imageWidth?: number;
  imageHeight?: number;
  targetWidth?: number;
  targetHeight?: number;
  normalizedCoords?: boolean;
  platforms: DeskVisionPlatformCandidate[];
  hazards?: DeskVisionHazardCandidate[];
  spawn?: { x: number; y: number };
  goal?: { x: number; y: number; w: number; h: number };
}
