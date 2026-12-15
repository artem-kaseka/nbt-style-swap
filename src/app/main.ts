import '@/ui/styles.css';
import { StyleSynthEngine } from '@/audio/synth';
import { GameEngine } from '@/game/engine';
import { BUILTIN_LEVELS, DEFAULT_LEVEL } from '@/game/levels';
import type { GameSnapshot, InputState, LevelDefinition, StylePack, StylePipelineAdapter, SwapOptions } from '@/game/types';
import { CabinetUI } from '@/ui/CabinetUI';
import { LiveStylePipelineClient, registerStylePipeline } from './pipelineClient';
import { StyleCatalog } from './styleCatalog';

export interface StyleSwapBridge {
  getState(): GameSnapshot & {
    clockMs: number;
    placeholderMode: boolean;
    availableStyleIds: string[];
  };
  listStyles(): string[];
  setInput(partial: Partial<InputState>): void;
  clearInput(): void;
  resetLevel(): void;
  loadLevel(levelOrJson: LevelDefinition | unknown): void;
  swapStyle(styleIdOrPack: string | StylePack, options?: SwapOptions): void;
  dropFileMock(styleId: string, options?: SwapOptions): void;
  setDeterministicClock(enabled: boolean): void;
  stepFrame(dtMs?: number): GameSnapshot;
  getAudioLog(): Array<{
    timeMs: number;
    kind: string;
    styleId: string;
    materialLabel: string;
  }>;
  clearAudioLog(): void;
  renderRecordedAudioWav(durationSec?: number): Promise<string>;
  renderSoundtrackWav(styleId: string, durationSec?: number): Promise<string>;
  renderTimelineSoundtrackWav(
    timeline: Array<{ timeSec: number; styleId: string }>,
    durationSec: number,
  ): Promise<string>;
  registerPipeline(adapter: StylePipelineAdapter): void;
}

declare global {
  interface Window {
    __STYLE_SWAP__?: StyleSwapBridge;
  }
}

