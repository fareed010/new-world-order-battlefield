/**
 * SVG sprite loader + rasterization cache for the Canvas 2D renderer (browser-only; presentation
 * only, nothing here feeds back into the simulation).
 *
 * Asset contract: /sprites/manifest.json maps "<folder>/<stem>" -> { w, h, ax, ay } (viewBox size
 * and ground anchor in sprite px; at zoom 1, 1 sprite px = 1 CSS px). Each SVG is fetched once,
 * team colours (#3B82F6 / #1E4E9C) are replaced with the owner's colour, then it is rasterized once
 * to an offscreen canvas at a fixed oversample and cached per (key, colour, variant).
 *
 * get*() never blocks: it returns null while loading (and kicks off the load), so a frame can fall
 * back to the primitive drawing.
 */

import { COUNTRIES } from '@/config/countries';

export interface SpriteMeta {
  w: number;
  h: number;
  ax: number;
  ay: number;
}

export interface Sprite {
  /** Rasterized image, meta.w * scale by meta.h * scale device pixels. */
  canvas: HTMLCanvasElement;
  meta: SpriteMeta;
  scale: number;
}

/** 'grey' = desaturated + darkened (remembered structures under fog, decor on explored ground). */
export type SpriteVariant = 'normal' | 'grey';

const TEAM = /#3B82F6/gi;
const TEAM_DARK = /#1E4E9C/gi;

let manifest: Record<string, SpriteMeta> | null = null;
let manifestState: 'idle' | 'loading' | 'ready' | 'failed' = 'idle';

const svgText = new Map<string, Promise<string | null>>();
const sprites = new Map<string, Sprite | null>();
const pending = new Set<string>();
const urls = new Map<string, string | null>();
const urlPending = new Set<string>();
const listeners = new Set<() => void>();

/** Max concurrent rasterizations started per frame (keeps first-frame hitches small). */
let inflight = 0;
const MAX_INFLIGHT = 12;

function notify(): void {
  for (const l of listeners) l();
}

/**
 * Playtest 11 (phone): after a long match and a long hide the GPU dropped the 2D canvases' backing
 * store; every rasterized sprite drew black, and the same broken canvases came back in a rematch.
 * True when a cached sprite canvas reports its context lost (Chrome's isContextLost()).
 */
export function rasterCacheLost(): boolean {
  for (const s of sprites.values()) {
    if (!s) continue;
    const g = s.canvas.getContext('2d') as (CanvasRenderingContext2D & { isContextLost?: () => boolean }) | null;
    return !g || g.isContextLost?.() === true;
  }
  return false;
}

/** Forget every rasterized sprite: they are rasterized again from the cached SVG text on next use. */
export function dropRasterCache(): void {
  sprites.clear();
  prewarmSeen.clear();
  notify();
}

/** Subscribe to "something finished loading" (used by the React <img> hook). */
export function subscribeSprites(cb: () => void): () => void {
  listeners.add(cb);
  ensureManifest();
  return () => listeners.delete(cb);
}

function ensureManifest(): boolean {
  if (manifestState === 'ready') return true;
  if (manifestState !== 'idle' || typeof window === 'undefined') return false;
  manifestState = 'loading';
  fetch('/sprites/manifest.json')
    .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
    .then((j: Record<string, SpriteMeta>) => {
      manifest = j && typeof j === 'object' ? j : {};
      manifestState = 'ready';
      notify();
    })
    .catch(() => {
      manifest = {};
      manifestState = 'failed';
    });
  return false;
}

/** True once the manifest has loaded (or failed: then every sprite is "missing"). */
export function manifestReady(): boolean {
  ensureManifest();
  return manifestState === 'ready' || manifestState === 'failed';
}

/** Manifest entry for a key ("units/light_tank_se"), or null if unknown / not loaded yet. */
export function spriteMeta(key: string): SpriteMeta | null {
  ensureManifest();
  return manifest?.[key] ?? null;
}

/** Whether the manifest lists this sprite (false while the manifest is loading). */
export function hasSprite(key: string): boolean {
  return spriteMeta(key) !== null;
}

