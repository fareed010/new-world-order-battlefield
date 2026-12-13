'use client';

import { useCallback, useSyncExternalStore } from 'react';
import { firstSprite, getSpriteUrl, subscribeSprites } from './sprites';

const serverSnapshot = () => null;

/**
 * Object URL of a (recoloured) sprite SVG for a plain <img>, or null until it is loaded / if none
 * of `keys` exist. Pass candidates in preference order ("units/x_se", "units/base_se").
 */
export function useSpriteUrl(keys: string | readonly string[], color: string | null = null): string | null {
  const list = typeof keys === 'string' ? keys : keys.join('\n');
  const snapshot = useCallback(() => {
    const k = firstSprite(list.split('\n'));
    return k ? getSpriteUrl(k, color) : null;
  }, [list, color]);
  return useSyncExternalStore(subscribeSprites, snapshot, serverSnapshot);
}
