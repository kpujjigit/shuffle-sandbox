import { useEffect, useState } from 'react';
import { formatCoins, STARTING_BALANCE } from '../../core/math';
import { useSandbox, useStore } from '../../hooks/useSandboxStore';
import { Sheet } from '../ui/Sheet';

function Toggle({ label, detail, checked, onChange }: { label: string; detail: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="mb-3 flex min-h-11 items-center justify-between gap-3 rounded-2xl bg-control px-3 py-2">
      <span>
        <span className="block text-sm font-semibold">{label}</span>
        <span className="block text-xs text-text-secondary">{detail}</span>
      </span>
      <input
        type="checkbox"
        role="switch"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="h-6 w-6 shrink-0 accent-accent-primary"
      />
    </label>
  );
}

/** Settings drawer: sound and haptics toggles, and hard reset (SPEC.md §2.2). */
export function SettingsDrawer({ open, onClose }: { open: boolean; onClose: () => void }) {
  const store = useStore();
  const { roundActive, sandbox } = useSandbox();
  const [confirming, setConfirming] = useState(false);

  useEffect(() => {
    if (!open) setConfirming(false);
  }, [open]);

  return (
    <Sheet open={open} title="Settings" onClose={onClose}>
      <p className="mb-4 text-xs text-text-secondary">
        Sandbox Coins have no value and never leave this device. Everything is stored locally.
      </p>
      <Toggle
        label="Sound"
        detail="Synthesised clicks, flips, peg ticks and chimes. Nothing is downloaded."
        checked={sandbox.settings.sound}
        onChange={(v) => store.setSetting('sound', v)}
      />
      <Toggle
        label="Haptics"
        detail="Vibration on taps, wins and losses where the device supports it."
        checked={sandbox.settings.haptics}
        onChange={(v) => store.setSetting('haptics', v)}
      />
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
