import { describe, expect, it } from 'vitest';
import {
  DICE_BYTES,
  diceOdds,
  diceWinChanceFromMultiplier,
  diceWinChanceFromTarget,
  formatDiceValue,
  resolveDiceRound,
  toggleDiceDirection,
} from '../dice';

/** 4 bytes whose roll is floor(u32 / 2^32 * 10000) / 100. */
function bytesForRoll(roll: number): Uint8Array {
  const u32 = Math.ceil(((roll * 100) / 10_000) * 2 ** 32);
  const out = new Uint8Array(4);
  new DataView(out.buffer).setUint32(0, u32);
  return out;
}

describe('dice odds', () => {
  it('uses 4 bytes per roll', () => {
    expect(DICE_BYTES).toBe(4);
  });

  it('matches SPEC §3.3 examples', () => {
    expect(diceOdds(50, 'under')).toEqual({ winChance: 50, target: 50, multiplier: 1.96 });
    expect(diceOdds(50, 'over')).toEqual({ winChance: 50, target: 49.99, multiplier: 1.96 });
    expect(diceOdds(98, 'under').multiplier).toBe(1);
    expect(diceOdds(1, 'over')).toEqual({ winChance: 1, target: 98.99, multiplier: 98 });
  });

  it('clamps the win chance', () => {
    expect(diceOdds(0.5, 'under').winChance).toBe(1);
    expect(diceOdds(99, 'under').winChance).toBe(98);
  });
});

describe('slider and multiplier inputs', () => {
  it('derives win chance from a target', () => {
    expect(diceWinChanceFromTarget(50, 'under')).toBe(50);
    expect(diceWinChanceFromTarget(49.99, 'over')).toBe(50);
    expect(diceWinChanceFromTarget(25.555, 'under')).toBe(25.55);
    expect(diceWinChanceFromTarget(0, 'under')).toBe(1);
    expect(diceWinChanceFromTarget(0, 'over')).toBe(98);
    expect(diceWinChanceFromTarget(Number.NaN, 'over')).toBe(1);
  });

  it('derives win chance from a multiplier', () => {
    expect(diceWinChanceFromMultiplier(1.96)).toBe(50);
    expect(diceWinChanceFromMultiplier(2)).toBe(49);
    expect(diceWinChanceFromMultiplier(3)).toBe(32.66);
    expect(diceWinChanceFromMultiplier(1000)).toBe(1);
    expect(diceWinChanceFromMultiplier(1)).toBe(98);
    expect(diceWinChanceFromMultiplier(0)).toBe(98);
    expect(diceWinChanceFromMultiplier(0.00001)).toBe(98);
    expect(diceWinChanceFromMultiplier(Number.POSITIVE_INFINITY)).toBe(98);
  });

  it('toggles direction', () => {
    expect(toggleDiceDirection('under')).toBe('over');
    expect(toggleDiceDirection('over')).toBe('under');
  });

  it('formats values with two leading digits', () => {
    expect(formatDiceValue(0)).toBe('00.00');
    expect(formatDiceValue(5.5)).toBe('05.50');
    expect(formatDiceValue(99.99)).toBe('99.99');
  });
});

describe('resolveDiceRound', () => {
  it('reads the roll from the first 4 bytes', () => {
    expect(resolveDiceRound(new Uint8Array([0, 0, 0, 0]), 50, 'under').roll).toBe(0);
    expect(resolveDiceRound(new Uint8Array([255, 255, 255, 255]), 50, 'under').roll).toBe(99.99);
    expect(resolveDiceRound(bytesForRoll(42.42), 50, 'under').roll).toBe(42.42);
  });

  it('Roll Under wins strictly below the target', () => {
    const win = resolveDiceRound(bytesForRoll(49.99), 50, 'under');
    expect(win.win).toBe(true);
    expect(win.appliedMultiplier).toBe(1.96);
    const edge = resolveDiceRound(bytesForRoll(50), 50, 'under');
    expect(edge.win).toBe(false);
    expect(edge.appliedMultiplier).toBe(0);
  });

  it('Roll Over wins strictly above 99.99 - W', () => {
    expect(resolveDiceRound(bytesForRoll(50), 50, 'over').win).toBe(true);
    expect(resolveDiceRound(bytesForRoll(49.99), 50, 'over').win).toBe(false);
    const r = resolveDiceRound(bytesForRoll(99.99), 1, 'over');
    expect(r).toMatchObject({ win: true, target: 98.99, multiplier: 98, appliedMultiplier: 98, direction: 'over' });
  });

  it('has exactly W% winning outcomes for both directions', () => {
    for (const w of [1, 33.33, 50, 98]) {
      for (const dir of ['under', 'over'] as const) {
        const { target } = diceOdds(w, dir);
        let wins = 0;
        for (let r = 0; r < 10_000; r++) {
          const roll = r / 100;
          if (dir === 'under' ? roll < target : roll > target) wins++;
        }
        expect(wins).toBe(Math.round(w * 100));
      }
    }
  });
});
