/**
 * Finishing or resuming the persisted in-flight round after a reload.
 *
 * Every outcome was fixed by the ticket (seeds + nonce) before anything was
 * shown, so the round is rebuilt from the same bytes:
 *   - Classic, Target and Dice rounds are settled with exactly the result the
 *     interrupted animation was playing.
 *   - A Coinflip streak or a Mines board is replayed through its recorded
 *     picks. If it had already ended (wrong pick, 20th flip, mine hit or
 *     board cleared) it is settled; otherwise it is handed back to the UI to
 *     continue or Collect.
 *   - Plinko balls still in the air are settled in the bucket their path
 *     already chose.
 *   - A round whose saved parameters can't be understood is refunded.
 */
import {
  advanceStreak,
  coinflipBytesNeeded,
  resolveClassicFlip,
  resolveTargetFlips,
  revealedStreakSides,
  startStreak,
  streakMultiplier,
  type StreakState,
} from '../core/coinflip';
import { DICE_BYTES, resolveDiceRound } from '../core/dice';
import { MINES_MAX, MINES_MIN, PLINKO_ROWS, type PlinkoRisk } from '../core/math';
import { gemsFound, minesMultiplier, minesRoundBytes, replayMines, type MinesState } from '../core/mines';
import { plinkoBytesNeeded, resolvePlinkoDrop } from '../core/plinko';
import { generateBytes, type CoinSide } from '../core/rng';
import type { ActiveRound, AuditRecord, RoundTicket } from './roundLog';
import type { SandboxStore } from './sandboxStore';

const isSide = (v: unknown): v is CoinSide => v === 0 || v === 1;
const isWhole = (v: unknown): v is number => Number.isInteger(v);
const isRisk = (v: unknown): v is PlinkoRisk => v === 'low' || v === 'medium' || v === 'high';
const isRows = (v: unknown): v is number => (PLINKO_ROWS as readonly unknown[]).includes(v);
const isMinesCount = (v: unknown): v is number => isWhole(v) && v >= MINES_MIN && v <= MINES_MAX;

/** A round handed back to the UI to continue. */
export type ResumedRound = { kind: 'streak'; state: StreakState } | { kind: 'mines'; state: MinesState };

function ticketBytes(ticket: RoundTicket, count: number): Promise<Uint8Array> {
  return generateBytes(ticket.serverSeed, ticket.clientSeed, ticket.nonce, count);
}

/** Rebuilds a streak from its ticket and replays the recorded picks. */
export async function rebuildStreak(round: ActiveRound): Promise<StreakState> {
  let state = startStreak(await ticketBytes(round.ticket, coinflipBytesNeeded('streak')));
  for (const pick of round.picks) {
    if (state.status !== 'active') break;
    if (!isSide(pick)) throw new RangeError('streak pick must be 0 or 1');
    state = advanceStreak(state, pick);
  }
  return state;
}

/** Rebuilds a Mines board from its ticket and replays the recorded tiles. */
export async function rebuildMines(round: ActiveRound): Promise<MinesState> {
  const { mines } = round.params;
  if (!isMinesCount(mines)) throw new RangeError('mines count missing');
  return replayMines(await ticketBytes(round.ticket, minesRoundBytes(mines)), mines, round.picks);
}

/** Settles a Mines round at its current multiplier (0 once a mine was hit). */
export function settleMines(store: SandboxStore, ticket: RoundTicket, state: MinesState): AuditRecord {
  const multiplier = minesMultiplier(state);
  return store.settleRound(ticket, {
    win: multiplier > 0,
    multiplier,
    params: { mines: state.mines, gems: gemsFound(state) },
    outcome: state.minePositions,
  });
}

/** Settles a streak at its current multiplier (0 once lost). */
export function settleStreak(store: SandboxStore, ticket: RoundTicket, state: StreakState): AuditRecord {
  const multiplier = streakMultiplier(state);
  return store.settleRound(ticket, {
    win: multiplier > 0,
    multiplier,
    params: { mode: 'streak', steps: state.step },
    outcome: revealedStreakSides(state),
  });
}

async function settleFixedRound(store: SandboxStore, round: ActiveRound): Promise<boolean> {
  const { ticket, params } = round;
  if (ticket.gameId === 'plinko') {
    const { rows, risk } = params;
    if (!isRows(rows) || !isRisk(risk)) return false;
    const drop = resolvePlinkoDrop(await ticketBytes(ticket, plinkoBytesNeeded(rows)), rows, risk);
    store.settleRound(ticket, {
      win: drop.win,
      multiplier: drop.multiplier,
      params: { rows, risk, bucket: drop.bucket },
      outcome: drop.path,
    });
    return true;
  }
  if (ticket.gameId === 'dice') {
    const { winChance, direction } = params;
    if (typeof winChance !== 'number' || (direction !== 'under' && direction !== 'over')) return false;
    const r = resolveDiceRound(await ticketBytes(ticket, DICE_BYTES), winChance, direction);
    store.settleRound(ticket, {
      win: r.win,
      multiplier: r.appliedMultiplier,
      params: { winChance: r.winChance, direction, target: r.target },
      outcome: [r.roll],
    });
    return true;
  }
  const { mode, pick } = params;
  if (!isSide(pick)) return false;
  if (mode === 'classic') {
    const r = resolveClassicFlip(pick, await ticketBytes(ticket, 1));
    store.settleRound(ticket, { win: r.win, multiplier: r.multiplier, params: { mode, pick }, outcome: [r.outcome] });
    return true;
  }
  const { flips, minHits } = params;
  if (mode !== 'target' || !isWhole(flips) || !isWhole(minHits)) return false;
  const r = resolveTargetFlips(pick, flips, minHits, await ticketBytes(ticket, coinflipBytesNeeded('target', flips)));
  store.settleRound(ticket, {
    win: r.win,
    multiplier: r.multiplier,
    params: { mode, pick, flips, minHits },
    outcome: r.outcomes,
  });
  return true;
}

async function recoverOne(store: SandboxStore, round: ActiveRound): Promise<ResumedRound | null> {
  try {
    if (round.ticket.gameId === 'coinflip' && round.params.mode === 'streak') {
      const state = await rebuildStreak(round);
      if (state.status === 'active') return { kind: 'streak', state };
      settleStreak(store, round.ticket, state);
      return null;
    }
    if (round.ticket.gameId === 'mines') {
      const state = await rebuildMines(round);
      if (state.status === 'active') return { kind: 'mines', state };
      settleMines(store, round.ticket, state);
      return null;
    }
    if (!(await settleFixedRound(store, round))) store.cancelRound(round.ticket);
  } catch {
    store.cancelRound(round.ticket);
  }
  return null;
}

/**
 * Call once at startup. Settles or refunds every interrupted round and
 * returns the one live round to resume (a streak or a Mines board), if any.
 */
export async function recoverActiveRound(store: SandboxStore): Promise<ResumedRound | null> {
  let resumed: ResumedRound | null = null;
  for (const round of store.getState().activeRounds) {
    resumed = (await recoverOne(store, round)) ?? resumed;
  }
  return resumed;
}
