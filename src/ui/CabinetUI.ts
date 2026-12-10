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
  'delft-porcelain': 'Delft Mug',
  'comic-halftone': 'Comic',
  'felt-patch': 'Felt',
  'desk-platformer': 'Desk',
};

/**
 * Full-screen game UI with a clean, minimal floating style switcher:
 * - 100vw × 100vh edge-to-edge playable canvas (zero panels crowding the game)
 * - Compact floating top-left HUD (collectibles + level picker) and top-right utility buttons
 * - Sleek bottom-center style switcher dock (click or keys 1–5, or drag-drop any image anywhere)
 */
export class CabinetUI {
  readonly canvas: HTMLCanvasElement;

  private readonly root: HTMLElement;
  private readonly handlers: CabinetUIHandlers;
  private readonly shell: HTMLElement;
  private readonly fileInput: HTMLInputElement;
  private readonly presetListEl: HTMLElement;
  private readonly collectiblesPillEl: HTMLElement;
  private readonly collectiblesCountEl: HTMLElement;
  private readonly collectiblesComboEl: HTMLElement;
  private readonly muteBtn: HTMLButtonElement;
  private readonly fullscreenBtn: HTMLButtonElement;
  private readonly levelSelect: HTMLSelectElement;
  private readonly swapToastEl: HTMLElement;
  private readonly endCardOverlay: HTMLElement;
  private readonly endCardBox: HTMLElement;
  private readonly endTimeEl: HTMLElement;
  private readonly endCollectiblesEl: HTMLElement;
  private readonly endSwapsEl: HTMLElement;
  private readonly endStylesCountEl: HTMLElement;
  private readonly endVisitedEl: HTMLElement;
  private readonly nextLevelBtn: HTMLButtonElement;

  private toastTimer: number | null = null;
  private dragDepth = 0;
  private lastCollectedCount = 0;
  private nextLevelTargetId: string;

