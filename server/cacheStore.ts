import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import type { PipelineCacheBackend } from '../src/pipeline/orchestrator.ts';
import type { Nb3PromptSpec } from '../src/pipeline/types.ts';

export interface DiskCacheMetadata {
  cacheKey: string;
  assetId: string;
  styleId: string;
  slot: string;
  publicUrl: string;
  keyedPublicUrl?: string;
  cachedFilePath?: string;
  cachedKeyedFilePath?: string;
  placeholder: boolean;
  provider: string;
  latencyMs: number;
  createdAt: string;
}

export interface DiskCacheIndex {
  version: number;
  updatedAt: string;
  entryCount: number;
  hits: number;
  misses: number;
  entries: Record<string, DiskCacheMetadata>;
}

/**
 * Persistent disk cache keyed strictly by `hash(prompt + inputs)` (SHA-256).
 * Stores metadata JSON and optional image/keyed PNG bytes under `assets/cache/`
 * so recordings are 100% repeatable while Live Mode writes fresh artifacts cleanly.
 */
export class DiskCacheStore implements PipelineCacheBackend {
  readonly cacheDir: string;
  private readonly indexPath: string;
  private hits = 0;
  private misses = 0;

  constructor(cacheDir: string) {
    this.cacheDir = cacheDir;
    this.indexPath = join(cacheDir, 'index.json');
    mkdirSync(cacheDir, { recursive: true });
  }

  private metaPath(cacheKey: string): string {
    return join(this.cacheDir, `${cacheKey}.json`);
  }

  private imagePath(cacheKey: string): string {
    return join(this.cacheDir, `${cacheKey}.png`);
  }

  private keyedImagePath(cacheKey: string): string {
    return join(this.cacheDir, `${cacheKey}-keyed.png`);
  }

  async get(cacheKey: string) {
    const metaFile = this.metaPath(cacheKey);
    if (!existsSync(metaFile)) {
      this.misses++;
      return null;
    }
    try {
      const meta = JSON.parse(readFileSync(metaFile, 'utf8')) as DiskCacheMetadata;
      this.hits++;
      return {
        publicUrl: meta.publicUrl,
        keyedPublicUrl: meta.keyedPublicUrl,
        placeholder: meta.placeholder,
        latencyMs: meta.latencyMs,
      };
    } catch {
      this.misses++;
      return null;
    }
  }

  async set(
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
  ): Promise<void> {
    mkdirSync(this.cacheDir, { recursive: true });

    let cachedFilePath: string | undefined;
    let cachedKeyedFilePath: string | undefined;

    if (entry.imageBytes && entry.imageBytes.length > 0) {
      cachedFilePath = this.imagePath(cacheKey);
      writeFileSync(cachedFilePath, entry.imageBytes);
    }
    if (entry.keyedBytes && entry.keyedBytes.length > 0) {
      cachedKeyedFilePath = this.keyedImagePath(cacheKey);
      writeFileSync(cachedKeyedFilePath, entry.keyedBytes);
    }

    const meta: DiskCacheMetadata = {
      cacheKey,
      assetId: entry.spec.id,
      styleId: entry.spec.styleId,
      slot: entry.spec.slot,
      publicUrl: entry.publicUrl,
      keyedPublicUrl: entry.keyedPublicUrl,
      cachedFilePath,
      cachedKeyedFilePath,
      placeholder: entry.placeholder,
      provider: entry.provider,
      latencyMs: entry.latencyMs,
      createdAt: new Date().toISOString(),
    };

    writeFileSync(this.metaPath(cacheKey), JSON.stringify(meta, null, 2) + '\n');
    this.rebuildIndex();
  }

  rebuildIndex(): DiskCacheIndex {
    mkdirSync(this.cacheDir, { recursive: true });
    const entries: Record<string, DiskCacheMetadata> = {};
    for (const file of readdirSync(this.cacheDir)) {
      if (!file.endsWith('.json') || file === 'index.json') continue;
      try {
        const meta = JSON.parse(
          readFileSync(join(this.cacheDir, file), 'utf8'),
        ) as DiskCacheMetadata;
        if (meta.cacheKey) {
          entries[meta.cacheKey] = meta;
        }
      } catch {
        // Ignore malformed partial cache files
      }
    }

    const index: DiskCacheIndex = {
      version: 1,
      updatedAt: new Date().toISOString(),
      entryCount: Object.keys(entries).length,
      hits: this.hits,
      misses: this.misses,
      entries,
    };
    writeFileSync(this.indexPath, JSON.stringify(index, null, 2) + '\n');
    return index;
  }

  getStats(): { entryCount: number; hits: number; misses: number } {
    const index = this.rebuildIndex();
    return {
      entryCount: index.entryCount,
      hits: this.hits,
      misses: this.misses,
    };
  }
}