function uint8ToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function bootstrap(): void {
  const root = document.getElementById('app');
  if (!root) {
    throw new Error('Missing #app mount root');
  }

  const catalog = new StyleCatalog();
  const synth = new StyleSynthEngine();
  const pipeline = new LiveStylePipelineClient('/api/style-swap');
  let activeMode: 'cached' | 'live' = 'cached';

  let engine!: GameEngine;

  const triggerPresetSwap = (styleId: string, options?: SwapOptions): void => {
    const pack = catalog.resolveStyle(styleId);
    if (!pack) return;
    engine.swapStyle(pack, {
      staged: options?.staged ?? true,
      stageIntervalMs: options?.stageIntervalMs ?? 125,
      source: options?.source ?? pack.source,
      latencyMs: options?.latencyMs,
      speedupLabel: options?.speedupLabel,
    });
  };

  const handleDroppedFile = (file: File, pitch: string): void => {
    synth.unlock();
    const label = file.name || 'Reference Image';

    if (activeMode === 'cached') {
      // Match dropped file name against cached demo presets for instant repeatable demo feel
      const lower = `${file.name} ${pitch}`.toLowerCase();
      const targetId =
        lower.includes('delft') || lower.includes('mug') || lower.includes('porcelain')
          ? 'delft-porcelain'
          : lower.includes('comic') || lower.includes('panel') || lower.includes('halftone')
            ? 'comic-halftone'
            : lower.includes('felt') || lower.includes('patch') || lower.includes('swatch')
              ? 'felt-patch'
              : lower.includes('desk') || lower.includes('keyboard')
                ? 'desk-platformer'
                : lower.includes('doodle') || lower.includes('ballpoint')
                  ? 'ballpoint-doodle'
                  : 'delft-porcelain';

      const matched = catalog.resolveStyle(targetId);
      if (matched) {
        engine.swapStyle(matched, { staged: true, stageIntervalMs: 120, source: 'cached' });
        return;
      }
    }

    // LIVE mode: stream manifest -> sprite sheet -> backdrop -> terrain directly into running engine!
    engine.beginLiveSwap(label);
    void pipeline.generateFromImage(file, pitch, {
      onManifest: (manifest, physics, synthProfile, latencyMs) => {
        engine.applyLiveManifest(manifest, physics, synthProfile, latencyMs, {
          name: label.replace(/\.[^.]+$/, ''),
          pitch,
        });
      },
      onAssetReady: (slot, asset, latencyMs) => {
        engine.applyLiveAsset(slot, asset, latencyMs);
      },
      onComplete: (pack, totalLatencyMs) => {
        catalog.upsertStyle(pack);
        engine.completeLiveSwap(pack, totalLatencyMs);
        ui.renderPresetDeck(catalog.getStyles(), engine.getActivePack().id);
      },
      onError: (err) => {
        ui.showSwapToast(`LIVE SWAP ERROR: ${err.message}`);
      },
    });
  };

  const ui = new CabinetUI(root, {
    onSelectPreset: (styleId) => {
      synth.unlock();
      triggerPresetSwap(styleId, { staged: false });
    },
    onDropImageFile: (file, pitch) => {
      handleDroppedFile(file, pitch);
    },
    onToggleMode: (mode) => {
      activeMode = mode;
      synth.unlock();
      synth.trigger('ui_click', engine.getActivePack().synth);
      ui.showSwapToast(mode === 'live' ? 'LIVE PIPELINE MODE ACTIVE' : 'CACHED DEMO MODE ACTIVE');
    },
    onSelectLevel: (levelId) => {
      synth.unlock();
      const lvl = BUILTIN_LEVELS[levelId] ?? DEFAULT_LEVEL;
      engine.loadLevel(lvl);
      synth.trigger('manifest_ready', engine.getActivePack().synth);
      ui.syncLevelSelection(lvl.id);
      ui.updateTelemetry(engine.getSnapshot());
      ui.showSwapToast(`LEVEL: ${lvl.name.toUpperCase()}`);
    },
    onToggleMute: () => {
      synth.unlock();
      return synth.toggleMute();
    },
    onResetLevel: () => {
      synth.unlock();
      engine.resetLevel();
    },
    onDragHoverChange: (active) => {
      engine.setDragOverActive(active);
      if (active) {
        synth.trigger('drag_enter', engine.getActivePack().synth);
      }
    },
    onUserGesture: () => {
      synth.unlock();
    },
  });

  const bootPack = catalog.resolveStyle(catalog.getDefaultStyleId()) ?? catalog.getStyles()[0];
  engine = new GameEngine(ui.canvas, bootPack, DEFAULT_LEVEL);

  // Sync audio clock directly to engine simulation clock so OfflineAudioContext export is frame-exact!
  synth.setVirtualClockProvider(() => engine.getSnapshot().elapsedMs / 1000);
  synth.setActiveStyle(bootPack.id, bootPack.synth);

  // Initial UI render
  const bootSnap = engine.getSnapshot();
  ui.applyUiAssets(catalog.getUiAssets());
  ui.renderPresetDeck(catalog.getStyles(), engine.getActivePack().id);
  ui.updateActiveStyle(engine.getActivePack(), bootSnap.sheetArrival);
  ui.syncLevelSelection(bootSnap.levelId);
  ui.updateTelemetry(bootSnap);

  // Wire game events -> Web Audio synth + Cabinet UI
  engine.onEvent((event) => {
    const activePack = engine.getActivePack();
    synth.handleGameEvent(event, activePack.synth);

    switch (event.type) {
      case 'collect':
        ui.updateCollectibles(
          event.collectedCount,
          event.totalCollectibles,
          event.comboCount,
          event.score,
          true,
        );
        break;
      case 'checkpoint':
        ui.showSwapToast(
          event.label ? `CHECKPOINT · ${event.label.toUpperCase()}` : 'CHECKPOINT LOCKED!',
          'checkpoint',
        );
        break;
      case 'drop_received':
        ui.pulseDropSlot();
        ui.showSwapToast(`DROPPED: ${event.label.toUpperCase()}`);
        ui.updateSheetStrip(activePack, engine.getSnapshot().sheetArrival);
        break;
      case 'manifest_ready':
        ui.updateActiveStyle(event.pack, engine.getSnapshot().sheetArrival, engine.getSpeedupLabel());
        break;
      case 'sheet_ready':
        ui.updateSheetStrip(event.pack, engine.getSnapshot().sheetArrival, event.slot);
        break;
      case 'style_swapped':
        ui.updateActiveStyle(event.pack, engine.getSnapshot().sheetArrival, engine.getSpeedupLabel());
        ui.flashPresetCard(event.pack.id);
        ui.triggerSheetWave();
        ui.showSwapToast(
          event.midJump
            ? `MID-JUMP SWAP → ${event.pack.name.toUpperCase()}`
            : `STYLE LOCKED → ${event.pack.name.toUpperCase()}`,
        );
        break;
      case 'goal_reached': {
        const snap = engine.getSnapshot();
        ui.showEndCard(
          event.runTimeMs,
          event.swapCount,
          snap.visitedStyleIds,
          event.collectedCount ?? snap.collectedCount ?? 0,
          event.totalCollectibles ?? snap.totalCollectibles ?? 0,
        );
        break;
      }
      case 'level_reset': {
        const snap = engine.getSnapshot();
        ui.hideEndCard();
        ui.syncLevelSelection(event.levelId);
        ui.updateCollectibles(
          snap.collectedCount ?? 0,
          snap.totalCollectibles ?? 0,
          snap.comboCount ?? 0,
          snap.score,
          false,
        );
        break;
      }
      default:
        break;
    }
  });

  // Periodic lightweight telemetry refresh (FPS pill)
  window.setInterval(() => {
    ui.updateTelemetry(engine.getSnapshot());
  }, 400);

  // Quick-slam style hotkeys 1-5 (works mid-jump!)
  window.addEventListener('keydown', (e) => {
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
    if (
      e.code === 'Digit1' ||
      e.code === 'Digit2' ||
      e.code === 'Digit3' ||
      e.code === 'Digit4' ||
      e.code === 'Digit5'
    ) {
      const idx = Number(e.code.replace('Digit', '')) - 1;
      const styles = catalog.getStyles();
      const target = styles[idx];
      if (target) {
        synth.unlock();
        ui.pulseDropSlot();
        ui.flashPresetCard(target.id);
        triggerPresetSwap(target.id, { staged: false });
      }
    }
  });

  // Load cached style packs + UI surface manifest from /assets/* asynchronously without blocking boot
  void catalog.loadFromAssets().then((loaded) => {
    engine.preloadStylePacks(loaded.styles);
    ui.applyUiAssets(loaded.uiAssets);
    const refreshedActive = catalog.resolveStyle(engine.getActivePack().id);
    if (refreshedActive) {
      // Quietly upgrade active boot pack with loaded assets without bumping swapCount or firing toast/audio
      engine.refreshActivePackSilently(refreshedActive);
    }
    ui.renderPresetDeck(loaded.styles, engine.getActivePack().id);
    ui.updateActiveStyle(engine.getActivePack(), engine.getSnapshot().sheetArrival);
  });

  // Start the 60 fps loop immediately — player is ALREADY playing!
  engine.start();

  // Expose Playwright / Recording Automation Bridge (docs/CONTRACT.md §6)
  window.__STYLE_SWAP__ = {
    getState: () => {
      const snap = engine.getSnapshot();
      return {
        ...snap,
        clockMs: snap.elapsedMs,
        placeholderMode: snap.placeholder,
        availableStyleIds: catalog.listStyleIds(),
      };
    },
    listStyles: () => catalog.listStyleIds(),
    setInput: (partial) => engine.setInputOverride(partial),
    clearInput: () => engine.clearInputOverride(),
    resetLevel: () => {
      ui.hideEndCard();
      engine.resetLevel();
    },
    loadLevel: (levelOrJson) => {
      ui.hideEndCard();
      const target =
        typeof levelOrJson === 'string' && BUILTIN_LEVELS[levelOrJson]
          ? BUILTIN_LEVELS[levelOrJson]
          : levelOrJson;
      engine.loadLevel(target);
      const snap = engine.getSnapshot();
      ui.syncLevelSelection(snap.levelId);
      ui.updateTelemetry(snap);
    },
    swapStyle: (styleIdOrPack, options) => {
      if (typeof styleIdOrPack === 'string') {
        triggerPresetSwap(styleIdOrPack, options);
      } else {
        catalog.upsertStyle(styleIdOrPack);
        engine.swapStyle(styleIdOrPack, options);
        ui.renderPresetDeck(catalog.getStyles(), engine.getActivePack().id);
      }
    },
    dropFileMock: (styleId, options) => {
      ui.pulseDropSlot();
      ui.flashPresetCard(styleId);
      triggerPresetSwap(styleId, {
        staged: options?.staged ?? true,
        stageIntervalMs: options?.stageIntervalMs ?? 110,
        source: options?.source,
        latencyMs: options?.latencyMs,
        speedupLabel: options?.speedupLabel,
      });
    },
    setDeterministicClock: (enabled) => engine.setDeterministicClock(enabled),
    stepFrame: (dtMs = 1000 / 60) => {
      const snap = engine.stepFrame(dtMs);
      ui.updateTelemetry(snap);
      return snap;
    },
    getAudioLog: () =>
      synth.getEventLog().map((e) => ({
        timeMs: Math.round(e.timeSec * 1000),
        kind: e.kind,
        styleId: e.profile.preset,
        materialLabel: e.profile.materialLabel,
      })),
    clearAudioLog: () => synth.clearEventLog(),
    renderRecordedAudioWav: async (durationSec?: number) => {
      const wavBytes = await synth.renderRecordedAudioWav(durationSec);
      return `data:audio/wav;base64,${uint8ToBase64(wavBytes)}`;
    },
    renderSoundtrackWav: async (styleId: string, durationSec?: number) => {
      const wavBytes = await synth.renderSoundtrackWav(styleId, durationSec);
      return `data:audio/wav;base64,${uint8ToBase64(wavBytes)}`;
    },
    renderTimelineSoundtrackWav: async (
      timeline: Array<{ timeSec: number; styleId: string }>,
      durationSec: number,
    ) => {
      const wavBytes = await synth.renderTimelineSoundtrackWav(timeline, durationSec);
      return `data:audio/wav;base64,${uint8ToBase64(wavBytes)}`;
    },
    registerPipeline: (adapter) => registerStylePipeline(adapter),
  };
}

bootstrap();
