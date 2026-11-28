import { describe, expect, it } from 'vitest';
import {
  COINFLIP_CLASSIC_MULTIPLIER,
  HOUSE_EDGE,
  MAX_BET,
  PLINKO_BASE_TABLES,
  PLINKO_DERIVED_TABLES,
  PLINKO_RISKS,
  PLINKO_ROWS,
  RTP,
  STARTING_BALANCE,
  applyReload,
  binomialPmf,
  binomialTailAtLeast,
  calculateCoinflipStreakMultiplier,
  calculateCoinflipTargetMultiplier,
  calculateCoinflipTargetProbability,
  calculateDiceMultiplier,
  calculateDiceTarget,
  calculateMinesMultiplier,
  calculateMinesProbability,
  calculatePlinkoRtp,
  canReload,
  clampBet,
  clampCoinflipTargetParams,
  clampDiceWinChance,
  clampMinesCount,
  clampPlinkoRows,
  combinations,
  derivePlinkoTable,
  doubleBet,
  formatCoins,
  getPlinkoMultiplier,
  getPlinkoMultipliers,
  halveBet,
  isDiceWin,
  maxBet,
  minBet,
  permutations,
  toHundredthsTruncated,
  truncateTo2,
} from '../math';

describe('constants', () => {
  it('targets 98% RTP / 2% house edge', () => {
    expect(RTP).toBe(0.98);
    expect(HOUSE_EDGE).toBe(0.02);
    expect(RTP + HOUSE_EDGE).toBe(1);
    expect(STARTING_BALANCE).toBe(10_000);
  });
});

describe('number helpers', () => {
  it('truncates to hundredths without float drift', () => {
    expect(toHundredthsTruncated(50.29)).toBe(5029);
    expect(toHundredthsTruncated(50.299)).toBe(5029);
    expect(toHundredthsTruncated(0.1 + 0.2)).toBe(30);
    expect(truncateTo2(1.239)).toBe(1.23);
    expect(truncateTo2(-1.239)).toBe(-1.23);
  });

  it('formats coins with grouping and 2 decimals', () => {
    expect(formatCoins(10_000)).toBe('10,000.00');
    expect(formatCoins(1.5)).toBe('1.50');
  });
});

describe('combinatorics', () => {
  it('computes exact binomial coefficients', () => {
    expect(combinations(0, 0)).toBe(1);
    expect(combinations(5, 2)).toBe(10);
    expect(combinations(20, 10)).toBe(184_756);
    expect(combinations(25, 12)).toBe(5_200_300);
    expect(combinations(5, -1)).toBe(0);
    expect(combinations(5, 6)).toBe(0);
  });

  it('computes permutations', () => {
    expect(permutations(25, 0)).toBe(1);
    expect(permutations(25, 3)).toBe(25 * 24 * 23);
    expect(permutations(3, 4)).toBe(0);
    expect(permutations(3, -1)).toBe(0);
  });

  it('rejects invalid combinatoric input', () => {
    expect(() => combinations(1.5, 1)).toThrow(RangeError);
    expect(() => combinations(5, 1.5)).toThrow(RangeError);
    expect(() => combinations(-1, 0)).toThrow(RangeError);
    expect(() => permutations(-1, 0)).toThrow(RangeError);
    expect(() => permutations(Number.NaN, 0)).toThrow(RangeError);
    expect(() => permutations(3, 0.5)).toThrow(RangeError);
  });

  it('evaluates binomial probabilities', () => {
    expect(binomialPmf(8, 4)).toBeCloseTo(70 / 256, 15);
    expect(binomialPmf(3, 3, 0.25)).toBeCloseTo(1 / 64, 15);
    expect(binomialPmf(3, 4)).toBe(0);
    expect(() => binomialPmf(3, 1, 1.5)).toThrow(RangeError);
    expect(() => binomialPmf(3, 1, Number.NaN)).toThrow(RangeError);
    let total = 0;
    for (let k = 0; k <= 16; k++) total += binomialPmf(16, k);
    expect(total).toBeCloseTo(1, 12);
  });

  it('evaluates binomial upper tails', () => {
    expect(binomialTailAtLeast(1, 1)).toBe(0.5);
    expect(binomialTailAtLeast(10, 0)).toBe(1);
    expect(binomialTailAtLeast(10, -3)).toBe(1);
    expect(binomialTailAtLeast(10, 11)).toBe(0);
    expect(binomialTailAtLeast(4, 3)).toBe(5 / 16);
    expect(() => binomialTailAtLeast(-1, 0)).toThrow(RangeError);
    expect(() => binomialTailAtLeast(1.2, 0)).toThrow(RangeError);
    expect(() => binomialTailAtLeast(2, 0.5)).toThrow(RangeError);
  });
});

