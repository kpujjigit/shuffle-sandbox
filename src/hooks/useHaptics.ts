import { useCallback, useEffect, useRef } from 'react';
import { playHaptic } from '../platform/deviceHaptics';
import type { HapticEvent } from '../platform/haptics';
import { useSandbox } from './useSandboxStore';

/** Returns a stable haptic trigger that respects the Settings toggle. */
export function useHaptics(): (event: HapticEvent) => void {
  const { sandbox } = useSandbox();
  const enabled = useRef(sandbox.settings.haptics);
  useEffect(() => {
    enabled.current = sandbox.settings.haptics;
  }, [sandbox.settings.haptics]);
  return useCallback((event: HapticEvent) => {
    if (enabled.current) playHaptic(event);
  }, []);
}
