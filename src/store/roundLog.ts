/**
 * Persisted round records: the in-flight round, the audit log and revealed
 * seeds. Each lives under its own storage key so a corrupt log can be purged
 * without touching the balance (docs/SECURITY.md §3.1). Every read goes
 * through a strict validator.
 */
import type { StorageHelper } from './storage';

export type GameId = 'coinflip' | 'dice' | 'mines' | 'plinko';
export type RoundParams = Readonly<Record<string, string | number>>;

export const ACTIVE_ROUND_KEY = 'activeRound';
export const HISTORY_KEY = 'history';
export const REVEALED_KEY = 'revealed';

/** Ring buffer size for the audit log (docs/ARCHITECTURE.md §2). */
export const AUDIT_LOG_MAX = 500;
/** Revealed seed pairs kept for verification. */
export const REVEALED_SEEDS_MAX = 20;
/** Plinko balls that may be in the air at once (each is its own round and nonce). */
export const PLINKO_MAX_IN_FLIGHT = 10;
/** Highest value a recorded pick may take: a Mines tile index (0–24). */
const MAX_PICK = 24;

export interface RoundTicket {
  readonly gameId: GameId;
  readonly bet: number;
  readonly serverSeed: string;
  readonly serverSeedHash: string;
  readonly clientSeed: string;
  readonly nonce: number;
}

/**
 * A round whose stake is already deducted but not yet settled. `params` holds
 * what the player chose at the start (mode, side, win chance, mines, rows…),
 * `picks` the per-step choices: Coinflip streak sides (0/1) or Mines tile
 * indices (0–24). Together with the ticket they rebuild the round exactly
 * after a reload.
 */
export interface ActiveRound {
  readonly ticket: RoundTicket;
  readonly params: RoundParams;
  readonly picks: readonly number[];
}

/** One verifiable round (docs/SECURITY.md §2.3). */
export interface AuditRecord {
  readonly id: number;
  readonly gameId: GameId;
  readonly serverSeedHash: string;
  readonly clientSeed: string;
  readonly nonce: number;
  readonly params: RoundParams;
  readonly outcome: readonly number[];
  readonly bet: number;
  readonly multiplier: number;
  readonly payout: number;
  readonly win: boolean;
}

export interface RevealedSeed {
  readonly serverSeed: string;
  readonly serverSeedHash: string;
  readonly clientSeed: string;
  /** Rounds played on this pair: nonces 0 to rounds - 1. */
  readonly rounds: number;
}

// ---------------------------------------------------------------------------
// Validators
// ---------------------------------------------------------------------------

const HEX_64 = /^[0-9a-f]{64}$/;
const CLIENT_SEED = /^[a-zA-Z0-9_-]{1,64}$/;
const MAX_PARAMS = 16;
const MAX_OUTCOME = 32;

type Rec = Record<string, unknown>;

