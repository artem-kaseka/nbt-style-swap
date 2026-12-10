import { AssetStore } from './assetStore';
import { DEFAULT_LEVEL, parseLevelJson } from './levels';
import {
  createInitialSimulation,
  FIXED_DT_SEC,
  stepSimulation,
  VIEWPORT_HEIGHT,
  VIEWPORT_WIDTH,
} from './physics';
import { cloneStylePack, PLACEHOLDER_STYLE_PACKS } from './placeholders';
import { GameRenderer } from './renderer';
import type {
  GameEvent,
  GameSnapshot,
  InputState,
  LevelDefinition,
  SheetArrivalState,
  SheetSlot,
  SimulationState,
  SpriteSheetAsset,
  StripAsset,
  StyleManifest,
  StylePack,
  StylePhysics,
  StyleSynthProfile,
  SwapOptions,
  TransitionState,
} from './types';

export type GameEventListener = (event: GameEvent) => void;

interface PendingStageTask {
  triggerAtElapsedMs: number;
  run: () => void;
}

/**
 * Main 2D platformer engine:
 * - Fixed 60 fps simulation (zero pause during style swaps)
 * - Supports real-time RAF loop AND deterministic stepFrame(dtMs) for Playwright recording
 * - Supports instant and progressive sheet-by-sheet mid-jump style hot-swap
 */
export class GameEngine {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly assets: AssetStore;
  private readonly renderer: GameRenderer;

  private state: SimulationState;
  private activePack: StylePack;
  private transition: TransitionState;
  private sheetArrival: SheetArrivalState;

  private readonly keyboardInput: InputState = { left: false, right: false, jump: false };
  private readonly overrideInput: Partial<InputState> = {};
  private readonly listeners = new Set<GameEventListener>();
  private readonly stageTasks: PendingStageTask[] = [];

  private rafId: number | null = null;
  private lastRafTimeMs = 0;
  private accumulatorSec = 0;
  private frameCount = 0;
  private fps = 60;
  private fpsAccumMs = 0;
  private fpsFrames = 0;
  private deterministicClock = false;

  private dragOverActive = false;
  private dropFlashAlpha = 0;
  private activeLatencyMs = 0;
  private speedupLabel: string | null = null;
  private disposed = false;
  private renderViewportW = VIEWPORT_WIDTH;
  private renderViewportH = VIEWPORT_HEIGHT;
  private renderScale = 1;

  constructor(canvas: HTMLCanvasElement, initialPack?: StylePack, initialLevel?: LevelDefinition) {
    this.canvas = canvas;
    this.canvas.width = VIEWPORT_WIDTH;
    this.canvas.height = VIEWPORT_HEIGHT;

    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Could not initialize 2D canvas context');
    }
    this.ctx = ctx;
    this.assets = new AssetStore();
    this.renderer = new GameRenderer(this.assets);

    this.activePack = cloneStylePack(initialPack ?? PLACEHOLDER_STYLE_PACKS[0]);
    this.activeLatencyMs = this.activePack.latencyMs;
    this.assets.preloadPack(this.activePack);

    const level = initialLevel ?? DEFAULT_LEVEL;
    this.state = createInitialSimulation(level, this.activePack.id);
    this.transition = {
      active: false,
      fromPack: null,
      progress: 1,
      durationMs: 360,
      originScreenX: VIEWPORT_WIDTH * 0.5,
      originScreenY: VIEWPORT_HEIGHT * 0.5,
    };
    this.sheetArrival = {
      spriteSheet: { status: 'ready', latencyMs: this.activePack.latencyMs },
      backdropStrip: { status: 'ready', latencyMs: this.activePack.latencyMs },
      terrainStrip: {
        status: this.activePack.assets.terrainStrip ? 'ready' : 'idle',
        latencyMs: this.activePack.assets.terrainStrip ? this.activePack.latencyMs : null,
      },
    };

