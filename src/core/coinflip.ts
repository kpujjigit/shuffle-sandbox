/**
 * Pure Coinflip round logic (SPEC.md §3.1).
 *
 * Every round draws all of its bytes from one nonce before anything is shown,
 * so the animation only ever plays back a result that already exists
 * (CLAUDE.md §3, "Provably Fair Integrity"). Byte i decides flip i using the
 * ARCHITECTURE.md §3 rule: byte < 128 is Heads (0), otherwise Tails (1).
 *
 *   Classic: 1 byte, one flip.
 *   Streak:  20 bytes, step k (1-based) is decided by byte k - 1.
 *   Target:  N bytes, one per flip.
 */
import {
  COINFLIP_CLASSIC_MULTIPLIER,
  COINFLIP_MAX_STREAK,
  calculateCoinflipStreakMultiplier,
  calculateCoinflipTargetMultiplier,
  calculateCoinflipTargetProbability,
} from './math';
import { coinflipFromBytes, type CoinSide } from './rng';

export type CoinflipMode = 'classic' | 'streak' | 'target';
export const COINFLIP_MODES: readonly CoinflipMode[] = ['classic', 'streak', 'target'];

export const HEADS: CoinSide = 0;
export const TAILS: CoinSide = 1;

export function coinSideLabel(side: CoinSide): 'Heads' | 'Tails' {
  return side === HEADS ? 'Heads' : 'Tails';
}

/** Bytes a round needs: 1 for Classic, 20 for Streak, N for Target. */
export function coinflipBytesNeeded(mode: CoinflipMode, flips = 1): number {
  if (mode === 'classic') return 1;
  if (mode === 'streak') return COINFLIP_MAX_STREAK;
  if (!Number.isInteger(flips) || flips < 1 || flips > COINFLIP_MAX_STREAK) {
    throw new RangeError(`flips must be within [1, ${COINFLIP_MAX_STREAK}]`);
  }
  return flips;
}

/** The first `count` flips of a byte stream. */
export function coinSidesFromBytes(bytes: Uint8Array, count: number): CoinSide[] {
  const sides: CoinSide[] = [];
  for (let i = 0; i < count; i++) sides.push(coinflipFromBytes(bytes, i));
  return sides;
}

// ---------------------------------------------------------------------------
// Classic
// ---------------------------------------------------------------------------

export interface ClassicFlipResult {
  outcome: CoinSide;
  win: boolean;
  /** Multiplier applied to the stake: 1.96 on a win, 0 on a loss. */
  multiplier: number;
}

export function resolveClassicFlip(pick: CoinSide, bytes: Uint8Array): ClassicFlipResult {
  const outcome = coinflipFromBytes(bytes, 0);
  const win = outcome === pick;
  return { outcome, win, multiplier: win ? COINFLIP_CLASSIC_MULTIPLIER : 0 };
}

// ---------------------------------------------------------------------------
// Streak (continuous mode)
// ---------------------------------------------------------------------------

export type StreakStatus = 'active' | 'lost' | 'complete';

export interface StreakState {
  /** All 20 pre-drawn flips. Only the first `step` (plus a losing one) are ever shown. */
  readonly sides: readonly CoinSide[];
  readonly picks: readonly CoinSide[];
  /** Correct flips so far. */
  readonly step: number;
  readonly status: StreakStatus;
}

export function startStreak(bytes: Uint8Array): StreakState {
  return {
    sides: coinSidesFromBytes(bytes, COINFLIP_MAX_STREAK),
    picks: [],
    step: 0,
    status: 'active',
  };
}

/** Plays the next flip. A wrong pick ends the round; the 20th correct pick completes it. */
export function advanceStreak(state: StreakState, pick: CoinSide): StreakState {
  if (state.status !== 'active') throw new Error('streak round is already over');
  const outcome = state.sides[state.step] as CoinSide;
  const picks = [...state.picks, pick];
  if (outcome !== pick) return { ...state, picks, status: 'lost' };
  const step = state.step + 1;
  return { ...state, picks, step, status: step === COINFLIP_MAX_STREAK ? 'complete' : 'active' };
}

/** The flips revealed so far (the losing flip included). */
export function revealedStreakSides(state: StreakState): CoinSide[] {
  return state.sides.slice(0, state.picks.length);
}

/** Collect is allowed after at least one correct flip, while the round is still live. */
export function canCollectStreak(state: StreakState): boolean {
  return state.status === 'active' && state.step >= 1;
}

/** Multiplier the stake would return right now: 1.96^step, or 0 once lost or before step 1. */
export function streakMultiplier(state: StreakState): number {
  if (state.status === 'lost' || state.step === 0) return 0;
  return calculateCoinflipStreakMultiplier(state.step);
}

/** Multiplier the next correct flip would reach, or null at the cap. */
export function nextStreakMultiplier(state: StreakState): number | null {
  if (state.step >= COINFLIP_MAX_STREAK) return null;
  return calculateCoinflipStreakMultiplier(state.step + 1);
}

// ---------------------------------------------------------------------------
// Target
// ---------------------------------------------------------------------------

export interface TargetFlipResult {
  outcomes: CoinSide[];
  hits: number;
  win: boolean;
  /** Multiplier applied to the stake: the target multiplier on a win, 0 on a loss. */
  multiplier: number;
}

export interface TargetOdds {
  probability: number;
  multiplier: number;
}

export function coinflipTargetOdds(flips: number, minHits: number): TargetOdds {
  return {
    probability: calculateCoinflipTargetProbability(flips, minHits),
    multiplier: calculateCoinflipTargetMultiplier(flips, minHits),
  };
}

export function resolveTargetFlips(
  pick: CoinSide,
  flips: number,
  minHits: number,
  bytes: Uint8Array,
): TargetFlipResult {
  const { multiplier } = coinflipTargetOdds(flips, minHits);
  const outcomes = coinSidesFromBytes(bytes, flips);
  const hits = outcomes.filter((side) => side === pick).length;
  const win = hits >= minHits;
  return { outcomes, hits, win, multiplier: win ? multiplier : 0 };
}
