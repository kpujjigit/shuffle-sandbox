import { useEffect, useRef, useState } from 'react';
import {
  DICE_BYTES,
  diceOdds,
  diceWinChanceFromMultiplier,
  diceWinChanceFromTarget,
  formatDiceValue,
  resolveDiceRound,
  toggleDiceDirection,
  type DiceRoundResult,
} from '../../core/dice';
import { calculatePayout, clampDiceWinChance, doubleBet, formatCoins, halveBet, type DiceDirection } from '../../core/math';
import { generateBytes } from '../../core/rng';
import { delay, prefersReducedMotion } from '../../hooks/delay';
import { useHaptics } from '../../hooks/useHaptics';
import { useHotkeys } from '../../hooks/useHotkeys';
import { useSound } from '../../hooks/useSound';
import { useSandbox, useStore } from '../../hooks/useSandboxStore';
import { BetControls } from '../layout/BetControls';
import { ActionButton, GameLayout, HotkeyHint } from '../layout/GameLayout';
import { SwapIcon } from '../ui/Icons';

const GLIDE_MS = 150;
const fmt4 = (m: number) => m.toFixed(4);

interface GameProps {
  amount: number;
  onAmountChange: (amount: number) => void;
}

/** Text field that edits a number and commits on blur or Enter. */
function NumberField({
  label,
  value,
  suffix,
  disabled,
  onCommit,
}: {
  label: string;
  value: string;
  suffix: string;
  disabled?: boolean;
  onCommit: (raw: string) => void;
}) {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  return (
    <label className="flex-1">
      <span className="mb-1 block text-[10px] text-text-muted">{label}</span>
      <span className="flex min-h-11 items-center rounded-xl border border-border-subtle bg-control px-3 focus-within:border-accent-primary">
        <input
          value={draft}
          disabled={disabled}
          inputMode="decimal"
          aria-label={label}
          onChange={(e) => setDraft(e.target.value.replace(/[^0-9.]/g, ''))}
          onBlur={() => onCommit(draft)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') e.currentTarget.blur();
          }}
          className="numeric-display w-full min-w-0 bg-transparent text-xs font-medium outline-none disabled:opacity-50"
        />
        <span className="text-xs text-text-muted">{suffix}</span>
      </span>
    </label>
  );
}

