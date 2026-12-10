import type {
  CheckpointRuntime,
  CollectibleRuntime,
  GameEvent,
  HazardRuntime,
  HeroState,
  InputState,
  LevelDefinition,
  PlatformRuntime,
  SimulationState,
  StylePack,
  StylePhysics,
} from './types';

export const HERO_WIDTH = 48;
export const HERO_HEIGHT = 56;
export const VIEWPORT_WIDTH = 1280;
export const VIEWPORT_HEIGHT = 600;
export const FIXED_DT_SEC = 1 / 60;

export const BOUNCE_RECOIL_MS = 320;
export const BOUNCE_SPIN_DURATION_MS = 560;
export const COMBO_WINDOW_MS = 2600;
export const COLLECTIBLE_PICKUP_RADIUS = 44;

function evalPlatformPosition(
  def: PlatformRuntime['def'],
  tSec: number,
): { x: number; y: number; phase: number } {
  if (def.kind === 'moving' && def.move) {
    const phase = tSec * def.move.speed + (def.move.phase ?? 0);
    const offset = Math.sin(phase) * def.move.range;
    return {
      x: def.move.axis === 'x' ? def.x + offset : def.x,
      y: def.move.axis === 'y' ? def.y + offset : def.y,
      phase,
    };
  }
  return { x: def.x, y: def.y, phase: 0 };
}

