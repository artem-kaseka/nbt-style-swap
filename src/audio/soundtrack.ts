import type { StyleSynthProfile } from '@/game/types';

export type SoundtrackStyleKey =
  | 'ballpoint-doodle'
  | 'delft-porcelain'
  | 'comic-halftone'
  | 'felt-patch'
  | 'desk-platformer';

export interface SoundtrackTimelineEntry {
  timeSec: number;
  styleKey: SoundtrackStyleKey;
}

export const SOUNDTRACK_BPM = 128;
export const STEPS_PER_BAR = 16;
export const LOOP_BARS = 8;
export const LOOP_STEPS = STEPS_PER_BAR * LOOP_BARS; // 128 steps = 15.000 s exact at 128 BPM
export const STEP_SEC = 60 / SOUNDTRACK_BPM / 4; // 0.1171875 s

interface BarHarmony {
  bassRoot: number; // MIDI note
  bassFifth: number;
  bassWalk: number;
  chord: readonly number[]; // 4-note chord voicings (MIDI)
  scale: readonly number[]; // chord-friendly upper notes
}

// 8-bar uplifting D-major adventure progression:
// Dmaj7 | A6/9 | Bm7 | Gmaj7 | Dmaj7 | F#m7 | Gmaj7 | A7sus4->A7
const HARMONY: readonly BarHarmony[] = [
  { bassRoot: 38, bassFifth: 45, bassWalk: 42, chord: [50, 54, 57, 61], scale: [62, 64, 66, 69, 71, 74] }, // Dmaj7
  { bassRoot: 45, bassFifth: 52, bassWalk: 49, chord: [49, 52, 54, 59], scale: [61, 64, 66, 69, 71, 73] }, // A6/9
  { bassRoot: 47, bassFifth: 54, bassWalk: 45, chord: [50, 54, 57, 59], scale: [62, 64, 66, 69, 71, 74] }, // Bm7
  { bassRoot: 43, bassFifth: 50, bassWalk: 42, chord: [47, 50, 54, 59], scale: [62, 64, 66, 67, 71, 74] }, // Gmaj7
  { bassRoot: 38, bassFifth: 45, bassWalk: 40, chord: [50, 54, 57, 61], scale: [62, 64, 66, 69, 71, 74] }, // Dmaj7
  { bassRoot: 42, bassFifth: 49, bassWalk: 45, chord: [49, 52, 57, 61], scale: [61, 64, 66, 69, 71, 73] }, // F#m7
  { bassRoot: 43, bassFifth: 50, bassWalk: 47, chord: [47, 50, 54, 59], scale: [62, 64, 66, 67, 71, 74] }, // Gmaj7
  { bassRoot: 45, bassFifth: 52, bassWalk: 43, chord: [49, 52, 55, 57], scale: [61, 64, 67, 69, 71, 73] }, // A7 turnaround
];

// Catchy 8-bar platformer lead motif (MIDI notes, null = rest).
// Every style plays this iconic shared theme with its own instruments, groove, and counter-melody
// so mid-jump style swaps feel like instant interactive vertical-remixing!
const SHARED_MELODY: ReadonlyArray<number | null> = [
  // Bar 0 (Dmaj7)
  74, null, 73, null, 74, null, 78, null, null, 74, 73, null, 69, null, null, null,
  // Bar 1 (A6/9)
  73, null, 71, null, 73, null, 76, null, null, 73, 71, null, 69, null, 71, null,
  // Bar 2 (Bm7)
  71, null, 74, null, 78, null, 76, null, null, 74, 71, null, 69, null, 71, null,
  // Bar 3 (Gmaj7)
  74, null, null, 71, 74, null, 78, null, 76, null, 74, null, 73, null, null, null,
  // Bar 4 (Dmaj7 — climb higher!)
  74, null, 76, null, 78, null, 81, null, null, 78, 76, null, 74, null, 73, null,
  // Bar 5 (F#m7)
  76, null, 73, null, 76, null, 81, null, null, 78, 76, null, 73, null, null, null,
  // Bar 6 (Gmaj7)
  74, null, 71, null, 74, null, 78, null, 81, null, 78, null, 76, null, 74, null,
  // Bar 7 (A7 turnaround)
  76, null, 73, null, 76, null, 79, null, 78, null, 76, null, 73, null, 71, null,
];

// Baroque / counter-melody ornaments for Delft & Comic high-energy variations
const DELFT_ARP_INDEX = [0, 1, 2, 3, 2, 1, 3, 2, 0, 2, 3, 1, 2, 3, 2, 1];
const COMIC_BRASS_STEPS = new Set([0, 3, 6, 10, 14]);
const FELT_MALLET_STEPS = new Set([0, 2, 4, 6, 8, 10, 12, 14]);

export function resolveSoundtrackStyleKey(
  styleIdOrPreset: string,
  profile?: StyleSynthProfile,
): SoundtrackStyleKey {
  const lower = styleIdOrPreset.toLowerCase();
  if (lower.includes('delft') || lower.includes('porcelain')) return 'delft-porcelain';
  if (lower.includes('comic') || lower.includes('halftone')) return 'comic-halftone';
  if (lower.includes('felt') || lower.includes('patch') || lower.includes('wool')) return 'felt-patch';
  if (lower.includes('desk') || lower.includes('custom') || lower.includes('keyboard')) return 'desk-platformer';
  if (lower.includes('ballpoint') || lower.includes('doodle')) return 'ballpoint-doodle';

  if (profile) {
    if (profile.preset === 'porcelain') return 'delft-porcelain';
    if (profile.preset === 'comic') return 'comic-halftone';
    if (profile.preset === 'felt') return 'felt-patch';
    if (profile.preset === 'custom') return 'desk-platformer';
  }
  return 'ballpoint-doodle';
}

