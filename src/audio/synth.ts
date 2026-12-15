import type { GameEvent, SheetSlot, StyleSynthProfile } from '@/game/types';
import {
  LiveSoundtrackSequencer,
  resolveSoundtrackStyleKey,
  scheduleOfflineSoundtrack,
  type SoundtrackStyleKey,
  type SoundtrackTimelineEntry,
} from './soundtrack';
import { encodeWavPcm16 } from './wavEncoder';

export type SoundKind =
  | 'jump'
  | 'land'
  | 'step'
  | 'bounce'
  | 'collect'
  | 'checkpoint'
  | 'hazard_hit'
  | 'goal_reached'
  | 'drop_received'
  | 'manifest_ready'
  | 'sheet_ready'
  | 'style_swapped'
  | 'ui_click'
  | 'drag_enter';

export interface AudioEventRecord {
  timeSec: number;
  kind: SoundKind;
  profile: StyleSynthProfile;
  intensity?: number;
  slotIndex?: number;
  comboCount?: number;
}

/**
 * Pure Web Audio API material-aware synthesizer (zero audio samples).
 *
 * Every game and UI interaction triggers a synthesized voice shaped by the active
 * StyleSynthProfile:
 * - ballpoint: dry paper scratch noise burst + crisp pen-click transient
 * - porcelain: luminous ceramic bell partials (2.756 inharmonic ratio + high-Q ring)
 * - comic: punchy brassy sawtooth/square pop-art stab + rapid filter sweep
 * - felt: warm wooly cushioned marimba (lowpass triangle + gentle wooden harmonic)
 *
 * Also logs timestamped sound events and can render them offline via OfflineAudioContext
 * to a 16-bit PCM WAV for frame-exact Playwright -> ffmpeg demo muxing.
 */
