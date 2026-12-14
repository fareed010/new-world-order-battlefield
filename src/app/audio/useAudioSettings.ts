'use client';

import { useSyncExternalStore } from 'react';
import { getAudioSettings, getPlayInBackground, getServerAudioSettings, subscribeAudioSettings, type AudioSettings } from './settings';

/** Audio settings for the settings UI (UI state only; never game state). */
export function useAudioSettings(): AudioSettings {
  return useSyncExternalStore(subscribeAudioSettings, getAudioSettings, getServerAudioSettings);
}

/** "Play audio in background" (UI state only). */
export function usePlayInBackground(): boolean {
  return useSyncExternalStore(subscribeAudioSettings, getPlayInBackground, () => false);
}
