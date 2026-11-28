/**
 * App-wide sandbox store: balance, seeds, nonce, session metrics and the
 * round audit log. Framework-free (a tiny subscribe/getState store) so React
 * can bind to it with useSyncExternalStore and tests can drive it in Node.
 *
 * Round lifecycle (docs/SECURITY.md §2.2, §3.2):
 *   beginRound()  validates the stake, deducts it, consumes the nonce and
 *                 hands back the seed triple. The caller derives every byte
 *                 of the outcome from that ticket before animating.
 *   settleRound() credits the payout, updates session stats and appends an
 *                 audit record with everything needed to verify the round.
 *   cancelRound() refunds the stake if outcome generation itself failed.
 *                 The nonce stays consumed.
 *
 * The unsettled round, audit log and revealed seeds are persisted next to the
 * balance (src/store/roundLog.ts), so a reload never drops a live round and
 * past rounds stay verifiable.
 */
import { applyReload, calculatePayout, canReload, MIN_BET, MAX_BET, toHundredthsTruncated } from '../core/math';
import { generateServerSeed, sanitizeClientSeed, sha256Hex } from '../core/rng';
import { createSessionStats, recordRound, type SessionStats } from '../core/session';
import {
  hardResetSandboxState,
  loadSandboxState,
  saveSandboxState,
  type SandboxSettings,
  type SandboxState,
} from './sandboxState';
import {
  AUDIT_LOG_MAX,
  HISTORY_KEY,
  REVEALED_KEY,
  REVEALED_SEEDS_MAX,
  loadRoundLog,
  saveActiveRound,
  type ActiveRound,
  type AuditRecord,
  type GameId,
  type RevealedSeed,
  type RoundParams,
  type RoundTicket,
} from './roundLog';
import type { StorageHelper } from './storage';

export type { ActiveRound, AuditRecord, GameId, RevealedSeed, RoundParams, RoundTicket } from './roundLog';
export { AUDIT_LOG_MAX, REVEALED_SEEDS_MAX } from './roundLog';

export interface RoundSettlement {
  win: boolean;
  /** Multiplier applied to the stake (0 for a loss). */
  multiplier: number;
  params: RoundParams;
  outcome: readonly number[];
}

export interface StoreSnapshot {
  readonly sandbox: SandboxState;
  /** SHA-256 commitment of the active server seed; '' while it is being computed. */
  readonly serverSeedHash: string;
  readonly session: SessionStats;
  readonly history: readonly AuditRecord[];
  readonly revealed: readonly RevealedSeed[];
  /** The unsettled round, persisted so a reload can finish or resume it. */
  readonly activeRound: ActiveRound | null;
  /** Shorthand for activeRound !== null. */
  readonly roundActive: boolean;
}

export interface SandboxStore {
  getState(): StoreSnapshot;
  subscribe(listener: () => void): () => void;
  /** Resolves once the server seed commitment hash is ready. */
  ready(): Promise<void>;
  reload(): boolean;
  beginRound(gameId: GameId, bet: number, params?: RoundParams): RoundTicket | null;
  /** Records a Coinflip streak pick before its flip is revealed. */
  recordPick(pick: 0 | 1): void;
  settleRound(ticket: RoundTicket, settlement: RoundSettlement): AuditRecord;
  cancelRound(ticket: RoundTicket): void;
  setClientSeed(input: string): string | null;
  rotateServerSeed(): Promise<RevealedSeed | null>;
  setSetting(key: keyof SandboxSettings, value: boolean): void;
  hardReset(): Promise<void>;
}

/** A stake is valid when it is at least MIN_BET, at most MAX_BET and covered by the balance. */
export function isValidStake(bet: number, balance: number): boolean {
  if (!Number.isFinite(bet) || !Number.isFinite(balance)) return false;
  const cents = toHundredthsTruncated(bet);
  return cents >= MIN_BET * 100 && cents <= MAX_BET * 100 && cents <= toHundredthsTruncated(balance);
}

function addCoins(a: number, b: number): number {
  return (toHundredthsTruncated(a) + toHundredthsTruncated(b)) / 100;
}