export class StyleSynthEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private muted = false;
  private volume = 0.86;
  private stepCounter = 0;
  private readonly eventLog: AudioEventRecord[] = [];
  private readonly styleTimeline: SoundtrackTimelineEntry[] = [];
  private readonly soundtrack = new LiveSoundtrackSequencer();
  private virtualClockSec: (() => number) | null = null;

  setVirtualClockProvider(provider: (() => number) | null): void {
    this.virtualClockSec = provider;
  }

  setActiveStyle(styleId: string, profile?: StyleSynthProfile): void {
    const styleKey = resolveSoundtrackStyleKey(styleId, profile);
    this.soundtrack.setStyle(styleKey, profile);
    const timeSec = this.virtualClockSec ? this.virtualClockSec() : 0;
    const prev = this.styleTimeline[this.styleTimeline.length - 1];
    if (!prev || prev.styleKey !== styleKey) {
      this.styleTimeline.push({ timeSec, styleKey });
    }
  }

  getActiveSoundtrackKey(): SoundtrackStyleKey {
    return this.soundtrack.getStyleKey();
  }

  unlock(): void {
    if (typeof window === 'undefined') return;
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    if (!this.ctx) {
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.muted ? 0 : this.volume;

      const compressor = this.ctx.createDynamicsCompressor();
      compressor.threshold.value = -12;
      compressor.knee.value = 18;
      compressor.ratio.value = 4;
      compressor.attack.value = 0.003;
      compressor.release.value = 0.12;

      this.masterGain.connect(compressor);
      compressor.connect(this.ctx.destination);
      this.noiseBuffer = createDeterministicNoiseBuffer(this.ctx, 1.0);
      this.soundtrack.attach(this.ctx, this.masterGain, this.noiseBuffer);
    }

    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    this.soundtrack.start();
  }

  isMuted(): boolean {
    return this.muted;
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(muted ? 0 : this.volume, this.ctx.currentTime, 0.015);
    }
  }

  toggleMute(): boolean {
    this.setMuted(!this.muted);
    return this.muted;
  }

  getEventLog(): AudioEventRecord[] {
    return [...this.eventLog];
  }

  clearEventLog(): void {
    this.eventLog.length = 0;
    const currentKey = this.soundtrack.getStyleKey();
    this.styleTimeline.length = 0;
    this.styleTimeline.push({ timeSec: 0, styleKey: currentKey });
  }

  handleGameEvent(event: GameEvent, fallbackProfile: StyleSynthProfile): void {
    switch (event.type) {
      case 'jump':
        this.trigger('jump', event.style.synth, { intensity: event.airJump ? 1.1 : 1.0 });
        break;
      case 'land':
        this.trigger('land', event.style.synth, {
          intensity: Math.min(1.2, Math.max(0.3, event.impactSpeed / 650)),
        });
        break;
      case 'step':
        this.stepCounter += 1;
        this.trigger('step', event.style.synth, { slotIndex: this.stepCounter % 4 });
        break;
      case 'bounce':
        this.trigger('bounce', event.style.synth, {
          intensity: Math.min(1.25, Math.max(0.85, Math.abs(event.velocity) / 760)),
        });
        break;
      case 'collect':
        this.trigger('collect', event.style.synth, {
          intensity: Math.min(1.2, 0.95 + Math.min(event.comboCount, 6) * 0.04),
          comboCount: event.comboCount,
        });
        break;
      case 'checkpoint':
        this.trigger('checkpoint', event.style.synth);
        break;
      case 'hazard_hit':
        this.trigger('hazard_hit', event.style.synth);
        break;
      case 'goal_reached':
        this.trigger('goal_reached', event.style.synth);
        break;
      case 'drop_received':
        this.trigger('drop_received', fallbackProfile);
        break;
      case 'manifest_ready':
        this.trigger('manifest_ready', event.pack.synth);
        break;
      case 'sheet_ready':
        this.trigger('sheet_ready', event.pack.synth, { slotIndex: slotToIndex(event.slot) });
        break;
      case 'style_swapped':
        this.setActiveStyle(event.pack.id, event.pack.synth);
        this.trigger('style_swapped', event.pack.synth, { intensity: event.midJump ? 1.15 : 1.0 });
        break;
      case 'level_reset':
        this.trigger('ui_click', fallbackProfile);
        break;
    }
  }

  trigger(
    kind: SoundKind,
    profile: StyleSynthProfile,
    opts?: { intensity?: number; slotIndex?: number; comboCount?: number },
  ): void {
    const timeSec = this.virtualClockSec ? this.virtualClockSec() : performance.now() / 1000;
    this.eventLog.push({
      timeSec,
      kind,
      profile: { ...profile, scale: [...profile.scale] },
      intensity: opts?.intensity,
      slotIndex: opts?.slotIndex,
      comboCount: opts?.comboCount,
    });

    if (this.muted || !this.ctx || !this.masterGain || !this.noiseBuffer) {
      return;
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }

    scheduleSound(
      this.ctx,
      this.masterGain,
      this.noiseBuffer,
      this.ctx.currentTime + 0.004,
      kind,
      profile,
      opts?.intensity ?? 1,
      opts?.slotIndex ?? 0,
      opts?.comboCount ?? 1,
    );
  }

  /**
   * Renders all recorded sound events offline into a 16-bit PCM WAV buffer
   * for exact-sync ffmpeg AAC audio muxing during Playwright frame-by-frame recording.
   */
  async renderRecordedAudioWav(durationSec?: number, sampleRate = 48000): Promise<Uint8Array> {
    if (typeof OfflineAudioContext === 'undefined') {
      return encodeWavPcm16([new Float32Array(sampleRate)], sampleRate);
    }

    const lastTime = this.eventLog.reduce((max, e) => Math.max(max, e.timeSec), 0);
    const totalSec = Math.max(0.5, durationSec ?? lastTime + 1.4);
    const offline = new OfflineAudioContext(2, Math.ceil(totalSec * sampleRate), sampleRate);

    const master = offline.createGain();
    master.gain.value = this.volume;

    const compressor = offline.createDynamicsCompressor();
    compressor.threshold.value = -12;
    compressor.knee.value = 18;
    compressor.ratio.value = 4;
    master.connect(compressor);
    compressor.connect(offline.destination);

    const noiseBuf = createDeterministicNoiseBuffer(offline, 1.0);
    const minTime = this.eventLog.length > 0 ? Math.min(0, this.eventLog[0].timeSec) : 0;

    // Layer the adaptive 5-style soundtrack timeline underneath the gameplay SFX
    const normalizedTimeline: SoundtrackTimelineEntry[] =
      this.styleTimeline.length > 0
        ? this.styleTimeline.map((entry) => ({
            timeSec: Math.max(0, entry.timeSec - minTime),
            styleKey: entry.styleKey,
          }))
        : [{ timeSec: 0, styleKey: this.soundtrack.getStyleKey() }];

    scheduleOfflineSoundtrack(offline, master, noiseBuf, totalSec, normalizedTimeline, 1.28);

    for (const evt of this.eventLog) {
      const start = Math.max(0.01, evt.timeSec - minTime);
      if (start >= totalSec - 0.05) continue;
      scheduleSound(
        offline,
        master,
        noiseBuf,
        start,
        evt.kind,
        evt.profile,
        evt.intensity ?? 1,
        evt.slotIndex ?? 0,
        evt.comboCount ?? 1,
      );
    }

    const rendered = await offline.startRendering();
    const left = rendered.getChannelData(0);
    const right = rendered.numberOfChannels > 1 ? rendered.getChannelData(1) : left;
    return encodeWavPcm16([left, right], sampleRate);
  }

  /**
   * Renders a standalone stereo 16-bit WAV for a single style's soundtrack loop
   * (15.0 s = 8 full bars at 128 BPM by default).
   */
  async renderSoundtrackWav(
    styleId: string,
    durationSec = 15.0,
    sampleRate = 48000,
  ): Promise<Uint8Array> {
    if (typeof OfflineAudioContext === 'undefined') {
      return encodeWavPcm16([new Float32Array(sampleRate)], sampleRate);
    }

    const totalSec = Math.max(1.0, durationSec);
    const offline = new OfflineAudioContext(2, Math.ceil(totalSec * sampleRate), sampleRate);

    const master = offline.createGain();
    master.gain.value = 1.05;

    const compressor = offline.createDynamicsCompressor();
    compressor.threshold.value = -14;
    compressor.knee.value = 16;
    compressor.ratio.value = 3.5;
    compressor.attack.value = 0.004;
    compressor.release.value = 0.14;
    master.connect(compressor);
    compressor.connect(offline.destination);

    const noiseBuf = createDeterministicNoiseBuffer(offline, 1.0);
    const styleKey = resolveSoundtrackStyleKey(styleId);
    scheduleOfflineSoundtrack(offline, master, noiseBuf, totalSec, [{ timeSec: 0, styleKey }], 1.45);

    const rendered = await offline.startRendering();
    const left = rendered.getChannelData(0);
    const right = rendered.numberOfChannels > 1 ? rendered.getChannelData(1) : left;
    return encodeWavPcm16([left, right], sampleRate);
  }

  /**
   * Renders a custom multi-style adaptive soundtrack timeline into a stereo 16-bit WAV
   * (used for remixing/muxing the exact morphing score into demo videos).
   */
  async renderTimelineSoundtrackWav(
    timeline: Array<{ timeSec: number; styleId: string }>,
    durationSec: number,
    sampleRate = 48000,
  ): Promise<Uint8Array> {
    if (typeof OfflineAudioContext === 'undefined') {
      return encodeWavPcm16([new Float32Array(sampleRate)], sampleRate);
    }

    const totalSec = Math.max(1.0, durationSec);
    const offline = new OfflineAudioContext(2, Math.ceil(totalSec * sampleRate), sampleRate);

    const master = offline.createGain();
    master.gain.value = 1.0;

    const compressor = offline.createDynamicsCompressor();
    compressor.threshold.value = -13;
    compressor.knee.value = 16;
    compressor.ratio.value = 3.5;
    compressor.attack.value = 0.004;
    compressor.release.value = 0.14;
    master.connect(compressor);
    compressor.connect(offline.destination);

    const noiseBuf = createDeterministicNoiseBuffer(offline, 1.0);
    const resolved: SoundtrackTimelineEntry[] = timeline.map((entry) => ({
      timeSec: Math.max(0, entry.timeSec),
      styleKey: resolveSoundtrackStyleKey(entry.styleId),
    }));
    scheduleOfflineSoundtrack(offline, master, noiseBuf, totalSec, resolved, 1.38);

    const rendered = await offline.startRendering();
    const left = rendered.getChannelData(0);
    const right = rendered.numberOfChannels > 1 ? rendered.getChannelData(1) : left;
    return encodeWavPcm16([left, right], sampleRate);
  }
}