function evalHazardPosition(
  def: HazardRuntime['def'],
  tSec: number,
): { x: number; y: number } {
  const patrol = def.patrol;
  if (!patrol) {
    return { x: def.x, y: def.y };
  }
  const angle = tSec * patrol.speed + (patrol.phase ?? 0);
  if (patrol.axis === 'orbit') {
    const rx = patrol.range;
    const ry = patrol.rangeY ?? patrol.range * 0.55;
    if (patrol.figure8) {
      return {
        x: def.x + Math.sin(angle) * rx,
        y: def.y + Math.sin(angle * 2) * ry,
      };
    }
    return {
      x: def.x + Math.cos(angle) * rx,
      y: def.y + Math.sin(angle) * ry,
    };
  }
  const offset = Math.sin(angle) * patrol.range;
  return {
    x: patrol.axis === 'x' ? def.x + offset : def.x,
    y: patrol.axis === 'y' ? def.y + offset : def.y,
  };
}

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
    runPhase: 0,
    skidActive: false,
    landingImpact: 0,
    bounceSpinRad: 0,
    bounceSpinTimerMs: 0,
    victoryBouncePhase: 0,
    groundedPlatformId: null,
  };

  const platformStates: PlatformRuntime[] = level.platforms.map((def) => {
    const pos = evalPlatformPosition(def, 0);
    return {
      id: def.id,
      def,
      x: pos.x,
      y: pos.y,
      prevX: pos.x,
      prevY: pos.y,
      vx: 0,
      vy: 0,
      recoilMs: 0,
      bounceProgress: 0,
      movePhase: pos.phase,
    };
  });

  const hazards: HazardRuntime[] = level.hazards.map((def) => {
    const pos = evalHazardPosition(def, 0);
    return {
      def,
      x: pos.x,
      y: pos.y,
      vx: 0,
      vy: 0,
      bobPhase: def.patrol?.phase ?? 0,
      spinRad: 0,
    };
  });

  const collectibles: CollectibleRuntime[] = (level.collectibles ?? []).map((def, idx) => ({
    id: def.id,
    def,
    x: def.x,
    y: def.y,
    collected: false,
    collectedAtMs: null,
    bobPhase: idx * 0.55,
  }));

  const checkpoints: CheckpointRuntime[] = (level.checkpoints ?? []).map((def, idx) => ({
    id: def.id,
    def,
    x: def.x,
    y: def.y,
    activated: false,
    activatedAtMs: null,
    wavePhase: idx * 0.9,
  }));

  return {
    level,
    hero,
    platformStates,
    hazards,
    collectibles,
    checkpoints,
    score: 0,
    collectedCount: 0,
    totalCollectibles: collectibles.length,
    comboCount: 0,
    comboTimerMs: 0,
    activeCheckpointId: null,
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

function updatePlatforms(state: SimulationState, tSec: number, dtSec: number): void {
  const dtMs = dtSec * 1000;
  for (const plat of state.platformStates) {
    plat.prevX = plat.x;
    plat.prevY = plat.y;

    if (plat.def.kind === 'moving' && plat.def.move) {
      const pos = evalPlatformPosition(plat.def, tSec);
      plat.x = pos.x;
      plat.y = pos.y;
      plat.movePhase = pos.phase;
      plat.vx = (plat.x - plat.prevX) / dtSec;
      plat.vy = (plat.y - plat.prevY) / dtSec;
    } else {
      plat.x = plat.def.x;
      plat.y = plat.def.y;
      plat.vx = 0;
      plat.vy = 0;
    }

    if (plat.recoilMs > 0) {
      plat.recoilMs = Math.max(0, plat.recoilMs - dtMs);
      plat.bounceProgress = plat.recoilMs / BOUNCE_RECOIL_MS;
    } else {
      plat.bounceProgress = 0;
    }
  }
}

function updateHazards(state: SimulationState, tSec: number, dtSec: number): void {
  for (const hz of state.hazards) {
    const prevX = hz.x;
    const prevY = hz.y;
    const pos = evalHazardPosition(hz.def, tSec);
    hz.x = pos.x;
    hz.y = pos.y;
    hz.vx = (hz.x - prevX) / dtSec;
    hz.vy = (hz.y - prevY) / dtSec;
    hz.bobPhase = tSec * 3.5 + (hz.def.patrol?.phase ?? 0);

    if (hz.def.patrol?.axis === 'orbit') {
      hz.spinRad += dtSec * hz.def.patrol.speed * 1.6;
    } else if (Math.abs(hz.vx) > 1) {
      hz.spinRad += (hz.vx * dtSec) / Math.max(14, hz.def.w * 0.45);
    } else {
      hz.spinRad = Math.sin(hz.bobPhase) * 0.14;
    }
  }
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

  const tSec = state.elapsedMs * 0.001;
  updatePlatforms(state, tSec, dtSec);
  updateHazards(state, tSec, dtSec);

  for (const col of state.collectibles) {
    col.bobPhase += dtSec * 3.6;
  }
  for (const cp of state.checkpoints) {
    cp.wavePhase += dtSec * (cp.activated ? 5.2 : 2.1);
  }

  if (state.goalReached) {
    state.goalReachElapsedMs += dtMs;
    hero.victoryBouncePhase += dtSec * 7.5;
    hero.skidActive = false;
    hero.bounceSpinTimerMs = 0;
    hero.bounceSpinRad = 0;
    hero.landingImpact = Math.max(0, hero.landingImpact - dtSec * 3.8);
    // Gently decelerate hero into a celebratory pose on the goal pedestal
    hero.vx *= Math.pow(0.78, dtSec * 60);
    hero.vy = Math.min(hero.vy + physics.gravity * dtSec, physics.maxFallSpeed);
    integrateHeroAndCollide(state, activePack, dtSec, outEvents);
    updateHeroVisualSpring(hero, physics, dtSec);
    state.prevJumpHeld = input.jump;
    return;
  }

  state.runTimeMs += dtMs;

  if (state.comboTimerMs > 0) {
    state.comboTimerMs = Math.max(0, state.comboTimerMs - dtMs);
    if (state.comboTimerMs === 0) {
      state.comboCount = 0;
    }
  }

  // Carry grounded hero along moving platforms with zero slipping
  if (hero.grounded && hero.groundedPlatformId) {
    const carrier = state.platformStates.find((p) => p.id === hero.groundedPlatformId);
    if (carrier && carrier.def.kind === 'moving') {
      const dx = carrier.x - carrier.prevX;
      const dy = carrier.y - carrier.prevY;
      hero.x = clamp(hero.x + dx, 0, state.level.width - hero.w);
      hero.y += dy;
    }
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

  // Horizontal movement + crisp turnaround skid detection
  const moveDir = (input.right ? 1 : 0) - (input.left ? 1 : 0);
  hero.skidActive =
    hero.grounded &&
    moveDir !== 0 &&
    Math.abs(hero.vx) > 95 &&
    Math.sign(hero.vx) !== moveDir;

  if (moveDir !== 0) {
    hero.facing = moveDir > 0 ? 1 : -1;
    const baseAccel = hero.grounded
      ? physics.groundAccel * (hero.skidActive ? 1.35 : 1)
      : physics.groundAccel * physics.airControl;
    hero.vx += moveDir * baseAccel * dtSec;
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
    hero.groundedPlatformId = null;
    hero.coyoteTimerMs = 0;
    hero.jumpBufferTimerMs = 0;
    hero.bounceSpinTimerMs = 0;
    hero.bounceSpinRad = 0;
    hero.jumpsCount += 1;
    hero.scaleX = physics.squashJump[0];
    hero.scaleY = physics.squashJump[1];
    hero.scaleVx = 0;
    hero.scaleVy = 0;
    outEvents.push({ type: 'jump', style: activePack, airJump: wasAir });
  }

  // Variable jump height: releasing jump early damps upward velocity cleanly (never damps bounce-pad launches)
  if (!input.jump && state.prevJumpHeld && hero.vy < -180 && hero.bounceSpinTimerMs <= 0) {
    hero.vy *= 0.56;
  }

  // Gravity
  hero.vy = Math.min(hero.vy + physics.gravity * dtSec, physics.maxFallSpeed);

  // Move & collide with platforms (including bounce pads and moving platforms)
  integrateHeroAndCollide(state, activePack, dtSec, outEvents);

  // Distance-based stride phase + decaying landing impact + bounce spin telemetry
  if (hero.grounded && Math.abs(hero.vx) > 12) {
    hero.runPhase += Math.abs(hero.vx) * dtSec * 0.055;
  } else if (!hero.grounded) {
    hero.runPhase += Math.abs(hero.vx) * dtSec * 0.01;
  }

  if (hero.grounded) {
    hero.bounceSpinTimerMs = 0;
    hero.bounceSpinRad = 0;
  } else if (hero.bounceSpinTimerMs > 0) {
    hero.bounceSpinTimerMs = Math.max(0, hero.bounceSpinTimerMs - dtMs);
    const spinProgress = 1 - hero.bounceSpinTimerMs / BOUNCE_SPIN_DURATION_MS;
    hero.bounceSpinRad = hero.facing * spinProgress * Math.PI * 2;
  } else {
    hero.bounceSpinRad = 0;
  }

  hero.landingImpact = Math.max(0, hero.landingImpact - dtSec * 3.8);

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

  // Collectibles pickup check
  const heroCenterX = hero.x + hero.w * 0.5;
  const heroCenterY = hero.y + hero.h * 0.5;
  for (const col of state.collectibles) {
    if (col.collected) continue;
    const dist = Math.hypot(heroCenterX - col.x, heroCenterY - col.y);
    if (dist <= COLLECTIBLE_PICKUP_RADIUS) {
      col.collected = true;
      col.collectedAtMs = state.elapsedMs;
      state.collectedCount += 1;
      state.comboCount = state.comboTimerMs > 0 ? state.comboCount + 1 : 1;
      state.comboTimerMs = COMBO_WINDOW_MS;
      const baseValue = col.def.value ?? 100;
      const awarded = baseValue + Math.min(state.comboCount - 1, 8) * 25;
      state.score += awarded;
      outEvents.push({
        type: 'collect',
        style: activePack,
        collectibleId: col.id,
        x: col.x,
        y: col.y,
        value: awarded,
        collectedCount: state.collectedCount,
        totalCollectibles: state.totalCollectibles,
        comboCount: state.comboCount,
        score: state.score,
      });
    }
  }

  // Mid-level checkpoints activation check
  for (const cp of state.checkpoints) {
    if (cp.activated) continue;
    if (overlaps(hero.x, hero.y, hero.w, hero.h, cp.x - 28, cp.y - 96, 56, 102)) {
      cp.activated = true;
      cp.activatedAtMs = state.elapsedMs;
      state.activeCheckpointId = cp.id;
      hero.checkpointX = clamp(cp.x - hero.w * 0.5, 0, state.level.width - hero.w);
      hero.checkpointY = cp.y - hero.h - 2;
      state.score += 250;
      outEvents.push({
        type: 'checkpoint',
        style: activePack,
        checkpointId: cp.id,
        x: cp.x,
        y: cp.y,
        label: cp.def.label,
      });
    }
  }

  // Fall below bottom pit -> respawn at last checkpoint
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
    hero.victoryBouncePhase = 0;
    outEvents.push({
      type: 'goal_reached',
      style: activePack,
      runTimeMs: state.runTimeMs,
      swapCount: state.swapCount,
      score: state.score,
      collectedCount: state.collectedCount,
      totalCollectibles: state.totalCollectibles,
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

  for (const plat of state.platformStates) {
    const kind = plat.def.kind ?? 'solid';
    if (kind === 'oneway' || kind === 'moving' || kind === 'bounce') continue;
    if (overlaps(hero.x, hero.y, hero.w, hero.h, plat.x, plat.y, plat.def.w, plat.def.h)) {
      if (hero.vx > 0) {
        hero.x = plat.x - hero.w;
        hero.vx = 0;
      } else if (hero.vx < 0) {
        hero.x = plat.x + plat.def.w;
        hero.vx = 0;
      }
    }
  }

  // 2. Vertical integration & floor/ceiling/bounce/moving collision
  hero.y += hero.vy * dtSec;
  hero.grounded = false;
  hero.groundedPlatformId = null;
  let bouncedThisTick = false;

  for (const plat of state.platformStates) {
    if (!overlaps(hero.x, hero.y, hero.w, hero.h, plat.x, plat.y, plat.def.w, plat.def.h)) {
      continue;
    }

    const kind = plat.def.kind ?? 'solid';

    if (kind === 'bounce') {
      const bounceTopThreshold = plat.y + Math.max(14, plat.def.h + 4);
      if (hero.vy >= 0 && prevBottom <= bounceTopThreshold) {
        const launchVy = plat.def.bounceVelocity ?? Math.min(-920, physics.jumpVelocity * 1.44);
        hero.y = plat.y - hero.h;
        hero.vy = launchVy;
        hero.grounded = false;
        hero.groundedPlatformId = null;
        hero.coyoteTimerMs = 0;
        hero.jumpBufferTimerMs = 0;
        hero.jumpsCount += 1;
        hero.scaleX = 0.62;
        hero.scaleY = 1.46;
        hero.scaleVx = 0;
        hero.scaleVy = 0;
        hero.landingImpact = 1.0;
        hero.bounceSpinTimerMs = BOUNCE_SPIN_DURATION_MS;
        hero.bounceSpinRad = 0;
        plat.recoilMs = BOUNCE_RECOIL_MS;
        plat.bounceProgress = 1;
        state.cameraShakeMs = Math.max(state.cameraShakeMs, 110);
        state.cameraShakeMag = Math.max(state.cameraShakeMag, 4.2);
        outEvents.push({
          type: 'bounce',
          style: activePack,
          platformId: plat.id,
          x: plat.x + plat.def.w * 0.5,
          y: plat.y,
          velocity: launchVy,
        });
        bouncedThisTick = true;
        break;
      }
      continue;
    }

    if (kind === 'oneway' || kind === 'moving') {
      // Only land on one-way / moving platforms when descending from above their top edge
      const topThreshold = Math.max(plat.y, plat.prevY) + 14;
      if (hero.vy >= 0 && prevBottom <= topThreshold) {
        hero.y = plat.y - hero.h;
        hero.vy = 0;
        hero.grounded = true;
        hero.groundedPlatformId = plat.id;
      }
      continue;
    }

    if (hero.vy >= 0) {
      hero.y = plat.y - hero.h;
      hero.vy = 0;
      hero.grounded = true;
      hero.groundedPlatformId = plat.id;
      // Fallback auto-checkpoint for levels that do not define explicit checkpoints
      if (
        state.checkpoints.length === 0 &&
        hero.x > plat.x + 12 &&
        hero.x + hero.w < plat.x + plat.def.w - 12
      ) {
        hero.checkpointX = hero.x;
        hero.checkpointY = plat.y - hero.h - 2;
      }
    } else if (hero.vy < 0) {
      hero.y = plat.y + plat.def.h;
      hero.vy = 0;
    }
  }

  // Landing impact squash + telemetry + event
  if (!wasGrounded && hero.grounded && !bouncedThisTick && preLandVy > 110) {
    const intensity = clamp(preLandVy / 680, 0.35, 1.25);
    hero.scaleX = 1 + (physics.squashLand[0] - 1) * intensity;
    hero.scaleY = 1 + (physics.squashLand[1] - 1) * intensity;
    hero.scaleVx = 0;
    hero.scaleVy = 0;
    hero.landingImpact = clamp(preLandVy / 680, 0.25, 1.0);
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
  hero.groundedPlatformId = null;
  hero.bounceSpinTimerMs = 0;
  hero.bounceSpinRad = 0;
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
  hero.groundedPlatformId = null;
  hero.bounceSpinTimerMs = 0;
  hero.bounceSpinRad = 0;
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
  const skidTilt = hero.skidActive ? -Math.sign(hero.vx) * 0.18 : 0;
  const targetTilt = clamp(vxRatio * physics.maxTiltRad + vyBoost + skidTilt, -0.36, 0.36);
  hero.tiltRad += (targetTilt - hero.tiltRad) * (1 - Math.exp(-16 * dtSec));
}
