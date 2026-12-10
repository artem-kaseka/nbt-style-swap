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

/**
 * Cabinet-framed arcade UI:
 * - NB3 surface slots for cabinet bezel, dropzone card, and end card backdrop (placeholder: true on HOLD)
 * - Direct drag-and-drop onto BOTH the live game canvas and the glowing dropzone slot
 * - Live sprite-sheet strip lighting up sequentially under the cabinet
 * - Real-time Neon manifest ticker + real-latency badge
 */
export class CabinetUI {
  readonly canvas: HTMLCanvasElement;

  private readonly root: HTMLElement;
  private readonly handlers: CabinetUIHandlers;
  private readonly shell: HTMLElement;
  private readonly cabinetPlaceholderTag: HTMLElement;
  private readonly screenBezel: HTMLElement;
  private readonly dropzoneSlot: HTMLElement;
  private readonly dropzonePlaceholderNote: HTMLElement;
  private readonly fileInput: HTMLInputElement;
  private readonly pitchInput: HTMLInputElement;
  private readonly presetListEl: HTMLElement;
  private readonly activeStyleNameEl: HTMLElement;
  private readonly activeStyleDotEl: HTMLElement;
  private readonly collectiblesPillEl: HTMLElement;
  private readonly collectiblesCountEl: HTMLElement;
  private readonly collectiblesComboEl: HTMLElement;
  private readonly latencyBadgeEl: HTMLElement;
  private readonly latencyModeEl: HTMLElement;
  private readonly latencyValueEl: HTMLElement;
  private readonly fpsPillEl: HTMLElement;
  private readonly modeBtn: HTMLButtonElement;
  private readonly muteBtn: HTMLButtonElement;
  private readonly levelSelect: HTMLSelectElement;
  private readonly swapToastEl: HTMLElement;
  private readonly manifestPanelEl: HTMLElement;
  private readonly manifestGridEl: HTMLElement;
  private readonly manifestPitchEl: HTMLElement;
  private readonly endCardOverlay: HTMLElement;
  private readonly endCardBox: HTMLElement;
  private readonly endCardPlaceholderNote: HTMLElement;
  private readonly endTimeEl: HTMLElement;
  private readonly endCollectiblesEl: HTMLElement;
  private readonly endSwapsEl: HTMLElement;
  private readonly endStylesCountEl: HTMLElement;
  private readonly endVisitedEl: HTMLElement;
  private readonly nextLevelBtn: HTMLButtonElement;
  private readonly sheetCards: Record<SheetSlot, HTMLElement>;

  private mode: 'cached' | 'live' = 'cached';
  private toastTimer: number | null = null;
  private dragDepth = 0;
  private lastRenderedStyleId: string | null = null;
  private lastCollectedCount = 0;
  private nextLevelTargetId: string;

