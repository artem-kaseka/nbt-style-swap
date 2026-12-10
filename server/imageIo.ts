import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import type { RgbaImage } from '../src/pipeline/types.ts';
import { decodePng, encodePng } from './pngCodec.ts';

function isPngSignature(bytes: Uint8Array): boolean {
  return (
    bytes.length >= 8 &&
    bytes[0] === 137 &&
    bytes[1] === 80 &&
    bytes[2] === 78 &&
    bytes[3] === 71
  );
}

/**
 * Decodes PNG bytes natively via `pngCodec.ts`, or transcodes opaque NB3 JPG / WebP
 * bytes cleanly to PNG via system `ffmpeg` (zero npm dependencies).
 */
export function decodeImageBytesAsRgba(bytes: Uint8Array): RgbaImage {
  if (isPngSignature(bytes)) {
    return decodePng(bytes);
  }
  const pngOut = execFileSync(
    'ffmpeg',
    ['-v', 'error', '-i', 'pipe:0', '-f', 'image2pipe', '-vcodec', 'png', 'pipe:1'],
    { input: Buffer.from(bytes), maxBuffer: 64 * 1024 * 1024 },
  );
  return decodePng(new Uint8Array(pngOut.buffer, pngOut.byteOffset, pngOut.byteLength));
}

export function readImageAsRgba(filePath: string): RgbaImage {
  const bytes = readFileSync(filePath);
  return decodeImageBytesAsRgba(
    new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength),
  );
}

export function writeRgbaAsPng(filePath: string, image: RgbaImage): Uint8Array {
  const png = encodePng(image);
  mkdirSync(dirname(filePath), { recursive: true });
  writeFileSync(filePath, png);
  return png;
}

export function decodeDataUrlBytes(dataUrl: string): Uint8Array | null {
  const match = /^data:[^;]+;base64,(.+)$/.exec(dataUrl.trim());
  if (!match) return null;
  const buf = Buffer.from(match[1], 'base64');
  return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
}
