import type { MercId } from '../assets/manifest';

export type SoundEffect =
  | 'uiClick'
  | 'uiHire'
  | 'uiRelease'
  | 'uiDeploy'
  | 'uiMode'
  | 'uiSelect'
  | 'uiDenied'
  | 'stepDry'
  | 'stepWater'
  | 'stance'
  | 'shoot'
  | 'splashHit'
  | 'splashMiss'
  | 'soaked'
  | 'interrupt'
  | 'turnPlayer'
  | 'turnRival'
  | 'victory'
  | 'defeat';

export interface PlaySoundOptions {
  mercId?: MercId;
}

export interface WeaponSoundProfile {
  baseHz: number;
  sweepHz: number;
  noiseHz: number;
  duration: number;
  pulses: number;
  pulseGap: number;
  gain: number;
  pumpPreClick: boolean;
}

export interface AudioParamLike {
  setValueAtTime(value: number, startTime: number): unknown;
  exponentialRampToValueAtTime(value: number, endTime: number): unknown;
  linearRampToValueAtTime(value: number, endTime: number): unknown;
}

export interface AudioNodeLike {
  connect(destination: AudioNodeLike): unknown;
}

export interface GainNodeLike extends AudioNodeLike {
  gain: AudioParamLike;
}

export interface OscillatorNodeLike extends AudioNodeLike {
  type: OscillatorType;
  frequency: AudioParamLike;
  start(when?: number): void;
  stop(when?: number): void;
}

export interface BiquadFilterNodeLike extends AudioNodeLike {
  type: BiquadFilterType;
  frequency: AudioParamLike;
  Q: AudioParamLike;
}

export interface AudioBufferLike {
  getChannelData(channel: number): Float32Array;
}

export interface AudioBufferSourceNodeLike extends AudioNodeLike {
  buffer: AudioBufferLike | null;
  start(when?: number): void;
  stop(when?: number): void;
}

export interface AudioContextLike {
  readonly currentTime: number;
  readonly sampleRate: number;
  readonly state: string;
  readonly destination: AudioNodeLike;
  resume(): Promise<void> | void;
  createGain(): GainNodeLike;
  createOscillator(): OscillatorNodeLike;
  createBiquadFilter(): BiquadFilterNodeLike;
  createBuffer(numberOfChannels: number, length: number, sampleRate: number): AudioBufferLike;
  createBufferSource(): AudioBufferSourceNodeLike;
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export interface SoundEngineOptions {
  createContext?: () => AudioContextLike | null;
  storage?: StorageLike | null;
  initialMuted?: boolean;
}

export interface SoundEngine {
  play(effect: SoundEffect, options?: PlaySoundOptions): void;
  unlock(): void;
  isMuted(): boolean;
  setMuted(muted: boolean): void;
  toggleMuted(): boolean;
  onMuteChange(listener: (muted: boolean) => void): () => void;
}

export const MUTE_STORAGE_KEY = 'splash-alliance:sfx-muted';

const MASTER_VOLUME = 0.42;
const MIN_GAIN = 0.0001;
const MIN_HZ = 20;
const NOISE_DURATION_SEC = 0.6;

const WEAPON_SOUND_PROFILES: Readonly<Record<MercId, Readonly<WeaponSoundProfile>>> = {
  merc_rex: {
    baseHz: 520,
    sweepHz: 240,
    noiseHz: 1800,
    duration: 0.16,
    pulses: 1,
    pulseGap: 0,
    gain: 0.34,
    pumpPreClick: false,
  },
  merc_vix: {
    baseHz: 940,
    sweepHz: 320,
    noiseHz: 2800,
    duration: 0.14,
    pulses: 1,
    pulseGap: 0,
    gain: 0.36,
    pumpPreClick: false,
  },
  merc_kai: {
    baseHz: 720,
    sweepHz: 420,
    noiseHz: 2300,
    duration: 0.08,
    pulses: 2,
    pulseGap: 0.075,
    gain: 0.28,
    pumpPreClick: false,
  },
  merc_bruno: {
    baseHz: 210,
    sweepHz: 85,
    noiseHz: 920,
    duration: 0.24,
    pulses: 1,
    pulseGap: 0,
    gain: 0.44,
    pumpPreClick: false,
  },
  merc_maya: {
    baseHz: 340,
    sweepHz: 130,
    noiseHz: 1450,
    duration: 0.21,
    pulses: 1,
    pulseGap: 0,
    gain: 0.42,
    pumpPreClick: true,
  },
  merc_otto: {
    baseHz: 600,
    sweepHz: 310,
    noiseHz: 2050,
    duration: 0.1,
    pulses: 2,
    pulseGap: 0.085,
    gain: 0.31,
    pumpPreClick: false,
  },
};

export const SILENT_SOUND_ENGINE: SoundEngine = {
  play: () => undefined,
  unlock: () => undefined,
  isMuted: () => true,
  setMuted: () => undefined,
  toggleMuted: () => true,
  onMuteChange: () => () => undefined,
};

export function describeWeaponSound(mercId: MercId = 'merc_rex'): Readonly<WeaponSoundProfile> {
  return WEAPON_SOUND_PROFILES[mercId];
}

function defaultStorage(): StorageLike | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch {
    return null;
  }
}

