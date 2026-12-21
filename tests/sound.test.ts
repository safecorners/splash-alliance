import { describe, expect, it, vi } from 'vitest';
import { MERC_IDS } from '../src/assets/manifest';
import {
  createSoundEngine,
  describeWeaponSound,
  MUTE_STORAGE_KEY,
  type AudioContextLike,
  type StorageLike,
  type SoundEffect,
} from '../src/game/sound';

const ALL_EFFECTS: readonly SoundEffect[] = [
  'uiClick',
  'uiHire',
  'uiRelease',
  'uiDeploy',
  'uiMode',
  'uiSelect',
  'uiDenied',
  'stepDry',
  'stepWater',
  'stance',
  'shoot',
  'splashHit',
  'splashMiss',
  'soaked',
  'interrupt',
  'turnPlayer',
  'turnRival',
  'victory',
  'defeat',
];

function createMockAudioContext() {
  let oscillators = 0;
  let noiseSources = 0;
  let resumed = 0;
  const param = () => ({
    setValueAtTime: vi.fn(),
    exponentialRampToValueAtTime: vi.fn(),
    linearRampToValueAtTime: vi.fn(),
  });
  const context: AudioContextLike = {
    currentTime: 1,
    sampleRate: 44100,
    state: 'suspended',
    destination: { connect: vi.fn() },
    resume: () => {
      resumed += 1;
    },
    createGain: () => ({ gain: param(), connect: vi.fn() }),
    createOscillator: () => {
      oscillators += 1;
      return { type: 'sine', frequency: param(), connect: vi.fn(), start: vi.fn(), stop: vi.fn() };
    },
    createBiquadFilter: () => ({ type: 'lowpass', frequency: param(), Q: param(), connect: vi.fn() }),
    createBuffer: (_channels, length) => ({ getChannelData: () => new Float32Array(length) }),
    createBufferSource: () => {
      noiseSources += 1;
      return { buffer: null, connect: vi.fn(), start: vi.fn(), stop: vi.fn() };
    },
  };
  return {
    context,
    counts: () => ({ oscillators, noiseSources, resumed }),
  };
}

function createMemoryStorage(initial: Record<string, string> = {}): StorageLike {
  const data = new Map(Object.entries(initial));
  return {
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => {
      data.set(key, value);
    },
  };
}

describe('웹 오디오 사운드 엔진', () => {
  it('모든 효과음과 6인 용병 무기 프로파일이 오류 없이 합성 노드를 생성한다', () => {
    const mock = createMockAudioContext();
    const engine = createSoundEngine({ createContext: () => mock.context, storage: createMemoryStorage() });

    for (const effect of ALL_EFFECTS) {
      const before = mock.counts();
      engine.play(effect);
      const after = mock.counts();
      expect(after.oscillators + after.noiseSources, effect).toBeGreaterThan(before.oscillators + before.noiseSources);
    }

    for (const mercId of MERC_IDS) {
      const profile = describeWeaponSound(mercId);
      expect(profile.duration).toBeGreaterThan(0);
      expect(profile.pulses).toBeGreaterThanOrEqual(1);
      const before = mock.counts();
      engine.play('shoot', { mercId });
      const after = mock.counts();
      expect(after.noiseSources, mercId).toBeGreaterThanOrEqual(before.noiseSources + profile.pulses);
    }
  });

  it('음소거 상태를 저장소에 유지하고 음소거 중에는 오디오 노드를 스케줄하지 않는다', () => {
    const mock = createMockAudioContext();
    const storage = createMemoryStorage();
    const engine = createSoundEngine({ createContext: () => mock.context, storage });
    const changes: boolean[] = [];
    const unsubscribe = engine.onMuteChange((muted) => changes.push(muted));

    expect(engine.isMuted()).toBe(false);
    expect(engine.toggleMuted()).toBe(true);
    expect(storage.getItem(MUTE_STORAGE_KEY)).toBe('1');
    engine.play('shoot', { mercId: 'merc_bruno' });
    expect(mock.counts()).toEqual({ oscillators: 0, noiseSources: 0, resumed: 0 });

    const reloaded = createSoundEngine({ createContext: () => mock.context, storage });
    expect(reloaded.isMuted()).toBe(true);

    expect(engine.toggleMuted()).toBe(false);
    expect(storage.getItem(MUTE_STORAGE_KEY)).toBe('0');
    expect(changes).toEqual([true, false]);
    unsubscribe();
    engine.play('uiClick');
    expect(mock.counts().oscillators).toBeGreaterThan(0);
  });

  it('AudioContext가 없는 환경에서도 안전하게 무시한다', () => {
    const engine = createSoundEngine({ createContext: () => null, storage: null });
    expect(() => {
      engine.unlock();
      engine.play('victory');
      engine.toggleMuted();
    }).not.toThrow();
  });
});
