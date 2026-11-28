import { STARTING_BALANCE, formatCoins } from './core/math';

/**
 * Phase 1 placeholder shell. It lays out the top bar, center stage and
 * bottom dock regions from docs/DESIGN_SYSTEM.md §3 so safe-area and
 * viewport behaviour can be checked on iOS before any game UI lands (Phase 3).
 */
export default function App() {
  return (
    <div className="app-root bg-canvas">
      <header className="app-header flex items-center justify-between border-b border-border-subtle bg-surface pb-3">
        <span className="text-base font-bold">Shuffle Sandbox</span>
        <span className="numeric-display rounded-full bg-control px-3 py-2 text-xs font-medium text-coin">
          {formatCoins(STARTING_BALANCE)} Coins
        </span>
      </header>

      <main className="flex flex-1 items-center justify-center p-4">
        <p className="text-center text-sm font-semibold text-text-secondary">
          Games arrive in Phase 3.
        </p>
      </main>

      <footer className="app-footer-nav touch-surface border-t border-border-subtle bg-surface pt-3">
        <button
          type="button"
          disabled
          className="h-[52px] w-full rounded-xl bg-accent-primary text-sm font-semibold text-canvas opacity-50"
        >
          Play
        </button>
      </footer>
    </div>
  );
}
