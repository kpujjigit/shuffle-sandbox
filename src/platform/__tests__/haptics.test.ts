import { describe, expect, it, vi } from 'vitest';
import {
  NATIVE_HAPTICS,
  WEB_PATTERNS,
  createNativeDriver,
  createWebDriver,
  isNativeShell,
  noopDriver,
  selectDriver,
  type HapticEvent,
  type NativeHapticsModule,
} from '../haptics';

const EVENTS: HapticEvent[] = ['tap', 'reveal', 'bust', 'collect'];
const flush = () => new Promise((r) => setTimeout(r, 0));

function fakeNative(fail?: 'impact' | 'notification') {
  const calls: string[] = [];
  const mod: NativeHapticsModule = {
    Haptics: {
      impact: vi.fn(async ({ style }: { style: string }) => {
        calls.push(`impact:${style}`);
        if (fail === 'impact') throw new Error('no engine');
      }),
      notification: vi.fn(async ({ type }: { type: string }) => {
        calls.push(`notification:${type}`);
        if (fail === 'notification') throw new Error('no engine');
      }),
    },
    ImpactStyle: { Light: 'LIGHT', Medium: 'MEDIUM', Heavy: 'HEAVY' },
    NotificationType: { Success: 'SUCCESS', Warning: 'WARNING', Error: 'ERROR' },
  };
  return { mod, calls };
}

describe('haptic tables', () => {
  it('match docs/DESIGN_SYSTEM.md vibration patterns', () => {
    expect(WEB_PATTERNS).toEqual({ tap: 8, reveal: [10, 20], bust: [40, 30, 40], collect: [15, 15, 30] });
  });
  it('map every event to a native haptic', () => {
    for (const e of EVENTS) expect(NATIVE_HAPTICS[e]).toBeDefined();
  });
});

describe('isNativeShell', () => {
  it('is true only when the Capacitor bridge reports a native platform', () => {
    expect(isNativeShell({ Capacitor: { isNativePlatform: () => true } })).toBe(true);
    expect(isNativeShell({ Capacitor: { isNativePlatform: () => false } })).toBe(false);
    expect(isNativeShell({ Capacitor: {} })).toBe(false);
    expect(isNativeShell({})).toBe(false);
  });
  it('reads globalThis by default (the test runner is not native)', () => {
    expect(isNativeShell()).toBe(false);
  });
});

describe('createWebDriver', () => {
  it('vibrates with the event pattern', () => {
    const vibrate = vi.fn(() => true);
    const play = createWebDriver({ vibrate });
    for (const e of EVENTS) play(e);
    expect(vibrate.mock.calls.map((c) => (c as unknown[])[0])).toEqual(EVENTS.map((e) => WEB_PATTERNS[e]));
  });
  it('swallows a throwing vibrate', () => {
    const play = createWebDriver({
      vibrate: () => {
        throw new Error('blocked');
      },
    });
    expect(() => play('tap')).not.toThrow();
  });
});

describe('createNativeDriver', () => {
  it('plays impacts and notifications, loading the plugin once', async () => {
    const { mod, calls } = fakeNative();
    const load = vi.fn(async () => mod);
    const play = createNativeDriver(load);
    for (const e of EVENTS) play(e);
    await flush();
    expect(load).toHaveBeenCalledTimes(1);
    expect(calls).toEqual(['impact:LIGHT', 'impact:MEDIUM', 'notification:ERROR', 'notification:SUCCESS']);
  });
  it('swallows plugin call failures', async () => {
    for (const fail of ['impact', 'notification'] as const) {
      const { mod } = fakeNative(fail);
      const play = createNativeDriver(async () => mod);
      play('tap');
      play('bust');
      await flush();
    }
  });
  it('goes silent when the plugin fails to load', async () => {
    const load = vi.fn(async (): Promise<NativeHapticsModule> => {
      throw new Error('missing');
    });
    const play = createNativeDriver(load);
    play('tap');
    play('collect');
    await flush();
    expect(load).toHaveBeenCalledTimes(1);
  });
});

describe('selectDriver', () => {
  const loadNative = async () => fakeNative().mod;
  it('prefers native inside the iOS shell', async () => {
    const vibrate = vi.fn(() => true);
    const { mod, calls } = fakeNative();
    selectDriver({ native: true, navigator: { vibrate }, loadNative: async () => mod })('collect');
    await flush();
    expect(calls).toEqual(['notification:SUCCESS']);
    expect(vibrate).not.toHaveBeenCalled();
  });
  it('falls back to navigator.vibrate on the web', () => {
    const vibrate = vi.fn(() => true);
    selectDriver({ native: false, navigator: { vibrate }, loadNative })('tap');
    expect(vibrate).toHaveBeenCalledWith(8);
  });
  it('is a no-op without vibration support (iOS Safari, desktop)', () => {
    expect(selectDriver({ native: false, navigator: {}, loadNative })).toBe(noopDriver);
    expect(selectDriver({ native: false, loadNative })).toBe(noopDriver);
    expect(() => noopDriver('bust')).not.toThrow();
  });
});
