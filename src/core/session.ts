/**
 * Session metrics (SPEC.md §2.4): Net P&L, win/loss streak and the profit
 * sparkline series. Pure functions over an immutable stats object. Amounts
 * are kept in integer hundredths internally so long sessions never drift.
 */
import { toHundredthsTruncated } from './math';

/** Points kept for the sparkline, including the starting 0. */
export const SESSION_SERIES_MAX = 100;

export interface SessionStats {
  readonly rounds: number;
  readonly wins: number;
  readonly losses: number;
  /** Cumulative profit in coins (payouts minus stakes). Reloads are not profit. */
  readonly netProfit: number;
  /** +n for n wins in a row, -n for n losses in a row, 0 before the first round. */
  readonly streak: number;
  /** Cumulative profit after each round, oldest first, starting at 0. */
  readonly series: readonly number[];
}

export function createSessionStats(): SessionStats {
  return { rounds: 0, wins: 0, losses: 0, netProfit: 0, streak: 0, series: [0] };
}

/** Records one settled round. `win` is the game's verdict, not payout > stake. */
export function recordRound(stats: SessionStats, bet: number, payout: number, win: boolean): SessionStats {
  const profitCents = toHundredthsTruncated(payout) - toHundredthsTruncated(bet);
  const netProfit = (toHundredthsTruncated(stats.netProfit) + profitCents) / 100;
  const streak = win ? Math.max(stats.streak, 0) + 1 : Math.min(stats.streak, 0) - 1;
  const series = [...stats.series, netProfit].slice(-SESSION_SERIES_MAX);
  return {
    rounds: stats.rounds + 1,
    wins: stats.wins + (win ? 1 : 0),
    losses: stats.losses + (win ? 0 : 1),
    netProfit,
    streak,
    series,
  };
}

/** "+4 Wins", "-2 Losses", "+1 Win", or "—" before any round. */
export function formatStreak(streak: number): string {
  if (streak === 0) return '—';
  const n = Math.abs(streak);
  return streak > 0 ? `+${n} ${n === 1 ? 'Win' : 'Wins'}` : `-${n} ${n === 1 ? 'Loss' : 'Losses'}`;
}

/**
 * SVG polyline points for the sparkline, scaled into a width × height box.
 * A flat series draws a centred horizontal line.
 */
export function sparklinePoints(series: readonly number[], width: number, height: number): string {
  if (series.length === 0) return '';
  const min = Math.min(...series);
  const max = Math.max(...series);
  const span = max - min;
  const stepX = series.length > 1 ? width / (series.length - 1) : 0;
  return series
    .map((value, i) => {
      const y = span === 0 ? height / 2 : height - ((value - min) / span) * height;
      return `${round1(i * stepX)},${round1(y)}`;
    })
    .join(' ');
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}