  constructor(container: HTMLElement, handlers: CabinetUIHandlers) {
    this.root = container;
    this.handlers = handlers;

    this.root.innerHTML = `
      <div class="cabinet-shell" data-testid="cabinet-shell">
        <div class="cabinet-placeholder-tag" data-ref="cabinet-placeholder-tag"></div>

        <header class="cabinet-header">
          <div class="brand-group">
            <span class="brand-badge">NB3 × NEON</span>
            <div class="brand-titles">
              <h1 class="brand-title">YOUR MUG IS NOW A GAME</h1>
              <span class="brand-sub">STYLE-LOCKED MICRO-GAME · MID-JUMP ZERO-PAUSE HOT-SWAP</span>
            </div>
          </div>

          <div class="status-pills">
            <div class="active-style-pill">
              <span class="style-dot" data-ref="style-dot"></span>
              <span data-ref="active-style-name">Ballpoint Doodle</span>
            </div>
            <div class="collectibles-pill" data-ref="collectibles-pill" data-testid="collectibles-pill" title="Collectibles">
              <span class="collect-star" aria-hidden="true">★</span>
              <span data-ref="collectibles-count">0/0</span>
              <span class="collect-combo" data-ref="collectibles-combo" hidden>×2</span>
            </div>
            <div class="latency-badge" data-ref="latency-badge" data-source="cached">
              <span class="latency-mode" data-ref="latency-mode">CACHED</span>
              <span data-ref="latency-value">0 ms</span>
            </div>
            <div class="fps-pill" data-ref="fps-pill">60 FPS</div>
          </div>

          <div class="controls-cluster">
            <select class="ctrl-select" data-ref="level-select" aria-label="Select Level">
              ${Object.values(BUILTIN_LEVELS)
                .map((lvl) => `<option value="${lvl.id}">${lvl.name}</option>`)
                .join('')}
            </select>
            <button class="ctrl-btn" type="button" data-ref="mode-btn">MODE: CACHED</button>
            <button class="ctrl-btn" type="button" data-ref="mute-btn">SYNTH: ON</button>
            <button class="ctrl-btn" type="button" data-ref="reset-btn">RESET [R]</button>
          </div>
        </header>

        <main class="cabinet-stage">
          <div class="screen-bezel" data-ref="screen-bezel">
            <div class="swap-toast" data-ref="swap-toast">STYLE LOCKED</div>
            <canvas class="game-canvas" data-ref="game-canvas"></canvas>
            <div class="canvas-hud-overlay">
              <div class="hud-chip">
                <kbd>A</kbd><kbd>D</kbd> Move
                <kbd>SPACE</kbd> Jump
                <kbd>1</kbd>–<kbd>4</kbd> Slam Style Mid-Jump
              </div>
              <div class="hud-chip">
                Drop any mug photo, comic panel, or swatch onto live canvas
              </div>
            </div>

            <div class="end-card-overlay" data-ref="end-card-overlay">
              <div class="end-card-box" data-ref="end-card-box">
                <div class="dropzone-placeholder-note" data-ref="end-card-placeholder-note"></div>
                <div class="end-card-kicker">GOAL LANDED · HIT-STOP CLEAR</div>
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
                    <span class="stat-lbl">Worlds Played</span>
                  </div>
                </div>
                <div class="end-card-visited" data-ref="end-visited"></div>
                <div class="end-card-actions">
                  <button class="end-btn-primary" type="button" data-ref="replay-btn">PLAY AGAIN [R]</button>
                  <button class="end-btn-secondary" type="button" data-ref="next-level-btn">TRY NEXT LEVEL</button>
                </div>
              </div>
            </div>
          </div>

          <aside class="side-rail">
            <div class="dropzone-slot" data-ref="dropzone-slot" tabindex="0" role="button" aria-label="Drop reference image to re-skin world">
              <div class="dropzone-head">
                <span class="dropzone-title">STYLE DROP SLOT</span>
                <span class="dropzone-pill">ZERO PAUSE</span>
              </div>
              <p class="dropzone-hint">
                Drop a moodboard photo, mug shot, or doodle here (or straight onto the live game canvas).
              </p>
              <div class="pitch-row">
                <input
                  class="pitch-input"
                  type="text"
                  data-ref="pitch-input"
                  value="A mug-sized hero dodges roasted coffee beans"
                  aria-label="One-line game pitch"
                />
              </div>
              <div class="dropzone-placeholder-note" data-ref="dropzone-placeholder-note"></div>
              <input type="file" accept="image/*" hidden data-ref="file-input" />
            </div>

            <section class="preset-deck" aria-label="Cached Style Packs">
              <div class="deck-heading">
                <span>QUICK-SLAM STYLES</span>
                <span>KEYS 1–4</span>
              </div>
              <div data-ref="preset-list" style="display:flex;flex-direction:column;gap:7px;"></div>
            </section>
          </aside>
        </main>

        <footer class="cabinet-dock">
          <section class="sheet-strip-panel" aria-label="Live NB3 Sprite Sheet Strip">
            <div class="panel-header">
              <span class="panel-label">LIVE SHEET STRIP · 2–3 NB3 CALLS / STYLE</span>
              <span class="panel-sub">LAB FLOOD-FILL + EROSION + 6PX DIE-CUT BORDER</span>
            </div>
            <div class="sheet-slots">
              <div class="sheet-card" data-slot="spriteSheet" data-status="ready">
                <div class="sheet-card-head">
                  <span class="sheet-led"><span class="led-dot"></span>01 · SPRITE SHEET</span>
                  <span class="sheet-ms" data-field="ms">0 ms</span>
                </div>
                <div class="sheet-preview" data-field="preview"></div>
                <div class="sheet-foot">
                  <span>4×2 GRID</span>
                  <span class="matte-pill">
                    <span class="matte-dot" data-field="matte-dot"></span>
                    <span data-field="matte-hex">#00E676</span>
                  </span>
                </div>
              </div>

              <div class="sheet-card" data-slot="backdropStrip" data-status="ready">
                <div class="sheet-card-head">
                  <span class="sheet-led"><span class="led-dot"></span>02 · PARALLAX STRIP</span>
                  <span class="sheet-ms" data-field="ms">0 ms</span>
                </div>
                <div class="sheet-preview" data-field="preview"></div>
                <div class="sheet-foot">
                  <span>SEAMLESS X</span>
                  <span data-field="parallax">0.28×</span>
                </div>
              </div>

              <div class="sheet-card" data-slot="terrainStrip" data-status="ready">
                <div class="sheet-card-head">
                  <span class="sheet-led"><span class="led-dot"></span>03 · TERRAIN STRIP</span>
                  <span class="sheet-ms" data-field="ms">0 ms</span>
                </div>
                <div class="sheet-preview" data-field="preview"></div>
                <div class="sheet-foot">
                  <span>OPTIONAL FG</span>
                  <span data-field="parallax">0.62×</span>
                </div>
              </div>
            </div>
          </section>

          <section class="manifest-panel" data-ref="manifest-panel" aria-label="Live Gemini Neon Manifest Ticker">
            <div class="panel-header">
              <span class="panel-label">GEMINI NEON MANIFEST TICKER</span>
              <span class="panel-sub" data-ref="manifest-pitch"></span>
            </div>
            <div class="manifest-grid" data-ref="manifest-grid"></div>
          </section>
        </footer>
      </div>
    `;

    this.shell = this.q('[data-testid="cabinet-shell"]');
    this.cabinetPlaceholderTag = this.q('[data-ref="cabinet-placeholder-tag"]');
    this.screenBezel = this.q('[data-ref="screen-bezel"]');
    this.canvas = this.q('[data-ref="game-canvas"]') as HTMLCanvasElement;
    this.dropzoneSlot = this.q('[data-ref="dropzone-slot"]');
    this.dropzonePlaceholderNote = this.q('[data-ref="dropzone-placeholder-note"]');
    this.fileInput = this.q('[data-ref="file-input"]') as HTMLInputElement;
    this.pitchInput = this.q('[data-ref="pitch-input"]') as HTMLInputElement;
    this.presetListEl = this.q('[data-ref="preset-list"]');
    this.activeStyleNameEl = this.q('[data-ref="active-style-name"]');
    this.activeStyleDotEl = this.q('[data-ref="style-dot"]');
    this.collectiblesPillEl = this.q('[data-ref="collectibles-pill"]');
    this.collectiblesCountEl = this.q('[data-ref="collectibles-count"]');
    this.collectiblesComboEl = this.q('[data-ref="collectibles-combo"]');
    this.latencyBadgeEl = this.q('[data-ref="latency-badge"]');
    this.latencyModeEl = this.q('[data-ref="latency-mode"]');
    this.latencyValueEl = this.q('[data-ref="latency-value"]');
    this.fpsPillEl = this.q('[data-ref="fps-pill"]');
    this.modeBtn = this.q('[data-ref="mode-btn"]') as HTMLButtonElement;
    this.muteBtn = this.q('[data-ref="mute-btn"]') as HTMLButtonElement;
    this.levelSelect = this.q('[data-ref="level-select"]') as HTMLSelectElement;
    this.swapToastEl = this.q('[data-ref="swap-toast"]');
    this.manifestPanelEl = this.q('[data-ref="manifest-panel"]');
    this.manifestGridEl = this.q('[data-ref="manifest-grid"]');
    this.manifestPitchEl = this.q('[data-ref="manifest-pitch"]');
    this.endCardOverlay = this.q('[data-ref="end-card-overlay"]');
    this.endCardBox = this.q('[data-ref="end-card-box"]');
    this.endCardPlaceholderNote = this.q('[data-ref="end-card-placeholder-note"]');
    this.endTimeEl = this.q('[data-ref="end-time"]');
    this.endCollectiblesEl = this.q('[data-ref="end-collectibles"]');
    this.endSwapsEl = this.q('[data-ref="end-swaps"]');
    this.endStylesCountEl = this.q('[data-ref="end-styles-count"]');
    this.endVisitedEl = this.q('[data-ref="end-visited"]');
    this.nextLevelBtn = this.q('[data-ref="next-level-btn"]') as HTMLButtonElement;
    this.sheetCards = {
      spriteSheet: this.q('[data-slot="spriteSheet"]'),
      backdropStrip: this.q('[data-slot="backdropStrip"]'),
      terrainStrip: this.q('[data-slot="terrainStrip"]'),
    };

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

    // Mode toggle (CACHED vs LIVE)
    this.modeBtn.addEventListener('click', () => {
      this.mode = this.mode === 'cached' ? 'live' : 'cached';
      this.modeBtn.textContent = `MODE: ${this.mode.toUpperCase()}`;
      this.modeBtn.classList.toggle('active', this.mode === 'live');
      this.handlers.onToggleMode(this.mode);
    });

    // Audio mute toggle
    this.muteBtn.addEventListener('click', () => {
      const muted = this.handlers.onToggleMute();
      this.muteBtn.textContent = muted ? 'SYNTH: MUTED' : 'SYNTH: ON';
    });

    // Reset button
    this.q('[data-ref="reset-btn"]').addEventListener('click', () => {
      this.hideEndCard();
      this.handlers.onResetLevel();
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

    // Dropzone click -> file picker (avoid clicking pitch input)
    this.dropzoneSlot.addEventListener('click', (e) => {
      if (e.target === this.pitchInput) return;
      this.fileInput.click();
    });
    this.pitchInput.addEventListener('click', (e) => e.stopPropagation());
    this.fileInput.addEventListener('change', () => {
      const file = this.fileInput.files?.[0];
      if (file) {
        this.pulseDropSlot();
        this.handlers.onDropImageFile(file, this.pitchInput.value);
        this.fileInput.value = '';
      }
    });

    // Global drag & drop onto EITHER the live game canvas OR the glowing dropzone slot
    const dropTargets = [this.screenBezel, this.dropzoneSlot];
    for (const target of dropTargets) {
      target.addEventListener('dragenter', (e) => {
        e.preventDefault();
        this.dragDepth += 1;
        this.setDragVisual(true);
      });
      target.addEventListener('dragover', (e) => {
        e.preventDefault();
        if (e.dataTransfer) {
          e.dataTransfer.dropEffect = 'copy';
        }
      });
      target.addEventListener('dragleave', (e) => {
        e.preventDefault();
        this.dragDepth = Math.max(0, this.dragDepth - 1);
        if (this.dragDepth === 0) {
          this.setDragVisual(false);
        }
      });
      target.addEventListener('drop', (e) => {
        e.preventDefault();
        this.dragDepth = 0;
        this.setDragVisual(false);
        this.pulseDropSlot();

        const dt = e.dataTransfer;
        if (!dt) return;

        // Support dragging a built-in preset card straight onto the live canvas!
        const presetId = dt.getData('text/x-style-swap-id');
        if (presetId) {
          this.handlers.onSelectPreset(presetId);
          return;
        }

        const file = dt.files?.[0];
        if (file) {
          this.handlers.onDropImageFile(file, this.pitchInput.value);
        }
      });
    }
  }

  private setDragVisual(active: boolean): void {
    this.screenBezel.classList.toggle('drag-active', active);
    this.dropzoneSlot.classList.toggle('drag-over', active);
    this.handlers.onDragHoverChange(active);
  }

  applyUiAssets(uiAssets: UiAssetsManifest): void {
    // Cabinet frame NB3 surface
    if (!uiAssets.cabinetFrame.placeholder && uiAssets.cabinetFrame.url) {
      this.shell.style.backgroundImage = `url(${uiAssets.cabinetFrame.url})`;
      this.cabinetPlaceholderTag.textContent = '';
    } else {
      this.shell.style.backgroundImage = '';
      this.cabinetPlaceholderTag.textContent = `${uiAssets.cabinetFrame.label} (placeholder:true)`;
    }

    // Dropzone slot NB3 surface
    if (!uiAssets.dropzoneCard.placeholder && uiAssets.dropzoneCard.url) {
      this.dropzoneSlot.style.backgroundImage = `linear-gradient(180deg, rgba(15,23,42,0.55), rgba(15,23,42,0.82)), url(${uiAssets.dropzoneCard.url})`;
      this.dropzonePlaceholderNote.textContent = '';
    } else {
      this.dropzoneSlot.style.backgroundImage = '';
      this.dropzonePlaceholderNote.textContent = `${uiAssets.dropzoneCard.label} · placeholder:true`;
    }

    // End card NB3 surface
    if (!uiAssets.endCardBackdrop.placeholder && uiAssets.endCardBackdrop.url) {
      this.endCardBox.style.backgroundImage = `linear-gradient(180deg, rgba(11,14,22,0.55), rgba(11,14,22,0.85)), url(${uiAssets.endCardBackdrop.url})`;
      this.endCardPlaceholderNote.textContent = '';
    } else {
      this.endCardBox.style.backgroundImage = '';
      this.endCardPlaceholderNote.textContent = `${uiAssets.endCardBackdrop.label} · placeholder:true`;
    }
  }

  renderPresetDeck(styles: StylePack[], activeStyleId: string): void {
    this.presetListEl.innerHTML = '';
    styles.slice(0, 6).forEach((pack, idx) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `preset-card${pack.id === activeStyleId ? ' active' : ''}`;
      btn.dataset.styleId = pack.id;
      btn.draggable = true;

      const ref = pack.assets.referenceImage;
      const thumbHtml =
        ref && !ref.placeholder && ref.url
          ? `<img src="${ref.url}" alt="${escapeHtml(pack.name)}" />`
          : `<span>${escapeHtml(ref?.label ?? 'REF PLACEHOLDER')}</span>`;

      btn.innerHTML = `
        <div class="preset-thumb">${thumbHtml}</div>
        <div class="preset-meta">
          <div class="preset-name">${escapeHtml(pack.name)}</div>
          <div class="preset-timbre">${escapeHtml(pack.synth.materialLabel)}</div>
          <div class="preset-swatches">
            <span class="swatch-chip" style="background:${pack.manifest.palette.primary}"></span>
            <span class="swatch-chip" style="background:${pack.manifest.palette.secondary}"></span>
            <span class="swatch-chip" style="background:${pack.manifest.palette.accent}"></span>
            <span class="swatch-chip" title="Anti-palette matte" style="background:${pack.manifest.antiPaletteMatte}"></span>
          </div>
        </div>
        <span class="preset-key">${idx + 1}</span>
      `;

      btn.addEventListener('click', () => {
        this.pulseDropSlot();
        this.flashPresetCard(pack.id);
        this.handlers.onSelectPreset(pack.id);
      });
      btn.addEventListener('dragstart', (e) => {
        e.dataTransfer?.setData('text/x-style-swap-id', pack.id);
      });

      this.presetListEl.appendChild(btn);
    });
  }

  updateActiveStyle(
    pack: StylePack,
    arrival: SheetArrivalState,
    speedupLabel: string | null = null,
  ): void {
    const rootStyle = document.documentElement.style;
    rootStyle.setProperty('--accent-primary', pack.manifest.palette.primary);
    rootStyle.setProperty('--accent-glow', pack.manifest.palette.accent);
    rootStyle.setProperty('--accent-secondary', pack.manifest.palette.secondary);

    this.activeStyleNameEl.textContent = pack.name;
    this.activeStyleDotEl.style.background = pack.manifest.palette.accent;
    this.activeStyleDotEl.style.boxShadow = `0 0 10px ${pack.manifest.palette.accent}`;

    // Real-latency badge
    this.latencyBadgeEl.dataset.source = pack.source;
    this.latencyModeEl.textContent = speedupLabel
      ? `${pack.source.toUpperCase()} · ${speedupLabel}`
      : pack.source.toUpperCase();
    this.latencyValueEl.textContent = `${Math.round(pack.latencyMs)} ms`;

    // Highlight active preset card
    this.presetListEl.querySelectorAll<HTMLElement>('.preset-card').forEach((card) => {
      card.classList.toggle('active', card.dataset.styleId === pack.id);
    });

    // Update live sprite-sheet strip
    this.updateSheetStrip(pack, arrival);

    // Update Neon manifest ticker
    const styleChanged = this.lastRenderedStyleId !== null && this.lastRenderedStyleId !== pack.id;
    this.lastRenderedStyleId = pack.id;
    this.updateManifestTicker(pack, styleChanged);
  }

  flashPresetCard(styleId: string): void {
    const card = Array.from(this.presetListEl.querySelectorAll<HTMLElement>('.preset-card')).find(
      (el) => el.dataset.styleId === styleId,
    );
    if (!card) return;
    card.classList.remove('slammed');
    void card.offsetWidth;
    card.classList.add('slammed');
  }

  triggerSheetWave(): void {
    const slots: SheetSlot[] = ['spriteSheet', 'backdropStrip', 'terrainStrip'];
    slots.forEach((slot, idx) => {
      const card = this.sheetCards[slot];
      card.style.setProperty('--wave-delay', `${idx * 95}ms`);
      card.classList.remove('wave-glow', 'lit-pulse');
      void card.offsetWidth;
      card.classList.add('wave-glow');
    });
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
      this.nextLevelBtn.textContent = `TRY ${nextLevel.name.toUpperCase()}`;
    }
  }

