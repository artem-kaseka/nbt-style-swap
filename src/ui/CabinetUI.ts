import { BUILTIN_LEVELS } from '@/game/levels';
import type {
  GameSnapshot,
  SheetArrivalState,
  SheetSlot,
  StylePack,
  UiAssetsManifest,
} from '@/game/types';

export interface CabinetUIHandlers {
  onSelectPreset: (styleId: string) => void;
  onDropImageFile: (file: File, pitch: string) => void;
  onToggleMode: (mode: 'cached' | 'live') => void;
  onSelectLevel: (levelId: string) => void;
  onToggleMute: () => boolean;
  onResetLevel: () => void;
  onDragHoverChange: (active: boolean) => void;
  onUserGesture: () => void;
}

const SHORT_STYLE_NAMES: Record<string, string> = {
  'ballpoint-doodle': 'Ballpoint',
  'delft-porcelain': 'Delft',
  'comic-halftone': 'Comic',
  'felt-patch': 'Felt',
  'desk-platformer': 'Desk',
};

const SHORT_LEVEL_NAMES: Record<string, string> = {
  'mug-run-01': 'Lvl 1',
  'desk-platformer-01': 'Lvl 2',
  'skyline-gauntlet-01': 'Lvl 3',
};

/**
 * Pure full-screen game UI:
 * - 100vw × 100vh unobstructed game canvas (zero top bar, zero sidebars, zero toasts)
 * - One slim floating bottom toggle bar: style pills + level toggle + sound toggle + reset
 */
export class CabinetUI {
  readonly canvas: HTMLCanvasElement;

  private readonly root: HTMLElement;
  private readonly handlers: CabinetUIHandlers;
  private readonly shell: HTMLElement;
  private readonly presetListEl: HTMLElement;
  private readonly levelBtn: HTMLButtonElement;
  private readonly muteBtn: HTMLButtonElement;
  private readonly endCardOverlay: HTMLElement;
  private readonly endCardBox: HTMLElement;
  private readonly endTimeEl: HTMLElement;
  private readonly endCollectiblesEl: HTMLElement;
  private readonly endSwapsEl: HTMLElement;
  private readonly nextLevelBtn: HTMLButtonElement;

  private dragDepth = 0;
  private currentLevelId: string;
  private nextLevelTargetId: string;

  constructor(container: HTMLElement, handlers: CabinetUIHandlers) {
    this.root = container;
    this.handlers = handlers;

    const levels = Object.values(BUILTIN_LEVELS);
    this.currentLevelId = levels[0]?.id ?? 'mug-run-01';
    this.nextLevelTargetId = levels[1]?.id ?? this.currentLevelId;

    this.root.innerHTML = `
      <div class="fs-shell" data-testid="cabinet-shell">
        <canvas class="game-canvas" data-ref="game-canvas"></canvas>

        <div class="drop-scrim" aria-hidden="true"></div>

        <nav class="bottom-toggles" aria-label="Style and game toggles">
          <div class="toggle-group" data-ref="preset-list"></div>
          <span class="toggle-sep" aria-hidden="true"></span>
          <button class="util-toggle" type="button" data-ref="level-btn" title="Switch level">Lvl 1</button>
          <button class="util-toggle" type="button" data-ref="mute-btn" title="Toggle sound" aria-label="Toggle sound">🔊</button>
          <button class="util-toggle" type="button" data-ref="reset-btn" title="Reset level (R)" aria-label="Reset level">↻</button>
        </nav>

        <div class="end-card-overlay" data-ref="end-card-overlay">
          <div class="end-card-box" data-ref="end-card-box">
            <div class="end-card-title">LEVEL CLEAR</div>
            <div class="end-card-stats">
              <div class="stat-tile">
                <span class="stat-num" data-ref="end-time">0.0s</span>
                <span class="stat-lbl">Time</span>
              </div>
              <div class="stat-tile stat-tile-gold">
                <span class="stat-num" data-ref="end-collectibles">★ 0/0</span>
                <span class="stat-lbl">Stars</span>
              </div>
              <div class="stat-tile">
                <span class="stat-num" data-ref="end-swaps">0</span>
                <span class="stat-lbl">Swaps</span>
              </div>
            </div>
            <div class="end-card-actions">
              <button class="end-btn-primary" type="button" data-ref="replay-btn">PLAY AGAIN</button>
              <button class="end-btn-secondary" type="button" data-ref="next-level-btn">NEXT LEVEL</button>
            </div>
          </div>
        </div>
      </div>
    `;

    this.shell = this.q('[data-testid="cabinet-shell"]');
    this.canvas = this.q('[data-ref="game-canvas"]') as HTMLCanvasElement;
    this.presetListEl = this.q('[data-ref="preset-list"]');
    this.levelBtn = this.q('[data-ref="level-btn"]') as HTMLButtonElement;
    this.muteBtn = this.q('[data-ref="mute-btn"]') as HTMLButtonElement;
    this.endCardOverlay = this.q('[data-ref="end-card-overlay"]');
    this.endCardBox = this.q('[data-ref="end-card-box"]');
    this.endTimeEl = this.q('[data-ref="end-time"]');
    this.endCollectiblesEl = this.q('[data-ref="end-collectibles"]');
    this.endSwapsEl = this.q('[data-ref="end-swaps"]');
    this.nextLevelBtn = this.q('[data-ref="next-level-btn"]') as HTMLButtonElement;

    this.syncLevelSelection(this.currentLevelId);
    this.bindInteractions();
  }