function isRecord(value: unknown): value is Rec {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

const isFiniteNonNegative = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0;
const isCount = (v: unknown): v is number => Number.isSafeInteger(v) && (v as number) >= 0;
const isHex64 = (v: unknown): v is string => typeof v === 'string' && HEX_64.test(v);
const isClientSeed = (v: unknown): v is string => typeof v === 'string' && CLIENT_SEED.test(v);
const isGameId = (v: unknown): v is GameId => v === 'coinflip' || v === 'dice' || v === 'mines' || v === 'plinko';

function validateParams(value: unknown): RoundParams | null {
  if (!isRecord(value)) return null;
  const entries = Object.entries(value);
  if (entries.length > MAX_PARAMS) return null;
  const out: Record<string, string | number> = {};
  for (const [key, v] of entries) {
    if (typeof v === 'string' && v.length <= 32) out[key] = v;
    else if (typeof v === 'number' && Number.isFinite(v)) out[key] = v;
    else return null;
  }
  return out;
}

function validateNumberList(value: unknown, max: number): number[] | null {
  if (!Array.isArray(value) || value.length > max) return null;
  return value.every((v) => isFiniteNonNegative(v)) ? [...(value as number[])] : null;
}

function validateTicket(value: unknown): RoundTicket | null {
  if (!isRecord(value)) return null;
  const { gameId, bet, serverSeed, serverSeedHash, clientSeed, nonce } = value;
  if (!isGameId(gameId) || !isFiniteNonNegative(bet) || !isCount(nonce)) return null;
  if (!isHex64(serverSeed) || !isHex64(serverSeedHash) || !isClientSeed(clientSeed)) return null;
  return { gameId, bet, serverSeed, serverSeedHash, clientSeed, nonce };
}

export function validateActiveRound(value: unknown): ActiveRound | null {
  if (!isRecord(value)) return null;
  const ticket = validateTicket(value.ticket);
  const params = validateParams(value.params);
  const picks = validateNumberList(value.picks, MAX_OUTCOME);
  if (!ticket || !params || !picks || !picks.every((p) => Number.isInteger(p) && p <= MAX_PICK)) return null;
  return { ticket, params, picks };
}

function validateAuditRecord(value: unknown): AuditRecord | null {
  if (!isRecord(value)) return null;
  const { id, gameId, serverSeedHash, clientSeed, nonce, bet, multiplier, payout, win } = value;
  const params = validateParams(value.params);
  const outcome = validateNumberList(value.outcome, MAX_OUTCOME);
  if (!isCount(id) || !isGameId(gameId) || !isHex64(serverSeedHash) || !isClientSeed(clientSeed)) return null;
  if (!isCount(nonce) || !isFiniteNonNegative(bet) || !isFiniteNonNegative(multiplier)) return null;
  if (!isFiniteNonNegative(payout) || typeof win !== 'boolean' || !params || !outcome) return null;
  return { id, gameId, serverSeedHash, clientSeed, nonce, params, outcome, bet, multiplier, payout, win };
}

function validateRevealedSeed(value: unknown): RevealedSeed | null {
  if (!isRecord(value)) return null;
  const { serverSeed, serverSeedHash, clientSeed, rounds } = value;
  if (!isHex64(serverSeed) || !isHex64(serverSeedHash) || !isClientSeed(clientSeed) || !isCount(rounds)) {
    return null;
  }
  return { serverSeed, serverSeedHash, clientSeed, rounds };
}

function validateList<T>(value: unknown, max: number, item: (v: unknown) => T | null): T[] | null {
  if (!Array.isArray(value)) return null;
  const out: T[] = [];
  for (const entry of value.slice(0, max)) {
    const valid = item(entry);
    if (!valid) return null;
    out.push(valid);
  }
  return out;
}

/**
 * Unsettled rounds. Several only ever coexist for Plinko (balls in flight);
 * a single saved object from before multi-ball support is still accepted.
 */
export function validateActiveRounds(value: unknown): ActiveRound[] | null {
  if (!Array.isArray(value)) {
    const single = validateActiveRound(value);
    return single ? [single] : null;
  }
  return validateList(value, PLINKO_MAX_IN_FLIGHT, validateActiveRound);
}

export const validateHistory = (v: unknown) => validateList(v, AUDIT_LOG_MAX, validateAuditRecord);
export const validateRevealed = (v: unknown) => validateList(v, REVEALED_SEEDS_MAX, validateRevealedSeed);

// ---------------------------------------------------------------------------
// Load / save
// ---------------------------------------------------------------------------

export interface RoundLog {
  activeRounds: ActiveRound[];
  history: AuditRecord[];
  revealed: RevealedSeed[];
}

export function loadRoundLog(storage: StorageHelper): RoundLog {
  return {
    activeRounds: storage.read(ACTIVE_ROUND_KEY, validateActiveRounds, []),
    history: storage.read(HISTORY_KEY, validateHistory, []),
    revealed: storage.read(REVEALED_KEY, validateRevealed, []),
  };
}

export function saveActiveRounds(storage: StorageHelper, rounds: readonly ActiveRound[]): void {
  if (rounds.length > 0) storage.write(ACTIVE_ROUND_KEY, rounds);
  else storage.remove(ACTIVE_ROUND_KEY);
}