  updateSheetStrip(pack: StylePack, arrival: SheetArrivalState, litSlot?: SheetSlot): void {
    const slots: SheetSlot[] = ['spriteSheet', 'backdropStrip', 'terrainStrip'];
    for (const slot of slots) {
      const card = this.sheetCards[slot];
      const st = arrival[slot];
      card.dataset.status = st.status;
      const msEl = card.querySelector<HTMLElement>('[data-field="ms"]');
      if (msEl) {
        msEl.textContent =
          st.status === 'loading'
            ? 'GENERATING…'
            : st.latencyMs !== null
              ? `${Math.round(st.latencyMs)} ms`
              : '—';
      }

      const preview = card.querySelector<HTMLElement>('[data-field="preview"]');
      if (preview) {
        if (slot === 'spriteSheet') {
          const asset = pack.assets.spriteSheet;
          const url = asset.keyedUrl || asset.url;
          if (!asset.placeholder && url) {
            preview.innerHTML = `<img src="${url}" alt="Sprite sheet" />`;
          } else {
            preview.innerHTML = `
              <span class="sheet-placeholder-label">${escapeHtml(asset.label)}</span>
              <span class="sheet-placeholder-flag">placeholder:true</span>
            `;
          }
          const matteDot = card.querySelector<HTMLElement>('[data-field="matte-dot"]');
          const matteHex = card.querySelector<HTMLElement>('[data-field="matte-hex"]');
          if (matteDot) matteDot.style.background = asset.matteColor;
          if (matteHex) matteHex.textContent = asset.matteColor.toUpperCase();
        } else {
          const asset = slot === 'backdropStrip' ? pack.assets.backdropStrip : pack.assets.terrainStrip;
          if (asset && !asset.placeholder && asset.url) {
            preview.innerHTML = `<img src="${asset.url}" alt="${slot}" />`;
          } else if (asset) {
            preview.innerHTML = `
              <span class="sheet-placeholder-label">${escapeHtml(asset.label)}</span>
              <span class="sheet-placeholder-flag">placeholder:true</span>
            `;
          } else {
            preview.innerHTML = `<span class="sheet-placeholder-label">OPTIONAL STRIP UNUSED</span>`;
          }
          const parallaxEl = card.querySelector<HTMLElement>('[data-field="parallax"]');
          if (parallaxEl && asset) {
            parallaxEl.textContent = `${asset.parallaxFactor.toFixed(2)}×`;
          }
        }
      }

      if (litSlot === slot) {
        card.classList.remove('lit-pulse');
        void card.offsetWidth;
        card.classList.add('lit-pulse');
      }
    }
  }

