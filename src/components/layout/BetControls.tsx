import { useEffect, useState } from 'react';
import { clampBet, doubleBet, formatCoins, halveBet, maxBet, minBet } from '../../core/math';
import { useSandbox } from '../../hooks/useSandboxStore';
import { CoinIcon } from '../ui/Icons';

interface BetControlsProps {
  amount: number;
  onChange: (amount: number) => void;
  disabled?: boolean;
}

/** Amount input plus the Min, 1/2, 2x and Max quick adjusters (SPEC.md §2.3). */
export function BetControls({ amount, onChange, disabled }: BetControlsProps) {
  const { sandbox } = useSandbox();
  const balance = sandbox.balance;
  const [draft, setDraft] = useState(amount.toFixed(2));

  useEffect(() => setDraft(amount.toFixed(2)), [amount]);

  const commit = () => {
    const next = clampBet(Number.parseFloat(draft), balance);
    onChange(next);
    setDraft(next.toFixed(2));
  };

  const quick = [
    { label: 'Min', run: () => minBet(balance) },
    { label: '½', aria: '½ (half)', run: () => halveBet(amount, balance) },
    { label: '2×', aria: '2× (double)', run: () => doubleBet(amount, balance) },
    { label: 'Max', run: () => maxBet(balance) },
  ];

  return (
    <div className="flex items-center gap-1.5">
      <label className="flex min-h-11 min-w-0 flex-1 items-center gap-1.5 rounded-xl border border-border-subtle bg-control px-3 focus-within:border-accent-primary">
        <span className="sr-only">Amount in Coins</span>
        <CoinIcon className="shrink-0 text-coin" width={16} height={16} />
        <input
          value={draft}
          inputMode="decimal"
          disabled={disabled}
          onChange={(e) => setDraft(e.target.value.replace(/[^0-9.]/g, ''))}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === 'Enter') e.currentTarget.blur();
          }}
          aria-label="Amount in Coins"
          title={`Balance ${formatCoins(balance)}`}
          className="numeric-display w-full min-w-0 bg-transparent text-sm font-medium outline-none disabled:opacity-50"
        />
      </label>
      {quick.map((q) => (
        <button
          key={q.label}
          type="button"
          aria-label={q.aria ?? q.label}
          disabled={disabled}
          onClick={() => onChange(q.run())}
          className="min-h-11 min-w-11 rounded-xl bg-control px-2 text-xs font-semibold text-text-secondary hover:text-text-primary disabled:opacity-50"
        >
          {q.label}
        </button>
      ))}
    </div>
  );
}
