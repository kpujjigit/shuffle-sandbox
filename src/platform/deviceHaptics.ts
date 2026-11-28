import { isNativeShell, selectDriver, type HapticDriver, type HapticEvent } from './haptics';

let driver: HapticDriver | null = null;

/** Plays one haptic on this device, choosing native, web or no-op on first call. */
export function playHaptic(event: HapticEvent): void {
  driver ??= selectDriver({
    native: isNativeShell(),
    navigator: typeof navigator === 'undefined' ? undefined : navigator,
    loadNative: () => import('@capacitor/haptics'),
  });
  driver(event);
}