/** First key of `keys` that exists in the manifest, or null. */
export function firstSprite(keys: readonly string[]): string | null {
  ensureManifest();
  if (!manifest) return null;
  for (const k of keys) if (manifest[k]) return k;
  return null;
}

/** Darker shade of a #rrggbb colour (45% toward black), as #rrggbb. */
export function darkerHex(hex: string, toBlack = 0.45): string {
  const n = parseInt(hex.replace('#', '').slice(0, 6), 16);
  if (!Number.isFinite(n)) return '#1E4E9C';
  const f = 1 - toBlack;
  const c = (v: number) => Math.round(v * f).toString(16).padStart(2, '0');
  return `#${c((n >> 16) & 255)}${c((n >> 8) & 255)}${c(n & 255)}`;
}

function normHex(color: string | null): string | null {
  if (!color) return null;
  return /^#[0-9a-fA-F]{6}$/.test(color) ? color.toLowerCase() : null;
}

function loadText(key: string): Promise<string | null> {
  let p = svgText.get(key);
  if (!p) {
    p = fetch(`/sprites/${key}.svg`)
      .then((r) => (r.ok ? r.text() : null))
      .catch(() => null);
    svgText.set(key, p);
  }
  return p;
}

function recolour(svg: string, color: string | null): string {
  if (!color) return svg;
  return svg.replace(TEAM, color).replace(TEAM_DARK, darkerHex(color));
}

function svgToImage(svg: string): Promise<{ img: HTMLImageElement; url: string }> {
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => resolve({ img, url });
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('svg decode failed'));
    };
    img.src = url;
  });
}

function oversampleFor(key: string): number {
  if (key.startsWith('structures/')) return 1.5;
  if (key.startsWith('terrain/')) return 1;
  return 2;
}

function rasterize(img: HTMLImageElement, meta: SpriteMeta, scale: number, variant: SpriteVariant): HTMLCanvasElement | null {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.ceil(meta.w * scale));
  c.height = Math.max(1, Math.ceil(meta.h * scale));
  const g = c.getContext('2d');
  if (!g) return null;
  g.imageSmoothingQuality = 'high';
  g.drawImage(img, 0, 0, c.width, c.height);
  if (variant === 'grey') {
    // Desaturate with a 'saturation' blend, restore the sprite's alpha, then darken (one-off at load).
    g.globalCompositeOperation = 'saturation';
    g.fillStyle = '#808080';
    g.fillRect(0, 0, c.width, c.height);
    g.globalCompositeOperation = 'destination-in';
    g.drawImage(img, 0, 0, c.width, c.height);
    g.globalCompositeOperation = 'source-atop';
    g.fillStyle = 'rgba(0,0,0,0.42)';
    g.fillRect(0, 0, c.width, c.height);
    g.globalCompositeOperation = 'source-over';
  }
  return c;
}

/**
 * Rasterized sprite for `key` recoloured to `color` (null = keep the SVG's own colours).
 * Returns null while loading or if the sprite does not exist.
 */
export function getSprite(key: string, color: string | null = null, variant: SpriteVariant = 'normal'): Sprite | null {
  const col = normHex(color);
  const id = `${key}|${col ?? ''}|${variant}`;
  const hit = sprites.get(id);
  if (hit !== undefined) return hit;
  if (pending.has(id) || typeof document === 'undefined') return null;
  const meta = spriteMeta(key);
  if (!meta) {
    if (manifestState === 'ready' || manifestState === 'failed') sprites.set(id, null);
    return null;
  }
  if (inflight >= MAX_INFLIGHT) return null;
  inflight++;
  pending.add(id);
  loadText(key)
    .then(async (txt) => {
      if (!txt) return null;
      const { img, url } = await svgToImage(recolour(txt, col));
      try {
        const scale = oversampleFor(key);
        const canvas = rasterize(img, meta, scale, variant);
        return canvas ? { canvas, meta, scale } : null;
      } finally {
        URL.revokeObjectURL(url);
      }
    })
    .catch(() => null)
    .then((s) => {
      sprites.set(id, s);
      pending.delete(id);
      inflight--;
      pumpPrewarm();
      if (s) notify();
    });
  return null;
}

