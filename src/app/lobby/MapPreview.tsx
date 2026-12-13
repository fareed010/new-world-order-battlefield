'use client';

import { useEffect, useRef, useState } from 'react';
import type { MapDefinition } from '@/config/maps/types';
import { RANDOM_MAP_ID, isMapId } from '@/config/maps/catalog';
import { TERRAIN_COLORS, slotColor } from '../play/[matchId]/game/colors';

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

/**
 * Minimap-style thumbnail of a lobby map with numbered spawn points; occupied slots are tinted in
 * the in-game slot color. Map data is code-split (loaded on demand) so the lobby bundle stays small.
 */
export default function MapPreview({ mapId, occupiedSlots }: { mapId: string; occupiedSlots: readonly number[] }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [def, setDef] = useState<MapDefinition | null>(() => cache.get(mapId) ?? null);
  const isRandom = mapId === RANDOM_MAP_ID || !isMapId(mapId);

  useEffect(() => {
    if (isRandom) return;
    if (cache.has(mapId)) return;
    let cancelled = false;
    void import('@/config/maps').then((m) => {
      const d = m.getMapDefinition(mapId as Parameters<typeof m.getMapDefinition>[0]);
      cache.set(mapId, d);
      if (!cancelled) setDef(d);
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
    canvas.width = shown.width;
    canvas.height = shown.height;
    for (let y = 0; y < shown.height; y++) {
      const row = shown.rows[y] ?? '';
      for (let x = 0; x < shown.width; x++) {
        ctx.fillStyle = TILE_FILL[row[x]] ?? TERRAIN_COLORS.water;
        ctx.fillRect(x, y, 1, 1);
      }
    }
    const r = Math.max(3, Math.round(shown.width / 24));
    ctx.font = `bold ${r * 2}px ui-monospace, monospace`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const s of shown.spawns) {
      const taken = occupiedSlots.includes(s.slot);
      ctx.beginPath();
      ctx.arc(s.x + 0.5, s.y + 0.5, r, 0, Math.PI * 2);
      ctx.fillStyle = taken ? slotColor(s.slot) : 'rgba(15,23,42,0.8)';
      ctx.fill();
      ctx.lineWidth = 1;
      ctx.strokeStyle = '#f8fafc';
      ctx.stroke();
      ctx.fillStyle = '#f8fafc';
      ctx.fillText(String(s.slot + 1), s.x + 0.5, s.y + 0.5 + r * 1.9);
    }
  }, [shown, occupiedSlots]);

  if (isRandom) {
    return (
      <div className="flex aspect-square w-full items-center justify-center rounded-sm border border-dashed border-slate-700 bg-[repeating-linear-gradient(45deg,#0f172a_0_6px,#111c2e_6px_12px)] p-4 text-center font-mono text-[10px] uppercase tracking-widest text-slate-500">
        Procedural map — generated from the match seed at start
      </div>
    );
  }
  return (
    <div className="relative aspect-square w-full overflow-hidden rounded-sm border border-slate-700 bg-slate-900">
      <canvas
        ref={canvasRef}
        aria-label={shown ? `${shown.name} map preview with ${shown.spawns.length} spawn points` : 'Loading map preview'}
        className="h-full w-full [image-rendering:pixelated]"
      />
      {!shown && (
        <span className="absolute inset-0 flex items-center justify-center font-mono text-[10px] uppercase tracking-widest text-slate-500">
          Loading…
        </span>
      )}
    </div>
  );
}
