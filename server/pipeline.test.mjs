import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { DiskCacheStore } from './cacheStore.ts';
import { startPipelineServer } from './index.ts';
import { decodePng, encodePng, fillRect } from './pngCodec.ts';

const PROJECT_ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));

test('PNG codec encodes and decodes RGBA images losslessly', () => {
  const img = { width: 32, height: 24, data: new Uint8ClampedArray(32 * 24 * 4) };
  fillRect(img, 0, 0, 32, 24, 15, 45, 95, 255);
  fillRect(img, 6, 6, 12, 10, 247, 241, 227, 180);

  const bytes = encodePng(img);
  const decoded = decodePng(bytes);

  assert.equal(decoded.width, 32);
  assert.equal(decoded.height, 24);
  assert.deepEqual(Array.from(decoded.data), Array.from(img.data));
});

test('DiskCacheStore persists metadata and image bytes keyed by hash(prompt+inputs)', async () => {
  const tempDir = mkdtempSync(join(tmpdir(), 'nbt-cache-test-'));
  try {
    const store = new DiskCacheStore(tempDir);
    const key = 'a'.repeat(64);
    assert.equal(await store.get(key), null);

    await store.set(key, {
      spec: {
        id: 'test__sheet',
        category: 'style',
        styleId: 'delft-porcelain',
        slot: 'spriteSheet',
        label: 'TEST',
        outputPath: 'assets/test.png',
        publicUrl: '/assets/test.png',
        width: 16,
        height: 16,
        aspectRatio: '1:1',
        prompt: 'test',
        negativePrompt: '',
        anchorChainDepth: 1,
        placeholder: true,
        requiresCutout: true,
      },
      imageBytes: new Uint8Array([1, 2, 3, 4]),
      publicUrl: '/assets/test.png',
      keyedPublicUrl: '/assets/test-keyed.png',
      placeholder: true,
      latencyMs: 12.5,
      provider: 'nb3-hold-placeholder',
    });

    const hit = await store.get(key);
    assert.ok(hit);
    assert.equal(hit.publicUrl, '/assets/test.png');
    assert.equal(hit.keyedPublicUrl, '/assets/test-keyed.png');
    assert.equal(hit.placeholder, true);

    const stats = store.getStats();
    assert.equal(stats.entryCount, 1);
    assert.equal(stats.hits, 1);
    assert.equal(stats.misses, 1);
  } finally {
    rmSync(tempDir, { recursive: true, force: true });
  }
});