function slotToIndex(slot: SheetSlot): number {
  if (slot === 'spriteSheet') return 0;
  if (slot === 'backdropStrip') return 1;
  return 2;
}

function semitoneFreq(baseHz: number, semitones: number): number {
  return baseHz * Math.pow(2, semitones / 12);
}

function createDeterministicNoiseBuffer(ctx: BaseAudioContext, durationSec: number): AudioBuffer {
  const length = Math.max(1, Math.floor(ctx.sampleRate * durationSec));
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  // Deterministic LCG PRNG so offline renders match live playback consistently
  let seed = 0x51a7e501;
  for (let i = 0; i < length; i++) {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    data[i] = (seed / 0xffffffff) * 2 - 1;
  }
  return buffer;
}

function scheduleSound(
  ctx: BaseAudioContext,
  dest: AudioNode,
  noiseBuffer: AudioBuffer,
  t0: number,
  kind: SoundKind,
  profile: StyleSynthProfile,
  intensity: number,
  slotIndex: number,
  comboCount = 1,
): void {
  switch (kind) {
    case 'jump':
      playJump(ctx, dest, noiseBuffer, t0, profile, intensity);
      break;
    case 'land':
      playLand(ctx, dest, noiseBuffer, t0, profile, intensity);
      break;
    case 'step':
      playStep(ctx, dest, noiseBuffer, t0, profile, slotIndex);
      break;
    case 'bounce':
      playBounce(ctx, dest, noiseBuffer, t0, profile, intensity);
      break;
    case 'collect':
      playCollect(ctx, dest, noiseBuffer, t0, profile, intensity, comboCount);
      break;
    case 'checkpoint':
      playCheckpoint(ctx, dest, noiseBuffer, t0, profile);
      break;
    case 'hazard_hit':
      playHazardHit(ctx, dest, noiseBuffer, t0, profile);
      break;
    case 'drop_received':
      playDropReceived(ctx, dest, noiseBuffer, t0, profile);
      break;
    case 'manifest_ready':
      playManifestReady(ctx, dest, t0, profile);
      break;
    case 'sheet_ready':
      playSheetReady(ctx, dest, noiseBuffer, t0, profile, slotIndex);
      break;
    case 'style_swapped':
      playStyleSwapped(ctx, dest, noiseBuffer, t0, profile, intensity);
      break;
    case 'goal_reached':
      playGoalFanfare(ctx, dest, noiseBuffer, t0, profile);
      break;
    case 'ui_click':
      playUiClick(ctx, dest, t0, profile);
      break;
    case 'drag_enter':
      playDragEnter(ctx, dest, t0, profile);
      break;
  }
}

