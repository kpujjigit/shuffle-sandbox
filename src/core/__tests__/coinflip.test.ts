import { describe, expect, it } from 'vitest';
import {
  COINFLIP_MODES,
  HEADS,
  TAILS,
  advanceStreak,
  canCollectStreak,
  coinSideLabel,
  coinSidesFromBytes,
  coinflipBytesNeeded,
  coinflipTargetOdds,
  nextStreakMultiplier,
  resolveClassicFlip,
  resolveTargetFlips,
  revealedStreakSides,
  startStreak,
  streakMultiplier,
  type StreakState,
} from '../coinflip';
import type { CoinSide } from '../rng';

/** Byte 0 → Heads, 255 → Tails; 127/128 sit on the boundary. */
const bytesFor = (sides: CoinSide[]) => new Uint8Array(sides.map((s) => (s === HEADS ? 0 : 255)));
const allHeads = (n: number) => bytesFor(Array.from({ length: n }, () => HEADS));

describe('coinflip basics', () => {
  it('labels sides and lists modes', () => {
    expect(coinSideLabel(HEADS)).toBe('Heads');
    expect(coinSideLabel(TAILS)).toBe('Tails');
    expect(COINFLIP_MODES).toEqual(['classic', 'streak', 'target']);
  });

  it('needs 1 byte for Classic, 20 for Streak and N for Target', () => {
    expect(coinflipBytesNeeded('classic')).toBe(1);
    expect(coinflipBytesNeeded('streak')).toBe(20);
    expect(coinflipBytesNeeded('target', 7)).toBe(7);
    expect(coinflipBytesNeeded('target')).toBe(1);
  });

  it.each([0, 21, 2.5, Number.NaN])('rejects a Target flip count of %s', (n) => {
    expect(() => coinflipBytesNeeded('target', n)).toThrow(RangeError);
  });

  it('maps byte < 128 to Heads and >= 128 to Tails', () => {
    expect(coinSidesFromBytes(new Uint8Array([0, 127, 128, 255]), 4)).toEqual([0, 0, 1, 1]);
    expect(coinSidesFromBytes(new Uint8Array([200, 1]), 1)).toEqual([1]);
  });
});

describe('Classic mode', () => {
  it('pays 1.96x when the pick matches', () => {
    expect(resolveClassicFlip(HEADS, bytesFor([HEADS]))).toEqual({ outcome: 0, win: true, multiplier: 1.96 });
    expect(resolveClassicFlip(TAILS, bytesFor([TAILS]))).toEqual({ outcome: 1, win: true, multiplier: 1.96 });
  });

  it('pays 0 when the pick misses', () => {
    expect(resolveClassicFlip(HEADS, bytesFor([TAILS]))).toEqual({ outcome: 1, win: false, multiplier: 0 });
  });
});

describe('Streak mode', () => {
  it('starts with 20 pre-drawn flips, step 0, nothing to collect', () => {
    const s = startStreak(allHeads(32));
    expect(s.sides).toHaveLength(20);
    expect(s.step).toBe(0);
    expect(s.status).toBe('active');
    expect(canCollectStreak(s)).toBe(false);
    expect(streakMultiplier(s)).toBe(0);
    expect(nextStreakMultiplier(s)).toBe(1.96);
    expect(revealedStreakSides(s)).toEqual([]);
  });

  it('compounds 1.96^k on each correct pick and allows collect', () => {
    let s = startStreak(bytesFor([HEADS, TAILS, HEADS, ...Array<CoinSide>(17).fill(HEADS)]));
    s = advanceStreak(s, HEADS);
    expect(s.step).toBe(1);
    expect(streakMultiplier(s)).toBe(1.96);
    expect(canCollectStreak(s)).toBe(true);
    s = advanceStreak(s, TAILS);
    expect(streakMultiplier(s)).toBe(3.84);
    expect(nextStreakMultiplier(s)).toBe(7.52);
    expect(revealedStreakSides(s)).toEqual([HEADS, TAILS]);
    expect(s.picks).toEqual([HEADS, TAILS]);
  });

  it('forfeits everything on a wrong pick and reveals the losing flip', () => {
    let s = startStreak(allHeads(20));
    s = advanceStreak(s, HEADS);
    s = advanceStreak(s, TAILS);
    expect(s.status).toBe('lost');
    expect(s.step).toBe(1);
    expect(streakMultiplier(s)).toBe(0);
    expect(canCollectStreak(s)).toBe(false);
    expect(revealedStreakSides(s)).toEqual([HEADS, HEADS]);
    expect(() => advanceStreak(s, HEADS)).toThrow(/already over/);
  });

  it('completes automatically on the 20th correct pick', () => {
    let s: StreakState = startStreak(allHeads(20));
    for (let i = 0; i < 20; i++) s = advanceStreak(s, HEADS);
    expect(s.status).toBe('complete');
    expect(s.step).toBe(20);
    expect(canCollectStreak(s)).toBe(false);
    expect(streakMultiplier(s)).toBe(700_037.69);
    expect(nextStreakMultiplier(s)).toBeNull();
    expect(() => advanceStreak(s, HEADS)).toThrow();
  });

  it('does not mutate the previous state', () => {
    const s0 = startStreak(allHeads(20));
    advanceStreak(s0, HEADS);
    expect(s0.step).toBe(0);
    expect(s0.picks).toEqual([]);
  });
});

describe('Target mode', () => {
  it('exposes probability and multiplier for N and K', () => {
    expect(coinflipTargetOdds(1, 1)).toEqual({ probability: 0.5, multiplier: 1.96 });
    expect(coinflipTargetOdds(10, 5).multiplier).toBe(1.57);
  });

  it('wins when hits reach K, counting only the chosen side', () => {
    const bytes = bytesFor([HEADS, TAILS, HEADS, TAILS, TAILS]);
    const heads = resolveTargetFlips(HEADS, 5, 2, bytes);
    expect(heads).toEqual({ outcomes: [0, 1, 0, 1, 1], hits: 2, win: true, multiplier: coinflipTargetOdds(5, 2).multiplier });
    const tails = resolveTargetFlips(TAILS, 5, 4, bytes);
    expect(tails.hits).toBe(3);
    expect(tails.win).toBe(false);
    expect(tails.multiplier).toBe(0);
  });

  it('rejects invalid N or K', () => {
    expect(() => resolveTargetFlips(HEADS, 3, 4, allHeads(3))).toThrow(RangeError);
  });
});
