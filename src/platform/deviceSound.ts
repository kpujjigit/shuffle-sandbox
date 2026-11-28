import type { SoundEvent, SoundOptions } from '../core/audio';
import { browserAudioContext, createSoundEngine, type SoundEngine } from './sound';

let engine: SoundEngine | null = null;

function device(): SoundEngine {
  engine ??= createSoundEngine({ createContext: () => browserAudioContext() });
  return engine;
}

/** Plays one procedural sound on this device. The AudioContext is created on first use. */
export function playSound(event: SoundEvent, options?: SoundOptions): void {
  device().play(event, options);
}

/** Mirrors the Settings toggle onto the master gain node. */
export function setSoundMuted(muted: boolean): void {
  device().setMuted(muted);
}