  private q(selector: string): HTMLElement {
    const el = this.root.querySelector(selector);
    if (!el) throw new Error(`Missing UI element: ${selector}`);
    return el as HTMLElement;
  }

  private bindInteractions(): void {
    const unlock = () => this.handlers.onUserGesture();
    this.root.addEventListener('pointerdown', unlock, { passive: true });
    window.addEventListener('keydown', unlock, { passive: true });

    // Cycle level toggle
    this.levelBtn.addEventListener('click', () => {
      this.hideEndCard();
      const target = this.nextLevelTargetId;
      this.syncLevelSelection(target);
      this.handlers.onSelectLevel(target);
      this.levelBtn.blur();
    });

    // Sound toggle
    this.muteBtn.addEventListener('click', () => {
      const muted = this.handlers.onToggleMute();
      this.muteBtn.textContent = muted ? '🔇' : '🔊';
      this.muteBtn.classList.toggle('muted', muted);
      this.muteBtn.blur();
    });

    // Reset toggle
    const resetBtn = this.q('[data-ref="reset-btn"]') as HTMLButtonElement;
    resetBtn.addEventListener('click', () => {
      this.hideEndCard();
      this.handlers.onResetLevel();
      resetBtn.blur();
    });

    // End card actions
    this.q('[data-ref="replay-btn"]').addEventListener('click', () => {
      this.hideEndCard();
      this.handlers.onResetLevel();
    });
    this.nextLevelBtn.addEventListener('click', () => {
      this.hideEndCard();
      const targetId = this.nextLevelTargetId;
      this.syncLevelSelection(targetId);
      this.handlers.onSelectLevel(targetId);
    });

    // Drag & drop any image anywhere on the full-screen canvas
    this.shell.addEventListener('dragenter', (e) => {
      e.preventDefault();
      this.dragDepth += 1;
      this.setDragVisual(true);
    });
    this.shell.addEventListener('dragover', (e) => {
      e.preventDefault();
      if (e.dataTransfer) {
        e.dataTransfer.dropEffect = 'copy';
      }
    });
    this.shell.addEventListener('dragleave', (e) => {
      e.preventDefault();
      this.dragDepth = Math.max(0, this.dragDepth - 1);
      if (this.dragDepth === 0) {
        this.setDragVisual(false);
      }
    });
    this.shell.addEventListener('drop', (e) => {
      e.preventDefault();
      this.dragDepth = 0;
      this.setDragVisual(false);

      const dt = e.dataTransfer;
      if (!dt) return;

      const presetId = dt.getData('text/x-style-swap-id');
      if (presetId) {
        this.handlers.onSelectPreset(presetId);
        return;
      }

      const file = dt.files?.[0];
      if (file) {
        this.handlers.onDropImageFile(file, 'A mug-sized hero dodges roasted coffee beans');
      }
    });
  }

  private setDragVisual(active: boolean): void {
    this.shell.classList.toggle('drag-active', active);
    this.handlers.onDragHoverChange(active);
  }

  applyUiAssets(uiAssets: UiAssetsManifest): void {
    if (!uiAssets.endCardBackdrop.placeholder && uiAssets.endCardBackdrop.url) {
      this.endCardBox.style.backgroundImage = `linear-gradient(180deg, rgba(11,14,22,0.52), rgba(11,14,22,0.88)), url(${uiAssets.endCardBackdrop.url})`;
    } else {
      this.endCardBox.style.backgroundImage = '';
    }
  }