export function midiToHz(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

export interface MusicBus {
  input: GainNode;
  dispose?: () => void;
}

/**
 * Builds a stereo music bus with warm glue EQ + subtle tempo-synced dotted-eighth
 * stereo ping-pong delay so synthesized tracks sound spacious and studio-mixed.
 */
export function createMusicBus(ctx: BaseAudioContext, destination: AudioNode, level = 0.44): MusicBus {
  const input = ctx.createGain();
  input.gain.value = level;

  // Dry path with gentle high-shelf warmth
  const dryGain = ctx.createGain();
  dryGain.gain.value = 0.92;
  const masterFilter = ctx.createBiquadFilter();
  masterFilter.type = 'lowpass';
  masterFilter.frequency.value = 11500;
  masterFilter.Q.value = 0.5;

  input.connect(masterFilter);
  masterFilter.connect(dryGain);
  dryGain.connect(destination);

  // Tempo-synced dotted-eighth ping-pong delay (3 * STEP_SEC = 0.3515625 s)
  const delayTime = STEP_SEC * 3;
  const delayL = ctx.createDelay(1.0);
  const delayR = ctx.createDelay(1.0);
  delayL.delayTime.value = delayTime;
  delayR.delayTime.value = delayTime * 1.015; // slight Haas width

  const fbFilterL = ctx.createBiquadFilter();
  fbFilterL.type = 'lowpass';
  fbFilterL.frequency.value = 2600;
  const fbFilterR = ctx.createBiquadFilter();
  fbFilterR.type = 'lowpass';
  fbFilterR.frequency.value = 2400;

  const fbL = ctx.createGain();
  const fbR = ctx.createGain();
  fbL.gain.value = 0.24;
  fbR.gain.value = 0.22;

  const wetGain = ctx.createGain();
  wetGain.gain.value = 0.16;

  const merger = ctx.createChannelMerger(2);

  masterFilter.connect(delayL);
  delayL.connect(fbFilterL);
  fbFilterL.connect(merger, 0, 0);
  fbFilterL.connect(fbL);
  fbL.connect(delayR);

  delayR.connect(fbFilterR);
  fbFilterR.connect(merger, 0, 1);
  fbFilterR.connect(fbR);
  fbR.connect(delayL);

  merger.connect(wetGain);
  wetGain.connect(destination);

  return { input };
}

/**
 * Schedules a single 16th-note step (0..127) of the active style's arrangement.
 * Used identically for live real-time playback AND offline WAV/MP4 rendering!
 */
export function scheduleSoundtrackStep(
  ctx: BaseAudioContext,
  bus: AudioNode,
  noiseBuffer: AudioBuffer,
  stepIndex: number,
  baseTimeSec: number,
  styleKey: SoundtrackStyleKey,
): void {
  const wrapped = ((stepIndex % LOOP_STEPS) + LOOP_STEPS) % LOOP_STEPS;
  const bar = Math.floor(wrapped / STEPS_PER_BAR);
  const beatStep = wrapped % STEPS_PER_BAR;
  const harmony = HARMONY[bar];
  const melodyNote = SHARED_MELODY[wrapped];

  // Style-specific micro-swing on odd 16ths for authentic human feel
  const swingAmount =
    styleKey === 'desk-platformer'
      ? 0.16
      : styleKey === 'felt-patch'
        ? 0.11
        : styleKey === 'comic-halftone'
          ? 0.08
          : styleKey === 'ballpoint-doodle'
            ? 0.06
            : 0.0; // delft baroque is crisp and straight
  const t = baseTimeSec + (beatStep % 2 === 1 ? STEP_SEC * swingAmount : 0);

  switch (styleKey) {
    case 'ballpoint-doodle':
      scheduleBallpointStep(ctx, bus, noiseBuffer, t, beatStep, bar, harmony, melodyNote);
      break;
    case 'delft-porcelain':
      scheduleDelftStep(ctx, bus, noiseBuffer, t, beatStep, bar, harmony, melodyNote);
      break;
    case 'comic-halftone':
      scheduleComicStep(ctx, bus, noiseBuffer, t, beatStep, bar, harmony, melodyNote);
      break;
    case 'felt-patch':
      scheduleFeltStep(ctx, bus, noiseBuffer, t, beatStep, bar, harmony, melodyNote);
      break;
    case 'desk-platformer':
      scheduleDeskStep(ctx, bus, noiseBuffer, t, beatStep, bar, harmony, melodyNote);
      break;
  }
}

/**
 * Renders the full adaptive soundtrack timeline into an OfflineAudioContext.
 * Supports switching styles mid-bar seamlessly on the exact 16th-note grid.
 */
export function scheduleOfflineSoundtrack(
  ctx: OfflineAudioContext,
  destination: AudioNode,
  noiseBuffer: AudioBuffer,
  durationSec: number,
  timeline: readonly SoundtrackTimelineEntry[],
  level = 0.44,
): void {
  if (durationSec <= 0.05) return;

  // Fade out gently over the final 0.45 s so recordings end cleanly
  const outFade = ctx.createGain();
  const fadeStart = Math.max(0.05, durationSec - 0.45);
  outFade.gain.setValueAtTime(1, 0);
  outFade.gain.setValueAtTime(1, fadeStart);
  outFade.gain.linearRampToValueAtTime(0.0001, durationSec);
  outFade.connect(destination);

  const fadedBus = createMusicBus(ctx, outFade, level);

  const sorted = [...timeline].sort((a, b) => a.timeSec - b.timeSec);
  const startOffset = 0.02;
  const totalSteps = Math.floor((durationSec - startOffset - 0.06) / STEP_SEC);

  for (let step = 0; step < totalSteps; step++) {
    const t = startOffset + step * STEP_SEC;
    let active: SoundtrackStyleKey = sorted[0]?.styleKey ?? 'ballpoint-doodle';
    for (let i = 0; i < sorted.length; i++) {
      if (sorted[i].timeSec <= t + 0.005) {
        active = sorted[i].styleKey;
      } else {
        break;
      }
    }
    scheduleSoundtrackStep(ctx, fadedBus.input, noiseBuffer, step, t, active);
  }
}

/**
 * Live Web Audio lookahead sequencer running inside the browser.
 * Keeps a continuous 128 BPM phase-locked groove; calling setStyle() morphs
 * instruments on the very next 16th note without pausing or restarting the loop.
 */
export class LiveSoundtrackSequencer {
  private ctx: AudioContext | null = null;
  private bus: MusicBus | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private styleKey: SoundtrackStyleKey = 'ballpoint-doodle';
  private timerId: number | null = null;
  private nextStepTime = 0;
  private currentStep = 0;
  private running = false;

  attach(ctx: AudioContext, destination: AudioNode, noiseBuffer: AudioBuffer): void {
    if (this.ctx === ctx) return;
    this.ctx = ctx;
    this.noiseBuffer = noiseBuffer;
    this.bus = createMusicBus(ctx, destination, 1.32);
  }

  setStyle(styleIdOrPreset: string, profile?: StyleSynthProfile): void {
    this.styleKey = resolveSoundtrackStyleKey(styleIdOrPreset, profile);
  }

  getStyleKey(): SoundtrackStyleKey {
    return this.styleKey;
  }

  start(): void {
    if (this.running || !this.ctx || !this.bus || !this.noiseBuffer) return;
    this.running = true;
    this.nextStepTime = this.ctx.currentTime + 0.04;
    this.timerId = window.setInterval(() => this.tick(), 25);
  }

  stop(): void {
    this.running = false;
    if (this.timerId !== null) {
      window.clearInterval(this.timerId);
      this.timerId = null;
    }
  }

  private tick(): void {
    if (!this.running || !this.ctx || !this.bus || !this.noiseBuffer) return;
    if (this.ctx.state !== 'running') return;

    const lookaheadSec = 0.13;
    // Recover gracefully if tab was backgrounded
    if (this.nextStepTime < this.ctx.currentTime - 0.25) {
      this.nextStepTime = this.ctx.currentTime + 0.03;
    }

    while (this.nextStepTime < this.ctx.currentTime + lookaheadSec) {
      scheduleSoundtrackStep(
        this.ctx,
        this.bus.input,
        this.noiseBuffer,
        this.currentStep,
        this.nextStepTime,
        this.styleKey,
      );
      this.nextStepTime += STEP_SEC;
      this.currentStep = (this.currentStep + 1) % LOOP_STEPS;
    }
  }
}

/* ============================================================================
 * 1. BALLPOINT DOODLE — "Sketchbook Bounce"
 *    Acoustic guitar plucks, upright bass bounce, cheerful indie whistle lead,
 *    crisp pen-click rimshots & notebook paper-brush hats.
 * ========================================================================== */
function scheduleBallpointStep(
  ctx: BaseAudioContext,
  bus: AudioNode,
  noise: AudioBuffer,
  t: number,
  step: number,
  bar: number,
  h: BarHarmony,
  melody: number | null,
): void {
  // Warm sustained sketchbook chord pad on beat 1 so the mix always feels full
  if (step === 0) {
    playWarmPadChord(ctx, bus, t, h.chord, STEP_SEC * 15.2, 0.042, 1150, 'triangle');
  }

  // Bouncy acoustic upright bass
  if (step === 0 || step === 6 || step === 8 || step === 14) {
    const midi = step === 0 ? h.bassRoot : step === 6 ? h.bassFifth : step === 8 ? h.bassRoot + 12 : h.bassWalk;
    playPluckVoice(ctx, bus, t, midiToHz(midi), {
      osc: 'triangle',
      filterHz: 840,
      decay: 0.24,
      gain: 0.28,
      pan: -0.08,
    });
  }

  // Strummed acoustic-sketch guitar chords on offbeats
  if (step === 2 || step === 6 || step === 10 || step === 14) {
    const dir = step % 4 === 2 ? 1 : -1;
    h.chord.forEach((m, idx) => {
      const order = dir > 0 ? idx : h.chord.length - 1 - idx;
      playPluckVoice(ctx, bus, t + order * 0.011, midiToHz(m + 12), {
        osc: 'sawtooth',
        filterHz: 2050,
        q: 1.4,
        decay: 0.15,
        gain: 0.062,
        pan: -0.25 + idx * 0.16,
      });
    });
  }

  // Cheerful whistled / sketchbook flute lead
  if (melody !== null) {
    playWhistleLead(ctx, bus, noise, t, midiToHz(melody), STEP_SEC * 1.9, 0.165, 0.12);
  }

  // Tactile notebook percussion + turnaround fill on bars 3 & 7
  if (step === 0 || step === 10 || (bar % 2 === 1 && step === 7)) {
    playKick(ctx, bus, t, 132, 46, 0.115, 0.27);
  }
  if (step === 4 || step === 12 || ((bar === 3 || bar === 7) && (step === 14 || step === 15))) {
    playPenClickRim(ctx, bus, noise, t, step >= 14 ? 0.13 : 0.17, step === 15 ? -0.18 : 0.16);
  }
  if (step % 2 === 0 || step === 15) {
    playHat(ctx, bus, noise, t, step % 4 === 2 ? 0.055 : 0.028, 4800, step === 15 ? 0.075 : 0.05, -0.2);
  }
}

/* ============================================================================
 * 2. DELFT PORCELAIN — "Delft Chamber Chase"
 *    Pizzicato Baroque cello, sparkling harpsichord 16th arpeggios,
 *    crystalline glazed-porcelain celesta lead, delicate saucer chimes.
 * ========================================================================== */
function scheduleDelftStep(
  ctx: BaseAudioContext,
  bus: AudioNode,
  noise: AudioBuffer,
  t: number,
  step: number,
  _bar: number,
  h: BarHarmony,
  melody: number | null,
): void {
  // Lush chamber string swell on beat 1 of each bar
  if (step === 0) {
    playWarmPadChord(ctx, bus, t, h.chord, STEP_SEC * 15.4, 0.048, 1650, 'sawtooth');
  }

  // Baroque pizzicato cello walking eighth-notes
  if (step % 2 === 0) {
    const pattern = [h.bassRoot, h.bassRoot + 12, h.bassFifth, h.bassRoot + 12, h.bassRoot, h.bassFifth, h.bassWalk, h.bassFifth];
    const midi = pattern[(step / 2) % pattern.length];
    playPluckVoice(ctx, bus, t, midiToHz(midi), {
      osc: 'triangle',
      filterHz: 950,
      q: 1.8,
      decay: 0.19,
      gain: step % 4 === 0 ? 0.24 : 0.17,
      pan: -0.18,
    });
  }

  // Sparkling harpsichord 16th-note arpeggio
  const arpMidi = h.chord[DELFT_ARP_INDEX[step]] + (step >= 8 ? 12 : 0);
  playHarpsichordPluck(ctx, bus, t, midiToHz(arpMidi), 0.13, step % 4 === 0 ? 0.115 : 0.08, step % 2 === 0 ? -0.35 : 0.35);

  // Porcelain celesta / ceramic bell lead (crystalline inharmonic overtone!)
  if (melody !== null) {
    playPorcelainBell(ctx, bus, t, midiToHz(melody), 0.44, 0.185, 0.08);
  }

  // Light chamber timpani + delicate saucer-clink offbeats
  if (step === 0 || step === 8) {
    playKick(ctx, bus, t, midiToHz(h.bassRoot + 12) * 1.15, midiToHz(h.bassRoot), 0.16, 0.2);
  }
  if (step === 4 || step === 12) {
    playPorcelainBell(ctx, bus, t, 2680, 0.08, 0.055, 0.28);
    playHat(ctx, bus, noise, t, 0.035, 6800, 0.045, 0.24);
  }
  if (step % 4 === 2) {
    playHat(ctx, bus, noise, t, 0.025, 7600, 0.035, -0.24);
  }
}

/* ============================================================================
 * 3. COMIC HALFTONE — "Silver-Age Hero Funk"
 *    Syncopated slap-synth bass, punchy detuned brass horn stabs,
 *    heroic arcade lead, tight funky breakbeat drums!
 * ========================================================================== */
function scheduleComicStep(
  ctx: BaseAudioContext,
  bus: AudioNode,
  noise: AudioBuffer,
  t: number,
  step: number,
  bar: number,
  h: BarHarmony,
  melody: number | null,
): void {
  // Punchy silver-age organ/brass bed on beat 1
  if (step === 0) {
    playWarmPadChord(ctx, bus, t, h.chord, STEP_SEC * 14.5, 0.036, 1500, 'sawtooth');
  }

  // Funky syncopated slap bass
  if (step === 0 || step === 3 || step === 6 || step === 8 || step === 11 || step === 14) {
    const isPop = step === 3 || step === 11 || step === 14;
    const midi = isPop ? h.bassRoot + 12 : step === 6 ? h.bassFifth : h.bassRoot;
    playSlapBass(ctx, bus, t, midiToHz(midi), isPop ? 0.14 : 0.2, isPop ? 0.22 : 0.26);
  }

  // Punchy silver-age brass stabs
  if (COMIC_BRASS_STEPS.has(step) && (bar % 2 === 0 || step !== 14)) {
    const dur = step === 6 || step === 14 ? 0.16 : 0.1;
    h.chord.slice(0, 3).forEach((m, idx) => {
      playBrassStab(ctx, bus, t, midiToHz(m + 12), dur, 0.072, -0.28 + idx * 0.28);
    });
  }

  // Heroic arcade square/saw lead
  if (melody !== null) {
    playComicLead(ctx, bus, t, midiToHz(melody), STEP_SEC * 1.65, 0.125, 0.06);
  }

  // Tight funky breakbeat
  if (step === 0 || step === 6 || step === 10 || (bar === 7 && step === 14)) {
    playKick(ctx, bus, t, 155, 44, 0.13, 0.34);
  }
  if (step === 4 || step === 12) {
    playSnare(ctx, bus, noise, t, 0.14, 0.24);
  } else if (step === 9 || step === 15 || ((bar === 3 || bar === 7) && (step === 13 || step === 14))) {
    // Crisp ghost snare & funky turnaround fill
    playSnare(ctx, bus, noise, t, 0.075, step >= 13 ? 0.16 : 0.085);
  }
  playHat(ctx, bus, noise, t, step === 14 ? 0.095 : 0.032, step === 14 ? 5400 : 7200, step % 2 === 0 ? 0.07 : 0.04, 0.18);
}

/* ============================================================================
 * 4. STITCHED FELT — "Craft-Box Marimba"
 *    Cozy wooden marimba lead, kalimba/ukulele chord plucks,
 *    warm wooly bass, soft mallet kick + woodblock + brushed shaker.
 * ========================================================================== */
function scheduleFeltStep(
  ctx: BaseAudioContext,
  bus: AudioNode,
  noise: AudioBuffer,
  t: number,
  step: number,
  _bar: number,
  h: BarHarmony,
  melody: number | null,
): void {
  // Warm plush wool pad swell on beat 1
  if (step === 0) {
    playWarmPadChord(ctx, bus, t, h.chord, STEP_SEC * 15.5, 0.052, 880, 'sine');
  }

  // Warm wooly bass
  if (step === 0 || step === 6 || step === 8 || step === 12) {
    const midi = step === 0 || step === 8 ? h.bassRoot : step === 6 ? h.bassFifth : h.bassWalk;
    playPluckVoice(ctx, bus, t, midiToHz(midi), {
      osc: 'sine',
      filterHz: 420,
      decay: 0.32,
      gain: 0.32,
      pan: 0,
    });
  }

  // Cozy alternating kalimba / ukulele chord arpeggio
  if (FELT_MALLET_STEPS.has(step)) {
    const note = h.chord[(step / 2) % h.chord.length] + 12;
    playMarimbaNote(ctx, bus, t, midiToHz(note), 0.18, 0.085, step % 4 === 0 ? -0.32 : 0.32);
  }

  // Wooden marimba lead melody
  if (melody !== null) {
    playMarimbaNote(ctx, bus, t, midiToHz(melody), 0.28, 0.185, 0.05);
  }

  // Soft felt mallet kick, woodblock bounce, warm shaker
  if (step === 0 || step === 10) {
    playKick(ctx, bus, t, 102, 48, 0.13, 0.24);
  }
  if (step === 4 || step === 12 || step === 14) {
    playWoodblock(ctx, bus, t, step === 14 ? 980 : 760, step === 14 ? 0.075 : 0.11, -0.22);
  }
  if (step % 2 === 0) {
    playHat(ctx, bus, noise, t, 0.048, 3400, step % 4 === 2 ? 0.048 : 0.026, 0.26);
  }
}

/* ============================================================================
 * 5. DESK PLATFORMER — "Morning Coffee Rhodes"
 *    Lush FM Rhodes electric piano 7th chords, smooth walking lo-fi bass,
 *    glassy vibe bell lead, tactile mechanical-keycap & rimshot beat.
 * ========================================================================== */
function scheduleDeskStep(
  ctx: BaseAudioContext,
  bus: AudioNode,
  noise: AudioBuffer,
  t: number,
  step: number,
  bar: number,
  h: BarHarmony,
  melody: number | null,
): void {
  // Warm coffee-shop lo-fi pad bed on beat 1
  if (step === 0) {
    playWarmPadChord(ctx, bus, t, h.chord, STEP_SEC * 15.2, 0.045, 1100, 'triangle');
  }

  // Smooth lo-fi jazz-hop electric bass with chromatic pickup
  if (step === 0 || step === 5 || step === 8 || step === 14 || (bar % 2 === 1 && step === 15)) {
    const midi =
      step === 0
        ? h.bassRoot
        : step === 5
          ? h.bassFifth
          : step === 8
            ? h.bassRoot
            : step === 14
              ? h.bassWalk
              : h.bassWalk + 1;
    playPluckVoice(ctx, bus, t, midiToHz(midi), {
      osc: 'triangle',
      filterHz: 620,
      decay: 0.28,
      gain: 0.28,
      pan: -0.05,
    });
  }

  // Lush Rhodes 7th chords (on beat 1 and syncopated "and" of 2)
  if (step === 0 || step === 6 || step === 12) {
    const dur = step === 0 ? 0.62 : step === 6 ? 0.48 : 0.34;
    const gain = step === 0 ? 0.072 : 0.052;
    h.chord.forEach((m, idx) => {
      playRhodesNote(ctx, bus, t + idx * 0.008, midiToHz(m + 12), dur, gain, -0.3 + idx * 0.2);
    });
  }

  // Playful glassy vibe/Rhodes bell lead
  if (melody !== null) {
    playRhodesNote(ctx, bus, t, midiToHz(melody), 0.36, 0.135, 0.12);
  }

  // Lo-fi coffee-shop groove: warm kick, crisp rimshot snare, mechanical keycap hats!
  if (step === 0 || step === 7 || step === 10) {
    playKick(ctx, bus, t, 122, 46, 0.12, 0.26);
  }
  if (step === 4 || step === 12) {
    playSnare(ctx, bus, noise, t, 0.1, 0.15);
    playPenClickRim(ctx, bus, noise, t, 0.12, -0.14);
  }
  if (step % 2 === 0 || step === 11) {
    // Tactile keycap click-hat
    playHat(ctx, bus, noise, t, 0.024, 4200 + (step % 4) * 520, step % 4 === 2 ? 0.058 : 0.036, 0.22);
  }
}

/* ============================================================================
 * INSTRUMENT VOICES (pure Web Audio synthesis, zero samples)
 * ========================================================================== */

function createPannedDest(ctx: BaseAudioContext, bus: AudioNode, pan: number): AudioNode {
  if (typeof ctx.createStereoPanner === 'function' && Math.abs(pan) > 0.01) {
    const panner = ctx.createStereoPanner();
    panner.pan.value = Math.max(-1, Math.min(1, pan));
    panner.connect(bus);
    return panner;
  }
  return bus;
}

function playWarmPadChord(
  ctx: BaseAudioContext,
  bus: AudioNode,
  t: number,
  chordMidi: readonly number[],
  dur: number,
  levelPerVoice: number,
  cutoffHz: number,
  oscType: OscillatorType,
): void {
  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.setValueAtTime(cutoffHz * 0.72, t);
  filter.frequency.linearRampToValueAtTime(cutoffHz, t + dur * 0.35);
  filter.frequency.linearRampToValueAtTime(cutoffHz * 0.65, t + dur);
  filter.Q.value = 0.7;

  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.0001, t);
  gain.gain.linearRampToValueAtTime(1.0, t + Math.min(0.24, dur * 0.2));
  gain.gain.setValueAtTime(0.9, t + dur * 0.72);
  gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);

  filter.connect(gain);
  gain.connect(bus);

  chordMidi.slice(0, 3).forEach((midi, idx) => {
    const osc = ctx.createOscillator();
    const vg = ctx.createGain();
    osc.type = oscType;
    osc.frequency.setValueAtTime(midiToHz(midi + 12), t);
    osc.detune.value = (idx - 1) * 5;
    vg.gain.value = levelPerVoice;
    osc.connect(vg);
    vg.connect(filter);
    osc.start(t);
    osc.stop(t + dur + 0.03);
  });
}

