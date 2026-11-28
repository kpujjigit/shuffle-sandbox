/**
 * Pure, zero-dependency math engine for Shuffle Sandbox.
 *
 * Every payout formula targets a 98.00% return (2.00% house edge) as defined
 * in SPEC.md §3. Wherever a formula floors or rounds to a fixed number of
 * decimals, the calculation is done on exact integers (or BigInt) so binary
 * floating-point error cannot move a result across a rounding boundary.
 *
 * Nothing in this module has side effects, reads global state or uses
 * randomness.
 */

// ---------------------------------------------------------------------------
// Economy constants (SPEC.md §2)
// ---------------------------------------------------------------------------

export const RTP = 0.98;
export const HOUSE_EDGE = 0.02;

export const STARTING_BALANCE = 10_000;
export const RELOAD_THRESHOLD = 100;
export const RELOAD_AMOUNT = 10_000;
export const MIN_BET = 1;
export const MAX_BET = 100_000;

/** RTP expressed as an integer percentage, used for exact integer formulas. */
const RTP_PERCENT = 98;

// ---------------------------------------------------------------------------
// Number helpers
// ---------------------------------------------------------------------------

function assertInteger(value: number, name: string): void {
  if (!Number.isSafeInteger(value)) {
    throw new RangeError(`${name} must be a safe integer, received ${String(value)}`);
  }
}

