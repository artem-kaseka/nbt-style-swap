import type {
  CheckpointDef,
  CollectibleDef,
  CollectibleKind,
  HazardDef,
  LevelDefinition,
  PlatformKind,
  PlatformRect,
} from './types';

/**
 * Default level ("Tabletop Sprint") engineered for both rich manual play and the
 * 24 s Playwright demo choreography in scripts/record-demo.py:
 * - Immediate flat runway so hero is already running and mid-jump in the first 0.85 s
 * - High-road vs low-road splits with bounce pads launching into bonus sky terraces
 * - Moving shuttle platforms & vertical lifts across elevated bonus corridors
 * - Two mid-level checkpoints (Act 2 entry & Act 3 entry)
 * - 24 floating Espresso Stars / Style Shards along jump arcs & secret high routes
 * - Patrolling & orbiting hazards across all 3 slots (hazard_1, hazard_2, hazard_3)
 * - Dramatic finale climb & goal totem pedestal reached cleanly around ~21.5-22.8 s!
 */
export const DEFAULT_LEVEL: LevelDefinition = {
  id: 'mug-run-01',
  name: 'Tabletop Sprint',
  width: 7580,
  height: 600,
  spawn: { x: 110, y: 400 },
  goal: { x: 7060, y: 316, w: 68, h: 92 },
  platforms: [
    // Continuous base tabletop decks (y=472) with crisp elevated multi-tier lanes
    { id: 'p-base-1', x: 0, y: 472, w: 2240, h: 128, kind: 'solid' },
    { id: 'p-base-2', x: 2240, y: 472, w: 2400, h: 128, kind: 'solid' },
    { id: 'p-base-3', x: 4640, y: 472, w: 2260, h: 128, kind: 'solid' },

    // Act 0 (0.0-1.5 s): Ballpoint Doodle opening arc -> mid-jump Delft Mug swap at ~0.85 s
    { id: 'p-arc-0', x: 350, y: 368, w: 210, h: 32, kind: 'oneway' },
    { id: 'p-bounce-0', x: 650, y: 452, w: 86, h: 20, kind: 'bounce', bounceVelocity: -920 },
    { id: 'p-sky-0', x: 740, y: 224, w: 250, h: 28, kind: 'oneway' },

    // Act 1 (1.5-8.5 s): Delft Porcelain Mug multi-tier arcs + horizontal sky shuttle
    { id: 'p-delft-hi-1', x: 920, y: 374, w: 230, h: 32, kind: 'oneway' },
    {
      id: 'p-delft-shuttle',
      x: 1230,
      y: 248,
      w: 150,
      h: 28,
      kind: 'moving',
      move: { axis: 'x', range: 95, speed: 1.85, phase: 0.2 },
    },
    { id: 'p-delft-hi-2', x: 1460, y: 356, w: 240, h: 32, kind: 'oneway' },
    { id: 'p-delft-bounce', x: 1845, y: 452, w: 86, h: 20, kind: 'bounce', bounceVelocity: -950 },
    { id: 'p-delft-hi-3', x: 2040, y: 364, w: 250, h: 32, kind: 'oneway' },
    { id: 'p-delft-sky-3', x: 2010, y: 214, w: 280, h: 28, kind: 'oneway' },
    { id: 'p-delft-hi-4', x: 2660, y: 358, w: 240, h: 32, kind: 'oneway' },

    // Act 2 (8.5-16.0 s): Halftone Comic Panel sky-vaults, vertical elevator & shuttle
    { id: 'p-comic-hi-1', x: 3240, y: 354, w: 260, h: 32, kind: 'oneway' },
    { id: 'p-comic-bounce', x: 3610, y: 452, w: 88, h: 20, kind: 'bounce', bounceVelocity: -960 },
    { id: 'p-comic-hi-2', x: 3820, y: 336, w: 250, h: 32, kind: 'oneway' },
    { id: 'p-comic-sky-2', x: 3830, y: 196, w: 260, h: 28, kind: 'oneway' },
    {
      id: 'p-comic-lift',
      x: 4220,
      y: 286,
      w: 144,
      h: 28,
      kind: 'moving',
      move: { axis: 'y', range: 74, speed: 2.0, phase: 0.7 },
    },
    { id: 'p-comic-hi-3', x: 4440, y: 364, w: 260, h: 32, kind: 'oneway' },
    { id: 'p-comic-hi-4', x: 5080, y: 348, w: 270, h: 32, kind: 'oneway' },

    // Act 3 (16.0-22.5 s): Felt Patch Swatch finale shuttle, bounce launch & climb to Goal
    { id: 'p-felt-hi-1', x: 5760, y: 364, w: 240, h: 32, kind: 'oneway' },
    {
      id: 'p-felt-shuttle',
      x: 6095,
      y: 252,
      w: 150,
      h: 28,
      kind: 'moving',
      move: { axis: 'x', range: 90, speed: 2.1, phase: 1.0 },
    },
    { id: 'p-felt-hi-2', x: 6320, y: 356, w: 240, h: 32, kind: 'oneway' },
    { id: 'p-felt-bounce', x: 6625, y: 452, w: 88, h: 20, kind: 'bounce', bounceVelocity: -910 },
    { id: 'p-felt-step', x: 6780, y: 408, w: 220, h: 32, kind: 'oneway' },
    { id: 'p-goal', x: 7000, y: 408, w: 580, h: 192, kind: 'goal_pad' },
  ],
  hazards: [
    // Low-road patrolling hazards + high-road orbiting sentries across all 3 slots
    {
      id: 'hz-1',
      x: 920,
      y: 426,
      w: 44,
      h: 44,
      sprite: 'hazard_1',
      patrol: { axis: 'x', range: 44, speed: 2.0, phase: 0.2 },
    },
    {
      id: 'hz-2',
      x: 1470,
      y: 426,
      w: 46,
      h: 46,
      sprite: 'hazard_2',
      patrol: { axis: 'x', range: 46, speed: 2.3, phase: 1.1 },
    },
    {
      id: 'hz-3',
      x: 2060,
      y: 426,
      w: 48,
      h: 48,
      sprite: 'hazard_3',
      patrol: { axis: 'x', range: 44, speed: 2.5, phase: 0.5 },
    },
    {
      id: 'hz-orbit-1',
      x: 2440,
      y: 248,
      w: 42,
      h: 42,
      sprite: 'hazard_3',
      patrol: { axis: 'orbit', range: 52, rangeY: 32, speed: 2.2, phase: 0.4 },
    },
    {
      id: 'hz-4',
      x: 3400,
      y: 426,
      w: 44,
      h: 44,
      sprite: 'hazard_1',
      patrol: { axis: 'x', range: 46, speed: 2.2, phase: 1.8 },
    },
    {
      id: 'hz-5',
      x: 4040,
      y: 426,
      w: 46,
      h: 46,
      sprite: 'hazard_2',
      patrol: { axis: 'x', range: 46, speed: 2.4, phase: 0.9 },
    },
    {
      id: 'hz-6',
      x: 4690,
      y: 426,
      w: 48,
      h: 48,
      sprite: 'hazard_3',
      patrol: { axis: 'x', range: 44, speed: 2.5, phase: 2.2 },
    },
    {
      id: 'hz-orbit-2',
      x: 4910,
      y: 256,
      w: 42,
      h: 42,
      sprite: 'hazard_2',
      patrol: { axis: 'orbit', range: 58, rangeY: 34, speed: 2.4, phase: 1.3, figure8: true },
    },
    {
      id: 'hz-7',
      x: 5890,
      y: 426,
      w: 44,
      h: 44,
      sprite: 'hazard_1',
      patrol: { axis: 'x', range: 42, speed: 2.1, phase: 0.6 },
    },
    {
      id: 'hz-8',
      x: 6460,
      y: 426,
      w: 46,
      h: 46,
      sprite: 'hazard_2',
      patrol: { axis: 'x', range: 44, speed: 2.4, phase: 1.4 },
    },
  ],
  collectibles: [
    // Opening jump arc & high-road bounce loft
    { id: 'c-1', x: 405, y: 320, value: 100, kind: 'star' },
    { id: 'c-2', x: 475, y: 310, value: 100, kind: 'star' },
    { id: 'c-3', x: 800, y: 174, value: 150, kind: 'shard' },
    { id: 'c-4', x: 870, y: 164, value: 150, kind: 'shard' },
    { id: 'c-5', x: 940, y: 174, value: 150, kind: 'shard' },

    // Act 1 arcs & sky shuttle chain
    { id: 'c-6', x: 1035, y: 322, value: 100, kind: 'bean' },
    { id: 'c-7', x: 1295, y: 196, value: 150, kind: 'shard' },
    { id: 'c-8', x: 1575, y: 304, value: 100, kind: 'star' },
    { id: 'c-9', x: 2075, y: 164, value: 150, kind: 'shard' },
    { id: 'c-10', x: 2150, y: 152, value: 150, kind: 'shard' },
    { id: 'c-11', x: 2225, y: 164, value: 150, kind: 'shard' },
    { id: 'c-12', x: 2775, y: 304, value: 100, kind: 'star' },

    // Act 2 comic vault & elevator chain
    { id: 'c-13', x: 3365, y: 302, value: 100, kind: 'star' },
    { id: 'c-14', x: 3890, y: 146, value: 150, kind: 'shard' },
    { id: 'c-15', x: 3960, y: 136, value: 150, kind: 'shard' },
    { id: 'c-16', x: 4030, y: 146, value: 150, kind: 'shard' },
    { id: 'c-17', x: 4290, y: 194, value: 150, kind: 'bean' },
    { id: 'c-18', x: 4565, y: 312, value: 100, kind: 'star' },
    { id: 'c-19', x: 5205, y: 296, value: 100, kind: 'star' },

    // Act 3 felt finale shuttle & goal vault
    { id: 'c-20', x: 5875, y: 312, value: 100, kind: 'star' },
    { id: 'c-21', x: 6165, y: 198, value: 150, kind: 'shard' },
    { id: 'c-22', x: 6435, y: 304, value: 100, kind: 'bean' },
    { id: 'c-23', x: 6780, y: 242, value: 150, kind: 'shard' },
    { id: 'c-24', x: 6900, y: 278, value: 200, kind: 'star' },
  ],
  checkpoints: [
    { id: 'cp-act-2', x: 2510, y: 472, label: 'Comic District' },
    { id: 'cp-act-3', x: 5440, y: 472, label: 'Felt Finale' },
  ],
};

