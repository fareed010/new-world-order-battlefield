'use client';

import { useSyncExternalStore } from 'react';
import { getAudioSettings, getServerAudioSettings, subscribeAudioSettings, type AudioSettings } from './settings';

/** Audio settings for the settings UI (UI state only; never game state). */
export function useAudioSettings(): AudioSettings {
  return useSyncExternalStore(subscribeAudioSettings, getAudioSettings, getServerAudioSettings);
}
