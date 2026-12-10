import { AssetStore } from './assetStore';
import { ParticleSystem } from './particles';
import { VIEWPORT_HEIGHT, VIEWPORT_WIDTH } from './physics';
import type {
  CheckpointRuntime,
  CollectibleRuntime,
  HazardRuntime,
  PlatformKind,
  PlatformRuntime,
  SimulationState,
  SpriteId,
  StripAsset,
  StylePack,
  TransitionState,
} from './types';

export interface RenderContextOptions {
  dragOverActive: boolean;
  dropFlashAlpha: number;
  viewportW?: number;
  viewportH?: number;
}

interface HeroRigProfile {
  /** Multiplier on hitbox height to size the tightly-bounded NB3 silhouette */
  heightScale: number;
  /** Slight vertical foot anchor offset so soles kiss platform top crisply */
  footPadY: number;
  /** Normalized Y (0..1) of the coffee mug rim for ambient steam wisp origin */
  rimV: number;
  /** Top of leg articulation band (0..1) */
  hipFrac: number;
  /** Bottom of torso band (slightly > hipFrac for sealed hip overlap) */
  torsoBottomFrac: number;
  /** Horizontal bounds for legs so billowing capes/hooks are never sliced into legs */
  legMinU: number;
  legMaxU: number;
  legSplitFrac: number;
  /** Whether style has protruding arms/cape suitable for independent shoulder articulation */
  hasArms: boolean;
  shoulderTopFrac: number;
  leftArmFrac: number;
  rightArmFrac: number;
  /** True when left flank is a flowing superhero cape (wind flutter rather than rigid arm) */
  leftIsCape: boolean;
}

interface HeroGhostSample {
  x: number;
  y: number;
  spriteId: SpriteId;
  facing: 1 | -1;
  scaleX: number;
  scaleY: number;
  tiltRad: number;
  bounceSpinRad: number;
  ageMs: number;
  lifeMs: number;
}

/**
 * 2D Canvas renderer for Style-Locked Micro-Game.
 *
 * Strictly obeys the NB3 asset rule:
 * - Real NB3 sprite sheets and parallax strips are rendered with crisp die-cut shadows,
 *   per-style anatomical articulation, squash/stretch, velocity tilt, and diagonal wipe compositing.
 * - Code draws ONLY motion, articulation, geometric micro-particles (< 6px), kinetic guide rails,
 *   lighting/glints, and compositing effects — NEVER replacing NB3 sprites.
 */
export class GameRenderer {
  private readonly assets: AssetStore;
  private readonly particles = new ParticleSystem();
  private readonly heroGhosts: HeroGhostSample[] = [];

  // Deterministic frame-to-frame state trackers (zero timers/RAF)
  private lastSyncElapsedMs = -1;
  private prevGrounded = false;
  private prevVy = 0;
  private prevJumpsCount = 0;
  private prevHitsCount = 0;
  private prevSwapCount = 0;
  private prevTransitionActive = false;
  private prevGoalReached = false;
  private prevStrideBucket = 0;
  private readonly prevPlatformRecoil = new Map<string, number>();
  private readonly prevCollectedIds = new Set<string>();
  private readonly prevCheckpointIds = new Set<string>();
  private steamAccumMs = 0;
  private skidAccumMs = 0;
  private ghostAccumMs = 0;
  private goalFireworkAccumMs = 0;
  private hazardAmbientAccumMs = 0;

  constructor(assets: AssetStore) {
    this.assets = assets;
  }

  render(
    ctx: CanvasRenderingContext2D,
    state: SimulationState,
    activePack: StylePack,
    transition: TransitionState,
    options: RenderContextOptions,
  ): void {
    const w = options.viewportW ?? VIEWPORT_WIDTH;
    const h = options.viewportH ?? VIEWPORT_HEIGHT;
    const maxCamX = Math.max(0, state.level.width - w);
    const camX =
      Math.abs(w - VIEWPORT_WIDTH) < 2
        ? state.cameraX
        : Math.max(0, Math.min(maxCamX, state.cameraX + (VIEWPORT_WIDTH - w) * 0.32));

    // Advance deterministic VFX & ghost trail ONCE per unique simulation timestamp
    this.syncEffectsFromState(state, activePack, transition);

    ctx.save();
    ctx.clearRect(0, 0, w, h);

    // Subtle camera shake offset on hazard hit / style slam / bounce / goal reach
    let shakeX = 0;
    let shakeY = 0;
    if (state.cameraShakeMs > 0 && state.cameraShakeMag > 0) {
      const phase = state.elapsedMs * 0.095;
      const decay = Math.min(1, state.cameraShakeMs / 180);
      shakeX = Math.sin(phase * 1.7) * state.cameraShakeMag * decay;
      shakeY = Math.cos(phase * 2.3) * state.cameraShakeMag * 0.65 * decay;
    }

    ctx.translate(shakeX, shakeY);

    if (transition.active && transition.fromPack) {
      const p = easeOutCubic(transition.progress);
      // Diagonal sweep from left-top across viewport so mid-jump re-skin pops cleanly
      const sweepX = -220 + (w + 480) * p;
      const skew = 160;

      // 1) Receding old style
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(sweepX, 0);
      ctx.lineTo(w + 260, 0);
      ctx.lineTo(w + 260, h);
      ctx.lineTo(sweepX - skew, h);
      ctx.closePath();
      ctx.clip();
      this.renderWorldForPack(ctx, state, transition.fromPack, w, h, camX);
      ctx.restore();

      // 2) Incoming new style
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(-260, 0);
      ctx.lineTo(sweepX, 0);
      ctx.lineTo(sweepX - skew, h);
      ctx.lineTo(-260, h);
      ctx.closePath();
      ctx.clip();
      this.renderWorldForPack(ctx, state, activePack, w, h, camX);
      ctx.restore();

      // 3) Dual-layer kinetic energy wipe line + hero-centered shockwave rings
      ctx.save();
      ctx.strokeStyle = activePack.manifest.palette.accent;
      ctx.lineWidth = 7;
      ctx.shadowColor = activePack.manifest.palette.accent;
      ctx.shadowBlur = 22;
      ctx.beginPath();
      ctx.moveTo(sweepX, -10);
      ctx.lineTo(sweepX - skew, h + 10);
      ctx.stroke();

      ctx.shadowBlur = 0;
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.88)';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(sweepX, -10);
      ctx.lineTo(sweepX - skew, h + 10);
      ctx.stroke();

      const ringRadius = 24 + p * 340;
      const ringAlpha = Math.max(0, 1 - p) * 0.85;
      ctx.strokeStyle = hexWithAlpha(activePack.manifest.palette.accent, ringAlpha);
      ctx.lineWidth = 4.5 * (1 - p) + 1;
      ctx.beginPath();
      ctx.arc(transition.originScreenX, transition.originScreenY, ringRadius, 0, Math.PI * 2);
      ctx.stroke();

      if (p < 0.78) {
        const innerP = p / 0.78;
        ctx.strokeStyle = hexWithAlpha('#FFFFFF', (1 - innerP) * 0.65);
        ctx.lineWidth = 2.2 * (1 - innerP) + 0.6;
        ctx.beginPath();
        ctx.arc(
          transition.originScreenX,
          transition.originScreenY,
          14 + innerP * 190,
          0,
          Math.PI * 2,
        );
        ctx.stroke();
      }
      ctx.restore();
    } else {
      this.renderWorldForPack(ctx, state, activePack, w, h, camX);
    }

    // World-space micro-particles & expanding rings rendered cleanly atop world geometry
    this.particles.render(ctx, camX, w, h);

    // Subtle style-drop flash pulse
    if (options.dropFlashAlpha > 0.01) {
      ctx.save();
      ctx.fillStyle = hexWithAlpha(activePack.manifest.palette.accent, options.dropFlashAlpha * 0.22);
      ctx.fillRect(0, 0, w, h);
      ctx.restore();
    }

    // Live drag-over dropzone overlay (physics keeps running underneath!)
    if (options.dragOverActive) {
      this.renderDragOverlay(ctx, w, h, activePack);
    }

    // In-canvas minimal HUD progress bar at very top edge
    this.renderProgressHairline(ctx, state, activePack, w);

