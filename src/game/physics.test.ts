import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { DEFAULT_LEVEL, DESK_PLATFORMER_LEVEL, parseLevelJson } from './levels';
import { createInitialSimulation, FIXED_DT_SEC, stepSimulation } from './physics';
import { PLACEHOLDER_STYLE_PACKS } from './placeholders';
import type { GameEvent, InputState, StylePack } from './types';

const IDLE_INPUT: InputState = { left: false, right: false, jump: false };

describe('Level JSON Loader', () => {
  it('validates and loads built-in Desk Platformer JSON cleanly', () => {
    const roundTripped = parseLevelJson(JSON.stringify(DESK_PLATFORMER_LEVEL));
    expect(roundTripped.id).toBe('desk-platformer-01');
    expect(roundTripped.platforms.length).toBe(DESK_PLATFORMER_LEVEL.platforms.length);
    expect(roundTripped.hazards.length).toBe(DESK_PLATFORMER_LEVEL.hazards.length);
  });

  it('rejects malformed level JSON missing platforms or spawn', () => {
    expect(() => parseLevelJson({ id: 'bad', platforms: [] })).toThrow();
    expect(() => parseLevelJson('not-json')).toThrow();
  });
});

describe('2D Platformer Physics, Squash/Stretch, Hit-Stop & Mid-Jump Hot-Swap', () => {
  it('grounds hero, applies jump squash/stretch and velocity tilt, and lands with impact squash', () => {
    const pack = PLACEHOLDER_STYLE_PACKS[0];
    const state = createInitialSimulation(DEFAULT_LEVEL, pack.id);
    const events: GameEvent[] = [];

    // Let hero settle onto opening platform
    for (let i = 0; i < 30; i++) {
      stepSimulation(state, IDLE_INPUT, pack, FIXED_DT_SEC, events);
    }
    expect(state.hero.grounded).toBe(true);

    // Jump while moving right
    stepSimulation(state, { left: false, right: true, jump: true }, pack, FIXED_DT_SEC, events);
    expect(state.hero.grounded).toBe(false);
    expect(state.hero.vy).toBeLessThan(-500);
    // Takeoff stretch: narrower X, taller Y
    expect(state.hero.scaleX).toBeLessThan(1);
    expect(state.hero.scaleY).toBeGreaterThan(1);
    expect(events.some((e) => e.type === 'jump')).toBe(true);

    // Run in air to verify velocity tilt
    for (let i = 0; i < 10; i++) {
      stepSimulation(state, { left: false, right: true, jump: true }, pack, FIXED_DT_SEC, events);
    }
    expect(state.hero.tiltRad).toBeGreaterThan(0.05);

    // Release jump and fall back to platform -> landing event & impact squash
    for (let i = 0; i < 60; i++) {
      stepSimulation(state, IDLE_INPUT, pack, FIXED_DT_SEC, events);
      if (state.hero.grounded) break;
    }
    expect(state.hero.grounded).toBe(true);
    expect(events.some((e) => e.type === 'land')).toBe(true);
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

  it('aligns DEFAULT_LEVEL cleanly with scripts/record-demo.py 24s choreography (mid-jump drops + goal finish)', () => {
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
