/**
 * Spots notable moments in the local simulation for the public live feed (homepage).
 *
 * Read-only on the simulation state and run once per rendered frame, so one call may cover
 * several ticks. Every client reports what it saw and the relay publishes a moment once most
 * players agree (see server/feed.ts), so each report must be identical on every honest client:
 * it is keyed by entity / player ids and per-player counters, never by tick or frame. A kill is
 * attributed only when the frame makes it unambiguous; otherwise byId is null and the relay
 * settles the attribution by vote.
 */
import { isBaseStructureId } from '@/config/structures';
import type { SimState } from '@/engine/types';
import type { PlayerId, ReportedEvent } from '@/shared/types';

interface SeenStructure {
  ownerId: PlayerId;
  typeId: string;
}

export class FeedReporter {
  private started = false;
  private lastTick = -1;
  private structures = new Map<number, SeenStructure>();
  private lost = new Map<PlayerId, number>();
  private killed = new Map<PlayerId, number>();
  private ready = new Map<PlayerId, boolean>();
  private fired = new Map<PlayerId, number>();
  private captures = new Map<number, number>();
  private defeated = new Set<PlayerId>();
  private over = false;

  /** Events since the last call (empty if no new tick was simulated). */
  observe(st: SimState): ReportedEvent[] {
    if (st.tick === this.lastTick) return [];
    this.lastTick = st.tick;
    const out: ReportedEvent[] = [];
    const players = new Set(st.players.map((p) => p.id));

    const now = new Map<number, SeenStructure>();
    for (const e of st.entities) {
      if (e.kind !== 'structure' || e.hp <= 0) continue;
      now.set(e.id, { ownerId: e.ownerId, typeId: e.typeId });
    }

    if (this.started) {
      // Destroyed: gone since last frame. Selling also removes a structure, so per owner the
      // vanished count must equal the growth of structuresLost (else the frame is ambiguous).
      const vanished = new Map<PlayerId, Array<[number, SeenStructure]>>();
      for (const [id, s] of this.structures) {
        if (now.has(id) || !players.has(s.ownerId) || !isBaseStructureId(s.typeId)) continue;
        const list = vanished.get(s.ownerId) ?? [];
        list.push([id, s]);
        vanished.set(s.ownerId, list);
      }
      const destroyed: Array<[number, SeenStructure]> = [];
      for (const p of st.players) {
        const list = vanished.get(p.id);
        if (list && list.length === p.structuresLost - (this.lost.get(p.id) ?? 0)) destroyed.push(...list);
      }
      const killers = st.players.filter((p) => p.structuresKilled > (this.killed.get(p.id) ?? 0));
      const soleKiller =
        destroyed.length === 1 &&
        killers.length === 1 &&
        killers[0].structuresKilled - (this.killed.get(killers[0].id) ?? 0) === 1 &&
        killers[0].id !== destroyed[0][1].ownerId
          ? killers[0].id
          : null;
      for (const [entityId, s] of destroyed.sort((a, b) => a[0] - b[0])) {
        out.push({ kind: 'structure_destroyed', entityId, ownerId: s.ownerId, structureType: s.typeId, byId: soleKiller });
      }

      // Captured: a structure changed hands without being destroyed (engineers on tech buildings).
      for (const [id, s] of now) {
        const before = this.structures.get(id);
        if (before && before.ownerId !== s.ownerId && players.has(s.ownerId) && isBaseStructureId(s.typeId)) {
          const count = (this.captures.get(id) ?? 0) + 1;
          this.captures.set(id, count);
          out.push({ kind: 'structure_captured', entityId: id, byId: s.ownerId, structureType: s.typeId, count });
        }
      }
    }

    for (const p of st.players) {
      // Superweapon fired: charge was ready and is spent while its structure still stands.
      const wasReady = this.ready.get(p.id) ?? false;
      if (this.started && wasReady && !p.superweaponReady) {
        const site = p.techTree.superweapon.requiresStructure;
        const stands = [...now.values()].some((s) => s.ownerId === p.id && s.typeId === site);
        if (stands) {
          const n = (this.fired.get(p.id) ?? 0) + 1;
          this.fired.set(p.id, n);
          out.push({ kind: 'superweapon_fired', playerId: p.id, count: n });
        }
      }
      this.ready.set(p.id, p.superweaponReady);
      if (p.defeated && !this.defeated.has(p.id)) {
        this.defeated.add(p.id);
        if (this.started) out.push({ kind: 'player_defeated', playerId: p.id });
      }
      this.lost.set(p.id, p.structuresLost);
      this.killed.set(p.id, p.structuresKilled);
    }

    if (st.phase === 'finished' && !this.over) {
      this.over = true;
      // Every winning nation (an alliance victory names each member), sorted as the relay expects.
      const winnerIds = st.players
        .filter((p) => ((st.winnerMask >> p.index) & 1) === 1)
        .map((p) => p.id)
        .sort();
      out.push({ kind: 'match_over', winnerId: st.winnerId, winnerIds });
    }

    this.structures = now;
    this.started = true;
    return out;
  }
}

/**
 * Replayed history (reload rejoin, polish loop 37): the in-match moments were reported by the old
 * page, but a seat that was parked while the match ended or a nation fell never saw those ticks, and
 * the relay still counts it as a voter once it is back. The roster-bounded reports (match_over,
 * player_defeated) seen during the replay are kept and sent once caught up; the relay dedups them.
 */
export class CatchUpFeed {
  private kept: ReportedEvent[] = [];

  /** Events the reporter returned for a replayed tick: the capped in-match moments are dropped. */
  replayed(events: readonly ReportedEvent[]): void {
    for (const e of events) if (e.kind === 'match_over' || e.kind === 'player_defeated') this.kept.push(e);
  }

  /** The kept reports, once (the list empties). */
  drain(): ReportedEvent[] {
    const out = this.kept;
    this.kept = [];
    return out;
  }
}
