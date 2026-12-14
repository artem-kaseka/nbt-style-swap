import { describe, expect, it } from 'vitest';
import {
  LOOP_STEPS,
  SOUNDTRACK_BPM,
  STEP_SEC,
  midiToHz,
  resolveSoundtrackStyleKey,
} from './soundtrack';

describe('soundtrack sequencer constants and style mapping', () => {
  it('locks 8-bar loop duration to exactly 15.0 seconds at 128 BPM', () => {
    expect(SOUNDTRACK_BPM).toBe(128);
    expect(LOOP_STEPS).toBe(128);
    expect(LOOP_STEPS * STEP_SEC).toBeCloseTo(15.0, 6);
  });

  it('maps all 5 game styles to distinct soundtrack arrangements', () => {
    expect(resolveSoundtrackStyleKey('ballpoint-doodle')).toBe('ballpoint-doodle');
    expect(resolveSoundtrackStyleKey('delft-porcelain')).toBe('delft-porcelain');
    expect(resolveSoundtrackStyleKey('comic-halftone')).toBe('comic-halftone');
    expect(resolveSoundtrackStyleKey('felt-patch')).toBe('felt-patch');
    expect(resolveSoundtrackStyleKey('desk-platformer')).toBe('desk-platformer');
  });

  it('converts MIDI pitches accurately (A4 = 440 Hz)', () => {
    expect(midiToHz(69)).toBeCloseTo(440, 4);
    expect(midiToHz(62)).toBeCloseTo(293.6648, 3);
  });
});
