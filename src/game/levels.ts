import type { HazardDef, LevelDefinition, PlatformRect } from './types';

/**
 * Default level ("Tabletop Sprint") engineered for both fun manual play and the
 * 24 s Playwright demo choreography in scripts/record-demo.py:
 * - Immediate flat runway so hero is already running and mid-jump in the first 0.85 s
 * - Continuous terraced tabletop decks + high one-way bonus arcs (~7,350 px run)
 * - Three mid-air leap corridors aligned with Drop #1 (0.85 s), Drop #2 (8.50 s), Drop #3 (16.00 s)
 * - Patrolling hazards across all 3 slots (hazard_1, hazard_2, hazard_3)
 * - Dramatic goal totem pedestal reached cleanly around ~21.8-22.6 s with hit-stop!
 */
export const DEFAULT_LEVEL: LevelDefinition = {
  id: 'mug-run-01',
  name: 'Tabletop Sprint',
  width: 7580,
  height: 600,
  spawn: { x: 110, y: 400 },
  goal: { x: 7060, y: 316, w: 68, h: 92 },
  platforms: [
    // Continuous base tabletop deck (y=472) with crisp elevated one-way platforming lanes
    // so both manual players and the 24s demo choreography flow smoothly with zero wall snags.
    { id: 'p-base-1', x: 0, y: 472, w: 2240, h: 128, kind: 'solid' },
    { id: 'p-base-2', x: 2240, y: 472, w: 2400, h: 128, kind: 'solid' },
    { id: 'p-base-3', x: 4640, y: 472, w: 2260, h: 128, kind: 'solid' },

    // Act 0 (0.0-1.5 s): Ballpoint Doodle -> mid-jump Delft Mug swap at ~0.85 s
    { id: 'p-arc-0', x: 350, y: 368, w: 210, h: 32, kind: 'oneway' },

    // Act 1 (1.5-8.5 s): Delft Porcelain Mug elevated arcs
    { id: 'p-delft-hi-1', x: 920, y: 374, w: 230, h: 32, kind: 'oneway' },
    { id: 'p-delft-hi-2', x: 1460, y: 356, w: 240, h: 32, kind: 'oneway' },
    { id: 'p-delft-hi-3', x: 2040, y: 364, w: 250, h: 32, kind: 'oneway' },
    { id: 'p-delft-hi-4', x: 2660, y: 358, w: 240, h: 32, kind: 'oneway' },

    // Act 2 (8.5-16.0 s): Halftone Comic Panel elevated arcs
    { id: 'p-comic-hi-1', x: 3240, y: 354, w: 260, h: 32, kind: 'oneway' },
    { id: 'p-comic-hi-2', x: 3820, y: 336, w: 250, h: 32, kind: 'oneway' },
    { id: 'p-comic-hi-3', x: 4440, y: 364, w: 260, h: 32, kind: 'oneway' },
    { id: 'p-comic-hi-4', x: 5080, y: 348, w: 270, h: 32, kind: 'oneway' },

    // Act 3 (16.0-22.5 s): Felt Patch Swatch finale -> Final leap onto Goal Pedestal
    { id: 'p-felt-hi-1', x: 5760, y: 364, w: 240, h: 32, kind: 'oneway' },
    { id: 'p-felt-hi-2', x: 6320, y: 356, w: 240, h: 32, kind: 'oneway' },
    { id: 'p-felt-step', x: 6780, y: 408, w: 220, h: 32, kind: 'oneway' },
    { id: 'p-goal', x: 7000, y: 408, w: 580, h: 192, kind: 'goal_pad' },
  ],
  hazards: [
    // Placed right beneath each jump arc so manual players actively jump over them
    // and the demo showcase vaults cleanly over every patrolling hazard with zero snags!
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
};

/**
 * Optional stretch mode level ("Desk Platformer") demonstrating JSON-driven
 * platform rects matching a real desk silhouette (mug rim, notebook, laptop, sticky notes).
 */
export const DESK_PLATFORMER_LEVEL: LevelDefinition = {
  id: 'desk-platformer-01',
  name: 'Desk Platformer (Vision JSON)',
  width: 2400,
  height: 600,
  spawn: { x: 96, y: 380 },
  goal: { x: 2180, y: 208, w: 68, h: 92 },
  platforms: [
    { id: 'desk-mat', x: 0, y: 486, w: 460, h: 114, kind: 'solid' },
    { id: 'notebook', x: 520, y: 426, w: 280, h: 40, kind: 'oneway' },
    { id: 'keyboard', x: 860, y: 464, w: 380, h: 136, kind: 'solid' },
    { id: 'sticky-1', x: 1310, y: 390, w: 160, h: 30, kind: 'oneway' },
    { id: 'sticky-2', x: 1540, y: 334, w: 160, h: 30, kind: 'oneway' },
    { id: 'mug-rim', x: 1780, y: 368, w: 220, h: 232, kind: 'solid' },
    { id: 'monitor-stand', x: 2060, y: 300, w: 340, h: 300, kind: 'goal_pad' },
  ],
  hazards: [
    {
      id: 'desk-hz-1',
      x: 650,
      y: 380,
      w: 44,
      h: 44,
      sprite: 'hazard_1',
      patrol: { axis: 'x', range: 64, speed: 2.0, phase: 0.3 },
    },
    {
      id: 'desk-hz-2',
      x: 1050,
      y: 416,
      w: 46,
      h: 46,
      sprite: 'hazard_2',
      patrol: { axis: 'x', range: 110, speed: 2.6, phase: 1.0 },
    },
    {
      id: 'desk-hz-3',
      x: 1880,
      y: 320,
      w: 46,
      h: 46,
      sprite: 'hazard_3',
      patrol: { axis: 'y', range: 30, speed: 2.9, phase: 0.4 },
    },
  ],
};

export const BUILTIN_LEVELS: Record<string, LevelDefinition> = {
  [DEFAULT_LEVEL.id]: DEFAULT_LEVEL,
  [DESK_PLATFORMER_LEVEL.id]: DESK_PLATFORMER_LEVEL,
};

function isFiniteNumber(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/**
 * Validates and normalizes an external JSON level definition (e.g. from Gemini Neon vision).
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
    const kind =
      p.kind === 'solid' || p.kind === 'oneway' || p.kind === 'goal_pad' ? p.kind : 'solid';
    return {
      id: typeof p.id === 'string' && p.id.trim() ? p.id.trim() : `plat-${idx}`,
      x: p.x,
      y: p.y,
      w: p.w,
      h: p.h,
      kind,
    };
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
      const axis = h.patrol.axis === 'y' ? 'y' : 'x';
      const range = isFiniteNumber(h.patrol.range) ? h.patrol.range : 60;
      const speed = isFiniteNumber(h.patrol.speed) ? h.patrol.speed : 2.0;
      const phase = isFiniteNumber(h.patrol.phase) ? h.patrol.phase : 0;
      patrol = { axis, range, speed, phase };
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

  return {
    id,
    name,
    width,
    height,
    spawn: { x: input.spawn.x, y: input.spawn.y },
    goal: { x: input.goal.x, y: input.goal.y, w: input.goal.w, h: input.goal.h },
    platforms,
    hazards,
  };
}
