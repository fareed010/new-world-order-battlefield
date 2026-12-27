/** Who sees what (docs/theatre-design.md, section 11): hidden units, what is remembered of them, and flights on the sensors. */
import {
  AIMED_TILES,
  CHAIR_DEFENCE,
  CONTACT_TICKS,
  FLIGHTS,
  SENSORS,
  SIGHT_STEP_TICKS,
  SIREN_TILES,
  SONAR_TILES,
  STEALTH_TILES,
  THEATRE_STRUCTURES,
  BUILT_CONTACT_TICKS,
  TRACK_HOLD_TICKS,
} from '@/config/theatre';
import type { UnitDefinition } from '@/config/units';
import type { EntityId } from '@/shared/types';
import { SUBTILES_PER_TILE as S, entityCenter, type Entity } from '../types';
import { distSqTo, tileCentre, within, works, type Field } from './field';
import { flightPosition, noteContact } from './flights';
import { SIDES, otherSide, type SideIndex } from './state';

const HALF = S >> 1;
const isStealthy = (field: Field, e: Entity): boolean => e.kind === 'unit' && (field.host.defOf(e) as UnitDefinition | undefined)?.stealth === true;

/** Worked out every SIGHT_STEP_TICKS into Entity.seenBy, so that asking costs nothing. */
export function updateSight(field: Field, isSite: (id: EntityId) => boolean): void {
  if (field.tick % SIGHT_STEP_TICKS !== 0) return;
  const { entities } = field.host.state;
  const bySide: [Entity[], Entity[]] = [[], []];
  for (const e of entities) {
    const side = field.sideOf(e);
    if (side >= 0 && e.hp > 0 && e.transportId === null) bySide[side as SideIndex].push(e);
    else if (e.seenBy) e.seenBy = undefined;
  }
  for (const side of SIDES) {
    const watchers = bySide[side];
    const zones = field.host.revealZones(side).map((z) => ({ ...tileCentre(z), r: z.radiusTiles * S + HALF }));
    for (const e of bySide[otherSide(side)]) {
      const c = entityCenter(e);
      const seen =
        field.host.inSight(side, e) &&
        (!isStealthy(field, e) ||
          (e.exposedUntil ?? 0) > field.tick ||
          zones.some((z) => (z.x - c.x) ** 2 + (z.y - c.y) ** 2 <= z.r * z.r) ||
          watchers.some((o) => within(distSqTo(o, c.x, c.y), e.naval && o.typeId === 'destroyer' ? SONAR_TILES : STEALTH_TILES)));
      e.seenBy = seen ? 1 << side : undefined;
    }
    updateContacts(field, side, bySide[otherSide(side)], isSite);
  }
  if (field.s.flights.length) track(field, bySide);
}

/** Launchers, ships and structures are remembered where they were last seen, until the place is seen empty. */
function updateContacts(field: Field, side: SideIndex, enemies: readonly Entity[], isSite: (id: EntityId) => boolean): void {
  const own = field.s.sides[side];
  const { tick } = field;
  for (const e of enemies) {
    if (e.kind === 'unit' && !e.naval && !isStealthy(field, e)) continue;
    const site = isSite(e.id);
    if (e.seenBy || field.s.marks.some((m) => m.side === side && m.id === e.id)) noteContact(field, side, e, site);
    else if (site && !own.contacts.some((c) => c.id === e.id)) {
      noteContact(field, side, e, site);
      own.contacts.find((c) => c.id === e.id)!.hpPct = 100;
    }
  }
  own.contacts = own.contacts.filter((c) => {
    if (c.tick === tick) return true;
    const e = field.host.entity(c.id);
    if (e && field.sideOf(e) !== otherSide(side)) return false;
    // What was built stays where it is.
    if (!c.site && tick - c.tick > (c.typeId in THEATRE_STRUCTURES ? BUILT_CONTACT_TICKS : CONTACT_TICKS)) return false;
    return !field.host.inSight(side, { ...PLACE, x: c.x * S, y: c.y * S } as Entity);
  });
}
/** One tile, asked about like a structure. */
const PLACE = { kind: 'structure', tileW: 1, tileH: 1 } as const;

function track(field: Field, bySide: readonly [readonly Entity[], readonly Entity[]]): void {
  const { tick, s } = field;
  for (const side of SIDES) {
    const own = bySide[side];
    const sensors = own.filter((e) => SENSORS[e.typeId] && works(e)).map((e) => ({ ...entityCenter(e), ...SENSORS[e.typeId] }));
    for (const f of s.flights) {
      if (f.side === side || f.phase === 'ready' || f.count === 0) continue;
      const at = flightPosition(f, tick);
      const { sensed } = FLIGHTS[f.kind];
      if (sensed !== 'launch' && sensors.some((q) => (q.x - at.x) ** 2 + (q.y - at.y) ** 2 <= (q[sensed] * S) ** 2)) f.trackedUntil[side] = tick + TRACK_HOLD_TICKS;
      if (f.phase !== 'out' || FLIGHTS[f.kind].damage === 0 || f.via) continue;
      const end = { x: f.x1, y: f.y1 };
      if ((end.x - at.x) ** 2 + (end.y - at.y) ** 2 > (SIREN_TILES * S) ** 2) continue;
      if (!own.some((e) => within(distSqTo(e, end.x, end.y), AIMED_TILES))) continue;
      f.trackedUntil[side] = Math.max(f.trackedUntil[side], tick + TRACK_HOLD_TICKS);
      if (f.warned) continue;
      f.warned = true;
      field.tell(side, CHAIR_DEFENCE, 'siren', { ...f.target, n: f.count, id: f.kind });
    }
  }
}

/** Circles a side sees by its reconnaissance drones, its teams on the ground and its satellites. */
export function revealers(field: Field, side: SideIndex): { x: number; y: number; radiusTiles: number }[] {
  const out: { x: number; y: number; radiusTiles: number }[] = field.s.watches.filter((w) => w.side === side).map(({ x, y, radiusTiles }) => ({ x, y, radiusTiles }));
  for (const f of field.s.flights) {
    const { seesTiles } = FLIGHTS[f.kind];
    if (f.side !== side || !seesTiles || f.phase === 'ready' || f.count === 0) continue;
    const at = flightPosition(f, field.tick);
    out.push({ x: Math.floor(at.x / S), y: Math.floor(at.y / S), radiusTiles: seesTiles });
  }
  return out;
}