  constructor(container: HTMLElement, handlers: CabinetUIHandlers) {
    this.root = container;
    this.handlers = handlers;

    this.root.innerHTML = `
      <div class="fs-shell" data-testid="cabinet-shell">
        <canvas class="game-canvas" data-ref="game-canvas"></canvas>

        <div class="drop-scrim" data-ref="drop-scrim" aria-hidden="true">
          <div class="drop-scrim-pill">DROP IMAGE TO RESKIN WORLD</div>
        </div>

        <header class="fs-topbar">
          <div class="fs-hud-left">
            <div class="collectibles-pill" data-ref="collectibles-pill" data-testid="collectibles-pill" title="Collectibles">
              <span class="collect-star" aria-hidden="true">★</span>
              <span data-ref="collectibles-count">0/0</span>
              <span class="collect-combo" data-ref="collectibles-combo" hidden>×2</span>
            </div>

            <select class="fs-select" data-ref="level-select" aria-label="Select Level">
              ${Object.values(BUILTIN_LEVELS)
                .map((lvl) => `<option value="${lvl.id}">${lvl.name}</option>`)
                .join('')}
            </select>
          </div>

          <div class="fs-hud-right">
            <button class="fs-icon-btn" type="button" data-ref="upload-btn" title="Drop or upload a custom image">
              + Image
            </button>
            <button class="fs-icon-btn" type="button" data-ref="mute-btn" title="Toggle Web Audio synth">
              Sound: ON
            </button>
            <button class="fs-icon-btn" type="button" data-ref="reset-btn" title="Reset level (R)">
              Reset
            </button>
            <button class="fs-icon-btn" type="button" data-ref="fullscreen-btn" title="Toggle browser fullscreen (F)">
              ⛶
            </button>
          </div>
        </header>

        <div class="swap-toast" data-ref="swap-toast">STYLE LOCKED</div>

        <nav class="style-dock" aria-label="Style Switcher">
          <div class="style-dock-pills" data-ref="preset-list"></div>
          <div class="style-dock-hint">
            <kbd>A</kbd><kbd>D</kbd> Move · <kbd>SPACE</kbd> Jump · <kbd>1</kbd>–<kbd>5</kbd> Style · Drop any image
          </div>
        </nav>

        <input type="file" accept="image/*" hidden data-ref="file-input" />

        <div class="end-card-overlay" data-ref="end-card-overlay">
          <div class="end-card-box" data-ref="end-card-box">
            <div class="end-card-kicker">LEVEL CLEAR</div>
            <div class="end-card-title">YOUR MUG IS NOW A GAME</div>
            <div class="end-card-stats">
              <div class="stat-tile" style="--tile-idx:0;">
                <span class="stat-num" data-ref="end-time">0.0s</span>
                <span class="stat-lbl">Run Time</span>
              </div>
              <div class="stat-tile stat-tile-gold" style="--tile-idx:1;">
                <span class="stat-num" data-ref="end-collectibles">★ 0 / 0</span>
                <span class="stat-lbl">Collectibles</span>
              </div>
              <div class="stat-tile" style="--tile-idx:2;">
                <span class="stat-num" data-ref="end-swaps">0</span>
                <span class="stat-lbl">Style Swaps</span>
              </div>
              <div class="stat-tile" style="--tile-idx:3;">
                <span class="stat-num" data-ref="end-styles-count">1</span>
                <span class="stat-lbl">Worlds</span>
              </div>
            </div>
            <div class="end-card-visited" data-ref="end-visited"></div>
            <div class="end-card-actions">
              <button class="end-btn-primary" type="button" data-ref="replay-btn">PLAY AGAIN [R]</button>
              <button class="end-btn-secondary" type="button" data-ref="next-level-btn">NEXT LEVEL</button>
            </div>
          </div>
        </div>
      </div>
    `;

    this.shell = this.q('[data-testid="cabinet-shell"]');
    this.canvas = this.q('[data-ref="game-canvas"]') as HTMLCanvasElement;
    this.fileInput = this.q('[data-ref="file-input"]') as HTMLInputElement;
    this.presetListEl = this.q('[data-ref="preset-list"]');
    this.collectiblesPillEl = this.q('[data-ref="collectibles-pill"]');
    this.collectiblesCountEl = this.q('[data-ref="collectibles-count"]');
    this.collectiblesComboEl = this.q('[data-ref="collectibles-combo"]');
    this.muteBtn = this.q('[data-ref="mute-btn"]') as HTMLButtonElement;
    this.fullscreenBtn = this.q('[data-ref="fullscreen-btn"]') as HTMLButtonElement;
    this.levelSelect = this.q('[data-ref="level-select"]') as HTMLSelectElement;
    this.swapToastEl = this.q('[data-ref="swap-toast"]');
    this.endCardOverlay = this.q('[data-ref="end-card-overlay"]');
    this.endCardBox = this.q('[data-ref="end-card-box"]');
    this.endTimeEl = this.q('[data-ref="end-time"]');
    this.endCollectiblesEl = this.q('[data-ref="end-collectibles"]');
    this.endSwapsEl = this.q('[data-ref="end-swaps"]');
    this.endStylesCountEl = this.q('[data-ref="end-styles-count"]');
    this.endVisitedEl = this.q('[data-ref="end-visited"]');
    this.nextLevelBtn = this.q('[data-ref="next-level-btn"]') as HTMLButtonElement;

    const levels = Object.values(BUILTIN_LEVELS);
    this.nextLevelTargetId = levels[1]?.id ?? levels[0]?.id ?? 'mug-run-01';
    this.syncLevelSelection(this.levelSelect.value || levels[0]?.id || 'mug-run-01');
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

    // Audio mute toggle
    this.muteBtn.addEventListener('click', () => {
      const muted = this.handlers.onToggleMute();
      this.muteBtn.textContent = muted ? 'Sound: OFF' : 'Sound: ON';
      this.muteBtn.classList.toggle('muted', muted);
      this.muteBtn.blur();
    });

    // Reset button
    const resetBtn = this.q('[data-ref="reset-btn"]') as HTMLButtonElement;
    resetBtn.addEventListener('click', () => {
      this.hideEndCard();
      this.handlers.onResetLevel();
      resetBtn.blur();
    });

    // Upload image button
    const uploadBtn = this.q('[data-ref="upload-btn"]') as HTMLButtonElement;
    uploadBtn.addEventListener('click', () => {
      this.fileInput.click();
      uploadBtn.blur();
    });

    this.fileInput.addEventListener('change', () => {
      const file = this.fileInput.files?.[0];
      if (file) {
        this.pulseDropSlot();
        this.handlers.onDropImageFile(file, 'A mug-sized hero dodges roasted coffee beans');
        this.fileInput.value = '';
      }
    });

    // Browser Fullscreen toggle (button + F key)
    const toggleFullscreen = () => {
      if (!document.fullscreenElement) {
        void document.documentElement.requestFullscreen?.().catch(() => {});
      } else {
        void document.exitFullscreen?.().catch(() => {});
      }
    };
    this.fullscreenBtn.addEventListener('click', () => {
      toggleFullscreen();
      this.fullscreenBtn.blur();
    });
    document.addEventListener('fullscreenchange', () => {
      this.fullscreenBtn.textContent = document.fullscreenElement ? '✕' : '⛶';
    });
    window.addEventListener('keydown', (e) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.code === 'KeyF' && !e.ctrlKey && !e.metaKey && !e.altKey) {
        toggleFullscreen();
      }
    });

    // Level selector
    this.levelSelect.addEventListener('change', () => {
      this.hideEndCard();
      const nextId = this.levelSelect.value;
      this.levelSelect.blur();
      this.syncLevelSelection(nextId);
      this.handlers.onSelectLevel(nextId);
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

    // Full-screen drag & drop onto the live game canvas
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
      this.pulseDropSlot();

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
        <span class="style-pill-key">${idx + 1}</span>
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
    // Minimal full-screen UI has no bottom sheet strip; keep method for bridge compatibility
  }

  syncLevelSelection(levelId: string): void {
    const levels = Object.values(BUILTIN_LEVELS);
    if (levels.some((lvl) => lvl.id === levelId)) {
      this.levelSelect.value = levelId;
    }
    const idx = levels.findIndex((lvl) => lvl.id === levelId);
    const nextLevel = levels[(idx >= 0 ? idx + 1 : 0) % Math.max(1, levels.length)];
    if (nextLevel) {
      this.nextLevelTargetId = nextLevel.id;
      this.nextLevelBtn.textContent = `NEXT: ${nextLevel.name.toUpperCase()}`;
    }
  }

  updateSheetStrip(_pack: StylePack, _arrival: SheetArrivalState, _litSlot?: SheetSlot): void {
    // Minimal full-screen UI has no bottom sheet strip; keep method for bridge compatibility
  }

  updateCollectibles(
    collected: number,
    total: number,
    comboCount = 0,
    score?: number,
    pulse = false,
  ): void {
    const safeCollected = Math.max(0, Math.floor(collected));
    const safeTotal = Math.max(0, Math.floor(total));
    const shouldPop = pulse || safeCollected > this.lastCollectedCount;
    this.lastCollectedCount = safeCollected;

    this.collectiblesCountEl.textContent = `${safeCollected}/${safeTotal}`;
    this.collectiblesPillEl.classList.toggle('all-collected', safeTotal > 0 && safeCollected >= safeTotal);
    this.collectiblesPillEl.title =
      score !== undefined
        ? `Collectibles: ${safeCollected}/${safeTotal} · Score: ${score}`
        : `Collectibles: ${safeCollected}/${safeTotal}`;

    if (comboCount >= 2) {
      this.collectiblesComboEl.textContent = `×${comboCount}`;
      this.collectiblesComboEl.hidden = false;
    } else {
      this.collectiblesComboEl.hidden = true;
    }

    if (shouldPop) {
      this.collectiblesPillEl.classList.remove('collect-pop');
      void this.collectiblesPillEl.offsetWidth;
      this.collectiblesPillEl.classList.add('collect-pop');
    }
  }

  updateTelemetry(snapshot: GameSnapshot): void {
    if (snapshot.totalCollectibles !== undefined) {
      this.updateCollectibles(
        snapshot.collectedCount ?? 0,
        snapshot.totalCollectibles,
        snapshot.comboCount ?? 0,
        snapshot.score,
        false,
      );
    }
  }

  pulseDropSlot(): void {
    this.shell.classList.remove('swap-flash');
    void this.shell.offsetWidth;
    this.shell.classList.add('swap-flash');
    window.setTimeout(() => {
      this.shell.classList.remove('swap-flash');
    }, 320);
  }

  showSwapToast(message: string, variant: 'default' | 'checkpoint' = 'default'): void {
    this.swapToastEl.textContent = message;
    this.swapToastEl.classList.toggle('toast-checkpoint', variant === 'checkpoint');
    this.swapToastEl.classList.add('visible');
    if (this.toastTimer !== null) {
      window.clearTimeout(this.toastTimer);
    }
    this.toastTimer = window.setTimeout(() => {
      this.swapToastEl.classList.remove('visible');
      this.toastTimer = null;
    }, 1350);
  }

  showEndCard(
    runTimeMs: number,
    swapCount: number,
    visitedStyleIds: string[],
    collectedCount = 0,
    totalCollectibles = 0,
  ): void {
    this.endTimeEl.textContent = `${(runTimeMs / 1000).toFixed(1)}s`;
    this.endCollectiblesEl.textContent = `★ ${collectedCount} / ${totalCollectibles}`;
    this.endSwapsEl.textContent = String(swapCount);
    this.endStylesCountEl.textContent = String(visitedStyleIds.length);
    this.endVisitedEl.innerHTML = visitedStyleIds
      .map((id) => `<span class="visited-chip">${escapeHtml(SHORT_STYLE_NAMES[id] ?? id)}</span>`)
      .join('');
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
