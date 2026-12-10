import { defineConfig } from 'vitest/config';
import type { Plugin } from 'vite';
import { cpSync, existsSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { createPipelineMiddleware } from './server/index.ts';

/**
 * Mounts the shared pipeline & asset middleware directly into Vite (both dev & preview)
 * on port 5415, matching docs/CONTRACT.md §1 & §3:
 * - Serves `/assets/*` (with style alias resolution e.g. `comic-panel` -> `comic-halftone`)
 * - Serves `/api/*` (`/api/health`, `/api/styles`, `/api/manifest`, `/api/cache`,
 *   `POST /api/neon/plan`, `POST /api/style-swap` JSON/SSE, `POST /api/cutout`)
 * without requiring a separate process on port 5416.
 */
function styleSwapPipelinePlugin(): Plugin {
  const middleware = createPipelineMiddleware({
    projectRoot: __dirname,
    port: 5415,
    nb3HoldActive: false,
  });

  return {
    name: 'nbt-style-swap-pipeline',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        void middleware(req, res, next);
      });
    },
    configurePreviewServer(server) {
      server.middlewares.use((req, res, next) => {
        void middleware(req, res, next);
      });
    },
    closeBundle() {
      // Copy static NB3 runtime assets (styles, ui, references) into dist/assets/
      // for static deployments like GitHub Pages (excluding internal assets/cache).
      const distAssets = resolve(__dirname, 'dist', 'assets');
      mkdirSync(distAssets, { recursive: true });
      for (const subdir of ['styles', 'ui', 'references']) {
        const src = resolve(__dirname, 'assets', subdir);
        const dst = resolve(distAssets, subdir);
        if (existsSync(src)) {
          cpSync(src, dst, { recursive: true });
        }
      }
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [styleSwapPipelinePlugin()],
  resolve: {
    alias: {
      '@': resolve(__dirname, 'src'),
    },
  },
  server: {
    port: 5415,
    host: '127.0.0.1',
    strictPort: false,
  },
  preview: {
    port: 5415,
    host: '127.0.0.1',
  },
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
  },
});
