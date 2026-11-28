import { describe, expect, it } from 'vitest';
import {
  ACTIVE_ROUND_KEY,
  AUDIT_LOG_MAX,
  HISTORY_KEY,
  REVEALED_KEY,
  REVEALED_SEEDS_MAX,
  loadRoundLog,
  PLINKO_MAX_IN_FLIGHT,
  saveActiveRounds,
  validateActiveRound,
  validateActiveRounds,
  validateHistory,
  validateRevealed,
} from '../roundLog';
import { createMemoryBackend, createStorage } from '../storage';

const hex = 'a'.repeat(64);
const ticket = () => ({ gameId: 'coinflip', bet: 10, serverSeed: hex, serverSeedHash: 'b'.repeat(64), clientSeed: 'c1', nonce: 3 });
const active = () => ({ ticket: ticket(), params: { mode: 'streak', flips: 5 }, picks: [0, 1] });
const record = () => ({
  id: 1,
  gameId: 'dice',
  serverSeedHash: hex,
  clientSeed: 'c1',
  nonce: 0,
  params: { direction: 'under', winChance: 50 },
  outcome: [12.34],
  bet: 1,
  multiplier: 1.96,
  payout: 1.96,
  win: true,
});
const seed = () => ({ serverSeed: hex, serverSeedHash: hex, clientSeed: 'c1', rounds: 4 });

describe('validateActiveRound', () => {
  it('accepts a well-formed round and strips extras', () => {
    expect(validateActiveRound({ ...active(), extra: 1 })).toEqual(active());
  });

  const bad: [string, (r: ReturnType<typeof active>) => unknown][] = [
    ['non-object', () => 'x'],
    ['array', () => []],
    ['ticket missing', (r) => ({ ...r, ticket: null })],
    ['bad game', (r) => ({ ...r, ticket: { ...r.ticket, gameId: 'roulette' } })],
    ['negative bet', (r) => ({ ...r, ticket: { ...r.ticket, bet: -1 } })],
    ['NaN bet', (r) => ({ ...r, ticket: { ...r.ticket, bet: Number.NaN } })],
    ['string bet', (r) => ({ ...r, ticket: { ...r.ticket, bet: '1' } })],
    ['fraction nonce', (r) => ({ ...r, ticket: { ...r.ticket, nonce: 1.5 } })],
    ['negative nonce', (r) => ({ ...r, ticket: { ...r.ticket, nonce: -1 } })],
    ['bad server seed', (r) => ({ ...r, ticket: { ...r.ticket, serverSeed: 'zz' } })],
    ['numeric server seed', (r) => ({ ...r, ticket: { ...r.ticket, serverSeed: 5 } })],
    ['bad hash', (r) => ({ ...r, ticket: { ...r.ticket, serverSeedHash: 'A'.repeat(64) } })],
    ['bad client seed', (r) => ({ ...r, ticket: { ...r.ticket, clientSeed: 'no spaces' } })],
    ['numeric client seed', (r) => ({ ...r, ticket: { ...r.ticket, clientSeed: 7 } })],
    ['params not object', (r) => ({ ...r, params: [] })],
    ['param bool', (r) => ({ ...r, params: { a: true } })],
    ['param Infinity', (r) => ({ ...r, params: { a: Number.POSITIVE_INFINITY } })],
    ['param long string', (r) => ({ ...r, params: { a: 'x'.repeat(33) } })],
    ['too many params', (r) => ({ ...r, params: Object.fromEntries(Array.from({ length: 17 }, (_, i) => [`k${i}`, i])) })],
    ['picks not array', (r) => ({ ...r, picks: 'x' })],
    ['picks too long', (r) => ({ ...r, picks: Array(33).fill(0) })],
    ['pick NaN', (r) => ({ ...r, picks: [Number.NaN] })],
    ['pick 25', (r) => ({ ...r, picks: [25] })],
    ['fraction pick', (r) => ({ ...r, picks: [1.5] })],
  ];
  it.each(bad)('rejects %s', (_, mutate) => {
    expect(validateActiveRound(mutate(active()))).toBeNull();
  });

  it('accepts every game id and Mines tile picks', () => {
    for (const gameId of ['coinflip', 'dice', 'mines', 'plinko']) {
      const r = { ...active(), ticket: { ...ticket(), gameId }, picks: [0, 24, 7] };
      expect(validateActiveRound(r)).toEqual(r);
    }
  });
});

