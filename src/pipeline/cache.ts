import type { CacheKeyInput } from './types.ts';

export const PIPELINE_CACHE_VERSION = 'nb3-style-swap-v1';

/**
 * Produces a canonical JSON string with recursively sorted object keys so
 * `hash(prompt + inputs)` is 100% deterministic across browsers, Node, and OSes.
 */
export function canonicalStringify(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return '[' + value.map(canonicalStringify).join(',') + ']';
  }
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj)
    .filter((k) => obj[k] !== undefined)
    .sort();
  return (
    '{' +
    keys
      .map((k) => JSON.stringify(k) + ':' + canonicalStringify(obj[k]))
      .join(',') +
    '}'
  );
}

/**
 * Computes a SHA-256 hex digest using standard Web Crypto (`crypto.subtle`),
 * working identically in desktop Chrome and Node.js v20+/v24 without node:* imports.
 */
export async function sha256Hex(data: string | Uint8Array): Promise<string> {
  const bytes =
    typeof data === 'string' ? new TextEncoder().encode(data) : data;
  // Create a tight copy backed by an explicit ArrayBuffer for strict DOM BufferSource typing
  const buffer = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(buffer).set(bytes);
  const digest = await globalThis.crypto.subtle.digest('SHA-256', buffer);
  const view = new Uint8Array(digest);
  let hex = '';
  for (let i = 0; i < view.length; i++) {
    hex += view[i].toString(16).padStart(2, '0');
  }
  return hex;
}

/**
 * Deterministic disk-cache key for every NB3 asset: `hash(prompt + inputs)`.
 */
export async function computeAssetCacheKey(
  input: CacheKeyInput,
): Promise<string> {
  const payload = canonicalStringify({
    v: input.version ?? PIPELINE_CACHE_VERSION,
    model: input.model,
    slot: input.slot,
    styleId: input.styleId,
    prompt: input.prompt.trim(),
    negativePrompt: input.negativePrompt.trim(),
    matteColor: input.matteColor?.toLowerCase() ?? null,
    referenceHash: input.referenceHash ?? null,
    aspectRatio: input.aspectRatio,
    width: input.width,
    height: input.height,
  });
  return sha256Hex(payload);
}

/**
 * Short 16-char cache key prefix suitable for readable filenames while preserving full SHA-256 in metadata.
 */
export function shortCacheKey(fullHex: string): string {
  return fullHex.slice(0, 16);
}