function playPluckVoice(
  ctx: BaseAudioContext,
  bus: AudioNode,
  t: number,
  freq: number,
  opts: { osc: OscillatorType; filterHz: number; q?: number; decay: number; gain: number; pan?: number },
): void {
  const osc = ctx.createOscillator();
  const filter = ctx.createBiquadFilter();
  const gain = ctx.createGain();

  osc.type = opts.osc;
  osc.frequency.setValueAtTime(freq, t);

  filter.type = 'lowpass';
  filter.frequency.setValueAtTime(opts.filterHz * 1.9, t);
  filter.frequency.exponentialRampToValueAtTime(Math.max(120, opts.filterHz * 0.55), t + opts.decay);
  filter.Q.value = opts.q ?? 1.1;

  gain.gain.setValueAtTime(0.0001, t);
  gain.gain.linearRampToValueAtTime(opts.gain, t + 0.006);
  gain.gain.exponentialRampToValueAtTime(0.0001, t + opts.decay);

  osc.connect(filter);
  filter.connect(gain);
  gain.connect(createPannedDest(ctx, bus, opts.pan ?? 0));

  osc.start(t);
  osc.stop(t + opts.decay + 0.02);
}

function playWhistleLead(
  ctx: BaseAudioContext,
  bus: AudioNode,
  noise: AudioBuffer,
  t: number,
  freq: number,
  dur: number,
  level: number,
  pan: number,
): void {
  const dest = createPannedDest(ctx, bus, pan);
  const osc = ctx.createOscillator();
  const vib = ctx.createOscillator();
  const vibGain = ctx.createGain();
  const gain = ctx.createGain();

  osc.type = 'sine';
  osc.frequency.setValueAtTime(freq * 0.985, t);
  osc.frequency.exponentialRampToValueAtTime(freq, t + 0.025);

  vib.type = 'sine';
  vib.frequency.value = 5.6;
  vibGain.gain.value = freq * 0.009;
  vib.connect(vibGain);
  vibGain.connect(osc.frequency);

  gain.gain.setValueAtTime(0.0001, t);
  gain.gain.linearRampToValueAtTime(level, t + 0.022);
  gain.gain.exponentialRampToValueAtTime(level * 0.65, t + dur * 0.65);
  gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);

  osc.connect(gain);
  gain.connect(dest);
  osc.start(t);
  vib.start(t);
  osc.stop(t + dur + 0.02);
  vib.stop(t + dur + 0.02);

  // Subtle airy breath chiff on attack
  const n = ctx.createBufferSource();
  n.buffer = noise;
  const bp = ctx.createBiquadFilter();
  bp.type = 'bandpass';
  bp.frequency.value = Math.min(6000, freq * 2.1);
  bp.Q.value = 4;
  const ng = ctx.createGain();
  ng.gain.setValueAtTime(0.0001, t);
  ng.gain.linearRampToValueAtTime(level * 0.16, t + 0.01);
  ng.gain.exponentialRampToValueAtTime(0.0001, t + 0.055);
  n.connect(bp);
  bp.connect(ng);
  ng.connect(dest);
  n.start(t);
  n.stop(t + 0.065);
}