  renderPresetDeck(styles: StylePack[], activeStyleId: string): void {
    this.presetListEl.innerHTML = '';
    styles.slice(0, 6).forEach((pack, idx) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `style-pill${pack.id === activeStyleId ? ' active' : ''}`;
      btn.dataset.styleId = pack.id;
      btn.draggable = true;
      btn.style.setProperty('--pill-accent', pack.manifest.palette.accent);
      btn.style.setProperty('--pill-primary', pack.manifest.palette.primary);
      btn.title = `${pack.name} (${idx + 1})`;

      const ref = pack.assets.referenceImage;
      const thumbHtml =
        ref && !ref.placeholder && ref.url
          ? `<img src="${ref.url}" alt="${escapeHtml(pack.name)}" />`
          : `<span class="style-pill-swatch" style="background:${pack.manifest.palette.primary}"></span>`;

      const shortName = SHORT_STYLE_NAMES[pack.id] ?? pack.name;
      btn.innerHTML = `
        <span class="style-pill-thumb">${thumbHtml}</span>
        <span class="style-pill-name">${escapeHtml(shortName)}</span>
      `;

      btn.addEventListener('click', () => {
        this.flashPresetCard(pack.id);
        this.handlers.onSelectPreset(pack.id);
        btn.blur();
      });
      btn.addEventListener('dragstart', (e) => {
        e.dataTransfer?.setData('text/x-style-swap-id', pack.id);
      });

      this.presetListEl.appendChild(btn);
    });
  }

  updateActiveStyle(
    pack: StylePack,
    _arrival: SheetArrivalState,
    _speedupLabel: string | null = null,
  ): void {
    const rootStyle = document.documentElement.style;
    rootStyle.setProperty('--accent-primary', pack.manifest.palette.primary);
    rootStyle.setProperty('--accent-glow', pack.manifest.palette.accent);
    rootStyle.setProperty('--accent-secondary', pack.manifest.palette.secondary);

    this.presetListEl.querySelectorAll<HTMLElement>('.style-pill').forEach((card) => {
      card.classList.toggle('active', card.dataset.styleId === pack.id);
    });
  }

  flashPresetCard(styleId: string): void {
    const card = Array.from(this.presetListEl.querySelectorAll<HTMLElement>('.style-pill')).find(
      (el) => el.dataset.styleId === styleId,
    );
    if (!card) return;
    card.classList.remove('slammed');
    void card.offsetWidth;
    card.classList.add('slammed');
  }

  triggerSheetWave(): void {
    // No-op in minimal full-screen UI
  }

  syncLevelSelection(levelId: string): void {
    const levels = Object.values(BUILTIN_LEVELS);
    const idx = levels.findIndex((lvl) => lvl.id === levelId);
    const active = levels[idx >= 0 ? idx : 0];
    const nextLevel = levels[(idx >= 0 ? idx + 1 : 1) % Math.max(1, levels.length)];
    if (active) {
      this.currentLevelId = active.id;
      this.levelBtn.textContent = SHORT_LEVEL_NAMES[active.id] ?? active.name;
      this.levelBtn.title = `Level: ${active.name} (click to switch)`;
    }
    if (nextLevel) {
      this.nextLevelTargetId = nextLevel.id;
      this.nextLevelBtn.textContent = `NEXT: ${nextLevel.name.toUpperCase()}`;
    }
  }

  updateSheetStrip(_pack: StylePack, _arrival: SheetArrivalState, _litSlot?: SheetSlot): void {
    // No-op in minimal full-screen UI
  }

  updateCollectibles(
    _collected: number,
    _total: number,
    _comboCount = 0,
    _score?: number,
    _pulse = false,
  ): void {
    // No-op in minimal full-screen UI
  }

  updateTelemetry(_snapshot: GameSnapshot): void {
    // No-op in minimal full-screen UI
  }

  pulseDropSlot(): void {
    // No-op in minimal full-screen UI
  }

  showSwapToast(_message: string, _variant: 'default' | 'checkpoint' = 'default'): void {
    // No floating toast banners in minimal full-screen UI
  }

  showEndCard(
    runTimeMs: number,
    swapCount: number,
    _visitedStyleIds: string[],
    collectedCount = 0,
    totalCollectibles = 0,
  ): void {
    this.endTimeEl.textContent = `${(runTimeMs / 1000).toFixed(1)}s`;
    this.endCollectiblesEl.textContent = `★ ${collectedCount}/${totalCollectibles}`;
    this.endSwapsEl.textContent = String(swapCount);
    this.endCardOverlay.classList.add('visible');
  }

  hideEndCard(): void {
    this.endCardOverlay.classList.remove('visible');
  }
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