function playToneVoice(
  ctx: BaseAudioContext,
  dest: AudioNode,
  t0: number,
  opts: {
    freqStart: number;
    freqEnd?: number;
    oscType: OscillatorType;
    harmonicRatio: number;
    filterFreq: number;
    filterQ: number;
    attackSec: number;
    decaySec: number;
    gain: number;
    detuneCents?: number;
  },
): void {
  const osc1 = ctx.createOscillator();
  const osc2 = ctx.createOscillator();
  const filter = ctx.createBiquadFilter();
  const env = ctx.createGain();
  const harmonicGain = ctx.createGain();

  osc1.type = opts.oscType;
  osc2.type = opts.oscType === 'sawtooth' ? 'square' : 'sine';
  osc1.frequency.setValueAtTime(opts.freqStart, t0);
  osc2.frequency.setValueAtTime(opts.freqStart * opts.harmonicRatio, t0);

  if (opts.freqEnd !== undefined) {
    osc1.frequency.exponentialRampToValueAtTime(Math.max(30, opts.freqEnd), t0 + opts.decaySec * 0.72);
    osc2.frequency.exponentialRampToValueAtTime(
      Math.max(40, opts.freqEnd * opts.harmonicRatio),
      t0 + opts.decaySec * 0.72,
    );
  }
  if (opts.detuneCents) {
    osc2.detune.setValueAtTime(opts.detuneCents, t0);
  }

  filter.type = 'lowpass';
  filter.frequency.setValueAtTime(opts.filterFreq, t0);
  filter.frequency.exponentialRampToValueAtTime(
    Math.max(180, opts.filterFreq * 0.35),
    t0 + opts.attackSec + opts.decaySec,
  );
  filter.Q.setValueAtTime(opts.filterQ, t0);

  harmonicGain.gain.setValueAtTime(0.32, t0);
  env.gain.setValueAtTime(0.0001, t0);
  env.gain.linearRampToValueAtTime(opts.gain, t0 + opts.attackSec);
  env.gain.exponentialRampToValueAtTime(0.0001, t0 + opts.attackSec + opts.decaySec);

  osc1.connect(filter);
  osc2.connect(harmonicGain);
  harmonicGain.connect(filter);
  filter.connect(env);
  env.connect(dest);

  const stopAt = t0 + opts.attackSec + opts.decaySec + 0.03;
  osc1.start(t0);
  osc2.start(t0);
  osc1.stop(stopAt);
  osc2.stop(stopAt);
}

function playNoiseBurst(
  ctx: BaseAudioContext,
  dest: AudioNode,
  noiseBuffer: AudioBuffer,
  t0: number,
  opts: {
    filterType: BiquadFilterType;
    freq: number;
    q: number;
    durationSec: number;
    gain: number;
  },
): void {
  const src = ctx.createBufferSource();
  src.buffer = noiseBuffer;

  const filter = ctx.createBiquadFilter();
  filter.type = opts.filterType;
  filter.frequency.setValueAtTime(opts.freq, t0);
  filter.Q.setValueAtTime(opts.q, t0);

  const env = ctx.createGain();
  env.gain.setValueAtTime(0.0001, t0);
  env.gain.linearRampToValueAtTime(opts.gain, t0 + 0.004);
  env.gain.exponentialRampToValueAtTime(0.0001, t0 + opts.durationSec);

  src.connect(filter);
  filter.connect(env);
  env.connect(dest);

  src.start(t0);
  src.stop(t0 + opts.durationSec + 0.02);
}

