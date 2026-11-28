import { describe, expect, it, vi } from 'vitest';
import { soundRecipe } from '../../core/audio';
import { MASTER_VOLUME, browserAudioContext, createSoundEngine, fillNoise, type AudioContextLike } from '../sound';

function param() {
  return { value: 0, setValueAtTime: vi.fn(), linearRampToValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() };
}

function fakeContext(state = 'running') {
  const gains: ReturnType<typeof gain>[] = [];
  const oscillators: { type: string; frequency: ReturnType<typeof param>; start: ReturnType<typeof vi.fn>; stop: ReturnType<typeof vi.fn> }[] = [];
  const sources: { buffer: unknown; start: ReturnType<typeof vi.fn> }[] = [];
  const buffers: Float32Array[] = [];
  function gain() {
    return { gain: param(), connect: vi.fn() };
  }
  const ctx = {
    currentTime: 1,
    sampleRate: 1000,
    state,
    destination: {},
    resume: vi.fn(() => Promise.resolve()),
    createGain: () => {
      const g = gain();
      gains.push(g);
      return g;
    },
    createOscillator: () => {
      const o = { type: '', frequency: param(), connect: vi.fn(), start: vi.fn(), stop: vi.fn() };
      oscillators.push(o);
      return o;
    },
    createBufferSource: () => {
      const s = { buffer: null as unknown, connect: vi.fn(), start: vi.fn(), stop: vi.fn() };
      sources.push(s);
      return s;
    },
    createBiquadFilter: () => ({ type: '', frequency: param(), Q: param(), connect: vi.fn() }),
    createBuffer: (_c: number, length: number) => {
      const data = new Float32Array(length);
      buffers.push(data);
      return { getChannelData: () => data };
    },
  } satisfies AudioContextLike;
  return { ctx, gains, oscillators, sources, buffers };
}

describe('fillNoise', () => {
  it('maps CSPRNG words into [-1, 1) in chunks the API accepts', () => {
    const calls: number[] = [];
    const samples = new Float32Array(20_000);
    fillNoise(samples, (b) => {
      calls.push(b.length);
      b.fill(0);
      b[0] = 0xffffffff;
      return b;
    });
    expect(calls).toEqual([16_384, 20_000 - 16_384]);
    expect(samples[1]).toBe(-1);
    expect(samples[0]).toBeLessThan(1);
    expect(samples[0]).toBeGreaterThan(0.99);
  });
});

describe('createSoundEngine', () => {
  it('creates the context on first play and routes voices through the master gain', () => {
    const fake = fakeContext();
    const createContext = vi.fn(() => fake.ctx);
    const engine = createSoundEngine({ createContext, random: (b) => b });
    expect(createContext).not.toHaveBeenCalled();
    engine.play('reveal');
    engine.play('tap');
    expect(createContext).toHaveBeenCalledTimes(1);
    const master = fake.gains[0]!;
    expect(master.gain.value).toBe(MASTER_VOLUME);
    expect(master.connect).toHaveBeenCalledWith(fake.ctx.destination);
    const [rising, steady] = fake.oscillators;
    expect(rising!.frequency.setValueAtTime).toHaveBeenCalledWith(1200, 1);
    expect(rising!.frequency.exponentialRampToValueAtTime).toHaveBeenCalledWith(1600, 1 + 0.09);
    expect(steady!.frequency.exponentialRampToValueAtTime).not.toHaveBeenCalled();
    expect(fake.ctx.resume).not.toHaveBeenCalled();
  });

  it('plays noise voices from one shared buffer and resumes a suspended context', () => {
    const fake = fakeContext('suspended');
    const engine = createSoundEngine({ createContext: () => fake.ctx, random: (b) => b.fill(1 << 31) });
    engine.play('flip');
    engine.play('bust');
    expect(fake.buffers).toHaveLength(1);
    expect(fake.buffers[0]![0]).toBe(0);
    expect(fake.sources).toHaveLength(2);
    expect(fake.sources[0]!.buffer).toBe(fake.sources[1]!.buffer);
    expect(fake.ctx.resume).toHaveBeenCalledTimes(2);
  });

  it('falls back to crypto.getRandomValues for noise', () => {
    const fake = fakeContext();
    const spy = vi.spyOn(globalThis.crypto, 'getRandomValues');
    createSoundEngine({ createContext: () => fake.ctx }).play('flip');
    expect(spy).toHaveBeenCalled();
    spy.mockRestore();
  });

  it('mutes through the master gain and skips playback while muted', () => {
    const fake = fakeContext();
    const engine = createSoundEngine({ createContext: () => fake.ctx });
    engine.setMuted(true);
    engine.play('tap');
    expect(fake.gains).toHaveLength(0);
    engine.setMuted(false);
    engine.play('tap');
    engine.setMuted(true);
    expect(fake.gains[0]!.gain.value).toBe(0);
    engine.setMuted(false);
    expect(fake.gains[0]!.gain.value).toBe(MASTER_VOLUME);
  });

  it('starts muted when muted before the first sound', () => {
    const fake = fakeContext();
    const engine = createSoundEngine({ createContext: () => fake.ctx });
    engine.setMuted(true);
    engine.setMuted(false);
    engine.play('tap');
    expect(fake.gains[0]!.gain.value).toBe(MASTER_VOLUME);
  });

  it('gives up quietly without Web Audio, and never throws', () => {
    const none = vi.fn(() => null);
    const engine = createSoundEngine({ createContext: none });
    engine.play('tap');
    engine.play('tap');
    expect(none).toHaveBeenCalledTimes(1);

    const throwing = createSoundEngine({
      createContext: () => {
        throw new Error('blocked');
      },
    });
    expect(() => throwing.play('tap')).not.toThrow();

    const fake = fakeContext();
    fake.ctx.createOscillator = () => {
      throw new Error('boom');
    };
    expect(() => createSoundEngine({ createContext: () => fake.ctx }).play('tap')).not.toThrow();

    const rejecting = fakeContext('suspended');
    rejecting.ctx.resume = vi.fn(() => Promise.reject(new Error('no gesture')));
    expect(() => createSoundEngine({ createContext: () => rejecting.ctx }).play('tap')).not.toThrow();
  });

  it('plays every voice of a recipe', () => {
    const fake = fakeContext();
    createSoundEngine({ createContext: () => fake.ctx }).play('collect');
    expect(fake.oscillators).toHaveLength(soundRecipe('collect').length);
  });
});

describe('browserAudioContext', () => {
  it('uses AudioContext, then the webkit prefix, else null', () => {
    class A {
      kind = 'std';
    }
    class W {
      kind = 'webkit';
    }
    expect(browserAudioContext({ AudioContext: A, webkitAudioContext: W })).toMatchObject({ kind: 'std' });
    expect(browserAudioContext({ webkitAudioContext: W })).toMatchObject({ kind: 'webkit' });
    expect(browserAudioContext({})).toBeNull();
  });
});
