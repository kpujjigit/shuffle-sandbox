import { useEffect, useState } from 'react';
import { formatCoins, STARTING_BALANCE } from '../../core/math';
import { useSandbox, useStore } from '../../hooks/useSandboxStore';
import { Sheet } from '../ui/Sheet';

/** Settings drawer: hard reset (SPEC.md §2.2). Sound and haptics toggles arrive with Phase 4. */
export function SettingsDrawer({ open, onClose }: { open: boolean; onClose: () => void }) {
  const store = useStore();
  const { roundActive } = useSandbox();
  const [confirming, setConfirming] = useState(false);

  useEffect(() => {
    if (!open) setConfirming(false);
  }, [open]);

  return (
    <Sheet open={open} title="Settings" onClose={onClose}>
      <p className="mb-4 text-xs text-text-secondary">
        Sandbox Coins have no value and never leave this device. Everything is stored locally in this browser.
      </p>
      <div className="rounded-2xl border border-danger/40 p-3">
        <h3 className="text-sm font-semibold">Hard reset</h3>
        <p className="mt-1 text-xs text-text-secondary">
          Wipes local data and starts over at {formatCoins(STARTING_BALANCE)} Coins with new seeds and cleared session stats.
        </p>
        <button
          type="button"
          disabled={roundActive}
          onClick={() => {
            if (!confirming) {
              setConfirming(true);
              return;
            }
            void store.hardReset().then(onClose);
          }}
          className={`mt-3 min-h-11 w-full rounded-xl text-xs font-semibold disabled:opacity-50 ${
            confirming ? 'bg-danger text-text-primary' : 'bg-control text-danger'
          }`}
        >
          {confirming ? 'Tap again to reset everything' : 'Reset sandbox'}
        </button>
      </div>
      <p className="mt-4 text-center text-[10px] text-text-muted">Shuffle Sandbox · 98% return on every game</p>
    </Sheet>
  );
}