/**
 * Desk Platformer ("Desk Platformer (Vision JSON)") demonstrating JSON-driven
 * desk silhouettes upgraded with coaster bounce pads, sliding book shuttle,
 * vertical mug-lift elevator, collectible arcs, and a mid-desk checkpoint.
 */
export const DESK_PLATFORMER_LEVEL: LevelDefinition = {
  id: 'desk-platformer-01',
  name: 'Desk Platformer (Vision JSON)',
  width: 2800,
  height: 600,
  spawn: { x: 96, y: 380 },
  goal: { x: 2560, y: 198, w: 68, h: 92 },
  platforms: [
    { id: 'desk-mat', x: 0, y: 486, w: 430, h: 114, kind: 'solid' },
    { id: 'coaster-bounce', x: 332, y: 466, w: 84, h: 20, kind: 'bounce', bounceVelocity: -890 },
    { id: 'coffee-sleeve-hi', x: 510, y: 256, w: 220, h: 28, kind: 'oneway' },
    { id: 'notebook', x: 490, y: 426, w: 260, h: 36, kind: 'oneway' },
    {
      id: 'book-shuttle',
      x: 870,
      y: 410,
      w: 150,
      h: 28,
      kind: 'moving',
      move: { axis: 'x', range: 88, speed: 1.9, phase: 0 },
    },
    { id: 'keyboard', x: 1080, y: 468, w: 350, h: 132, kind: 'solid' },
    { id: 'sticky-bounce', x: 1344, y: 448, w: 80, h: 20, kind: 'bounce', bounceVelocity: -920 },
    { id: 'sticky-1', x: 1490, y: 336, w: 165, h: 28, kind: 'oneway' },
    { id: 'sticky-2', x: 1710, y: 268, w: 165, h: 28, kind: 'oneway' },
    {
      id: 'mug-elevator',
      x: 1945,
      y: 344,
      w: 140,
      h: 28,
      kind: 'moving',
      move: { axis: 'y', range: 74, speed: 1.95, phase: 0.5 },
    },
    { id: 'mug-rim', x: 2145, y: 356, w: 205, h: 244, kind: 'solid' },
    { id: 'monitor-stand', x: 2410, y: 290, w: 390, h: 310, kind: 'goal_pad' },
  ],
  hazards: [
    {
      id: 'desk-hz-1',
      x: 615,
      y: 380,
      w: 44,
      h: 44,
      sprite: 'hazard_1',
      patrol: { axis: 'x', range: 58, speed: 2.0, phase: 0.3 },
    },
    {
      id: 'desk-hz-2',
      x: 1215,
      y: 422,
      w: 46,
      h: 46,
      sprite: 'hazard_2',
      patrol: { axis: 'x', range: 72, speed: 2.4, phase: 1.0 },
    },
    {
      id: 'desk-hz-3',
      x: 1790,
      y: 196,
      w: 42,
      h: 42,
      sprite: 'hazard_3',
      patrol: { axis: 'orbit', range: 48, rangeY: 28, speed: 2.3, phase: 0.4 },
    },
    {
      id: 'desk-hz-4',
      x: 2240,
      y: 308,
      w: 44,
      h: 44,
      sprite: 'hazard_1',
      patrol: { axis: 'y', range: 30, speed: 2.8, phase: 0.8 },
    },
  ],
  collectibles: [
    { id: 'dc-1', x: 430, y: 312, value: 100, kind: 'star' },
    { id: 'dc-2', x: 560, y: 206, value: 150, kind: 'shard' },
    { id: 'dc-3', x: 625, y: 196, value: 150, kind: 'shard' },
    { id: 'dc-4', x: 690, y: 206, value: 150, kind: 'shard' },
    { id: 'dc-5', x: 620, y: 368, value: 100, kind: 'bean' },
    { id: 'dc-6', x: 945, y: 356, value: 100, kind: 'star' },
    { id: 'dc-7', x: 1415, y: 280, value: 100, kind: 'star' },
    { id: 'dc-8', x: 1570, y: 282, value: 100, kind: 'star' },
    { id: 'dc-9', x: 1790, y: 214, value: 150, kind: 'shard' },
    { id: 'dc-10', x: 2015, y: 238, value: 150, kind: 'bean' },
    { id: 'dc-11', x: 2248, y: 262, value: 100, kind: 'star' },
    { id: 'dc-12', x: 2390, y: 236, value: 150, kind: 'shard' },
  ],
  checkpoints: [
    { id: 'desk-cp-1', x: 1140, y: 468, label: 'Keyboard Midway' },
  ],
};

