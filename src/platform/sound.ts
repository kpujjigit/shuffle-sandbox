/**
 * Web Audio playback for the procedural recipes in src/core/audio.ts.
 *
 * - The AudioContext is created lazily on the first sound, which always comes
 *   from a tap, so iOS Safari's user-gesture rule is met. A suspended context
 *   is resumed on each play.
 * - Everything routes through one master gain node. Muting sets it to 0
 *   (docs/DESIGN_SYSTEM.md: "Mute toggle controls audio context gain node").
 * - Noise voices share one pre-rendered white-noise buffer. Its samples come
 *   from crypto.getRandomValues, since Math.random is banned (CLAUDE.md §3);
 *   it is visual/audio texture only and never touches an outcome.
 * - Any failure is swallowed: sound never blocks a round.
 */
import { soundRecipe, type SoundEvent, type SoundOptions, type Voice } from '../core/audio';

/** The slice of the Web Audio API this module uses, so tests can supply a fake. */
export interface AudioContextLike {
  readonly currentTime: number;
  readonly sampleRate: number;
  readonly state: string;
  readonly destination: unknown;
  resume(): Promise<void>;
  createGain(): GainLike;
  createOscillator(): OscillatorLike;
  createBufferSource(): BufferSourceLike;
  createBiquadFilter(): FilterLike;
  createBuffer(channels: number, length: number, sampleRate: number): BufferLike;
}

interface ParamLike {
  value: number;
  setValueAtTime(value: number, time: number): unknown;
  linearRampToValueAtTime(value: number, time: number): unknown;
  exponentialRampToValueAtTime(value: number, time: number): unknown;
}

interface NodeLike {
  connect(target: unknown): unknown;
}

export interface GainLike extends NodeLike {
  gain: ParamLike;
}

export interface OscillatorLike extends NodeLike {
  type: string;
  frequency: ParamLike;
  start(when: number): void;
  stop(when: number): void;
}

export interface BufferLike {
  getChannelData(channel: number): Float32Array;
}

export interface BufferSourceLike extends NodeLike {
  buffer: unknown;
  start(when: number): void;
  stop(when: number): void;
}

export interface FilterLike extends NodeLike {
  type: string;
  frequency: ParamLike;
  Q: ParamLike;
}

export interface SoundEngine {
  play(event: SoundEvent, options?: SoundOptions): void;
  setMuted(muted: boolean): void;
}

/** Master volume when unmuted. */
export const MASTER_VOLUME = 0.6;
const ATTACK = 0.004;
const FLOOR = 0.0001;

/** Fills `samples` with white noise in [-1, 1) from a CSPRNG. */
export function fillNoise(samples: Float32Array, random: (bytes: Uint32Array<ArrayBuffer>) => unknown): void {
  const words = new Uint32Array(samples.length);
  // getRandomValues accepts at most 65,536 bytes per call.
  for (let offset = 0; offset < words.length; offset += 16_384) {
    random(words.subarray(offset, Math.min(words.length, offset + 16_384)));
  }
  // 24 bits per sample: exactly representable in a Float32, so the top value stays below 1.
  for (let i = 0; i < samples.length; i++) samples[i] = ((words[i] as number) >>> 8) / 8_388_608 - 1;
}

export interface SoundEngineOptions {
  createContext: () => AudioContextLike | null;
  random?: (bytes: Uint32Array<ArrayBuffer>) => unknown;
}

export function createSoundEngine({ createContext, random }: SoundEngineOptions): SoundEngine {
  let ctx: AudioContextLike | null = null;
  let failed = false;
  let master: GainLike | null = null;
  let noise: BufferLike | null = null;
  let muted = false;

  const getContext = (): AudioContextLike | null => {
    if (ctx || failed) return ctx;
    try {
      ctx = createContext();
    } catch {
      ctx = null;
    }
    if (!ctx) {
      failed = true;
      return null;
    }
    master = ctx.createGain();
    // The first sound only ever plays unmuted (play() returns early while muted).
    master.gain.value = MASTER_VOLUME;
    master.connect(ctx.destination);
    return ctx;
  };

  const noiseBuffer = (c: AudioContextLike): BufferLike => {
    if (!noise) {
      noise = c.createBuffer(1, Math.round(c.sampleRate * 0.5), c.sampleRate);
      fillNoise(noise.getChannelData(0), random ?? ((b) => globalThis.crypto.getRandomValues(b)));
    }
    return noise;
  };

  const voice = (c: AudioContextLike, out: GainLike, v: Voice): void => {
    const t0 = c.currentTime + v.start;
    const t1 = t0 + v.duration;
    const env = c.createGain();
    env.gain.setValueAtTime(FLOOR, t0);
    env.gain.linearRampToValueAtTime(v.gain, t0 + ATTACK);
    env.gain.exponentialRampToValueAtTime(FLOOR, t1);
    env.connect(out);
    if (v.wave === 'noise') {
      const src = c.createBufferSource();
      src.buffer = noiseBuffer(c);
      const filter = c.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(v.freq, t0);
      filter.Q.setValueAtTime(1.2, t0);
      src.connect(filter);
      filter.connect(env);
      src.start(t0);
      src.stop(t1);
      return;
    }
    const osc = c.createOscillator();
    osc.type = v.wave;
    osc.frequency.setValueAtTime(v.freq, t0);
    if (v.endFreq !== v.freq) osc.frequency.exponentialRampToValueAtTime(v.endFreq, t1);
    osc.connect(env);
    osc.start(t0);
    osc.stop(t1 + 0.01);
  };

  return {
    play(event, options) {
      if (muted) return;
      try {
        const c = getContext();
        if (!c || !master) return;
        if (c.state === 'suspended') void c.resume().catch(() => {});
        for (const v of soundRecipe(event, options)) voice(c, master, v);
      } catch {
        // Audio is optional feedback.
      }
    },

    setMuted(value) {
      muted = value;
      if (master) master.gain.value = value ? 0 : MASTER_VOLUME;
    },
  };
}

type AudioContextCtor = new () => AudioContextLike;

/** Finds the browser's AudioContext (webkit-prefixed on older iOS), or null. */
export function browserAudioContext(scope: Record<string, unknown> = globalThis as unknown as Record<string, unknown>): AudioContextLike | null {
  const Ctor = (scope.AudioContext ?? scope.webkitAudioContext) as AudioContextCtor | undefined;
  return Ctor ? new Ctor() : null;
}