export function createSandboxStore(storage: StorageHelper): SandboxStore {
  const log = loadRoundLog(storage);
  let snapshot: StoreSnapshot = {
    sandbox: loadSandboxState(storage),
    serverSeedHash: '',
    session: createSessionStats(),
    history: log.history,
    revealed: log.revealed,
    activeRound: log.activeRound,
    roundActive: log.activeRound !== null,
  };
  let nextRecordId = log.history.reduce((max, r) => Math.max(max, r.id), 0) + 1;
  const listeners = new Set<() => void>();

  const set = (patch: Partial<StoreSnapshot>): void => {
    snapshot = { ...snapshot, ...patch };
    for (const listener of listeners) listener();
  };

  const setSandbox = (sandbox: SandboxState, patch: Partial<StoreSnapshot> = {}): void => {
    saveSandboxState(storage, sandbox);
    set({ ...patch, sandbox });
  };

  const setActiveRound = (activeRound: ActiveRound | null): Partial<StoreSnapshot> => {
    saveActiveRound(storage, activeRound);
    return { activeRound, roundActive: activeRound !== null };
  };

  /** Recomputes the commitment, ignoring the result if the seed changed meanwhile. */
  const refreshHash = async (): Promise<void> => {
    const seed = snapshot.sandbox.serverSeed;
    const hash = await sha256Hex(seed);
    if (snapshot.sandbox.serverSeed === seed) set({ serverSeedHash: hash });
  };

  let readyPromise = refreshHash();

  return {
    getState: () => snapshot,

    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },

    ready: () => readyPromise,

    reload() {
      const { sandbox } = snapshot;
      if (!canReload(sandbox.balance)) return false;
      setSandbox({ ...sandbox, balance: applyReload(sandbox.balance) });
      return true;
    },

    beginRound(gameId, bet, params = {}) {
      const { sandbox, serverSeedHash, roundActive } = snapshot;
      if (roundActive || serverSeedHash === '' || !isValidStake(bet, sandbox.balance)) return null;
      const stake = toHundredthsTruncated(bet) / 100;
      const ticket: RoundTicket = {
        gameId,
        bet: stake,
        serverSeed: sandbox.serverSeed,
        serverSeedHash,
        clientSeed: sandbox.clientSeed,
        nonce: sandbox.nonce,
      };
      setSandbox(
        { ...sandbox, balance: addCoins(sandbox.balance, -stake), nonce: sandbox.nonce + 1 },
        setActiveRound({ ticket, params, picks: [] }),
      );
      return ticket;
    },

    recordPick(pick) {
      const round = snapshot.activeRound;
      if (!round) return;
      set(setActiveRound({ ...round, picks: [...round.picks, pick] }));
    },

    settleRound(ticket, settlement) {
      const payout = calculatePayout(ticket.bet, settlement.multiplier);
      const record: AuditRecord = {
        id: nextRecordId++,
        gameId: ticket.gameId,
        serverSeedHash: ticket.serverSeedHash,
        clientSeed: ticket.clientSeed,
        nonce: ticket.nonce,
        params: settlement.params,
        outcome: settlement.outcome,
        bet: ticket.bet,
        multiplier: settlement.multiplier,
        payout,
        win: settlement.win,
      };
      const { sandbox } = snapshot;
      const history = [record, ...snapshot.history].slice(0, AUDIT_LOG_MAX);
      storage.write(HISTORY_KEY, history);
      setSandbox(
        { ...sandbox, balance: addCoins(sandbox.balance, payout) },
        {
          ...setActiveRound(null),
          session: recordRound(snapshot.session, ticket.bet, payout, settlement.win),
          history,
        },
      );
      return record;
    },

    cancelRound(ticket) {
      const { sandbox } = snapshot;
      setSandbox({ ...sandbox, balance: addCoins(sandbox.balance, ticket.bet) }, setActiveRound(null));
    },

    setClientSeed(input) {
      if (snapshot.roundActive) return null;
      const clientSeed = sanitizeClientSeed(input);
      setSandbox({ ...snapshot.sandbox, clientSeed });
      return clientSeed;
    },

    async rotateServerSeed() {
      const { sandbox, serverSeedHash, roundActive } = snapshot;
      if (roundActive || serverSeedHash === '') return null;
      const revealed: RevealedSeed = {
        serverSeed: sandbox.serverSeed,
        serverSeedHash,
        clientSeed: sandbox.clientSeed,
        rounds: sandbox.nonce,
      };
      const list = [revealed, ...snapshot.revealed].slice(0, REVEALED_SEEDS_MAX);
      storage.write(REVEALED_KEY, list);
      setSandbox({ ...sandbox, serverSeed: generateServerSeed(), nonce: 0 }, { serverSeedHash: '', revealed: list });
      readyPromise = refreshHash();
      await readyPromise;
      return revealed;
    },

    setSetting(key, value) {
      const { sandbox } = snapshot;
      setSandbox({ ...sandbox, settings: { ...sandbox.settings, [key]: value } });
    },

    async hardReset() {
      nextRecordId = 1;
      set({
        sandbox: hardResetSandboxState(storage),
        serverSeedHash: '',
        session: createSessionStats(),
        history: [],
        revealed: [],
        activeRound: null,
        roundActive: false,
      });
      readyPromise = refreshHash();
      await readyPromise;
    },
  };
}
