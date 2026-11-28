import { createHash } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { STARTING_BALANCE } from '../../core/math';
import { AUDIT_LOG_MAX, PLINKO_MAX_IN_FLIGHT, REVEALED_SEEDS_MAX, createSandboxStore, isValidStake, type RoundTicket } from '../sandboxStore';
import { SANDBOX_STATE_KEY, validateSandboxState } from '../sandboxState';
import { createMemoryBackend, createStorage } from '../storage';

const sha = (s: string) => createHash('sha256').update(s).digest('hex');

async function freshStore() {
  const storage = createStorage({ backend: createMemoryBackend() });
  const store = createSandboxStore(storage);
  await store.ready();
  return { store, storage };
}

const persisted = (storage: ReturnType<typeof createStorage>) =>
  storage.read(SANDBOX_STATE_KEY, validateSandboxState, null);

const lose = { win: false, multiplier: 0, params: {}, outcome: [1] };

describe('isValidStake', () => {
  it.each([
    [1, 10, true],
    [10, 10, true],
    [0.99, 10, false],
    [10.01, 10, false],
    [100_000.01, 1e9, false],
    [Number.NaN, 10, false],
    [1, Number.NaN, false],
  ])('stake %s on balance %s → %s', (bet, balance, ok) => {
    expect(isValidStake(bet, balance)).toBe(ok);
  });
});

