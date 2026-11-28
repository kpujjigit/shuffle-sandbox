/**
 * Pure Dice round logic (SPEC.md §3.3).
 *
 * The roll comes from the first 4 bytes of the round's HMAC stream
 * (docs/ARCHITECTURE.md §3): floor(UInt32 / 2^32 * 10000) / 100.
 * All threshold maths runs in integer hundredths.
 */
import {
  DICE_MAX_WIN_CHANCE,
  DICE_MIN_WIN_CHANCE,
  calculateDiceMultiplier,
  calculateDiceTarget,
  clampDiceWinChance,
  isDiceWin,
  toHundredthsTruncated,
  type DiceDirection,
} from './math';
import { diceRollFromBytes } from './rng';

export const DICE_BYTES = 4;
/** Highest possible roll, in hundredths (99.99). */
const MAX_ROLL_HUNDREDTHS = 9_999;

export interface DiceOdds {
  winChance: number;
  target: number;
  multiplier: number;
}

/** Everything the UI shows for a given win chance and direction. */
export function diceOdds(winChance: number, direction: DiceDirection): DiceOdds {
  const w = clampDiceWinChance(winChance);
  return {
    winChance: w,
    target: calculateDiceTarget(w, direction),
    multiplier: calculateDiceMultiplier(w),
  };
}

/**
 * Win chance for a slider target T: W = T for Roll Under, W = 99.99 - T for
 * Roll Over, then clamped to [1.00, 98.00].
 */
export function diceWinChanceFromTarget(target: number, direction: DiceDirection): number {
  if (!Number.isFinite(target)) return DICE_MIN_WIN_CHANCE;
  const t = toHundredthsTruncated(target);
  const h = direction === 'under' ? t : MAX_ROLL_HUNDREDTHS - t;
  return clampDiceWinChance(h / 100);
}

/**
 * Win chance that gives (at least) the requested multiplier:
 * W = floor(98 / M, 2 decimals), clamped. Non-positive input gives the maximum chance.
 */
export function diceWinChanceFromMultiplier(multiplier: number): number {
  if (!Number.isFinite(multiplier) || multiplier <= 0) return DICE_MAX_WIN_CHANCE;
  const scaled = Math.round(multiplier * 10_000);
  if (scaled <= 0) return DICE_MAX_WIN_CHANCE;
  return clampDiceWinChance(Math.floor(98_000_000 / scaled) / 100);
}

/** Flipping direction keeps the same win chance and so the same multiplier. */
export function toggleDiceDirection(direction: DiceDirection): DiceDirection {
  return direction === 'under' ? 'over' : 'under';
}

export interface DiceRoundResult extends DiceOdds {
  roll: number;
  direction: DiceDirection;
  win: boolean;
  /** Multiplier applied to the stake: the odds multiplier on a win, 0 on a loss. */
  appliedMultiplier: number;
}

export function resolveDiceRound(
  bytes: Uint8Array,
  winChance: number,
  direction: DiceDirection,
): DiceRoundResult {
  const odds = diceOdds(winChance, direction);
  const roll = diceRollFromBytes(bytes, 0);
  const win = isDiceWin(roll, odds.winChance, direction);
  return { ...odds, roll, direction, win, appliedMultiplier: win ? odds.multiplier : 0 };
}

/** Formats a roll or target as "00.00" to "99.99". */
export function formatDiceValue(value: number): string {
  return value.toFixed(2).padStart(5, '0');
}