function playJump(
  ctx: BaseAudioContext,
  dest: AudioNode,
  noiseBuffer: AudioBuffer,
  t0: number,
  p: StyleSynthProfile,
  intensity: number,
): void {
  const f0 = semitoneFreq(p.baseFreqHz, p.scale[0] ?? 0);
  const f1 = semitoneFreq(p.baseFreqHz, p.scale[Math.min(4, p.scale.length - 1)] ?? 7) * 1.15;
  playToneVoice(ctx, dest, t0, {
    freqStart: f0,
    freqEnd: f1,
    oscType: p.oscType,
    harmonicRatio: p.harmonicRatio,
    filterFreq: p.filterFreqHz * 1.15,
    filterQ: p.filterQ,
    attackSec: p.attackMs / 1000,
    decaySec: Math.max(0.11, (p.decayMs / 1000) * 0.85),
    gain: 0.24 * intensity,
    detuneCents: p.detuneCents,
  });

  if (p.noiseMix > 0.05) {
    playNoiseBurst(ctx, dest, noiseBuffer, t0, {
      filterType: 'bandpass',
      freq: p.preset === 'ballpoint' ? 3200 : p.preset === 'felt' ? 900 : 2100,
      q: p.preset === 'porcelain' ? 6 : 2,
      durationSec: 0.065,
      gain: 0.14 * p.noiseMix * intensity,
    });
  }
}

function playLand(
  ctx: BaseAudioContext,
  dest: AudioNode,
  noiseBuffer: AudioBuffer,
  t0: number,
  p: StyleSynthProfile,
  intensity: number,
): void {
  const base = p.preset === 'porcelain' ? p.baseFreqHz * 1.25 : p.baseFreqHz * 0.42;
  playToneVoice(ctx, dest, t0, {
    freqStart: base,
    freqEnd: p.preset === 'porcelain' ? base * 0.98 : base * 0.52,
    oscType: p.preset === 'porcelain' ? 'sine' : 'triangle',
    harmonicRatio: p.preset === 'porcelain' ? 2.756 : 1.5,
    filterFreq: p.preset === 'felt' ? 680 : p.filterFreqHz * 0.85,
    filterQ: p.preset === 'porcelain' ? 7 : 1.5,
    attackSec: 0.002,
    decaySec: p.preset === 'porcelain' ? 0.16 : 0.095,
    gain: 0.24 * intensity,
  });

  playNoiseBurst(ctx, dest, noiseBuffer, t0, {
    filterType: p.preset === 'felt' ? 'lowpass' : 'bandpass',
    freq: p.preset === 'ballpoint' ? 2600 : p.preset === 'felt' ? 520 : 1400,
    q: 1.6,
    durationSec: 0.055,
    gain: (0.08 + p.noiseMix * 0.16) * intensity,
  });
}

function playStep(
  ctx: BaseAudioContext,
  dest: AudioNode,
  noiseBuffer: AudioBuffer,
  t0: number,
  p: StyleSynthProfile,
  stepIdx: number,
): void {
  const semi = p.scale[stepIdx % Math.min(3, p.scale.length)] ?? 0;
  playToneVoice(ctx, dest, t0, {
    freqStart: semitoneFreq(p.baseFreqHz * 0.6, semi),
    freqEnd: semitoneFreq(p.baseFreqHz * 0.52, semi),
    oscType: p.preset === 'porcelain' ? 'sine' : 'triangle',
    harmonicRatio: p.harmonicRatio,
    filterFreq: p.filterFreqHz * 0.65,
    filterQ: 1.5,
    attackSec: 0.002,
    decaySec: 0.042,
    gain: 0.065,
  });
  playNoiseBurst(ctx, dest, noiseBuffer, t0, {
    filterType: 'bandpass',
    freq: p.preset === 'ballpoint' ? 3800 : p.preset === 'felt' ? 620 : 1800,
    q: 2.5,
    durationSec: 0.028,
    gain: 0.045 * Math.max(0.3, p.noiseMix),
  });
}

