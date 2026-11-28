import { useCallback, useRef, useState } from 'react';
import {
  HEADS,
  TAILS,
  advanceStreak,
  canCollectStreak,
  coinSideLabel,
  coinflipBytesNeeded,
  coinflipTargetOdds,
  nextStreakMultiplier,
  resolveClassicFlip,
  resolveTargetFlips,
  revealedStreakSides,
  startStreak,
  streakMultiplier,
  type CoinflipMode,
  type StreakState,
} from '../../core/coinflip';
import {
  COINFLIP_CLASSIC_MULTIPLIER,
  COINFLIP_MAX_STREAK,
  calculatePayout,
  clampCoinflipTargetParams,
  doubleBet,
  formatCoins,
  halveBet,
} from '../../core/math';
import { generateBytes, type CoinSide } from '../../core/rng';
import { delay, prefersReducedMotion } from '../../hooks/delay';
import { useHotkeys } from '../../hooks/useHotkeys';
import { useSandbox, useStore } from '../../hooks/useSandboxStore';
import type { RoundTicket } from '../../store/sandboxStore';
import { BetControls } from '../layout/BetControls';
import { ActionButton, GameLayout, HotkeyHint } from '../layout/GameLayout';
import { Segmented } from '../ui/Segmented';

const FLIP_MS = 450;
const TARGET_STAGGER_MS = 60;

interface GameProps {
  amount: number;
  onAmountChange: (amount: number) => void;
}

interface Banner {
  tone: 'win' | 'loss' | 'info';
  text: string;
}

const MODE_OPTIONS = [
  { value: 'classic', label: 'Classic' },
  { value: 'streak', label: 'Streak' },
  { value: 'target', label: 'Target' },
] as const;

const SIDE_OPTIONS = [
  { value: 'heads', label: 'Heads (A)' },
  { value: 'tails', label: 'Tails (D)' },
] as const;

const fmtX = (m: number) => `${m.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}×`;

function Coin({ rotation, duration, compact }: { rotation: number; duration: number; compact: boolean }) {
  return (
    <div className={`coin-stage ${compact ? 'coin-compact' : ''}`} aria-hidden="true">
      <div className="coin-3d" style={{ transform: `rotateY(${rotation}deg)`, transitionDuration: `${duration}ms` }}>
        <div className="coin-face coin-heads">H</div>
        <div className="coin-face coin-tails">T</div>
      </div>
      <div className="coin-shadow" style={{ animationDuration: `${duration}ms` }} key={rotation} />
    </div>
  );
}

function MiniCoin({ side, hit, dim }: { side: CoinSide; hit: boolean; dim?: boolean }) {
  return (
    <span
      className={`mini-coin numeric-display ${hit ? 'border-accent-primary text-accent-primary' : 'border-border-subtle text-text-muted'} ${dim ? 'opacity-40' : ''}`}
    >
      {side === HEADS ? 'H' : 'T'}
    </span>
  );
}

