/**
 * Procedural sound recipes (SPEC.md Phase 4, docs/DESIGN_SYSTEM.md
 * "Procedural Audio & Haptics").
 *
 * Every effect is described as a list of short oscillator or noise "voices".
 * This module is pure data and maths; src/platform/sound.ts plays the voices
 * through the Web Audio API. No audio files are bundled or fetched.
 */

export type SoundEvent =
  | 'tap'
  | 'flip'
  | 'reveal'
  | 'bust'
  | 'collect'
  | 'win'
  | 'loss'
  | 'peg'
  | 'bucket';

export type Waveform = 'sine' | 'square' | 'sawtooth' | 'triangle' | 'noise';

export interface Voice {
  wave: Waveform;
  /** Start frequency in Hz (ignored for noise, which uses it as a band-pass centre). */
  freq: number;
  /** Frequency reached at the end of the voice; equal to freq for a steady tone. */
  endFreq: number;
  /** Delay from the trigger, in seconds. */
  start: number;
  /** Length in seconds. */
  duration: number;
  /** Peak gain, 0 to 1, before the master volume. */
  gain: number;
}

const tone = (wave: Waveform, freq: number, endFreq: number, start: number, duration: number, gain: number): Voice => ({
  wave,
  freq,
  endFreq,
  start,
  duration,
  gain,
});

export interface SoundOptions {
  /** Plinko: the peg row hit (0-based) and the board's row count, for pitch. */
  row?: number;
  rows?: number;
  /** Plinko bucket or win sounds: the multiplier landed on. */
  multiplier?: number;
}

/** Pitch of a peg tick: rises from 600 Hz at the top row to 1400 Hz at the bottom. */
export function pegFrequency(row: number, rows: number): number {
  if (rows <= 1) return 600;
  const t = Math.min(1, Math.max(0, row / (rows - 1)));
  return Math.round(600 + 800 * t);
}

/** Bucket chime: low thud below 1×, rising brighter with bigger multipliers. */
function bucketVoices(multiplier: number): Voice[] {
  if (multiplier < 1) return [tone('triangle', 220, 160, 0, 0.12, 0.25)];
  const base = Math.min(1320, 440 * (1 + Math.log10(multiplier)));
  return [tone('sine', base, base, 0, 0.14, 0.3), tone('sine', base * 1.5, base * 1.5, 0.06, 0.18, 0.22)];
}

/**
 * The voices for one sound event. Signatures follow DESIGN_SYSTEM.md:
 * tap 800 Hz sine 15 ms, gem 1200 → 1600 Hz, bust 150 Hz sawtooth drop 180 ms,
 * collect a 440 → 880 Hz arpeggio.
 */
export function soundRecipe(event: SoundEvent, options: SoundOptions = {}): Voice[] {
  switch (event) {
    case 'tap':
      return [tone('sine', 800, 800, 0, 0.015, 0.25)];
    case 'flip':
      return [tone('noise', 2400, 2400, 0, 0.12, 0.18), tone('triangle', 520, 880, 0, 0.09, 0.12)];
    case 'reveal':
      return [tone('sine', 1200, 1600, 0, 0.09, 0.3)];
    case 'bust':
      return [tone('sawtooth', 150, 60, 0, 0.18, 0.3), tone('noise', 400, 400, 0, 0.16, 0.2)];
    case 'collect':
      return [440, 554.37, 659.25, 880].map((f, i) => tone('triangle', f, f, i * 0.055, 0.14, 0.24));
    case 'win':
      return [tone('sine', 660, 660, 0, 0.1, 0.25), tone('sine', 990, 990, 0.08, 0.16, 0.25)];
    case 'loss':
      return [tone('triangle', 300, 200, 0, 0.16, 0.22)];
    case 'peg': {
      const f = pegFrequency(options.row ?? 0, options.rows ?? 1);
      return [tone('sine', f, f, 0, 0.03, 0.1)];
    }
    case 'bucket':
      return bucketVoices(options.multiplier ?? 0);
  }
}

