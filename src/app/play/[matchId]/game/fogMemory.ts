/**
 * Render-side "last seen" memory of enemy structures for the local player (classic RTS fog).
 *
 * Fogged (explored, not currently visible) areas must never show live enemy state, so the
 * renderer, minimap and picking read enemy structures from here whenever none of their
 * footprint tiles is visible. A snapshot is taken while any footprint tile is visible; an
 * entry is dropped only once its footprint is seen again without that structure.
 *
 * Client-only presentation state: never feeds back into the simulation.
 */

import { SUBTILES_PER_TILE, Visibility, type Entity, type Simulation } from '@/engine';
import type { EntityId, PlayerId } from '@/shared/types';

/** Frozen copy of the fields needed to draw a remembered structure. */
export type RememberedStructure = Readonly<Entity>;

export class FogMemory {
  private readonly seen = new Map<EntityId, RememberedStructure>();
  private lastTick = -2;

  constructor(private readonly localNationId: PlayerId) {}

  /** Refresh from the current sim + visibility. Cheap no-op if the sim tick has not changed. */
  update(sim: Simulation, vis: Uint8Array): void {
    const tick = sim.tick;
    if (tick === this.lastTick) return;
    this.lastTick = tick;
    const st = sim.state;
    const W = st.width;
    const anyVisible = (x0: number, y0: number, w: number, h: number): boolean => {
      for (let y = y0; y < y0 + h; y++) {
        if (y < 0 || y >= st.height) continue;
        for (let x = x0; x < x0 + w; x++) {
          if (x >= 0 && x < W && vis[y * W + x] === Visibility.Visible) return true;
        }
      }
      return false;
    };

    // Forget structures whose footprint is visible again but which are gone (or replaced).
    for (const [id, m] of this.seen) {
      const tx = Math.floor(m.x / SUBTILES_PER_TILE);
      const ty = Math.floor(m.y / SUBTILES_PER_TILE);
      if (!anyVisible(tx, ty, m.tileW, m.tileH)) continue;
      const live = sim.getEntity(id);
      if (!live || live.hp <= 0) this.seen.delete(id);
    }

    // Snapshot every enemy structure that is currently visible.
    for (const e of st.entities) {
      if (e.kind !== 'structure' || e.hp <= 0 || e.ownerId === this.localNationId) continue;
      const tx = Math.floor(e.x / SUBTILES_PER_TILE);
      const ty = Math.floor(e.y / SUBTILES_PER_TILE);
      if (!anyVisible(tx, ty, e.tileW, e.tileH)) continue;
      this.seen.set(
        e.id,
        Object.freeze({
          ...e,
          productionQueue: [],
          productionSeats: [],
          path: [],
          waypoints: [],
          moveTarget: null,
          targetId: null,
          lastFireTargetId: null,
        }),
      );
    }
  }

  get(id: EntityId): RememberedStructure | undefined {
    return this.seen.get(id);
  }

  /** Remembered structures in id order. */
  values(): RememberedStructure[] {
    return [...this.seen.values()].sort((a, b) => a.id - b.id);
  }

  /** Remembered structure covering a tile, if any. */
  at(tx: number, ty: number): RememberedStructure | undefined {
    for (const m of this.seen.values()) {
      const x0 = Math.floor(m.x / SUBTILES_PER_TILE);
      const y0 = Math.floor(m.y / SUBTILES_PER_TILE);
      if (tx >= x0 && tx < x0 + m.tileW && ty >= y0 && ty < y0 + m.tileH) return m;
    }
    return undefined;
  }
}