  private updateManifestTicker(pack: StylePack, animateFlash = false): void {
    const m = pack.manifest;
    const p = pack.physics;
    const s = pack.synth;

    this.manifestPitchEl.textContent = `"${pack.pitch}"`;

    if (animateFlash) {
      this.manifestPanelEl.classList.remove('manifest-flash');
      void this.manifestPanelEl.offsetWidth;
      this.manifestPanelEl.classList.add('manifest-flash');
    }

    this.manifestGridEl.innerHTML = `
      <div class="manifest-row" style="--row-idx:0;">
        <span class="manifest-key">HERO SILHOUETTE (${m.poseList.join(' / ').toUpperCase()})</span>
        <span class="manifest-val" title="${escapeHtml(m.heroSilhouette)}">${escapeHtml(m.heroSilhouette)}</span>
      </div>
      <div class="manifest-row" style="--row-idx:1;">
        <span class="manifest-key">PALETTE + ANTI-PALETTE MATTE</span>
        <div class="palette-strip">
          <span class="palette-swatch-lg" style="background:${m.palette.primary}" title="Primary ${m.palette.primary}"></span>
          <span class="palette-swatch-lg" style="background:${m.palette.secondary}" title="Secondary ${m.palette.secondary}"></span>
          <span class="palette-swatch-lg" style="background:${m.palette.accent}" title="Accent ${m.palette.accent}"></span>
          <span class="palette-swatch-lg" style="background:${m.palette.ink}" title="Ink ${m.palette.ink}"></span>
          <span class="palette-swatch-lg" style="background:${m.antiPaletteMatte}" title="Matte ${m.antiPaletteMatte}"></span>
          <span class="manifest-mono" style="color:#94a3b8;margin-left:4px;">KEY ${m.antiPaletteMatte}</span>
        </div>
      </div>
      <div class="manifest-row" style="--row-idx:2;">
        <span class="manifest-key">OBSTACLES (3 HAZARDS)</span>
        <span class="manifest-val">${escapeHtml(m.obstacleSet.join(' · '))}</span>
      </div>
      <div class="manifest-row" style="--row-idx:3;">
        <span class="manifest-key">PHYSICS FEEL + WEB AUDIO TIMBRE</span>
        <span class="manifest-val manifest-mono">G:${p.gravity} · JMP:${Math.abs(p.jumpVelocity)} · ${escapeHtml(s.materialLabel)}</span>
      </div>
    `;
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
      score !== undefined ? `Collectibles: ${safeCollected}/${safeTotal} · Score: ${score}` : `Collectibles: ${safeCollected}/${safeTotal}`;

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
    this.fpsPillEl.textContent = `${snapshot.fps} FPS`;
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
    this.dropzoneSlot.classList.remove('slam-pulse');
    this.shell.classList.remove('swap-flash');
    void this.dropzoneSlot.offsetWidth;
    this.dropzoneSlot.classList.add('slam-pulse');
    this.shell.classList.add('swap-flash');
    window.setTimeout(() => {
      this.dropzoneSlot.classList.remove('slam-pulse');
      this.shell.classList.remove('swap-flash');
    }, 340);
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
    }, 1450);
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
      .map((id) => `<span class="visited-chip">${escapeHtml(id)}</span>`)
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
