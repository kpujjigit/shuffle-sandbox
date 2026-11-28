import { useEffect, useRef, useState } from 'react';
import { MINES_MAX, MINES_MIN, MINES_TILES, calculateMinesMultiplier, calculatePayout, clampMinesCount, doubleBet, formatCoins, halveBet } from '../../core/math';
import {
  canCollectMines,
  collectMines,
  gemsFound,
  isMine,
  minesMultiplier,
  minesRoundBytes,
  nextMinesStep,
  revealTile,
  startMines,
  type MinesState,
} from '../../core/mines';
import { generateBytes } from '../../core/rng';
import { prefersReducedMotion } from '../../hooks/delay';
import { useElementSize } from '../../hooks/useElementSize';
import { useHaptics } from '../../hooks/useHaptics';
import { useHotkeys } from '../../hooks/useHotkeys';
import { useSandbox, useStore } from '../../hooks/useSandboxStore';
import { useSound } from '../../hooks/useSound';
import { settleMines } from '../../store/recoverRound';
import { BetControls } from '../layout/BetControls';
import { ActionButton, GameLayout, HotkeyHint } from '../layout/GameLayout';
import { GemIcon, MineIcon } from '../ui/Icons';
import { Stepper } from '../ui/Stepper';

const GAP = 6;
/** Five 44px tiles plus gaps: the smallest board that keeps 44px touch targets. */
const MIN_BOARD = 5 * 44 + 4 * GAP;
const MAX_BOARD = 420;
/** Delay between tiles when the rest of the board is uncovered after a round. */
const REVEAL_STAGGER_MS = 18;

interface GameProps {
  amount: number;
  onAmountChange: (amount: number) => void;
  /** A board restored after a reload, to continue or Collect. */
  resumeMines?: MinesState | null;
}

interface Banner {
  tone: 'win' | 'loss' | 'info';
  text: string;
}

const fmtX = (m: number) => `${m.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}×`;

type TileView = 'hidden' | 'gem' | 'mine' | 'ghost-gem' | 'ghost-mine';

function tileView(board: MinesState | null, tile: number): TileView {
  if (!board) return 'hidden';
  const mine = isMine(board, tile);
  if (board.revealed.includes(tile)) return mine ? 'mine' : 'gem';
  if (board.status === 'active') return 'hidden';
  return mine ? 'ghost-mine' : 'ghost-gem';
}

