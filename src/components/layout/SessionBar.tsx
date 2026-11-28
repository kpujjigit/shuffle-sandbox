import { formatCoins } from '../../core/math';
import { formatStreak, sparklinePoints } from '../../core/session';
import { useSandbox } from '../../hooks/useSandboxStore';

const W = 96;
const H = 20;

/** Net P&L, streak and the profit sparkline for this session (SPEC.md §2.4). */
export function SessionBar() {
  const { session } = useSandbox();
  const up = session.netProfit >= 0;
  const pnlClass = session.netProfit === 0 ? 'text-text-secondary' : up ? 'text-accent-primary' : 'text-danger';
  const streakClass = session.streak > 0 ? 'text-accent-secondary' : session.streak < 0 ? 'text-danger' : 'text-text-muted';

  return (
    <section aria-label="Session" className="flex h-8 shrink-0 items-center gap-4 px-4 text-[10px] text-text-muted">
      <span>
        Net{' '}
        <span className={`numeric-display text-xs font-medium ${pnlClass}`}>
          {up ? '+' : '−'}
          {formatCoins(Math.abs(session.netProfit))}
        </span>
      </span>
      <span>
        Streak <span className={`numeric-display text-xs font-medium ${streakClass}`}>{formatStreak(session.streak)}</span>
      </span>
      <svg
        className="ml-auto"
        width={W}
        height={H}
        viewBox={`-1 -1 ${W + 2} ${H + 2}`}
        role="img"
        aria-label={`Profit over the last ${session.series.length - 1} rounds`}
      >
        <polyline
          points={sparklinePoints(session.series, W, H)}
          fill="none"
          stroke={up ? 'var(--color-accent-primary)' : 'var(--color-danger)'}
          strokeWidth={1.5}
          strokeLinejoin="round"
        />
      </svg>
    </section>
  );
}
