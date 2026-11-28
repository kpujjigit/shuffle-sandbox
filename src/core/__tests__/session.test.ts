import { describe, expect, it } from 'vitest';
import { SESSION_SERIES_MAX, createSessionStats, formatStreak, recordRound, sparklinePoints } from '../session';

describe('session stats', () => {
  it('starts empty', () => {
    expect(createSessionStats()).toEqual({ rounds: 0, wins: 0, losses: 0, netProfit: 0, streak: 0, series: [0] });
  });

  it('tracks net profit, wins, losses and signed streaks', () => {
    let s = createSessionStats();
    s = recordRound(s, 10, 19.6, true);
    s = recordRound(s, 10, 19.6, true);
    expect(s.streak).toBe(2);
    expect(s.netProfit).toBe(19.2);
    s = recordRound(s, 0.1, 0, false);
    expect(s.streak).toBe(-1);
    s = recordRound(s, 0.2, 0, false);
    expect(s.streak).toBe(-2);
    s = recordRound(s, 5, 5, true);
    expect(s.streak).toBe(1);
    expect(s).toMatchObject({ rounds: 5, wins: 3, losses: 2, netProfit: 18.9 });
    expect(s.series).toEqual([0, 9.6, 19.2, 19.1, 18.9, 18.9]);
  });

  it('caps the sparkline series', () => {
    let s = createSessionStats();
    for (let i = 0; i < SESSION_SERIES_MAX + 10; i++) s = recordRound(s, 1, 2, true);
    expect(s.series).toHaveLength(SESSION_SERIES_MAX);
    expect(s.series.at(-1)).toBe(SESSION_SERIES_MAX + 10);
  });

  it('formats streaks', () => {
    expect(formatStreak(0)).toBe('—');
    expect(formatStreak(1)).toBe('+1 Win');
    expect(formatStreak(4)).toBe('+4 Wins');
    expect(formatStreak(-1)).toBe('-1 Loss');
    expect(formatStreak(-2)).toBe('-2 Losses');
  });

  it('builds sparkline points', () => {
    expect(sparklinePoints([], 100, 20)).toBe('');
    expect(sparklinePoints([5], 100, 20)).toBe('0,10');
    expect(sparklinePoints([1, 1], 100, 20)).toBe('0,10 100,10');
    expect(sparklinePoints([0, 10, 5], 100, 20)).toBe('0,20 50,0 100,10');
  });
});
