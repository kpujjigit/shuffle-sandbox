import { createHmac } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { STARTING_BALANCE } from '../../core/math';
import { minePositionsFromBytes } from '../../core/rng';
import { rebuildMines, rebuildStreak, recoverActiveRound } from '../recoverRound';
import { ACTIVE_ROUND_KEY, type RoundParams } from '../roundLog';
import { createSandboxStore } from '../sandboxStore';
import { createMemoryBackend, createStorage, type StorageHelper } from '../storage';

async function setup() {
  const backend = createMemoryBackend();
  const storage = createStorage({ backend });
  const store = createSandboxStore(storage);
  await store.ready();
  return { backend, storage, store };
}

/** Simulates a reload: a fresh store over the same storage. */
async function reload(storage: StorageHelper) {
  const store = createSandboxStore(storage);
  await store.ready();
  return store;
}

/** The round's first `blocks` HMAC blocks, concatenated (cursor message after block 0). */
function stream(s: { sandbox: { serverSeed: string; clientSeed: string; nonce: number } }, blocks: number) {
  const { serverSeed, clientSeed, nonce } = s.sandbox;
  return Buffer.concat(
    Array.from({ length: blocks }, (_, c) =>
      createHmac('sha256', serverSeed).update(c === 0 ? `${clientSeed}:${nonce}` : `${clientSeed}:${nonce}:${c}`).digest(),
    ),
  );
}

function block(s: { sandbox: { serverSeed: string; clientSeed: string; nonce: number } }) {
  return createHmac('sha256', s.sandbox.serverSeed).update(`${s.sandbox.clientSeed}:${s.sandbox.nonce}`).digest();
}

