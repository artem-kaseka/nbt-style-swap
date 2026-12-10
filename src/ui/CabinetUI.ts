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
  'mug-run-01': 'Tabletop Sprint',
  'desk-platformer-01': 'Desk Platformer',
  'skyline-gauntlet-01': 'Skyline Gauntlet',
};

const ICON_SOUND_ON = `
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"></polygon>
    <path d="M15.54 8.46a5 5 0 0 1 0 7.07"></path>
    <path d="M19.07 4.93a10 10 0 0 1 0 14.14"></path>
  </svg>
`;

const ICON_SOUND_OFF = `
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"></polygon>
    <line x1="22" y1="9" x2="16" y2="15"></line>
    <line x1="16" y1="9" x2="22" y2="15"></line>
  </svg>
`;

const ICON_RESET = `
  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <path d="M3 12a9 9 0 1 0 3-6.7L3 8"></path>
    <path d="M3 3v5h5"></path>
  </svg>
`;

/**
 * Full-screen tactile game UI:
 * - Unobstructed 100vw × 100vh live canvas
 * - Crisp archival-paper bottom swatch tray with physical press depth (zero dark glass/neon)
 * - Custom vector icons, connected level selector, and editorial print victory card
 */
export class CabinetUI {
  readonly canvas: HTMLCanvasElement;

  private readonly root: HTMLElement;
  private readonly handlers: CabinetUIHandlers;
  private readonly shell: HTMLElement;
  private readonly presetListEl: HTMLElement;
  private readonly levelGroupEl: HTMLElement;
  private readonly muteBtn: HTMLButtonElement;
  private readonly endCardOverlay: HTMLElement;
  private readonly endCardHeroEl: HTMLElement;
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

    const levelTabsHtml = levels
      .map((lvl, idx) => {
        const cleanName = SHORT_LEVEL_NAMES[lvl.id] ?? lvl.name;
        return `<button class="lvl-tab${idx === 0 ? ' active' : ''}" type="button" data-level-id="${lvl.id}" title="${escapeHtml(cleanName)}" aria-label="${escapeHtml(cleanName)}">${idx + 1}</button>`;
      })
      .join('');

    this.root.innerHTML = `
      <div class="fs-shell" data-testid="cabinet-shell">
        <canvas class="game-canvas" data-ref="game-canvas"></canvas>

        <div class="drop-scrim" aria-hidden="true"></div>

        <nav class="swatch-tray" aria-label="Style and stage controls">
          <div class="swatch-group" data-ref="preset-list"></div>

          <span class="tray-rule" aria-hidden="true"></span>

          <div class="lvl-segmented" data-ref="level-group" role="group" aria-label="Stage">
            ${levelTabsHtml}
          </div>

          <span class="tray-rule" aria-hidden="true"></span>

          <div class="util-group">
            <button class="util-btn" type="button" data-ref="mute-btn" title="Sound" aria-label="Toggle sound" aria-pressed="false">
              ${ICON_SOUND_ON}
            </button>
            <button class="util-btn" type="button" data-ref="reset-btn" title="Restart stage (R)" aria-label="Restart stage">
              ${ICON_RESET}
            </button>
          </div>
        </nav>

        <div class="end-card-overlay" data-ref="end-card-overlay">
          <div class="end-card-box" data-ref="end-card-box">
            <div class="end-card-hero" data-ref="end-card-hero"></div>
            <div class="end-card-body">
              <h2 class="end-card-title">Stage clear</h2>
              <dl class="end-card-stats">
                <div class="stat-col">
                  <dt>Time</dt>
                  <dd data-ref="end-time">0.0s</dd>
                </div>
                <div class="stat-col">
                  <dt>Stars</dt>
                  <dd data-ref="end-collectibles">0 / 0</dd>
                </div>
                <div class="stat-col">
                  <dt>Swaps</dt>
                  <dd data-ref="end-swaps">0</dd>
                </div>
              </dl>
              <div class="end-card-actions">
                <button class="end-btn-primary" type="button" data-ref="replay-btn">Play again</button>
                <button class="end-btn-link" type="button" data-ref="next-level-btn">Next stage</button>
              </div>
            </div>
          </div>
        </div>
      </div>
    `;

