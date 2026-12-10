import type {
  GameEvent,
  HazardRuntime,
  HeroState,
  InputState,
  LevelDefinition,
  SimulationState,
  StylePack,
  StylePhysics,
} from './types';

export const HERO_WIDTH = 48;
export const HERO_HEIGHT = 56;
export const VIEWPORT_WIDTH = 1280;
export const VIEWPORT_HEIGHT = 600;
export const FIXED_DT_SEC = 1 / 60;

export function createInitialSimulation(
  level: LevelDefinition,
  initialStyleId: string,
): SimulationState {
  const hero: HeroState = {
    x: level.spawn.x,
    y: level.spawn.y,
    w: HERO_WIDTH,
    h: HERO_HEIGHT,
    vx: 0,
    vy: 0,
    grounded: false,
    facing: 1,
    coyoteTimerMs: 0,
    jumpBufferTimerMs: 0,
    invulnTimerMs: 0,
    scaleX: 1,
    scaleY: 1,
    scaleVx: 0,
    scaleVy: 0,
    tiltRad: 0,
    stepTimerMs: 0,
    airTimeMs: 0,
    checkpointX: level.spawn.x,
    checkpointY: level.spawn.y,
    jumpsCount: 0,
    hitsCount: 0,
  };

  const hazards: HazardRuntime[] = level.hazards.map((def) => ({
    def,
    x: def.x,
    y: def.y,
    bobPhase: def.patrol?.phase ?? 0,
  }));

  return {
    level,
    hero,
    hazards,
    cameraX: clampCamera(hero.x - VIEWPORT_WIDTH * 0.32, level.width),
    cameraShakeMs: 0,
    cameraShakeMag: 0,
    hitStopMs: 0,
    elapsedMs: 0,
    runTimeMs: 0,
    goalReached: false,
    goalReachElapsedMs: 0,
    prevJumpHeld: false,
    swapCount: 0,
    visitedStyleIds: [initialStyleId],
  };
}