/** Coinflip (SPEC.md §3.1): Classic, Streak (continuous) and Target modes with desktop hotkeys. */
export function CoinflipGame({ amount, onAmountChange }: GameProps) {
  const store = useStore();
  const { sandbox, roundActive, serverSeedHash } = useSandbox();

  const [mode, setMode] = useState<CoinflipMode>('classic');
  const [pick, setPick] = useState<CoinSide>(HEADS);
  const [flips, setFlips] = useState(10);
  const [minHits, setMinHits] = useState(5);
  const [busy, setBusy] = useState(false);
  const [rotation, setRotation] = useState(0);
  const [streak, setStreak] = useState<StreakState | null>(null);
  const [targetOutcomes, setTargetOutcomes] = useState<CoinSide[]>([]);
  const [targetShown, setTargetShown] = useState(0);
  const [banner, setBanner] = useState<Banner | null>(null);
  const ticketRef = useRef<RoundTicket | null>(null);
  const busyRef = useRef(false);

  const flipMs = prefersReducedMotion() ? 0 : FLIP_MS;
  const streakLive = streak !== null && streak.status === 'active' && ticketRef.current !== null;
  const locked = busy || roundActive;

  const spinTo = useCallback((side: CoinSide) => {
    setRotation((prev) => {
      const base = prev + 1440;
      const mod = ((base % 360) + 360) % 360;
      const target = side === HEADS ? 0 : 180;
      return base + ((target - mod + 360) % 360);
    });
  }, []);

  /** Starts a round: stake + nonce are committed, then every byte is drawn before any animation. */
  const openRound = async (byteCount: number): Promise<{ ticket: RoundTicket; bytes: Uint8Array } | null> => {
    const ticket = store.beginRound('coinflip', amount);
    if (!ticket) {
      setBanner({ tone: 'info', text: serverSeedHash ? 'Not enough Coins for that amount.' : 'Preparing seeds…' });
      return null;
    }
    try {
      const bytes = await generateBytes(ticket.serverSeed, ticket.clientSeed, ticket.nonce, byteCount);
      return { ticket, bytes };
    } catch {
      store.cancelRound(ticket);
      setBanner({ tone: 'info', text: 'Could not generate this round. Your Coins were returned.' });
      return null;
    }
  };

  const run = async (task: () => Promise<void>) => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    try {
      await task();
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  const settleBanner = (win: boolean, payout: number, label: string) =>
    setBanner(win ? { tone: 'win', text: `${label} · won ${formatCoins(payout)} Coins` } : { tone: 'loss', text: `${label} · no return` });

  const playClassic = () =>
    run(async () => {
      setBanner(null);
      const round = await openRound(coinflipBytesNeeded('classic'));
      if (!round) return;
      const result = resolveClassicFlip(pick, round.bytes);
      spinTo(result.outcome);
      await delay(flipMs);
      const record = store.settleRound(round.ticket, {
        win: result.win,
        multiplier: result.multiplier,
        params: { mode: 'classic', pick },
        outcome: [result.outcome],
      });
      settleBanner(result.win, record.payout, coinSideLabel(result.outcome));
    });

  const settleStreak = (state: StreakState) => {
    const ticket = ticketRef.current;
    if (!ticket) return;
    ticketRef.current = null;
    const multiplier = streakMultiplier(state);
    const record = store.settleRound(ticket, {
      win: multiplier > 0,
      multiplier,
      params: { mode: 'streak', steps: state.step },
      outcome: revealedStreakSides(state),
    });
    if (state.status === 'lost') {
      setBanner({ tone: 'loss', text: `${coinSideLabel(state.sides[state.step] as CoinSide)} · streak ended at ${state.step}` });
    } else {
      setBanner({ tone: 'win', text: `Collected ${fmtX(multiplier)} · ${formatCoins(record.payout)} Coins` });
    }
  };

  const flipStreak = () =>
    run(async () => {
      let state = streak;
      if (!streakLive || !state) {
        setBanner(null);
        const round = await openRound(coinflipBytesNeeded('streak'));
        if (!round) return;
        ticketRef.current = round.ticket;
        state = startStreak(round.bytes);
        setStreak(state);
      }
      const next = advanceStreak(state, pick);
      spinTo(next.sides[state.step] as CoinSide);
      await delay(flipMs);
      setStreak(next);
      if (next.status !== 'active') settleStreak(next);
      else setBanner({ tone: 'info', text: `${coinSideLabel(next.sides[next.step - 1] as CoinSide)} · step ${next.step} of ${COINFLIP_MAX_STREAK}` });
    });

  const collectStreak = () => {
    if (busyRef.current || !streak || !canCollectStreak(streak)) return;
    settleStreak(streak);
    setStreak({ ...streak, status: 'complete' });
  };

  const playTarget = () =>
    run(async () => {
      setBanner(null);
      setTargetOutcomes([]);
      setTargetShown(0);
      const round = await openRound(coinflipBytesNeeded('target', flips));
      if (!round) return;
      const result = resolveTargetFlips(pick, flips, minHits, round.bytes);
      setTargetOutcomes(result.outcomes);
      const stagger = prefersReducedMotion() ? 0 : TARGET_STAGGER_MS;
      for (let i = 1; i <= result.outcomes.length; i++) {
        setTargetShown(i);
        if (stagger) await delay(stagger);
      }
      await delay(flipMs);
      const record = store.settleRound(round.ticket, {
        win: result.win,
        multiplier: result.multiplier,
        params: { mode: 'target', pick, flips, minHits },
        outcome: result.outcomes,
      });
      settleBanner(result.win, record.payout, `${result.hits} of ${flips} hits`);
    });

  const primary = () => {
    if (mode === 'classic') void playClassic();
    else if (mode === 'target') void playTarget();
    else if (streak && canCollectStreak(streak)) collectStreak();
    else void flipStreak();
  };

  const changeMode = (m: CoinflipMode) => {
    if (locked) return;
    setMode(m);
    setBanner(null);
    setStreak(null);
    setTargetOutcomes([]);
  };

  const setTarget = (n: number, k: number) => {
    const p = clampCoinflipTargetParams(n, k);
    setFlips(p.flips);
    setMinHits(p.minHits);
  };

  useHotkeys({
    Space: primary,
    Enter: () => {
      if (mode === 'streak' && streakLive) void flipStreak();
    },
    KeyA: () => setPick(HEADS),
    KeyD: () => setPick(TAILS),
    KeyW: () => !locked && onAmountChange(doubleBet(amount, sandbox.balance)),
    KeyS: () => !locked && onAmountChange(halveBet(amount, sandbox.balance)),
  });

  // ---- derived display values ----
  const odds = coinflipTargetOdds(flips, minHits);
  let headline: number;
  let caption: string;
  if (mode === 'classic') {
    headline = COINFLIP_CLASSIC_MULTIPLIER;
    caption = 'Pick a side. 50% chance.';
  } else if (mode === 'target') {
    headline = odds.multiplier;
    caption = `At least ${minHits} of ${flips} on ${coinSideLabel(pick)} · ${(odds.probability * 100).toFixed(2)}% chance${
      odds.multiplier < 1 ? ' · returns less than the amount' : ''
    }`;
  } else if (streak && streak.step > 0 && streak.status !== 'lost') {
    headline = streakMultiplier(streak);
    const nxt = streak.status === 'active' ? nextStreakMultiplier(streak) : null;
    caption = nxt ? `Next correct flip: ${fmtX(nxt)}` : `Step ${streak.step} of ${COINFLIP_MAX_STREAK}`;
  } else {
    headline = COINFLIP_CLASSIC_MULTIPLIER;
    caption = `Chain up to ${COINFLIP_MAX_STREAK} flips. Collect any time.`;
  }

  const stage = (
    <div className="flex w-full max-w-md flex-col items-center gap-3">
      <div className="text-center">
        <div className="numeric-display text-[28px] font-extrabold leading-none text-accent-secondary">{fmtX(headline)}</div>
        <p className="mt-1 text-xs text-text-secondary">{caption}</p>
      </div>
      {(mode !== 'target' || targetOutcomes.length === 0) && (
        <Coin rotation={rotation} duration={flipMs} compact={mode === 'target'} />
      )}
      {mode === 'streak' && (
        <div className="flex flex-wrap justify-center gap-1" aria-label="Streak progress">
          {Array.from({ length: COINFLIP_MAX_STREAK }, (_, i) => {
            const revealed = streak ? revealedStreakSides(streak) : [];
            const side = revealed[i];
            const lostHere = streak?.status === 'lost' && i === streak.step;
            return (
              <span
                key={i}
                className={`h-2 w-2 rounded-full ${
                  side === undefined ? 'bg-control' : lostHere ? 'bg-danger' : 'bg-accent-primary'
                }`}
              />
            );
          })}
        </div>
      )}
      {mode === 'target' && targetOutcomes.length > 0 && (
        <div className="flex max-w-xs flex-wrap justify-center gap-1.5" aria-label="Flips">
          {targetOutcomes.slice(0, targetShown).map((s, i) => (
            <MiniCoin key={i} side={s} hit={s === pick} />
          ))}
        </div>
      )}
      <p
        role="status"
        className={`min-h-5 text-sm font-semibold ${
          banner?.tone === 'win' ? 'text-accent-primary' : banner?.tone === 'loss' ? 'text-danger' : 'text-text-secondary'
        }`}
      >
        {banner?.text ?? ''}
      </p>
    </div>
  );

  const pickValue = pick === HEADS ? 'heads' : 'tails';
  const collectPayout = streak && canCollectStreak(streak) ? calculatePayout(ticketRef.current?.bet ?? amount, streakMultiplier(streak)) : 0;

  const dock = (
    <>
      <Segmented label="Mode" value={mode} options={MODE_OPTIONS} onChange={changeMode} disabled={locked} />
      {mode === 'target' && (
        <div className="flex gap-2 text-xs">
          <Stepper label="Flips" value={flips} min={1} max={20} disabled={locked} onChange={(n) => setTarget(n, minHits)} />
          <Stepper label="At least" value={minHits} min={1} max={flips} disabled={locked} onChange={(k) => setTarget(flips, k)} />
        </div>
      )}
      <Segmented
        label="Side"
        tone="primary"
        value={pickValue}
        options={SIDE_OPTIONS}
        onChange={(v) => setPick(v === 'heads' ? HEADS : TAILS)}
        disabled={busy || (mode !== 'streak' && locked)}
      />
      <BetControls amount={amount} onChange={onAmountChange} disabled={locked} />
      {mode === 'streak' && streakLive && streak && streak.step > 0 ? (
        <div className="flex gap-2">
          <ActionButton tone="neutral" className="basis-2/5" disabled={busy} onClick={() => void flipStreak()}>
            Flip again
            <span className="numeric-display text-[10px] font-normal text-text-secondary">
              {nextStreakMultiplier(streak) ? fmtX(nextStreakMultiplier(streak) as number) : ''}
            </span>
          </ActionButton>
          <ActionButton className="basis-3/5" disabled={busy} onClick={collectStreak}>
            Collect
            <span className="numeric-display text-[10px] font-normal">{formatCoins(collectPayout)} Coins</span>
          </ActionButton>
        </div>
      ) : (
        <ActionButton disabled={busy || (roundActive && !streakLive)} onClick={primary}>
          {mode === 'streak' && streakLive ? 'Flip' : 'Flip coin'}
        </ActionButton>
      )}
      <HotkeyHint>
        Space {mode === 'streak' ? 'flip / collect' : 'flip'} · {mode === 'streak' ? 'Enter flip again · ' : ''}A heads · D tails · W double · S halve
      </HotkeyHint>
    </>
  );

  return <GameLayout stage={stage} dock={dock} />;
}

function Stepper({
  label,
  value,
  min,
  max,
  disabled,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  disabled?: boolean;
  onChange: (n: number) => void;
}) {
  const btn = 'min-h-11 min-w-11 rounded-lg text-base font-semibold text-text-secondary disabled:opacity-40';
  return (
    <div className="flex flex-1 items-center justify-between rounded-xl bg-control px-1">
      <button type="button" className={btn} disabled={disabled || value <= min} onClick={() => onChange(value - 1)} aria-label={`Fewer ${label}`}>
        −
      </button>
      <div className="text-center">
        <div className="text-[10px] text-text-muted">{label}</div>
        <div className="numeric-display text-sm font-medium">{value}</div>
      </div>
      <button type="button" className={btn} disabled={disabled || value >= max} onClick={() => onChange(value + 1)} aria-label={`More ${label}`}>
        +
      </button>
    </div>
  );
}