function readStoredMute(storage: StorageLike | null): boolean {
  try {
    return storage?.getItem(MUTE_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

function writeStoredMute(storage: StorageLike | null, muted: boolean): void {
  try {
    storage?.setItem(MUTE_STORAGE_KEY, muted ? '1' : '0');
  } catch {
    return;
  }
}

function defaultCreateContext(): AudioContextLike | null {
  const scope = globalThis as typeof globalThis & {
    AudioContext?: new () => AudioContextLike;
    webkitAudioContext?: new () => AudioContextLike;
  };
  const AudioCtor = scope.AudioContext ?? scope.webkitAudioContext;
  if (!AudioCtor) {
    return null;
  }
  try {
    return new AudioCtor();
  } catch {
    return null;
  }
}

function buildNoiseBuffer(context: AudioContextLike): AudioBufferLike {
  const length = Math.max(1, Math.floor(context.sampleRate * NOISE_DURATION_SEC));
  const buffer = context.createBuffer(1, length, context.sampleRate);
  const channel = buffer.getChannelData(0);
  let seed = 0x51a54a11;
  for (let index = 0; index < length; index += 1) {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    channel[index] = (seed / 0xffffffff) * 2 - 1;
  }
  return buffer;
}

interface ToneSpec {
  type: OscillatorType;
  startHz: number;
  endHz?: number;
  delay?: number;
  duration: number;
  gain: number;
}

interface NoiseSpec {
  filterType: BiquadFilterType;
  startHz: number;
  endHz?: number;
  q?: number;
  delay?: number;
  duration: number;
  gain: number;
}

function scheduleTone(context: AudioContextLike, master: GainNodeLike, spec: ToneSpec): void {
  const start = context.currentTime + (spec.delay ?? 0);
  const end = start + spec.duration;
  const attack = Math.min(0.008, spec.duration * 0.25);
  const oscillator = context.createOscillator();
  const envelope = context.createGain();
  oscillator.type = spec.type;
  oscillator.frequency.setValueAtTime(Math.max(MIN_HZ, spec.startHz), start);
  if (spec.endHz !== undefined && spec.endHz !== spec.startHz) {
    oscillator.frequency.exponentialRampToValueAtTime(Math.max(MIN_HZ, spec.endHz), end);
  }
  envelope.gain.setValueAtTime(MIN_GAIN, start);
  envelope.gain.linearRampToValueAtTime(Math.max(MIN_GAIN, spec.gain), start + attack);
  envelope.gain.exponentialRampToValueAtTime(MIN_GAIN, end);
  oscillator.connect(envelope);
  envelope.connect(master);
  oscillator.start(start);
  oscillator.stop(end + 0.01);
}

function scheduleNoise(
  context: AudioContextLike,
  master: GainNodeLike,
  buffer: AudioBufferLike,
  spec: NoiseSpec,
): void {
  const start = context.currentTime + (spec.delay ?? 0);
  const end = start + spec.duration;
  const attack = Math.min(0.01, spec.duration * 0.2);
  const source = context.createBufferSource();
  const filter = context.createBiquadFilter();
  const envelope = context.createGain();
  source.buffer = buffer;
  filter.type = spec.filterType;
  filter.frequency.setValueAtTime(Math.max(MIN_HZ, spec.startHz), start);
  if (spec.endHz !== undefined && spec.endHz !== spec.startHz) {
    filter.frequency.exponentialRampToValueAtTime(Math.max(MIN_HZ, spec.endHz), end);
  }
  filter.Q.setValueAtTime(spec.q ?? 1.4, start);
  envelope.gain.setValueAtTime(MIN_GAIN, start);
  envelope.gain.linearRampToValueAtTime(Math.max(MIN_GAIN, spec.gain), start + attack);
  envelope.gain.exponentialRampToValueAtTime(MIN_GAIN, end);
  source.connect(filter);
  filter.connect(envelope);
  envelope.connect(master);
  source.start(start);
  source.stop(end + 0.01);
}

function playSequence(
  context: AudioContextLike,
  master: GainNodeLike,
  type: OscillatorType,
  notes: readonly { hz: number; delay: number; duration: number; gain: number }[],
): void {
  for (const note of notes) {
    scheduleTone(context, master, {
      type,
      startHz: note.hz,
      delay: note.delay,
      duration: note.duration,
      gain: note.gain,
    });
  }
}

function playWeaponShot(
  context: AudioContextLike,
  master: GainNodeLike,
  noise: AudioBufferLike,
  profile: Readonly<WeaponSoundProfile>,
): void {
  const preDelay = profile.pumpPreClick ? 0.045 : 0;
  if (profile.pumpPreClick) {
    scheduleNoise(context, master, noise, {
      filterType: 'bandpass',
      startHz: 1100,
      endHz: 2400,
      q: 3,
      duration: 0.038,
      gain: 0.24,
    });
  }
  for (let pulse = 0; pulse < profile.pulses; pulse += 1) {
    const delay = preDelay + pulse * profile.pulseGap;
    scheduleNoise(context, master, noise, {
      filterType: 'bandpass',
      startHz: profile.noiseHz,
      endHz: profile.noiseHz * 0.52,
      q: 1.6,
      delay,
      duration: profile.duration,
      gain: profile.gain,
    });
    scheduleTone(context, master, {
      type: 'triangle',
      startHz: profile.baseHz,
      endHz: profile.sweepHz,
      delay,
      duration: profile.duration * 0.85,
      gain: profile.gain * 0.55,
    });
  }
}

export function createSoundEngine(options: SoundEngineOptions = {}): SoundEngine {
  const createContext = options.createContext ?? defaultCreateContext;
  const storage = options.storage === undefined ? defaultStorage() : options.storage;
  const listeners = new Set<(muted: boolean) => void>();
  let muted = options.initialMuted ?? readStoredMute(storage);
  let context: AudioContextLike | null = null;
  let master: GainNodeLike | null = null;
  let noise: AudioBufferLike | null = null;
  let stepToggle = 0;

  const ensureReady = (): { context: AudioContextLike; master: GainNodeLike; noise: AudioBufferLike } | null => {
    if (!context) {
      context = createContext();
      if (!context) {
        return null;
      }
      master = context.createGain();
      master.gain.setValueAtTime(MASTER_VOLUME, context.currentTime);
      master.connect(context.destination);
      noise = buildNoiseBuffer(context);
    }
    if (context.state === 'suspended') {
      void context.resume();
    }
    return master && noise ? { context, master, noise } : null;
  };

  const notify = (): void => {
    for (const listener of listeners) {
      listener(muted);
    }
  };

  const setMuted = (next: boolean): void => {
    if (muted === next) {
      return;
    }
    muted = next;
    writeStoredMute(storage, muted);
    notify();
  };

  const play = (effect: SoundEffect, playOptions: PlaySoundOptions = {}): void => {
    if (muted) {
      return;
    }
    const ready = ensureReady();
    if (!ready) {
      return;
    }
    const { context: ctx, master: out, noise: noiseBuffer } = ready;
    switch (effect) {
      case 'uiClick':
        scheduleTone(ctx, out, { type: 'square', startHz: 780, endHz: 420, duration: 0.036, gain: 0.14 });
        return;
      case 'uiHire':
        playSequence(ctx, out, 'triangle', [
          { hz: 523.25, delay: 0, duration: 0.075, gain: 0.24 },
          { hz: 783.99, delay: 0.06, duration: 0.11, gain: 0.26 },
        ]);
        return;
      case 'uiRelease':
        playSequence(ctx, out, 'triangle', [
          { hz: 587.33, delay: 0, duration: 0.065, gain: 0.2 },
          { hz: 392, delay: 0.055, duration: 0.09, gain: 0.18 },
        ]);
        return;
      case 'uiDeploy':
        playSequence(ctx, out, 'square', [
          { hz: 523.25, delay: 0, duration: 0.07, gain: 0.16 },
          { hz: 659.25, delay: 0.065, duration: 0.07, gain: 0.18 },
          { hz: 783.99, delay: 0.13, duration: 0.14, gain: 0.2 },
        ]);
        return;
      case 'uiMode':
        scheduleTone(ctx, out, { type: 'square', startHz: 960, endHz: 620, duration: 0.032, gain: 0.14 });
        return;
      case 'uiSelect':
        playSequence(ctx, out, 'sine', [
          { hz: 660, delay: 0, duration: 0.045, gain: 0.2 },
          { hz: 880, delay: 0.04, duration: 0.065, gain: 0.22 },
        ]);
        return;
      case 'uiDenied':
        playSequence(ctx, out, 'sawtooth', [
          { hz: 175, delay: 0, duration: 0.07, gain: 0.18 },
          { hz: 130, delay: 0.075, duration: 0.11, gain: 0.18 },
        ]);
        return;
      case 'stepDry': {
        stepToggle = 1 - stepToggle;
        const pitch = stepToggle === 0 ? 1 : 1.12;
        scheduleNoise(ctx, out, noiseBuffer, {
          filterType: 'bandpass',
          startHz: 960 * pitch,
          endHz: 520 * pitch,
          q: 2.2,
          duration: 0.045,
          gain: 0.16,
        });
        scheduleTone(ctx, out, { type: 'triangle', startHz: 165 * pitch, endHz: 85, duration: 0.04, gain: 0.14 });
        return;
      }
      case 'stepWater': {
        stepToggle = 1 - stepToggle;
        const pitch = stepToggle === 0 ? 1 : 1.09;
        scheduleNoise(ctx, out, noiseBuffer, {
          filterType: 'bandpass',
          startHz: 1150 * pitch,
          endHz: 2150 * pitch,
          q: 1.5,
          duration: 0.11,
          gain: 0.26,
        });
        scheduleTone(ctx, out, { type: 'sine', startHz: 360 * pitch, endHz: 740 * pitch, duration: 0.075, gain: 0.14 });
        scheduleTone(ctx, out, {
          type: 'sine',
          startHz: 500 * pitch,
          endHz: 920 * pitch,
          delay: 0.04,
          duration: 0.065,
          gain: 0.11,
        });
        return;
      }
      case 'stance':
        scheduleNoise(ctx, out, noiseBuffer, {
          filterType: 'bandpass',
          startHz: 1400,
          endHz: 700,
          q: 2,
          duration: 0.065,
          gain: 0.16,
        });
        scheduleTone(ctx, out, { type: 'triangle', startHz: 320, endHz: 220, duration: 0.07, gain: 0.16 });
        return;
      case 'shoot':
        playWeaponShot(ctx, out, noiseBuffer, describeWeaponSound(playOptions.mercId));
        return;
      case 'splashHit':
        scheduleNoise(ctx, out, noiseBuffer, {
          filterType: 'bandpass',
          startHz: 1950,
          endHz: 620,
          q: 1.1,
          duration: 0.22,
          gain: 0.38,
        });
        scheduleTone(ctx, out, { type: 'sine', startHz: 780, endHz: 290, duration: 0.12, gain: 0.2 });
        scheduleTone(ctx, out, { type: 'sine', startHz: 560, endHz: 960, delay: 0.055, duration: 0.08, gain: 0.15 });
        return;
      case 'splashMiss':
        scheduleNoise(ctx, out, noiseBuffer, {
          filterType: 'highpass',
          startHz: 1800,
          endHz: 1100,
          q: 1.4,
          duration: 0.12,
          gain: 0.2,
        });
        scheduleTone(ctx, out, { type: 'sine', startHz: 620, endHz: 340, duration: 0.08, gain: 0.11 });
        return;
      case 'soaked':
        scheduleNoise(ctx, out, noiseBuffer, {
          filterType: 'lowpass',
          startHz: 1700,
          endHz: 380,
          q: 1,
          duration: 0.36,
          gain: 0.34,
        });
        playSequence(ctx, out, 'triangle', [
          { hz: 493.88, delay: 0, duration: 0.09, gain: 0.22 },
          { hz: 392, delay: 0.09, duration: 0.09, gain: 0.22 },
          { hz: 261.63, delay: 0.18, duration: 0.19, gain: 0.24 },
        ]);
        return;
      case 'interrupt':
        playSequence(ctx, out, 'square', [
          { hz: 1046.5, delay: 0, duration: 0.07, gain: 0.22 },
          { hz: 1396.91, delay: 0.075, duration: 0.07, gain: 0.24 },
          { hz: 1046.5, delay: 0.15, duration: 0.11, gain: 0.22 },
        ]);
        return;
      case 'turnPlayer':
        playSequence(ctx, out, 'triangle', [
          { hz: 440, delay: 0, duration: 0.08, gain: 0.2 },
          { hz: 659.25, delay: 0.075, duration: 0.14, gain: 0.22 },
        ]);
        return;
      case 'turnRival':
        playSequence(ctx, out, 'sawtooth', [
          { hz: 329.63, delay: 0, duration: 0.08, gain: 0.14 },
          { hz: 246.94, delay: 0.08, duration: 0.15, gain: 0.15 },
        ]);
        return;
      case 'victory':
        playSequence(ctx, out, 'square', [
          { hz: 523.25, delay: 0, duration: 0.09, gain: 0.17 },
          { hz: 659.25, delay: 0.09, duration: 0.09, gain: 0.18 },
          { hz: 783.99, delay: 0.18, duration: 0.1, gain: 0.19 },
          { hz: 1046.5, delay: 0.28, duration: 0.26, gain: 0.22 },
        ]);
        playSequence(ctx, out, 'triangle', [
          { hz: 261.63, delay: 0, duration: 0.28, gain: 0.16 },
          { hz: 523.25, delay: 0.28, duration: 0.28, gain: 0.18 },
        ]);
        return;
      case 'defeat':
        playSequence(ctx, out, 'triangle', [
          { hz: 329.63, delay: 0, duration: 0.13, gain: 0.22 },
          { hz: 293.66, delay: 0.13, duration: 0.13, gain: 0.21 },
          { hz: 261.63, delay: 0.26, duration: 0.14, gain: 0.2 },
          { hz: 220, delay: 0.4, duration: 0.28, gain: 0.22 },
        ]);
        return;
    }
  };

  return {
    play,
    unlock: () => {
      if (!muted) {
        ensureReady();
      }
    },
    isMuted: () => muted,
    setMuted,
    toggleMuted: () => {
      setMuted(!muted);
      return muted;
    },
    onMuteChange: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

let sharedSoundEngine: SoundEngine | null = null;

export function getSharedSoundEngine(): SoundEngine {
  sharedSoundEngine ??= createSoundEngine();
  return sharedSoundEngine;
}
