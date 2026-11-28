/**
 * Persisted sandbox state: bankroll, seeds, nonce and settings
 * (SPEC.md §2, §4; docs/SECURITY.md §3.1).
 */
import { STARTING_BALANCE } from '../core/math';
import { generateClientSeed, generateServerSeed, sanitizeClientSeed } from '../core/rng';
import type { StorageHelper } from './storage';

export const SANDBOX_STATE_KEY = 'state';
export const SANDBOX_STATE_VERSION = 1;

export interface SandboxSettings {
  sound: boolean;
  haptics: boolean;
}

export interface SandboxState {
  version: typeof SANDBOX_STATE_VERSION;
  balance: number;
  /** Balance at the start of the session, for Net P&L. */
  sessionStartBalance: number;
  serverSeed: string;
  clientSeed: string;
  nonce: number;
  settings: SandboxSettings;
}

const HEX_64 = /^[0-9a-f]{64}$/;
const CLIENT_SEED = /^[a-zA-Z0-9_-]{1,64}$/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isFiniteNonNegative(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}

export function createDefaultSandboxState(): SandboxState {
  return {
    version: SANDBOX_STATE_VERSION,
    balance: STARTING_BALANCE,
    sessionStartBalance: STARTING_BALANCE,
    serverSeed: generateServerSeed(),
    clientSeed: generateClientSeed(),
    nonce: 0,
    settings: { sound: true, haptics: true },
  };
}

/** Strict runtime check: returns a clean copy, or null if anything is off. */
export function validateSandboxState(value: unknown): SandboxState | null {
  if (!isRecord(value) || value.version !== SANDBOX_STATE_VERSION) return null;
  const { balance, sessionStartBalance, serverSeed, clientSeed, nonce, settings } = value;
  if (!isFiniteNonNegative(balance) || !isFiniteNonNegative(sessionStartBalance)) return null;
  if (typeof serverSeed !== 'string' || !HEX_64.test(serverSeed)) return null;
  if (typeof clientSeed !== 'string' || !CLIENT_SEED.test(clientSeed)) return null;
  if (!Number.isSafeInteger(nonce) || (nonce as number) < 0) return null;
  if (!isRecord(settings) || typeof settings.sound !== 'boolean' || typeof settings.haptics !== 'boolean') {
    return null;
  }
  return {
    version: SANDBOX_STATE_VERSION,
    balance,
    sessionStartBalance,
    serverSeed,
    clientSeed: sanitizeClientSeed(clientSeed),
    nonce: nonce as number,
    settings: { sound: settings.sound, haptics: settings.haptics },
  };
}

/** Loads saved state, or creates, saves and returns defaults if missing or corrupt. */
export function loadSandboxState(storage: StorageHelper): SandboxState {
  const saved = storage.read(SANDBOX_STATE_KEY, validateSandboxState, null);
  if (saved) return saved;
  const fresh = createDefaultSandboxState();
  storage.write(SANDBOX_STATE_KEY, fresh);
  return fresh;
}

export function saveSandboxState(storage: StorageHelper, state: SandboxState): boolean {
  return storage.write(SANDBOX_STATE_KEY, state);
}

/** Settings-drawer hard reset (SPEC.md §2.2): wipe everything, fresh seeds and balance. */
export function hardResetSandboxState(storage: StorageHelper): SandboxState {
  storage.clear();
  return loadSandboxState(storage);
}
