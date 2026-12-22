'use client';

import { RANDOM_MAP_ID, getMapCatalogEntry, isMapId } from '@/config/maps/catalog';
import MapPreview from '@/app/lobby/room/MapPreview';
import { TERRAIN_COLORS } from '@/app/play/[matchId]/game/colors';

const NO_MARKERS: [] = [];

/**
 * Small map preview for cards; 'random' is a hatched "Procedural theatre" plate. `compact` drops the
 * plate's caption (for picker tiles a few dozen pixels wide).
 */
export default function MapThumb({ mapId, className = '', compact = false }: { mapId: string; className?: string; compact?: boolean }) {
  const { name, width, height } = getMapCatalogEntry(mapId);
  if (mapId === RANDOM_MAP_ID || !isMapId(mapId)) {
    return (
      <div
        role="img"
        aria-label="Procedural theatre"
        className={`flex flex-col items-center justify-center gap-1 bg-[repeating-linear-gradient(135deg,rgba(45,212,191,0.07)_0_6px,transparent_6px_12px)] ${className}`}
      >
        <svg aria-hidden viewBox="0 0 48 48" width={compact ? 20 : 28} height={compact ? 20 : 28} className="text-[var(--accent)] opacity-70">
          <circle cx="24" cy="24" r="11" fill="none" stroke="currentColor" strokeWidth="1.5" />
          <path d="M24 4v10M24 34v10M4 24h10M34 24h10" stroke="currentColor" strokeWidth="1.5" />
        </svg>
        {!compact && <span className="font-mono text-[10px] uppercase tracking-[0.16em] text-[var(--text-muted)]">Procedural theatre</span>}
      </div>
    );
  }
  return (
    // Sea-coloured plate (TERRAIN_COLORS.water) so the map reads as one chart, not a letterbox.
    <div className={`flex items-center justify-center overflow-hidden ${className}`} style={{ background: TERRAIN_COLORS.water, containerType: 'size' }}>
      <div className="shrink-0" style={{ width: `min(100cqw, ${(100 * width) / height}cqh)` }}>
        <MapPreview mapId={mapId} markers={NO_MARKERS} label={`${name} map`} />
      </div>
    </div>
  );
}
