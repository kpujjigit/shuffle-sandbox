import { describe, expect, it } from 'vitest';
import { STARTING_BALANCE } from '../../core/math';
import {
  SANDBOX_STATE_KEY,
  createDefaultSandboxState,
  hardResetSandboxState,
  loadSandboxState,
  saveSandboxState,
  validateSandboxState,
} from '../sandboxState';
import { DEFAULT_PREFIX, createMemoryBackend, createStorage } from '../storage';

const valid = () => ({
  version: 1,
  balance: 1234.56,
  sessionStartBalance: 10_000,
  serverSeed: 'a'.repeat(64),
  clientSeed: 'my-seed_1',
  nonce: 7,
  settings: { sound: false, haptics: true },
});

describe('createDefaultSandboxState', () => {
  it('starts at 10,000.00 with fresh CSPRNG seeds and nonce 0', () => {
    const s = createDefaultSandboxState();
    expect(s.balance).toBe(STARTING_BALANCE);
    expect(s.sessionStartBalance).toBe(STARTING_BALANCE);
    expect(s.serverSeed).toMatch(/^[0-9a-f]{64}$/);
    expect(s.clientSeed).toMatch(/^[0-9a-f]{32}$/);
    expect(s.nonce).toBe(0);
    expect(validateSandboxState(s)).toEqual(s);
  });
});

describe('validateSandboxState', () => {
  it('accepts a well-formed state and strips unknown fields', () => {
    expect(validateSandboxState({ ...valid(), extra: 'x' })).toEqual(valid());
  });

  it.each([
    ['not an object', 5],
    ['null', null],
    ['an array', []],
    ['wrong version', { ...valid(), version: 2 }],
    ['NaN balance', { ...valid(), balance: Number.NaN }],
    ['Infinity balance', { ...valid(), balance: Number.POSITIVE_INFINITY }],
    ['negative balance', { ...valid(), balance: -1 }],
    ['string balance', { ...valid(), balance: '100' }],
    ['bad session start', { ...valid(), sessionStartBalance: null }],
    ['short server seed', { ...valid(), serverSeed: 'abc' }],
    ['non-string server seed', { ...valid(), serverSeed: 1 }],
    ['bad client seed chars', { ...valid(), clientSeed: 'no spaces' }],
    ['long client seed', { ...valid(), clientSeed: 'x'.repeat(65) }],
    ['non-string client seed', { ...valid(), clientSeed: 1 }],
    ['fractional nonce', { ...valid(), nonce: 1.5 }],
    ['negative nonce', { ...valid(), nonce: -1 }],
    ['missing settings', { ...valid(), settings: undefined }],
    ['bad sound flag', { ...valid(), settings: { sound: 'yes', haptics: true } }],
    ['bad haptics flag', { ...valid(), settings: { sound: true, haptics: 1 } }],
  ])('rejects %s', (_label, input) => {
    expect(validateSandboxState(input)).toBeNull();
  });
});

describe('load / save / reset', () => {
  it('creates and persists defaults when nothing is stored', () => {
    const backend = createMemoryBackend();
    const storage = createStorage({ backend });
    const state = loadSandboxState(storage);
    expect(state.balance).toBe(STARTING_BALANCE);
    expect(loadSandboxState(storage)).toEqual(state);
  });

  it('round-trips saved state', () => {
    const storage = createStorage({ backend: createMemoryBackend() });
    expect(saveSandboxState(storage, validateSandboxState(valid())!)).toBe(true);
    expect(loadSandboxState(storage)).toEqual(valid());
  });

  it('recovers from corrupted storage by re-initialising defaults', () => {
    const backend = createMemoryBackend();
    backend.setItem(`${DEFAULT_PREFIX}${SANDBOX_STATE_KEY}`, '{"version":1,"balance":"NaN"}');
    const state = loadSandboxState(createStorage({ backend }));
    expect(state.balance).toBe(STARTING_BALANCE);
    expect(state.nonce).toBe(0);
  });

  it('hard reset wipes prefixed keys and issues new seeds', () => {
    const backend = createMemoryBackend();
    const storage = createStorage({ backend });
    saveSandboxState(storage, validateSandboxState(valid())!);
    storage.write('history', [1, 2, 3]);
    const reset = hardResetSandboxState(storage);
    expect(reset.balance).toBe(STARTING_BALANCE);
    expect(reset.serverSeed).not.toBe(valid().serverSeed);
    expect(storage.read('history', (v) => (Array.isArray(v) ? v : null), null)).toBeNull();
  });
});
