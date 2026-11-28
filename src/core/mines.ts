/**
 * Pure Mines round logic (SPEC.md §3.2).
 *
 * The whole board is fixed when the round starts: the mine positions come
 * from a partial Fisher-Yates shuffle over the round's HMAC stream
 * (docs/ARCHITECTURE.md §3, `minePositionsFromBytes`). Revealing tiles only
 * uncovers what already exists, so the animation can never change an outcome.
 */
import { MINES_TILES, calculateMinesMultiplier, clampMinesCount } from './math';
import { minePositionsFromBytes, minesBytesNeeded } from './rng';

export type MinesStatus = 'active' | 'lost' | 'collected' | 'cleared';

export interface MinesState {
  readonly mines: number;
  /** Mine tile indices in draw order (0–24). */
  readonly minePositions: readonly number[];
  /** Tiles the player opened, in order. A losing tile is the last entry. */
  readonly revealed: readonly number[];
  readonly status: MinesStatus;
}

/** Bytes a round with `mines` mines consumes (4 per shuffle step). */
export function minesRoundBytes(mines: number): number {
  return minesBytesNeeded(clampMinesCount(mines));
}

export function startMines(bytes: Uint8Array, mines: number): MinesState {
  return {
    mines,
    minePositions: minePositionsFromBytes(bytes, mines, MINES_TILES),
    revealed: [],
    status: 'active',
  };
}

export function isMine(state: MinesState, tile: number): boolean {
  return state.minePositions.includes(tile);
}

/** Safe tiles opened so far. */
export function gemsFound(state: MinesState): number {
  return state.revealed.filter((t) => !isMine(state, t)).length;
}

export function isValidTile(tile: number): boolean {
  return Number.isInteger(tile) && tile >= 0 && tile < MINES_TILES;
}

/**
 * Opens a tile. A mine ends the round; opening the last gem clears the board.
 * Tiles already opened, or out of range, are rejected.
 */
export function revealTile(state: MinesState, tile: number): MinesState {
  if (state.status !== 'active') throw new Error('mines round is already over');
  if (!isValidTile(tile)) throw new RangeError(`tile must be within [0, ${MINES_TILES - 1}]`);
  if (state.revealed.includes(tile)) throw new Error('tile is already revealed');
  const revealed = [...state.revealed, tile];
  if (isMine(state, tile)) return { ...state, revealed, status: 'lost' };
  const next = { ...state, revealed };
  return gemsFound(next) === MINES_TILES - state.mines ? { ...next, status: 'cleared' } : next;
}

/** Collect is allowed while live and after at least one gem (SPEC.md §3.2). */
export function canCollectMines(state: MinesState): boolean {
  return state.status === 'active' && gemsFound(state) >= 1;
}

export function collectMines(state: MinesState): MinesState {
  if (!canCollectMines(state)) throw new Error('nothing to collect');
  return { ...state, status: 'collected' };
}

/** Multiplier the stake returns right now: 0 before the first gem or once lost. */
export function minesMultiplier(state: MinesState): number {
  const gems = gemsFound(state);
  if (state.status === 'lost' || gems === 0) return 0;
  return calculateMinesMultiplier(state.mines, gems);
}

/** Multiplier and survival chance of the next reveal, or null once nothing is left to open. */
export function nextMinesStep(state: MinesState): { multiplier: number; chance: number } | null {
  const gems = gemsFound(state);
  if (state.status !== 'active' || gems >= MINES_TILES - state.mines) return null;
  const left = MINES_TILES - state.revealed.length;
  return {
    multiplier: calculateMinesMultiplier(state.mines, gems + 1),
    chance: (left - state.mines) / left,
  };
}

/** Replays recorded tile picks onto a fresh board, stopping once the round ends. */
export function replayMines(bytes: Uint8Array, mines: number, picks: readonly number[]): MinesState {
  let state = startMines(bytes, mines);
  for (const tile of picks) {
    if (state.status !== 'active') break;
    state = revealTile(state, tile);
  }
  return state;
}