/**
 * 3rd built-in level ("Skyline Gauntlet"):
 * Vertical multi-tier tower & sky-bridge course showcasing chained bounce vaults,
 * vertical elevator lifts, horizontal sky shuttles, orbiting figure-8 hazards,
 * 2 mid-air checkpoints, and high-value collectible chains.
 */
export const SKYLINE_GAUNTLET_LEVEL: LevelDefinition = {
  id: 'skyline-gauntlet-01',
  name: 'Skyline Gauntlet',
  width: 4400,
  height: 600,
  spawn: { x: 88, y: 410 },
  goal: { x: 4200, y: 144, w: 68, h: 92 },
  platforms: [
    // Section 1: Launchpad Tower Ascent
    { id: 'sky-start', x: 0, y: 492, w: 420, h: 108, kind: 'solid' },
    { id: 'sky-bounce-1', x: 318, y: 472, w: 88, h: 20, kind: 'bounce', bounceVelocity: -980 },
    { id: 'sky-tier-1', x: 475, y: 344, w: 220, h: 28, kind: 'oneway' },
    { id: 'sky-tier-2', x: 745, y: 224, w: 220, h: 28, kind: 'oneway' },

    // Section 2: Chained Bounce Vault Canyon (above open sky!)
    { id: 'sky-vault-pad-1', x: 1030, y: 462, w: 120, h: 22, kind: 'bounce', bounceVelocity: -1010 },
    { id: 'sky-vault-arch', x: 1205, y: 228, w: 160, h: 26, kind: 'oneway' },
    { id: 'sky-vault-pad-2', x: 1385, y: 432, w: 120, h: 22, kind: 'bounce', bounceVelocity: -980 },

    // Section 3: Checkpoint 1 — Sky Bridge Plaza
    { id: 'sky-plaza-1', x: 1640, y: 394, w: 360, h: 206, kind: 'solid' },

    // Section 4: Vertical Elevator & Twin Shuttles
    {
      id: 'sky-lift-1',
      x: 2080,
      y: 344,
      w: 145,
      h: 28,
      kind: 'moving',
      move: { axis: 'y', range: 94, speed: 1.85, phase: 0 },
    },
    { id: 'sky-bridge-hi', x: 2295, y: 214, w: 265, h: 28, kind: 'oneway' },
    {
      id: 'sky-shuttle-1',
      x: 2690,
      y: 316,
      w: 155,
      h: 28,
      kind: 'moving',
      move: { axis: 'x', range: 112, speed: 2.0, phase: 0.6 },
    },

    // Section 5: Checkpoint 2 — Cloud Spire
    { id: 'sky-plaza-2', x: 2975, y: 374, w: 300, h: 226, kind: 'solid' },

    // Section 6: Final Chained Sky Vaults -> Crown Goal Tower
    { id: 'sky-bounce-3', x: 3325, y: 438, w: 104, h: 22, kind: 'bounce', bounceVelocity: -1020 },
    { id: 'sky-deck-final', x: 3500, y: 230, w: 210, h: 28, kind: 'oneway' },
    {
      id: 'sky-lift-2',
      x: 3765,
      y: 304,
      w: 136,
      h: 28,
      kind: 'moving',
      move: { axis: 'y', range: 72, speed: 2.15, phase: 1.1 },
    },
    { id: 'sky-bounce-4', x: 3930, y: 386, w: 100, h: 22, kind: 'bounce', bounceVelocity: -960 },
    { id: 'sky-goal-tower', x: 4065, y: 236, w: 335, h: 364, kind: 'goal_pad' },
  ],
  hazards: [
    {
      id: 'sky-hz-1',
      x: 585,
      y: 298,
      w: 44,
      h: 44,
      sprite: 'hazard_1',
      patrol: { axis: 'x', range: 64, speed: 2.2, phase: 0.2 },
    },
    {
      id: 'sky-hz-2',
      x: 1265,
      y: 336,
      w: 44,
      h: 44,
      sprite: 'hazard_3',
      patrol: { axis: 'orbit', range: 72, rangeY: 44, speed: 2.1, phase: 0.5, figure8: true },
    },
    {
      id: 'sky-hz-3',
      x: 1890,
      y: 348,
      w: 46,
      h: 46,
      sprite: 'hazard_2',
      patrol: { axis: 'x', range: 52, speed: 2.3, phase: 1.0 },
    },
    {
      id: 'sky-hz-4',
      x: 2420,
      y: 168,
      w: 44,
      h: 44,
      sprite: 'hazard_1',
      patrol: { axis: 'x', range: 78, speed: 2.5, phase: 0.4 },
    },
    {
      id: 'sky-hz-5',
      x: 2740,
      y: 224,
      w: 44,
      h: 44,
      sprite: 'hazard_3',
      patrol: { axis: 'orbit', range: 58, rangeY: 36, speed: 2.3, phase: 1.6 },
    },
    {
      id: 'sky-hz-6',
      x: 3600,
      y: 184,
      w: 46,
      h: 46,
      sprite: 'hazard_2',
      patrol: { axis: 'x', range: 56, speed: 2.4, phase: 0.9 },
    },
    {
      id: 'sky-hz-7',
      x: 3960,
      y: 242,
      w: 44,
      h: 44,
      sprite: 'hazard_3',
      patrol: { axis: 'orbit', range: 46, rangeY: 34, speed: 2.6, phase: 2.1 },
    },
  ],
  collectibles: [
    // Tower ascent chain
    { id: 'sc-1', x: 405, y: 290, value: 100, kind: 'star' },
    { id: 'sc-2', x: 545, y: 290, value: 100, kind: 'star' },
    { id: 'sc-3', x: 645, y: 230, value: 100, kind: 'star' },
    { id: 'sc-4', x: 810, y: 172, value: 150, kind: 'shard' },
    { id: 'sc-5', x: 890, y: 172, value: 150, kind: 'shard' },

    // Bounce vault canyon high arcs
    { id: 'sc-6', x: 1125, y: 248, value: 150, kind: 'shard' },
    { id: 'sc-7', x: 1240, y: 174, value: 150, kind: 'shard' },
    { id: 'sc-8', x: 1320, y: 174, value: 150, kind: 'shard' },
    { id: 'sc-9', x: 1515, y: 236, value: 150, kind: 'bean' },
    { id: 'sc-10', x: 1585, y: 274, value: 150, kind: 'bean' },

    // Elevator & sky-bridge chain
    { id: 'sc-11', x: 2150, y: 222, value: 100, kind: 'star' },
    { id: 'sc-12', x: 2370, y: 162, value: 150, kind: 'shard' },
    { id: 'sc-13', x: 2445, y: 152, value: 150, kind: 'shard' },
    { id: 'sc-14', x: 2520, y: 162, value: 150, kind: 'shard' },
    { id: 'sc-15', x: 2760, y: 262, value: 100, kind: 'star' },

    // Final sky vaults to crown tower
    { id: 'sc-16', x: 3425, y: 226, value: 150, kind: 'shard' },
    { id: 'sc-17', x: 3585, y: 176, value: 150, kind: 'shard' },
    { id: 'sc-18', x: 3665, y: 176, value: 150, kind: 'shard' },
    { id: 'sc-19', x: 3832, y: 204, value: 150, kind: 'bean' },
    { id: 'sc-20', x: 4070, y: 152, value: 250, kind: 'star' },
  ],
  checkpoints: [
    { id: 'sky-cp-1', x: 1745, y: 394, label: 'Sky Bridge' },
    { id: 'sky-cp-2', x: 3095, y: 374, label: 'Cloud Spire' },
  ],
};