function playBounce(
  ctx: BaseAudioContext,
  dest: AudioNode,
  noiseBuffer: AudioBuffer,
  t0: number,
  p: StyleSynthProfile,
  intensity: number,
): void {
  // Punchy pitch-swept elastic spring boing tuned to active style's baseFreqHz & material timbre
  const osc = ctx.createOscillator();
  const lfo = ctx.createOscillator();
  const lfoGain = ctx.createGain();
  const filter = ctx.createBiquadFilter();
  const env = ctx.createGain();

  const lowHz = Math.max(85, p.baseFreqHz * 0.54);
  const peakHz = p.baseFreqHz * 2.05;
  const settleHz = p.baseFreqHz * 1.62;

  osc.type = p.preset === 'porcelain' ? 'sine' : p.preset === 'comic' ? 'sawtooth' : 'triangle';
  osc.frequency.setValueAtTime(lowHz, t0);
  osc.frequency.exponentialRampToValueAtTime(peakHz, t0 + 0.14);
  osc.frequency.exponentialRampToValueAtTime(settleHz, t0 + 0.31);

  // Elastic spring vibrato LFO that decays as the coil settles
  lfo.type = 'sine';
  lfo.frequency.setValueAtTime(
    p.preset === 'comic' ? 28 : p.preset === 'felt' ? 18 : p.preset === 'porcelain' ? 24 : 25,
    t0,
  );
  lfoGain.gain.setValueAtTime(p.baseFreqHz * 0.17, t0);
  lfoGain.gain.exponentialRampToValueAtTime(1.5, t0 + 0.32);

  lfo.connect(lfoGain);
  lfoGain.connect(osc.frequency);

  filter.type = 'lowpass';
  filter.frequency.setValueAtTime(Math.min(5400, p.filterFreqHz * 1.65), t0);
  filter.frequency.exponentialRampToValueAtTime(Math.max(420, p.filterFreqHz * 0.72), t0 + 0.34);
  filter.Q.setValueAtTime(Math.min(9, p.filterQ + 2.4), t0);

  const safeIntensity = Math.max(0.05, intensity);
  env.gain.setValueAtTime(0.0001, t0);
  env.gain.linearRampToValueAtTime(0.28 * safeIntensity, t0 + 0.006);
  env.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.34);

  osc.connect(filter);
  filter.connect(env);
  env.connect(dest);

  osc.start(t0);
  lfo.start(t0);
  osc.stop(t0 + 0.37);
  lfo.stop(t0 + 0.37);

  // Material harmonic shimmer overtone reinforcing the spring launch
  playToneVoice(ctx, dest, t0 + 0.015, {
    freqStart: p.baseFreqHz * 0.95,
    freqEnd: p.baseFreqHz * 2.25,
    oscType: p.oscType,
    harmonicRatio: p.harmonicRatio,
    filterFreq: Math.min(5800, p.filterFreqHz * 1.45),
    filterQ: p.filterQ,
    attackSec: 0.004,
    decaySec: 0.2,
    gain: 0.14 * intensity,
    detuneCents: p.detuneCents,
  });

  // Crisp spring-coil release transient
  playNoiseBurst(ctx, dest, noiseBuffer, t0, {
    filterType: 'bandpass',
    freq:
      p.preset === 'porcelain'
        ? 4100
        : p.preset === 'ballpoint'
          ? 3300
          : p.preset === 'felt'
            ? 820
            : 2300,
    q: p.preset === 'porcelain' ? 5.5 : 2.4,
    durationSec: 0.055,
    gain: (0.09 + p.noiseMix * 0.12) * intensity,
  });
}

function playCollect(
  ctx: BaseAudioContext,
  dest: AudioNode,
  noiseBuffer: AudioBuffer,
  t0: number,
  p: StyleSynthProfile,
  intensity: number,
  comboCount: number,
): void {
  // Sparkling ascending harmonic arpeggio chime whose pitch climbs smoothly with comboCount
  const clampedStep = Math.max(0, Math.min(12, Math.floor(comboCount) - 1));
  const scale = p.scale.length > 0 ? p.scale : [0, 2, 4, 7, 9, 12];
  const octave = Math.floor(clampedStep / scale.length);
  const degree = scale[clampedStep % scale.length] ?? 0;
  const comboSemis = Math.min(18, octave * 12 + degree);

  const rootHz = semitoneFreq(p.baseFreqHz * 1.45, comboSemis);
  const arpSemis = comboCount >= 4 ? [0, 4, 7, 12] : [0, 4, 7];

  arpSemis.forEach((semi, idx) => {
    const start = t0 + idx * 0.038;
    const isTop = idx === arpSemis.length - 1;
    const freq = semitoneFreq(rootHz, semi);

    playToneVoice(ctx, dest, start, {
      freqStart: freq,
      oscType: isTop ? 'sine' : p.preset === 'comic' ? 'triangle' : p.oscType,
      harmonicRatio: isTop ? (p.preset === 'porcelain' ? 2.756 : 2.0) : p.harmonicRatio,
      filterFreq: Math.min(6800, p.filterFreqHz * (1.35 + clampedStep * 0.05)),
      filterQ: p.preset === 'porcelain' ? Math.max(4.5, p.filterQ) : 2.4,
      attackSec: 0.002,
      decaySec: isTop ? 0.24 : 0.13,
      gain: (isTop ? 0.16 : 0.13) * intensity,
      detuneCents: isTop ? p.detuneCents * 0.5 : p.detuneCents,
    });
  });

  // Delicate sparkle dust transient
  playNoiseBurst(ctx, dest, noiseBuffer, t0, {
    filterType: 'highpass',
    freq: p.preset === 'felt' ? 2600 : 4600,
    q: 1.8,
    durationSec: 0.03,
    gain: (0.04 + p.noiseMix * 0.05) * intensity,
  });
}