function playHarpsichordPluck(
  ctx: BaseAudioContext,
  bus: AudioNode,
  t: number,
  freq: number,
  dur: number,
  level: number,
  pan: number,
): void {
  const dest = createPannedDest(ctx, bus, pan);
  const o1 = ctx.createOscillator();
  const o2 = ctx.createOscillator();
  const bp = ctx.createBiquadFilter();
  const g = ctx.createGain();

  o1.type = 'sawtooth';
  o2.type = 'sawtooth';
  o1.frequency.setValueAtTime(freq, t);
  o2.frequency.setValueAtTime(freq * 2, t);
  o2.detune.value = 4;

  bp.type = 'bandpass';
  bp.frequency.setValueAtTime(Math.min(6800, freq * 3.4), t);
  bp.frequency.exponentialRampToValueAtTime(Math.max(400, freq * 1.4), t + dur);
  bp.Q.value = 1.6;

  g.gain.setValueAtTime(0.0001, t);
  g.gain.linearRampToValueAtTime(level, t + 0.002);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);

  const g2 = ctx.createGain();
  g2.gain.value = 0.45;

  o1.connect(bp);
  o2.connect(g2);
  g2.connect(bp);
  bp.connect(g);
  g.connect(dest);

  o1.start(t);
  o2.start(t);
  o1.stop(t + dur + 0.015);
  o2.stop(t + dur + 0.015);
}

