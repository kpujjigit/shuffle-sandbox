import { canReload, formatCoins, RELOAD_AMOUNT } from '../../core/math';
import { useSandbox, useStore } from '../../hooks/useSandboxStore';
import { CoinIcon, GearIcon, PlusIcon, ShieldIcon } from '../ui/Icons';

interface BankrollHeaderProps {
  onOpenFairness: () => void;
  onOpenSettings: () => void;
}

/** Top bar (docs/DESIGN_SYSTEM.md §3): branding, balance chip with reload, fairness and settings launchers. */
export function BankrollHeader({ onOpenFairness, onOpenSettings }: BankrollHeaderProps) {
  const store = useStore();
  const { sandbox } = useSandbox();
  const reloadable = canReload(sandbox.balance);

  return (
    <header className="app-header flex shrink-0 items-center gap-1 min-[360px]:gap-2 border-b border-border-subtle bg-surface pb-2">
      <span className="mr-auto flex flex-col text-base font-bold leading-[1.05] min-[420px]:flex-row min-[420px]:gap-1.5">
        <span>Shuffle</span>
        <span className="text-accent-primary">Sandbox</span>
      </span>

      <div className="flex items-center rounded-full bg-control pl-2.5 min-[360px]:pl-3" aria-live="polite">
        <CoinIcon className="mr-1.5 hidden shrink-0 text-coin min-[360px]:block" width={16} height={16} />
        <span className="numeric-display text-xs font-medium text-coin" data-testid="balance">
          {formatCoins(sandbox.balance)}
        </span>
        <button
          type="button"
          onClick={() => store.reload()}
          disabled={!reloadable}
          aria-label={`Reload +${formatCoins(RELOAD_AMOUNT)} Coins`}
          title={reloadable ? `+${formatCoins(RELOAD_AMOUNT)} Reload` : 'Reload unlocks below 100.00 Coins'}
          className={`tap-target rounded-full transition-colors ${
            reloadable ? 'text-accent-primary' : 'text-text-muted opacity-60'
          }`}
        >
          <span className={`flex h-7 w-7 items-center justify-center rounded-full ${reloadable ? 'bg-accent-primary/20 reload-pulse' : ''}`}>
            <PlusIcon width={16} height={16} />
          </span>
        </button>
      </div>

      <button type="button" onClick={onOpenFairness} aria-label="Provably fair" className="tap-target text-text-secondary hover:text-accent-primary">
        <ShieldIcon />
      </button>
      <button type="button" onClick={onOpenSettings} aria-label="Settings" className="tap-target -mr-2 text-text-secondary hover:text-text-primary">
        <GearIcon />
      </button>
    </header>
  );
}

/** Prominent "+10,000 Reload" banner shown on the stage when the balance is low. */
export function ReloadBanner() {
  const store = useStore();
  const { sandbox, roundActive } = useSandbox();
  if (!canReload(sandbox.balance) || roundActive) return null;
  return (
    <button
      type="button"
      onClick={() => store.reload()}
      className="mx-auto mt-2 flex min-h-11 items-center gap-2 rounded-full bg-accent-primary px-5 text-sm font-semibold text-canvas"
    >
      <PlusIcon width={16} height={16} /> {formatCoins(RELOAD_AMOUNT).replace('.00', '')} Reload
    </button>
  );
}
