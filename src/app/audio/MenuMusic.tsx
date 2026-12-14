'use client';

import { useEffect } from 'react';
import { MENU_PRELOAD, getAudio, type MusicScene } from './engine';

/**
 * Sets the music scene while mounted (home, lobby, skirmish setup: 'menu'). The menu loop only
 * starts after the first user gesture. Renders nothing.
 */
export default function MenuMusic({ scene = 'menu' }: { scene?: MusicScene }) {
  useEffect(() => {
    const audio = getAudio();
    audio.preload(MENU_PRELOAD);
    audio.setMusicScene(scene);
  }, [scene]);
  return null;
}
