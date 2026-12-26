/**
 * Render-side "last seen" memory of enemy structures for the local player (classic RTS fog).
 *
 * Fogged (explored, not currently visible) areas must never show live enemy state, so the
 * renderer, minimap and picking read enemy structures from here whenever none of their
 * footprint tiles is visible. A snapshot is taken while any footprint tile is visible; an
 * entry is dropped only once its footprint is seen again without that structure.
 *
 * Own and vision-sharing allied structures are always drawn live, so they are never remembered; a
 * remembered structure whose owner has since become a vision-sharing ally is dropped (backlog M3.3).
 *
 * In World Crisis the side keeps books of its own (TheatreView.contacts): every base that has stood since the start, and what
 * its strikes did where nobody looks. There the memory is what the books say.
 *
 * Client-only presentation state: never feeds back into the simulation.
 */

import { SUBTILES_PER_TILE, Visibility, type Entity, type Simulation } from '@/engine';
import type { Contact } from '@/engine/theatre/state';
import { NEVER_HIT_TICK } from '@/engine/constants';
import type { EntityId, PlayerId } from '@/shared/types';
import { seesAsOwn } from './relations';

/** Frozen copy of the fields needed to draw a remembered structure. */
export type RememberedStructure = Readonly<Entity>;

const snapshot = (e: Readonly<Entity>): RememberedStructure =>
  Object.freeze({ ...e, productionQueue: [], productionSeats: [], path: [], waypoints: [], moveTarget: null, targetId: null, lastFireTargetId: null, load: undefined });

/** Of a place nobody has looked at, no more than what stands there. */
const unseen = (e: Readonly<Entity>): RememberedStructure => ({ ...snapshot(e), repairing: false, downUntil: undefined });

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
    // Forget structures now drawn live: their owner became an ally (or it was captured by one).
    for (const [id, m] of this.seen) {
      const live = sim.getEntity(id);
      if (seesAsOwn(sim, this.localNationId, live && live.hp > 0 ? live.ownerId : m.ownerId)) this.seen.delete(id);
    }

    // Snapshot every enemy (not own, not vision-sharing ally) structure that is currently visible.
    for (const e of st.entities) {
      if (e.kind !== 'structure' || e.hp <= 0 || seesAsOwn(sim, this.localNationId, e.ownerId)) continue;
      const tx = Math.floor(e.x / SUBTILES_PER_TILE);
      const ty = Math.floor(e.y / SUBTILES_PER_TILE);
      if (!anyVisible(tx, ty, e.tileW, e.tileH)) continue;
      this.seen.set(e.id, snapshot(e));
    }
    const view = sim.theatreView(this.localNationId);
    if (view) this.keepBooks(sim, view.contacts, sim.state.players[1 - view.side].id);
  }

  /** The enemy's structures as the side has them in its books: none that is not there, each as badly hit as it is known to be. */
  private keepBooks(sim: Simulation, contacts: readonly Contact[], enemyId: PlayerId): void {
    const known = new Set<EntityId>();
    for (const c of contacts) {
      known.add(c.id);
      const was = this.seen.get(c.id);
      if (was?.ownerId === enemyId && Math.ceil((was.hp * 100) / was.maxHp) === c.hpPct) continue;
      // A false launcher has no entity, and ships and launchers are no structures.
      const e = was ?? sim.getEntity(c.id);
      if (e?.kind !== 'structure') continue;
      const hit = was !== undefined && c.hpPct * was.maxHp < was.hp * 100;
      this.seen.set(c.id, Object.freeze({ ...(was ?? unseen(e)), ownerId: enemyId, hp: Math.max(1, Math.floor((c.hpPct * e.maxHp) / 100)), complete: true, lastHitTick: hit ? c.tick : (was?.lastHitTick ?? NEVER_HIT_TICK), lastFireTick: -1 }));
    }
    for (const [id, m] of this.seen) if (m.ownerId === enemyId && !known.has(id)) this.seen.delete(id);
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
