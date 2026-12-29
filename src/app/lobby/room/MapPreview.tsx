'use client';

import { useEffect, useRef, useState } from 'react';
import type { MapDefinition } from '@/config/maps/types';
import { RANDOM_MAP_ID, getMapCatalogEntry, isMapId } from '@/config/maps/catalog';
import { getCountryFacts } from '@/config/countryFacts';
import { assignSpawns, startsOf } from '@/config/maps/spawns';
import { TERRAIN_COLORS } from '../../play/[matchId]/game/colors';
import { glyphPolygon, slotColor, slotGlyph } from '@/app/components/slotColors';
import type { MapMarker } from '../model';

const TILE_FILL: Record<string, string> = {
  W: TERRAIN_COLORS.water,
  L: TERRAIN_COLORS.grass[0],
  O: TERRAIN_COLORS.oreHigh,
  B: TERRAIN_COLORS.beach,
  R: TERRAIN_COLORS.river,
  F: TERRAIN_COLORS.ford,
  M: TERRAIN_COLORS.rock,
};

/** Loaded map definitions, cached per map id (they are static). */
const cache = new Map<string, MapDefinition>();

function drawMarker(ctx: CanvasRenderingContext2D, m: MapMarker, x: number, y: number, r: number) {
  const color = m.kind === 'free' ? '#94A3B8' : slotColor(m.slot);
  const glyph = m.kind === 'free' ? 'ring' : slotGlyph(m.slot);
  const poly = glyphPolygon(glyph);
  ctx.beginPath();
  if (poly) {
    poly.forEach(([px, py], i) => (i === 0 ? ctx.moveTo(x + px * r, y + py * r) : ctx.lineTo(x + px * r, y + py * r)));
    ctx.closePath();
  } else {
    ctx.arc(x, y, r * 0.85, 0, Math.PI * 2);
  }
  // Halo for contrast on any terrain.
  ctx.lineWidth = Math.max(2, r * 0.5);
  ctx.strokeStyle = 'rgba(4,7,11,0.85)';
  ctx.stroke();
  if (m.kind === 'human' && glyph !== 'ring') {
    ctx.fillStyle = color;
    ctx.fill();
  }
  ctx.lineWidth = Math.max(1, r * (m.kind === 'human' && glyph === 'ring' ? 0.45 : 0.22));
  ctx.strokeStyle = color;
  ctx.stroke();
}

/**
 * Minimap of a lobby map with a marker per spawn: human nations in their slot colour and shape (filled),
 * AI nations outlined at their projected slot, free spawns as grey rings. How many `nations` will fight decides
 * where they start (startsOf). Map data loads on demand.
 */
export default function MapPreview({ mapId, nations: count, markers, label }: { mapId: string; nations: number; markers: readonly MapMarker[]; label: string }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [def, setDef] = useState<MapDefinition | null>(() => cache.get(mapId) ?? null);
  const isRandom = mapId === RANDOM_MAP_ID || !isMapId(mapId);
  const size = getMapCatalogEntry(mapId);

  useEffect(() => {
    if (isRandom || cache.has(mapId)) return;
    let cancelled = false;
    void import('@/config/maps').then((m) => {
      const d = m.getMapDefinition(mapId as Parameters<typeof m.getMapDefinition>[0]);
      cache.set(mapId, d);
      if (!cancelled) setDef(cache.get(mapId)!);
    });
    return () => {
      cancelled = true;
    };
  }, [mapId, isRandom]);

  const shown = isRandom ? null : def?.id === mapId ? def : (cache.get(mapId) ?? null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx || !shown) return;
    // Draw at 4x so glyph shapes stay crisp while terrain stays pixelated.
    const scale = 4;
    canvas.width = shown.width * scale;
    canvas.height = shown.height * scale;
    ctx.imageSmoothingEnabled = false;
    for (let y = 0; y < shown.height; y++) {
      const row = shown.rows[y] ?? '';
      for (let x = 0; x < shown.width; x++) {
        ctx.fillStyle = TILE_FILL[row[x]] ?? TERRAIN_COLORS.water;
        ctx.fillRect(x * scale, y * scale, scale, scale);
      }
    }
    const r = Math.max(10, Math.round((Math.min(shown.width, shown.height) * scale) / 26));
    ctx.font = `600 ${Math.round(r * 0.9)}px ui-monospace, monospace`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    // Nations start where the simulation will put them; what is left over is free.
    const nations = markers.filter((m) => m.kind !== 'free').sort((p, q) => p.slot - q.slot);
    const starts = startsOf(shown, true, count);
    const at = assignSpawns(starts, nations);
    for (const [i, s] of starts.entries()) {
      const m = nations[at.indexOf(i)] ?? { slot: s.slot, kind: 'free' as const, countryId: null, label: '' };
      const cx = (s.x + 0.5) * scale;
      const cy = (s.y + 0.5) * scale;
      drawMarker(ctx, m, cx, cy, r);
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgba(4,7,11,0.9)';
      const home = m.kind === 'free' && s.home ? getCountryFacts(s.home)?.iso3 : undefined;
      const tag = home ?? (m.kind === 'ai' ? `${m.slot + 1} AI` : String(m.slot + 1));
      ctx.strokeText(tag, cx, cy + r * 1.15);
      ctx.fillStyle = '#F8FAFC';
      ctx.fillText(tag, cx, cy + r * 1.15);
    }
  }, [shown, markers, count]);

  if (isRandom) {
    return (
      <div
        role="img"
        aria-label={label}
        className="flex aspect-[16/10] w-full flex-col items-center justify-center gap-2 bg-[var(--panel-solid)] p-6 text-center"
      >
        <svg aria-hidden viewBox="0 0 48 48" width="44" height="44" className="text-[var(--cta)] opacity-80">
          <circle cx="24" cy="24" r="20" fill="none" stroke="currentColor" strokeWidth="1.5" strokeDasharray="3 4" />
          <circle cx="24" cy="24" r="11" fill="none" stroke="currentColor" strokeWidth="1.5" />
          <path d="M24 2v8M24 38v8M2 24h8M38 24h8" stroke="currentColor" strokeWidth="1.5" />
        </svg>
        <span className="lobby-word text-[var(--text-strong)]">Random map</span>
        <span className="max-w-[16rem] text-[13px] text-[var(--text-muted)]">
          Terrain and spawns are generated from the battle seed when the battle starts.
        </span>
      </div>
    );
  }
  return (
    <div className="relative w-full overflow-hidden rounded-sm" style={{ aspectRatio: `${size.width} / ${size.height}` }}>
      <canvas ref={canvasRef} role="img" aria-label={shown ? label : 'Loading map preview'} className="h-full w-full [image-rendering:pixelated]" />
      {!shown && (
        <span className="absolute inset-0 flex items-center justify-center text-[13px] text-[var(--text-muted)]">
          Loading…
        </span>
      )}
    </div>
  );
}