function playPorcelainBell(
  ctx: BaseAudioContext,
  bus: AudioNode,
  t: number,
  freq: number,
  dur: number,
  level: number,
  pan: number,
): void {
  const dest = createPannedDest(ctx, bus, pan);
  const o1 = ctx.createOscillator();
  const o2 = ctx.createOscillator();
  const g1 = ctx.createGain();
  const g2 = ctx.createGain();

  o1.type = 'sine';
  o1.frequency.setValueAtTime(freq, t);
  o2.type = 'sine';
  o2.frequency.setValueAtTime(Math.min(14000, freq * 2.756), t);

  g1.gain.setValueAtTime(0.0001, t);
  g1.gain.linearRampToValueAtTime(level, t + 0.003);
  g1.gain.exponentialRampToValueAtTime(0.0001, t + dur);

  g2.gain.setValueAtTime(0.0001, t);
  g2.gain.linearRampToValueAtTime(level * 0.28, t + 0.002);
  g2.gain.exponentialRampToValueAtTime(0.0001, t + dur * 0.45);

  o1.connect(g1);
  o2.connect(g2);
  g1.connect(dest);
  g2.connect(dest);

  o1.start(t);
  o2.start(t);
  o1.stop(t + dur + 0.02);
  o2.stop(t + dur * 0.5 + 0.02);
}