describe('bet controls (SPEC §2.3)', () => {
  it('caps the maximum at balance and the 100,000 round cap', () => {
    expect(maxBet(5_000)).toBe(5_000);
    expect(maxBet(250_000)).toBe(MAX_BET);
    expect(maxBet(12.349)).toBe(12.34);
    expect(maxBet(0)).toBe(0);
    expect(maxBet(-5)).toBe(0);
    expect(maxBet(Number.NaN)).toBe(0);
    expect(maxBet(Number.POSITIVE_INFINITY)).toBe(0);
  });

  it('clamps stakes into [1, min(balance, 100000)]', () => {
    expect(clampBet(50, 1_000)).toBe(50);
    expect(clampBet(0.5, 1_000)).toBe(1);
    expect(clampBet(-10, 1_000)).toBe(1);
    expect(clampBet(2_000, 1_000)).toBe(1_000);
    expect(clampBet(500_000, 1_000_000)).toBe(MAX_BET);
    expect(clampBet(12.345, 1_000)).toBe(12.34);
    expect(clampBet(Number.NaN, 1_000)).toBe(1);
    expect(clampBet(10, 0.5)).toBe(0);
  });

  it('implements Min', () => {
    expect(minBet(1_000)).toBe(1);
    expect(minBet(0.99)).toBe(0);
  });

  it('implements 1/2 with floor to cents and a 1.00 floor', () => {
    expect(halveBet(10, 1_000)).toBe(5);
    expect(halveBet(10.01, 1_000)).toBe(5);
    expect(halveBet(3.33, 1_000)).toBe(1.66);
    expect(halveBet(1.5, 1_000)).toBe(1);
    expect(halveBet(Number.NaN, 1_000)).toBe(1);
  });

  it('implements 2x capped at balance', () => {
    expect(doubleBet(10, 1_000)).toBe(20);
    expect(doubleBet(600, 1_000)).toBe(1_000);
    expect(doubleBet(80_000, 1_000_000)).toBe(MAX_BET);
    expect(doubleBet(Number.NaN, 1_000)).toBe(1);
  });

  it('enables reload below 100.00 and adds 10,000.00', () => {
    expect(canReload(99.99)).toBe(true);
    expect(canReload(100)).toBe(false);
    expect(canReload(Number.NaN)).toBe(true);
    expect(applyReload(42.5)).toBe(10_042.5);
    expect(applyReload(0.1 + 0.2)).toBe(10_000.3);
    expect(applyReload(-1)).toBe(STARTING_BALANCE);
    expect(applyReload(Number.NaN)).toBe(STARTING_BALANCE);
  });
});

