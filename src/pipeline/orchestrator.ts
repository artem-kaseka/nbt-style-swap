import { planStyleFromPitch } from '../neon/planner.ts';
import type {
  NeonLlmAdapter,
  SpriteSheetAsset,
  StripAsset,
  StylePack,
} from '../neon/types.ts';
import { computeAssetCacheKey } from './cache.ts';
import { cutoutSpriteSheet } from './cutout.ts';
import {
  buildStyleNb3Specs,
  DEFAULT_SPRITE_GRID,
  DEFAULT_SPRITE_REGIONS,
} from './promptBuilder.ts';
import type {
  Nb3PromptSpec,
  Nb3ProviderAdapter,
  PipelineProgressEvent,
  StyleSwapRequest,
} from './types.ts';

function nowMs(): number {
  return typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now()
    : Date.now();
}

export interface PipelineCacheBackend {
  get(cacheKey: string): Promise<{
    publicUrl: string;
    keyedPublicUrl?: string;
    placeholder: boolean;
    latencyMs: number;
  } | null>;
  set(
    cacheKey: string,
    entry: {
      spec: Nb3PromptSpec;
      imageBytes?: Uint8Array;
      keyedBytes?: Uint8Array;
      publicUrl: string;
      keyedPublicUrl?: string;
      placeholder: boolean;
      latencyMs: number;
      provider: string;
    },
  ): Promise<void>;
}

/**
 * Default HOLD-compliant placeholder adapter.
 * NEVER calls NB3 while HOLD is active; points to flat neutral labeled placeholder tiles
 * flagged `placeholder: true`.
 */
export const HOLD_PLACEHOLDER_ADAPTER: Nb3ProviderAdapter = {
  name: 'nb3-hold-placeholder',
  isPlaceholderOnly: true,
  async generate(spec: Nb3PromptSpec) {
    return {
      imageUrl: spec.publicUrl,
      latencyMs: 0,
      placeholder: true,
      provider: 'nb3-hold-placeholder',
    };
  },
};

export interface StyleSwapPipelineOptions {
  /** Guard flag: when true (default), real NB3 generation is blocked and placeholder tiles are used */
  nb3HoldActive?: boolean;
  nb3Provider?: Nb3ProviderAdapter;
  neonLlmAdapter?: NeonLlmAdapter;
  cache?: PipelineCacheBackend;
  modelName?: string;
  publicBaseUrl?: string;
  diskBaseDir?: string;
}

export class StyleSwapPipeline {
  readonly nb3HoldActive: boolean;
  private readonly nb3Provider: Nb3ProviderAdapter;
  private readonly neonLlmAdapter?: NeonLlmAdapter;
  private readonly cache?: PipelineCacheBackend;
  private readonly modelName: string;
  private readonly publicBaseUrl: string;
  private readonly diskBaseDir: string;

  constructor(options: StyleSwapPipelineOptions = {}) {
    this.nb3HoldActive = options.nb3HoldActive ?? true;
    this.nb3Provider =
      this.nb3HoldActive || !options.nb3Provider
        ? HOLD_PLACEHOLDER_ADAPTER
        : options.nb3Provider;
    this.neonLlmAdapter = options.neonLlmAdapter;
    this.cache = options.cache;
    this.modelName = options.modelName ?? 'nano-banana-3';
    this.publicBaseUrl = options.publicBaseUrl ?? '/assets';
    this.diskBaseDir = options.diskBaseDir ?? 'assets';
  }

