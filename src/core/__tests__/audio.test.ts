import { describe, expect, it } from 'vitest';
import { pegFrequency, soundRecipe, type SoundEvent } from '../audio';

const EVENTS: SoundEvent[] = ['tap', 'flip', 'reveal', 'bust', 'collect', 'win', 'loss', 'peg', 'bucket'];

describe('soundRecipe', () => {
  it.each(EVENTS)('%s is a short, audible, well-formed recipe', (event) => {
    const voices = soundRecipe(event);
    expect(voices.length).toBeGreaterThan(0);
    for (const v of voices) {
      expect(v.freq).toBeGreaterThan(0);
      expect(v.endFreq).toBeGreaterThan(0);
      expect(v.gain).toBeGreaterThan(0);
      expect(v.gain).toBeLessThanOrEqual(1);
      expect(v.start + v.duration).toBeLessThanOrEqual(0.5);
    }
  });

  it('follows the DESIGN_SYSTEM signatures', () => {
    expect(soundRecipe('tap')).toEqual([{ wave: 'sine', freq: 800, endFreq: 800, start: 0, duration: 0.015, gain: 0.25 }]);
    expect(soundRecipe('reveal')[0]).toMatchObject({ freq: 1200, endFreq: 1600 });
    expect(soundRecipe('bust')[0]).toMatchObject({ wave: 'sawtooth', freq: 150, duration: 0.18 });
    const collect = soundRecipe('collect');
    expect(collect[0]!.freq).toBe(440);
    expect(collect.at(-1)!.freq).toBe(880);
  });

  it('pitches peg ticks by row', () => {
    expect(pegFrequency(0, 16)).toBe(600);
    expect(pegFrequency(15, 16)).toBe(1400);
    expect(pegFrequency(99, 16)).toBe(1400);
    expect(pegFrequency(-3, 16)).toBe(600);
    expect(pegFrequency(0, 1)).toBe(600);
    expect(soundRecipe('peg', { row: 15, rows: 16 })[0]!.freq).toBe(1400);
  });

  it('brightens the bucket chime with the multiplier', () => {
    const low = soundRecipe('bucket', { multiplier: 0.5 });
    expect(low).toHaveLength(1);
    expect(low[0]!.wave).toBe('triangle');
    const even = soundRecipe('bucket', { multiplier: 1 })[0]!.freq;
    const big = soundRecipe('bucket', { multiplier: 26 })[0]!.freq;
    const huge = soundRecipe('bucket', { multiplier: 1000 })[0]!.freq;
    expect(even).toBe(440);
    expect(big).toBeGreaterThan(even);
    expect(huge).toBe(1320);
  });
});