    this.shell = this.q('[data-testid="cabinet-shell"]');
    this.canvas = this.q('[data-ref="game-canvas"]') as HTMLCanvasElement;
    this.presetListEl = this.q('[data-ref="preset-list"]');
    this.levelGroupEl = this.q('[data-ref="level-group"]');
    this.muteBtn = this.q('[data-ref="mute-btn"]') as HTMLButtonElement;
    this.endCardOverlay = this.q('[data-ref="end-card-overlay"]');
    this.endCardHeroEl = this.q('[data-ref="end-card-hero"]');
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

    // Segmented stage switcher
    this.levelGroupEl.querySelectorAll<HTMLButtonElement>('.lvl-tab').forEach((btn) => {
      btn.addEventListener('click', () => {
        const target = btn.dataset.levelId;
        if (!target) return;
        this.hideEndCard();
        this.syncLevelSelection(target);
        this.handlers.onSelectLevel(target);
        btn.blur();
      });
    });

    // Sound toggle
    this.muteBtn.addEventListener('click', () => {
      const muted = this.handlers.onToggleMute();
      this.muteBtn.innerHTML = muted ? ICON_SOUND_OFF : ICON_SOUND_ON;
      this.muteBtn.classList.toggle('is-muted', muted);
      this.muteBtn.setAttribute('aria-pressed', String(muted));
      this.muteBtn.blur();
    });

    // Reset toggle
    const resetBtn = this.q('[data-ref="reset-btn"]') as HTMLButtonElement;
    resetBtn.addEventListener('click', () => {
      this.hideEndCard();
      this.handlers.onResetLevel();
      resetBtn.blur();
    });

    // Victory actions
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
      this.endCardHeroEl.style.backgroundImage = `url(${uiAssets.endCardBackdrop.url})`;
      this.endCardHeroEl.hidden = false;
    } else {
      this.endCardHeroEl.style.backgroundImage = '';
      this.endCardHeroEl.hidden = true;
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
      btn.style.setProperty('--swatch-accent', pack.manifest.palette.primary);
      btn.title = `${pack.name} (${idx + 1})`;
      btn.setAttribute('aria-pressed', String(pack.id === activeStyleId));

      const ref = pack.assets.referenceImage;
      const thumbHtml =
        ref && !ref.placeholder && ref.url
          ? `<img src="${ref.url}" alt="" />`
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
      const isActive = card.dataset.styleId === pack.id;
      card.classList.toggle('active', isActive);
      card.setAttribute('aria-pressed', String(isActive));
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
    // Minimal full-screen UI
  }

  syncLevelSelection(levelId: string): void {
    const levels = Object.values(BUILTIN_LEVELS);
    const idx = levels.findIndex((lvl) => lvl.id === levelId);
    const active = levels[idx >= 0 ? idx : 0];
    const nextLevel = levels[(idx >= 0 ? idx + 1 : 1) % Math.max(1, levels.length)];
    if (active) {
      this.currentLevelId = active.id;
      this.levelGroupEl.querySelectorAll<HTMLButtonElement>('.lvl-tab').forEach((btn) => {
        const isOn = btn.dataset.levelId === active.id;
        btn.classList.toggle('active', isOn);
        btn.setAttribute('aria-pressed', String(isOn));
      });
    }
    if (nextLevel) {
      this.nextLevelTargetId = nextLevel.id;
      const cleanNext = SHORT_LEVEL_NAMES[nextLevel.id] ?? nextLevel.name;
      this.nextLevelBtn.textContent = `Next: ${cleanNext}`;
    }
  }

  updateSheetStrip(_pack: StylePack, _arrival: SheetArrivalState, _litSlot?: SheetSlot): void {
    // Minimal full-screen UI
  }

  updateCollectibles(
    _collected: number,
    _total: number,
    _comboCount = 0,
    _score?: number,
    _pulse = false,
  ): void {
    // Minimal full-screen UI
  }

  updateTelemetry(_snapshot: GameSnapshot): void {
    // Minimal full-screen UI
  }

  pulseDropSlot(): void {
    // Minimal full-screen UI
  }

  showSwapToast(_message: string, _variant: 'default' | 'checkpoint' = 'default'): void {
    // Minimal full-screen UI
  }

  showEndCard(
    runTimeMs: number,
    swapCount: number,
    _visitedStyleIds: string[],
    collectedCount = 0,
    totalCollectibles = 0,
  ): void {
    this.endTimeEl.textContent = `${(runTimeMs / 1000).toFixed(1)}s`;
    this.endCollectiblesEl.textContent = `${collectedCount} / ${totalCollectibles}`;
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
