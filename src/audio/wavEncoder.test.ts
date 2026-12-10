import { describe, expect, it } from 'vitest';
import { PLACEHOLDER_STYLE_PACKS } from '@/game/placeholders';
import { StyleSynthEngine } from './synth';
import { encodeWavPcm16 } from './wavEncoder';

describe('Web Audio Synth Engine & WAV Encoder', () => {
  it('encodes a valid stereo 16-bit PCM RIFF/WAVE buffer', () => {
    const sampleRate = 48000;
    const left = new Float32Array([0, 0.5, -0.5, 1.2, -1.2]);
    const right = new Float32Array([0, -0.25, 0.25, 0.8, -0.8]);
    const wav = encodeWavPcm16([left, right], sampleRate);

    // 44-byte header + 5 frames * 2 channels * 2 bytes = 64 bytes
    expect(wav.byteLength).toBe(44 + 5 * 4);
    expect(String.fromCharCode(...wav.slice(0, 4))).toBe('RIFF');
    expect(String.fromCharCode(...wav.slice(8, 12))).toBe('WAVE');
    expect(String.fromCharCode(...wav.slice(12, 16))).toBe('fmt ');
    expect(String.fromCharCode(...wav.slice(36, 40))).toBe('data');

    const view = new DataView(wav.buffer);
    expect(view.getUint16(22, true)).toBe(2); // stereo
    expect(view.getUint32(24, true)).toBe(sampleRate);
    expect(view.getUint16(34, true)).toBe(16); // 16-bit
    // Clamped peak sample at index 3 left channel -> 0x7fff
    expect(view.getInt16(44 + 3 * 4, true)).toBe(0x7fff);
  });

  it('logs timestamped audio events with each material synth timbre across style swaps', () => {
    const synth = new StyleSynthEngine();
    let clock = 0.5;
    synth.setVirtualClockProvider(() => clock);

    const [ballpoint, delft, comic] = PLACEHOLDER_STYLE_PACKS;
    synth.handleGameEvent({ type: 'jump', style: ballpoint, airJump: false }, ballpoint.synth);
    clock = 0.85;
    synth.handleGameEvent(
      { type: 'style_swapped', pack: delft, previousStyleId: ballpoint.id, midJump: true, latencyMs: 1840 },
      delft.synth,
    );
    clock = 8.5;
    synth.handleGameEvent(
      { type: 'style_swapped', pack: comic, previousStyleId: delft.id, midJump: true, latencyMs: 1960 },
      comic.synth,
    );

    const log = synth.getEventLog();
    expect(log).toHaveLength(3);
    expect(log[0].profile.preset).toBe('ballpoint');
    expect(log[1].profile.preset).toBe('porcelain');
    expect(log[2].profile.preset).toBe('comic');
    expect(log[1].timeSec).toBeCloseTo(0.85, 3);
  });
});