describe('validateActiveRounds', () => {
  it('accepts a list, capped at the in-flight limit', () => {
    expect(validateActiveRounds([active(), active()])).toEqual([active(), active()]);
    expect(validateActiveRounds(Array.from({ length: PLINKO_MAX_IN_FLIGHT + 2 }, active))).toHaveLength(PLINKO_MAX_IN_FLIGHT);
  });

  it('upgrades a single saved round from older versions', () => {
    expect(validateActiveRounds(active())).toEqual([active()]);
  });

  it('rejects a bad single round or a list with a bad entry', () => {
    expect(validateActiveRounds('x')).toBeNull();
    expect(validateActiveRounds([active(), { ticket: null }])).toBeNull();
  });
});

describe('validateHistory', () => {
  it('accepts records and caps the list', () => {
    expect(validateHistory([record()])).toEqual([record()]);
    expect(validateHistory(Array.from({ length: AUDIT_LOG_MAX + 3 }, record))).toHaveLength(AUDIT_LOG_MAX);
  });

  const bad: [string, Record<string, unknown> | string][] = [
    ['non-object', 'x'],
    ['id', { id: -1 }],
    ['game', { gameId: 'x' }],
    ['hash', { serverSeedHash: 'x' }],
    ['client seed', { clientSeed: '' }],
    ['nonce', { nonce: 0.5 }],
    ['bet', { bet: -1 }],
    ['multiplier', { multiplier: Number.NaN }],
    ['payout', { payout: '1' }],
    ['win', { win: 1 }],
    ['params', { params: null }],
    ['outcome', { outcome: [-1] }],
  ];
  it.each(bad)('rejects a bad %s', (_, patch) => {
    expect(validateHistory([typeof patch === 'string' ? patch : { ...record(), ...patch }])).toBeNull();
  });

  it('rejects a non-array', () => {
    expect(validateHistory({})).toBeNull();
  });
});

describe('validateRevealed', () => {
  it('accepts seeds and caps the list', () => {
    expect(validateRevealed([seed()])).toEqual([seed()]);
    expect(validateRevealed(Array.from({ length: REVEALED_SEEDS_MAX + 1 }, seed))).toHaveLength(REVEALED_SEEDS_MAX);
  });

  it.each([
    ['non-object', 5],
    ['server seed', { ...seed(), serverSeed: 'x' }],
    ['hash', { ...seed(), serverSeedHash: 'x' }],
    ['client seed', { ...seed(), clientSeed: '!' }],
    ['rounds', { ...seed(), rounds: -2 }],
  ])('rejects a bad %s', (_, entry) => {
    expect(validateRevealed([entry])).toBeNull();
  });
});

describe('loadRoundLog / saveActiveRounds', () => {
  it('defaults when empty, round-trips, purges corrupt keys', () => {
    const backend = createMemoryBackend();
    const storage = createStorage({ backend });
    expect(loadRoundLog(storage)).toEqual({ activeRounds: [], history: [], revealed: [] });

    saveActiveRounds(storage, [validateActiveRound(active())!]);
    storage.write(HISTORY_KEY, [record()]);
    storage.write(REVEALED_KEY, [seed()]);
    expect(loadRoundLog(storage)).toEqual({ activeRounds: [active()], history: [record()], revealed: [seed()] });

    saveActiveRounds(storage, []);
    expect(storage.read(ACTIVE_ROUND_KEY, validateActiveRounds, null)).toBeNull();

    storage.write(HISTORY_KEY, [{ broken: true }]);
    expect(loadRoundLog(storage).history).toEqual([]);
  });
});
