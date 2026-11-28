import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_PREFIX, createMemoryBackend, createStorage, detectLocalStorage } from '../storage';
import type { KeyValueBackend } from '../storage';

const isNumber = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);

function throwingBackend(): KeyValueBackend {
  const fail = () => {
    throw new Error('blocked');
  };
  return {
    get length(): number {
      return fail();
    },
    key: fail,
    getItem: fail,
    setItem: fail,
    removeItem: fail,
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('memory backend', () => {
  it('behaves like localStorage', () => {
    const b = createMemoryBackend();
    expect(b.getItem('a')).toBeNull();
    b.setItem('a', '1');
    expect(b.getItem('a')).toBe('1');
    expect(b.length).toBe(1);
    expect(b.key(0)).toBe('a');
    expect(b.key(5)).toBeNull();
    b.removeItem('a');
    expect(b.length).toBe(0);
  });
});

describe('detectLocalStorage', () => {
  it('returns null when localStorage is missing', () => {
    vi.stubGlobal('localStorage', undefined);
    expect(detectLocalStorage()).toBeNull();
  });

  it('returns null when localStorage throws on write', () => {
    vi.stubGlobal('localStorage', throwingBackend());
    expect(detectLocalStorage()).toBeNull();
  });

  it('returns a working localStorage and cleans up the probe', () => {
    const b = createMemoryBackend();
    vi.stubGlobal('localStorage', b);
    expect(detectLocalStorage()).toBe(b);
    expect(b.length).toBe(0);
  });
});

describe('createStorage', () => {
  it('uses detected localStorage by default and reports persistence', () => {
    const b = createMemoryBackend();
    vi.stubGlobal('localStorage', b);
    const s = createStorage();
    expect(s.persistent).toBe(true);
    s.write('x', 5);
    expect(b.getItem(`${DEFAULT_PREFIX}x`)).toBe('5');
  });

  it('falls back to memory when no localStorage is available', () => {
    vi.stubGlobal('localStorage', undefined);
    const s = createStorage();
    expect(s.persistent).toBe(false);
    expect(s.write('x', 5)).toBe(true);
    expect(s.read('x', isNumber, 0)).toBe(5);
  });

  it('round-trips validated JSON under the prefix', () => {
    const b = createMemoryBackend();
    const s = createStorage({ backend: b, prefix: 'p:' });
    expect(s.read('n', isNumber, 7)).toBe(7);
    s.write('n', 42);
    expect(b.getItem('p:n')).toBe('42');
    expect(s.read('n', isNumber, 7)).toBe(42);
    s.remove('n');
    expect(s.read('n', isNumber, 7)).toBe(7);
  });

  it('purges invalid or unparseable values and returns the fallback', () => {
    const b = createMemoryBackend();
    const s = createStorage({ backend: b });
    b.setItem(`${DEFAULT_PREFIX}bad`, '"not a number"');
    expect(s.read('bad', isNumber, 1)).toBe(1);
    expect(b.getItem(`${DEFAULT_PREFIX}bad`)).toBeNull();
    b.setItem(`${DEFAULT_PREFIX}junk`, '{oops');
    expect(s.read('junk', isNumber, 2)).toBe(2);
    expect(b.getItem(`${DEFAULT_PREFIX}junk`)).toBeNull();
    b.setItem(`${DEFAULT_PREFIX}nan`, 'null');
    expect(s.read('nan', isNumber, 3)).toBe(3);
  });

  it('clears only its own prefix', () => {
    const b = createMemoryBackend();
    const s = createStorage({ backend: b });
    s.write('a', 1);
    s.write('b', 2);
    b.setItem('other-app', 'keep');
    s.clear();
    expect(b.length).toBe(1);
    expect(b.getItem('other-app')).toBe('keep');
  });

  it('never throws when the backend fails', () => {
    const s = createStorage({ backend: throwingBackend() });
    expect(s.persistent).toBe(true);
    expect(s.read('a', isNumber, 9)).toBe(9);
    expect(s.write('a', 1)).toBe(false);
    expect(() => s.remove('a')).not.toThrow();
    expect(() => s.clear()).not.toThrow();
  });

  it('survives a backend whose removeItem fails while purging', () => {
    const b = createMemoryBackend();
    b.setItem(`${DEFAULT_PREFIX}bad`, '{');
    const s = createStorage({
      backend: {
        get length() {
          return b.length;
        },
        key: b.key,
        getItem: b.getItem,
        setItem: b.setItem,
        removeItem: () => {
          throw new Error('x');
        },
      },
    });
    expect(s.read('bad', isNumber, 4)).toBe(4);
  });
});
