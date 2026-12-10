import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  BUILTIN_LEVELS,
  DEFAULT_LEVEL,
  DESK_PLATFORMER_LEVEL,
  parseLevelJson,
  SKYLINE_GAUNTLET_LEVEL,
} from './levels';
import {
  COMBO_WINDOW_MS,
  createInitialSimulation,
  FIXED_DT_SEC,
  stepSimulation,
} from './physics';
import { PLACEHOLDER_STYLE_PACKS } from './placeholders';
import type { GameEvent, InputState, LevelDefinition, StylePack } from './types';

const IDLE_INPUT: InputState = { left: false, right: false, jump: false };

describe('Level JSON Loader & Built-in Levels', () => {
  it('registers all 3 built-in levels and round-trips them cleanly through parseLevelJson', () => {
    expect(Object.keys(BUILTIN_LEVELS)).toEqual(
      expect.arrayContaining([
        DEFAULT_LEVEL.id,
        DESK_PLATFORMER_LEVEL.id,
        SKYLINE_GAUNTLET_LEVEL.id,
      ]),
    );

    for (const lvl of [DEFAULT_LEVEL, DESK_PLATFORMER_LEVEL, SKYLINE_GAUNTLET_LEVEL]) {
      const roundTripped = parseLevelJson(JSON.stringify(lvl));
      expect(roundTripped.id).toBe(lvl.id);
      expect(roundTripped.name).toBe(lvl.name);
      expect(roundTripped.platforms.length).toBe(lvl.platforms.length);
      expect(roundTripped.hazards.length).toBe(lvl.hazards.length);
      expect(roundTripped.collectibles?.length).toBe(lvl.collectibles?.length);
      expect(roundTripped.checkpoints?.length).toBe(lvl.checkpoints?.length);

      // Verify bounce & moving platform properties survived JSON round-trip
      const bouncePlats = roundTripped.platforms.filter((p) => p.kind === 'bounce');
      const movingPlats = roundTripped.platforms.filter((p) => p.kind === 'moving');
      expect(bouncePlats.length).toBeGreaterThan(0);
      expect(movingPlats.length).toBeGreaterThan(0);
      for (const mp of movingPlats) {
        expect(mp.move).toBeDefined();
        expect(mp.move!.range).toBeGreaterThan(0);
      }

      // Verify simulation initializes cleanly for every level
      const sim = createInitialSimulation(roundTripped, PLACEHOLDER_STYLE_PACKS[0].id);
      expect(sim.platformStates.length).toBe(lvl.platforms.length);
      expect(sim.totalCollectibles).toBe(lvl.collectibles?.length ?? 0);
      expect(sim.checkpoints.length).toBe(lvl.checkpoints?.length ?? 0);
    }
  });

  it('remains backwards-compatible with legacy JSON missing collectibles, checkpoints, bounce, or moving fields', () => {
    const legacy = {
      id: 'legacy-01',
      name: 'Legacy Test',
      width: 1600,
      height: 600,
      spawn: { x: 80, y: 400 },
      goal: { x: 1400, y: 380, w: 64, h: 90 },
      platforms: [{ id: 'g', x: 0, y: 472, w: 1600, h: 128, kind: 'solid' }],
      hazards: [{ id: 'h1', x: 600, y: 428, w: 44, h: 44, sprite: 'hazard_1' }],
    };
    const parsed = parseLevelJson(legacy);
    expect(parsed.id).toBe('legacy-01');
    expect(parsed.collectibles).toBeUndefined();
    expect(parsed.checkpoints).toBeUndefined();

    const sim = createInitialSimulation(parsed, PLACEHOLDER_STYLE_PACKS[0].id);
    expect(sim.collectibles).toEqual([]);
    expect(sim.checkpoints).toEqual([]);
    expect(sim.totalCollectibles).toBe(0);
  });

  it('rejects malformed level JSON missing platforms or spawn', () => {
    expect(() => parseLevelJson({ id: 'bad', platforms: [] })).toThrow();
    expect(() => parseLevelJson('not-json')).toThrow();
  });
});

