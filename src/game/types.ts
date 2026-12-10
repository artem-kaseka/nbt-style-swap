export type SpriteId =
  | 'hero_idle'
  | 'hero_jump'
  | 'hazard_1'
  | 'hazard_2'
  | 'hazard_3'
  | 'platform_tile'
  | 'goal_totem';

export interface SpriteRegion {
  /** Normalized 0..1 coordinates within the sprite sheet */
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface SpriteSheetAsset {
  url: string | null;
  keyedUrl?: string | null;
  placeholder: boolean;
  label: string;
  matteColor: string;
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
  parallaxFactor: number;
  seamlessX: boolean;
}

export interface UiAssetRef {
  url: string | null;
  placeholder: boolean;
  label: string;
}

export interface UiAssetsManifest {
  cabinetFrame: UiAssetRef;
  dropzoneCard: UiAssetRef;
  endCardBackdrop: UiAssetRef;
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

export type PlatformKind = 'solid' | 'oneway' | 'goal_pad' | 'bounce' | 'moving';

export interface PlatformMoveSpec {
  axis: 'x' | 'y';
  range: number;
  speed: number;
  phase?: number;
}

export interface PlatformRect {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  kind?: PlatformKind;
  /** Optional launch velocity (negative px/s) for bounce pads; defaults to -960 */
  bounceVelocity?: number;
  /** Optional oscillation config for moving platforms */
  move?: PlatformMoveSpec;
}

export interface HazardPatrolSpec {
  axis: 'x' | 'y' | 'orbit';
  range: number;
  /** Optional vertical radius for orbit patrols (defaults to range * 0.55) */
  rangeY?: number;
  speed: number;
  phase?: number;
  /** When true on orbit patrols, traces a Lissajous figure-8 instead of an ellipse */
  figure8?: boolean;
}

export interface HazardDef {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  sprite: 'hazard_1' | 'hazard_2' | 'hazard_3';
  patrol?: HazardPatrolSpec;
}

export type CollectibleKind = 'star' | 'shard' | 'bean';

export interface CollectibleDef {
  id: string;
  x: number;
  y: number;
  value?: number;
  kind?: CollectibleKind;
}

export interface CheckpointDef {
  id: string;
  /** World X center of the checkpoint beacon */
  x: number;
  /** World Y of the platform surface the checkpoint beacon stands on */
  y: number;
  label?: string;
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
  collectibles?: CollectibleDef[];
  checkpoints?: CheckpointDef[];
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
    referenceImage?: UiAssetRef;
    spriteSheet: SpriteSheetAsset;
    backdropStrip: StripAsset;
    terrainStrip?: StripAsset;
  };
  levelOverride?: LevelDefinition;
}

export type SheetSlot = 'spriteSheet' | 'backdropStrip' | 'terrainStrip';

export interface InputState {
  left: boolean;
  right: boolean;
  jump: boolean;
}

export interface HeroState {
  x: number;
  y: number;
  w: number;
  h: number;
  vx: number;
  vy: number;
  grounded: boolean;
  facing: 1 | -1;
  coyoteTimerMs: number;
  jumpBufferTimerMs: number;
  invulnTimerMs: number;
  scaleX: number;
  scaleY: number;
  scaleVx: number;
  scaleVy: number;
  tiltRad: number;
  stepTimerMs: number;
  airTimeMs: number;
  checkpointX: number;
  checkpointY: number;
  jumpsCount: number;
  hitsCount: number;
  /** Smoothly accumulated distance-based stride angle (radians) */
  runPhase: number;
  /** True when hero is sharply reversing horizontal direction on ground */
  skidActive: boolean;
  /** 0..1 decaying landing impact intensity */
  landingImpact: number;
  /** Mid-air flip/spin angle (radians) triggered by bounce pads */
  bounceSpinRad: number;
  /** Remaining duration (ms) of active bounce-pad spin */
  bounceSpinTimerMs: number;
  /** Celebratory bounce/dance phase (radians) advancing when goalReached is true */
  victoryBouncePhase: number;
  /** ID of the platform the hero is currently grounded on, or null when airborne */
  groundedPlatformId: string | null;
}

export interface PlatformRuntime {
  id: string;
  def: PlatformRect;
  x: number;
  y: number;
  prevX: number;
  prevY: number;
  vx: number;
  vy: number;
  /** Remaining spring recoil duration (ms, 0..320) after bounce pad trigger */
  recoilMs: number;
  /** Normalized 0..1 bounce compression/rebound progress (0 when idle) */
  bounceProgress: number;
  /** Current oscillation angle (radians) for moving platforms */
  movePhase: number;
}

export interface HazardRuntime {
  def: HazardDef;
  x: number;
  y: number;
  vx: number;
  vy: number;
  bobPhase: number;
  spinRad: number;
}

export interface CollectibleRuntime {
  id: string;
  def: CollectibleDef;
  x: number;
  y: number;
  collected: boolean;
  collectedAtMs: number | null;
  bobPhase: number;
}

export interface CheckpointRuntime {
  id: string;
  def: CheckpointDef;
  x: number;
  y: number;
  activated: boolean;
  activatedAtMs: number | null;
  wavePhase: number;
}

export interface TransitionState {
  active: boolean;
  fromPack: StylePack | null;
  progress: number;
  durationMs: number;
  originScreenX: number;
  originScreenY: number;
}

export interface SheetArrivalState {
  spriteSheet: { status: 'idle' | 'loading' | 'ready'; latencyMs: number | null };
  backdropStrip: { status: 'idle' | 'loading' | 'ready'; latencyMs: number | null };
  terrainStrip: { status: 'idle' | 'loading' | 'ready'; latencyMs: number | null };
}

export interface SimulationState {
  level: LevelDefinition;
  hero: HeroState;
  platformStates: PlatformRuntime[];
  hazards: HazardRuntime[];
  collectibles: CollectibleRuntime[];
  checkpoints: CheckpointRuntime[];
  score: number;
  collectedCount: number;
  totalCollectibles: number;
  comboCount: number;
  comboTimerMs: number;
  activeCheckpointId: string | null;
  cameraX: number;
  cameraShakeMs: number;
  cameraShakeMag: number;
  hitStopMs: number;
  elapsedMs: number;
  runTimeMs: number;
  goalReached: boolean;
  goalReachElapsedMs: number;
  prevJumpHeld: boolean;
  swapCount: number;
  visitedStyleIds: string[];
}

export type GameEvent =
  | { type: 'jump'; style: StylePack; airJump: boolean }
  | { type: 'land'; style: StylePack; impactSpeed: number }
  | { type: 'step'; style: StylePack }
  | {
      type: 'bounce';
      style: StylePack;
      platformId: string;
      x: number;
      y: number;
      velocity: number;
    }
  | {
      type: 'collect';
      style: StylePack;
      collectibleId: string;
      x: number;
      y: number;
      value: number;
      collectedCount: number;
      totalCollectibles: number;
      comboCount: number;
      score: number;
    }
  | {
      type: 'checkpoint';
      style: StylePack;
      checkpointId: string;
      x: number;
      y: number;
      label?: string;
    }
  | { type: 'hazard_hit'; style: StylePack; hazardId: string }
  | {
      type: 'goal_reached';
      style: StylePack;
      runTimeMs: number;
      swapCount: number;
      score?: number;
      collectedCount?: number;
      totalCollectibles?: number;
    }
  | { type: 'drop_received'; label: string; source: 'cached' | 'live' }
  | { type: 'manifest_ready'; pack: StylePack; latencyMs: number }
  | { type: 'sheet_ready'; slot: SheetSlot; pack: StylePack; latencyMs: number }
  | { type: 'style_swapped'; pack: StylePack; previousStyleId: string; midJump: boolean; latencyMs: number }
  | { type: 'level_reset'; levelId: string };

export interface SwapOptions {
  staged?: boolean;
  stageIntervalMs?: number;
  source?: 'cached' | 'live';
  latencyMs?: number;
  speedupLabel?: string | null;
}

export interface StylePipelineCallbacks {
  onManifest: (manifest: StyleManifest, physics: StylePhysics, synth: StyleSynthProfile, latencyMs: number) => void;
  onAssetReady: (slot: SheetSlot, asset: SpriteSheetAsset | StripAsset, latencyMs: number) => void;
  onComplete: (pack: StylePack, totalLatencyMs: number) => void;
  onError: (err: Error) => void;
}

export interface StylePipelineAdapter {
  readonly name: string;
  generateFromImage(
    file: File | Blob,
    pitch: string,
    callbacks: StylePipelineCallbacks,
  ): Promise<void>;
}

export interface GameSnapshot {
  elapsedMs: number;
  runTimeMs: number;
  frameCount: number;
  fps: number;
  activeStyleId: string;
  activeStyleName: string;
  activeStyleSource: 'cached' | 'live';
  activeLatencyMs: number;
  placeholder: boolean;
  levelId: string;
  goalReached: boolean;
  swapCount: number;
  visitedStyleIds: string[];
  score?: number;
  collectedCount?: number;
  totalCollectibles?: number;
  comboCount?: number;
  activeCheckpointId?: string | null;
  hero: {
    x: number;
    y: number;
    vx: number;
    vy: number;
    grounded: boolean;
    facing: 1 | -1;
    scaleX: number;
    scaleY: number;
    tiltRad: number;
    runPhase?: number;
    skidActive?: boolean;
    landingImpact?: number;
    bounceSpinRad?: number;
  };
  cameraX: number;
  hitStopMs: number;
  transitionActive: boolean;
  transitionProgress: number;
  levelProgress: number;
  sheetArrival: SheetArrivalState;
}