describe('Coinflip (SPEC §3.1)', () => {
  it('pays 1.96x on classic mode, i.e. 0.98 / 0.5', () => {
    expect(COINFLIP_CLASSIC_MULTIPLIER).toBe(1.96);
    expect(COINFLIP_CLASSIC_MULTIPLIER * 0.5).toBeCloseTo(RTP, 15);
  });

  it('compounds continuous-mode streaks as 1.96^k floored to cents', () => {
    expect(calculateCoinflipStreakMultiplier(1)).toBe(1.96);
    expect(calculateCoinflipStreakMultiplier(2)).toBe(3.84); // 3.8416
    expect(calculateCoinflipStreakMultiplier(3)).toBe(7.52); // 7.529536
    expect(calculateCoinflipStreakMultiplier(20)).toBe(700_037.69);
    expect(() => calculateCoinflipStreakMultiplier(0)).toThrow(RangeError);
    expect(() => calculateCoinflipStreakMultiplier(21)).toThrow(RangeError);
    expect(() => calculateCoinflipStreakMultiplier(1.5)).toThrow(RangeError);
  });

  it('computes target-mode probabilities from the exact binomial tail', () => {
    expect(calculateCoinflipTargetProbability(1, 1)).toBe(0.5);
    expect(calculateCoinflipTargetProbability(10, 5)).toBe(638 / 1024);
    expect(calculateCoinflipTargetProbability(20, 20)).toBe(1 / 2 ** 20);
  });

  it('computes target-mode multipliers as floor(0.98 / P * 100) / 100', () => {
    expect(calculateCoinflipTargetMultiplier(1, 1)).toBe(1.96);
    expect(calculateCoinflipTargetMultiplier(2, 1)).toBe(1.3); // 0.98 / 0.75 = 1.3066…
    expect(calculateCoinflipTargetMultiplier(10, 5)).toBe(1.57); // 0.98 / (638/1024) = 1.5729…
    expect(calculateCoinflipTargetMultiplier(20, 20)).toBe(1_027_604.48);
    // Never exceeds the 98% target for any (N, K).
    for (let n = 1; n <= 20; n++) {
      for (let k = 1; k <= n; k++) {
        const rtp = calculateCoinflipTargetMultiplier(n, k) * calculateCoinflipTargetProbability(n, k);
        expect(rtp).toBeLessThanOrEqual(RTP + 1e-12);
        expect(rtp).toBeGreaterThan(0.97);
      }
    }
  });

  it('validates and clamps target-mode parameters', () => {
    expect(() => calculateCoinflipTargetMultiplier(0, 1)).toThrow(RangeError);
    expect(() => calculateCoinflipTargetMultiplier(21, 1)).toThrow(RangeError);
    expect(() => calculateCoinflipTargetMultiplier(5, 0)).toThrow(RangeError);
    expect(() => calculateCoinflipTargetMultiplier(5, 6)).toThrow(RangeError);
    expect(() => calculateCoinflipTargetProbability(5, 2.5)).toThrow(RangeError);
    expect(() => calculateCoinflipTargetProbability(Number.NaN, 1)).toThrow(RangeError);
    expect(clampCoinflipTargetParams(25, 30)).toEqual({ flips: 20, minHits: 20 });
    expect(clampCoinflipTargetParams(0, 0)).toEqual({ flips: 1, minHits: 1 });
    expect(clampCoinflipTargetParams(10, 12)).toEqual({ flips: 10, minHits: 10 });
    expect(clampCoinflipTargetParams(7.4, 3.6)).toEqual({ flips: 7, minHits: 4 });
    expect(clampCoinflipTargetParams(Number.NaN, Number.NaN)).toEqual({ flips: 1, minHits: 1 });
  });
});

describe('Mines (SPEC §3.2)', () => {
  it('matches the SPEC sample matrix for M = 3', () => {
    expect(calculateMinesMultiplier(3, 1)).toBe(1.11);
    expect(calculateMinesMultiplier(3, 2)).toBe(1.27);
    expect(calculateMinesMultiplier(3, 3)).toBe(1.46);
  });

  it('matches round(0.98 * Π (25 - i) / (25 - M - i), 2) for every (M, D)', () => {
    for (let m = 1; m <= 24; m++) {
      for (let d = 1; d <= 25 - m; d++) {
        let product = 1;
        for (let i = 0; i < d; i++) product *= (25 - i) / (25 - m - i);
        const scaled = 0.98 * product * 100;
        // Exact half-way ties (e.g. 6.125) are covered separately; float error makes them ambiguous here.
        if (Math.abs(scaled - Math.floor(scaled) - 0.5) > 1e-6) {
          expect(calculateMinesMultiplier(m, d)).toBe(Math.round(scaled) / 100);
        }
        expect(calculateMinesProbability(m, d)).toBeCloseTo(1 / product, 12);
      }
    }
  });

  it('handles boundary configurations exactly', () => {
    expect(calculateMinesMultiplier(1, 1)).toBe(1.02); // 0.98 * 25/24 = 1.0208…
    expect(calculateMinesMultiplier(24, 1)).toBe(24.5); // 0.98 * 25
    expect(calculateMinesMultiplier(1, 24)).toBe(24.5); // 0.98 * 25 (all gems)
    expect(calculateMinesMultiplier(12, 13)).toBe(5_096_294); // 0.98 * C(25,13)
    // Exact tie: 0.98 * 25/4 = 6.125. Float math gives 6.12; the exact formula rounds half up.
    expect(calculateMinesMultiplier(1, 21)).toBe(6.13);
  });

  it('rejects invalid mine and reveal counts', () => {
    expect(() => calculateMinesMultiplier(0, 1)).toThrow(RangeError);
    expect(() => calculateMinesMultiplier(25, 1)).toThrow(RangeError);
    expect(() => calculateMinesMultiplier(3, 0)).toThrow(RangeError);
    expect(() => calculateMinesMultiplier(3, 23)).toThrow(RangeError);
    expect(() => calculateMinesMultiplier(2.5, 1)).toThrow(RangeError);
    expect(() => calculateMinesProbability(3, Number.NaN)).toThrow(RangeError);
  });

  it('clamps the mine-count UI input to [1, 24]', () => {
    expect(clampMinesCount(0)).toBe(1);
    expect(clampMinesCount(-5)).toBe(1);
    expect(clampMinesCount(30)).toBe(24);
    expect(clampMinesCount(3.4)).toBe(3);
    expect(clampMinesCount(Number.NaN)).toBe(1);
  });
});

