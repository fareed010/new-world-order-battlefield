/** What the Airlift can do for a player on a unit right now, for its key, its button and its words alike. Pure TypeScript. */

import { airliftRefusal, canFly, frontOf, landingSpot, type Entity, type Simulation } from '@/engine';
import { airliftUnit, onOwnLand } from '@/engine/airlift';
import { AIRLIFT } from '@/config/supportPowers';
import { TICK_RATE_HZ, type EntityId, type PlayerId, type TilePos } from '@/shared/types';
import { ownEntities } from './known';
import { wayOf } from './seatWords';

export type AirliftPlan =
  | { ok: true; unitId: EntityId; spot: TilePos }
  /** `why` answers a key press; `note` stands beside the button; `wait` = whole seconds until it is charged. */
  | { ok: false; why: string; note: string; wait: number };

export function hasAirlift(sim: Simulation, nation: PlayerId): boolean {
  return !!sim.findPlayer(nation)?.techTree.supportPowers.some((p) => p.kind === 'airlift');
}

/**
 * The flight of `unitId` (null = whichever unit goes) to `near`, or to the front without one. `seat` is the player
 * who asks.
 */
export function planAirlift(sim: Simulation, nation: PlayerId, seat: PlayerId, unitId: EntityId | null, near: TilePos | null): AirliftPlan {
  const no = (note: string, why: string, wait = 0): AirliftPlan => ({ ok: false, why, note, wait });
  const me = sim.findPlayer(nation);
  if (!me) return no('not here', 'No Airlift');
  if (!sim.isPowerReady(nation, AIRLIFT.id)) {
    const left = me.powerCooldowns[me.techTree.supportPowers.findIndex((p) => p.id === AIRLIFT.id)] ?? 0;
    const wait = Math.ceil((left * (me.lowPower ? 2 : 1)) / (sim.config.tickRateHz || TICK_RATE_HZ));
    const yard = ownEntities(sim, nation).some((e) => e.kind === 'structure' && e.complete && e.typeId === AIRLIFT.requiresStructure);
    return yard ? no('charging', `Airlift: ready in ${wait} s`, wait) : no('needs a Construction Yard', 'The Airlift needs a Construction Yard');
  }
  if (me.credits < AIRLIFT.cost) return no(`needs $${AIRLIFT.cost}`, `The Airlift costs ${AIRLIFT.cost} credits`);
  const unit = unitId === null ? null : sim.getEntity(unitId);
  if (unitId !== null) {
    if (!unit || !canBeLifted(sim, unit)) return no('land units only', 'Only an armed land unit can fly');
    if (!onOwnLand(sim, me, unit)) return no('only from your land', 'The Airlift picks units up on your own land: drive back there first');
    if (sim.tick - unit.lastHitTick < AIRLIFT.quietTicks) return no('wait: under fire', 'The Airlift cannot land under fire: break off first');
  }
  const to = near ?? frontOf(sim, nation);
  if (!to) return no('no fight to fly to', 'No front to fly to yet: drive there, or press Esc, then Y, and pick a place');
  const spot = landingSpot(sim, nation, to);
  if (!spot) return no('no safe landing', 'No safe place to land near the front. Press Esc, then Y: green ground is where it can land');
  if (unit && !canFly(sim, unit, spot)) {
    const go = wayOf(sim.getUnitDef(unit)).go;
    return no(`front is close: ${go}`, `The front is less than ${AIRLIFT.minTiles} tiles away: ${go} there`);
  }
  const why = airliftRefusal(sim, nation, seat, spot);
  if (why) return no('nobody can fly', why);
  return { ok: true, unitId: unitId ?? airliftUnit(sim, nation, seat, spot)!.id, spot };
}

/** A kind of unit the Airlift takes at all: armed, and it goes by land. */
export function canBeLifted(sim: Simulation, e: Entity): boolean {
  return e.hp > 0 && e.transportId === null && e.layer !== 'air' && !e.naval && !!sim.getUnitDef(e)?.weapon;
}

const SCAN_MS = 2;

/**
 * Every tile the Airlift could land on now, for the picture while it is aimed. Asked of the same rule that judges
 * the click, nearest to `from` first and a little before each picture, round and round.
 */
export class LandingGround {
  /** 0 = not asked yet, 1 = yes, 2 = no. */
  readonly tiles: Uint8Array;
  readonly width: number;
  private readonly order: Uint32Array;
  private next = 0;

  constructor(private readonly sim: Simulation, private readonly nation: PlayerId, private readonly seat: PlayerId, from: TilePos) {
    const { width, height } = sim.state;
    this.width = width;
    this.tiles = new Uint8Array(width * height);
    const far = (i: number) => (i % width - from.x) ** 2 + (Math.floor(i / width) - from.y) ** 2;
    this.order = Uint32Array.from({ length: width * height }, (_, i) => i).sort((a, b) => far(a) - far(b));
  }

  /** Ask on for up to `ms`, at most once round. */
  scan(ms = SCAN_MS): void {
    const until = performance.now() + ms;
    for (let n = 0; n < this.order.length; n++) {
      const i = this.order[this.next];
      this.next = (this.next + 1) % this.order.length;
      this.tiles[i] = airliftRefusal(this.sim, this.nation, this.seat, { x: i % this.width, y: Math.floor(i / this.width) }) === null ? 1 : 2;
      if (n % 16 === 15 && performance.now() >= until) return;
    }
  }

  /** The tile nearest `to` that works, as far as asked. */
  nearest(to: TilePos): TilePos | null {
    let best = -1;
    let least = Infinity;
    for (let i = 0; i < this.tiles.length; i++) {
      if (this.tiles[i] !== 1) continue;
      const d = (i % this.width - to.x) ** 2 + (Math.floor(i / this.width) - to.y) ** 2;
      if (d < least) [best, least] = [i, d];
    }
    return best < 0 ? null : { x: best % this.width, y: Math.floor(best / this.width) };
  }
}
