import type { StylePalette } from './types';

export type ParticleShape = 'circle' | 'spark' | 'confetti' | 'steam' | 'star';

export interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  gravity: number;
  drag: number;
  size: number;
  color: string;
  alpha: number;
  age: number;
  life: number;
  rot: number;
  vRot: number;
  shape: ParticleShape;
}

export interface ShockRing {
  x: number;
  y: number;
  startR: number;
  endR: number;
  color: string;
  lineWidth: number;
  age: number;
  life: number;
  squashY: number;
}

const MAX_PARTICLES = 260;
const MAX_RINGS = 28;
const MAX_PARTICLE_SIZE = 5.4; // Strictly < 6px per NB3 geometric micro-particle rule

/**
 * Deterministic, physics-driven micro-particle & shockwave ring engine.
 * - Zero hidden timers / RAF loops: stepped strictly via simulation `elapsedMs`.
 * - Zero procedural sprites: strictly < 6px geometric dust, sparks, confetti, steam, and rings.
 */
export class ParticleSystem {
  private readonly particles: Particle[] = [];
  private readonly rings: ShockRing[] = [];
  private rngState = 0x9e3779b9;
  private lastElapsedMs = -1;

  reset(): void {
    this.particles.length = 0;
    this.rings.length = 0;
    this.rngState = 0x9e3779b9;
    this.lastElapsedMs = -1;
  }

  /**
   * Advances all active particles & rings by the delta since the last unique `elapsedMs`.
   * Returns the stepped `dtSec` (0 if already stepped for this exact frame, e.g. dual wipe pass).
   */
  stepTo(elapsedMs: number): number {
    if (this.lastElapsedMs < 0) {
      this.lastElapsedMs = elapsedMs;
      return 0;
    }

    // Level reset or major discontinuity -> clean slate
    if (elapsedMs < this.lastElapsedMs - 1 || elapsedMs - this.lastElapsedMs > 1200) {
      this.reset();
      this.lastElapsedMs = elapsedMs;
      return 0;
    }

    const dtMs = elapsedMs - this.lastElapsedMs;
    if (dtMs <= 0.001) {
      return 0;
    }

    this.lastElapsedMs = elapsedMs;
    const dtSec = Math.min(0.05, dtMs / 1000);

    // Step particles in-place (swap-remove dead ones for zero GC churn)
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.age += dtSec;
      if (p.age >= p.life) {
        const last = this.particles.pop()!;
        if (i < this.particles.length) {
          this.particles[i] = last;
        }
        continue;
      }
      const damp = Math.pow(p.drag, dtSec * 60);
      p.vx *= damp;
      p.vy = p.vy * damp + p.gravity * dtSec;
      p.x += p.vx * dtSec;
      p.y += p.vy * dtSec;
      p.rot += p.vRot * dtSec;
    }

    // Step shockwave rings
    for (let i = this.rings.length - 1; i >= 0; i--) {
      const r = this.rings[i];
      r.age += dtSec;
      if (r.age >= r.life) {
        const last = this.rings.pop()!;
        if (i < this.rings.length) {
          this.rings[i] = last;
        }
      }
    }