function playSlapBass(
  ctx: BaseAudioContext,
  bus: AudioNode,
  t: number,
  freq: number,
  dur: number,
  level: number,
): void {
  const o1 = ctx.createOscillator();
  const o2 = ctx.createOscillator();
  const filter = ctx.createBiquadFilter();
  const g = ctx.createGain();

  o1.type = 'sawtooth';
  o2.type = 'square';
  o1.frequency.setValueAtTime(freq, t);
  o2.frequency.setValueAtTime(freq * 0.5, t);

  filter.type = 'lowpass';
  filter.frequency.setValueAtTime(2200, t);
  filter.frequency.exponentialRampToValueAtTime(260, t + dur * 0.72);
  filter.Q.value = 3.2;

  g.gain.setValueAtTime(0.0001, t);
  g.gain.linearRampToValueAtTime(level, t + 0.004);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);

  const subG = ctx.createGain();
  subG.gain.value = 0.45;
  o1.connect(filter);
  o2.connect(subG);
  subG.connect(filter);
  filter.connect(g);
  g.connect(bus);

  o1.start(t);
  o2.start(t);
  o1.stop(t + dur + 0.02);
  o2.stop(t + dur + 0.02);
}

function playBrassStab(
  ctx: BaseAudioContext,
  bus: AudioNode,
  t: number,
  freq: number,
  dur: number,
  level: number,
  pan: number,
): void {
  const dest = createPannedDest(ctx, bus, pan);
  const o1 = ctx.createOscillator();
  const o2 = ctx.createOscillator();
  const filter = ctx.createBiquadFilter();
  const g = ctx.createGain();

  o1.type = 'sawtooth';
  o2.type = 'sawtooth';
  o1.frequency.setValueAtTime(freq, t);
  o2.frequency.setValueAtTime(freq, t);
  o1.detune.value = -7;
  o2.detune.value = 7;

  filter.type = 'lowpass';
  filter.frequency.setValueAtTime(600, t);
  filter.frequency.exponentialRampToValueAtTime(3200, t + 0.024);
  filter.frequency.exponentialRampToValueAtTime(1100, t + dur);
  filter.Q.value = 2.0;

  g.gain.setValueAtTime(0.0001, t);
  g.gain.linearRampToValueAtTime(level, t + 0.012);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);

  o1.connect(filter);
  o2.connect(filter);
  filter.connect(g);
  g.connect(dest);

  o1.start(t);
  o2.start(t);
  o1.stop(t + dur + 0.02);
  o2.stop(t + dur + 0.02);
}

