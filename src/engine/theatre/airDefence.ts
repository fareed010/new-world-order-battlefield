/** Interceptors against flights (docs/theatre-design.md, section 10): batteries on land and at sea, and fighters on patrol. */
import {
  ALERT,
  BATTERIES,
  CHAIR_DEFENCE,
  FLIGHTS,
  HIT_CLASSES,
  HOLD_TILES,
  NEW_MAGAZINE_PCT,
  PATROL,
  REFILL_QUIET_TICKS,
  REFILL_STEP_TICKS,
  type BatteryId,
} from '@/config/theatre';
import type { EntityId } from '@/shared/types';
import { SUBTILES_PER_TILE as S, entityCenter, type Entity } from '../types';
import { distSqTo, works, type Field } from './field';
import { aircraftLost, flightPosition, noteContact } from './flights';
import { payUpkeep, upkeepFunds } from './money';
import { SIDES, otherSide, type Flight, type SideIndex } from './state';

/** One interceptor's end, for drawing. Never hashed. */
export interface Intercept {
  readonly tick: number;
  /** The battery's entity, or -1 for a patrol. */
  readonly batteryId: EntityId;
  readonly flightId: number;
  /** Subtiles. */
  readonly x: number;
  readonly y: number;
  readonly hit: boolean;
}

export const hitColumn = (f: Pick<Flight, 'kind'>): number => HIT_CLASSES.indexOf(FLIGHTS[f.kind].hitClass);

export function armBattery(e: Entity, id: BatteryId, full: boolean): void {
  const { magazine } = BATTERIES[id];
  e.battery = { rounds: full ? magazine : Math.floor((magazine * NEW_MAGAZINE_PCT) / 100), readyAt: 0, refillAt: 0 };
}

/** One round more for each battery that is short, while there is money for upkeep, in id order. */
export function refillMagazines(field: Field): void {
  const { tick, s, host } = field;
  if (tick % REFILL_STEP_TICKS !== 0) return;
  for (const e of host.state.entities) {
    if (!e.battery || !works(e)) continue;
    const id = host.defOf(e)?.airDefence;
    const side = field.sideOf(e);
    if (!id || side === -1) continue;
    const spec = BATTERIES[id];
    if (e.battery.rounds >= spec.magazine || tick < e.battery.refillAt || upkeepFunds(s.sides[side]) < spec.roundCost) continue;
    payUpkeep(s.sides[side], spec.roundCost);
    e.battery.rounds++;
    e.battery.refillAt = tick + spec.refillTicks;
  }
}

interface Threat {
  f: Flight;
  x: number;
  y: number;
  column: number;
  /** Aimed at something of the side, so that 'hold' lets the batteries fire. */
  aimed: boolean;
}

/** The enemy flights this side has on its sensors, the first to arrive before the others. */
function threatsTo(field: Field, side: SideIndex): Threat[] {
  const { s, tick, host } = field;
  const out: Threat[] = [];
  for (const f of s.flights) {
    if (f.side === side || f.phase === 'ready' || f.count === 0 || f.trackedUntil[side] <= tick) continue;
    out.push({ f, ...flightPosition(f, tick), column: hitColumn(f), aimed: true });
  }
  if (s.sides[side].policy === 'hold') {
    const own = host.state.entities.filter((e) => field.sideOf(e) === side && e.hp > 0 && (e.kind === 'structure' || e.naval));
    for (const t of out) t.aimed = t.f.phase === 'out' && own.some((e) => distSqTo(e, t.f.target.x * S, t.f.target.y * S) <= (HOLD_TILES * S) ** 2);
  }
  return out.sort((a, b) => a.f.legEnd - b.f.legEnd || a.f.id - b.f.id);
}

export function airDefence(field: Field, seen: (hit: Intercept) => void): void {
  const { s, tick, host } = field;
  if (!s.flights.length) return;
  for (const side of SIDES) {
    const threats = threatsTo(field, side);
    if (!threats.length) continue;
    const { policy, alert } = s.sides[side];
    const shoot = (gun: Entity | null, t: Threat, shots: number, chance: number) => {
      let down = 0;
      for (let i = 0; i < shots; i++) {
        const hit = s.prng.nextInt(100) < chance;
        if (hit) down++;
        seen({ tick, batteryId: gun?.id ?? -1, flightId: t.f.id, x: t.x, y: t.y, hit });
      }
      if (down === 0) return;
      const lost = Math.min(down, t.f.count);
      t.f.count -= lost;
      // The crews report what shot at them.
      if (gun && FLIGHTS[t.f.kind].crewed) noteContact(field, otherSide(side), gun, s.sides[otherSide(side)].contacts.find((c) => c.id === gun.id)?.site ?? false);
      aircraftLost(field, t.f, lost, t);
      if (t.f.count === 0) field.tell(side, CHAIR_DEFENCE, 'intercepted', { x: Math.floor(t.x / S), y: Math.floor(t.y / S), n: t.f.launched, id: t.f.kind });
    };
    for (const e of host.state.entities) {
      const b = e.battery;
      if (!b || b.rounds === 0 || tick < b.readyAt || field.sideOf(e) !== side || !works(e)) continue;
      const id = host.defOf(e)?.airDefence;
      if (!id) continue;
      const spec = BATTERIES[id];
      const c = entityCenter(e);
      const reach = (spec.rangeTiles * S) ** 2;
      const alarmed = alert.untilTick > tick && (c.x - alert.x * S) ** 2 + (c.y - alert.y * S) ** 2 <= (ALERT.withinTiles * S) ** 2;
      // Half of the magazine is kept for what is worse than a drone.
      const sparing = !alarmed && policy !== 'all' && id !== 'point' && b.rounds * 2 <= spec.magazine;
      const t = threats.find((o) => o.f.count > 0 && o.aimed && spec.chances[o.column] > 0 && !(sparing && FLIGHTS[o.f.kind].hitClass === 'drone') && (o.x - c.x) ** 2 + (o.y - c.y) ** 2 <= reach);
      if (!t) continue;
      const shots = Math.min(spec.shots, t.f.count, b.rounds);
      if (b.rounds === spec.magazine) b.refillAt = tick + spec.refillTicks;
      b.rounds -= shots;
      b.readyAt = tick + spec.volleyTicks;
      b.refillAt = Math.max(b.refillAt, tick + REFILL_QUIET_TICKS);
      shoot(e, t, shots, spec.chances[t.column] + (alarmed && FLIGHTS[t.f.kind].hitClass !== 'hypersonic' ? ALERT.morePct : 0));
    }
    for (const p of s.flights) {
      const guards = FLIGHTS[p.kind].guardsTiles;
      if (p.side !== side || p.phase !== 'loiter' || !guards || p.count === 0 || (tick - p.legStart) % PATROL.everyTicks !== 0) continue;
      const at = flightPosition(p, tick);
      const t = threats.find((o) => o.f.count > 0 && PATROL.chances[o.column] > 0 && (o.x - at.x) ** 2 + (o.y - at.y) ** 2 <= (guards * S) ** 2);
      if (!t) continue;
      p.shots++;
      if (p.shots >= PATROL.volleys) p.loiterUntil = tick;
      shoot(null, t, Math.min(p.count, t.f.count), PATROL.chances[t.column]);
    }
  }
  if (s.flights.some((f) => f.count === 0)) s.flights = s.flights.filter((f) => f.count > 0);
}