/** Mines (SPEC.md §3.2): 5×5 board, 1–24 mines, Collect after any gem. */
export function MinesGame({ amount, onAmountChange, resumeMines = null }: GameProps) {
  const store = useStore();
  const { sandbox, roundActive, serverSeedHash, activeRound } = useSandbox();
  const [minesCount, setMinesCount] = useState(resumeMines?.mines ?? 3);
  const [board, setBoard] = useState<MinesState | null>(resumeMines);
  const [banner, setBanner] = useState<Banner | null>(null);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const areaRef = useRef<HTMLDivElement>(null);
  const area = useElementSize(areaRef);
  const haptic = useHaptics();
  const sound = useSound();

  useEffect(() => {
    if (!resumeMines) return;
    setBoard(resumeMines);
    setMinesCount(resumeMines.mines);
    const found = gemsFound(resumeMines);
    setBanner({ tone: 'info', text: `Round restored · ${found} ${found === 1 ? 'gem' : 'gems'} found` });
  }, [resumeMines]);

  const ticket = activeRound?.ticket.gameId === 'mines' ? activeRound.ticket : null;
  const live = board !== null && board.status === 'active' && ticket !== null;
  const locked = busy || roundActive;
  const gems = board ? gemsFound(board) : 0;
  const current = board ? minesMultiplier(board) : 0;
  const next = live && board ? nextMinesStep(board) : null;
  const firstGem = calculateMinesMultiplier(minesCount, 1);

  const finish = (state: MinesState) => {
    const t = store.getState().activeRound?.ticket;
    if (!t || t.gameId !== 'mines') return;
    const record = settleMines(store, t, state);
    if (state.status === 'lost') {
      haptic('bust');
      sound('bust');
      setBanner({ tone: 'loss', text: `Mine hit after ${gemsFound(state)} ${gemsFound(state) === 1 ? 'gem' : 'gems'}` });
    } else {
      haptic('collect');
      sound('collect');
      const label = state.status === 'cleared' ? 'Board cleared' : 'Collected';
      setBanner({ tone: 'win', text: `${label} ${fmtX(record.multiplier)} · ${formatCoins(record.payout)} Coins` });
    }
  };

  const start = async () => {
    if (busyRef.current || roundActive) return;
    busyRef.current = true;
    setBusy(true);
    setBanner(null);
    try {
      const t = store.beginRound('mines', amount, { mines: minesCount });
      if (!t) {
        setBanner({ tone: 'info', text: serverSeedHash ? 'Not enough Coins for that amount.' : 'Preparing seeds…' });
        return;
      }
      try {
        const bytes = await generateBytes(t.serverSeed, t.clientSeed, t.nonce, minesRoundBytes(minesCount));
        setBoard(startMines(bytes, minesCount));
      } catch {
        store.cancelRound(t);
        setBanner({ tone: 'info', text: 'Could not generate this round. Your Coins were returned.' });
      }
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  const pickTile = (tile: number) => {
    if (busyRef.current || !live || !board || board.revealed.includes(tile)) return;
    // Persist the pick before revealing, so a reload replays this exact tile.
    store.recordPick(tile);
    const state = revealTile(board, tile);
    setBoard(state);
    if (state.status === 'active') {
      haptic('reveal');
      sound('reveal');
      setBanner(null);
    } else {
      finish(state);
    }
  };

  const collect = () => {
    if (busyRef.current || !board || !canCollectMines(board)) return;
    const state = collectMines(board);
    setBoard(state);
    finish(state);
  };

  const primary = () => {
    if (live && board && canCollectMines(board)) collect();
    else if (!live) void start();
  };

  useHotkeys({
    Space: primary,
    KeyW: () => !locked && onAmountChange(doubleBet(amount, sandbox.balance)),
    KeyS: () => !locked && onAmountChange(halveBet(amount, sandbox.balance)),
  });

  const changeMines = (n: number) => {
    if (locked) return;
    setMinesCount(clampMinesCount(n));
    setBoard(null);
    setBanner(null);
  };

  // ---- layout ----
  const boardSize = Math.max(MIN_BOARD, Math.min(MAX_BOARD, area.width, area.height));
  const reduced = prefersReducedMotion();
  let ghostOrder = 0;

  let headline: string;
  let caption: string;
  if (live && board) {
    headline = gems > 0 ? fmtX(current) : fmtX(1);
    caption = next
      ? `${gems === 0 ? 'Pick a tile · first' : `${gems} found · next`} gem ${fmtX(next.multiplier)} · ${(next.chance * 100).toFixed(1)}% safe`
      : '';
  } else if (board && board.status !== 'active') {
    headline = fmtX(current);
    caption = `${board.mines} ${board.mines === 1 ? 'mine' : 'mines'} · ${gems} ${gems === 1 ? 'gem' : 'gems'} found`;
  } else {
    headline = fmtX(firstGem);
    caption = `First gem pays ${headline} · ${MINES_TILES - minesCount} gems, ${minesCount} ${minesCount === 1 ? 'mine' : 'mines'}`;
  }

  const stage = (
    <div className="flex w-full max-w-md flex-1 flex-col items-center gap-2">
      <div className="text-center">
        <div className={`numeric-display text-[28px] font-extrabold leading-none ${board?.status === 'lost' ? 'text-danger' : 'text-accent-secondary'}`}>
          {headline}
        </div>
        <p
          role="status"
          className={`mt-1 min-h-4 text-xs ${
            banner?.tone === 'win'
              ? 'font-semibold text-accent-primary'
              : banner?.tone === 'loss'
                ? 'font-semibold text-danger'
                : 'text-text-secondary'
          }`}
        >
          {banner?.text ?? caption}
        </p>
      </div>
      {/* Never shorter than the board, so a short stage scrolls instead of overlapping. */}
      <div ref={areaRef} className="flex w-full flex-1 items-center justify-center" style={{ minHeight: MIN_BOARD }}>
        <div
          role="grid"
          aria-label="Mines board"
          className="touch-surface grid grid-cols-5"
          style={{ width: boardSize, height: boardSize, gap: GAP }}
        >
          {Array.from({ length: MINES_TILES }, (_, tile) => {
            const view = tileView(board, tile);
            const ghost = view === 'ghost-gem' || view === 'ghost-mine';
            const delay = ghost && !reduced ? `${ghostOrder++ * REVEAL_STAGGER_MS}ms` : undefined;
            const label =
              view === 'hidden'
                ? `Tile ${tile + 1}, hidden${next ? `, next ${fmtX(next.multiplier)}` : ''}`
                : `Tile ${tile + 1}, ${view.includes('mine') ? 'mine' : 'gem'}`;
            return (
              <button
                key={tile}
                type="button"
                role="gridcell"
                aria-label={label}
                title={view === 'hidden' && next ? `Next ${fmtX(next.multiplier)}` : undefined}
                disabled={!live || view !== 'hidden' || busy}
                onClick={() => pickTile(tile)}
                className={`mines-tile mines-${view}`}
                style={delay ? { animationDelay: delay } : undefined}
              >
                {(view === 'gem' || view === 'ghost-gem') && <GemIcon className="h-1/2 w-1/2" />}
                {(view === 'mine' || view === 'ghost-mine') && <MineIcon className="h-1/2 w-1/2" />}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );

  const collectPayout = live && board && canCollectMines(board) ? calculatePayout(ticket?.bet ?? amount, current) : 0;

  const dock = (
    <>
      <div className="flex gap-2 text-xs">
        <Stepper label="Mines" value={minesCount} min={MINES_MIN} max={MINES_MAX} pickable disabled={locked} onChange={changeMines} />
        <div className="flex flex-1 flex-col items-center justify-center rounded-xl bg-control">
          <div className="text-[10px] text-text-muted">Gems</div>
          <div className="numeric-display text-sm font-medium text-accent-primary">{MINES_TILES - minesCount}</div>
        </div>
      </div>
      <BetControls amount={amount} onChange={onAmountChange} disabled={locked} />
      {live ? (
        <ActionButton haptic={false} disabled={busy || !board || !canCollectMines(board)} onClick={collect}>
          {gems > 0 ? 'Collect' : 'Pick a tile'}
          {gems > 0 && (
            <span className="numeric-display text-[10px] font-normal">
              {formatCoins(collectPayout)} Coins at {fmtX(current)}
            </span>
          )}
        </ActionButton>
      ) : (
        <ActionButton disabled={locked} onClick={() => void start()}>
          Start round
        </ActionButton>
      )}
      <HotkeyHint>Space start / collect · W double · S halve</HotkeyHint>
    </>
  );

  return <GameLayout stage={stage} dock={dock} />;
}