function playComicLead(
  ctx: BaseAudioContext,
  bus: AudioNode,
  t: number,
  freq: number,
  dur: number,
  level: number,
  pan: number,
): void {
  const dest = createPannedDest(ctx, bus, pan);
  const o1 = ctx.createOscillator();
  const o2 = ctx.createOscillator();
  const filter = ctx.createBiquadFilter();
  const g = ctx.createGain();

  o1.type = 'square';
  o2.type = 'sawtooth';
  o1.frequency.setValueAtTime(freq, t);
  o2.frequency.setValueAtTime(freq, t);
  o2.detune.value = 8;

  filter.type = 'lowpass';
  filter.frequency.setValueAtTime(4200, t);
  filter.frequency.exponentialRampToValueAtTime(1400, t + dur);
  filter.Q.value = 2.6;

  g.gain.setValueAtTime(0.0001, t);
  g.gain.linearRampToValueAtTime(level, t + 0.005);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);

  const g2 = ctx.createGain();
  g2.gain.value = 0.55;
  o1.connect(filter);
  o2.connect(g2);
  g2.connect(filter);
  filter.connect(g);
  g.connect(dest);

  o1.start(t);
  o2.start(t);
  o1.stop(t + dur + 0.02);
  o2.stop(t + dur + 0.02);
}

function playMarimbaNote(
  ctx: BaseAudioContext,
  bus: AudioNode,
  t: number,
  freq: number,
  dur: number,
  level: number,
  pan: number,
): void {
  const dest = createPannedDest(ctx, bus, pan);
  const o1 = ctx.createOscillator();
  const o2 = ctx.createOscillator();
  const g1 = ctx.createGain();
  const g2 = ctx.createGain();

  o1.type = 'sine';
  o1.frequency.setValueAtTime(freq, t);
  // Real wooden marimba bar has a tuned 4th-harmonic (3.98x) short mallet ping
  o2.type = 'sine';
  o2.frequency.setValueAtTime(Math.min(12000, freq * 3.98), t);

  g1.gain.setValueAtTime(0.0001, t);
  g1.gain.linearRampToValueAtTime(level, t + 0.004);
  g1.gain.exponentialRampToValueAtTime(0.0001, t + dur);

  g2.gain.setValueAtTime(0.0001, t);
  g2.gain.linearRampToValueAtTime(level * 0.25, t + 0.002);
  g2.gain.exponentialRampToValueAtTime(0.0001, t + 0.045);

  o1.connect(g1);
  o2.connect(g2);
  g1.connect(dest);
  g2.connect(dest);

  o1.start(t);
  o2.start(t);
  o1.stop(t + dur + 0.02);
  o2.stop(t + 0.06);
}