describe('Dice (SPEC §3.3)', () => {
  it('matches the SPEC examples', () => {
    expect(calculateDiceMultiplier(50)).toBe(1.96);
    expect(calculateDiceMultiplier(98)).toBe(1);
    expect(calculateDiceMultiplier(1)).toBe(98);
  });

  it('floors to 4 decimals', () => {
    expect(calculateDiceMultiplier(33.33)).toBe(2.9402); // 2.94029…
    expect(calculateDiceMultiplier(3)).toBe(32.6666); // 32.6666…
    expect(calculateDiceMultiplier(49.5)).toBe(1.9797); // 1.979797…
  });

  it('never pays above 98% RTP across every 0.01% step', () => {
    for (let h = 100; h <= 9_800; h++) {
      const w = h / 100;
      const rtp = (calculateDiceMultiplier(w) * w) / 100;
      expect(rtp).toBeLessThanOrEqual(RTP + 1e-12);
      expect(rtp).toBeGreaterThan(RTP - 0.0001);
    }
  });

  it('truncates win chance to 2 decimals and clamps to [1, 98]', () => {
    expect(clampDiceWinChance(0.5)).toBe(1);
    expect(clampDiceWinChance(-20)).toBe(1);
    expect(clampDiceWinChance(99.5)).toBe(98);
    expect(clampDiceWinChance(50.299)).toBe(50.29);
    expect(clampDiceWinChance(Number.NaN)).toBe(1);
    expect(clampDiceWinChance(Number.POSITIVE_INFINITY)).toBe(1);
    expect(calculateDiceMultiplier(0)).toBe(98);
    expect(calculateDiceMultiplier(150)).toBe(1);
  });

  it('computes Roll Under / Roll Over targets', () => {
    expect(calculateDiceTarget(50, 'under')).toBe(50);
    expect(calculateDiceTarget(50, 'over')).toBe(49.99);
    expect(calculateDiceTarget(98, 'over')).toBe(1.99);
    expect(calculateDiceTarget(1, 'over')).toBe(98.99);
  });

  it('resolves wins with strict comparisons', () => {
    expect(isDiceWin(49.99, 50, 'under')).toBe(true);
    expect(isDiceWin(50, 50, 'under')).toBe(false);
    expect(isDiceWin(50, 50, 'over')).toBe(true);
    expect(isDiceWin(49.99, 50, 'over')).toBe(false);
    expect(isDiceWin(0, 1, 'under')).toBe(true);
    expect(isDiceWin(99.99, 1, 'over')).toBe(true);
  });

  it('wins on exactly W% of the 10,000 outcomes in both directions', () => {
    for (const w of [1, 12.34, 50, 98]) {
      for (const dir of ['under', 'over'] as const) {
        let wins = 0;
        for (let o = 0; o < 10_000; o++) if (isDiceWin(o / 100, w, dir)) wins++;
        expect(wins).toBe(Math.round(w * 100));
      }
    }
  });
});