    this.attachKeyboardListeners();
    this.syncCanvasViewport();
    if (typeof window !== 'undefined') {
      window.addEventListener('resize', this.handleResize, { passive: true });
    }
    this.renderFrame();
  }

  private readonly handleResize = (): void => {
    this.syncCanvasViewport();
    this.renderFrame();
  };

  private syncCanvasViewport(): void {
    const cssW = this.canvas.clientWidth || (typeof window !== 'undefined' ? window.innerWidth : VIEWPORT_WIDTH);
    const cssH = this.canvas.clientHeight || (typeof window !== 'undefined' ? window.innerHeight : VIEWPORT_HEIGHT);
    if (cssW <= 0 || cssH <= 0) return;

    const dpr = typeof window !== 'undefined' ? Math.min(window.devicePixelRatio || 1, 2) : 1;
    const pixelW = Math.max(320, Math.round(cssW * dpr));
    const pixelH = Math.max(240, Math.round(cssH * dpr));

    if (this.canvas.width !== pixelW || this.canvas.height !== pixelH) {
      this.canvas.width = pixelW;
      this.canvas.height = pixelH;
    }

    this.renderViewportH = VIEWPORT_HEIGHT;
    this.renderScale = pixelH / VIEWPORT_HEIGHT;
    this.renderViewportW = Math.max(640, pixelW / this.renderScale);
  }

  onEvent(listener: GameEventListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private emit(event: GameEvent): void {
    for (const listener of this.listeners) {
      listener(event);
    }
  }

  start(): void {
    if (this.rafId !== null || this.deterministicClock || this.disposed) return;
    this.lastRafTimeMs = performance.now();
    const tick = (now: number) => {
      if (this.disposed || this.deterministicClock) {
        this.rafId = null;
        return;
      }
      const rawDtMs = Math.min(50, Math.max(0, now - this.lastRafTimeMs));
      this.lastRafTimeMs = now;
      this.advance(rawDtMs);
      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  stop(): void {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  destroy(): void {
    this.disposed = true;
    this.stop();
    this.detachKeyboardListeners();
  }

  setDeterministicClock(enabled: boolean): void {
    this.deterministicClock = enabled;
    if (enabled) {
      this.stop();
      this.accumulatorSec = 0;
    } else {
      this.start();
    }
  }

  /**
   * Advances simulation + staged style arrivals + animations by exact `dtMs` and draws one frame.
   * Used by Playwright frame-by-frame capture and unit tests.
   */
  stepFrame(dtMs: number = 1000 / 60): GameSnapshot {
    this.advance(dtMs);
    return this.getSnapshot();
  }

  private advance(dtMs: number): void {
    // Update FPS tracker
    this.fpsAccumMs += dtMs;
    this.fpsFrames += 1;
    if (this.fpsAccumMs >= 400) {
      this.fps = Math.round((this.fpsFrames * 1000) / Math.max(1, this.fpsAccumMs));
      this.fpsAccumMs = 0;
      this.fpsFrames = 0;
    }

    // Run any due staged style-arrival callbacks (driven by simulation clock so deterministic!)
    const due: PendingStageTask[] = [];
    for (let i = this.stageTasks.length - 1; i >= 0; i--) {
      if (this.stageTasks[i].triggerAtElapsedMs <= this.state.elapsedMs) {
        due.push(this.stageTasks[i]);
        this.stageTasks.splice(i, 1);
      }
    }
    due.sort((a, b) => a.triggerAtElapsedMs - b.triggerAtElapsedMs);
    for (const task of due) {
      task.run();
    }

    const input: InputState = {
      left: this.overrideInput.left ?? this.keyboardInput.left,
      right: this.overrideInput.right ?? this.keyboardInput.right,
      jump: this.overrideInput.jump ?? this.keyboardInput.jump,
    };

    const events: GameEvent[] = [];
    this.accumulatorSec += dtMs / 1000;
    let safety = 0;
    while (this.accumulatorSec >= FIXED_DT_SEC - 1e-6 && safety < 4) {
      stepSimulation(this.state, input, this.activePack, FIXED_DT_SEC, events);
      this.accumulatorSec = Math.max(0, this.accumulatorSec - FIXED_DT_SEC);
      safety += 1;
    }

    // Transition wipe animation (independent of physics; never pauses physics!)
    if (this.transition.active) {
      this.transition.progress += dtMs / this.transition.durationMs;
      if (this.transition.progress >= 1) {
        this.transition.active = false;
        this.transition.progress = 1;
        this.transition.fromPack = null;
      }
    }

    if (this.dropFlashAlpha > 0) {
      this.dropFlashAlpha = Math.max(0, this.dropFlashAlpha - dtMs / 280);
    }

    for (const evt of events) {
      if (evt.type === 'bounce') {
        this.state.cameraShakeMs = Math.max(this.state.cameraShakeMs, 105);
        this.state.cameraShakeMag = Math.max(this.state.cameraShakeMag, 3.8);
      } else if (evt.type === 'goal_reached') {
        this.state.cameraShakeMs = Math.max(this.state.cameraShakeMs, 260);
        this.state.cameraShakeMag = Math.max(this.state.cameraShakeMag, 7.2);
      }
      this.emit(evt);
    }

    this.frameCount += 1;
    this.renderFrame();
  }

  private renderFrame(): void {
    this.syncCanvasViewport();
    this.ctx.setTransform(this.renderScale, 0, 0, this.renderScale, 0, 0);
    this.renderer.render(this.ctx, this.state, this.activePack, this.transition, {
      dragOverActive: this.dragOverActive,
      dropFlashAlpha: this.dropFlashAlpha,
      viewportW: this.renderViewportW,
      viewportH: this.renderViewportH,
    });
    this.ctx.setTransform(1, 0, 0, 1, 0, 0);
  }

  setDragOverActive(active: boolean): void {
    this.dragOverActive = active;
  }

  setInputOverride(partial: Partial<InputState>): void {
    if (partial.left !== undefined) this.overrideInput.left = partial.left;
    if (partial.right !== undefined) this.overrideInput.right = partial.right;
    if (partial.jump !== undefined) this.overrideInput.jump = partial.jump;
  }

  clearInputOverride(): void {
    delete this.overrideInput.left;
    delete this.overrideInput.right;
    delete this.overrideInput.jump;
  }

  getActivePack(): StylePack {
    return this.activePack;
  }

  getSpeedupLabel(): string | null {
    return this.speedupLabel;
  }

  preloadStylePacks(packs: StylePack[]): void {
    for (const pack of packs) {
      this.assets.preloadPack(pack);
    }
  }

  /**
   * Quietly replaces the active boot pack once `/assets/styles/index.json` finishes loading,
   * without incrementing swapCount, triggering a flash, or emitting swap audio.
   */
  refreshActivePackSilently(pack: StylePack): void {
    this.activePack = cloneStylePack(pack);
    this.activeLatencyMs = this.activePack.latencyMs;
    this.assets.preloadPack(this.activePack);
    this.sheetArrival = {
      spriteSheet: { status: 'ready', latencyMs: this.activePack.latencyMs },
      backdropStrip: { status: 'ready', latencyMs: this.activePack.latencyMs },
      terrainStrip: {
        status: this.activePack.assets.terrainStrip ? 'ready' : 'idle',
        latencyMs: this.activePack.assets.terrainStrip ? this.activePack.latencyMs : null,
      },
    };
  }

  /**
   * Hot-swaps a complete StylePack mid-jump WITHOUT pausing or resetting hero physics!
   * When `options.staged` is true, progressively reveals Manifest -> Sprite Sheet ->
   * Parallax Backdrop -> Terrain Strip over simulation time so viewers watch the
   * manifest & 2-3 sheet thumbnails light up live as the world transforms around them.
   */
  swapStyle(nextPackInput: StylePack, options: SwapOptions = {}): void {
    const nextPack = cloneStylePack(nextPackInput);
    if (options.source) nextPack.source = options.source;
    if (options.latencyMs !== undefined) nextPack.latencyMs = options.latencyMs;
    this.speedupLabel = options.speedupLabel ?? null;

    this.assets.preloadPack(nextPack);
    this.stageTasks.length = 0;

    const prevPack = this.activePack;
    const midJump = !this.state.hero.grounded;
    this.dropFlashAlpha = 1;
    this.emit({
      type: 'drop_received',
      label: nextPack.name,
      source: nextPack.source,
    });

    if (!options.staged) {
      this.commitStyleSwap(nextPack, prevPack, midJump, nextPack.latencyMs);
      this.sheetArrival = {
        spriteSheet: { status: 'ready', latencyMs: nextPack.latencyMs },
        backdropStrip: { status: 'ready', latencyMs: nextPack.latencyMs },
        terrainStrip: {
          status: nextPack.assets.terrainStrip ? 'ready' : 'idle',
          latencyMs: nextPack.assets.terrainStrip ? nextPack.latencyMs : null,
        },
      };
      this.emit({ type: 'manifest_ready', pack: nextPack, latencyMs: Math.round(nextPack.latencyMs * 0.25) });
      this.emit({ type: 'sheet_ready', slot: 'spriteSheet', pack: nextPack, latencyMs: Math.round(nextPack.latencyMs * 0.65) });
      this.emit({ type: 'sheet_ready', slot: 'backdropStrip', pack: nextPack, latencyMs: nextPack.latencyMs });
      if (nextPack.assets.terrainStrip) {
        this.emit({ type: 'sheet_ready', slot: 'terrainStrip', pack: nextPack, latencyMs: nextPack.latencyMs });
      }
      return;
    }

    // Progressive staged hot-swap while hero keeps flying seamlessly!
    const interval = options.stageIntervalMs ?? 135;
    const baseTime = this.state.elapsedMs;

    this.sheetArrival = {
      spriteSheet: { status: 'loading', latencyMs: null },
      backdropStrip: { status: 'loading', latencyMs: null },
      terrainStrip: { status: nextPack.assets.terrainStrip ? 'loading' : 'idle', latencyMs: null },
    };

    // Stage 1: Neon manifest arrives + physics/synth rules lock in
    this.stageTasks.push({
      triggerAtElapsedMs: baseTime + Math.round(interval * 0.45),
      run: () => {
        this.applyPartialManifest(nextPack.manifest, nextPack.physics, nextPack.synth, nextPack.name, nextPack.id, nextPack.pitch, nextPack.materialTag);
        this.emit({
          type: 'manifest_ready',
          pack: this.activePack,
          latencyMs: Math.round(nextPack.latencyMs * 0.28),
        });
      },
    });

    // Stage 2: Structured sprite sheet arrives + triggers kinetic mid-jump diagonal wipe!
    this.stageTasks.push({
      triggerAtElapsedMs: baseTime + interval,
      run: () => {
        const snapshotBefore = cloneStylePack(this.activePack);
        this.activePack = {
          ...this.activePack,
          placeholder: nextPack.placeholder,
          source: nextPack.source,
          latencyMs: nextPack.latencyMs,
          assets: {
            ...this.activePack.assets,
            referenceImage: nextPack.assets.referenceImage,
            spriteSheet: nextPack.assets.spriteSheet,
          },
        };
        this.startWipeTransition(snapshotBefore);
        const sheetMs = Math.round(nextPack.latencyMs * 0.62);
        this.sheetArrival.spriteSheet = { status: 'ready', latencyMs: sheetMs };
        this.emit({ type: 'sheet_ready', slot: 'spriteSheet', pack: this.activePack, latencyMs: sheetMs });
      },
    });

    // Stage 3: Seamless parallax backdrop strip arrives
    this.stageTasks.push({
      triggerAtElapsedMs: baseTime + interval * 2,
      run: () => {
        this.activePack = {
          ...this.activePack,
          assets: {
            ...this.activePack.assets,
            backdropStrip: nextPack.assets.backdropStrip,
          },
        };
        const bgMs = Math.round(nextPack.latencyMs * 0.88);
        this.sheetArrival.backdropStrip = { status: 'ready', latencyMs: bgMs };
        this.emit({ type: 'sheet_ready', slot: 'backdropStrip', pack: this.activePack, latencyMs: bgMs });
      },
    });

    // Stage 4: Optional terrain strip + final style swap completion
    this.stageTasks.push({
      triggerAtElapsedMs: baseTime + interval * 2.8,
      run: () => {
        if (nextPack.assets.terrainStrip) {
          this.activePack = {
            ...this.activePack,
            assets: {
              ...this.activePack.assets,
              terrainStrip: nextPack.assets.terrainStrip,
            },
          };
          this.sheetArrival.terrainStrip = { status: 'ready', latencyMs: nextPack.latencyMs };
          this.emit({ type: 'sheet_ready', slot: 'terrainStrip', pack: this.activePack, latencyMs: nextPack.latencyMs });
        }
        this.finishSwapMetadata(nextPack, prevPack.id, midJump, nextPack.latencyMs);
      },
    });
  }

  /**
   * Live-pipeline streaming hooks: worker-pipeline can feed partial stages directly
   * into the running game without ever pausing physics!
   */
  beginLiveSwap(label: string): void {
    this.stageTasks.length = 0;
    this.dropFlashAlpha = 1;
    this.sheetArrival = {
      spriteSheet: { status: 'loading', latencyMs: null },
      backdropStrip: { status: 'loading', latencyMs: null },
      terrainStrip: { status: 'loading', latencyMs: null },
    };
    this.emit({ type: 'drop_received', label, source: 'live' });
  }

  applyLiveManifest(
    manifest: StyleManifest,
    physics: StylePhysics,
    synth: StyleSynthProfile,
    latencyMs: number,
    meta?: { id?: string; name?: string; pitch?: string },
  ): void {
    this.activeLatencyMs = latencyMs;
    this.applyPartialManifest(
      manifest,
      physics,
      synth,
      meta?.name ?? this.activePack.name,
      meta?.id ?? this.activePack.id,
      meta?.pitch ?? this.activePack.pitch,
      synth.preset,
    );
    this.activePack = {
      ...this.activePack,
      source: 'live',
      latencyMs,
    };
    this.emit({ type: 'manifest_ready', pack: this.activePack, latencyMs });
  }

  applyLiveAsset(slot: SheetSlot, asset: SpriteSheetAsset | StripAsset, latencyMs: number): void {
    this.activeLatencyMs = latencyMs;
    const prevSnapshot = cloneStylePack(this.activePack);
    if (slot === 'spriteSheet') {
      this.activePack = {
        ...this.activePack,
        assets: { ...this.activePack.assets, spriteSheet: asset as SpriteSheetAsset },
      };
      this.startWipeTransition(prevSnapshot);
    } else if (slot === 'backdropStrip') {
      this.activePack = {
        ...this.activePack,
        assets: { ...this.activePack.assets, backdropStrip: asset as StripAsset },
      };
    } else {
      this.activePack = {
        ...this.activePack,
        assets: { ...this.activePack.assets, terrainStrip: asset as StripAsset },
      };
    }
    this.assets.preloadPack(this.activePack);
    this.sheetArrival[slot] = { status: 'ready', latencyMs };
    this.emit({ type: 'sheet_ready', slot, pack: this.activePack, latencyMs });
  }

  completeLiveSwap(pack: StylePack, totalLatencyMs: number): void {
    const prevId = this.activePack.id;
    const midJump = !this.state.hero.grounded;
    const prevSnapshot = cloneStylePack(this.activePack);
    this.activePack = cloneStylePack(pack);
    this.activePack.latencyMs = totalLatencyMs;
    this.assets.preloadPack(this.activePack);
    if (!this.transition.active) {
      this.startWipeTransition(prevSnapshot);
    }
    this.finishSwapMetadata(this.activePack, prevId, midJump, totalLatencyMs);
  }

  private applyPartialManifest(
    manifest: StyleManifest,
    physics: StylePhysics,
    synth: StyleSynthProfile,
    name: string,
    id: string,
    pitch: string,
    materialTag: StylePack['materialTag'],
  ): void {
    this.activePack = {
      ...this.activePack,
      id,
      name,
      pitch,
      materialTag,
      manifest,
      physics,
      synth,
    };
  }

  private commitStyleSwap(
    nextPack: StylePack,
    prevPack: StylePack,
    midJump: boolean,
    latencyMs: number,
  ): void {
    this.activePack = nextPack;
    this.startWipeTransition(prevPack);
    this.finishSwapMetadata(nextPack, prevPack.id, midJump, latencyMs);
  }

  private startWipeTransition(fromPack: StylePack): void {
    const heroScreenX = this.state.hero.x - this.state.cameraX + this.state.hero.w * 0.5;
    const heroScreenY = this.state.hero.y + this.state.hero.h * 0.5;
    this.transition = {
      active: true,
      fromPack,
      progress: 0,
      durationMs: 360,
      originScreenX: heroScreenX,
      originScreenY: heroScreenY,
    };
    this.state.cameraShakeMs = Math.max(this.state.cameraShakeMs, 115);
    this.state.cameraShakeMag = Math.max(this.state.cameraShakeMag, 4.5);
  }

  private finishSwapMetadata(
    pack: StylePack,
    previousStyleId: string,
    midJump: boolean,
    latencyMs: number,
  ): void {
    this.activeLatencyMs = latencyMs;
    this.state.swapCount += 1;
    if (!this.state.visitedStyleIds.includes(pack.id)) {
      this.state.visitedStyleIds.push(pack.id);
    }
    this.emit({
      type: 'style_swapped',
      pack,
      previousStyleId,
      midJump,
      latencyMs,
    });
  }

  loadLevel(levelOrJson: LevelDefinition | unknown): void {
    const level = parseLevelJson(levelOrJson);
    this.state = createInitialSimulation(level, this.activePack.id);
    this.emit({ type: 'level_reset', levelId: level.id });
    this.renderFrame();
  }

  resetLevel(): void {
    this.state = createInitialSimulation(this.state.level, this.activePack.id);
    this.emit({ type: 'level_reset', levelId: this.state.level.id });
    this.renderFrame();
  }

  getSnapshot(): GameSnapshot {
    const hero = this.state.hero;
    const level = this.state.level;
    const levelProgress = Math.max(
      0,
      Math.min(1, (hero.x - level.spawn.x) / Math.max(1, level.goal.x - level.spawn.x)),
    );

    return {
      elapsedMs: this.state.elapsedMs,
      runTimeMs: this.state.runTimeMs,
      frameCount: this.frameCount,
      fps: this.fps,
      activeStyleId: this.activePack.id,
      activeStyleName: this.activePack.name,
      activeStyleSource: this.activePack.source,
      activeLatencyMs: this.activeLatencyMs,
      placeholder: this.activePack.placeholder,
      levelId: level.id,
      goalReached: this.state.goalReached,
      swapCount: this.state.swapCount,
      visitedStyleIds: [...this.state.visitedStyleIds],
      score: this.state.score,
      collectedCount: this.state.collectedCount,
      totalCollectibles: this.state.totalCollectibles,
      comboCount: this.state.comboCount,
      activeCheckpointId: this.state.activeCheckpointId,
      hero: {
        x: hero.x,
        y: hero.y,
        vx: hero.vx,
        vy: hero.vy,
        grounded: hero.grounded,
        facing: hero.facing,
        scaleX: hero.scaleX,
        scaleY: hero.scaleY,
        tiltRad: hero.tiltRad,
        runPhase: hero.runPhase,
        skidActive: hero.skidActive,
        landingImpact: hero.landingImpact,
        bounceSpinRad: hero.bounceSpinRad,
      },
      cameraX: this.state.cameraX,
      hitStopMs: this.state.hitStopMs,
      transitionActive: this.transition.active,
      transitionProgress: this.transition.progress,
      levelProgress,
      sheetArrival: {
        spriteSheet: { ...this.sheetArrival.spriteSheet },
        backdropStrip: { ...this.sheetArrival.backdropStrip },
        terrainStrip: { ...this.sheetArrival.terrainStrip },
      },
    };
  }

  private readonly handleKeyDown = (e: KeyboardEvent): void => {
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) {
      return;
    }
    switch (e.code) {
      case 'ArrowLeft':
      case 'KeyA':
        this.keyboardInput.left = true;
        break;
      case 'ArrowRight':
      case 'KeyD':
        this.keyboardInput.right = true;
        break;
      case 'Space':
      case 'ArrowUp':
      case 'KeyW':
      case 'KeyZ':
        e.preventDefault();
        this.keyboardInput.jump = true;
        break;
      case 'KeyR':
        this.resetLevel();
        break;
      default:
        break;
    }
  };

  private readonly handleKeyUp = (e: KeyboardEvent): void => {
    switch (e.code) {
      case 'ArrowLeft':
      case 'KeyA':
        this.keyboardInput.left = false;
        break;
      case 'ArrowRight':
      case 'KeyD':
        this.keyboardInput.right = false;
        break;
      case 'Space':
      case 'ArrowUp':
      case 'KeyW':
      case 'KeyZ':
        this.keyboardInput.jump = false;
        break;
      default:
        break;
    }
  };

  private readonly handleWindowBlur = (): void => {
    this.keyboardInput.left = false;
    this.keyboardInput.right = false;
    this.keyboardInput.jump = false;
  };

  private attachKeyboardListeners(): void {
    if (typeof window === 'undefined') return;
    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);
    window.addEventListener('blur', this.handleWindowBlur);
  }

  private detachKeyboardListeners(): void {
    if (typeof window === 'undefined') return;
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    window.removeEventListener('blur', this.handleWindowBlur);
  }
}