function playRhodesNote(
  ctx: BaseAudioContext,
  bus: AudioNode,
  t: number,
  freq: number,
  dur: number,
  level: number,
  pan: number,
): void {
  const dest = createPannedDest(ctx, bus, pan);
  // Classic warm FM Rhodes electric piano: sine carrier + 14:1 tine transient + 2:1 warm body
  const carrier = ctx.createOscillator();
  const mod = ctx.createOscillator();
  const modGain = ctx.createGain();
  const gain = ctx.createGain();

  carrier.type = 'sine';
  carrier.frequency.setValueAtTime(freq, t);

  mod.type = 'sine';
  mod.frequency.setValueAtTime(freq * 7, t);

  modGain.gain.setValueAtTime(freq * 0.9, t);
  modGain.gain.exponentialRampToValueAtTime(0.01, t + 0.065);

  gain.gain.setValueAtTime(0.0001, t);
  gain.gain.linearRampToValueAtTime(level, t + 0.008);
  gain.gain.exponentialRampToValueAtTime(level * 0.5, t + dur * 0.45);
  gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);

  mod.connect(modGain);
  modGain.connect(carrier.frequency);
  carrier.connect(gain);
  gain.connect(dest);

  carrier.start(t);
  mod.start(t);
  carrier.stop(t + dur + 0.02);
  mod.stop(t + 0.09);
}

/* ============================================================================
 * PERCUSSION VOICES
 * ========================================================================== */

function playKick(
  ctx: BaseAudioContext,
  bus: AudioNode,
  t: number,
  startHz: number,
  endHz: number,
  dur: number,
  level: number,
): void {
  const osc = ctx.createOscillator();
  const g = ctx.createGain();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(startHz, t);
  osc.frequency.exponentialRampToValueAtTime(Math.max(28, endHz), t + dur * 0.72);

  g.gain.setValueAtTime(0.0001, t);
  g.gain.linearRampToValueAtTime(level, t + 0.003);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);

  osc.connect(g);
  g.connect(bus);
  osc.start(t);
  osc.stop(t + dur + 0.015);
}

function playSnare(
  ctx: BaseAudioContext,
  bus: AudioNode,
  noise: AudioBuffer,
  t: number,
  dur: number,
  level: number,
): void {
  const n = ctx.createBufferSource();
  n.buffer = noise;
  const bp = ctx.createBiquadFilter();
  bp.type = 'bandpass';
  bp.frequency.value = 1900;
  bp.Q.value = 0.85;
  const ng = ctx.createGain();
  ng.gain.setValueAtTime(0.0001, t);
  ng.gain.linearRampToValueAtTime(level, t + 0.002);
  ng.gain.exponentialRampToValueAtTime(0.0001, t + dur);

  n.connect(bp);
  bp.connect(ng);
  ng.connect(bus);
  n.start(t);
  n.stop(t + dur + 0.015);

  const body = ctx.createOscillator();
  const bg = ctx.createGain();
  body.type = 'triangle';
  body.frequency.setValueAtTime(215, t);
  body.frequency.exponentialRampToValueAtTime(125, t + 0.055);
  bg.gain.setValueAtTime(level * 0.65, t);
  bg.gain.exponentialRampToValueAtTime(0.0001, t + 0.06);
  body.connect(bg);
  bg.connect(bus);
  body.start(t);
  body.stop(t + 0.07);
}

function playPenClickRim(
  ctx: BaseAudioContext,
  bus: AudioNode,
  noise: AudioBuffer,
  t: number,
  level: number,
  pan: number,
): void {
  const dest = createPannedDest(ctx, bus, pan);
  const osc = ctx.createOscillator();
  const g = ctx.createGain();
  osc.type = 'triangle';
  osc.frequency.setValueAtTime(1550, t);
  osc.frequency.exponentialRampToValueAtTime(520, t + 0.028);
  g.gain.setValueAtTime(level, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + 0.032);
  osc.connect(g);
  g.connect(dest);
  osc.start(t);
  osc.stop(t + 0.04);

  const n = ctx.createBufferSource();
  n.buffer = noise;
  const hp = ctx.createBiquadFilter();
  hp.type = 'bandpass';
  hp.frequency.value = 3400;
  hp.Q.value = 2.0;
  const ng = ctx.createGain();
  ng.gain.setValueAtTime(level * 0.55, t);
  ng.gain.exponentialRampToValueAtTime(0.0001, t + 0.025);
  n.connect(hp);
  hp.connect(ng);
  ng.connect(dest);
  n.start(t);
  n.stop(t + 0.035);
}

function playWoodblock(
  ctx: BaseAudioContext,
  bus: AudioNode,
  t: number,
  freq: number,
  level: number,
  pan: number,
): void {
  const dest = createPannedDest(ctx, bus, pan);
  const osc = ctx.createOscillator();
  const g = ctx.createGain();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(freq * 1.08, t);
  osc.frequency.exponentialRampToValueAtTime(freq, t + 0.015);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.linearRampToValueAtTime(level, t + 0.002);
  g.gain.exponentialRampToValueAtTime(0.0001, t + 0.06);
  osc.connect(g);
  g.connect(dest);
  osc.start(t);
  osc.stop(t + 0.07);
}

function playHat(
  ctx: BaseAudioContext,
  bus: AudioNode,
  noise: AudioBuffer,
  t: number,
  dur: number,
  freq: number,
  level: number,
  pan: number,
): void {
  const dest = createPannedDest(ctx, bus, pan);
  const n = ctx.createBufferSource();
  n.buffer = noise;
  const hp = ctx.createBiquadFilter();
  hp.type = 'highpass';
  hp.frequency.value = freq;
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.linearRampToValueAtTime(level, t + 0.002);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);

  n.connect(hp);
  hp.connect(g);
  g.connect(dest);
  n.start(t);
  n.stop(t + dur + 0.012);
}
