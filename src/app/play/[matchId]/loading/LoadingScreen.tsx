'use client';

import { useEffect, useRef, useState } from 'react';
import { Deploying } from '@/app/menu/Deploying';
import { reducedMotionNow } from '@/app/shell/motion';
import type { BattleBrief } from '@/lib/battleBrief';
import { tellArrivals } from './arrivals';

const FADE_MS = 650;
/** Sharper than this gains nothing in a picture that moves. */
const MAX_PIXEL_RATIO = 1.5;

/** Below this many Mbit/s the battlefield needs all of the line. */
const SLOW_MBIT = 5;

function wantsSmallPictures(): boolean {
  const { connection } = navigator as Navigator & { connection?: { saveData?: boolean; downlink?: number } };
  return window.matchMedia('(pointer: coarse)').matches || connection?.saveData === true || (connection?.downlink ?? Infinity) < SLOW_MBIT;
}

export interface Destination {
  readonly brief: BattleBrief;
  /** Where the battle is on the Earth (degrees). */
  readonly lon: number;
  readonly lat: number;
  /** Seconds the match has run, and its seed: together the time of day. */
  readonly seconds: number;
  readonly seed: number;
}

/**
 * Covers the battlefield while it is being built: the Earth, coming closer. Fades into the match when `active` ends.
 * `behind`: the war goes on already, so the picture alone stands behind the buttons that come after it in the page.
 */
export function LoadingScreen({ active, behind, to, space, doing }: { active: boolean; behind: boolean; to: Destination; space: boolean; doing?: string }) {
  const host = useRef<HTMLDivElement>(null);
  const [gone, setGone] = useState(!active);
  if (active && gone) setGone(false);
  const { lon, lat, seconds, seed } = to;
  const start = useRef(seconds);

  const [slow, setSlow] = useState<string>();
  useEffect(() => {
    if (active) return tellArrivals(setSlow);
  }, [active]);

  useEffect(() => {
    if (active) return;
    const t = setTimeout(() => setGone(true), reducedMotionNow() ? 0 : FADE_MS);
    return () => clearTimeout(t);
  }, [active]);

  useEffect(() => {
    const box = host.current;
    if (gone || !space || !box || typeof Worker === 'undefined' || !('transferControlToOffscreen' in HTMLCanvasElement.prototype)) return;
    const canvas = document.createElement('canvas');
    canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%';
    box.prepend(canvas);
    const ratio = Math.min(window.devicePixelRatio || 1, MAX_PIXEL_RATIO);
    const surface = canvas.transferControlToOffscreen();
    const worker = new Worker(new URL('./earthfall.worker.ts', import.meta.url), { type: 'module' });
    // The words are enough without it.
    worker.onerror = () => canvas.remove();
    worker.postMessage(
      { canvas: surface, width: Math.max(1, Math.round(box.clientWidth * ratio)), height: Math.max(1, Math.round(box.clientHeight * ratio)), lon, lat, seconds: start.current, seed, still: reducedMotionNow(), small: wantsSmallPictures() },
      [surface],
    );
    return () => {
      worker.postMessage('end');
      canvas.remove();
    };
  }, [gone, space, lon, lat, seed]);

  if (gone) return null;
  return (
    <div
      ref={host}
      className={`${behind ? 'pointer-events-none absolute' : 'fixed z-50'} inset-0 overflow-hidden bg-[var(--bg)] transition-opacity duration-[650ms] motion-reduce:transition-none ${active ? '' : 'pointer-events-none opacity-0'}`}
    >
      <div className="absolute inset-0 bg-gradient-to-t from-[var(--plate)] via-transparent to-transparent" aria-hidden />
      {!behind && <Deploying brief={to.brief}>{doing ?? slow}</Deploying>}
    </div>
  );
}
