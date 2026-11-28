import { useCallback, useEffect, useRef } from 'react';
import type { SoundEvent, SoundOptions } from '../core/audio';
import { playSound, setSoundMuted } from '../platform/deviceSound';
import { useSandbox } from './useSandboxStore';

/** Returns a stable sound trigger that respects the Settings sound toggle. */
export function useSound(): (event: SoundEvent, options?: SoundOptions) => void {
  const { sandbox } = useSandbox();
  const enabled = useRef(sandbox.settings.sound);
  useEffect(() => {
    enabled.current = sandbox.settings.sound;
    setSoundMuted(!sandbox.settings.sound);
  }, [sandbox.settings.sound]);
  return useCallback((event: SoundEvent, options?: SoundOptions) => {
    if (enabled.current) playSound(event, options);
  }, []);
}