describe('createSandboxStore', () => {
  it('loads defaults and publishes the SHA-256 commitment', async () => {
    const { store } = await freshStore();
    const s = store.getState();
    expect(s.sandbox.balance).toBe(STARTING_BALANCE);
    expect(s.serverSeedHash).toBe(sha(s.sandbox.serverSeed));
    expect(s.roundActive).toBe(false);
    expect(s.history).toEqual([]);
  });

  it('refuses rounds until the commitment is ready', () => {
    const store = createSandboxStore(createStorage({ backend: createMemoryBackend() }));
    expect(store.getState().serverSeedHash).toBe('');
    expect(store.beginRound('dice', 10)).toBeNull();
  });

  it('notifies subscribers and stops after unsubscribe', async () => {
    const { store } = await freshStore();
    const listener = vi.fn();
    const off = store.subscribe(listener);
    store.setSetting('sound', false);
    expect(listener).toHaveBeenCalledTimes(1);
    expect(store.getState().sandbox.settings.sound).toBe(false);
    off();
    store.setSetting('haptics', false);
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('deducts the stake and consumes the nonce on begin, credits on settle', async () => {
    const { store, storage } = await freshStore();
    const before = store.getState();
    const ticket = store.beginRound('coinflip', 10.239) as RoundTicket;
    expect(ticket).toMatchObject({
      gameId: 'coinflip',
      bet: 10.23,
      nonce: 0,
      serverSeed: before.sandbox.serverSeed,
      serverSeedHash: before.serverSeedHash,
      clientSeed: before.sandbox.clientSeed,
    });
    expect(store.getState()).toMatchObject({ roundActive: true });
    expect(store.getState().sandbox).toMatchObject({ balance: 9_989.77, nonce: 1 });
    expect(persisted(storage)?.nonce).toBe(1);
    expect(store.beginRound('coinflip', 10)).toBeNull();

    const record = store.settleRound(ticket, { win: true, multiplier: 1.96, params: { mode: 'classic' }, outcome: [0] });
    expect(record).toMatchObject({ id: 1, payout: 20.05, bet: 10.23, nonce: 0, win: true, outcome: [0] });
    const after = store.getState();
    expect(after.sandbox.balance).toBe(10_009.82);
    expect(after.roundActive).toBe(false);
    expect(after.session).toMatchObject({ rounds: 1, wins: 1, netProfit: 9.82, streak: 1 });
    expect(after.history[0]).toBe(record);
    expect(persisted(storage)?.balance).toBe(10_009.82);
  });

  it('rejects stakes above the balance or below the minimum', async () => {
    const { store } = await freshStore();
    expect(store.beginRound('dice', 10_000.01)).toBeNull();
    expect(store.beginRound('dice', 0.5)).toBeNull();
    expect(store.getState().sandbox.nonce).toBe(0);
  });

  it('refunds on cancel but keeps the nonce consumed', async () => {
    const { store } = await freshStore();
    const ticket = store.beginRound('dice', 50) as RoundTicket;
    store.cancelRound(ticket);
    expect(store.getState().sandbox).toMatchObject({ balance: STARTING_BALANCE, nonce: 1 });
    expect(store.getState().roundActive).toBe(false);
  });

  it('keeps the audit log as a ring buffer, newest first', async () => {
    const { store } = await freshStore();
    for (let i = 0; i < AUDIT_LOG_MAX + 2; i++) {
      store.settleRound(store.beginRound('dice', 1) as RoundTicket, lose);
      if (store.getState().sandbox.balance < 100) store.reload();
    }
    const { history } = store.getState();
    expect(history).toHaveLength(AUDIT_LOG_MAX);
    expect(history[0]?.nonce).toBe(AUDIT_LOG_MAX + 1);
  });

  it('reloads only below 100.00', async () => {
    const { store } = await freshStore();
    expect(store.reload()).toBe(false);
    store.settleRound(store.beginRound('dice', 9_950) as RoundTicket, lose);
    expect(store.getState().sandbox.balance).toBe(50);
    expect(store.reload()).toBe(true);
    expect(store.getState().sandbox.balance).toBe(10_050);
    expect(store.getState().session.netProfit).toBe(-9_950);
  });

  it('sanitizes client seeds and blocks changes mid-round', async () => {
    const { store } = await freshStore();
    expect(store.setClientSeed('my_seed-1')).toBe('my_seed-1');
    expect(store.getState().sandbox.clientSeed).toBe('my_seed-1');
    expect(store.setClientSeed('bad seed!')).toMatch(/^[0-9a-f]{32}$/);
    const ticket = store.beginRound('dice', 1) as RoundTicket;
    expect(store.setClientSeed('other')).toBeNull();
    store.cancelRound(ticket);
  });

  it('rotates the server seed: reveals the old one, resets the nonce, commits a new hash', async () => {
    const { store } = await freshStore();
    const old = store.getState();
    store.settleRound(store.beginRound('dice', 1) as RoundTicket, lose);
    const revealed = await store.rotateServerSeed();
    expect(revealed).toEqual({
      serverSeed: old.sandbox.serverSeed,
      serverSeedHash: old.serverSeedHash,
      clientSeed: old.sandbox.clientSeed,
      rounds: 1,
    });
    const now = store.getState();
    expect(now.sandbox.serverSeed).not.toBe(old.sandbox.serverSeed);
    expect(now.sandbox.nonce).toBe(0);
    expect(now.serverSeedHash).toBe(sha(now.sandbox.serverSeed));
    expect(now.revealed[0]).toEqual(revealed);
  });

  it('refuses rotation mid-round or while a hash is pending, and caps revealed seeds', async () => {
    const { store } = await freshStore();
    const ticket = store.beginRound('dice', 1) as RoundTicket;
    expect(await store.rotateServerSeed()).toBeNull();
    store.cancelRound(ticket);

    const pending = store.rotateServerSeed();
    expect(await store.rotateServerSeed()).toBeNull();
    await pending;

    for (let i = 0; i < REVEALED_SEEDS_MAX + 1; i++) await store.rotateServerSeed();
    expect(store.getState().revealed).toHaveLength(REVEALED_SEEDS_MAX);
  });

  it('ignores a stale hash when the seed changed while hashing', async () => {
    const storage = createStorage({ backend: createMemoryBackend() });
    const store = createSandboxStore(storage);
    const reset = store.hardReset();
    await reset;
    const s = store.getState();
    expect(s.serverSeedHash).toBe(sha(s.sandbox.serverSeed));
  });

  it('hard reset wipes balance, seeds, session and history', async () => {
    const { store, storage } = await freshStore();
    const oldSeed = store.getState().sandbox.serverSeed;
    store.settleRound(store.beginRound('dice', 500) as RoundTicket, lose);
    await store.rotateServerSeed();
    await store.hardReset();
    const s = store.getState();
    expect(s.sandbox.balance).toBe(STARTING_BALANCE);
    expect(s.sandbox.nonce).toBe(0);
    expect(s.sandbox.serverSeed).not.toBe(oldSeed);
    expect(s.history).toEqual([]);
    expect(s.revealed).toEqual([]);
    expect(s.session.rounds).toBe(0);
    expect(s.serverSeedHash).toBe(sha(s.sandbox.serverSeed));
    expect(persisted(storage)?.serverSeed).toBe(s.sandbox.serverSeed);
    const record = store.settleRound(store.beginRound('dice', 1) as RoundTicket, lose);
    expect(record.id).toBe(1);
  });
});

describe('persistence across reloads', () => {
  it('keeps the round log, revealed seeds and record ids', async () => {
    const { store, storage } = await freshStore();
    store.settleRound(store.beginRound('dice', 1, { winChance: 50, direction: 'under' }) as RoundTicket, lose);
    store.settleRound(store.beginRound('dice', 1) as RoundTicket, lose);
    const revealed = await store.rotateServerSeed();

    const again = createSandboxStore(storage);
    await again.ready();
    const s = again.getState();
    expect(s.history.map((r) => r.id)).toEqual([2, 1]);
    expect(s.history[1]?.nonce).toBe(0);
    expect(s.revealed).toEqual([revealed]);
    expect(s.roundActive).toBe(false);
    const next = again.settleRound(again.beginRound('dice', 1) as RoundTicket, lose);
    expect(next.id).toBe(3);
  });

  it('persists the active round until it settles', async () => {
    const { store, storage } = await freshStore();
    const ticket = store.beginRound('coinflip', 5, { mode: 'streak' }) as RoundTicket;
    store.recordPick(1);
    const mid = createSandboxStore(storage).getState();
    expect(mid.activeRound).toEqual({ ticket, params: { mode: 'streak' }, picks: [1] });
    expect(mid.roundActive).toBe(true);
    store.settleRound(ticket, lose);
    expect(createSandboxStore(storage).getState().activeRound).toBeNull();
  });
});

describe('concurrent Plinko balls', () => {
  it('lets Plinko balls share the air, each with its own nonce, settling in any order', async () => {
    const { store, storage } = await freshStore();
    const a = store.beginRound('plinko', 10, { rows: 8, risk: 'low' }) as RoundTicket;
    const b = store.beginRound('plinko', 10, { rows: 8, risk: 'low' }) as RoundTicket;
    expect([a.nonce, b.nonce]).toEqual([0, 1]);
    expect(store.getState()).toMatchObject({ roundActive: true, activeRound: { ticket: a } });
    expect(store.getState().activeRounds).toHaveLength(2);
    expect(store.getState().sandbox.balance).toBe(STARTING_BALANCE - 20);
    expect(createSandboxStore(storage).getState().activeRounds).toHaveLength(2);

    store.settleRound(b, { win: true, multiplier: 2.1, params: {}, outcome: [1] });
    expect(store.getState().activeRounds.map((r) => r.ticket.nonce)).toEqual([0]);
    store.cancelRound(a);
    expect(store.getState()).toMatchObject({ roundActive: false, activeRound: null });
    expect(store.getState().sandbox.balance).toBe(STARTING_BALANCE + 11);
  });

  it('caps balls in flight and keeps other games exclusive', async () => {
    const { store } = await freshStore();
    for (let i = 0; i < PLINKO_MAX_IN_FLIGHT; i++) expect(store.beginRound('plinko', 1)).not.toBeNull();
    expect(store.beginRound('plinko', 1)).toBeNull();
    expect(store.beginRound('mines', 1)).toBeNull();

    const other = await freshStore();
    other.store.beginRound('mines', 1, { mines: 3 });
    expect(other.store.beginRound('plinko', 1)).toBeNull();
  });

  it('ignores recordPick while several balls are in the air', async () => {
    const { store } = await freshStore();
    store.beginRound('plinko', 1);
    store.beginRound('plinko', 1);
    const before = store.getState();
    store.recordPick(3);
    expect(store.getState()).toBe(before);
  });
});