export function clampCamera(x: number, levelWidth: number): number {
  const maxCam = Math.max(0, levelWidth - VIEWPORT_WIDTH);
  return Math.max(0, Math.min(maxCam, x));
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function overlaps(
  ax: number,
  ay: number,
  aw: number,
  ah: number,
  bx: number,
  by: number,
  bw: number,
  bh: number,
): boolean {
  return ax < bx + bw && ax + aw > bx && ay < by + bh && ay + ah > by;
}

/**
 * Advances the simulation by exactly one fixed timestep (`dtSec`, typically 1/60s).
 * Style swaps NEVER pause or reset this loop.
 */
export function stepSimulation(
  state: SimulationState,
  input: InputState,
  activePack: StylePack,
  dtSec: number,
  outEvents: GameEvent[],
): void {
  const dtMs = dtSec * 1000;
  const physics: StylePhysics = activePack.physics;
  const hero = state.hero;

  state.elapsedMs += dtMs;

  if (state.cameraShakeMs > 0) {
    state.cameraShakeMs = Math.max(0, state.cameraShakeMs - dtMs);
  }

  // Hit-stop freezes world physics briefly for punchy impact / goal celebration
  if (state.hitStopMs > 0) {
    state.hitStopMs = Math.max(0, state.hitStopMs - dtMs);
    // Keep spring squash-stretch oscillating gently during hit-stop for juice
    updateHeroVisualSpring(hero, physics, dtSec * 0.35);
    return;
  }

  if (state.goalReached) {
    state.goalReachElapsedMs += dtMs;
    // Gently decelerate hero into a celebratory idle pose on the goal pedestal
    hero.vx *= Math.pow(0.78, dtSec * 60);
    hero.vy = Math.min(hero.vy + physics.gravity * dtSec, physics.maxFallSpeed);
    integrateHeroAndCollide(state, activePack, dtSec, outEvents);
    updateHeroVisualSpring(hero, physics, dtSec);
    state.prevJumpHeld = input.jump;
    return;
  }

  state.runTimeMs += dtMs;

  // Update hazards along their patrol paths
  const tSec = state.elapsedMs * 0.001;
  for (const hz of state.hazards) {
    const patrol = hz.def.patrol;
    if (patrol) {
      const offset = Math.sin(tSec * patrol.speed + (patrol.phase ?? 0)) * patrol.range;
      hz.x = patrol.axis === 'x' ? hz.def.x + offset : hz.def.x;
      hz.y = patrol.axis === 'y' ? hz.def.y + offset : hz.def.y;
    } else {
      hz.x = hz.def.x;
      hz.y = hz.def.y;
    }
    hz.bobPhase = tSec * 3.5 + (patrol?.phase ?? 0);
  }

  // Timers
  if (hero.invulnTimerMs > 0) {
    hero.invulnTimerMs = Math.max(0, hero.invulnTimerMs - dtMs);
  }

  if (hero.grounded) {
    hero.coyoteTimerMs = physics.coyoteTimeMs;
    hero.airTimeMs = 0;
  } else {
    hero.coyoteTimerMs = Math.max(0, hero.coyoteTimerMs - dtMs);
    hero.airTimeMs += dtMs;
  }

  const jumpPressedThisTick = input.jump && !state.prevJumpHeld;
  if (jumpPressedThisTick) {
    hero.jumpBufferTimerMs = physics.jumpBufferMs;
  } else if (hero.jumpBufferTimerMs > 0) {
    hero.jumpBufferTimerMs = Math.max(0, hero.jumpBufferTimerMs - dtMs);
  }

  // Horizontal movement
  const moveDir = (input.right ? 1 : 0) - (input.left ? 1 : 0);
  if (moveDir !== 0) {
    hero.facing = moveDir > 0 ? 1 : -1;
    const accel = hero.grounded ? physics.groundAccel : physics.groundAccel * physics.airControl;
    hero.vx += moveDir * accel * dtSec;
    hero.vx = clamp(hero.vx, -physics.moveSpeed, physics.moveSpeed);
  } else {
    const friction = hero.grounded ? physics.groundFriction : 0.94;
    hero.vx *= Math.pow(friction, dtSec * 60);
    if (Math.abs(hero.vx) < 4) {
      hero.vx = 0;
    }
  }

  // Jump execution (supports coyote time + jump buffering)
  if (hero.jumpBufferTimerMs > 0 && hero.coyoteTimerMs > 0) {
    const wasAir = !hero.grounded;
    hero.vy = physics.jumpVelocity;
    hero.grounded = false;
    hero.coyoteTimerMs = 0;
    hero.jumpBufferTimerMs = 0;
    hero.jumpsCount += 1;
    hero.scaleX = physics.squashJump[0];
    hero.scaleY = physics.squashJump[1];
    hero.scaleVx = 0;
    hero.scaleVy = 0;
    outEvents.push({ type: 'jump', style: activePack, airJump: wasAir });
  }

  // Variable jump height: releasing jump early damps upward velocity cleanly
  if (!input.jump && state.prevJumpHeld && hero.vy < -180) {
    hero.vy *= 0.56;
  }

  // Gravity
  hero.vy = Math.min(hero.vy + physics.gravity * dtSec, physics.maxFallSpeed);

  // Move & collide with platforms
  integrateHeroAndCollide(state, activePack, dtSec, outEvents);

  // Footstep cadence when running on ground
  if (hero.grounded && Math.abs(hero.vx) > 65) {
    hero.stepTimerMs -= dtMs;
    if (hero.stepTimerMs <= 0) {
      hero.stepTimerMs = 195;
      outEvents.push({ type: 'step', style: activePack });
    }
  } else {
    hero.stepTimerMs = 45;
  }

  // Fall below bottom pit -> respawn at last safe grounded checkpoint
  if (hero.y > state.level.height + 120) {
    respawnHeroAtCheckpoint(state, activePack, 'pit-fall', outEvents);
  }

  // Hazard collision (forgiving inner inset of 7px so near-misses feel heroic)
  if (hero.invulnTimerMs <= 0) {
    const inset = 7;
    for (const hz of state.hazards) {
      if (
        overlaps(
          hero.x + inset,
          hero.y + inset,
          hero.w - inset * 2,
          hero.h - inset * 2,
          hz.x + inset,
          hz.y + inset,
          hz.def.w - inset * 2,
          hz.def.h - inset * 2,
        )
      ) {
        handleHazardHit(state, activePack, hz.def.id, hz.x + hz.def.w * 0.5, outEvents);
        break;
      }
    }
  }

  // Goal collision
  const goal = state.level.goal;
  if (overlaps(hero.x, hero.y, hero.w, hero.h, goal.x, goal.y, goal.w, goal.h)) {
    state.goalReached = true;
    state.goalReachElapsedMs = 0;
    state.hitStopMs = 185;
    state.cameraShakeMs = 220;
    state.cameraShakeMag = 8;
    hero.scaleX = physics.squashLand[0];
    hero.scaleY = physics.squashLand[1];
    outEvents.push({
      type: 'goal_reached',
      style: activePack,
      runTimeMs: state.runTimeMs,
      swapCount: state.swapCount,
    });
  }

  // Spring squash/stretch & velocity tilt
  updateHeroVisualSpring(hero, physics, dtSec);

  // Smooth camera with subtle look-ahead
  const lookAhead = hero.facing * 110 + hero.vx * 0.22;
  const targetCamX = clampCamera(hero.x - VIEWPORT_WIDTH * 0.36 + lookAhead, state.level.width);
  state.cameraX += (targetCamX - state.cameraX) * (1 - Math.exp(-8.5 * dtSec));

  state.prevJumpHeld = input.jump;
}

function integrateHeroAndCollide(
  state: SimulationState,
  activePack: StylePack,
  dtSec: number,
  outEvents: GameEvent[],
): void {
  const hero = state.hero;
  const physics = activePack.physics;
  const wasGrounded = hero.grounded;
  const prevBottom = hero.y + hero.h;
  const preLandVy = hero.vy;

  // 1. Horizontal integration & solid platform wall collision
  hero.x += hero.vx * dtSec;
  hero.x = clamp(hero.x, 0, state.level.width - hero.w);

  for (const plat of state.level.platforms) {
    if (plat.kind === 'oneway') continue;
    if (overlaps(hero.x, hero.y, hero.w, hero.h, plat.x, plat.y, plat.w, plat.h)) {
      if (hero.vx > 0) {
        hero.x = plat.x - hero.w;
        hero.vx = 0;
      } else if (hero.vx < 0) {
        hero.x = plat.x + plat.w;
        hero.vx = 0;
      }
    }
  }

  // 2. Vertical integration & floor/ceiling collision
  hero.y += hero.vy * dtSec;
  hero.grounded = false;

  for (const plat of state.level.platforms) {
    if (!overlaps(hero.x, hero.y, hero.w, hero.h, plat.x, plat.y, plat.w, plat.h)) {
      continue;
    }

    if (plat.kind === 'oneway') {
      // Only land on one-way platforms when descending from above their top edge
      if (hero.vy >= 0 && prevBottom <= plat.y + 10) {
        hero.y = plat.y - hero.h;
        hero.vy = 0;
        hero.grounded = true;
      }
      continue;
    }

    if (hero.vy >= 0) {
      hero.y = plat.y - hero.h;
      hero.vy = 0;
      hero.grounded = true;
      // Save safe solid platform checkpoint when firmly grounded away from edges
      if (hero.x > plat.x + 12 && hero.x + hero.w < plat.x + plat.w - 12) {
        hero.checkpointX = hero.x;
        hero.checkpointY = plat.y - hero.h - 2;
      }
    } else if (hero.vy < 0) {
      hero.y = plat.y + plat.h;
      hero.vy = 0;
    }
  }

  // Landing impact squash + event
  if (!wasGrounded && hero.grounded && preLandVy > 110) {
    const intensity = clamp(preLandVy / 680, 0.35, 1.25);
    hero.scaleX = 1 + (physics.squashLand[0] - 1) * intensity;
    hero.scaleY = 1 + (physics.squashLand[1] - 1) * intensity;
    hero.scaleVx = 0;
    hero.scaleVy = 0;
    outEvents.push({ type: 'land', style: activePack, impactSpeed: preLandVy });
  }
}

function handleHazardHit(
  state: SimulationState,
  activePack: StylePack,
  hazardId: string,
  hazardCenterX: number,
  outEvents: GameEvent[],
): void {
  const hero = state.hero;
  hero.hitsCount += 1;
  hero.invulnTimerMs = 1100;
  state.hitStopMs = 92;
  state.cameraShakeMs = 175;
  state.cameraShakeMag = 7;

  const knockDir = hero.x + hero.w * 0.5 < hazardCenterX ? -1 : 1;
  hero.vx = knockDir * 280;
  hero.vy = -420;
  hero.grounded = false;
  hero.scaleX = 1.34;
  hero.scaleY = 0.7;

  outEvents.push({ type: 'hazard_hit', style: activePack, hazardId });
}

function respawnHeroAtCheckpoint(
  state: SimulationState,
  activePack: StylePack,
  reasonId: string,
  outEvents: GameEvent[],
): void {
  const hero = state.hero;
  hero.hitsCount += 1;
  hero.x = hero.checkpointX;
  hero.y = hero.checkpointY;
  hero.vx = 0;
  hero.vy = 0;
  hero.grounded = false;
  hero.invulnTimerMs = 1000;
  state.hitStopMs = 80;
  state.cameraShakeMs = 160;
  state.cameraShakeMag = 6;
  hero.scaleX = 0.78;
  hero.scaleY = 1.25;

  outEvents.push({ type: 'hazard_hit', style: activePack, hazardId: reasonId });
}

function updateHeroVisualSpring(
  hero: HeroState,
  physics: StylePhysics,
  dtSec: number,
): void {
  // Subtle idle breathing target when stationary on ground
  let targetX = 1;
  let targetY = 1;
  if (!hero.grounded) {
    // Stretch vertically proportional to vertical speed while airborne
    const airStretch = clamp(Math.abs(hero.vy) / 1450, 0, 0.22);
    targetX = 1 - airStretch * 0.55;
    targetY = 1 + airStretch * 0.75;
  }

  // Critically-underdamped spring for snappy squash & stretch recovery
  const stiffness = 240;
  const damping = 17;

  const ax = (targetX - hero.scaleX) * stiffness - hero.scaleVx * damping;
  const ay = (targetY - hero.scaleY) * stiffness - hero.scaleVy * damping;

  hero.scaleVx += ax * dtSec;
  hero.scaleVy += ay * dtSec;
  hero.scaleX = clamp(hero.scaleX + hero.scaleVx * dtSec, 0.58, 1.52);
  hero.scaleY = clamp(hero.scaleY + hero.scaleVy * dtSec, 0.58, 1.52);

  // Velocity tilt: leans forward when running, pitches slightly with vertical arc
  const vxRatio = clamp(hero.vx / Math.max(1, physics.moveSpeed), -1, 1);
  const vyBoost = hero.grounded ? 0 : clamp(hero.vy / 950, -0.5, 0.5) * hero.facing * 0.28;
  const targetTilt = clamp(vxRatio * physics.maxTiltRad + vyBoost, -0.34, 0.34);
  hero.tiltRad += (targetTilt - hero.tiltRad) * (1 - Math.exp(-16 * dtSec));
}
