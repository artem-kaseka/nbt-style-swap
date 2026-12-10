import { AssetStore } from './assetStore';
import { VIEWPORT_HEIGHT, VIEWPORT_WIDTH } from './physics';
import type {
  SimulationState,
  SpriteId,
  StripAsset,
  StylePack,
  TransitionState,
} from './types';

export interface RenderContextOptions {
  dragOverActive: boolean;
  dropFlashAlpha: number;
}

/**
 * 2D Canvas renderer for Style-Locked Micro-Game.
 *
 * Strictly obeys the NB3 asset rule:
 * - Real NB3 sprite sheets and parallax strips are rendered with crisp die-cut shadows,
 *   squash/stretch, velocity tilt, and diagonal transition wipe compositing.
 * - While NB3 is on HOLD (`placeholder: true`), only flat neutral tiles with clear
 *   text labels are rendered (zero procedural artwork).
 */
export class GameRenderer {
  private readonly assets: AssetStore;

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
    const w = VIEWPORT_WIDTH;
    const h = VIEWPORT_HEIGHT;

    ctx.save();
    ctx.clearRect(0, 0, w, h);

    // Subtle camera shake offset on hazard hit / style slam / goal reach
    let shakeX = 0;
    let shakeY = 0;
    if (state.cameraShakeMs > 0 && state.cameraShakeMag > 0) {
      const phase = state.elapsedMs * 0.09;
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
      this.renderWorldForPack(ctx, state, transition.fromPack, w, h);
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
      this.renderWorldForPack(ctx, state, activePack, w, h);
      ctx.restore();

      // 3) Kinetic energy wipe line + hero-centered shockwave ring (pure compositing motion)
      ctx.save();
      ctx.strokeStyle = activePack.manifest.palette.accent;
      ctx.lineWidth = 5;
      ctx.shadowColor = activePack.manifest.palette.accent;
      ctx.shadowBlur = 18;
      ctx.beginPath();
      ctx.moveTo(sweepX, -10);
      ctx.lineTo(sweepX - skew, h + 10);
      ctx.stroke();

      const ringRadius = 24 + p * 320;
      const ringAlpha = Math.max(0, 1 - p) * 0.85;
      ctx.strokeStyle = hexWithAlpha(activePack.manifest.palette.accent, ringAlpha);
      ctx.lineWidth = 4 * (1 - p) + 1;
      ctx.beginPath();
      ctx.arc(transition.originScreenX, transition.originScreenY, ringRadius, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    } else {
      this.renderWorldForPack(ctx, state, activePack, w, h);
    }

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

  private renderWorldForPack(
    ctx: CanvasRenderingContext2D,
    state: SimulationState,
    pack: StylePack,
    viewportW: number,
    viewportH: number,
  ): void {
    // 1. Base surface + Parallax Backdrop Strip
    this.renderBackdropStrip(ctx, pack.assets.backdropStrip, pack, state.cameraX, viewportW, viewportH);

    // 2. Optional Mid/Foreground Terrain Strip (behind platforms)
    if (pack.assets.terrainStrip) {
      this.renderTerrainStrip(ctx, pack.assets.terrainStrip, pack, state.cameraX, viewportW, viewportH);
    }

    const camX = state.cameraX;
    const sheetImg = this.assets.getSpriteSheetImage(
      pack.assets.spriteSheet,
      pack.manifest.palette.stickerBorder,
      pack.manifest.stickerBorderPx,
    );

    // 3. Platforms
    for (const plat of state.level.platforms) {
      const sx = plat.x - camX;
      if (sx + plat.w < -64 || sx > viewportW + 64) continue;
      this.renderPlatform(ctx, sx, plat.y, plat.w, plat.h, plat.kind ?? 'solid', pack, sheetImg);
    }

    // 4. Goal Totem (visual 1.5x scale anchored to base so die-cut cell padding never shrinks the beacon)
    const goal = state.level.goal;
    const gx = goal.x - camX;
    if (gx + goal.w >= -96 && gx <= viewportW + 96) {
      const bobY = Math.sin(state.elapsedMs * 0.0045) * 6;
      const gScale = pack.assets.spriteSheet.placeholder ? 1 : 1.5;
      const gw = goal.w * gScale;
      const gh = goal.h * gScale;
      this.renderSpriteBox(
        ctx,
        'goal_totem',
        gx + (goal.w - gw) * 0.5,
        goal.y + goal.h - gh + bobY + (gScale > 1 ? 8 : 0),
        gw,
        gh,
        pack,
        sheetImg,
        'GOAL',
        pack.manifest.palette.accent,
      );
    }

    // 5. Hazards (visual 1.45x scale centered so die-cut sticker silhouettes pop crisply)
    for (const hz of state.hazards) {
      const hx = hz.x - camX;
      if (hx + hz.def.w < -96 || hx > viewportW + 96) continue;
      const tilt = Math.sin(hz.bobPhase) * 0.1;
      const hScale = pack.assets.spriteSheet.placeholder ? 1 : 1.48;
      const drawW = hz.def.w * hScale;
      const drawH = hz.def.h * hScale;
      ctx.save();
      ctx.translate(hx + hz.def.w * 0.5, hz.y + hz.def.h * 0.5);
      ctx.rotate(tilt);
      this.renderSpriteBox(
        ctx,
        hz.def.sprite,
        -drawW * 0.5,
        -drawH * 0.5,
        drawW,
        drawH,
        pack,
        sheetImg,
        hz.def.sprite.toUpperCase().replace('_', ' '),
        pack.manifest.palette.accent,
      );
      ctx.restore();
    }

    // 6. Hero (articulated NB3 hands & legs motion + 2-pose stride + squash/stretch + velocity tilt)
    const hero = state.hero;
    const hx = hero.x - camX;
    const blinkSkip =
      hero.invulnTimerMs > 0 && Math.floor(hero.invulnTimerMs / 65) % 2 === 0;

    if (!blinkSkip) {
      const anchorX = hx + hero.w * 0.5;
      const anchorY = hero.y + hero.h; // Pivot at feet so squash-stretch stays planted on platforms

      // Soft contact shadow directly under hero feet
      ctx.save();
      ctx.fillStyle = 'rgba(15, 23, 42, 0.24)';
      ctx.beginPath();
      const shadowScale = hero.grounded ? 1 : Math.max(0.45, 1 - hero.airTimeMs / 650);
      ctx.ellipse(anchorX, anchorY + 2, hero.w * 0.52 * shadowScale, 6 * shadowScale, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      const speedRatio = Math.min(
        1,
        Math.abs(hero.vx) / Math.max(120, pack.physics.moveSpeed),
      );
      const isRunning = hero.grounded && speedRatio > 0.1;
      // Distance-locked stride phase prevents ice-skating when running
      const runPhase = hero.x * 0.055;
      const strideSin = Math.sin(runPhase);
      const strideCos = Math.cos(runPhase);

      // Alternate between real NB3 hero_idle & hero_jump poses on run stride so NB3-drawn hands & legs move!
      const spriteId: SpriteId = !hero.grounded
        ? 'hero_jump'
        : isRunning && strideSin > 0.18
          ? 'hero_jump'
          : 'hero_idle';

      ctx.save();
      ctx.translate(anchorX, anchorY);
      ctx.rotate(hero.tiltRad);
      ctx.scale(hero.facing * hero.scaleX, hero.scaleY);

      if (sheetImg && !pack.assets.spriteSheet.placeholder) {
        this.renderArticulatedHero(
          ctx,
          sheetImg,
          pack,
          spriteId,
          hero.w,
          hero.h,
          hero.grounded,
          speedRatio,
          runPhase,
          strideSin,
          strideCos,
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
  }

  /**
   * Renders the real NB3 hero cutout with articulated legs, arms/hands, and torso bob:
   * - Splits tightly-bounded NB3 sprite pixels into upper crown, torso, left/right arm flanks,
   *   and left/right leg halves (all 100% genuine NB3 pixels, zero procedural limb drawing).
   * - Drives opposite-phase leg kicking & contralateral arm pumping while running/jumping,
   *   and gentle lively arm sway + breathing bob while idling.
   */
  private renderArticulatedHero(
    ctx: CanvasRenderingContext2D,
    sheetImg: HTMLImageElement | HTMLCanvasElement,
    pack: StylePack,
    spriteId: SpriteId,
    _heroW: number,
    heroH: number,
    grounded: boolean,
    speedRatio: number,
    _runPhase: number,
    strideSin: number,
    strideCos: number,
    elapsedMs: number,
  ): void {
    const region = pack.assets.spriteSheet.regions[spriteId];
    if (!region) return;
    const rect = this.assets.getSpriteContentRect(sheetImg, region);
    const { sx, sy, sw, sh } = rect;

    // Fit tight silhouette to expressive visual height (~1.42x hitbox height) preserving true aspect ratio
    const targetH = heroH * 1.42;
    const aspect = sw / Math.max(1, sh);
    const drawH = targetH;
    const drawW = targetH * aspect;
    const dx = -drawW * 0.5;
    const dy = -drawH + 4;

    const breathe = Math.sin(elapsedMs * 0.0048);
    const airKick = Math.sin(elapsedMs * 0.022);
    const isRunning = grounded && speedRatio > 0.1;

    // Articulation kinematics
    const bodyBobY = !grounded
      ? airKick * 2.0
      : isRunning
        ? -Math.abs(strideSin) * 6.0 * speedRatio
        : breathe * 1.6;
    const bodyRockRad = !grounded
      ? airKick * 0.05
      : isRunning
        ? strideSin * 0.08 * speedRatio
        : breathe * 0.025;

    // Legs (opposite-phase pendulum + foot lift + tight hip-anchored stride)
    const legAngleL = !grounded
      ? 0.22 + airKick * 0.26
      : isRunning
        ? strideSin * 0.38 * speedRatio
        : 0;
    const legAngleR = !grounded
      ? -0.22 - airKick * 0.26
      : isRunning
        ? -strideSin * 0.38 * speedRatio
        : 0;
    const legLiftL = !grounded
      ? -Math.max(0, airKick) * 3.5
      : isRunning
        ? -Math.max(0, strideCos) * 5.0 * speedRatio
        : 0;
    const legLiftR = !grounded
      ? -Math.max(0, -airKick) * 3.5
      : isRunning
        ? -Math.max(0, -strideCos) * 5.0 * speedRatio
        : 0;
    const legShiftL = isRunning ? strideSin * 3.0 * speedRatio : 0;
    const legShiftR = isRunning ? -strideSin * 3.0 * speedRatio : 0;

    // Styles with protruding cartoon arms/hands/cape get independent shoulder-pivoted arm slices;
    // rounded rim-only mugs (Delft teacup, Felt mug) keep the cup body solid while legs & poses animate.
    const hasProtrudingArms =
      pack.id === 'ballpoint-doodle' ||
      pack.id === 'comic-halftone' ||
      pack.id === 'desk-platformer';

    const armAngleL = !grounded
      ? -0.20 - airKick * 0.22
      : isRunning
        ? -strideSin * 0.30 * speedRatio
        : breathe * 0.08;
    const armAngleR = !grounded
      ? 0.24 + airKick * 0.24
      : isRunning
        ? strideSin * 0.30 * speedRatio
        : -breathe * 0.10;
    const armLiftL = !grounded
      ? -Math.max(0, -airKick) * 3.0
      : isRunning
        ? -Math.max(0, -strideCos) * 3.8 * speedRatio
        : breathe * 0.9;
    const armLiftR = !grounded
      ? -Math.max(0, airKick) * 3.5
      : isRunning
        ? -Math.max(0, strideCos) * 4.5 * speedRatio
        : -breathe * 1.0;

    // Normalized anatomical cut planes (with overlap so joints stay sealed)
    const hipFrac = 0.77;       // legs occupy bottom 23% (77%..100%)
    const torsoBottomFrac = 0.81;
    const shoulderTopFrac = 0.48;
    const leftArmFrac = 0.20;
    const rightArmFrac = 0.80;
    const legSplitFrac = 0.50;

    // Helper to draw a sub-slice of the tight NB3 sprite pivoted at a local joint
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

    // 1) Back leg (left half of lower band, hip-sealed tightly to torso base)
    drawLimbSlice(
      0,
      hipFrac,
      legSplitFrac + 0.02,
      1,
      0.38,
      hipFrac + 0.02,
      legShiftL,
      legLiftL + bodyBobY * 0.92,
      legAngleL,
    );

    // 2) Front leg (right half of lower band, hip-sealed tightly to torso base)
    drawLimbSlice(
      legSplitFrac - 0.02,
      hipFrac,
      1,
      1,
      0.62,
      hipFrac + 0.02,
      legShiftR,
      legLiftR + bodyBobY * 0.92,
      legAngleR,
    );

    // 3) Upper body (torso + crown + articulated left/right hand & arm flanks where present)
    ctx.save();
    ctx.translate(0, bodyBobY);
    ctx.rotate(bodyRockRad);

    if (hasProtrudingArms) {
      // 3a) Back arm / cape flank (outer left below rim)
      drawLimbSlice(
        0,
        shoulderTopFrac,
        leftArmFrac + 0.02,
        torsoBottomFrac,
        leftArmFrac,
        shoulderTopFrac + 0.12,
        0,
        armLiftL,
        armAngleL,
      );

      // 3b) Upper crown & mug rim (full width 0..100%, top 0..50%)
      ctx.drawImage(
        sheetImg,
        sx,
        sy,
        sw,
        sh * (shoulderTopFrac + 0.02),
        dx,
        dy,
        drawW,
        drawH * (shoulderTopFrac + 0.02),
      );

      // 3c) Center mug torso & face (leftArmFrac..rightArmFrac, shoulderTopFrac..torsoBottomFrac)
      ctx.drawImage(
        sheetImg,
        sx + sw * (leftArmFrac - 0.01),
        sy + sh * shoulderTopFrac,
        sw * (rightArmFrac - leftArmFrac + 0.02),
        sh * (torsoBottomFrac - shoulderTopFrac),
        dx + drawW * (leftArmFrac - 0.01),
        dy + drawH * shoulderTopFrac,
        drawW * (rightArmFrac - leftArmFrac + 0.02),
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
      // Solid mug body (0..torsoBottomFrac) keeping ceramic/felt rim 100% seamless while legs kick below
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

    // Subtle tiling seam markers moving with parallax so motion reads immediately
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

      // Neutral tile label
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

  private renderPlatform(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    w: number,
    h: number,
    kind: 'solid' | 'oneway' | 'goal_pad',
    pack: StylePack,
    sheetImg: HTMLImageElement | HTMLCanvasElement | null,
  ): void {
    const region = pack.assets.spriteSheet.regions.platform_tile;
    if (sheetImg && !pack.assets.spriteSheet.placeholder) {
      const natW = sheetImg instanceof HTMLImageElement ? sheetImg.naturalWidth : sheetImg.width;
      const natH = sheetImg instanceof HTMLImageElement ? sheetImg.naturalHeight : sheetImg.height;
      const sx = region.x * natW;
      const sy = region.y * natH;
      const sw = region.w * natW;
      const sh = region.h * natH;
      const tileSize = Math.min(96, Math.max(48, h));

      ctx.save();
      ctx.beginPath();
      ctx.rect(x, y, w, h);
      ctx.clip();
      for (let tx = x; tx < x + w; tx += tileSize) {
        for (let ty = y; ty < y + h; ty += tileSize) {
          ctx.drawImage(sheetImg, sx, sy, sw, sh, tx, ty, tileSize, tileSize);
        }
      }
      ctx.restore();
      return;
    }

    // Flat neutral placeholder tile with crisp text label & subtle palette edge rule
    ctx.save();
    ctx.fillStyle = kind === 'goal_pad' ? '#D6D3D1' : '#CBD5E1';
    ctx.fillRect(x, y, w, h);

    // Top accent strip indicating active style palette & platform type
    ctx.fillStyle = kind === 'goal_pad' ? pack.manifest.palette.accent : pack.manifest.palette.primary;
    ctx.fillRect(x, y, w, kind === 'oneway' ? 6 : 8);

    ctx.strokeStyle = '#64748B';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(x + 0.75, y + 0.75, w - 1.5, h - 1.5);

    ctx.fillStyle = '#334155';
    ctx.font = '700 10px ui-monospace, SFMono-Regular, Menlo, monospace';
    const label = kind === 'goal_pad' ? `GOAL PAD · ${pack.id}` : kind === 'oneway' ? 'ONE-WAY TILE' : 'PLATFORM TILE';
    if (w >= 90 && h >= 24) {
      ctx.fillText(label, x + 10, y + 22);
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
      // Die-cut drop shadow beneath keyed sticker sprite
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

    // Cream die-cut border preview
    const border = Math.min(4, pack.manifest.stickerBorderPx);
    ctx.fillStyle = pack.manifest.palette.stickerBorder;
    ctx.fillRect(x - border, y - border, w + border * 2, h + border * 2);

    ctx.shadowColor = 'transparent';
    ctx.fillStyle = '#E2E8F0';
    ctx.fillRect(x, y, w, h);

    // Style-color header strip so hot-swaps are unmistakably visible in placeholder mode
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