/** Dice (SPEC.md §3.3): target slider, Roll Over / Under toggle, live odds and one-tap roll. */
export function DiceGame({ amount, onAmountChange }: GameProps) {
  const store = useStore();
  const { sandbox, roundActive, serverSeedHash } = useSandbox();
  const [winChance, setWinChance] = useState(50);
  const [direction, setDirection] = useState<DiceDirection>('under');
  const [last, setLast] = useState<DiceRoundResult | null>(null);
  const [lastPayout, setLastPayout] = useState(0);
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const haptic = useHaptics();
  const sound = useSound();

  const odds = diceOdds(winChance, direction);
  const locked = busy || roundActive;
  const sliderMin = direction === 'under' ? 1 : 1.99;
  const sliderMax = direction === 'under' ? 98 : 98.99;
  const T = odds.target;
  const winFill = 'rgb(16 185 129 / 0.55)';
  const lossFill = 'rgb(244 63 94 / 0.45)';
  const track =
    direction === 'under'
      ? `linear-gradient(to right, ${winFill} 0%, ${winFill} ${T}%, ${lossFill} ${T}%, ${lossFill} 100%)`
      : `linear-gradient(to right, ${lossFill} 0%, ${lossFill} ${T}%, ${winFill} ${T}%, ${winFill} 100%)`;

  const roll = async () => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setNotice('');
    try {
      const ticket = store.beginRound('dice', amount, { winChance: odds.winChance, direction });
      if (!ticket) {
        setNotice(serverSeedHash ? 'Not enough Coins for that amount.' : 'Preparing seeds…');
        return;
      }
      let bytes: Uint8Array;
      try {
        bytes = await generateBytes(ticket.serverSeed, ticket.clientSeed, ticket.nonce, DICE_BYTES);
      } catch {
        store.cancelRound(ticket);
        setNotice('Could not generate this round. Your Coins were returned.');
        return;
      }
      const result = resolveDiceRound(bytes, odds.winChance, direction);
      setLast(result);
      setLastPayout(0);
      await delay(prefersReducedMotion() ? 0 : GLIDE_MS);
      const record = store.settleRound(ticket, {
        win: result.win,
        multiplier: result.appliedMultiplier,
        params: { winChance: result.winChance, direction, target: result.target },
        outcome: [result.roll],
      });
      setLastPayout(record.payout);
      haptic(result.win ? 'collect' : 'bust');
      sound(result.win ? 'win' : 'loss');
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  useHotkeys({
    Space: () => void roll(),
    KeyW: () => !locked && onAmountChange(doubleBet(amount, sandbox.balance)),
    KeyS: () => !locked && onAmountChange(halveBet(amount, sandbox.balance)),
    KeyD: () => !locked && setDirection(toggleDiceDirection),
  });

  const profitOnWin = calculatePayout(amount, odds.multiplier) - amount;

  const stage = (
    <div className="flex w-full max-w-md flex-col items-center gap-6">
      <div className="text-center" role="status" aria-live="polite">
        <div
          className={`numeric-display text-5xl font-extrabold leading-none transition-colors ${
            !last ? 'text-text-muted' : last.win ? 'text-accent-primary' : 'text-danger'
          }`}
        >
          {last ? formatDiceValue(last.roll) : '--.--'}
        </div>
        <p className="mt-2 min-h-5 text-sm font-semibold text-text-secondary">
          {notice ||
            (last
              ? last.win
                ? `Won ${formatCoins(lastPayout)} Coins`
                : `Needed ${last.direction === 'under' ? 'under' : 'over'} ${formatDiceValue(last.target)}`
              : `Roll ${direction} ${formatDiceValue(T)} to win`)}
        </p>
      </div>

      <div className="w-full">
        <div className="relative h-12 w-full">
          <div className="absolute inset-x-0 top-1/2 h-3 -translate-y-1/2 rounded-full" style={{ background: track }} />
          {last && (
            <div
              className="dice-marker numeric-display"
              style={{ left: `${last.roll}%`, transitionDuration: `${GLIDE_MS}ms` }}
              aria-hidden="true"
            >
              <span className={last.win ? 'bg-accent-primary text-canvas' : 'bg-danger text-text-primary'}>
                {formatDiceValue(last.roll)}
              </span>
            </div>
          )}
          <input
            type="range"
            className="dice-slider absolute inset-0 w-full"
            min={sliderMin}
            max={sliderMax}
            step={0.01}
            value={T}
            disabled={locked}
            aria-label={`Target, roll ${direction}`}
            aria-valuetext={`Roll ${direction} ${formatDiceValue(T)}, ${odds.winChance.toFixed(2)}% chance`}
            onChange={(e) => setWinChance(diceWinChanceFromTarget(Number(e.target.value), direction))}
          />
        </div>
        <div className="numeric-display mt-1 flex justify-between text-[10px] text-text-muted">
          <span>0</span>
          <span>25</span>
          <span>50</span>
          <span>75</span>
          <span>100</span>
        </div>
      </div>
    </div>
  );

  const dock = (
    <>
      <div className="flex items-end gap-2">
        <NumberField
          label="Multiplier"
          suffix="×"
          value={fmt4(odds.multiplier)}
          disabled={locked}
          onCommit={(raw) => setWinChance(diceWinChanceFromMultiplier(Number.parseFloat(raw)))}
        />
        <div className="flex-1">
          <span className="mb-1 block text-[10px] text-text-muted">Roll {direction === 'under' ? 'Under' : 'Over'}</span>
          <button
            type="button"
            disabled={locked}
            onClick={() => setDirection(toggleDiceDirection)}
            aria-label={`Switch to roll ${direction === 'under' ? 'over' : 'under'}`}
            className="numeric-display flex min-h-11 w-full items-center justify-between rounded-xl border border-border-subtle bg-control px-3 text-xs font-medium disabled:opacity-50"
          >
            {formatDiceValue(T)}
            <SwapIcon width={16} height={16} className="text-accent-secondary" />
          </button>
        </div>
        <NumberField
          label="Win chance"
          suffix="%"
          value={odds.winChance.toFixed(2)}
          disabled={locked}
          onCommit={(raw) => setWinChance(clampDiceWinChance(Number.parseFloat(raw)))}
        />
      </div>
      <BetControls amount={amount} onChange={onAmountChange} disabled={locked} />
      <ActionButton disabled={locked} onClick={() => void roll()}>
        Roll
        <span className="numeric-display text-[10px] font-normal">Profit on win +{formatCoins(Math.max(0, profitOnWin))}</span>
      </ActionButton>
      <HotkeyHint>Space roll · D switch over/under · W double · S halve</HotkeyHint>
    </>
  );

  return <GameLayout stage={stage} dock={dock} />;
}