function clampNumber(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/**
 * Converts a finite number to an integer count of hundredths, truncating any
 * further digits toward zero. The value is first snapped to 4 decimals so that
 * representation noise (50.29 * 100 = 5028.999…) does not lose a hundredth.
 */
export function toHundredthsTruncated(value: number): number {
  return Math.trunc(Math.round(value * 10_000) / 100);
}

/** Truncates a finite number to 2 decimal places (toward zero). */
export function truncateTo2(value: number): number {
  return toHundredthsTruncated(value) / 100;
}

/**
 * Coins returned for a round: bet × multiplier, floored to 2 decimals.
 * The bet is taken in whole hundredths and the multiplier at 4 decimals
 * (the finest precision any game uses, SPEC.md §3.3), and the product is
 * evaluated in BigInt so large streak multipliers stay exact.
 */
export function calculatePayout(bet: number, multiplier: number): number {
  if (!Number.isFinite(bet) || !Number.isFinite(multiplier) || bet <= 0 || multiplier <= 0) return 0;
  const cents = BigInt(toHundredthsTruncated(bet));
  const scaled = BigInt(Math.round(multiplier * 10_000));
  return Number((cents * scaled) / 10_000n) / 100;
}

/** Formats a coin amount with grouping and exactly 2 decimals, e.g. "10,000.00". */
export function formatCoins(amount: number): string {
  return amount.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

// ---------------------------------------------------------------------------
// Combinatorics & binomial distribution
// ---------------------------------------------------------------------------

/** Binomial coefficient C(n, k). Returns 0 when k is outside [0, n]. */
export function combinations(n: number, k: number): number {
  assertInteger(n, 'n');
  assertInteger(k, 'k');
  if (n < 0) throw new RangeError('n must be >= 0');
  if (k < 0 || k > n) return 0;
  const kk = Math.min(k, n - k);
  let result = 1;
  for (let i = 0; i < kk; i++) {
    // result * (n - i) is always divisible by (i + 1), so this stays exact.
    result = (result * (n - i)) / (i + 1);
  }
  return result;
}

/** Number of ordered selections P(n, k) = n! / (n - k)!. Returns 0 when k is outside [0, n]. */
export function permutations(n: number, k: number): number {
  return Number(permutationsBig(n, k));
}

function permutationsBig(n: number, k: number): bigint {
  assertInteger(n, 'n');
  assertInteger(k, 'k');
  if (n < 0) throw new RangeError('n must be >= 0');
  if (k < 0 || k > n) return 0n;
  let result = 1n;
  for (let i = 0; i < k; i++) {
    result *= BigInt(n - i);
  }
  return result;
}

/** P(X = k) for X ~ Binomial(n, p). */
export function binomialPmf(n: number, k: number, p = 0.5): number {
  if (!(p >= 0 && p <= 1)) throw new RangeError('p must be within [0, 1]');
  const ways = combinations(n, k);
  if (ways === 0) return 0;
  return ways * p ** k * (1 - p) ** (n - k);
}

/** Number of n-flip sequences with at least k hits: Σ_{i=k}^{n} C(n, i). */
function countAtLeast(n: number, k: number): number {
  let count = 0;
  for (let i = Math.max(k, 0); i <= n; i++) {
    count += combinations(n, i);
  }
  return count;
}

/** P(X >= k) for X ~ Binomial(n, 0.5). */
export function binomialTailAtLeast(n: number, k: number): number {
  assertInteger(n, 'n');
  assertInteger(k, 'k');
  if (n < 0) throw new RangeError('n must be >= 0');
  return countAtLeast(n, k) / 2 ** n;
}

// ---------------------------------------------------------------------------
// Betting controls (SPEC.md §2.2–2.3, SECURITY.md §3.2)
// All amounts are handled internally in integer hundredths of a coin.
// ---------------------------------------------------------------------------

/** Largest amount that may be staked on one round for the given balance. */
export function maxBet(balance: number): number {
  if (!Number.isFinite(balance) || balance <= 0) return 0;
  return Math.min(toHundredthsTruncated(balance), MAX_BET * 100) / 100;
}

/**
 * Clamps a requested stake to [MIN_BET, min(balance, MAX_BET)], truncated to
 * 2 decimals. Non-finite input falls back to MIN_BET. Returns 0 when the
 * balance cannot cover even MIN_BET, meaning no round can start.
 */
export function clampBet(amount: number, balance: number): number {
  const upper = maxBet(balance);
  if (upper < MIN_BET) return 0;
  const requested = Number.isFinite(amount) ? truncateTo2(amount) : MIN_BET;
  return clampNumber(requested, MIN_BET, upper);
}

/** "Min" control: the minimum stake, or 0 if the balance cannot cover it. */
export function minBet(balance: number): number {
  return clampBet(MIN_BET, balance);
}

/** "1/2" control: halves the stake, floored to 2 decimals, never below MIN_BET. */
export function halveBet(bet: number, balance: number): number {
  const cents = Number.isFinite(bet) ? toHundredthsTruncated(bet) : 0;
  return clampBet(Math.floor(cents / 2) / 100, balance);
}

/** "2x" control: doubles the stake, capped at the balance and MAX_BET. */
export function doubleBet(bet: number, balance: number): number {
  const cents = Number.isFinite(bet) ? toHundredthsTruncated(bet) : 0;
  return clampBet((cents * 2) / 100, balance);
}

/** Whether the one-tap reload is available (balance below 100.00). */
export function canReload(balance: number): boolean {
  return !Number.isFinite(balance) || balance < RELOAD_THRESHOLD;
}

/** Applies the +10,000.00 reload. Invalid balances reset to the starting balance. */
export function applyReload(balance: number): number {
  if (!Number.isFinite(balance) || balance < 0) return STARTING_BALANCE;
  return (toHundredthsTruncated(balance) + RELOAD_AMOUNT * 100) / 100;
}

// ---------------------------------------------------------------------------
// Coinflip (SPEC.md §3.1)
// ---------------------------------------------------------------------------

export const COINFLIP_CLASSIC_MULTIPLIER = 1.96;
export const COINFLIP_MAX_STREAK = 20;
export const COINFLIP_TARGET_MAX_FLIPS = 20;

/**
 * Continuous-mode multiplier after k consecutive correct flips: 1.96^k,
 * floored to 2 decimals. k must be an integer in [1, 20].
 */
export function calculateCoinflipStreakMultiplier(k: number): number {
  assertInteger(k, 'k');
  if (k < 1 || k > COINFLIP_MAX_STREAK) {
    throw new RangeError(`streak step must be within [1, ${COINFLIP_MAX_STREAK}]`);
  }
  const big = BigInt(k);
  // floor(1.96^k * 100) = floor(196^k * 100 / 100^k), exact in BigInt.
  const cents = (196n ** big * 100n) / 100n ** big;
  return Number(cents) / 100;
}

/** Clamps Target-mode parameters to N ∈ [1, 20] and K ∈ [1, N] (integers). */
export function clampCoinflipTargetParams(
  flips: number,
  minHits: number,
): { flips: number; minHits: number } {
  const n = Number.isFinite(flips) ? clampNumber(Math.round(flips), 1, COINFLIP_TARGET_MAX_FLIPS) : 1;
  const k = Number.isFinite(minHits) ? clampNumber(Math.round(minHits), 1, n) : 1;
  return { flips: n, minHits: k };
}

function assertCoinflipTarget(flips: number, minHits: number): void {
  assertInteger(flips, 'flips');
  assertInteger(minHits, 'minHits');
  if (flips < 1 || flips > COINFLIP_TARGET_MAX_FLIPS) {
    throw new RangeError(`flips must be within [1, ${COINFLIP_TARGET_MAX_FLIPS}]`);
  }
  if (minHits < 1 || minHits > flips) {
    throw new RangeError('minHits must be within [1, flips]');
  }
}

/** Target-mode win probability P(X >= K), X ~ Binomial(N, 0.5). */
export function calculateCoinflipTargetProbability(flips: number, minHits: number): number {
  assertCoinflipTarget(flips, minHits);
  return binomialTailAtLeast(flips, minHits);
}

/**
 * Target-mode multiplier: floor(0.98 / P(X >= K) * 100) / 100.
 * Computed exactly as floor(98 * 2^N / Σ_{i>=K} C(N, i)) / 100.
 */
export function calculateCoinflipTargetMultiplier(flips: number, minHits: number): number {
  assertCoinflipTarget(flips, minHits);
  const winning = countAtLeast(flips, minHits);
  return Math.floor((RTP_PERCENT * 2 ** flips) / winning) / 100;
}

// ---------------------------------------------------------------------------
// Mines (SPEC.md §3.2)
// ---------------------------------------------------------------------------

export const MINES_TILES = 25;
export const MINES_MIN = 1;
export const MINES_MAX = 24;

/** UI clamp for the mine count: integer within [1, 24]. Non-finite input becomes 1. */
export function clampMinesCount(mines: number): number {
  if (!Number.isFinite(mines)) return MINES_MIN;
  return clampNumber(Math.round(mines), MINES_MIN, MINES_MAX);
}

function assertMines(mines: number, reveals: number): void {
  assertInteger(mines, 'mines');
  assertInteger(reveals, 'reveals');
  if (mines < MINES_MIN || mines > MINES_MAX) {
    throw new RangeError(`mines must be within [${MINES_MIN}, ${MINES_MAX}]`);
  }
  if (reveals < 1 || reveals > MINES_TILES - mines) {
    throw new RangeError(`reveals must be within [1, ${MINES_TILES - mines}]`);
  }
}

/** Probability of revealing `reveals` gems in a row on a board with `mines` mines. */
export function calculateMinesProbability(mines: number, reveals: number): number {
  assertMines(mines, reveals);
  const num = permutationsBig(MINES_TILES - mines, reveals);
  const den = permutationsBig(MINES_TILES, reveals);
  return Number(num) / Number(den);
}

/**
 * Mines multiplier after D safe reveals:
 * round(0.98 * Π_{i=0}^{D-1} (25 - i) / (25 - M - i), 2).
 * The product equals P(25, D) / P(25 - M, D) and is evaluated exactly.
 * Half-way cases round up (away from zero).
 */
export function calculateMinesMultiplier(mines: number, reveals: number): number {
  assertMines(mines, reveals);
  const num = permutationsBig(MINES_TILES, reveals) * BigInt(RTP_PERCENT);
  const den = permutationsBig(MINES_TILES - mines, reveals);
  // round(num / den) with half-up, entirely in integers.
  const cents = (2n * num + den) / (2n * den);
  return Number(cents) / 100;
}

// ---------------------------------------------------------------------------
// Dice (SPEC.md §3.3)
// ---------------------------------------------------------------------------

export const DICE_MIN_WIN_CHANCE = 1;
export const DICE_MAX_WIN_CHANCE = 98;

export type DiceDirection = 'under' | 'over';

/**
 * Win chance input rule (SECURITY.md §3.2): truncated to 2 decimals, then
 * clamped to [1.00, 98.00]. Non-finite input falls back to 1.00.
 */
export function clampDiceWinChance(winChance: number): number {
  if (!Number.isFinite(winChance)) return DICE_MIN_WIN_CHANCE;
  return clampNumber(truncateTo2(winChance), DICE_MIN_WIN_CHANCE, DICE_MAX_WIN_CHANCE);
}

function winChanceHundredths(winChance: number): number {
  return toHundredthsTruncated(clampDiceWinChance(winChance));
}

/**
 * Dice multiplier: floor(98.00 / W * 10000) / 10000, with W clamped first.
 * Computed exactly as floor(98_000_000 / (W * 100)) / 10000.
 */
export function calculateDiceMultiplier(winChance: number): number {
  const h = winChanceHundredths(winChance);
  return Math.floor((RTP_PERCENT * 100 * 10_000) / h) / 10_000;
}

/** Threshold T: W for Roll Under, 99.99 - W for Roll Over. */
export function calculateDiceTarget(winChance: number, direction: DiceDirection): number {
  const h = winChanceHundredths(winChance);
  return (direction === 'under' ? h : 9_999 - h) / 100;
}

/** Win test: Outcome < T for Roll Under, Outcome > T for Roll Over. */
export function isDiceWin(outcome: number, winChance: number, direction: DiceDirection): boolean {
  const roll = Math.round(outcome * 100);
  const target = Math.round(calculateDiceTarget(winChance, direction) * 100);
  return direction === 'under' ? roll < target : roll > target;
}

// ---------------------------------------------------------------------------
// Plinko (SPEC.md §3.4)
// ---------------------------------------------------------------------------

export const PLINKO_ROWS = [8, 10, 12, 14, 16] as const;
export type PlinkoRows = (typeof PLINKO_ROWS)[number];
export type PlinkoRisk = 'low' | 'medium' | 'high';
export const PLINKO_RISKS: readonly PlinkoRisk[] = ['low', 'medium', 'high'];

type PlinkoTable = Record<PlinkoRisk, readonly number[]>;

/**
 * Explicit "anchor" tables from SPEC.md §3.4, index 0 to R.
 * The 16-row Low table was recalibrated from ~76.65% to ~98.01% RTP
 * (same 16.0x edges and 0.5x centre) and SPEC.md was updated to match.
 */
export const PLINKO_BASE_TABLES: Readonly<Record<8 | 12 | 16, PlinkoTable>> = {
  8: {
    low: [5.6, 2.1, 1.1, 1.0, 0.5, 1.0, 1.1, 2.1, 5.6],
    medium: [13.0, 3.0, 1.3, 0.7, 0.4, 0.7, 1.3, 3.0, 13.0],
    high: [29.0, 4.0, 1.5, 0.3, 0.2, 0.3, 1.5, 4.0, 29.0],
  },
  12: {
    low: [10.0, 3.0, 1.6, 1.4, 1.1, 1.0, 0.5, 1.0, 1.1, 1.4, 1.6, 3.0, 10.0],
    medium: [33.0, 11.0, 4.0, 2.0, 1.1, 0.6, 0.3, 0.6, 1.1, 2.0, 4.0, 11.0, 33.0],
    high: [170.0, 24.0, 8.1, 2.0, 0.7, 0.2, 0.2, 0.2, 0.7, 2.0, 8.1, 24.0, 170.0],
  },
  16: {
    low: [16.0, 9.0, 2.0, 1.6, 1.4, 1.1, 1.1, 1.0, 0.5, 1.0, 1.1, 1.1, 1.4, 1.6, 2.0, 9.0, 16.0],
    medium: [110.0, 41.0, 10.0, 5.0, 3.0, 1.5, 1.0, 0.5, 0.3, 0.5, 1.0, 1.5, 3.0, 5.0, 10.0, 41.0, 110.0],
    high: [1000.0, 130.0, 26.0, 9.0, 4.0, 2.0, 0.2, 0.2, 0.2, 0.2, 0.2, 2.0, 4.0, 9.0, 26.0, 130.0, 1000.0],
  },
};

/**
 * Exact 10- and 14-row tables as published in SPEC.md §3.4. They are the
 * output of derivePlinkoTable() frozen as literals, so the shipped payouts
 * never depend on floating-point behaviour at load time. A unit test asserts
 * that they still equal the derivation.
 */
export const PLINKO_DERIVED_TABLES: Readonly<Record<10 | 14, PlinkoTable>> = {
  10: {
    low: [7.56, 2.63, 1.49, 1.14, 0.95, 0.51, 0.95, 1.14, 1.49, 2.63, 7.56],
    medium: [20.39, 5.92, 2.31, 1.17, 0.64, 0.34, 0.64, 1.17, 2.31, 5.92, 20.39],
    high: [68.71, 10.48, 3.14, 0.9, 0.26, 0.2, 0.26, 0.9, 3.14, 10.48, 68.71],
  },
  14: {
    low: [12.77, 5.14, 1.91, 1.51, 1.25, 1.1, 0.97, 0.5, 0.97, 1.1, 1.25, 1.51, 1.91, 5.14, 12.77],
    medium: [59.57, 20.53, 6.54, 3.25, 1.75, 1.01, 0.54, 0.3, 0.54, 1.01, 1.75, 3.25, 6.54, 20.53, 59.57],
    high: [415.85, 57.76, 14.69, 4.85, 1.87, 0.44, 0.2, 0.2, 0.2, 0.44, 1.87, 4.85, 14.69, 57.76, 415.85],
  },
};

/** Linear interpolation of ln(multiplier) at normalized position x ∈ [0, 1]. */
function logShapeAt(table: readonly number[], x: number): number {
  const last = table.length - 1;
  const pos = x * last;
  const lo = Math.floor(pos);
  const hi = Math.min(lo + 1, last);
  const t = pos - lo;
  const a = Math.log(table[lo] as number);
  const b = Math.log(table[hi] as number);
  return a + (b - a) * t;
}

/**
 * The SPEC.md §3.4 interpolation method for 10 and 14 rows:
 * Multiplier(i) = round(0.98 * S(i) / (C(R, i) * 0.5^R), 2).
 *
 * The shape vector S is built from the neighbouring anchor tables (R-2 and
 * R+2): the weight w(i) is the geometric mean of both neighbours'
 * multipliers, interpolated at the same normalized position i / R, and
 * S(i) = P(i) * w(i) / Σ_j P(j) * w(j). That makes the pre-rounding RTP
 * exactly 98% and keeps the volatility profile between the two neighbours.
 */
export function derivePlinkoTable(rows: 10 | 14, risk: PlinkoRisk): number[] {
  const below = PLINKO_BASE_TABLES[(rows - 2) as 8 | 12][risk];
  const above = PLINKO_BASE_TABLES[(rows + 2) as 12 | 16][risk];
  const weights: number[] = [];
  for (let i = 0; i <= rows; i++) {
    const x = i / rows;
    weights.push(Math.exp((logShapeAt(below, x) + logShapeAt(above, x)) / 2));
  }
  let norm = 0;
  for (let i = 0; i <= rows; i++) {
    norm += binomialPmf(rows, i) * (weights[i] as number);
  }
  return weights.map((w) => Math.round((RTP * w * 100) / norm) / 100);
}

const PLINKO_TABLES: Readonly<Record<PlinkoRows, PlinkoTable>> = {
  8: PLINKO_BASE_TABLES[8],
  10: PLINKO_DERIVED_TABLES[10],
  12: PLINKO_BASE_TABLES[12],
  14: PLINKO_DERIVED_TABLES[14],
  16: PLINKO_BASE_TABLES[16],
};

/**
 * Row input rule (SECURITY.md §3.2): restored to [8, 16], then snapped to the
 * nearest supported even row count (ties round up). Non-finite input becomes 8.
 */
export function clampPlinkoRows(rows: number): PlinkoRows {
  if (!Number.isFinite(rows)) return 8;
  const bounded = clampNumber(rows, 8, 16);
  return (Math.round(bounded / 2) * 2) as PlinkoRows;
}

/** Bucket multipliers for the given rows and risk, index 0 to R. */
export function getPlinkoMultipliers(rows: number, risk: PlinkoRisk): readonly number[] {
  return PLINKO_TABLES[clampPlinkoRows(rows)][risk];
}

/** Multiplier for landing in bucket `index` (0 to R). */
export function getPlinkoMultiplier(rows: number, risk: PlinkoRisk, index: number): number {
  const table = getPlinkoMultipliers(rows, risk);
  const value = table[index];
  if (!Number.isInteger(index) || value === undefined) {
    throw new RangeError(`bucket index must be within [0, ${table.length - 1}]`);
  }
  return value;
}

/** Expected return Σ P(i) * Multiplier(i) of a Plinko table. */
export function calculatePlinkoRtp(rows: number, risk: PlinkoRisk): number {
  const r = clampPlinkoRows(rows);
  return getPlinkoMultipliers(r, risk).reduce((sum, m, i) => sum + binomialPmf(r, i) * m, 0);
}