test('Pipeline HTTP/SSE server serves health, styles, manifest, live swap, cutout, and static assets', async () => {
  const { server, url } = await startPipelineServer({
    projectRoot: PROJECT_ROOT,
    port: 0,
    nb3HoldActive: true,
  });

  try {
    // 1. Health check
    const healthRes = await fetch(`${url}/api/health`);
    assert.equal(healthRes.status, 200);
    const health = await healthRes.json();
    assert.equal(health.ok, true);
    assert.equal(health.nb3HoldActive, true);
    assert.equal(health.stylesCount, 5);

    // 2. Cached styles index matches CONTRACT-game.md
    const stylesRes = await fetch(`${url}/api/styles`);
    assert.equal(stylesRes.status, 200);
    const styles = await stylesRes.json();
    assert.equal(styles.defaultStyleId, 'ballpoint-doodle');
    assert.equal(styles.styles.length, 5);
    assert.equal(typeof styles.nb3HoldActive, 'boolean');
    assert.equal(
      styles.styles.every((s) => s.placeholder === styles.nb3HoldActive),
      true,
    );

    // 3. Master NB3 asset manifest
    const manifestRes = await fetch(`${url}/api/manifest`);
    assert.equal(manifestRes.status, 200);
    const manifest = await manifestRes.json();
    assert.equal(manifest.nb3HoldActive, styles.nb3HoldActive);
    assert.equal(manifest.entries.length, 23);

    // 4. POST /api/style-swap (SSE streaming in live mode)
    const sseRes = await fetch(`${url}/api/style-swap`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'text/event-stream',
      },
      body: JSON.stringify({
        styleIdHint: 'felt-patch',
        live: true,
      }),
    });
    assert.equal(sseRes.status, 200);
    assert.match(sseRes.headers.get('content-type') || '', /text\/event-stream/);
    const sseText = await sseRes.text();
    const events = sseText
      .split('\n\n')
      .map((b) => b.trim())
      .filter((b) => b.startsWith('data:'))
      .map((b) => JSON.parse(b.slice(5).trim()));

    assert.equal(events[0].type, 'manifest');
    assert.equal(events[events.length - 1].type, 'complete');
    assert.equal(events[events.length - 1].pack.id, 'felt-patch');
    assert.equal(events[events.length - 1].pack.source, 'live');
    assert.equal(events[events.length - 1].pack.placeholder, true);

    // 5. POST /api/style-swap (JSON cached mode hits disk cache!)
    const cachedRes = await fetch(`${url}/api/style-swap`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ styleIdHint: 'delft-porcelain', live: false }),
    });
    assert.equal(cachedRes.status, 200);
    const cachedJson = await cachedRes.json();
    assert.equal(cachedJson.pack.id, 'delft-porcelain');
    assert.equal(cachedJson.cacheHit, true);

    // 6. POST /api/cutout
    const testSprite = { width: 64, height: 64, data: new Uint8ClampedArray(64 * 64 * 4) };
    fillRect(testSprite, 0, 0, 64, 64, 0, 255, 59, 255);
    fillRect(testSprite, 18, 18, 28, 28, 30, 60, 140, 255);
    const dataUrl = `data:image/png;base64,${Buffer.from(encodePng(testSprite)).toString('base64')}`;

    const cutRes = await fetch(`${url}/api/cutout`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        imageDataUrl: dataUrl,
        mode: 'single',
        options: { matteColor: '#00ff3b', borderMode: 'sticker', stickerBorderPx: 6 },
      }),
    });
    assert.equal(cutRes.status, 200);
    const cutJson = await cutRes.json();
    assert.ok(cutJson.pngDataUrl.startsWith('data:image/png;base64,'));
    assert.ok(cutJson.removedMattePixels > 2000);

    // 7. Static keyed placeholder asset served over HTTP (canonical + alias URLs)
    const assetRes = await fetch(`${url}/assets/styles/delft-porcelain/sheet-keyed.png`);
    assert.equal(assetRes.status, 200);
    assert.equal(assetRes.headers.get('content-type'), 'image/png');
    const pngBytes = new Uint8Array(await assetRes.arrayBuffer());
    const decoded = decodePng(pngBytes);
    assert.ok(decoded.width >= 1024);
    assert.ok(decoded.height >= 512);
    // Matte corner should be transparent in pre-keyed sheet!
    assert.equal(decoded.data[3], 0);

    const aliasAssetRes = await fetch(`${url}/assets/styles/comic-panel/sheet-keyed.png`);
    assert.equal(aliasAssetRes.status, 200);
    assert.equal(aliasAssetRes.headers.get('content-type'), 'image/png');

    // 8. POST /api/style-swap accepts frontend fileName/imageDataUrl aliases as well as canonical referenceName/referenceDataUrl
    const uploadRes = await fetch(`${url}/api/style-swap`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({
        pitch: 'Delft blue porcelain teacup sprint',
        fileName: 'delft-mug.png',
        imageDataUrl: dataUrl,
        live: true,
      }),
    });
    assert.equal(uploadRes.status, 200);
    const uploadJson = await uploadRes.json();
    assert.equal(uploadJson.pack.id, 'delft-porcelain');
    assert.equal(uploadJson.pack.source, 'live');
    assert.equal(uploadJson.pack.placeholder, true);
  } finally {
    await new Promise((resolveClose) => server.close(resolveClose));
  }
});

test('art/generate-nb3.mjs strictly blocks execution while NB3 HOLD is active', () => {
  let exitCode = 0;
  let stderr = '';
  try {
    execFileSync(process.execPath, [join(PROJECT_ROOT, 'art', 'generate-nb3.mjs')], {
      encoding: 'utf8',
      stdio: 'pipe',
    });
  } catch (err) {
    exitCode = err.status ?? 1;
    stderr = String(err.stderr || '');
  }
  assert.equal(exitCode, 2);
  assert.match(stderr, /NB3 HOLD IS ACTIVE/);
});
