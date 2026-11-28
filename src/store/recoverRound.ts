/**
 * Finishing or resuming the persisted in-flight round after a reload.
 *
 * Every outcome was fixed by the ticket (seeds + nonce) before anything was
 * shown, so the round is rebuilt from the same bytes:
 *   - Classic, Target and Dice rounds are settled with exactly the result the
 *     interrupted animation was playing.
 *   - A Coinflip streak is replayed through its recorded picks. If it had
 *     already ended (wrong pick or 20th flip) it is settled; otherwise it is
 *     handed back to the UI to continue or Collect.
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
import { generateBytes, type CoinSide } from '../core/rng';
import type { ActiveRound, AuditRecord, RoundTicket } from './roundLog';
import type { SandboxStore } from './sandboxStore';

const isSide = (v: unknown): v is CoinSide => v === 0 || v === 1;
const isWhole = (v: unknown): v is number => Number.isInteger(v);

function ticketBytes(ticket: RoundTicket, count: number): Promise<Uint8Array> {
  return generateBytes(ticket.serverSeed, ticket.clientSeed, ticket.nonce, count);
}

/** Rebuilds a streak from its ticket and replays the recorded picks. */
export async function rebuildStreak(round: ActiveRound): Promise<StreakState> {
  let state = startStreak(await ticketBytes(round.ticket, coinflipBytesNeeded('streak')));
  for (const pick of round.picks) {
    if (state.status !== 'active') break;
    state = advanceStreak(state, pick as CoinSide);
  }
  return state;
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

/**
 * Call once at startup. Returns the live streak to resume, or null when there
 * was nothing to resume (no round, or it has now been settled or refunded).
 */
export async function recoverActiveRound(store: SandboxStore): Promise<StreakState | null> {
  const round = store.getState().activeRound;
  if (!round) return null;
  try {
    if (round.ticket.gameId === 'coinflip' && round.params.mode === 'streak') {
      const state = await rebuildStreak(round);
      if (state.status === 'active') return state;
      settleStreak(store, round.ticket, state);
      return null;
    }
    if (!(await settleFixedRound(store, round))) store.cancelRound(round.ticket);
  } catch {
    store.cancelRound(round.ticket);
  }
  return null;
}