export const BUILTIN_LEVELS: Record<string, LevelDefinition> = {
  [DEFAULT_LEVEL.id]: DEFAULT_LEVEL,
  [DESK_PLATFORMER_LEVEL.id]: DESK_PLATFORMER_LEVEL,
  [SKYLINE_GAUNTLET_LEVEL.id]: SKYLINE_GAUNTLET_LEVEL,
};

function isFiniteNumber(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

const VALID_PLATFORM_KINDS = new Set<PlatformKind>([
  'solid',
  'oneway',
  'goal_pad',
  'bounce',
  'moving',
]);

const VALID_COLLECTIBLE_KINDS = new Set<CollectibleKind>(['star', 'shard', 'bean']);

/**
 * Validates and normalizes an external JSON level definition (e.g. from Gemini Neon vision).
 * Fully backwards-compatible with legacy JSON lacking collectibles, checkpoints, bounce, or moving platforms.
 */
export function parseLevelJson(raw: unknown): LevelDefinition {
  const input = typeof raw === 'string' ? JSON.parse(raw) : raw;
  if (!isObject(input)) {
    throw new Error('Level JSON must be an object');
  }

  const id = typeof input.id === 'string' && input.id.trim() ? input.id.trim() : 'custom-level';
  const name = typeof input.name === 'string' && input.name.trim() ? input.name.trim() : 'Custom Level';
  const width = isFiniteNumber(input.width) && input.width >= 640 ? input.width : 2400;
  const height = isFiniteNumber(input.height) && input.height >= 360 ? input.height : 600;

  if (!isObject(input.spawn) || !isFiniteNumber(input.spawn.x) || !isFiniteNumber(input.spawn.y)) {
    throw new Error('Level JSON requires numeric spawn { x, y }');
  }
  if (
    !isObject(input.goal) ||
    !isFiniteNumber(input.goal.x) ||
    !isFiniteNumber(input.goal.y) ||
    !isFiniteNumber(input.goal.w) ||
    !isFiniteNumber(input.goal.h)
  ) {
    throw new Error('Level JSON requires numeric goal { x, y, w, h }');
  }

  if (!Array.isArray(input.platforms) || input.platforms.length === 0) {
    throw new Error('Level JSON requires at least one platform');
  }

  const platforms: PlatformRect[] = input.platforms.map((p, idx) => {
    if (
      !isObject(p) ||
      !isFiniteNumber(p.x) ||
      !isFiniteNumber(p.y) ||
      !isFiniteNumber(p.w) ||
      !isFiniteNumber(p.h) ||
      p.w <= 0 ||
      p.h <= 0
    ) {
      throw new Error(`Invalid platform at index ${idx}`);
    }
    const kind: PlatformKind =
      typeof p.kind === 'string' && VALID_PLATFORM_KINDS.has(p.kind as PlatformKind)
        ? (p.kind as PlatformKind)
        : 'solid';

    const rect: PlatformRect = {
      id: typeof p.id === 'string' && p.id.trim() ? p.id.trim() : `plat-${idx}`,
      x: p.x,
      y: p.y,
      w: p.w,
      h: p.h,
      kind,
    };

    if (isFiniteNumber(p.bounceVelocity) && p.bounceVelocity !== 0) {
      rect.bounceVelocity = -Math.abs(p.bounceVelocity);
    }

    if (isObject(p.move)) {
      const axis = p.move.axis === 'y' ? 'y' : 'x';
      const range = isFiniteNumber(p.move.range) ? p.move.range : 80;
      const speed = isFiniteNumber(p.move.speed) ? p.move.speed : 1.8;
      const phase = isFiniteNumber(p.move.phase) ? p.move.phase : 0;
      rect.move = { axis, range, speed, phase };
    }

    return rect;
  });

  const rawHazards = Array.isArray(input.hazards) ? input.hazards : [];
  const hazards: HazardDef[] = rawHazards.map((h, idx) => {
    if (
      !isObject(h) ||
      !isFiniteNumber(h.x) ||
      !isFiniteNumber(h.y) ||
      !isFiniteNumber(h.w) ||
      !isFiniteNumber(h.h)
    ) {
      throw new Error(`Invalid hazard at index ${idx}`);
    }
    const sprite =
      h.sprite === 'hazard_1' || h.sprite === 'hazard_2' || h.sprite === 'hazard_3'
        ? h.sprite
        : 'hazard_1';
    let patrol: HazardDef['patrol'];
    if (isObject(h.patrol)) {
      const axis =
        h.patrol.axis === 'y' || h.patrol.axis === 'orbit' ? h.patrol.axis : 'x';
      const range = isFiniteNumber(h.patrol.range) ? h.patrol.range : 60;
      const speed = isFiniteNumber(h.patrol.speed) ? h.patrol.speed : 2.0;
      const phase = isFiniteNumber(h.patrol.phase) ? h.patrol.phase : 0;
      patrol = { axis, range, speed, phase };
      if (isFiniteNumber(h.patrol.rangeY)) {
        patrol.rangeY = h.patrol.rangeY;
      }
      if (typeof h.patrol.figure8 === 'boolean') {
        patrol.figure8 = h.patrol.figure8;
      }
    }
    return {
      id: typeof h.id === 'string' && h.id.trim() ? h.id.trim() : `hz-${idx}`,
      x: h.x,
      y: h.y,
      w: h.w,
      h: h.h,
      sprite,
      patrol,
    };
  });

  const rawCollectibles = Array.isArray(input.collectibles) ? input.collectibles : undefined;
  const collectibles: CollectibleDef[] | undefined = rawCollectibles
    ? rawCollectibles
        .filter((c) => isObject(c) && isFiniteNumber(c.x) && isFiniteNumber(c.y))
        .map((c, idx) => {
          const item = c as Record<string, unknown>;
          const kind: CollectibleKind | undefined =
            typeof item.kind === 'string' && VALID_COLLECTIBLE_KINDS.has(item.kind as CollectibleKind)
              ? (item.kind as CollectibleKind)
              : undefined;
          return {
            id: typeof item.id === 'string' && item.id.trim() ? item.id.trim() : `col-${idx}`,
            x: item.x as number,
            y: item.y as number,
            value: isFiniteNumber(item.value) ? item.value : 100,
            ...(kind ? { kind } : {}),
          };
        })
    : undefined;

  const rawCheckpoints = Array.isArray(input.checkpoints) ? input.checkpoints : undefined;
  const checkpoints: CheckpointDef[] | undefined = rawCheckpoints
    ? rawCheckpoints
        .filter((cp) => isObject(cp) && isFiniteNumber(cp.x) && isFiniteNumber(cp.y))
        .map((cp, idx) => {
          const item = cp as Record<string, unknown>;
          return {
            id: typeof item.id === 'string' && item.id.trim() ? item.id.trim() : `cp-${idx}`,
            x: item.x as number,
            y: item.y as number,
            ...(typeof item.label === 'string' && item.label.trim()
              ? { label: item.label.trim() }
              : {}),
          };
        })
    : undefined;

  return {
    id,
    name,
    width,
    height,
    spawn: { x: input.spawn.x, y: input.spawn.y },
    goal: { x: input.goal.x, y: input.goal.y, w: input.goal.w, h: input.goal.h },
    platforms,
    hazards,
    ...(collectibles ? { collectibles } : {}),
    ...(checkpoints ? { checkpoints } : {}),
  };
}