function playCheckpoint(
  ctx: BaseAudioContext,
  dest: AudioNode,
  noiseBuffer: AudioBuffer,
  t0: number,
  p: StyleSynthProfile,
): void {
  // Tactile latch transient + warm uplifting 3-note brass/bell lock-in chord
  playNoiseBurst(ctx, dest, noiseBuffer, t0, {
    filterType: 'bandpass',
    freq: p.preset === 'felt' ? 1100 : 2400,
    q: 3.2,
    durationSec: 0.04,
    gain: 0.11,
  });

  const triadSemis = [0, 4, 7];
  const brassOsc: OscillatorType =
    p.preset === 'porcelain' || p.preset === 'felt' ? 'triangle' : 'sawtooth';

  triadSemis.forEach((semi, idx) => {
    const start = t0 + idx * 0.058;
    const freq = semitoneFreq(p.baseFreqHz, semi);
    const isLast = idx === triadSemis.length - 1;

    // Warm brass body
    playToneVoice(ctx, dest, start, {
      freqStart: freq,
      oscType: brassOsc,
      harmonicRatio: 1.5,
      filterFreq: Math.min(2800, Math.max(1150, p.filterFreqHz * 1.1)),
      filterQ: 2.0,
      attackSec: 0.012,
      decaySec: isLast ? 0.48 : 0.34,
      gain: isLast ? 0.16 : 0.13,
      detuneCents: idx % 2 === 0 ? 5 : -5,
    });

    // Bell shimmer upper partial
    playToneVoice(ctx, dest, start + 0.005, {
      freqStart: freq * 2,
      oscType: 'sine',
      harmonicRatio: p.preset === 'porcelain' ? 2.756 : 2.0,
      filterFreq: 5200,
      filterQ: p.preset === 'porcelain' ? 5.5 : 2.2,
      attackSec: 0.003,
      decaySec: isLast ? 0.44 : 0.28,
      gain: isLast ? 0.1 : 0.075,
    });
  });

  // Final warm octave lock-in bloom
  playToneVoice(ctx, dest, t0 + 0.145, {
    freqStart: semitoneFreq(p.baseFreqHz, 12),
    oscType: 'sine',
    harmonicRatio: p.harmonicRatio,
    filterFreq: 4600,
    filterQ: 2.5,
    attackSec: 0.008,
    decaySec: 0.46,
    gain: 0.11,
  });
}

function playHazardHit(
  ctx: BaseAudioContext,
  dest: AudioNode,
  noiseBuffer: AudioBuffer,
  t0: number,
  p: StyleSynthProfile,
): void {
  playToneVoice(ctx, dest, t0, {
    freqStart: p.baseFreqHz * 0.9,
    freqEnd: 78,
    oscType: 'sawtooth',
    harmonicRatio: 1.414,
    filterFreq: 1400,
    filterQ: 4.5,
    attackSec: 0.003,
    decaySec: 0.24,
    gain: 0.3,
    detuneCents: 24,
  });
  playNoiseBurst(ctx, dest, noiseBuffer, t0, {
    filterType: 'bandpass',
    freq: 950,
    q: 1.4,
    durationSec: 0.18,
    gain: 0.25,
  });
}

function playDropReceived(
  ctx: BaseAudioContext,
  dest: AudioNode,
  noiseBuffer: AudioBuffer,
  t0: number,
  p: StyleSynthProfile,
): void {
  // Kinetic glowing dropzone magnetic latch + whoosh
  playToneVoice(ctx, dest, t0, {
    freqStart: 180,
    freqEnd: 620,
    oscType: 'triangle',
    harmonicRatio: 2.0,
    filterFreq: 3200,
    filterQ: 3.0,
    attackSec: 0.004,
    decaySec: 0.13,
    gain: 0.22,
  });
  playNoiseBurst(ctx, dest, noiseBuffer, t0, {
    filterType: 'bandpass',
    freq: 2200,
    q: 3.2,
    durationSec: 0.12,
    gain: 0.14 * Math.max(0.5, p.noiseMix + 0.3),
  });
}

function playManifestReady(
  ctx: BaseAudioContext,
  dest: AudioNode,
  t0: number,
  p: StyleSynthProfile,
): void {
  const notes = [0, 4];
  notes.forEach((semi, idx) => {
    playToneVoice(ctx, dest, t0 + idx * 0.048, {
      freqStart: semitoneFreq(p.baseFreqHz * 1.5, semi),
      oscType: 'sine',
      harmonicRatio: 2.0,
      filterFreq: 4200,
      filterQ: 2.0,
      attackSec: 0.002,
      decaySec: 0.09,
      gain: 0.14,
    });
  });
}