    ctx.restore();
  }

  private resetEffectTrackers(state: SimulationState): void {
    this.particles.reset();
    this.heroGhosts.length = 0;
    this.prevPlatformRecoil.clear();
    this.prevCollectedIds.clear();
    this.prevCheckpointIds.clear();

    this.prevGrounded = state.hero.grounded;
    this.prevVy = state.hero.vy;
    this.prevJumpsCount = state.hero.jumpsCount;
    this.prevHitsCount = state.hero.hitsCount;
    this.prevSwapCount = state.swapCount;
    this.prevTransitionActive = false;
    this.prevGoalReached = state.goalReached;
    this.prevStrideBucket = Math.floor(state.hero.runPhase / Math.PI);
    this.steamAccumMs = 0;
    this.skidAccumMs = 0;
    this.ghostAccumMs = 0;
    this.goalFireworkAccumMs = 0;
    this.hazardAmbientAccumMs = 0;

    for (const c of state.collectibles) {
      if (c.collected) this.prevCollectedIds.add(c.id);
    }
    for (const cp of state.checkpoints) {
      if (cp.activated) this.prevCheckpointIds.add(cp.id);
    }
    for (const p of state.platformStates) {
      this.prevPlatformRecoil.set(p.id, p.recoilMs);
    }
  }

  private syncEffectsFromState(
    state: SimulationState,
    pack: StylePack,
    transition: TransitionState,
  ): void {
    const elapsedMs = state.elapsedMs;
    if (
      this.lastSyncElapsedMs < 0 ||
      elapsedMs < this.lastSyncElapsedMs - 1 ||
      elapsedMs - this.lastSyncElapsedMs > 1200
    ) {
      this.lastSyncElapsedMs = elapsedMs;
      this.particles.stepTo(elapsedMs);
      this.resetEffectTrackers(state);
      return;
    }

    const dtSec = this.particles.stepTo(elapsedMs);
    const dtMs = dtSec * 1000;
    this.lastSyncElapsedMs = elapsedMs;

    if (dtMs <= 0.001) {
      return;
    }

    const hero = state.hero;
    const palette = pack.manifest.palette;
    const footX = hero.x + hero.w * 0.5;
    const footY = hero.y + hero.h;
    const centerX = footX;
    const centerY = hero.y + hero.h * 0.5;

    // 1. Bounce pad launch rings & upward sparks (check first so bounce doesn't also fire jump dust)
    let bouncedThisFrame = false;
    for (const plat of state.platformStates) {
      const prevRecoil = this.prevPlatformRecoil.get(plat.id) ?? 0;
      if (plat.def.kind === 'bounce' && plat.recoilMs > prevRecoil + 40) {
        this.particles.emitBounceLaunch(plat.x + plat.def.w * 0.5, plat.y + 4, palette);
        bouncedThisFrame = true;
      }
      this.prevPlatformRecoil.set(plat.id, plat.recoilMs);
    }

    // 2. Jump takeoff dust burst
    if (hero.jumpsCount > this.prevJumpsCount && !bouncedThisFrame) {
      this.particles.emitJumpTakeoff(footX, footY, palette);
    }

    // 3. Landing dust cloud
    if (hero.grounded && !this.prevGrounded && (hero.landingImpact > 0.12 || this.prevVy > 110)) {
      const intensity = Math.max(hero.landingImpact, Math.min(1.2, this.prevVy / 680));
      this.particles.emitLanding(footX, footY, intensity, palette);
    }

    // 4. Footstep dust puffs synced to distance-locked stride zero-crossings
    const strideBucket = Math.floor(hero.runPhase / Math.PI);
    if (hero.grounded && Math.abs(hero.vx) > 75 && strideBucket !== this.prevStrideBucket) {
      this.particles.emitFootstep(footX - hero.facing * 6, footY, hero.vx, palette);
    }
    this.prevStrideBucket = strideBucket;

    // 5. Direction-change skid dust & sparks
    if (hero.skidActive && hero.grounded) {
      this.skidAccumMs += dtMs;
      if (this.skidAccumMs >= 42) {
        this.skidAccumMs = 0;
        this.particles.emitSkid(footX, footY, hero.vx, palette);
      }
    } else {
      this.skidAccumMs = 42;
    }

    // 6. Collectible pickups
    for (const col of state.collectibles) {
      if (col.collected && !this.prevCollectedIds.has(col.id)) {
        this.prevCollectedIds.add(col.id);
        this.particles.emitCollectiblePickup(col.x, col.y, state.comboCount, palette);
      }
    }

    // 7. Checkpoint activations
    for (const cp of state.checkpoints) {
      if (cp.activated && !this.prevCheckpointIds.has(cp.id)) {
        this.prevCheckpointIds.add(cp.id);
        this.particles.emitCheckpointBurst(cp.x, cp.y, palette);
      }
    }

    // 8. Style-swap radial confetti wave
    const swapTriggered =
      (transition.active && !this.prevTransitionActive) || state.swapCount > this.prevSwapCount;
    if (swapTriggered) {
      this.particles.emitStyleSwapWave(centerX, centerY, palette);
    }

    // 9. Hazard bonk impact stars
    if (hero.hitsCount > this.prevHitsCount) {
      this.particles.emitHazardBonk(centerX, centerY, palette);
    }

    // 10. Goal celebration fireworks & confetti fountain
    if (state.goalReached) {
      const gx = state.level.goal.x + state.level.goal.w * 0.5;
      const gy = state.level.goal.y + state.level.goal.h * 0.3;
      if (!this.prevGoalReached) {
        this.particles.emitGoalFirework(gx, gy, palette, true);
        this.particles.emitGoalFirework(centerX, centerY - 12, palette, false);
        this.goalFireworkAccumMs = 0;
      } else {
        this.goalFireworkAccumMs += dtMs;
        if (this.goalFireworkAccumMs >= 260) {
          this.goalFireworkAccumMs = 0;
          const alt = Math.floor(state.goalReachElapsedMs / 260) % 2 === 0;
          this.particles.emitGoalFirework(
            alt ? gx : centerX,
            alt ? gy - 12 : centerY - 24,
            palette,
            false,
          );
        }
      }
    }

    // 11. Subtle ambient coffee mug steam wisps when idle or moving calmly
    if (!state.goalReached && hero.grounded && Math.abs(hero.vx) < 130) {
      this.steamAccumMs += dtMs;
      if (this.steamAccumMs >= 220) {
        this.steamAccumMs = 0;
        const rig = getHeroRig(pack.id, 'hero_idle');
        const rimWorldY = hero.y + hero.h - hero.h * rig.heightScale * (1 - rig.rimV) - 4;
        this.particles.emitMugSteam(centerX, rimWorldY, palette);
      }
    } else {
      this.steamAccumMs = 120;
    }

    // 12. Subtle ambient micro-sparks / steam on visible hazards (especially hazard_3 & comic bomb/zap)
    this.hazardAmbientAccumMs += dtMs;
    if (this.hazardAmbientAccumMs >= 165) {
      this.hazardAmbientAccumMs = 0;
      const camX = state.cameraX;
      for (const hz of state.hazards) {
        const sx = hz.x - camX;
        if (sx < -60 || sx > VIEWPORT_WIDTH + 60) continue;
        const hcx = hz.x + hz.def.w * 0.5;
        const hcy = hz.y + hz.def.h * 0.45;
        if (hz.def.sprite === 'hazard_3') {
          const isKettle = pack.id === 'delft-porcelain';
          this.particles.emitHazardMicroSpark(
            isKettle ? hcx + 12 : hcx,
            isKettle ? hz.y + 4 : hcy,
            isKettle ? 'steam' : 'spark',
            palette,
          );
        } else if (hz.def.sprite === 'hazard_2' && pack.id === 'comic-halftone') {
          // Comic ink-bomb sizzling fuse spark
          this.particles.emitHazardMicroSpark(hcx + 14, hz.y - 2, 'spark', palette);
        }
      }
    }

    // 13. Motion ghost / afterimage trail during bounce launches, mid-jump style swaps, & fast vaults
    for (let i = this.heroGhosts.length - 1; i >= 0; i--) {
      this.heroGhosts[i].ageMs += dtMs;
      if (this.heroGhosts[i].ageMs >= this.heroGhosts[i].lifeMs) {
        this.heroGhosts.splice(i, 1);
      }
    }

    const speedMag = Math.hypot(hero.vx, hero.vy);
    const wantsGhostTrail =
      hero.bounceSpinTimerMs > 0 ||
      (transition.active && !hero.grounded) ||
      (!hero.grounded && speedMag > 690);
    if (wantsGhostTrail) {
      this.ghostAccumMs += dtMs;
      if (this.ghostAccumMs >= 38) {
        this.ghostAccumMs = 0;
        this.heroGhosts.push({
          x: hero.x,
          y: hero.y,
          spriteId: !hero.grounded ? 'hero_jump' : 'hero_idle',
          facing: hero.facing,
          scaleX: hero.scaleX,
          scaleY: hero.scaleY,
          tiltRad: hero.tiltRad,
          bounceSpinRad: hero.bounceSpinRad,
          ageMs: 0,
          lifeMs: 175,
        });
        if (this.heroGhosts.length > 3) {
          this.heroGhosts.shift();
        }
      }
    } else {
      this.ghostAccumMs = 38;
    }

    this.prevGrounded = hero.grounded;
    this.prevVy = hero.vy;
    this.prevJumpsCount = hero.jumpsCount;
    this.prevHitsCount = hero.hitsCount;
    this.prevSwapCount = state.swapCount;
    this.prevTransitionActive = transition.active;
    this.prevGoalReached = state.goalReached;
  }

  private renderWorldForPack(
    ctx: CanvasRenderingContext2D,
    state: SimulationState,
    pack: StylePack,
    viewportW: number,
    viewportH: number,
    camX: number,
  ): void {
    // 1. Base surface + Parallax Backdrop Strip (100% genuine NB3 strip)
    this.renderBackdropStrip(ctx, pack.assets.backdropStrip, pack, camX, viewportW, viewportH);

    // 2. Optional Mid/Foreground Terrain Strip (100% genuine NB3 strip)
    if (pack.assets.terrainStrip) {
      this.renderTerrainStrip(ctx, pack.assets.terrainStrip, pack, camX, viewportW, viewportH);
    }

    const sheetImg = this.assets.getSpriteSheetImage(
      pack.assets.spriteSheet,
      pack.manifest.palette.stickerBorder,
      pack.manifest.stickerBorderPx,
    );

    const platforms: PlatformRuntime[] =
      state.platformStates && state.platformStates.length > 0
        ? state.platformStates
        : state.level.platforms.map((def) => ({
            id: def.id,
            def,
            x: def.x,
            y: def.y,
            prevX: def.x,
            prevY: def.y,
            vx: 0,
            vy: 0,
            recoilMs: 0,
            bounceProgress: 0,
            movePhase: 0,
          }));

    // 3a. Kinetic guide rails behind moving platforms
    for (const plat of platforms) {
      if (plat.def.kind === 'moving' && plat.def.move) {
        this.renderMovingPlatformTrack(ctx, plat, camX, viewportW, pack);
      }
    }

    // 3b. Platforms (solid, oneway, goal_pad, moving, bounce)
    for (const plat of platforms) {
      const sx = plat.x - camX;
      if (sx + plat.def.w < -80 || sx > viewportW + 80) continue;
      this.renderPlatformRuntime(ctx, plat, sx, pack, sheetImg, state.elapsedMs);
    }

    // 4. Mid-level Checkpoints (waving pennant beacons)
    if (state.checkpoints && state.checkpoints.length > 0) {
      for (const cp of state.checkpoints) {
        const cx = cp.x - camX;
        if (cx < -96 || cx > viewportW + 96) continue;
        this.renderCheckpoint(ctx, cp, cx, pack, state.elapsedMs);
      }
    }

    // 5. Collectibles (spinning golden diamond/star shards along jump arcs)
    if (state.collectibles && state.collectibles.length > 0) {
      for (const col of state.collectibles) {
        const cx = col.x - camX;
        if (cx < -64 || cx > viewportW + 64) continue;
        this.renderCollectible(ctx, col, cx, pack, state.elapsedMs);
      }
    }

    // 6. Goal Totem with rotating golden sunbeam halo behind genuine NB3 trophy
    const goal = state.level.goal;
    const gx = goal.x - camX;
    if (gx + goal.w >= -140 && gx <= viewportW + 140) {
      const bobY = Math.sin(state.elapsedMs * 0.0048) * 6;
      const gScale = pack.assets.spriteSheet.placeholder ? 1 : 1.5;
      const gw = goal.w * gScale;
      const gh = goal.h * gScale;
      const trophyCenterX = gx + goal.w * 0.5;
      const trophyCenterY = goal.y + goal.h * 0.45 + bobY;

      this.renderGoalSunbeamHalo(ctx, trophyCenterX, trophyCenterY, pack, state.elapsedMs, state.goalReached);

      const victoryPulse = state.goalReached
        ? 1 + Math.sin(state.goalReachElapsedMs * 0.012) * 0.07
        : 1;
      ctx.save();
      ctx.translate(trophyCenterX, goal.y + goal.h);
      ctx.scale(victoryPulse, victoryPulse);
      this.renderSpriteBox(
        ctx,
        'goal_totem',
        -gw * 0.5,
        -gh + bobY + (gScale > 1 ? 8 : 0),
        gw,
        gh,
        pack,
        sheetImg,
        'GOAL',
        pack.manifest.palette.accent,
      );
      ctx.restore();
    }

    // 7. Living Hazards (each hazard type animated distinctly using its real NB3 cutout!)
    for (const hz of state.hazards) {
      const hx = hz.x - camX;
      if (hx + hz.def.w < -110 || hx > viewportW + 110) continue;
      this.renderAnimatedHazard(ctx, hz, hx, camX, pack, sheetImg, state.elapsedMs);
    }

    // 8. Hero motion afterimage ghosts (faded real NB3 cutouts during bounce launch / swap!)
    if (this.heroGhosts.length > 0 && sheetImg && !pack.assets.spriteSheet.placeholder) {
      this.renderHeroGhosts(ctx, state, camX, pack, sheetImg);
    }

    // 9. Hero (100% genuine NB3 pixels with per-style anatomical articulation, skid, bounce flip, victory dance)
    this.renderHero(ctx, state, camX, pack, sheetImg);
  }

  private renderMovingPlatformTrack(
    ctx: CanvasRenderingContext2D,
    plat: PlatformRuntime,
    camX: number,
    viewportW: number,
    pack: StylePack,
  ): void {
    const move = plat.def.move;
    if (!move) return;

    const halfW = plat.def.w * 0.5;
    const halfH = plat.def.h * 0.5;
    let x1 = plat.def.x + halfW - camX;
    let y1 = plat.def.y + halfH;
    let x2 = x1;
    let y2 = y1;

    if (move.axis === 'x') {
      x1 -= move.range;
      x2 += move.range;
    } else {
      y1 -= move.range;
      y2 += move.range;
    }

    if (Math.max(x1, x2) < -60 || Math.min(x1, x2) > viewportW + 60) return;

    ctx.save();
    // Subtle dark backing rail so dashed kinetic line reads on bright paper & dark comic skies alike
    ctx.strokeStyle = 'rgba(15, 23, 42, 0.28)';
    ctx.lineWidth = 4;
    ctx.setLineDash([8, 8]);
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();

    ctx.strokeStyle = hexWithAlpha(pack.manifest.palette.accent, 0.78);
    ctx.lineWidth = 2;
    ctx.setLineDash([8, 8]);
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();

    // Circular end-cap anchor pins
    ctx.setLineDash([]);
    for (const [ex, ey] of [
      [x1, y1],
      [x2, y2],
    ]) {
      ctx.fillStyle = 'rgba(15, 23, 42, 0.55)';
      ctx.beginPath();
      ctx.arc(ex, ey, 5.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = pack.manifest.palette.accent;
      ctx.beginPath();
      ctx.arc(ex, ey, 3.2, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  private renderPlatformRuntime(
    ctx: CanvasRenderingContext2D,
    plat: PlatformRuntime,
    sx: number,
    pack: StylePack,
    sheetImg: HTMLImageElement | HTMLCanvasElement | null,
    elapsedMs: number,
  ): void {
    const kind: PlatformKind = plat.def.kind ?? 'solid';
    const w = plat.def.w;
    const h = plat.def.h;
    const y = plat.y;

    if (kind === 'bounce') {
      // Elastic spring compression + upward rebound anchored at pad bottom
      let scaleY = 1;
      let scaleX = 1;
      if (plat.recoilMs > 0) {
        const progress = Math.max(0, Math.min(1, 1 - plat.recoilMs / 320));
        // Damped spring wave: compresses downward on contact, then rebounds tall and settles
        const wave = -Math.sin(progress * Math.PI * 3) * (1 - progress);
        scaleY = 1 + wave * 0.34;
        scaleX = 1 - wave * 0.15;
      } else {
        // Gentle inviting idle spring breath
        const idle = Math.sin(elapsedMs * 0.0065) * 0.03;
        scaleY = 1 + idle;
        scaleX = 1 - idle * 0.5;
      }

      const cx = sx + w * 0.5;
      const bottomY = y + h;

      ctx.save();
      ctx.translate(cx, bottomY);
      ctx.scale(scaleX, scaleY);

      // Soft luminous spring aura around bounce pad
      const glowPulse = 0.55 + Math.sin(elapsedMs * 0.009) * 0.25 + (plat.recoilMs > 0 ? 0.3 : 0);
      const auraGrad = ctx.createRadialGradient(0, -h * 0.7, 6, 0, -h * 0.7, w * 0.65);
      auraGrad.addColorStop(0, hexWithAlpha('#FBBF24', Math.min(0.65, glowPulse * 0.45)));
      auraGrad.addColorStop(1, 'rgba(251, 191, 36, 0)');
      ctx.fillStyle = auraGrad;
      ctx.fillRect(-w * 0.65, -h * 2.1, w * 1.3, h * 2.2);

      // Genuine NB3 platform tile underneath
      this.renderPlatformTile(ctx, -w * 0.5, -h, w, h, kind, pack, sheetImg);

      // Glowing tactile spring-pad top bumper rim
      ctx.fillStyle = '#F59E0B';
      ctx.fillRect(-w * 0.48, -h - 2, w * 0.96, 6);
      ctx.fillStyle = '#FEF08A';
      ctx.fillRect(-w * 0.44, -h - 1, w * 0.88, 2.5);

      // Rising animated spring-chevron energy pips above the pad
      const chevronCount = Math.max(2, Math.min(4, Math.floor(w / 40)));
      const phase = (elapsedMs * 0.0045) % 1;
      for (let i = 0; i < chevronCount; i++) {
        const px = -w * 0.34 + (chevronCount > 1 ? (i / (chevronCount - 1)) * w * 0.68 : w * 0.34);
        for (let layer = 0; layer < 2; layer++) {
          const lp = (phase + layer * 0.5) % 1;
          const cy = -h - 5 - lp * 16;
          const alpha = Math.sin(lp * Math.PI) * (plat.recoilMs > 0 ? 0.95 : 0.75);
          ctx.strokeStyle = layer === 0 ? hexWithAlpha('#FDE047', alpha) : hexWithAlpha(pack.manifest.palette.accent, alpha);
          ctx.lineWidth = 2.4;
          ctx.lineCap = 'round';
          ctx.lineJoin = 'round';
          ctx.beginPath();
          ctx.moveTo(px - 6, cy + 4);
          ctx.lineTo(px, cy - 2);
          ctx.lineTo(px + 6, cy + 4);
          ctx.stroke();
        }
      }
      ctx.restore();
      return;
    }

    // Standard, oneway, goal_pad, or moving platform
    if (kind === 'oneway' || kind === 'moving') {
      // Soft drop shadow lip underneath floating ledges so jump-through depth pops
      ctx.save();
      ctx.fillStyle = 'rgba(15, 23, 42, 0.22)';
      ctx.fillRect(sx + 4, y + h - 2, w - 8, 6);
      ctx.restore();
    }

    this.renderPlatformTile(ctx, sx, y, w, h, kind, pack, sheetImg);

    // Moving platform glowing directional pips underneath the NB3 tile
    if (kind === 'moving') {
      const cx = sx + w * 0.5;
      const py = y + h + 5;
      const movingHoriz = (plat.def.move?.axis ?? 'x') === 'x';
      const dir = movingHoriz ? Math.sign(plat.vx || 1) : Math.sign(plat.vy || 1);
      const pulse = 0.65 + Math.sin(elapsedMs * 0.01) * 0.35;

      ctx.save();
      // Sleek underside glowing rail bar
      ctx.fillStyle = hexWithAlpha(pack.manifest.palette.ink, 0.7);
      ctx.fillRect(sx + 10, y + h - 4, w - 20, 4);
      ctx.fillStyle = hexWithAlpha(pack.manifest.palette.accent, 0.85 * pulse);
      ctx.fillRect(sx + 14, y + h - 3, w - 28, 2);

      // 3 glowing directional pips showing live motion direction
      for (let i = -1; i <= 1; i++) {
        const pipX = cx + i * 16;
        const pipAlpha = 0.45 + 0.55 * Math.sin(elapsedMs * 0.008 - i * dir * 0.9);
        ctx.fillStyle = hexWithAlpha('#FDE047', Math.max(0.25, pipAlpha));
        ctx.beginPath();
        if (movingHoriz) {
          ctx.moveTo(pipX + dir * 4, py);
          ctx.lineTo(pipX - dir * 3, py - 3.2);
          ctx.lineTo(pipX - dir * 3, py + 3.2);
        } else {
          ctx.moveTo(pipX, py + dir * 4);
          ctx.lineTo(pipX - 3.5, py - dir * 2.5);
          ctx.lineTo(pipX + 3.5, py - dir * 2.5);
        }
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();
    }
  }

  private renderPlatformTile(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    w: number,
    h: number,
    kind: PlatformKind,
    pack: StylePack,
    sheetImg: HTMLImageElement | HTMLCanvasElement | null,
  ): void {
    const region = pack.assets.spriteSheet.regions.platform_tile;
    if (sheetImg && !pack.assets.spriteSheet.placeholder && region) {
      const rect = this.assets.getSpriteContentRect(sheetImg, region);
      // Trim tiny 3px left/right outer cream margin when tiling so tiles butt cleanly with zero gaps
      const trimX = Math.min(4, Math.floor(rect.sw * 0.03));
      const sx = rect.sx + trimX;
      const sy = rect.sy;
      const sw = Math.max(8, rect.sw - trimX * 2);
      const sh = Math.max(8, rect.sh);

      // Preserve aspect ratio cleanly scaled to ledge height
      const tileH = h <= 46 ? h : Math.min(76, Math.max(44, h * 0.5));
      const tileW = Math.max(40, Math.round(tileH * (sw / sh)));

      ctx.save();
      ctx.beginPath();
      ctx.rect(x, y, w, h);
      ctx.clip();
      for (let ty = y; ty < y + h; ty += tileH - 1) {
        for (let tx = x; tx < x + w; tx += tileW - 1) {
          ctx.drawImage(sheetImg, sx, sy, sw, sh, tx, ty, tileW, tileH);
        }
      }
      ctx.restore();
      return;
    }

    // Flat neutral placeholder tile with crisp text label & subtle palette edge rule
    ctx.save();
    ctx.fillStyle =
      kind === 'goal_pad'
        ? '#D6D3D1'
        : kind === 'bounce'
          ? '#FEF3C7'
          : kind === 'moving'
            ? '#DBEAFE'
            : '#CBD5E1';
    ctx.fillRect(x, y, w, h);

    ctx.fillStyle =
      kind === 'goal_pad' || kind === 'bounce'
        ? pack.manifest.palette.accent
        : pack.manifest.palette.primary;
    ctx.fillRect(x, y, w, kind === 'oneway' ? 6 : 8);

    ctx.strokeStyle = '#64748B';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(x + 0.75, y + 0.75, w - 1.5, h - 1.5);

    ctx.fillStyle = '#334155';
    ctx.font = '700 10px ui-monospace, SFMono-Regular, Menlo, monospace';
    const label =
      kind === 'goal_pad'
        ? `GOAL PAD · ${pack.id}`
        : kind === 'bounce'
          ? 'BOUNCE PAD'
          : kind === 'moving'
            ? 'MOVING TILE'
            : kind === 'oneway'
              ? 'ONE-WAY TILE'
              : 'PLATFORM TILE';
    if (w >= 90 && h >= 24) {
      ctx.fillText(label, x + 10, y + 22);
    }
    ctx.restore();
  }

  private renderCollectible(
    ctx: CanvasRenderingContext2D,
    col: CollectibleRuntime,
    screenX: number,
    pack: StylePack,
    elapsedMs: number,
  ): void {
    // Brief luminous pickup ring flash right after collection
    if (col.collected) {
      if (col.collectedAtMs !== null) {
        const age = elapsedMs - col.collectedAtMs;
        if (age >= 0 && age < 380) {
          const t = age / 380;
          const ease = 1 - Math.pow(1 - t, 3);
          ctx.save();
          ctx.globalAlpha = (1 - t) * 0.9;
          ctx.strokeStyle = '#FDE047';
          ctx.lineWidth = 2.6 * (1 - t) + 0.6;
          ctx.beginPath();
          ctx.arc(screenX, col.y - ease * 16, 8 + ease * 26, 0, Math.PI * 2);
          ctx.stroke();
          ctx.restore();
        }
      }
      return;
    }

    const bobY = Math.sin(col.bobPhase) * 5.5;
    const spinWidth = 0.42 + Math.abs(Math.cos(col.bobPhase * 1.15)) * 0.58;
    const cy = col.y + bobY;
    const kind = col.def.kind ?? 'star';
    const pulse = 0.85 + Math.sin(col.bobPhase * 2.1) * 0.15;

    ctx.save();
    ctx.translate(screenX, cy);

    // 1) Soft radiant golden glow halo
    const halo = ctx.createRadialGradient(0, 0, 2, 0, 0, 22 * pulse);
    halo.addColorStop(0, 'rgba(254, 240, 138, 0.72)');
    halo.addColorStop(0.55, hexWithAlpha(pack.manifest.palette.secondary, 0.3));
    halo.addColorStop(1, 'rgba(251, 191, 36, 0)');
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(0, 0, 22 * pulse, 0, Math.PI * 2);
    ctx.fill();

    // 2) Crisp spinning faceted golden star / diamond shard / espresso emblem
    ctx.scale(spinWidth, 1);
    const outerR = kind === 'shard' ? 12.5 : 11.5;

    if (kind === 'bean') {
      // Faceted golden espresso token with gleaming center crease
      const beanGrad = ctx.createLinearGradient(0, -outerR, 0, outerR);
      beanGrad.addColorStop(0, '#FEF08A');
      beanGrad.addColorStop(0.5, '#F59E0B');
      beanGrad.addColorStop(1, '#B45309');
      ctx.fillStyle = beanGrad;
      ctx.beginPath();
      ctx.ellipse(0, 0, outerR * 0.72, outerR * 0.96, -0.22, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = pack.manifest.palette.ink;
      ctx.lineWidth = 1.6;
      ctx.stroke();

      ctx.strokeStyle = '#FEF9C3';
      ctx.lineWidth = 1.6;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(1.5, -outerR * 0.56);
      ctx.quadraticCurveTo(-2.5, 0, 1.5, outerR * 0.56);
      ctx.stroke();
    } else {
      ctx.beginPath();
      if (kind === 'shard') {
        // Faceted diamond shard
        ctx.moveTo(0, -outerR);
        ctx.lineTo(outerR * 0.78, 0);
        ctx.lineTo(0, outerR);
        ctx.lineTo(-outerR * 0.78, 0);
        ctx.closePath();
      } else {
        // Crisp 4-point espresso star shard
        const innerR = outerR * 0.42;
        for (let i = 0; i < 8; i++) {
          const r = i % 2 === 0 ? outerR : innerR;
          const a = (i * Math.PI) / 4 - Math.PI * 0.5;
          const px = Math.cos(a) * r;
          const py = Math.sin(a) * r;
          if (i === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.closePath();
      }

      const gemGrad = ctx.createLinearGradient(0, -outerR, 0, outerR);
      gemGrad.addColorStop(0, '#FEF9C3');
      gemGrad.addColorStop(0.45, '#FACC15');
      gemGrad.addColorStop(1, '#D97706');
      ctx.fillStyle = gemGrad;
      ctx.fill();

      ctx.strokeStyle = pack.manifest.palette.ink;
      ctx.lineWidth = 1.6;
      ctx.stroke();

      // Inner bright specular facet highlight
      ctx.fillStyle = 'rgba(255, 255, 255, 0.85)';
      ctx.beginPath();
      ctx.moveTo(0, -outerR * 0.58);
      ctx.lineTo(outerR * 0.28, -outerR * 0.08);
      ctx.lineTo(0, outerR * 0.14);
      ctx.lineTo(-outerR * 0.28, -outerR * 0.08);
      ctx.closePath();
      ctx.fill();
    }

    ctx.restore();

    // 3) Orbiting tiny glint sparkle (< 4px)
    const glintA = col.bobPhase * 1.8;
    const gx = screenX + Math.cos(glintA) * 12;
    const gy = cy + Math.sin(glintA) * 8;
    const glintAlpha = Math.max(0, Math.sin(col.bobPhase * 3.1));
    if (glintAlpha > 0.2) {
      drawMicroGlint(ctx, gx, gy, 3.6 * glintAlpha, '#FFFFFF', glintAlpha * 0.92);
    }
  }

  private renderCheckpoint(
    ctx: CanvasRenderingContext2D,
    cp: CheckpointRuntime,
    screenX: number,
    pack: StylePack,
    elapsedMs: number,
  ): void {
    const baseY = cp.y;
    const poleH = 66;
    const topY = baseY - poleH;
    const active = cp.activated;
    const bloomAge = active && cp.activatedAtMs !== null ? elapsedMs - cp.activatedAtMs : 9999;
    const bloomT = bloomAge >= 0 && bloomAge < 650 ? 1 - bloomAge / 650 : 0;

    ctx.save();

    // Activation vertical shimmer pillar & expanding halo bloom
    if (bloomT > 0) {
      const beamGrad = ctx.createLinearGradient(screenX, topY - 40, screenX, baseY);
      beamGrad.addColorStop(0, 'rgba(52, 211, 153, 0)');
      beamGrad.addColorStop(0.5, hexWithAlpha('#34D399', bloomT * 0.42));
      beamGrad.addColorStop(1, hexWithAlpha('#FDE047', bloomT * 0.25));
      ctx.fillStyle = beamGrad;
      ctx.fillRect(screenX - 18 * (1 + (1 - bloomT)), topY - 40, 36 * (1 + (1 - bloomT)), poleH + 40);
    }

    // Active ambient beacon glow at finial
    if (active) {
      const glowR = 20 + Math.sin(cp.wavePhase * 1.4) * 4 + bloomT * 18;
      const halo = ctx.createRadialGradient(screenX, topY, 2, screenX, topY, glowR);
      halo.addColorStop(0, 'rgba(253, 224, 71, 0.85)');
      halo.addColorStop(0.5, 'rgba(52, 211, 153, 0.35)');
      halo.addColorStop(1, 'rgba(52, 211, 153, 0)');
      ctx.fillStyle = halo;
      ctx.beginPath();
      ctx.arc(screenX, topY, glowR, 0, Math.PI * 2);
      ctx.fill();
    }

    // Base plinth
    ctx.fillStyle = pack.manifest.palette.ink;
    ctx.fillRect(screenX - 10, baseY - 6, 20, 6);
    ctx.fillStyle = active ? '#34D399' : '#94A3B8';
    ctx.fillRect(screenX - 7, baseY - 4, 14, 2.5);

    // Beacon mast pole
    ctx.strokeStyle = pack.manifest.palette.ink;
    ctx.lineWidth = 4.5;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(screenX, baseY - 4);
    ctx.lineTo(screenX, topY);
    ctx.stroke();

    ctx.strokeStyle = active ? '#FDE68A' : '#E2E8F0';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(screenX, baseY - 4);
    ctx.lineTo(screenX, topY);
    ctx.stroke();

    // Waving pennant flag (ripples smoothly with cp.wavePhase)
    const flagLen = 32;
    const flagH = 19;
    const wave1 = Math.sin(cp.wavePhase * (active ? 2.4 : 1.1)) * (active ? 4.2 : 1.8);
    const wave2 = Math.cos(cp.wavePhase * (active ? 2.4 : 1.1) - 1.1) * (active ? 5.2 : 2.2);

    ctx.beginPath();
    ctx.moveTo(screenX + 1, topY + 4);
    ctx.quadraticCurveTo(screenX + flagLen * 0.5, topY + 2 + wave1, screenX + flagLen, topY + flagH * 0.5 + wave2);
    ctx.quadraticCurveTo(screenX + flagLen * 0.5, topY + flagH + wave1 * 0.8, screenX + 1, topY + flagH + 3);
    ctx.closePath();

    ctx.fillStyle = active ? pack.manifest.palette.accent : 'rgba(148, 163, 184, 0.85)';
    ctx.fill();
    ctx.strokeStyle = pack.manifest.palette.ink;
    ctx.lineWidth = 1.6;
    ctx.stroke();

    // Tiny star highlight on active pennant
    if (active) {
      drawMicroGlint(ctx, screenX + 13, topY + 13 + wave1 * 0.4, 4.2, '#FEF08A', 0.95);
    }

    // Finial beacon orb
    ctx.fillStyle = active ? '#34D399' : '#CBD5E1';
    ctx.beginPath();
    ctx.arc(screenX, topY, 4.8, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = pack.manifest.palette.ink;
    ctx.lineWidth = 1.4;
    ctx.stroke();

    ctx.restore();
  }

  private renderGoalSunbeamHalo(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    pack: StylePack,
    elapsedMs: number,
    goalReached: boolean,
  ): void {
    const rayCount = 10;
    const rot = elapsedMs * (goalReached ? 0.0022 : 0.0009);
    const outerR = (goalReached ? 128 : 88) + Math.sin(elapsedMs * 0.005) * 8;
    const innerR = 14;
    const alpha = goalReached ? 0.42 : 0.24;

    ctx.save();
    ctx.translate(cx, cy);

    // Soft central golden radiance
    const core = ctx.createRadialGradient(0, 0, 8, 0, 0, outerR * 0.95);
    core.addColorStop(0, hexWithAlpha('#FEF08A', goalReached ? 0.65 : 0.42));
    core.addColorStop(0.55, hexWithAlpha(pack.manifest.palette.secondary, alpha * 0.7));
    core.addColorStop(1, 'rgba(251, 191, 36, 0)');
    ctx.fillStyle = core;
    ctx.beginPath();
    ctx.arc(0, 0, outerR * 0.95, 0, Math.PI * 2);
    ctx.fill();

    // Rotating golden sunbeams
    ctx.rotate(rot);
    for (let i = 0; i < rayCount; i++) {
      const a0 = (i / rayCount) * Math.PI * 2;
      const spread = (Math.PI / rayCount) * 0.46;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a0 - spread * 0.4) * innerR, Math.sin(a0 - spread * 0.4) * innerR);
      ctx.lineTo(Math.cos(a0 - spread) * outerR, Math.sin(a0 - spread) * outerR);
      ctx.lineTo(Math.cos(a0 + spread) * outerR, Math.sin(a0 + spread) * outerR);
      ctx.lineTo(Math.cos(a0 + spread * 0.4) * innerR, Math.sin(a0 + spread * 0.4) * innerR);
      ctx.closePath();
      ctx.fillStyle = i % 2 === 0 ? hexWithAlpha('#FDE047', alpha) : hexWithAlpha(pack.manifest.palette.accent, alpha * 0.55);
      ctx.fill();
    }
    ctx.restore();
  }

  private renderAnimatedHazard(
    ctx: CanvasRenderingContext2D,
    hz: HazardRuntime,
    screenX: number,
    camX: number,
    pack: StylePack,
    sheetImg: HTMLImageElement | HTMLCanvasElement | null,
    elapsedMs: number,
  ): void {
    const w = hz.def.w;
    const h = hz.def.h;
    const sprite = hz.def.sprite;

    // Subtle dotted orbit guide ring for orbiting hazards so players can anticipate trajectory
    if (hz.def.patrol?.axis === 'orbit') {
      const ocx = hz.def.x + w * 0.5 - camX;
      const ocy = hz.def.y + h * 0.5;
      const rx = hz.def.patrol.range;
      const ry = hz.def.patrol.rangeY ?? rx * 0.55;
      ctx.save();
      ctx.strokeStyle = hexWithAlpha(pack.manifest.palette.accent, 0.24);
      ctx.lineWidth = 1.5;
      ctx.setLineDash([4, 6]);
      ctx.beginPath();
      if (hz.def.patrol.figure8) {
        for (let i = 0; i <= 32; i++) {
          const a = (i / 32) * Math.PI * 2;
          const px = ocx + Math.sin(a) * rx;
          const py = ocy + Math.sin(a * 2) * ry;
          if (i === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
      } else {
        ctx.ellipse(ocx, ocy, rx, ry, 0, 0, Math.PI * 2);
      }
      ctx.stroke();
      ctx.restore();
    }

    const hScale = pack.assets.spriteSheet.placeholder ? 1 : 1.48;
    const drawW = w * hScale;
    const drawH = h * hScale;
    const cx = screenX + w * 0.5;
    const cy = hz.y + h * 0.5;

    ctx.save();

    if (sprite === 'hazard_1') {
      // Rolling spin synced to horizontal patrol velocity + lively hop bounce!
      const hopPhase = Math.abs(Math.sin(hz.bobPhase * 1.45));
      const hopY = -hopPhase * 7.5;
      const squashX = 1 + (1 - hopPhase) * 0.08;
      const squashY = 1 - (1 - hopPhase) * 0.08;

      // Ground contact shadow beneath bounding hazard
      ctx.fillStyle = 'rgba(15, 23, 42, 0.22)';
      ctx.beginPath();
      ctx.ellipse(cx, hz.y + h + 1, w * 0.44 * (1 - hopPhase * 0.25), 4.5, 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.translate(cx, cy + hopY);
      ctx.scale(squashX, squashY);
      // Use true velocity-synced roll spin (gentle energetic rock for elongated desk pencil)
      const angle =
        pack.id === 'desk-platformer'
          ? Math.sin(hz.bobPhase * 2.0) * 0.26
          : hz.spinRad;
      ctx.rotate(angle);
      this.renderSpriteBox(
        ctx,
        sprite,
        -drawW * 0.5,
        -drawH * 0.5,
        drawW,
        drawH,
        pack,
        sheetImg,
        'HAZARD 1',
        pack.manifest.palette.accent,
      );
    } else if (sprite === 'hazard_2') {
      // Rhythmic elastic squash-stretch pulse anchored at base + periodic crisp glint flash!
      const pulse = Math.sin(hz.bobPhase * 1.85);
      const sx = 1 + pulse * 0.11;
      const sy = 1 - pulse * 0.12;
      const rock = Math.cos(hz.bobPhase * 1.85) * 0.065;

      ctx.translate(cx, hz.y + h);
      ctx.rotate(rock);
      ctx.scale(sx, sy);
      this.renderSpriteBox(
        ctx,
        sprite,
        -drawW * 0.5,
        -drawH + (hScale > 1 ? 6 : 0),
        drawW,
        drawH,
        pack,
        sheetImg,
        'HAZARD 2',
        pack.manifest.palette.accent,
      );
      ctx.restore();

      // Periodic crisp specular glint star near upper crown
      const glintCycle = (elapsedMs * 0.0022 + (hz.def.patrol?.phase ?? 0)) % 1;
      if (glintCycle < 0.28) {
        const gAlpha = Math.sin((glintCycle / 0.28) * Math.PI);
        drawMicroGlint(
          ctx,
          cx + w * 0.22,
          hz.y + h * 0.14,
          5.2 * gAlpha,
          '#FEF9C3',
          gAlpha * 0.95,
        );
      }
      return;
    } else {
      // hazard_3: Floating hover bob + gentle sway/spin + subtle energy glow
      const hoverY = Math.sin(hz.bobPhase * 1.35) * 6.5;
      const sway =
        pack.id === 'comic-halftone'
          ? hz.bobPhase * 0.42 // Spiked comic star rotates ominously
          : Math.sin(hz.bobPhase * 0.95) * 0.095;

      // Soft pulsing hover aura beneath floating sentinel
      const auraR = w * 0.65 + Math.sin(hz.bobPhase * 2) * 3;
      const aura = ctx.createRadialGradient(cx, cy + hoverY, 4, cx, cy + hoverY, auraR);
      aura.addColorStop(0, hexWithAlpha(pack.manifest.palette.accent, 0.22));
      aura.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = aura;
      ctx.beginPath();
      ctx.arc(cx, cy + hoverY, auraR, 0, Math.PI * 2);
      ctx.fill();

      ctx.translate(cx, cy + hoverY);
      ctx.rotate(sway);
      this.renderSpriteBox(
        ctx,
        sprite,
        -drawW * 0.5,
        -drawH * 0.5,
        drawW,
        drawH,
        pack,
        sheetImg,
        'HAZARD 3',
        pack.manifest.palette.accent,
      );
    }

    ctx.restore();
  }

  private renderHeroGhosts(
    ctx: CanvasRenderingContext2D,
    state: SimulationState,
    camX: number,
    pack: StylePack,
    sheetImg: HTMLImageElement | HTMLCanvasElement,
  ): void {
    const hero = state.hero;
    for (const g of this.heroGhosts) {
      const t = Math.min(1, g.ageMs / Math.max(1, g.lifeMs));
      const alpha = (1 - t) * 0.28;
      if (alpha <= 0.02) continue;

      const region = pack.assets.spriteSheet.regions[g.spriteId];
      if (!region) continue;
      const rect = this.assets.getSpriteContentRect(sheetImg, region);
      const rig = getHeroRig(pack.id, g.spriteId);
      const drawH = hero.h * rig.heightScale;
      const drawW = drawH * (rect.sw / Math.max(1, rect.sh));

      const anchorX = g.x - camX + hero.w * 0.5;
      const anchorY = g.y + hero.h;

      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.translate(anchorX, anchorY);
      if (Math.abs(g.bounceSpinRad) > 0.01) {
        const spinPivotY = -hero.h * 0.55;
        ctx.translate(0, spinPivotY);
        ctx.rotate(g.bounceSpinRad);
        ctx.translate(0, -spinPivotY);
      }
      ctx.rotate(g.tiltRad);
      ctx.scale(g.facing * g.scaleX, g.scaleY);
      ctx.drawImage(
        sheetImg,
        rect.sx,
        rect.sy,
        rect.sw,
        rect.sh,
        -drawW * 0.5,
        -drawH + rig.footPadY,
        drawW,
        drawH,
      );
      ctx.restore();
    }
  }

  private renderHero(
    ctx: CanvasRenderingContext2D,
    state: SimulationState,
    camX: number,
    pack: StylePack,
    sheetImg: HTMLImageElement | HTMLCanvasElement | null,
  ): void {
    const hero = state.hero;
    const hx = hero.x - camX;
    const blinkSkip =
      hero.invulnTimerMs > 0 && Math.floor(hero.invulnTimerMs / 65) % 2 === 0;
    if (blinkSkip) return;

    const anchorX = hx + hero.w * 0.5;
    const victoryHopY = state.goalReached
      ? -Math.abs(Math.sin(hero.victoryBouncePhase)) * 22
      : 0;
    const anchorY = hero.y + hero.h + victoryHopY;

    // Soft contact shadow directly under hero feet
    ctx.save();
    ctx.fillStyle = 'rgba(15, 23, 42, 0.24)';
    ctx.beginPath();
    const shadowScale = state.goalReached
      ? Math.max(0.55, 1 + victoryHopY / 42)
      : hero.grounded
        ? 1
        : Math.max(0.42, 1 - hero.airTimeMs / 650);
    ctx.ellipse(
      anchorX,
      hero.y + hero.h + 2,
      hero.w * 0.52 * shadowScale,
      6 * shadowScale,
      0,
      0,
      Math.PI * 2,
    );
    ctx.fill();
    ctx.restore();

    const speedRatio = Math.min(
      1,
      Math.abs(hero.vx) / Math.max(120, pack.physics.moveSpeed),
    );
    const isRunning = hero.grounded && !state.goalReached && !hero.skidActive && speedRatio > 0.1;
    // Distance-locked stride phase from SimulationState prevents ice-skating
    const runPhase = hero.runPhase;
    const strideSin = Math.sin(runPhase);
    const strideCos = Math.cos(runPhase);

    // Snappy 2-pose alternation between genuine NB3 hero_idle & hero_jump
    const victoryAirPose = state.goalReached && Math.abs(Math.sin(hero.victoryBouncePhase)) > 0.42;
    const spriteId: SpriteId = !hero.grounded || victoryAirPose
      ? 'hero_jump'
      : isRunning && strideSin > 0.16
        ? 'hero_jump'
        : 'hero_idle';

    // Celebratory victory tilt + subtle skid/landing impact squash accent
    // (physics.ts already applies primary skid lean into hero.tiltRad)
    const victoryTilt = state.goalReached ? Math.sin(hero.victoryBouncePhase) * 0.14 : 0;
    const impactScaleX = 1 + hero.landingImpact * 0.08 + (hero.skidActive ? 0.06 : 0);
    const impactScaleY = 1 - hero.landingImpact * 0.07 - (hero.skidActive ? 0.05 : 0);

    ctx.save();
    ctx.translate(anchorX, anchorY);

    // Fun celebratory mid-air somersault/spin off bounce pads (pivoted cleanly around torso center!)
    if (Math.abs(hero.bounceSpinRad) > 0.01) {
      const spinPivotY = -hero.h * 0.55;
      ctx.translate(0, spinPivotY);
      ctx.rotate(hero.bounceSpinRad);
      ctx.translate(0, -spinPivotY);
    }

    ctx.rotate(hero.tiltRad + victoryTilt);
    ctx.scale(hero.facing * hero.scaleX * impactScaleX, hero.scaleY * impactScaleY);

    if (sheetImg && !pack.assets.spriteSheet.placeholder) {
      this.renderArticulatedHero(
        ctx,
        sheetImg,
        pack,
        spriteId,
        hero.h,
        hero.grounded && !victoryAirPose,
        hero.skidActive,
        state.goalReached,
        speedRatio,
        strideSin,
        strideCos,
        hero.victoryBouncePhase,
        state.elapsedMs,
      );
    } else {
      this.renderSpriteBox(
        ctx,
        spriteId,
        -hero.w * 0.5,
        -hero.h,
        hero.w,
        hero.h,
        pack,
        sheetImg,
        hero.grounded ? 'HERO IDLE' : 'HERO JUMP',
        pack.manifest.palette.primary,
      );
    }
    ctx.restore();
  }

  /**
   * Renders the real NB3 hero cutout with per-style calibrated anatomical articulation:
   * - Splits tightly-bounded NB3 sprite pixels into hip-sealed legs, upper crown/rim,
   *   torso, and (on arm/cape-bearing styles) shoulder-pivoted arms/cape.
   * - 100% genuine NB3 pixels — zero procedural limb shapes, zero cape/rim tears.
   */
  private renderArticulatedHero(
    ctx: CanvasRenderingContext2D,
    sheetImg: HTMLImageElement | HTMLCanvasElement,
    pack: StylePack,
    spriteId: SpriteId,
    heroH: number,
    grounded: boolean,
    skidActive: boolean,
    goalReached: boolean,
    speedRatio: number,
    strideSin: number,
    strideCos: number,
    victoryPhase: number,
    elapsedMs: number,
  ): void {
    const region = pack.assets.spriteSheet.regions[spriteId];
    if (!region) return;
    const rect = this.assets.getSpriteContentRect(sheetImg, region);
    const { sx, sy, sw, sh } = rect;
    const rig = getHeroRig(pack.id, spriteId);

    const targetH = heroH * rig.heightScale;
    const aspect = sw / Math.max(1, sh);
    const drawH = targetH;
    const drawW = targetH * aspect;
    const dx = -drawW * 0.5;
    const dy = -drawH + rig.footPadY;

    const breathe = Math.sin(elapsedMs * 0.0048);
    const airKick = Math.sin(elapsedMs * 0.022);
    const capeWind = Math.sin(elapsedMs * 0.015 + strideSin * 1.4);
    const isRunning = grounded && !skidActive && !goalReached && speedRatio > 0.1;

    // Double-beat running bounce + dynamic torso rock
    const bodyBobY = goalReached
      ? -Math.abs(Math.sin(victoryPhase * 2)) * 3.5
      : !grounded
        ? airKick * 2.2
        : skidActive
          ? 2.4
          : isRunning
            ? -Math.abs(strideSin) * 6.8 * speedRatio
            : breathe * 1.7;

    const bodyRockRad = goalReached
      ? Math.sin(victoryPhase * 1.5) * 0.08
      : !grounded
        ? airKick * 0.055
        : skidActive
          ? -0.07
          : isRunning
            ? strideSin * 0.085 * speedRatio
            : breathe * 0.026;

    // Legs (opposite-phase pendulum + foot lift + hip-sealed stride)
    const legAngleL = goalReached
      ? Math.sin(victoryPhase * 2) * 0.34
      : !grounded
        ? 0.24 + airKick * 0.28
        : skidActive
          ? -0.26
          : isRunning
            ? strideSin * 0.42 * speedRatio
            : 0;
    const legAngleR = goalReached
      ? -Math.sin(victoryPhase * 2) * 0.34
      : !grounded
        ? -0.24 - airKick * 0.28
        : skidActive
          ? -0.18
          : isRunning
            ? -strideSin * 0.42 * speedRatio
            : 0;
    const legLiftL = !grounded
      ? -Math.max(0, airKick) * 3.8
      : isRunning
        ? -Math.max(0, strideCos) * 5.2 * speedRatio
        : 0;
    const legLiftR = !grounded
      ? -Math.max(0, -airKick) * 3.8
      : isRunning
        ? -Math.max(0, -strideCos) * 5.2 * speedRatio
        : 0;
    const legShiftL = isRunning ? strideSin * 3.2 * speedRatio : 0;
    const legShiftR = isRunning ? -strideSin * 3.2 * speedRatio : 0;

    // Arms / cape flanks (contralateral pumping or lively cape flutter!)
    const armAngleL = rig.leftIsCape
      ? (!grounded
          ? 0.16 + capeWind * 0.16
          : isRunning
            ? 0.12 * speedRatio + capeWind * (0.14 * speedRatio + 0.04)
            : capeWind * 0.05)
      : goalReached
        ? -0.28 + Math.sin(victoryPhase * 2) * 0.22
        : !grounded
          ? -0.22 - airKick * 0.24
          : isRunning
            ? -strideSin * 0.32 * speedRatio
            : breathe * 0.09;

    const armAngleR = goalReached
      ? 0.32 - Math.sin(victoryPhase * 2) * 0.26
      : !grounded
        ? 0.26 + airKick * 0.25
        : skidActive
          ? -0.22
          : isRunning
            ? strideSin * 0.34 * speedRatio
            : -breathe * 0.1;

    const armLiftL = rig.leftIsCape
      ? capeWind * 1.4
      : !grounded
        ? -Math.max(0, -airKick) * 3.2
        : isRunning
          ? -Math.max(0, -strideCos) * 3.8 * speedRatio
          : breathe * 0.9;
    const armLiftR = !grounded
      ? -Math.max(0, airKick) * 3.6
      : isRunning
        ? -Math.max(0, strideCos) * 4.4 * speedRatio
        : -breathe * 1.0;

    const drawLimbSlice = (
      u0: number,
      v0: number,
      u1: number,
      v1: number,
      pivotU: number,
      pivotV: number,
      offsetX: number,
      offsetY: number,
      angleRad: number,
    ) => {
      if (u1 <= u0 || v1 <= v0) return;
      const subSx = sx + sw * u0;
      const subSy = sy + sh * v0;
      const subSw = Math.max(1, sw * (u1 - u0));
      const subSh = Math.max(1, sh * (v1 - v0));
      const subDx = dx + drawW * u0;
      const subDy = dy + drawH * v0;
      const subDw = drawW * (u1 - u0);
      const subDh = drawH * (v1 - v0);
      const px = dx + drawW * pivotU;
      const py = dy + drawH * pivotV;

      ctx.save();
      ctx.translate(px + offsetX, py + offsetY);
      ctx.rotate(angleRad);
      ctx.drawImage(
        sheetImg,
        subSx,
        subSy,
        subSw,
        subSh,
        subDx - px,
        subDy - py,
        subDw,
        subDh,
      );
      ctx.restore();
    };

    const { hipFrac, torsoBottomFrac, legMinU, legMaxU, legSplitFrac } = rig;
    const backPivotU = (legMinU + legSplitFrac) * 0.5;
    const frontPivotU = (legSplitFrac + legMaxU) * 0.5;

    // 1) Back leg (hip-sealed with +0.025 upward overlap into torso base)
    drawLimbSlice(
      legMinU,
      hipFrac - 0.02,
      legSplitFrac + 0.02,
      1,
      backPivotU,
      hipFrac + 0.01,
      legShiftL,
      legLiftL + bodyBobY * 0.92,
      legAngleL,
    );

    // 2) Front leg (hip-sealed with +0.025 upward overlap into torso base)
    drawLimbSlice(
      legSplitFrac - 0.02,
      hipFrac - 0.02,
      legMaxU,
      1,
      frontPivotU,
      hipFrac + 0.01,
      legShiftR,
      legLiftR + bodyBobY * 0.92,
      legAngleR,
    );

    // 3) Upper body (torso + mug rim + articulated left/right arm or cape flanks)
    ctx.save();
    ctx.translate(0, bodyBobY);
    ctx.rotate(bodyRockRad);

    if (rig.hasArms) {
      const { shoulderTopFrac, leftArmFrac, rightArmFrac } = rig;
      // Left cape or grappling-hook arm extends down to ~0.95 without interfering with legs (since legMinU >= leftArmFrac)
      const leftBottomFrac = rig.leftIsCape ? 0.9 : pack.id === 'desk-platformer' ? 0.98 : torsoBottomFrac;

      // 3a) Back arm / billowing cape / grappling hook flank
      drawLimbSlice(
        0,
        shoulderTopFrac,
        leftArmFrac + 0.025,
        leftBottomFrac,
        leftArmFrac,
        shoulderTopFrac + 0.12,
        0,
        armLiftL,
        armAngleL,
      );

      // 3b) Upper crown, steam & mug rim (full width 0..1, top 0..shoulderTopFrac+0.025)
      ctx.drawImage(
        sheetImg,
        sx,
        sy,
        sw,
        sh * (shoulderTopFrac + 0.025),
        dx,
        dy,
        drawW,
        drawH * (shoulderTopFrac + 0.025),
      );

      // 3c) Center mug torso & face (leftArmFrac..rightArmFrac, shoulderTopFrac..torsoBottomFrac)
      ctx.drawImage(
        sheetImg,
        sx + sw * (leftArmFrac - 0.012),
        sy + sh * shoulderTopFrac,
        sw * (rightArmFrac - leftArmFrac + 0.024),
        sh * (torsoBottomFrac - shoulderTopFrac),
        dx + drawW * (leftArmFrac - 0.012),
        dy + drawH * shoulderTopFrac,
        drawW * (rightArmFrac - leftArmFrac + 0.024),
        drawH * (torsoBottomFrac - shoulderTopFrac),
      );

      // 3d) Front arm / hand flank (outer right below rim)
      drawLimbSlice(
        rightArmFrac - 0.02,
        shoulderTopFrac,
        1,
        torsoBottomFrac,
        rightArmFrac,
        shoulderTopFrac + 0.12,
        0,
        armLiftR,
        armAngleR,
      );
    } else {
      // Solid ceramic/felt mug body keeping curved handle & rim 100% seamless while legs kick below
      ctx.drawImage(
        sheetImg,
        sx,
        sy,
        sw,
        sh * torsoBottomFrac,
        dx,
        dy,
        drawW,
        drawH * torsoBottomFrac,
      );
    }

    ctx.restore();
  }

  private renderBackdropStrip(
    ctx: CanvasRenderingContext2D,
    strip: StripAsset,
    pack: StylePack,
    cameraX: number,
    viewportW: number,
    viewportH: number,
  ): void {
    const img = !strip.placeholder ? this.assets.getImage(strip.url) : null;
    if (img) {
      const natW = img instanceof HTMLImageElement ? img.naturalWidth : img.width;
      const natH = img instanceof HTMLImageElement ? img.naturalHeight : img.height;
      if (natW > 0 && natH > 0) {
        const scale = viewportH / natH;
        const tileW = Math.max(1, Math.round(natW * scale));
        const worldScroll = cameraX * strip.parallaxFactor;
        const firstTile = Math.floor(worldScroll / tileW);
        const offsetX = worldScroll - firstTile * tileW;
        for (let idx = 0; ; idx++) {
          const x = idx * tileW - offsetX;
          if (x >= viewportW) break;
          const mirrored = (((firstTile + idx) % 2) + 2) % 2 === 1;
          if (mirrored) {
            ctx.save();
            ctx.translate(x + tileW + 1, 0);
            ctx.scale(-1, 1);
            ctx.drawImage(img, 0, 0, tileW + 1, viewportH);
            ctx.restore();
          } else {
            ctx.drawImage(img, x, 0, tileW + 1, viewportH);
          }
        }
        return;
      }
    }

    // Flat neutral placeholder backdrop tile with clear text label (NB3 HOLD compliant)
    ctx.fillStyle = '#E5E7EB';
    ctx.fillRect(0, 0, viewportW, viewportH);

    const tileW = 420;
    const scrollX = ((cameraX * strip.parallaxFactor) % tileW + tileW) % tileW;
    ctx.save();
    ctx.strokeStyle = 'rgba(100, 116, 139, 0.24)';
    ctx.lineWidth = 1;
    ctx.setLineDash([6, 6]);
    for (let x = -scrollX; x < viewportW + tileW; x += tileW) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, viewportH);
      ctx.stroke();

      ctx.fillStyle = 'rgba(51, 65, 85, 0.45)';
      ctx.font = '600 11px ui-monospace, SFMono-Regular, Menlo, monospace';
      ctx.fillText(strip.label, x + 16, 44);
      ctx.fillStyle = pack.manifest.palette.primary;
      ctx.fillRect(x + 16, 52, 42, 4);
      ctx.fillStyle = pack.manifest.palette.accent;
      ctx.fillRect(x + 62, 52, 18, 4);
    }
    ctx.restore();
  }

  private renderTerrainStrip(
    ctx: CanvasRenderingContext2D,
    strip: StripAsset,
    pack: StylePack,
    cameraX: number,
    viewportW: number,
    viewportH: number,
  ): void {
    const img = !strip.placeholder ? this.assets.getImage(strip.url) : null;
    const stripHeight = 148;
    const y = viewportH - stripHeight;
    if (img) {
      const natW = img instanceof HTMLImageElement ? img.naturalWidth : img.width;
      const natH = img instanceof HTMLImageElement ? img.naturalHeight : img.height;
      if (natW > 0 && natH > 0) {
        const scale = stripHeight / natH;
        const tileW = Math.max(1, Math.round(natW * scale));
        const worldScroll = cameraX * strip.parallaxFactor;
        const firstTile = Math.floor(worldScroll / tileW);
        const offsetX = worldScroll - firstTile * tileW;
        for (let idx = 0; ; idx++) {
          const x = idx * tileW - offsetX;
          if (x >= viewportW) break;
          const mirrored = (((firstTile + idx) % 2) + 2) % 2 === 1;
          if (mirrored) {
            ctx.save();
            ctx.translate(x + tileW + 1, y);
            ctx.scale(-1, 1);
            ctx.drawImage(img, 0, 0, tileW + 1, stripHeight);
            ctx.restore();
          } else {
            ctx.drawImage(img, x, y, tileW + 1, stripHeight);
          }
        }
        return;
      }
    }

    // Flat neutral placeholder terrain band with text label
    ctx.save();
    ctx.fillStyle = 'rgba(203, 213, 225, 0.55)';
    ctx.fillRect(0, y, viewportW, stripHeight);
    ctx.strokeStyle = 'rgba(100, 116, 139, 0.35)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(viewportW, y);
    ctx.stroke();

    const tileW = 480;
    const scrollX = ((cameraX * strip.parallaxFactor) % tileW + tileW) % tileW;
    ctx.fillStyle = 'rgba(51, 65, 85, 0.45)';
    ctx.font = '600 10px ui-monospace, SFMono-Regular, Menlo, monospace';
    for (let x = -scrollX; x < viewportW + tileW; x += tileW) {
      ctx.fillText(`${strip.label} · ${pack.id}`, x + 14, y + 18);
    }
    ctx.restore();
  }

  private renderSpriteBox(
    ctx: CanvasRenderingContext2D,
    spriteId: SpriteId,
    x: number,
    y: number,
    w: number,
    h: number,
    pack: StylePack,
    sheetImg: HTMLImageElement | HTMLCanvasElement | null,
    placeholderTag: string,
    accentColor: string,
  ): void {
    const region = pack.assets.spriteSheet.regions[spriteId];
    if (sheetImg && !pack.assets.spriteSheet.placeholder && region) {
      const natW = sheetImg instanceof HTMLImageElement ? sheetImg.naturalWidth : sheetImg.width;
      const natH = sheetImg instanceof HTMLImageElement ? sheetImg.naturalHeight : sheetImg.height;
      ctx.save();
      ctx.shadowColor = 'rgba(15, 23, 42, 0.34)';
      ctx.shadowBlur = 8;
      ctx.shadowOffsetY = 4;
      ctx.drawImage(
        sheetImg,
        region.x * natW,
        region.y * natH,
        region.w * natW,
        region.h * natH,
        x - 6,
        y - 6,
        w + 12,
        h + 12,
      );
      ctx.restore();
      return;
    }

    // Flat neutral placeholder tile with die-cut sticker border & text label
    ctx.save();
    ctx.shadowColor = 'rgba(15, 23, 42, 0.25)';
    ctx.shadowBlur = 8;
    ctx.shadowOffsetY = 3;

    const border = Math.min(4, pack.manifest.stickerBorderPx);
    ctx.fillStyle = pack.manifest.palette.stickerBorder;
    ctx.fillRect(x - border, y - border, w + border * 2, h + border * 2);

    ctx.shadowColor = 'transparent';
    ctx.fillStyle = '#E2E8F0';
    ctx.fillRect(x, y, w, h);

    ctx.fillStyle = accentColor;
    ctx.fillRect(x, y, w, 7);

    ctx.strokeStyle = '#475569';
    ctx.lineWidth = 1.25;
    ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);

    ctx.fillStyle = '#1E293B';
    ctx.font = '700 8.5px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const lines = placeholderTag.split(' ');
    if (lines.length >= 2) {
      ctx.fillText(lines[0], x + w * 0.5, y + h * 0.44);
      ctx.fillText(lines.slice(1).join(' '), x + w * 0.5, y + h * 0.66);
    } else {
      ctx.fillText(placeholderTag, x + w * 0.5, y + h * 0.55);
    }
    ctx.restore();
  }

  private renderDragOverlay(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    pack: StylePack,
  ): void {
    ctx.save();
    ctx.fillStyle = 'rgba(15, 23, 42, 0.28)';
    ctx.fillRect(0, 0, w, h);

    ctx.strokeStyle = pack.manifest.palette.accent;
    ctx.lineWidth = 4;
    ctx.setLineDash([14, 10]);
    ctx.strokeRect(20, 20, w - 40, h - 40);

    ctx.setLineDash([]);
    const pillW = 460;
    const pillH = 54;
    const px = (w - pillW) * 0.5;
    const py = (h - pillH) * 0.5;
    ctx.fillStyle = 'rgba(15, 23, 42, 0.92)';
    ctx.fillRect(px, py, pillW, pillH);
    ctx.strokeStyle = pack.manifest.palette.accent;
    ctx.lineWidth = 2;
    ctx.strokeRect(px, py, pillW, pillH);

    ctx.fillStyle = '#F8FAFC';
    ctx.font = '800 18px system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('DROP IMAGE TO RE-SKIN MID-JUMP (ZERO PAUSE)', w * 0.5, h * 0.5);
    ctx.restore();
  }

  private renderProgressHairline(
    ctx: CanvasRenderingContext2D,
    state: SimulationState,
    pack: StylePack,
    viewportW: number,
  ): void {
    const progress = Math.max(
      0,
      Math.min(1, (state.hero.x - state.level.spawn.x) / Math.max(1, state.level.goal.x - state.level.spawn.x)),
    );
    ctx.save();
    ctx.fillStyle = 'rgba(15, 23, 42, 0.25)';
    ctx.fillRect(0, 0, viewportW, 4);
    ctx.fillStyle = pack.manifest.palette.accent;
    ctx.fillRect(0, 0, viewportW * progress, 4);
    ctx.restore();
  }
}

/**
 * Per-style anatomical cut-plane calibration for the 5 real NB3 hero sheets.
 * Protects capes (ballpoint-doodle, comic-halftone), grappling hook (desk-platformer),
 * and seamless ceramic/felt mug rims (delft-porcelain, felt-patch).
 */
function getHeroRig(styleId: string, spriteId: SpriteId): HeroRigProfile {
  const isJump = spriteId === 'hero_jump';

  if (styleId === 'ballpoint-doodle') {
    return {
      heightScale: 1.62, // Top ~24% of tight bounds holds NB3 steam curls
      footPadY: 5,
      rimV: 0.27,
      hipFrac: isJump ? 0.73 : 0.78,
      torsoBottomFrac: isJump ? 0.78 : 0.83,
      legMinU: isJump ? 0.28 : 0.4,
      legMaxU: 0.9,
      legSplitFrac: isJump ? 0.55 : 0.62,
      hasArms: true,
      shoulderTopFrac: isJump ? 0.36 : 0.5,
      leftArmFrac: 0.36,
      rightArmFrac: isJump ? 0.76 : 0.82,
      leftIsCape: true,
    };
  }

  if (styleId === 'comic-halftone') {
    return {
      heightScale: 1.46,
      footPadY: 4,
      rimV: 0.08,
      hipFrac: isJump ? 0.7 : 0.77,
      torsoBottomFrac: isJump ? 0.76 : 0.82,
      legMinU: isJump ? 0.2 : 0.34,
      legMaxU: 0.92,
      legSplitFrac: isJump ? 0.48 : 0.6,
      hasArms: true,
      shoulderTopFrac: isJump ? 0.3 : 0.38,
      leftArmFrac: 0.33,
      rightArmFrac: isJump ? 0.74 : 0.78,
      leftIsCape: true,
    };
  }

  if (styleId === 'desk-platformer') {
    return {
      heightScale: 1.44,
      footPadY: 4,
      rimV: 0.12,
      hipFrac: isJump ? 0.72 : 0.78,
      torsoBottomFrac: isJump ? 0.77 : 0.83,
      legMinU: isJump ? 0.28 : 0.32,
      legMaxU: 0.94,
      legSplitFrac: isJump ? 0.56 : 0.58,
      hasArms: true,
      shoulderTopFrac: isJump ? 0.32 : 0.46,
      leftArmFrac: 0.3,
      rightArmFrac: 0.82,
      leftIsCape: false,
    };
  }

  if (styleId === 'delft-porcelain') {
    return {
      heightScale: 1.42,
      footPadY: 4,
      rimV: 0.1,
      hipFrac: isJump ? 0.68 : 0.74,
      torsoBottomFrac: isJump ? 0.73 : 0.79,
      legMinU: isJump ? 0.18 : 0.26,
      legMaxU: 0.96,
      legSplitFrac: isJump ? 0.56 : 0.58,
      hasArms: false,
      shoulderTopFrac: 0.48,
      leftArmFrac: 0.2,
      rightArmFrac: 0.8,
      leftIsCape: false,
    };
  }

  if (styleId === 'felt-patch') {
    return {
      heightScale: 1.42,
      footPadY: 4,
      rimV: 0.1,
      hipFrac: isJump ? 0.7 : 0.76,
      torsoBottomFrac: isJump ? 0.75 : 0.81,
      legMinU: isJump ? 0.22 : 0.26,
      legMaxU: 0.98,
      legSplitFrac: isJump ? 0.56 : 0.58,
      hasArms: false,
      shoulderTopFrac: 0.48,
      leftArmFrac: 0.2,
      rightArmFrac: 0.8,
      leftIsCape: false,
    };
  }

  // Safe default for arbitrary live-dropped styles (solid body + articulated kicking legs)
  return {
    heightScale: 1.44,
    footPadY: 4,
    rimV: 0.12,
    hipFrac: 0.76,
    torsoBottomFrac: 0.81,
    legMinU: 0.15,
    legMaxU: 0.96,
    legSplitFrac: 0.52,
    hasArms: false,
    shoulderTopFrac: 0.48,
    leftArmFrac: 0.2,
    rightArmFrac: 0.8,
    leftIsCape: false,
  };
}

function drawMicroGlint(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  radius: number,
  color: string,
  alpha: number,
): void {
  const r = Math.min(5.5, Math.max(1, radius));
  const inner = r * 0.28;
  ctx.save();
  ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
  ctx.fillStyle = color;
  ctx.translate(x, y);
  ctx.beginPath();
  for (let i = 0; i < 8; i++) {
    const rad = i % 2 === 0 ? r : inner;
    const a = (i * Math.PI) / 4;
    const px = Math.cos(a) * rad;
    const py = Math.sin(a) * rad;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function easeOutCubic(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return 1 - Math.pow(1 - c, 3);
}

function hexWithAlpha(hex: string, alpha: number): string {
  const clean = hex.replace('#', '').trim();
  const a = Math.max(0, Math.min(1, alpha));
  if (clean.length === 6) {
    const r = parseInt(clean.slice(0, 2), 16) || 0;
    const g = parseInt(clean.slice(2, 4), 16) || 0;
    const b = parseInt(clean.slice(4, 6), 16) || 0;
    return `rgba(${r}, ${g}, ${b}, ${a.toFixed(3)})`;
  }
  return `rgba(245, 158, 11, ${a.toFixed(3)})`;
}