    return dtSec;
  }

  private rand(): number {
    // Mulberry32 step (fast, deterministic for Playwright 60fps capture)
    let t = (this.rngState += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  private range(min: number, max: number): number {
    return min + this.rand() * (max - min);
  }

  private pushParticle(p: Particle): void {
    p.size = Math.min(MAX_PARTICLE_SIZE, Math.max(1.2, p.size));
    if (this.particles.length >= MAX_PARTICLES) {
      // Recycle oldest slot
      this.particles[Math.floor(this.rand() * this.particles.length)] = p;
      return;
    }
    this.particles.push(p);
  }

  private pushRing(r: ShockRing): void {
    if (this.rings.length >= MAX_RINGS) {
      this.rings.shift();
    }
    this.rings.push(r);
  }

  emitFootstep(x: number, y: number, moveDir: number, palette: StylePalette): void {
    const dir = moveDir >= 0 ? -1 : 1;
    for (let i = 0; i < 3; i++) {
      this.pushParticle({
        x: x + this.range(-5, 5),
        y: y - this.range(0, 3),
        vx: dir * this.range(28, 76) + this.range(-14, 14),
        vy: -this.range(20, 62),
        gravity: 160,
        drag: 0.91,
        size: this.range(2.2, 4.0),
        color: i === 0 ? palette.stickerBorder : palette.surface,
        alpha: this.range(0.55, 0.8),
        age: 0,
        life: this.range(0.22, 0.38),
        rot: this.range(0, Math.PI * 2),
        vRot: this.range(-4, 4),
        shape: 'circle',
      });
    }
  }

  emitJumpTakeoff(x: number, y: number, palette: StylePalette): void {
    this.pushRing({
      x,
      y: y - 2,
      startR: 6,
      endR: 32,
      color: palette.stickerBorder,
      lineWidth: 2.5,
      age: 0,
      life: 0.24,
      squashY: 0.34,
    });

    for (let i = 0; i < 8; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      this.pushParticle({
        x: x + side * this.range(3, 14),
        y: y - this.range(0, 4),
        vx: side * this.range(45, 130),
        vy: -this.range(18, 78),
        gravity: 200,
        drag: 0.9,
        size: this.range(2.4, 4.6),
        color: i % 3 === 0 ? palette.secondary : palette.stickerBorder,
        alpha: this.range(0.62, 0.88),
        age: 0,
        life: this.range(0.24, 0.42),
        rot: this.range(0, Math.PI * 2),
        vRot: this.range(-6, 6),
        shape: i % 3 === 0 ? 'spark' : 'circle',
      });
    }
  }

  emitLanding(x: number, y: number, intensity: number, palette: StylePalette): void {
    const clamped = Math.max(0.35, Math.min(1.4, intensity));
    this.pushRing({
      x,
      y: y - 1,
      startR: 8,
      endR: 28 + clamped * 22,
      color: palette.stickerBorder,
      lineWidth: 2.2 + clamped,
      age: 0,
      life: 0.28,
      squashY: 0.3,
    });

    const count = Math.round(6 + clamped * 6);
    for (let i = 0; i < count; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      this.pushParticle({
        x: x + side * this.range(2, 16),
        y: y - this.range(0, 4),
        vx: side * this.range(55, 165) * clamped,
        vy: -this.range(24, 92) * clamped,
        gravity: 250,
        drag: 0.89,
        size: this.range(2.6, 5.0),
        color: i % 4 === 0 ? palette.accent : palette.stickerBorder,
        alpha: this.range(0.6, 0.9),
        age: 0,
        life: this.range(0.26, 0.48),
        rot: this.range(0, Math.PI * 2),
        vRot: this.range(-5, 5),
        shape: i % 4 === 0 ? 'spark' : 'circle',
      });
    }
  }

  emitSkid(x: number, y: number, slideDir: number, palette: StylePalette): void {
    const dir = slideDir >= 0 ? 1 : -1;
    for (let i = 0; i < 3; i++) {
      const isSpark = i === 0;
      this.pushParticle({
        x: x + dir * this.range(4, 12),
        y: y - this.range(1, 5),
        vx: dir * this.range(60, 150) + this.range(-18, 18),
        vy: -this.range(38, 115),
        gravity: isSpark ? 340 : 140,
        drag: 0.91,
        size: isSpark ? this.range(2.4, 3.8) : this.range(2.8, 4.6),
        color: isSpark ? palette.accent : palette.stickerBorder,
        alpha: isSpark ? 0.95 : 0.72,
        age: 0,
        life: this.range(0.2, 0.36),
        rot: this.range(0, Math.PI * 2),
        vRot: this.range(-10, 10),
        shape: isSpark ? 'spark' : 'circle',
      });
    }
  }

  emitBounceLaunch(x: number, y: number, palette: StylePalette): void {
    this.pushRing({
      x,
      y: y - 4,
      startR: 10,
      endR: 58,
      color: '#FBBF24',
      lineWidth: 3.5,
      age: 0,
      life: 0.34,
      squashY: 0.38,
    });
    this.pushRing({
      x,
      y: y - 14,
      startR: 8,
      endR: 42,
      color: palette.accent,
      lineWidth: 2.5,
      age: 0,
      life: 0.28,
      squashY: 0.38,
    });

    const colors = ['#FBBF24', '#FDE68A', palette.accent, palette.primary, '#FFFFFF'];
    for (let i = 0; i < 16; i++) {
      const angle = -Math.PI * 0.5 + this.range(-0.95, 0.95);
      const speed = this.range(120, 320);
      this.pushParticle({
        x: x + this.range(-18, 18),
        y: y - this.range(0, 8),
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        gravity: 420,
        drag: 0.94,
        size: this.range(2.6, 4.8),
        color: colors[i % colors.length],
        alpha: 0.95,
        age: 0,
        life: this.range(0.32, 0.58),
        rot: this.range(0, Math.PI * 2),
        vRot: this.range(-12, 12),
        shape: i % 2 === 0 ? 'star' : 'spark',
      });
    }
  }

  emitCollectiblePickup(x: number, y: number, comboCount: number, palette: StylePalette): void {
    const comboBoost = Math.min(1.5, 1 + Math.max(0, comboCount - 1) * 0.12);
    this.pushRing({
      x,
      y,
      startR: 6,
      endR: 38 * comboBoost,
      color: '#FBBF24',
      lineWidth: 3,
      age: 0,
      life: 0.34,
      squashY: 1,
    });

    const colors = ['#FDE047', '#F59E0B', '#FFFFFF', palette.accent];
    const count = Math.min(18, Math.round(10 + comboCount * 1.5));
    for (let i = 0; i < count; i++) {
      const angle = (i / count) * Math.PI * 2 + this.range(-0.2, 0.2);
      const speed = this.range(75, 210) * comboBoost;
      this.pushParticle({
        x,
        y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - 35,
        gravity: 280,
        drag: 0.93,
        size: this.range(2.5, 4.8),
        color: colors[i % colors.length],
        alpha: 1,
        age: 0,
        life: this.range(0.34, 0.6),
        rot: this.range(0, Math.PI * 2),
        vRot: this.range(-10, 10),
        shape: i % 2 === 0 ? 'star' : 'spark',
      });
    }
  }

  emitCheckpointBurst(x: number, y: number, palette: StylePalette): void {
    this.pushRing({
      x,
      y: y - 24,
      startR: 8,
      endR: 62,
      color: '#34D399',
      lineWidth: 3.2,
      age: 0,
      life: 0.44,
      squashY: 1,
    });
    this.pushRing({
      x,
      y: y - 24,
      startR: 4,
      endR: 40,
      color: '#FDE047',
      lineWidth: 2.2,
      age: 0,
      life: 0.34,
      squashY: 1,
    });

    const colors = ['#34D399', '#FDE047', '#FFFFFF', palette.accent, palette.secondary];
    for (let i = 0; i < 20; i++) {
      const angle = -Math.PI * 0.5 + this.range(-1.1, 1.1);
      const speed = this.range(95, 270);
      this.pushParticle({
        x: x + this.range(-8, 8),
        y: y - this.range(10, 42),
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        gravity: 320,
        drag: 0.94,
        size: this.range(2.6, 5.0),
        color: colors[i % colors.length],
        alpha: 0.98,
        age: 0,
        life: this.range(0.45, 0.8),
        rot: this.range(0, Math.PI * 2),
        vRot: this.range(-11, 11),
        shape: i % 3 === 0 ? 'confetti' : 'star',
      });
    }
  }

  emitStyleSwapWave(x: number, y: number, palette: StylePalette): void {
    this.pushRing({
      x,
      y,
      startR: 12,
      endR: 110,
      color: palette.accent,
      lineWidth: 3.5,
      age: 0,
      life: 0.38,
      squashY: 1,
    });

    const colors = [
      palette.primary,
      palette.secondary,
      palette.accent,
      palette.stickerBorder,
      '#FFFFFF',
    ];
    for (let i = 0; i < 26; i++) {
      const angle = (i / 26) * Math.PI * 2 + this.range(-0.14, 0.14);
      const speed = this.range(120, 340);
      this.pushParticle({
        x: x + Math.cos(angle) * 10,
        y: y + Math.sin(angle) * 10,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - 30,
        gravity: 240,
        drag: 0.93,
        size: this.range(2.8, 5.2),
        color: colors[i % colors.length],
        alpha: 0.96,
        age: 0,
        life: this.range(0.38, 0.72),
        rot: this.range(0, Math.PI * 2),
        vRot: this.range(-14, 14),
        shape: i % 2 === 0 ? 'confetti' : 'star',
      });
    }
  }

  emitHazardBonk(x: number, y: number, palette: StylePalette): void {
    this.pushRing({
      x,
      y,
      startR: 8,
      endR: 54,
      color: '#EF4444',
      lineWidth: 3.5,
      age: 0,
      life: 0.3,
      squashY: 1,
    });

    const colors = ['#EF4444', '#FBBF24', '#FFFFFF', palette.accent];
    for (let i = 0; i < 16; i++) {
      const angle = (i / 16) * Math.PI * 2 + this.range(-0.2, 0.2);
      const speed = this.range(110, 270);
      this.pushParticle({
        x,
        y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - 40,
        gravity: 390,
        drag: 0.92,
        size: this.range(2.8, 5.0),
        color: colors[i % colors.length],
        alpha: 1,
        age: 0,
        life: this.range(0.32, 0.56),
        rot: this.range(0, Math.PI * 2),
        vRot: this.range(-14, 14),
        shape: i % 2 === 0 ? 'star' : 'spark',
      });
    }
  }

  emitGoalFirework(x: number, y: number, palette: StylePalette, bigBurst = false): void {
    if (bigBurst) {
      this.pushRing({
        x,
        y,
        startR: 12,
        endR: 96,
        color: '#FDE047',
        lineWidth: 3.5,
        age: 0,
        life: 0.5,
        squashY: 1,
      });
    }

    const colors = ['#FDE047', '#F59E0B', palette.accent, palette.primary, '#34D399', '#FFFFFF'];
    const count = bigBurst ? 28 : 10;
    for (let i = 0; i < count; i++) {
      const angle = bigBurst
        ? (i / count) * Math.PI * 2 + this.range(-0.18, 0.18)
        : -Math.PI * 0.5 + this.range(-0.85, 0.85);
      const speed = bigBurst ? this.range(110, 310) : this.range(120, 260);
      this.pushParticle({
        x: x + this.range(-14, 14),
        y: y + this.range(-10, 10),
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - (bigBurst ? 60 : 40),
        gravity: 260,
        drag: 0.95,
        size: this.range(2.8, 5.2),
        color: colors[i % colors.length],
        alpha: 0.96,
        age: 0,
        life: this.range(0.65, 1.25),
        rot: this.range(0, Math.PI * 2),
        vRot: this.range(-10, 10),
        shape: i % 3 === 0 ? 'star' : 'confetti',
      });
    }
  }

  emitMugSteam(x: number, y: number, palette: StylePalette): void {
    this.pushParticle({
      x: x + this.range(-8, 8),
      y: y + this.range(-2, 2),
      vx: this.range(-12, 12),
      vy: -this.range(26, 48),
      gravity: -18,
      drag: 0.96,
      size: this.range(2.2, 4.2),
      color: palette.stickerBorder,
      alpha: this.range(0.36, 0.58),
      age: 0,
      life: this.range(0.55, 0.95),
      rot: this.range(0, Math.PI * 2),
      vRot: this.range(-2, 2),
      shape: 'steam',
    });
  }

  emitHazardMicroSpark(
    x: number,
    y: number,
    mode: 'spark' | 'steam',
    palette: StylePalette,
  ): void {
    if (mode === 'steam') {
      this.pushParticle({
        x: x + this.range(-5, 5),
        y: y + this.range(-4, 2),
        vx: this.range(-10, 14),
        vy: -this.range(28, 54),
        gravity: -14,
        drag: 0.96,
        size: this.range(2.2, 4.0),
        color: '#FFFFFF',
        alpha: this.range(0.34, 0.55),
        age: 0,
        life: this.range(0.45, 0.78),
        rot: 0,
        vRot: 0,
        shape: 'steam',
      });
      return;
    }

    const angle = this.range(0, Math.PI * 2);
    const speed = this.range(32, 95);
    this.pushParticle({
      x: x + this.range(-10, 10),
      y: y + this.range(-10, 10),
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed - 18,
      gravity: 160,
      drag: 0.9,
      size: this.range(1.8, 3.4),
      color: this.rand() > 0.45 ? '#FDE047' : palette.accent,
      alpha: 0.9,
      age: 0,
      life: this.range(0.18, 0.34),
      rot: angle,
      vRot: this.range(-8, 8),
      shape: 'spark',
    });
  }

  render(
    ctx: CanvasRenderingContext2D,
    cameraX: number,
    viewportW: number,
    viewportH: number,
  ): void {
    if (this.rings.length === 0 && this.particles.length === 0) return;

    ctx.save();

    // 1. Expanding shockwave / pickup rings
    for (const r of this.rings) {
      const sx = r.x - cameraX;
      if (sx < -140 || sx > viewportW + 140) continue;
      const t = Math.min(1, r.age / Math.max(0.001, r.life));
      const ease = 1 - Math.pow(1 - t, 3);
      const radius = r.startR + (r.endR - r.startR) * ease;
      const alpha = (1 - t) * 0.82;
      if (alpha <= 0.01) continue;

      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.strokeStyle = r.color;
      ctx.lineWidth = Math.max(0.8, r.lineWidth * (1 - t * 0.75));
      ctx.beginPath();
      ctx.ellipse(sx, r.y, radius, radius * r.squashY, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // 2. Micro-particles (strictly < 6px)
    for (const p of this.particles) {
      const sx = p.x - cameraX;
      if (sx < -24 || sx > viewportW + 24 || p.y < -24 || p.y > viewportH + 24) continue;

      const t = Math.min(1, p.age / Math.max(0.001, p.life));
      const fade = p.shape === 'steam' ? Math.sin(t * Math.PI) : 1 - t * t;
      const alpha = p.alpha * fade;
      if (alpha <= 0.015) continue;

      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.fillStyle = p.color;

      if (p.shape === 'circle') {
        const rad = p.size * (1 - t * 0.45);
        ctx.beginPath();
        ctx.arc(sx, p.y, rad, 0, Math.PI * 2);
        ctx.fill();
      } else if (p.shape === 'steam') {
        const rad = p.size * (0.75 + t * 0.6);
        const driftX = Math.sin(p.age * 7.5 + p.rot) * 3.5;
        ctx.beginPath();
        ctx.arc(sx + driftX, p.y, Math.min(MAX_PARTICLE_SIZE, rad), 0, Math.PI * 2);
        ctx.fill();
      } else if (p.shape === 'confetti') {
        ctx.translate(sx, p.y);
        ctx.rotate(p.rot);
        const flip = Math.cos(p.age * 14 + p.rot);
        const w = p.size * 1.1;
        const h = Math.max(1.2, p.size * 0.62 * Math.abs(flip));
        ctx.fillRect(-w * 0.5, -h * 0.5, w, h);
      } else if (p.shape === 'spark') {
        ctx.translate(sx, p.y);
        ctx.rotate(p.rot);
        const len = p.size * (1.2 - t * 0.4);
        ctx.beginPath();
        ctx.moveTo(-len, 0);
        ctx.lineTo(0, -p.size * 0.38);
        ctx.lineTo(len, 0);
        ctx.lineTo(0, p.size * 0.38);
        ctx.closePath();
        ctx.fill();
      } else {
        // 4-point micro-star
        ctx.translate(sx, p.y);
        ctx.rotate(p.rot);
        const outer = p.size * (1.05 - t * 0.35);
        const inner = outer * 0.36;
        ctx.beginPath();
        for (let k = 0; k < 8; k++) {
          const rad = k % 2 === 0 ? outer : inner;
          const a = (k * Math.PI) / 4;
          const px = Math.cos(a) * rad;
          const py = Math.sin(a) * rad;
          if (k === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.closePath();
        ctx.fill();
      }

      ctx.restore();
    }

    ctx.restore();
  }
}
