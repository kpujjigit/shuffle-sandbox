/**
 * Haptic feedback (docs/DESIGN_SYSTEM.md "Procedural Audio & Haptics", docs/IOS.md).
 *
 * Three back ends, picked once at first use:
 * - Native: inside the Capacitor iOS shell, the Taptic Engine via @capacitor/haptics.
 *   The plugin is loaded lazily, so the PWA bundle never runs it.
 * - Web: navigator.vibrate() with the DESIGN_SYSTEM patterns (Android browsers).
 * - None: a silent no-op (iOS Safari, desktop), so callers never need to check.
 *
 * Nothing here touches the network: the native bridge is an in-process WebKit
 * message handler, not a fetch.
 */

export type HapticEvent = 'tap' | 'reveal' | 'bust' | 'collect';

/** navigator.vibrate() patterns, verbatim from docs/DESIGN_SYSTEM.md. */
export const WEB_PATTERNS: Readonly<Record<HapticEvent, number | readonly number[]>> = {
  tap: 8,
  reveal: [10, 20],
  bust: [40, 30, 40],
  collect: [15, 15, 30],
};

/** Taptic Engine equivalents of the web patterns. Keys name @capacitor/haptics enum members. */
export type NativeHaptic =
  | { kind: 'impact'; style: 'Light' | 'Medium' | 'Heavy' }
  | { kind: 'notification'; type: 'Success' | 'Warning' | 'Error' };

export const NATIVE_HAPTICS: Readonly<Record<HapticEvent, NativeHaptic>> = {
  tap: { kind: 'impact', style: 'Light' },
  reveal: { kind: 'impact', style: 'Medium' },
  bust: { kind: 'notification', type: 'Error' },
  collect: { kind: 'notification', type: 'Success' },
};

/** The slice of @capacitor/haptics this module uses. S and N are the plugin's enum types. */
export interface NativeHapticsModule<S = string, N = string> {
  Haptics: {
    impact(options: { style: S }): Promise<void>;
    notification(options: { type: N }): Promise<void>;
  };
  ImpactStyle: Record<'Light' | 'Medium' | 'Heavy', S>;
  NotificationType: Record<'Success' | 'Warning' | 'Error', N>;
}

export type HapticDriver = (event: HapticEvent) => void;

interface CapacitorGlobal {
  isNativePlatform?: () => boolean;
}

/** The native shell injects window.Capacitor before any app script runs. */
export function isNativeShell(scope: { Capacitor?: CapacitorGlobal } = globalThis as { Capacitor?: CapacitorGlobal }): boolean {
  return scope.Capacitor?.isNativePlatform?.() === true;
}

export const noopDriver: HapticDriver = () => {};

export function createWebDriver(nav: Pick<Navigator, 'vibrate'>): HapticDriver {
  return (event) => {
    try {
      nav.vibrate(WEB_PATTERNS[event] as number | number[]);
    } catch {
      // Some browsers throw when vibration is blocked by a permissions policy. Feedback is optional.
    }
  };
}

/** Plays through the Taptic Engine. Every failure is swallowed: haptics never block a round. */
export function createNativeDriver<S, N>(load: () => Promise<NativeHapticsModule<S, N>>): HapticDriver {
  let mod: Promise<NativeHapticsModule<S, N> | null> | null = null;
  return (event) => {
    mod ??= load().catch(() => null);
    void mod.then((m) => {
      if (!m) return;
      const spec = NATIVE_HAPTICS[event];
      const call =
        spec.kind === 'impact'
          ? m.Haptics.impact({ style: m.ImpactStyle[spec.style] })
          : m.Haptics.notification({ type: m.NotificationType[spec.type] });
      return call.catch(() => {});
    });
  };
}

export interface HapticEnvironment<S = string, N = string> {
  native: boolean;
  navigator?: Partial<Pick<Navigator, 'vibrate'>>;
  loadNative: () => Promise<NativeHapticsModule<S, N>>;
}

export function selectDriver<S, N>(env: HapticEnvironment<S, N>): HapticDriver {
  if (env.native) return createNativeDriver(env.loadNative);
  const nav = env.navigator;
  if (nav && typeof nav.vibrate === 'function') return createWebDriver(nav as Pick<Navigator, 'vibrate'>);
  return noopDriver;
}
