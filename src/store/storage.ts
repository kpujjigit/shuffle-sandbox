/**
 * Thin, validated wrapper over localStorage (docs/SECURITY.md §3.1).
 *
 * - Every value is namespaced under a key prefix and stored as JSON.
 * - Reads go through a validator. Unparseable or invalid data is purged and
 *   the caller's fallback is returned, so corrupted storage never crashes boot.
 * - If localStorage is missing or throws (private mode, quota, disabled), the
 *   helper silently falls back to an in-memory backend for the session.
 *
 * IndexedDB is intentionally deferred; this interface is the seam where an
 * IndexedDB-backed implementation can be swapped in later.
 */

export interface KeyValueBackend {
  readonly length: number;
  key(index: number): string | null;
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

/** Returns the typed value, or null when `value` is not acceptable. */
export type Validator<T> = (value: unknown) => T | null;

export interface StorageHelper {
  /** True when values persist across reloads (a real localStorage was found). */
  readonly persistent: boolean;
  read<T>(key: string, validate: Validator<T>, fallback: T): T;
  write(key: string, value: unknown): boolean;
  remove(key: string): void;
  /** Removes every key under this helper's prefix, leaving other keys alone. */
  clear(): void;
}

export const DEFAULT_PREFIX = 'shuffle-sandbox:';
const PROBE_KEY = '__shuffle-sandbox-probe__';

/** Simple in-memory backend with the same contract as window.localStorage. */
export function createMemoryBackend(): KeyValueBackend {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    key: (index) => [...map.keys()][index] ?? null,
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => {
      map.set(key, String(value));
    },
    removeItem: (key) => {
      map.delete(key);
    },
  };
}

/** Returns window.localStorage if it exists and accepts a write, else null. */
export function detectLocalStorage(): KeyValueBackend | null {
  try {
    const candidate = (globalThis as { localStorage?: KeyValueBackend }).localStorage;
    if (!candidate) return null;
    candidate.setItem(PROBE_KEY, '1');
    candidate.removeItem(PROBE_KEY);
    return candidate;
  } catch {
    return null;
  }
}

export function createStorage(
  options: { backend?: KeyValueBackend; prefix?: string } = {},
): StorageHelper {
  const detected = options.backend ?? detectLocalStorage();
  const backend = detected ?? createMemoryBackend();
  const prefix = options.prefix ?? DEFAULT_PREFIX;
  const full = (key: string) => `${prefix}${key}`;

  const remove = (key: string): void => {
    try {
      backend.removeItem(full(key));
    } catch {
      // Nothing more we can do; the next write will overwrite it.
    }
  };

  return {
    persistent: detected !== null,

    read<T>(key: string, validate: Validator<T>, fallback: T): T {
      let raw: string | null;
      try {
        raw = backend.getItem(full(key));
      } catch {
        return fallback;
      }
      if (raw === null) return fallback;
      try {
        const valid = validate(JSON.parse(raw) as unknown);
        if (valid !== null) return valid;
      } catch {
        // Fall through to purge.
      }
      remove(key);
      return fallback;
    },

    write(key: string, value: unknown): boolean {
      try {
        backend.setItem(full(key), JSON.stringify(value));
        return true;
      } catch {
        return false;
      }
    },

    remove,

    clear(): void {
      try {
        const keys: string[] = [];
        for (let i = 0; i < backend.length; i++) {
          const k = backend.key(i);
          if (k !== null && k.startsWith(prefix)) keys.push(k);
        }
        for (const k of keys) backend.removeItem(k);
      } catch {
        // Ignore: a failing backend has nothing we can clear.
      }
    },
  };
}
