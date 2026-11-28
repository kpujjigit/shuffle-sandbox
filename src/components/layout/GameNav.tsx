export type GameTab = 'coinflip' | 'dice' | 'mines' | 'plinko';

const TABS: readonly { id: GameTab; label: string; ready: boolean }[] = [
  { id: 'coinflip', label: 'Coin Flip', ready: true },
  { id: 'dice', label: 'Dice', ready: true },
  { id: 'mines', label: 'Mines', ready: false },
  { id: 'plinko', label: 'Plinko', ready: false },
];

interface GameNavProps {
  value: GameTab;
  onChange: (tab: GameTab) => void;
  /** Locked while a round is in progress so a live round can't be abandoned. */
  locked: boolean;
}

/** Game switcher strip (44px), horizontally scrollable pills. */
export function GameNav({ value, onChange, locked }: GameNavProps) {
  return (
    <nav aria-label="Games" className="no-scrollbar flex h-11 shrink-0 items-center gap-2 overflow-x-auto px-4">
      {TABS.map((tab) => {
        const selected = tab.id === value;
        return (
          <button
            key={tab.id}
            type="button"
            aria-current={selected ? 'page' : undefined}
            disabled={!tab.ready || (locked && !selected)}
            onClick={() => onChange(tab.id)}
            className={`flex h-9 shrink-0 items-center gap-1.5 rounded-full px-4 text-xs font-semibold transition-colors disabled:cursor-not-allowed ${
              selected
                ? 'bg-text-primary text-canvas'
                : 'bg-control text-text-secondary hover:text-text-primary disabled:opacity-50'
            }`}
          >
            {tab.label}
            {!tab.ready && <span className="text-[10px] font-normal text-text-muted">Soon</span>}
          </button>
        );
      })}
    </nav>
  );
}
