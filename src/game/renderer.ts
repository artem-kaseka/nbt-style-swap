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

    // 6. Hero (with squash & stretch, velocity tilt, facing flip, die-cut drop shadow)
    const hero = state.hero;
    const hx = hero.x - camX;
    const blinkSkip =
      hero.invulnTimerMs > 0 && Math.floor(hero.invulnTimerMs / 65) % 2 === 0;

    if (!blinkSkip) {
      const spriteId: SpriteId = hero.grounded ? 'hero_idle' : 'hero_jump';
      const anchorX = hx + hero.w * 0.5;
      const anchorY = hero.y + hero.h; // Pivot at feet so squash-stretch stays planted on platforms
      const heroScale = pack.assets.spriteSheet.placeholder ? 1 : 1.58;
      const heroDrawW = hero.w * heroScale;
      const heroDrawH = hero.h * heroScale;

      // Soft contact shadow directly under hero feet
      ctx.save();
      ctx.fillStyle = 'rgba(15, 23, 42, 0.24)';
      ctx.beginPath();
      const shadowScale = hero.grounded ? 1 : Math.max(0.45, 1 - hero.airTimeMs / 650);
      ctx.ellipse(anchorX, anchorY + 2, hero.w * 0.52 * shadowScale, 6 * shadowScale, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      ctx.save();
      ctx.translate(anchorX, anchorY);
      ctx.rotate(hero.tiltRad);
      ctx.scale(hero.facing * hero.scaleX, hero.scaleY);

      this.renderSpriteBox(
        ctx,
        spriteId,
        -heroDrawW * 0.5,
        -heroDrawH + (heroScale > 1 ? 10 : 0),
        heroDrawW,
        heroDrawH,
        pack,
        sheetImg,
        hero.grounded ? 'HERO IDLE' : 'HERO JUMP',
        pack.manifest.palette.primary,
      );
      ctx.restore();
    }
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