/**
 * Polish loop 59: sprites rasterize lazily per (key, colour), so a unit's first facing / colour drew
 * nothing for a few frames. Queued (key, colour) pairs are rasterized ahead of use, in order, keeping
 * PREWARM_RESERVE of the MAX_INFLIGHT slots free for whatever the frame on screen needs.
 */
const prewarmQueue: { key: string; color: string | null }[] = [];
const prewarmSeen = new Set<string>();
const PREWARM_RESERVE = 4;

function pumpPrewarm(): void {
  if (typeof document === 'undefined') return;
  while (prewarmQueue.length > 0 && inflight < MAX_INFLIGHT - PREWARM_RESERVE) {
    const job = prewarmQueue.shift()!;
    getSprite(job.key, job.color);
  }
}

/** Queue sprites to rasterize ahead of first use (earlier entries first; duplicates ignored). */
export function prewarmSprites(jobs: readonly { key: string; color: string | null }[]): void {
  for (const j of jobs) {
    const id = `${j.key}|${normHex(j.color) ?? ''}`;
    if (prewarmSeen.has(id)) continue;
    prewarmSeen.add(id);
    prewarmQueue.push(j);
  }
  pumpPrewarm();
}

/**
 * True while `key`'s art is still on its way: the manifest is loading, or the manifest lists the sprite
 * but this (colour, variant) is not rasterized yet. The renderer then draws nothing rather than its
 * flat placeholder geometry (playtest 5: red "CY" / "PP" boxes flashed on every reload). A sprite
 * that is missing or failed to decode is not pending: the placeholder stays as the fallback.
 */
export function spritePending(key: string | null, color: string | null = null, variant: SpriteVariant = 'normal'): boolean {
  ensureManifest();
  if (manifestState === 'idle' || manifestState === 'loading') return typeof document !== 'undefined';
  if (!key || !manifest?.[key]) return false;
  return sprites.get(`${key}|${normHex(color) ?? ''}|${variant}`) === undefined;
}

/**
 * Object URL of the recoloured SVG for React <img> use, or null while loading / missing.
 * URLs are cached per (key, colour) for the page's lifetime (a few dozen small blobs).
 */
export function getSpriteUrl(key: string, color: string | null = null): string | null {
  const col = normHex(color);
  const id = `${key}|${col ?? ''}`;
  const hit = urls.get(id);
  if (hit !== undefined) return hit;
  if (urlPending.has(id) || typeof window === 'undefined') return null;
  ensureManifest();
  if (!manifest) return null;
  if (!manifest[key]) {
    urls.set(id, null);
    return null;
  }
  urlPending.add(id);
  loadText(key).then((txt) => {
    urlPending.delete(id);
    urls.set(id, txt ? URL.createObjectURL(new Blob([recolour(txt, col)], { type: 'image/svg+xml' })) : null);
    notify();
  });
  return null;
}

/** Generic look-alike per unit category, for country-unique units without their own art. */
const CATEGORY_BASE_UNIT: Readonly<Record<string, string>> = {
  infantry: 'rifleman',
  vehicle: 'light_tank',
  aircraft: 'attack_helicopter',
  naval: 'gunboat',
};

/** Exclusive unit -> the base unit whose art it borrows when its own files are missing (data-driven). */
const UNIT_ART_FALLBACK = new Map<string, string>();
for (const c of Object.values(COUNTRIES)) {
  for (const u of c.exclusiveUnits as readonly { id: string; category: string; replaces?: string }[]) {
    UNIT_ART_FALLBACK.set(u.id, u.replaces ?? CATEGORY_BASE_UNIT[u.category] ?? 'light_tank');
  }
}

/** Base unit whose art a country-unique unit borrows when its own files are missing. */
export function unitArtFallback(typeId: string): string | undefined {
  return UNIT_ART_FALLBACK.get(typeId);
}

/** Build card thumbnail candidates for a unit type (south-east view). */
export function unitThumbKeys(typeId: string): string[] {
  const fb = unitArtFallback(typeId);
  return fb ? [`units/${typeId}_se`, `units/${fb}_se`] : [`units/${typeId}_se`];
}
