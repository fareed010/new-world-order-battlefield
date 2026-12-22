'use client';

import { useEffect, useRef, useState } from 'react';
import { reducedMotionNow } from '@/app/shell/motion';

const FADE_MS = 650;
/** Sharper than this gains nothing in a picture that moves. */
const MAX_PIXEL_RATIO = 1.5;

export interface Destination {
  /** Where the battle is, in words and on the Earth (degrees). */
  readonly name: string;
  readonly lon: number;
  readonly lat: number;
  /** Seconds the match has run, and its seed: together the time of day. */
  readonly seconds: number;
  readonly seed: number;
}

const degrees = (v: number, [plus, minus]: string) => `${Math.abs(v).toFixed(1)}° ${v < 0 ? minus : plus}`;

/** Covers the battlefield while it is being built: the Earth, coming closer. Fades into the match when `active` ends. */
export function LoadingScreen({ active, to, space, doing = 'Deploying to the battlefield…' }: { active: boolean; to: Destination; space: boolean; doing?: string }) {
  const host = useRef<HTMLDivElement>(null);
  const [gone, setGone] = useState(!active);
  if (active && gone) setGone(false);
  const { lon, lat, seconds, seed } = to;
  const start = useRef(seconds);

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
      { canvas: surface, width: Math.max(1, Math.round(box.clientWidth * ratio)), height: Math.max(1, Math.round(box.clientHeight * ratio)), lon, lat, seconds: start.current, seed, still: reducedMotionNow() },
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
      className={`fixed inset-0 z-50 overflow-hidden bg-[#05080c] transition-opacity duration-[650ms] motion-reduce:transition-none ${active ? '' : 'pointer-events-none opacity-0'}`}
    >
      <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-transparent to-transparent" aria-hidden />
      <div role="status" aria-live="polite" className="absolute inset-x-0 bottom-[9vh] px-6 text-center [text-shadow:0_2px_12px_rgb(0_0_0/0.9)]">
        <div className="text-3xl font-bold text-white sm:text-5xl">{to.name}</div>
        <div className="mt-2 font-mono text-xs tabular-nums text-slate-300">
          {degrees(lat, 'NS')} {degrees(lon, 'EW')}
        </div>
        <div className="mt-4 text-sm text-teal-200">{doing}</div>
        <div aria-hidden className="mx-auto mt-3 h-0.5 w-48 overflow-hidden rounded-full bg-white/15">
          <div className="h-full w-1/3 rounded-full bg-teal-300 motion-safe:animate-[loading-sweep_1.4s_ease-in-out_infinite]" />
        </div>
      </div>
    </div>
  );
}