  /**
   * Executes the full Neon -> NB3 (2-3 calls) -> LAB cutout pipeline,
   * streaming progressive events matching `docs/CONTRACT-game.md` §3.
   */
  async run(
    request: StyleSwapRequest,
    onEvent?: (event: PipelineProgressEvent) => void,
  ): Promise<{
    pack: StylePack;
    cacheKeys: Record<string, string>;
    stageTimings: {
      neonMs: number;
      nb3Ms: number;
      cutoutMs: number;
      totalMs: number;
    };
    cacheHit: boolean;
  }> {
    const tStart = nowMs();

    // Stage 1: Gemini Neon planning (pitch + ref -> manifest, anti-palette matte, level, physics, synth)
    const plan = await planStyleFromPitch({
      pitch: request.pitch ?? '',
      styleIdHint: request.styleIdHint,
      referenceName: request.referenceName,
      referenceHash: request.referenceHash,
      referencePaletteHexes: request.referencePaletteHexes,
      mode: request.mode ?? 'platformer',
      llmAdapter: this.neonLlmAdapter,
    });
    const neonMs = plan.latencyMs;

    const bundle = buildStyleNb3Specs(plan, {
      includeTerrainStrip: request.includeTerrainStrip ?? true,
      publicBaseUrl: this.publicBaseUrl,
      diskBaseDir: this.diskBaseDir,
    });

    const emit = (ev: PipelineProgressEvent) => {
      if (onEvent) onEvent(ev);
    };

    emit({
      type: 'manifest',
      styleId: plan.styleId,
      manifest: plan.manifest,
      physics: plan.physics,
      synth: plan.synth,
      level: request.mode === 'desk' ? plan.level : undefined,
      latencyMs: neonMs,
      cacheHit: false,
    });

    // Stage 2 & 3: Resolve 2-3 NB3 assets via disk cache keyed by hash(prompt+inputs)
    const cacheKeys: Record<string, string> = {};
    let totalNb3Ms = 0;
    let totalCutoutMs = 0;
    let allCacheHits = true;
    let anyPlaceholder = false;

    const resolvedAssets: {
      spriteSheet?: SpriteSheetAsset;
      backdropStrip?: StripAsset;
      terrainStrip?: StripAsset;
    } = {};

    for (const spec of bundle.specs) {
      const cacheKey = await computeAssetCacheKey({
        model: this.modelName,
        slot: spec.slot,
        styleId: spec.styleId,
        prompt: spec.prompt,
        negativePrompt: spec.negativePrompt,
        matteColor: spec.matteColor,
        referenceHash: request.referenceHash ?? spec.referenceAnchorId,
        aspectRatio: spec.aspectRatio,
        width: spec.width,
        height: spec.height,
      });
      cacheKeys[spec.slot] = cacheKey;

      let url = spec.publicUrl;
      let keyedUrl = spec.keyedPublicUrl ?? null;
      let isPlaceholder = true;
      let assetCacheHit = false;
      let assetLatencyMs = 0;

      const cached =
        !request.live && this.cache ? await this.cache.get(cacheKey) : null;

      if (cached) {
        url = cached.publicUrl;
        keyedUrl = cached.keyedPublicUrl ?? keyedUrl;
        isPlaceholder = cached.placeholder;
        assetCacheHit = true;
        assetLatencyMs = 0;
      } else {
        allCacheHits = false;
        const tAsset = nowMs();

        // Enforce HOLD gate strictly
        const provider = this.nb3HoldActive
          ? HOLD_PLACEHOLDER_ADAPTER
          : this.nb3Provider;
        const result = await provider.generate(spec, cacheKey);
        const nb3Elapsed =
          result.latencyMs > 0
            ? result.latencyMs
            : Number((nowMs() - tAsset).toFixed(2));
        totalNb3Ms += nb3Elapsed;
        isPlaceholder = result.placeholder;
        if (result.imageUrl) url = result.imageUrl;

        // If raw RGBA returned by a live NB3 call and sheet needs cutout, run LAB flood-fill + 6px sticker border
        if (spec.requiresCutout && result.rgba && spec.matteColor) {
          const cutResult = cutoutSpriteSheet(result.rgba, {
            matteColor: spec.matteColor,
            stickerBorderPx: plan.manifest.stickerBorderPx,
            stickerBorderColor: plan.manifest.palette.stickerBorder,
            outlineColor: plan.manifest.palette.ink,
            borderMode:
              spec.cutoutMode === 'palette-outline'
                ? 'palette-outline'
                : 'sticker',
          });
          totalCutoutMs += cutResult.totalElapsedMs;
        }

        assetLatencyMs = Number((nowMs() - tAsset).toFixed(2));

        if (this.cache) {
          await this.cache.set(cacheKey, {
            spec,
            imageBytes: result.imageBytes,
            publicUrl: url,
            keyedPublicUrl: keyedUrl ?? undefined,
            placeholder: isPlaceholder,
            latencyMs: assetLatencyMs,
            provider: result.provider,
          });
        }
      }

      if (isPlaceholder) anyPlaceholder = true;

      if (spec.slot === 'spriteSheet') {
        const asset: SpriteSheetAsset = {
          url,
          keyedUrl,
          placeholder: isPlaceholder,
          label: spec.label,
          matteColor: plan.manifest.antiPaletteMatte,
          applyDieCutBorder: !keyedUrl,
          grid: { ...DEFAULT_SPRITE_GRID },
          regions: { ...DEFAULT_SPRITE_REGIONS },
        };
        resolvedAssets.spriteSheet = asset;
        emit({
          type: 'asset',
          styleId: plan.styleId,
          slot: 'spriteSheet',
          asset,
          latencyMs: assetLatencyMs,
          cacheHit: assetCacheHit,
          placeholder: isPlaceholder,
        });
      } else if (spec.slot === 'backdropStrip') {
        const asset: StripAsset = {
          url,
          placeholder: isPlaceholder,
          label: spec.label,
          parallaxFactor: 0.25,
          seamlessX: true,
        };
        resolvedAssets.backdropStrip = asset;
        emit({
          type: 'asset',
          styleId: plan.styleId,
          slot: 'backdropStrip',
          asset,
          latencyMs: assetLatencyMs,
          cacheHit: assetCacheHit,
          placeholder: isPlaceholder,
        });
      } else if (spec.slot === 'terrainStrip') {
        const asset: StripAsset = {
          url,
          placeholder: isPlaceholder,
          label: spec.label,
          parallaxFactor: 0.85,
          seamlessX: true,
        };
        resolvedAssets.terrainStrip = asset;
        emit({
          type: 'asset',
          styleId: plan.styleId,
          slot: 'terrainStrip',
          asset,
          latencyMs: assetLatencyMs,
          cacheHit: assetCacheHit,
          placeholder: isPlaceholder,
        });
      }
    }

    const totalMs = Number((nowMs() - tStart).toFixed(2));
    const stageTimings = {
      neonMs: Number(neonMs.toFixed(2)),
      nb3Ms: Number(totalNb3Ms.toFixed(2)),
      cutoutMs: Number(totalCutoutMs.toFixed(2)),
      totalMs,
    };

    const pack: StylePack = {
      id: plan.styleId,
      name: plan.displayName,
      pitch: plan.pitch,
      materialTag: plan.materialTag,
      source: request.live ? 'live' : 'cached',
      latencyMs: totalMs,
      placeholder: anyPlaceholder,
      manifest: plan.manifest,
      physics: plan.physics,
      synth: plan.synth,
      assets: {
        referenceImage: {
          url: `${this.publicBaseUrl}/references/${plan.styleId}.png`,
          placeholder: anyPlaceholder,
          label: `REF CARD: ${plan.displayName.toUpperCase()}`,
        },
        spriteSheet: resolvedAssets.spriteSheet!,
        backdropStrip: resolvedAssets.backdropStrip!,
        terrainStrip: resolvedAssets.terrainStrip,
      },
      levelOverride: request.mode === 'desk' ? plan.level : undefined,
    };

    emit({
      type: 'complete',
      pack,
      latencyMs: totalMs,
      stageTimings,
      cacheHit: allCacheHits,
    });

    return {
      pack,
      cacheKeys,
      stageTimings,
      cacheHit: allCacheHits,
    };
  }
}