function playSheetReady(
  ctx: BaseAudioContext,
  dest: AudioNode,
  noiseBuffer: AudioBuffer,
  t0: number,
  p: StyleSynthProfile,
  slotIndex: number,
): void {
  const degree = p.scale[Math.min(p.scale.length - 1, slotIndex * 2 + 1)] ?? 4;
  const freq = semitoneFreq(p.baseFreqHz, degree);
  playToneVoice(ctx, dest, t0, {
    freqStart: freq,
    oscType: p.oscType,
    harmonicRatio: p.harmonicRatio,
    filterFreq: p.filterFreqHz * 1.25,
    filterQ: p.filterQ,
    attackSec: p.attackMs / 1000,
    decaySec: Math.max(0.14, p.decayMs / 1000),
    gain: 0.2,
    detuneCents: p.detuneCents,
  });
  if (p.noiseMix > 0.1) {
    playNoiseBurst(ctx, dest, noiseBuffer, t0, {
      filterType: 'highpass',
      freq: 2400,
      q: 1.5,
      durationSec: 0.045,
      gain: 0.08 * p.noiseMix,
    });
  }
}

function playStyleSwapped(
  ctx: BaseAudioContext,
  dest: AudioNode,
  noiseBuffer: AudioBuffer,
  t0: number,
  p: StyleSynthProfile,
  intensity: number,
): void {
  // Material-showcase harmonic triad bloom immediately announcing the new world's timbre!
  const chordSemis = [p.scale[0] ?? 0, p.scale[2] ?? 4, p.scale[3] ?? 7, p.scale[p.scale.length - 1] ?? 12];
  chordSemis.forEach((semi, idx) => {
    playToneVoice(ctx, dest, t0 + idx * 0.032, {
      freqStart: semitoneFreq(p.baseFreqHz, semi),
      oscType: p.oscType,
      harmonicRatio: p.harmonicRatio,
      filterFreq: p.filterFreqHz * 1.35,
      filterQ: p.filterQ,
      attackSec: p.attackMs / 1000,
      decaySec: Math.max(0.24, (p.decayMs / 1000) * 1.45),
      gain: 0.16 * intensity,
      detuneCents: p.detuneCents * (idx % 2 === 0 ? 1 : -1),
    });
  });

  playNoiseBurst(ctx, dest, noiseBuffer, t0, {
    filterType: 'bandpass',
    freq: p.preset === 'porcelain' ? 4200 : p.preset === 'felt' ? 750 : 2000,
    q: 2.2,
    durationSec: 0.16,
    gain: 0.12 * Math.max(0.35, p.noiseMix),
  });
}

function playGoalFanfare(
  ctx: BaseAudioContext,
  dest: AudioNode,
  noiseBuffer: AudioBuffer,
  t0: number,
  p: StyleSynthProfile,
): void {
  // Hit-stop punch + celebratory ascending arpeggio in active material's synth timbre
  playNoiseBurst(ctx, dest, noiseBuffer, t0, {
    filterType: 'bandpass',
    freq: 1600,
    q: 1.8,
    durationSec: 0.12,
    gain: 0.2,
  });

  const fanfare = [0, 4, 7, 12, 16];
  fanfare.forEach((semi, idx) => {
    const start = t0 + 0.04 + idx * 0.085;
    playToneVoice(ctx, dest, start, {
      freqStart: semitoneFreq(p.baseFreqHz, semi),
      oscType: p.oscType,
      harmonicRatio: p.harmonicRatio,
      filterFreq: p.filterFreqHz * 1.4,
      filterQ: p.filterQ,
      attackSec: p.attackMs / 1000,
      decaySec: idx === fanfare.length - 1 ? 0.55 : 0.22,
      gain: idx === fanfare.length - 1 ? 0.25 : 0.18,
      detuneCents: p.detuneCents,
    });
  });
}

function playUiClick(
  ctx: BaseAudioContext,
  dest: AudioNode,
  t0: number,
  p: StyleSynthProfile,
): void {
  playToneVoice(ctx, dest, t0, {
    freqStart: p.baseFreqHz * 1.8,
    freqEnd: p.baseFreqHz * 1.35,
    oscType: 'triangle',
    harmonicRatio: 2.0,
    filterFreq: 3000,
    filterQ: 2.0,
    attackSec: 0.002,
    decaySec: 0.045,
    gain: 0.12,
  });
}

function playDragEnter(
  ctx: BaseAudioContext,
  dest: AudioNode,
  t0: number,
  p: StyleSynthProfile,
): void {
  playToneVoice(ctx, dest, t0, {
    freqStart: p.baseFreqHz * 1.1,
    freqEnd: p.baseFreqHz * 1.45,
    oscType: 'sine',
    harmonicRatio: 2.0,
    filterFreq: 2600,
    filterQ: 2.5,
    attackSec: 0.005,
    decaySec: 0.09,
    gain: 0.11,
  });
}