describe('Plinko (SPEC §3.4)', () => {
  it('returns the SPEC tables verbatim for 8, 12 and 16 rows', () => {
    for (const rows of [8, 12, 16] as const) {
      for (const risk of PLINKO_RISKS) {
        expect(getPlinkoMultipliers(rows, risk)).toEqual(PLINKO_BASE_TABLES[rows][risk]);
      }
    }
    expect(getPlinkoMultipliers(16, 'high')[0]).toBe(1000);
    expect(getPlinkoMultipliers(8, 'low')).toEqual([5.6, 2.1, 1.1, 1.0, 0.5, 1.0, 1.1, 2.1, 5.6]);
  });

  it('produces symmetric tables of length R + 1 for every configuration', () => {
    for (const rows of PLINKO_ROWS) {
      for (const risk of PLINKO_RISKS) {
        const table = getPlinkoMultipliers(rows, risk);
        expect(table).toHaveLength(rows + 1);
        expect([...table].reverse()).toEqual([...table]);
        for (const m of table) expect(m).toBeGreaterThan(0);
      }
    }
  });

  it('derives 10- and 14-row tables near 98% RTP that stay 2-decimal', () => {
    for (const rows of [10, 14] as const) {
      for (const risk of PLINKO_RISKS) {
        expect(calculatePlinkoRtp(rows, risk)).toBeGreaterThan(0.975);
        expect(calculatePlinkoRtp(rows, risk)).toBeLessThan(0.985);
        for (const m of getPlinkoMultipliers(rows, risk)) {
          expect(Math.round(m * 100) / 100).toBe(m);
        }
      }
    }
    // Volatility ordering is preserved: edge payouts grow with risk.
    for (const rows of [10, 14] as const) {
      const [low, med, high] = PLINKO_RISKS.map((r) => getPlinkoMultiplier(rows, r, 0));
      expect(low).toBeLessThan(med as number);
      expect(med).toBeLessThan(high as number);
    }
  });

  it('keeps every explicit table at ~98-99% RTP', () => {
    for (const rows of [8, 12, 16] as const) {
      for (const risk of PLINKO_RISKS) {
        const rtp = calculatePlinkoRtp(rows, risk);
        expect(rtp).toBeGreaterThan(0.975);
        expect(rtp).toBeLessThan(0.995);
      }
    }
  });

  it('calibrates the 16-row Low table to ~98% with 16x edges and a 0.5x centre', () => {
    const table = getPlinkoMultipliers(16, 'low');
    expect(table).toEqual([16, 9, 2, 1.6, 1.4, 1.1, 1.1, 1, 0.5, 1, 1.1, 1.1, 1.4, 1.6, 2, 9, 16]);
    expect(table[0]).toBe(16);
    expect(table[8]).toBe(0.5);
    expect(Math.min(...table)).toBe(0.5);
    expect(calculatePlinkoRtp(16, 'low')).toBeCloseTo(0.98008, 5);
    // Non-increasing from each edge to the centre.
    for (let i = 0; i < 8; i++) expect(table[i]).toBeGreaterThanOrEqual(table[i + 1] as number);
  });

  it('publishes 10/14-row tables that equal the SPEC interpolation method', () => {
    for (const rows of [10, 14] as const) {
      for (const risk of PLINKO_RISKS) {
        expect(PLINKO_DERIVED_TABLES[rows][risk]).toEqual(derivePlinkoTable(rows, risk));
        expect(getPlinkoMultipliers(rows, risk)).toEqual(PLINKO_DERIVED_TABLES[rows][risk]);
      }
    }
  });

  it('snaps row input to the supported set [8, 10, 12, 14, 16]', () => {
    expect(clampPlinkoRows(4)).toBe(8);
    expect(clampPlinkoRows(40)).toBe(16);
    expect(clampPlinkoRows(9)).toBe(10);
    expect(clampPlinkoRows(13)).toBe(14);
    expect(clampPlinkoRows(12)).toBe(12);
    expect(clampPlinkoRows(Number.NaN)).toBe(8);
    expect(getPlinkoMultipliers(99, 'low')).toEqual(PLINKO_BASE_TABLES[16].low);
  });

  it('looks up a single bucket and rejects bad indices', () => {
    expect(getPlinkoMultiplier(8, 'medium', 4)).toBe(0.4);
    expect(getPlinkoMultiplier(16, 'high', 16)).toBe(1000);
    expect(() => getPlinkoMultiplier(8, 'low', 9)).toThrow(RangeError);
    expect(() => getPlinkoMultiplier(8, 'low', -1)).toThrow(RangeError);
    expect(() => getPlinkoMultiplier(8, 'low', 1.5)).toThrow(RangeError);
  });
});

describe('calculatePayout', () => {
  it('floors stake × multiplier to 2 decimals', async () => {
    const { calculatePayout } = await import('../math');
    expect(calculatePayout(10, 1.96)).toBe(19.6);
    expect(calculatePayout(1.01, 1.9603)).toBe(1.97);
    expect(calculatePayout(3.33, 98)).toBe(326.34);
    expect(calculatePayout(1, 1)).toBe(1);
    expect(calculatePayout(100_000, 700_037.69)).toBe(70_003_769_000);
    expect(calculatePayout(10, 0)).toBe(0);
    expect(calculatePayout(0, 2)).toBe(0);
    expect(calculatePayout(Number.NaN, 2)).toBe(0);
    expect(calculatePayout(10, Number.POSITIVE_INFINITY)).toBe(0);
  });
});