/**
 * Browser-side client adapter for Live Mode against `POST /api/style-swap`
 * (supports SSE streaming with real wall-clock latency reporting and falls back
 * to the local in-browser `StyleSwapPipeline` if the pipeline server is offline).
 */
export function createHttpStylePipelineAdapter(apiBaseUrl = '') {
  const localFallback = new StyleSwapPipeline({ nb3HoldActive: true });

  return {
    async swapStyle(
      request: StyleSwapRequest,
      onEvent?: (event: PipelineProgressEvent) => void,
    ): Promise<StylePack> {
      const endpoint = `${apiBaseUrl.replace(/\/$/, '')}/api/style-swap`;
      try {
        const res = await fetch(endpoint, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'text/event-stream, application/json',
          },
          body: JSON.stringify(request),
        });

        if (!res.ok) {
          throw new Error(`Pipeline API HTTP ${res.status}`);
        }

        const contentType = res.headers.get('content-type') ?? '';
        if (contentType.includes('text/event-stream') && res.body) {
          const reader = res.body.getReader();
          const decoder = new TextDecoder();
          let buffer = '';
          let finalPack: StylePack | null = null;

          while (true) {
            const { value, done } = await reader.read();
            if (done) break;
            buffer += decoder.decode(value, { stream: true });

            let sepIdx = buffer.indexOf('\n\n');
            while (sepIdx !== -1) {
              const block = buffer.slice(0, sepIdx);
              buffer = buffer.slice(sepIdx + 2);
              for (const line of block.split('\n')) {
                if (line.startsWith('data:')) {
                  const raw = line.slice(5).trim();
                  if (!raw) continue;
                  const parsed = JSON.parse(raw) as PipelineProgressEvent;
                  if (onEvent) onEvent(parsed);
                  if (parsed.type === 'complete') {
                    finalPack = parsed.pack;
                  }
                }
              }
              sepIdx = buffer.indexOf('\n\n');
            }
          }

          if (finalPack) return finalPack;
        } else {
          const json = (await res.json()) as {
            pack: StylePack;
            events?: PipelineProgressEvent[];
          };
          if (json.events && onEvent) {
            for (const ev of json.events) onEvent(ev);
          }
          return json.pack;
        }
      } catch {
        // Offline / static preview fallback: run local in-browser pipeline
      }

      const fallback = await localFallback.run(request, onEvent);
      return fallback.pack;
    },
  };
}