describe('2D Platformer Physics, Squash/Stretch, Hit-Stop & Mid-Jump Hot-Swap', () => {
  it('grounds hero, applies jump squash/stretch, velocity tilt, runPhase, skidActive, and landingImpact', () => {
    const pack = PLACEHOLDER_STYLE_PACKS[0];
    const state = createInitialSimulation(DEFAULT_LEVEL, pack.id);
    const events: GameEvent[] = [];

    // Let hero settle onto opening platform
    for (let i = 0; i < 30; i++) {
      stepSimulation(state, IDLE_INPUT, pack, FIXED_DT_SEC, events);
    }
    expect(state.hero.grounded).toBe(true);

    // Sprint right to build runPhase and speed
    for (let i = 0; i < 18; i++) {
      stepSimulation(state, { left: false, right: true, jump: false }, pack, FIXED_DT_SEC, events);
    }
    expect(state.hero.runPhase).toBeGreaterThan(1.0);

    // Reverse sharply on ground -> skidActive activates
    stepSimulation(state, { left: true, right: false, jump: false }, pack, FIXED_DT_SEC, events);
    expect(state.hero.skidActive).toBe(true);

    // Jump while moving right
    stepSimulation(state, { left: false, right: true, jump: true }, pack, FIXED_DT_SEC, events);
    expect(state.hero.grounded).toBe(false);
    expect(state.hero.vy).toBeLessThan(-500);
    expect(state.hero.scaleX).toBeLessThan(1);
    expect(state.hero.scaleY).toBeGreaterThan(1);
    expect(events.some((e) => e.type === 'jump')).toBe(true);

    // Run in air to verify velocity tilt
    for (let i = 0; i < 10; i++) {
      stepSimulation(state, { left: false, right: true, jump: true }, pack, FIXED_DT_SEC, events);
    }
    expect(state.hero.tiltRad).toBeGreaterThan(0.05);

    // Release jump and fall back to platform -> landing event, impact squash, and landingImpact
    for (let i = 0; i < 60; i++) {
      stepSimulation(state, IDLE_INPUT, pack, FIXED_DT_SEC, events);
      if (state.hero.grounded) break;
    }
    expect(state.hero.grounded).toBe(true);
    expect(state.hero.landingImpact).toBeGreaterThan(0.2);
    expect(events.some((e) => e.type === 'land')).toBe(true);
  });

  it('launches hero high on bounce pads with spring recoil, bounce spin, and bounce event', () => {
    const pack = PLACEHOLDER_STYLE_PACKS[0];
    const bounceLevel: LevelDefinition = {
      id: 'bounce-test',
      name: 'Bounce Test',
      width: 1200,
      height: 600,
      spawn: { x: 200, y: 360 },
      goal: { x: 1000, y: 380, w: 60, h: 90 },
      platforms: [
        { id: 'floor', x: 0, y: 472, w: 1200, h: 128, kind: 'solid' },
        { id: 'pad-1', x: 180, y: 452, w: 96, h: 20, kind: 'bounce', bounceVelocity: -980 },
      ],
      hazards: [],
    };
    const state = createInitialSimulation(bounceLevel, pack.id);
    const events: GameEvent[] = [];

    let bounced = false;
    for (let i = 0; i < 45; i++) {
      stepSimulation(state, IDLE_INPUT, pack, FIXED_DT_SEC, events);
      if (events.some((e) => e.type === 'bounce')) {
        bounced = true;
        break;
      }
    }

    expect(bounced).toBe(true);
    const bounceEvt = events.find((e) => e.type === 'bounce');
    expect(bounceEvt).toBeDefined();
    expect(state.hero.grounded).toBe(false);
    expect(state.hero.vy).toBeLessThan(-900);
    expect(state.hero.bounceSpinTimerMs).toBeGreaterThan(400);

    const padState = state.platformStates.find((p) => p.id === 'pad-1')!;
    expect(padState.recoilMs).toBeGreaterThan(250);
    expect(padState.bounceProgress).toBeGreaterThan(0.8);

    // Advance a few frames: spin angle rotates smoothly and recoil decays
    for (let i = 0; i < 8; i++) {
      stepSimulation(state, IDLE_INPUT, pack, FIXED_DT_SEC, events);
    }
    expect(Math.abs(state.hero.bounceSpinRad)).toBeGreaterThan(0.5);
    expect(padState.recoilMs).toBeLessThan(300);
  });

  it('triggers floor-mounted bounce pads when running horizontally along the supporting floor (Skyline Gauntlet repro)', () => {
    const pack = PLACEHOLDER_STYLE_PACKS[0];
    const state = createInitialSimulation(SKYLINE_GAUNTLET_LEVEL, pack.id);
    const events: GameEvent[] = [];

    // Hold right from spawn across sky-start (y=492) directly into floor-mounted sky-bounce-1 (x=318, y=472, h=20)
    let bounced = false;
    for (let i = 0; i < 90; i++) {
      stepSimulation(state, { left: false, right: true, jump: false }, pack, FIXED_DT_SEC, events);
      if (events.some((e) => e.type === 'bounce')) {
        bounced = true;
        break;
      }
    }

    expect(bounced).toBe(true);
    const bounceEvt = events.find((e) => e.type === 'bounce');
    expect(bounceEvt?.type === 'bounce' && bounceEvt.platformId).toBe('sky-bounce-1');
    expect(state.hero.grounded).toBe(false);
    expect(state.hero.vy).toBeLessThan(-900);

    // Also verify ascending from underneath a floating bounce pad passes through without triggering
    const floatLevel: LevelDefinition = {
      id: 'float-bounce-test',
      name: 'Float Bounce Test',
      width: 1200,
      height: 600,
      spawn: { x: 200, y: 416 },
      goal: { x: 1000, y: 380, w: 60, h: 90 },
      platforms: [
        { id: 'floor', x: 0, y: 472, w: 1200, h: 128, kind: 'solid' },
        { id: 'overhead-pad', x: 180, y: 350, w: 96, h: 20, kind: 'bounce', bounceVelocity: -950 },
      ],
      hazards: [],
    };
    const floatState = createInitialSimulation(floatLevel, pack.id);
    const floatEvents: GameEvent[] = [];
    for (let i = 0; i < 15; i++) {
      stepSimulation(floatState, IDLE_INPUT, pack, FIXED_DT_SEC, floatEvents);
    }
    // Jump upward through the overhead bounce pad
    stepSimulation(floatState, { left: false, right: false, jump: true }, pack, FIXED_DT_SEC, floatEvents);
    for (let i = 0; i < 12; i++) {
      stepSimulation(floatState, { left: false, right: false, jump: true }, pack, FIXED_DT_SEC, floatEvents);
    }
    expect(floatEvents.some((e) => e.type === 'bounce')).toBe(false);
  });

  it('carries grounded hero cleanly along horizontal and vertical moving platforms with zero slipping', () => {
    const pack = PLACEHOLDER_STYLE_PACKS[0];
    const movingLevel: LevelDefinition = {
      id: 'moving-test',
      name: 'Moving Test',
      width: 1600,
      height: 600,
      spawn: { x: 430, y: 290 },
      goal: { x: 1400, y: 380, w: 60, h: 90 },
      platforms: [
        {
          id: 'shuttle-x',
          x: 400,
          y: 360,
          w: 160,
          h: 28,
          kind: 'moving',
          move: { axis: 'x', range: 120, speed: 2.0, phase: 0 },
        },
        {
          id: 'lift-y',
          x: 800,
          y: 360,
          w: 150,
          h: 28,
          kind: 'moving',
          move: { axis: 'y', range: 80, speed: 2.0, phase: 0 },
        },
      ],
      hazards: [],
    };
    const state = createInitialSimulation(movingLevel, pack.id);
    const events: GameEvent[] = [];

    // Let hero land on horizontal shuttle
    for (let i = 0; i < 30; i++) {
      stepSimulation(state, IDLE_INPUT, pack, FIXED_DT_SEC, events);
      if (state.hero.grounded) break;
    }
    expect(state.hero.grounded).toBe(true);
    expect(state.hero.groundedPlatformId).toBe('shuttle-x');

    const shuttle = state.platformStates.find((p) => p.id === 'shuttle-x')!;
    const initialOffsetX = state.hero.x - shuttle.x;
    const startPlatX = shuttle.x;

    // Stand idle for 30 frames while shuttle moves horizontally -> hero stays locked to platform offset!
    for (let i = 0; i < 30; i++) {
      stepSimulation(state, IDLE_INPUT, pack, FIXED_DT_SEC, events);
      expect(state.hero.grounded).toBe(true);
      expect(state.hero.x - shuttle.x).toBeCloseTo(initialOffsetX, 1);
    }
    expect(Math.abs(shuttle.x - startPlatX)).toBeGreaterThan(40);

    // Now test vertical elevator carry (both descending and ascending)
    const lift = state.platformStates.find((p) => p.id === 'lift-y')!;
    state.hero.x = lift.x + 40;
    state.hero.y = lift.y - state.hero.h;
    state.hero.vx = 0;
    state.hero.vy = 0;
    state.hero.grounded = true;
    state.hero.groundedPlatformId = 'lift-y';

    const startLiftY = lift.y;
    for (let i = 0; i < 40; i++) {
      stepSimulation(state, IDLE_INPUT, pack, FIXED_DT_SEC, events);
      expect(state.hero.grounded).toBe(true);
      expect(state.hero.y + state.hero.h).toBeCloseTo(lift.y, 1);
    }
    expect(Math.abs(lift.y - startLiftY)).toBeGreaterThan(20);
  });

  it('collects collectibles with combo multiplier, score accumulation, collect events, and combo expiry', () => {
    const pack = PLACEHOLDER_STYLE_PACKS[0];
    const collectLevel: LevelDefinition = {
      id: 'collect-test',
      name: 'Collect Test',
      width: 1400,
      height: 600,
      spawn: { x: 100, y: 410 },
      goal: { x: 1200, y: 380, w: 60, h: 90 },
      platforms: [{ id: 'floor', x: 0, y: 472, w: 1400, h: 128, kind: 'solid' }],
      hazards: [],
      collectibles: [
        { id: 'star-1', x: 220, y: 438, value: 100, kind: 'star' },
        { id: 'star-2', x: 300, y: 438, value: 100, kind: 'shard' },
        { id: 'star-3', x: 380, y: 438, value: 150, kind: 'bean' },
      ],
    };
    const state = createInitialSimulation(collectLevel, pack.id);
    const events: GameEvent[] = [];

    expect(state.totalCollectibles).toBe(3);

    // Run right across all 3 collectibles
    for (let i = 0; i < 80; i++) {
      stepSimulation(state, { left: false, right: true, jump: false }, pack, FIXED_DT_SEC, events);
    }

    const collectEvents = events.filter((e) => e.type === 'collect');
    expect(collectEvents.length).toBe(3);
    expect(state.collectedCount).toBe(3);
    expect(state.comboCount).toBe(3);
    // 100 + (100+25) + (150+50) = 425
    expect(state.score).toBe(425);

    // Wait out combo timer -> combo resets cleanly
    const waitFrames = Math.ceil((COMBO_WINDOW_MS + 200) / (FIXED_DT_SEC * 1000));
    for (let i = 0; i < waitFrames; i++) {
      stepSimulation(state, IDLE_INPUT, pack, FIXED_DT_SEC, events);
    }
    expect(state.comboCount).toBe(0);
    expect(state.comboTimerMs).toBe(0);
  });

  it('activates mid-level checkpoints and respawns there after a pit fall', () => {
    const pack = PLACEHOLDER_STYLE_PACKS[0];
    const cpLevel: LevelDefinition = {
      id: 'cp-test',
      name: 'Checkpoint Test',
      width: 1600,
      height: 600,
      spawn: { x: 80, y: 400 },
      goal: { x: 1400, y: 380, w: 60, h: 90 },
      platforms: [
        { id: 'ledge-1', x: 0, y: 472, w: 500, h: 128, kind: 'solid' },
        { id: 'ledge-2', x: 900, y: 472, w: 700, h: 128, kind: 'solid' },
      ],
      hazards: [],
      checkpoints: [{ id: 'cp-mid', x: 340, y: 472, label: 'Mid Point' }],
    };
    const state = createInitialSimulation(cpLevel, pack.id);
    const events: GameEvent[] = [];

    // Run right through checkpoint and right off into the pit!
    for (let i = 0; i < 160; i++) {
      stepSimulation(state, { left: false, right: true, jump: false }, pack, FIXED_DT_SEC, events);
      if (state.hero.hitsCount > 0) break;
    }

    expect(events.some((e) => e.type === 'checkpoint')).toBe(true);
    expect(state.activeCheckpointId).toBe('cp-mid');
    expect(state.checkpoints[0].activated).toBe(true);
    // After pit fall, hero respawned right at checkpoint X (~316) rather than initial spawn (80)!
    expect(state.hero.x).toBeCloseTo(340 - state.hero.w * 0.5, 0);
    expect(state.hero.y).toBeLessThan(472);
  });

  it('animates orbiting and figure-8 hazards with 2D velocity and spinRad', () => {
    const pack = PLACEHOLDER_STYLE_PACKS[0];
    const orbitLevel: LevelDefinition = {
      id: 'orbit-test',
      name: 'Orbit Test',
      width: 1200,
      height: 600,
      spawn: { x: 80, y: 400 },
      goal: { x: 1000, y: 380, w: 60, h: 90 },
      platforms: [{ id: 'floor', x: 0, y: 472, w: 1200, h: 128, kind: 'solid' }],
      hazards: [
        {
          id: 'orb-ellipse',
          x: 600,
          y: 260,
          w: 44,
          h: 44,
          sprite: 'hazard_3',
          patrol: { axis: 'orbit', range: 60, rangeY: 36, speed: 2.5, phase: 0 },
        },
        {
          id: 'orb-fig8',
          x: 820,
          y: 260,
          w: 44,
          h: 44,
          sprite: 'hazard_2',
          patrol: { axis: 'orbit', range: 50, rangeY: 30, speed: 2.2, phase: 0.3, figure8: true },
        },
      ],
    };
    const state = createInitialSimulation(orbitLevel, pack.id);
    const events: GameEvent[] = [];

    const start0 = { x: state.hazards[0].x, y: state.hazards[0].y };
    const start1 = { x: state.hazards[1].x, y: state.hazards[1].y };

    for (let i = 0; i < 20; i++) {
      stepSimulation(state, IDLE_INPUT, pack, FIXED_DT_SEC, events);
    }

    expect(state.hazards[0].x).not.toBeCloseTo(start0.x, 1);
    expect(state.hazards[0].y).not.toBeCloseTo(start0.y, 1);
    expect(Math.hypot(state.hazards[0].vx, state.hazards[0].vy)).toBeGreaterThan(20);
    expect(state.hazards[0].spinRad).toBeGreaterThan(0.5);

    expect(state.hazards[1].x).not.toBeCloseTo(start1.x, 1);
    expect(state.hazards[1].y).not.toBeCloseTo(start1.y, 1);
    expect(Math.hypot(state.hazards[1].vx, state.hazards[1].vy)).toBeGreaterThan(20);
  });

  it('hot-swaps style packs mid-jump with ZERO pause or discontinuity in hero physics', () => {
    const ballpoint = PLACEHOLDER_STYLE_PACKS[0];
    const delft = PLACEHOLDER_STYLE_PACKS[1];
    const state = createInitialSimulation(DEFAULT_LEVEL, ballpoint.id);
    const events: GameEvent[] = [];

    for (let i = 0; i < 25; i++) {
      stepSimulation(state, IDLE_INPUT, ballpoint, FIXED_DT_SEC, events);
    }
    // Launch into jump
    stepSimulation(state, { left: false, right: true, jump: true }, ballpoint, FIXED_DT_SEC, events);
    for (let i = 0; i < 8; i++) {
      stepSimulation(state, { left: false, right: true, jump: true }, ballpoint, FIXED_DT_SEC, events);
    }
    expect(state.hero.grounded).toBe(false);

    const posBefore = { x: state.hero.x, y: state.hero.y };
    const vyBefore = state.hero.vy;

    // Hot-swap mid-jump to Delft Porcelain (higher gravity: 1780 vs 1680)
    stepSimulation(state, { left: false, right: true, jump: true }, delft, FIXED_DT_SEC, events);

    // Position and velocity continue smoothly with exact new gravity — zero pause or reset!
    expect(state.hero.grounded).toBe(false);
    expect(state.hero.x).toBeGreaterThan(posBefore.x);
    expect(state.hero.vy).toBeCloseTo(vyBefore + delft.physics.gravity * FIXED_DT_SEC, 2);
  });

  it('triggers hit-stop freeze frames when touching a hazard', () => {
    const pack = PLACEHOLDER_STYLE_PACKS[0];
    const state = createInitialSimulation(DEFAULT_LEVEL, pack.id);
    const events: GameEvent[] = [];

    // Place hero directly overlapping first hazard
    const hz = state.hazards[0];
    state.hero.x = hz.x;
    state.hero.y = hz.y;

    stepSimulation(state, IDLE_INPUT, pack, FIXED_DT_SEC, events);
    expect(events.some((e) => e.type === 'hazard_hit')).toBe(true);
    expect(state.hitStopMs).toBeGreaterThan(60);
    expect(state.hero.invulnTimerMs).toBeGreaterThan(500);
  });

  it('advances victoryBouncePhase on goal reach and aligns DEFAULT_LEVEL with 24s choreography', () => {
    const [ballpoint, delft, comic, felt] = PLACEHOLDER_STYLE_PACKS;
    const state = createInitialSimulation(DEFAULT_LEVEL, ballpoint.id);
    const events: GameEvent[] = [];
    let activePack = ballpoint;

    // 6-frame pre-roll matching record-demo.py
    for (let i = 0; i < 6; i++) {
      stepSimulation(state, { left: false, right: true, jump: false }, activePack, FIXED_DT_SEC, events);
    }

    const jumpWindows: Array<[number, number]> = [
      [0.2, 0.5],
      [0.7, 1.05],
      [2.4, 2.75],
      [4.2, 4.55],
      [6.1, 6.45],
      [8.25, 8.65],
      [10.3, 10.65],
      [12.2, 12.55],
      [14.1, 14.45],
      [15.8, 16.15],
      [17.9, 18.25],
      [19.8, 20.15],
      [21.4, 21.85],
    ];

    let drop1Airborne = false;
    let drop2Airborne = false;
    let drop3Airborne = false;
    let goalReachedAtSec: number | null = null;

    for (let frame = 0; frame < 1440; frame++) {
      const t = frame / 60;
      const jumping = jumpWindows.some(([a, b]) => t >= a && t <= b);
      const right = t < 22.9;

      if (frame === 51) {
        drop1Airborne = !state.hero.grounded;
        activePack = delft;
        state.swapCount += 1;
      } else if (frame === 510) {
        drop2Airborne = !state.hero.grounded;
        activePack = comic;
        state.swapCount += 1;
      } else if (frame === 960) {
        drop3Airborne = !state.hero.grounded;
        activePack = felt;
        state.swapCount += 1;
      }

      stepSimulation(state, { left: false, right, jump: jumping }, activePack, FIXED_DT_SEC, events);

      if (state.goalReached && goalReachedAtSec === null) {
        goalReachedAtSec = t;
      }
    }

    expect(drop1Airborne).toBe(true);
    expect(drop2Airborne).toBe(true);
    expect(drop3Airborne).toBe(true);
    expect(goalReachedAtSec).not.toBeNull();
    expect(goalReachedAtSec!).toBeGreaterThan(20.0);
    expect(goalReachedAtSec!).toBeLessThan(23.5);
    expect(state.hero.victoryBouncePhase).toBeGreaterThan(1.0);
    expect(state.collectedCount).toBeGreaterThan(0);
    expect(events.some((e) => e.type === 'checkpoint')).toBe(true);
  });

  it('aligns DEFAULT_LEVEL cleanly with assets/styles/index.json packs when present', () => {
    const idxPath = path.resolve(process.cwd(), 'assets/styles/index.json');
    if (!fs.existsSync(idxPath)) return;
    const data = JSON.parse(fs.readFileSync(idxPath, 'utf8')) as { styles: StylePack[] };
    const byId = (ids: string[]) => data.styles.find((s) => ids.includes(s.id))!;

    const ballpoint = byId(['ballpoint-doodle']);
    const delft = byId(['delft-porcelain', 'delft-mug']);
    const comic = byId(['comic-halftone', 'comic-panel']);
    const felt = byId(['felt-patch', 'stitched-felt']);

    const state = createInitialSimulation(DEFAULT_LEVEL, ballpoint.id);
    const events: GameEvent[] = [];
    let activePack = ballpoint;

    for (let i = 0; i < 6; i++) {
      stepSimulation(state, { left: false, right: true, jump: false }, activePack, FIXED_DT_SEC, events);
    }

    const jumpWindows: Array<[number, number]> = [
      [0.2, 0.5],
      [0.7, 1.05],
      [2.4, 2.75],
      [4.2, 4.55],
      [6.1, 6.45],
      [8.25, 8.65],
      [10.3, 10.65],
      [12.2, 12.55],
      [14.1, 14.45],
      [15.8, 16.15],
      [17.9, 18.25],
      [19.8, 20.15],
      [21.4, 21.85],
    ];

    let drop1Airborne = false;
    let drop2Airborne = false;
    let drop3Airborne = false;
    let goalReachedAtSec: number | null = null;

    for (let frame = 0; frame < 1440; frame++) {
      const t = frame / 60;
      const jumping = jumpWindows.some(([a, b]) => t >= a && t <= b);
      const right = t < 22.9;
      if (frame === 51) {
        drop1Airborne = !state.hero.grounded;
        activePack = delft;
      } else if (frame === 510) {
        drop2Airborne = !state.hero.grounded;
        activePack = comic;
      } else if (frame === 960) {
        drop3Airborne = !state.hero.grounded;
        activePack = felt;
      }
      stepSimulation(state, { left: false, right, jump: jumping }, activePack, FIXED_DT_SEC, events);
      if (state.goalReached && goalReachedAtSec === null) {
        goalReachedAtSec = t;
      }
    }

    expect(drop1Airborne).toBe(true);
    expect(drop2Airborne).toBe(true);
    expect(drop3Airborne).toBe(true);
    expect(goalReachedAtSec).not.toBeNull();
    expect(goalReachedAtSec!).toBeGreaterThan(20.0);
    expect(goalReachedAtSec!).toBeLessThan(23.5);
  });
});