describe('recoverActiveRound', () => {
  it('does nothing without an active round', async () => {
    const { store } = await setup();
    expect(await recoverActiveRound(store)).toBeNull();
    expect(store.getState().history).toEqual([]);
  });

  it('settles an interrupted Classic flip with its predetermined outcome', async () => {
    const { storage, store } = await setup();
    const outcome = block(store.getState())[0]! < 128 ? 0 : 1;
    store.beginRound('coinflip', 10, { mode: 'classic', pick: 0 });

    const after = await reload(storage);
    expect(after.getState().roundActive).toBe(true);
    expect(await recoverActiveRound(after)).toBeNull();
    const s = after.getState();
    expect(s.roundActive).toBe(false);
    expect(s.history[0]).toMatchObject({ nonce: 0, outcome: [outcome], win: outcome === 0, params: { mode: 'classic', pick: 0 } });
    expect(s.sandbox.balance).toBe(outcome === 0 ? 10_009.6 : 9_990);
    expect(storage.read(ACTIVE_ROUND_KEY, () => 1, null)).toBeNull();
  });

  it('settles an interrupted Target round', async () => {
    const { storage, store } = await setup();
    const sides = [...block(store.getState())].slice(0, 4).map((b) => (b < 128 ? 0 : 1));
    store.beginRound('coinflip', 10, { mode: 'target', pick: 1, flips: 4, minHits: 1 });
    const after = await reload(storage);
    await recoverActiveRound(after);
    expect(after.getState().history[0]).toMatchObject({ outcome: sides, params: { mode: 'target', flips: 4, minHits: 1, pick: 1 } });
  });

  it('settles an interrupted Dice roll', async () => {
    const { storage, store } = await setup();
    const roll = Math.floor((block(store.getState()).readUInt32BE(0) / 2 ** 32) * 10_000) / 100;
    store.beginRound('dice', 10, { winChance: 50, direction: 'over' });
    const after = await reload(storage);
    await recoverActiveRound(after);
    expect(after.getState().history[0]).toMatchObject({ gameId: 'dice', outcome: [roll], win: roll > 49.99 });
  });

  it.each<[string, 'coinflip' | 'dice', RoundParams]>([
    ['dice without direction', 'dice', { winChance: 50 }],
    ['dice without win chance', 'dice', { direction: 'under' }],
    ['flip without pick', 'coinflip', { mode: 'classic' }],
    ['unknown mode', 'coinflip', { mode: 'other', pick: 0 }],
    ['target without counts', 'coinflip', { mode: 'target', pick: 0, flips: 2 }],
    ['target with bad counts', 'coinflip', { mode: 'target', pick: 0, flips: 2, minHits: 1.5 }],
  ])('refunds a round with unusable params (%s)', async (_, game, params) => {
    const { storage, store } = await setup();
    store.beginRound(game, 25, params);
    const after = await reload(storage);
    expect(await recoverActiveRound(after)).toBeNull();
    expect(after.getState()).toMatchObject({ roundActive: false, history: [] });
    expect(after.getState().sandbox).toMatchObject({ balance: STARTING_BALANCE, nonce: 1 });
  });

  it('refunds when outcome generation throws', async () => {
    const { storage, store } = await setup();
    store.beginRound('coinflip', 25, { mode: 'target', pick: 0, flips: 99, minHits: 1 });
    const after = await reload(storage);
    await recoverActiveRound(after);
    expect(after.getState().sandbox.balance).toBe(STARTING_BALANCE);
  });

  describe('streaks', () => {
    async function streakWithPicks(count: number, correct: boolean) {
      const { storage, store } = await setup();
      const sides = [...block(store.getState())].slice(0, 20).map((b) => (b < 128 ? 0 : 1) as 0 | 1);
      store.beginRound('coinflip', 10, { mode: 'streak' });
      for (let i = 0; i < count; i++) store.recordPick(correct ? sides[i]! : ((1 - sides[i]!) as 0 | 1));
      return { storage, sides };
    }

    it('resumes a live streak at the same step', async () => {
      const { storage, sides } = await streakWithPicks(3, true);
      const after = await reload(storage);
      const resumed = await recoverActiveRound(after);
      expect(resumed).toMatchObject({ kind: 'streak', state: { step: 3, status: 'active', sides } });
      expect(after.getState().roundActive).toBe(true);
    });

    it('resumes a streak that had not flipped yet', async () => {
      const { storage } = await streakWithPicks(0, true);
      const resumed = await recoverActiveRound(await reload(storage));
      expect(resumed).toMatchObject({ kind: 'streak', state: { step: 0, status: 'active' } });
    });

    it('settles a streak whose last recorded pick lost', async () => {
      const { storage } = await streakWithPicks(1, false);
      const after = await reload(storage);
      expect(await recoverActiveRound(after)).toBeNull();
      expect(after.getState().history[0]).toMatchObject({ win: false, payout: 0, params: { mode: 'streak', steps: 0 } });
    });

    it('settles a completed 20-step streak at 1.96^20', async () => {
      const { storage } = await streakWithPicks(20, true);
      const after = await reload(storage);
      expect(await recoverActiveRound(after)).toBeNull();
      expect(after.getState().history[0]).toMatchObject({ win: true, multiplier: 700_037.69, params: { steps: 20 } });
    });

    it('ignores picks recorded after the streak ended', async () => {
      const { storage, store } = await setup();
      const first = block(store.getState())[0]! < 128 ? 0 : 1;
      store.beginRound('coinflip', 10, { mode: 'streak' });
      store.recordPick((1 - first) as 0 | 1);
      store.recordPick(0);
      const round = (await reload(storage)).getState().activeRound!;
      expect(await rebuildStreak(round)).toMatchObject({ status: 'lost', step: 0 });
    });
  });

  it('refunds a streak whose saved pick is not a coin side', async () => {
    const { storage, store } = await setup();
    store.beginRound('coinflip', 10, { mode: 'streak' });
    store.recordPick(7);
    const after = await reload(storage);
    expect(await recoverActiveRound(after)).toBeNull();
    expect(after.getState()).toMatchObject({ roundActive: false, history: [] });
    expect(after.getState().sandbox.balance).toBe(STARTING_BALANCE);
  });

  describe('mines', () => {
    async function minesRound(mines: number) {
      const { storage, store } = await setup();
      const positions = minePositionsFromBytes(stream(store.getState(), 3), mines);
      store.beginRound('mines', 10, { mines });
      const safe = Array.from({ length: 25 }, (_, i) => i).filter((t) => !positions.includes(t));
      return { storage, store, positions, safe };
    }

    it('resumes a live board with its opened gems', async () => {
      const { storage, store, safe } = await minesRound(3);
      store.recordPick(safe[0]!);
      store.recordPick(safe[1]!);
      const after = await reload(storage);
      const resumed = await recoverActiveRound(after);
      expect(resumed).toMatchObject({ kind: 'mines', state: { mines: 3, revealed: [safe[0], safe[1]], status: 'active' } });
      expect(after.getState().roundActive).toBe(true);
    });

    it('resumes a board with nothing opened yet', async () => {
      const { storage } = await minesRound(5);
      expect(await recoverActiveRound(await reload(storage))).toMatchObject({ kind: 'mines', state: { revealed: [] } });
    });

    it('settles a board whose last pick hit a mine', async () => {
      const { storage, store, positions, safe } = await minesRound(3);
      store.recordPick(safe[0]!);
      store.recordPick(positions[2]!);
      const after = await reload(storage);
      expect(await recoverActiveRound(after)).toBeNull();
      expect(after.getState().history[0]).toMatchObject({
        gameId: 'mines',
        win: false,
        payout: 0,
        params: { mines: 3, gems: 1 },
        outcome: positions,
      });
    });

    it('settles a cleared board at the top multiplier', async () => {
      const { storage, store, safe } = await minesRound(24);
      store.recordPick(safe[0]!);
      const after = await reload(storage);
      expect(await recoverActiveRound(after)).toBeNull();
      expect(after.getState().history[0]).toMatchObject({ win: true, multiplier: 24.5, payout: 245, params: { gems: 1 } });
    });

    it.each([
      ['missing', {}],
      ['zero', { mines: 0 }],
      ['too many', { mines: 25 }],
      ['fraction', { mines: 2.5 }],
    ])('refunds a board with a %s mine count', async (_, params) => {
      const { storage, store } = await setup();
      store.beginRound('mines', 10, params);
      const round = store.getState().activeRound!;
      await expect(rebuildMines(round)).rejects.toThrow(/mines count/);
      const after = await reload(storage);
      expect(await recoverActiveRound(after)).toBeNull();
      expect(after.getState().sandbox.balance).toBe(STARTING_BALANCE);
    });

    it('refunds a board with a repeated pick', async () => {
      const { storage, store, safe } = await minesRound(3);
      store.recordPick(safe[0]!);
      store.recordPick(safe[0]!);
      const after = await reload(storage);
      expect(await recoverActiveRound(after)).toBeNull();
      expect(after.getState()).toMatchObject({ roundActive: false, history: [] });
    });
  });

  describe('plinko', () => {
    it('settles every ball that was still in the air', async () => {
      const { storage, store } = await setup();
      const first = [...block(store.getState())].slice(0, 8).map((b) => (b >= 128 ? 1 : 0));
      store.beginRound('plinko', 10, { rows: 8, risk: 'low' });
      store.beginRound('plinko', 10, { rows: 16, risk: 'high' });
      const after = await reload(storage);
      expect(after.getState().activeRounds).toHaveLength(2);
      expect(await recoverActiveRound(after)).toBeNull();
      const s = after.getState();
      expect(s.roundActive).toBe(false);
      expect(s.history).toHaveLength(2);
      const byNonce = [...s.history].sort((a, b) => a.nonce - b.nonce);
      expect(byNonce[0]).toMatchObject({ gameId: 'plinko', outcome: first, params: { rows: 8, risk: 'low' } });
      expect(byNonce[1]!.outcome).toHaveLength(16);
    });

    it.each([
      ['bad rows', { rows: 9, risk: 'low' }],
      ['bad risk', { rows: 8, risk: 'extreme' }],
    ])('refunds a ball with %s', async (_, params) => {
      const { storage, store } = await setup();
      store.beginRound('plinko', 10, params);
      const after = await reload(storage);
      await recoverActiveRound(after);
      expect(after.getState()).toMatchObject({ roundActive: false, history: [] });
      expect(after.getState().sandbox.balance).toBe(STARTING_BALANCE);
    });
  });

  it('recordPick is a no-op without an active round', async () => {
    const { store } = await setup();
    const listener = vi.fn();
    store.subscribe(listener);
    store.recordPick(0);
    expect(listener).not.toHaveBeenCalled();
  });
});
