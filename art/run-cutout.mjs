#!/usr/bin/env node
/**
 * CLI tool to run LAB flood-fill + edge erosion + chroma spill suppression +
 * die-cut sticker border (or cabinet window cutout) on any raw NB3 opaque JPG or PNG.
 *
 * Usage:
 *   node art/run-cutout.mjs --input assets/styles/delft-porcelain/sheet.jpg \
 *     --output assets/styles/delft-porcelain/sheet-keyed.png \
 *     --matte "#00ff3b" --mode sticker --border-px 6 --border-color "#f7f1e3"
 */

import { resolve } from 'node:path';
import {
  cutoutCabinetWindow,
  cutoutSingleSprite,
  cutoutSpriteSheet,
} from '../src/pipeline/cutout.ts';
import { readImageAsRgba, writeRgbaAsPng } from '../server/imageIo.ts';

function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i++) {
    const key = argv[i];
    if (key.startsWith('--')) {
      const name = key.slice(2);
      const next = argv[i + 1];
      if (next && !next.startsWith('--')) {
        args[name] = next;
        i++;
      } else {
        args[name] = 'true';
      }
    }
  }
  return args;
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  if (!args.input || !args.output) {
    console.error(
      'Usage: node art/run-cutout.mjs --input <path> --output <path> [--matte #00ff3b] [--mode sticker|palette-outline|clean|window] [--single]',
    );
    process.exit(1);
  }

  const inputPath = resolve(args.input);
  const outputPath = resolve(args.output);
  const matteColor = args.matte || '#00ff3b';
  const mode = args.mode || 'sticker';

  const rgba = readImageAsRgba(inputPath);

  if (mode === 'window') {
    const keyed = cutoutCabinetWindow(rgba, matteColor);
    writeRgbaAsPng(outputPath, keyed);
    console.log(
      `[run-cutout] Cabinet window cutout saved -> ${outputPath} (${keyed.width}x${keyed.height})`,
    );
    return;
  }

  const options = {
    matteColor,
    borderMode: mode === 'palette-outline' || mode === 'clean' ? mode : 'sticker',
    stickerBorderPx: Number(args['border-px'] ?? 6),
    stickerBorderColor: args['border-color'] || '#f7f1e3',
    outlineColor: args['outline-color'] || '#1a1a24',
    erodeRadiusPx: Number(args['erode-px'] ?? 1.5),
  };

  if (args.single === 'true') {
    const res = cutoutSingleSprite(rgba, options);
    writeRgbaAsPng(outputPath, res.image);
    console.log(
      `[run-cutout] Single sprite cutout -> ${outputPath} (matte=${res.calibratedMatteHex}, despilled=${res.despilledPixels}, ${res.elapsedMs}ms)`,
    );
    return;
  }

  const res = cutoutSpriteSheet(rgba, options);
  writeRgbaAsPng(outputPath, res.keyedSheet);
  console.log(
    `[run-cutout] Sprite sheet cutout -> ${outputPath} (matte=${res.calibratedMatteHex}, 7 sprites, ${res.totalElapsedMs}ms)`,
  );
}

main();
