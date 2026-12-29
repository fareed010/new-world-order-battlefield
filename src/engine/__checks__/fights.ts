/**
 * Set-piece fights by numbers (globe loop 109): equal mixed armies on open ground with a few rocks, a tank driven by
 * hand in a battle that keeps going, and how large the fights of ordinary matches between AI nations get.
 *
 *   npm run fights                      with the rules of a new match, about half a minute
 *   npm run fights -- --before          the same fights without MatchConfig.bigFights
 *   npm run fights -- --without=finalRules   without that one setting
 *   npm run fights -- --seeds=12        more fights of each kind (default 6)
 *   npm run fights -- --only=rides --from=home   rides in the tank furthest from the enemy, not the foremost
 *   npm run fights -- --only=fights     only 'fights', 'driver', 'matches' or 'rides'
 *   npm run fights -- --only=slots      equal money of one slot, nation against nation: how often each wins (rules of a new match)
 *   npm run fights -- --only=slots --slot=heavy_tank   one slot, or with --without=nativeArms the common weapons; --jobs=1 for one process
 *   npm run fights -- --only=versus --slot=heavy_tank --against=rocket_trooper   one slot against another for equal money, every nation against every other
 *
 * A report, not a check: bigFights.ts holds a few of these numbers to their bounds. Same seed, same numbers.
 */

import { fork } from 'node:child_process';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { TICK_RATE_HZ, compareCommands, type GameCommand, type MatchConfig } from '@/shared/types';
import type { AIDifficulty } from '@/config/ai';
import { NEW_MATCH_RULES, PLAYABLE_COUNTRY_IDS, getCountryTechTree, type PlayableCountryId, type ResolvedUnit } from '@/config/countries';
import { ABILITIES, abilityOf, arcs, drivenWeapon } from '@/config/driving';
import { SUBTILES_PER_TILE as S } from '@/config/units';
import { AIController } from '../ai/AIController';
import { coverBetween, headingOf } from '../drive';
import { Mulberry32 } from '../prng';
import { Simulation } from '../Simulation';
import { Terrain, isTilePassable, type Entity, type PlayerState } from '../types';

type Body = Record<string, unknown> & { type: string };

/** Rides in the tank furthest from the enemy instead of the foremost: `--from=home`, for how long the way to the fight is. */
const FROM_HOME = process.argv.includes('--from=home');
/** Settings to leave out: `--without=finalRules`. */
const WITHOUT = process.argv.find((a) => a.startsWith('--without='))?.split('=')[1].split(',') ?? [];

/** The rules of a new match that matter here. */
export const rules = (bigFights: boolean): Partial<MatchConfig> =>
  Object.fromEntries(['steadyWar', 'longGuns', 'spacing', 'lastingOre', ...(bigFights ? ['bigFights', 'finalRules'] : [])].filter((k) => !WITHOUT.includes(k)).map((k) => [k, true]));

/** What a dozen units of an ordinary army are, in order; larger armies start over. */
const ARMY = ['light_tank', 'rifleman', 'heavy_tank', 'rocket_trooper', 'light_tank', 'rifleman', 'light_tank', 'rocket_trooper', 'artillery', 'rifleman', 'heavy_tank', 'recon_buggy'] as const;
/** Tiles between the front rows at the start, and units in a row. */
const APART = 20;
const ROW = 5;
const seconds = (ticks: number) => ticks / TICK_RATE_HZ;
const tiles = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y) / S;

interface Duel {
  nations: readonly [PlayableCountryId, PlayableCountryId];
  armies: readonly [{ id: string; count: number }, { id: string; count: number }];
  nativeArms: boolean;
  water: boolean;
}

/** An open field with rocks, the same for both sides, and two armies of one nation's units. */
export class Battle {
  readonly sim: Simulation;
  readonly sides: readonly [PlayerState, PlayerState];
  readonly rng: Mulberry32;
  private seq = 0;

  /** `duel`: two nations, the units each brings, and the rules of a new match. */
  constructor(seed: number, bigFights: boolean, size: number, private readonly kinds: readonly string[] = ARMY, duel?: Duel) {
    this.rng = new Mulberry32(seed * 7919 + 13);
    this.sim = new Simulation({
      matchId: 'FIGHTS', matchSeed: seed, tickRateHz: TICK_RATE_HZ, inputDelayTicks: 1, mapId: 'random',
      // A third nation, so that nobody wins.
      players: [...(duel?.nations ?? ['usa', 'usa']), 'usa'].map((countryId, i) => ({ id: `n-${i}`, name: `N${i}`, slot: i, countryId })),
      ...(duel ? { ...NEW_MATCH_RULES, steadyWar: true, spacing: true, lastingOre: true, nativeArms: duel.nativeArms } : rules(bigFights)),
    });
    const { state } = this.sim;
    this.sides = [this.sim.getPlayer('n-0'), this.sim.getPlayer('n-1')];
    state.tiles.fill(duel?.water ? Terrain.Water : Terrain.Grass);
    state.ore.fill(0);
    // Only the armies count; the Construction Yards stay in their corners.
    for (const e of state.entities) if (e.kind === 'unit') e.hp = 0;
    this.sim.step([]);
    const { width: W, height: H } = state;
    for (let k = 0; k < 7; k++) {
      const x = (W >> 1) - 9 + this.below(9);
      const y = (H >> 1) - 11 + k * 3 + this.below(2);
      for (const i of [y * W + x, y * W + x + 1]) {
        state.tiles[i] = Terrain.Rock;
        state.tiles[W * H - 1 - i] = Terrain.Rock;
      }
    }
    for (const side of [0, 1] as const) for (let k = 0; k < (duel?.armies[side].count ?? size); k++) this.enter(side, k, APART / 2 + Math.floor(k / ROW), duel?.armies[side].id);
  }

  below(n: number): number {
    return this.rng.nextU32() % n;
  }

  /** The k-th unit of an army takes its place this many tiles from the middle. */
  enter(side: 0 | 1, k: number, back: number, kind = this.kinds[k % this.kinds.length]): Entity {
    const p = this.sides[side];
    const { width: W, height: H } = this.sim.state;
    const make = this.sim as unknown as { spawnUnitNear(p: PlayerState, def: unknown, near: Entity): Entity };
    const out = side ? 1 : -1;
    const x = (W >> 1) + out * back;
    const y = (H >> 1) + ((k % ROW) - (ROW >> 1)) * 2 + (this.below(2) ? 1 : 0);
    const u = make.spawnUnitNear(p, p.techTree.units[kind], this.sim.state.entities[0]);
    u.x = u.prevX = x * S + (S >> 1);
    u.y = u.prevY = y * S + (S >> 1);
    return u;
  }

  army(side: 0 | 1): Entity[] {
    return this.sim.state.entities.filter((e) => e.kind === 'unit' && e.hp > 0 && e.ownerId === this.sides[side].id);
  }

  goal(): { x: number; y: number } {
    const { width: W, height: H } = this.sim.state;
    return { x: (W >> 1) * S + S * 4, y: (H >> 1) * S };
  }

  /** Attack-move to where the other army came from. */
  advance(side: 0 | 1, units: readonly Entity[]): Body & { side: 0 | 1 } {
    const { width: W, height: H } = this.sim.state;
    return { side, type: 'MOVE', attackMove: true, unitIds: units.map((u) => u.id), target: { x: (W >> 1) + (side ? -APART / 2 : APART / 2), y: H >> 1 } };
  }

  step(orders: readonly (Body & { side: 0 | 1 })[] = []): void {
    this.sim.step(orders.map(({ side, ...c }) => ({ ...c, playerId: this.sides[side].id, tick: this.sim.tick + 1, seq: this.seq++ }) as unknown as GameCommand).sort(compareCommands));
  }
}

export interface FightResult {
  /** Seconds from the first shot until a quarter, half and all of the losing army is gone. */
  quarter: number;
  half: number;
  whole: number;
  /** Tiles between a straight-firing gun and the unit it fired at, one per shot. */
  range: number[];
  /** Units firing, percent of those alive, over the fight's first ten seconds. */
  inAction: number;
  /** Largest distance between two units of an army across its way forward, five seconds in. */
  front: number;
  /** The side left. */
  winner: number;
  /** Losing side's strength left, winner's strength left (units). */
  left: number;
}

/** `focus`: tanks only, and the first side is told to shoot at one target together. */
export function fight(seed: number, size: number, bigFights: boolean, focus = false): FightResult {
  const b = new Battle(seed, bigFights, size, focus ? ['light_tank'] : ARMY);
  b.step([b.advance(0, b.army(0)), b.advance(1, b.army(1))]);
  const range: number[] = [];
  let first = -1;
  let front = 0;
  let action = 0;
  let looks = 0;
  const gone: (number | undefined)[] = [];
  while (b.sim.tick < 20 * 240) {
    const orders: (Body & { side: 0 | 1 })[] = [];
    if (focus && first >= 0 && b.sim.tick % 10 === 0) {
      const guns = b.army(0).filter((u) => u.order === 'attack');
      const foes = b.army(1);
      if (guns.length && foes.length) {
        // One after another, the one most of them can hit.
        const hits = (t: Entity) => guns.filter((u) => tiles(u, t) <= b.sim.getUnitDef(u)!.weapon!.rangeTiles + 0.5);
        const best = foes.map((t) => ({ t, by: hits(t) })).filter((p) => p.by.length > 1).sort((p, q) => q.by.length - p.by.length || p.t.hp - q.t.hp || p.t.id - q.t.id)[0];
        const lost = (u: Entity) => {
          const t = u.targetId !== null ? b.sim.getEntity(u.targetId) : undefined;
          return u.autoTarget || !t || tiles(u, t) > b.sim.getUnitDef(u)!.weapon!.rangeTiles + 0.5;
        };
        const fresh = best?.by.filter(lost) ?? [];
        // Nobody runs after a target that got away.
        const strays = guns.filter((u) => !u.autoTarget && lost(u) && !fresh.includes(u));
        if (strays.length) orders.push(b.advance(0, strays));
        if (fresh.length) orders.push({ side: 0, type: 'ATTACK', unitIds: fresh.map((u) => u.id), targetId: best.t.id });
      const idle = b.army(0).filter((u) => u.order === 'idle');
        if (idle.length) orders.push(b.advance(0, idle));
      }
    }
    // Whoever lost sight of the enemy goes on looking for him.
    if (b.sim.tick % 60 === 0) {
      for (const side of [0, 1] as const) {
        const idle = b.army(side).filter((u) => u.order === 'idle');
        const foe = b.army(side ? 0 : 1)[0];
        if (idle.length && foe) orders.push({ side, type: 'MOVE', attackMove: true, unitIds: idle.map((u) => u.id), target: { x: Math.floor(foe.x / S), y: Math.floor(foe.y / S) } });
      }
    }
    b.step(orders);
    const { tick } = b.sim;
    for (const e of b.sim.state.entities) {
      if (e.lastFireTick !== tick || e.lastFireTargetId === null) continue;
      if (first < 0) first = tick;
      const t = b.sim.getEntity(e.lastFireTargetId);
      if (t && !arcs(b.sim.getUnitDef(e)!.weapon!)) range.push(tiles(e, t));
    }
    if (first < 0) continue;
    const armies = [b.army(0), b.army(1)];
    if (tick - first <= 200 && tick % 20 === 0) {
      const all = armies.flat();
      action += all.filter((u) => u.lastFireTick > tick - 60).length / all.length;
      looks++;
    }
    if (tick - first === 100) front = Math.max(...armies.map((a) => (Math.max(...a.map((u) => u.y)) - Math.min(...a.map((u) => u.y))) / S));
    const least = Math.min(armies[0].length, armies[1].length);
    [0.75, 0.5, 0].forEach((share, i) => {
      if (gone[i] === undefined && least <= size * share) gone[i] = tick - first;
    });
    if (gone[2] !== undefined) break;
  }
  const end = b.sim.tick - first;
  const [mine, theirs] = [b.army(0).length, b.army(1).length];
  return { quarter: seconds(gone[0] ?? end), half: seconds(gone[1] ?? end), whole: seconds(gone[2] ?? end), range, inAction: (100 * action) / Math.max(1, looks), front, winner: mine === theirs ? -1 : mine > theirs ? 0 : 1, left: Math.max(mine, theirs) };
}

const SLOT_IDS = ['rifleman', 'rocket_trooper', 'recon_buggy', 'light_tank', 'heavy_tank', 'artillery', 'attack_helicopter', 'gunboat', 'destroyer'] as const;
/** One slot against another: these as well. */
const VERSUS_IDS = [...SLOT_IDS, 'air_guard'] as const;
type SlotName = (typeof VERSUS_IDS)[number];

const slotUnit = (nation: PlayableCountryId, slot: SlotName, nativeArms: boolean) => {
  const { units } = getCountryTechTree(nation, null, { ...NEW_MATCH_RULES, nativeArms });
  return Object.values(units).find((u) => (u.replaces ?? u.id) === slot)!;
};

/** How many times their price the troopers count against helicopters: from never beaten to always, so in turns. */
const TROOPER_WORTH = [1.8, 2.1, 2.4, 2.7, 3] as const;

/** Between four and a dozen each, for sums as equal as they get; of equal ones the pair nearest to eight. */
function equalMoney(a: number, b: number): [number, number] {
  let best: [number, number] = [8, 8];
  const off = ([m, n]: [number, number]) => Math.abs(m * a - n * b) / Math.max(m * a, n * b) + Math.abs(m + n - 16) / 1000;
  for (let m = 4; m <= 12; m++) for (let n = 4; n <= 12; n++) if (off([m, n]) < off(best)) best = [m, n];
  return best;
}

/** Equal money of one slot, `nations` from left and right: 1 when the first wins, 0 when the second does, a half when neither. Helicopters cannot hit each other: there the other side brings rocket troopers, for less money, or no helicopter ever wins. */
export function slotFight(seed: number, slot: SlotName, nations: readonly [PlayableCountryId, PlayableCountryId], nativeArms: boolean): number {
  const [a, b] = [slotUnit(nations[0], slot, nativeArms), slotUnit(nations[1], slot === 'attack_helicopter' ? 'rocket_trooper' : slot, nativeArms && slot !== 'attack_helicopter')];
  return moneyFight(seed, nations, [a, b], slot === 'attack_helicopter' ? b.cost * TROOPER_WORTH[(seed >> 1) % TROOPER_WORTH.length] : b.cost, nativeArms);
}

/** Equal money of `a` and `b`, of these nations: 1 when the first wins, 0 when the second does, a half when neither. `price`: what one b counts for. */
function moneyFight(seed: number, nations: readonly [PlayableCountryId, PlayableCountryId], [a, b]: readonly [ResolvedUnit, ResolvedUnit], price: number, nativeArms: boolean): number {
  const [m, n] = equalMoney(a.cost, price);
  // Odd seeds change places.
  const swap = seed % 2 === 1;
  const two = <T>(x: T, y: T): readonly [T, T] => (swap ? [y, x] : [x, y]);
  const f = new Battle(seed >> 1, true, 0, ARMY, { nations: two(nations[0], nations[1]), armies: two({ id: a.id, count: m }, { id: b.id, count: n }), nativeArms, water: a.category === 'naval' });
  f.step([f.advance(0, f.army(0)), f.advance(1, f.army(1))]);
  const worth = (side: 0 | 1) => f.army(side).reduce((sum, e) => sum + (e.hp / e.maxHp) * f.sim.getUnitDef(e)!.cost, 0);
  while (f.sim.tick < 20 * 240 && f.army(0).length && f.army(1).length) {
    const orders: (Body & { side: 0 | 1 })[] = [];
    if (f.sim.tick % 60 === 0) {
      for (const side of [0, 1] as const) {
        const idle = f.army(side).filter((u) => u.order === 'idle');
        const foe = f.army(side ? 0 : 1)[0];
        if (idle.length && foe) orders.push({ side, type: 'MOVE', attackMove: true, unitIds: idle.map((u) => u.id), target: { x: Math.floor(foe.x / S), y: Math.floor(foe.y / S) } });
      }
    }
    f.step(orders);
  }
  const [mine, theirs] = swap ? [worth(1), worth(0)] : [worth(0), worth(1)];
  return mine === theirs ? 0.5 : mine > theirs ? 1 : 0;
}

/** The same with two slots: `slot` of the first nation against `against` of the second. */
export function versus(seed: number, slot: SlotName, against: SlotName, nations: readonly [PlayableCountryId, PlayableCountryId], nativeArms: boolean): number {
  const [a, b] = [slotUnit(nations[0], slot, nativeArms), slotUnit(nations[1], against, nativeArms)];
  return moneyFight(seed, nations, [a, b], b.cost, nativeArms);
}

/** auto: on the army's orders. careless: straight at the nearest enemy. careful: see `Driver`. */
export type Play = 'auto' | 'careless' | 'careful';
/** Ticks from seeing something to the command taking effect, and between two decisions. */
const LAG = 6;
const DECIDE_EVERY = 5;
/** The battle keeps its size by reinforcements from behind. */
const REINFORCE_TICKS = 100;

/** What a driver knows of the battle. */
interface Field {
  sim: Simulation;
  army(side: 0 | 1): Entity[];
  below(n: number): number;
  /** Where he looks for the enemy while he sees none. */
  goal(me: Entity): { x: number; y: number };
}

/**
 * Careful play by simple rules a person follows: front to the nearest enemy and at the end of its own reach, smoke when
 * hit, behind a rock when a third of the hull is gone and there is one near, out of contact with a third left, and back
 * once it is mended, or after twenty seconds when nothing mends it.
 */
class Driver {
  private away = false;
  /** It went back in as damaged as it left, and stays to the end. */
  private stubborn = false;
  private quietSince = 0;
  private lowest = 0;

  orders(b: Field, me: Entity, play: Play): Body[] {
    const { sim } = b;
    const { state } = sim;
    const vis = sim.getVisibility(me.ownerId);
    const seen = b.army(1).filter((e) => vis[Math.floor(e.y / S) * state.width + Math.floor(e.x / S)] === 2);
    // Where they were a moment ago: he reacts, he does not foresee.
    const foes = seen.map((e) => ({ e, x: e.x - (e.x - e.prevX) * LAG, y: e.y - (e.y - e.prevY) * LAG, reach: sim.getUnitDef(e)!.weapon!.rangeTiles + 0.5 }));
    const near = [...foes].sort((p, q) => tiles(me, p) - tiles(me, q) || p.e.id - q.e.id)[0];
    const out: Body[] = [];
    const go = (heading: number | null, throttle: number) => out.push({ type: 'DRIVE', unitId: me.id, heading, throttle });
    const wobble = b.below(17) - 8;
    if (!near) {
      if (play === 'careful' && this.away && !this.mended(b, me, false)) go(null, 0);
      else {
        const to = b.goal(me);
        go((headingOf(to.x - me.x || 1, to.y - me.y) + wobble) & 255, 1);
      }
      out.push({ type: 'FIRE_AT', unitId: me.id, aim: null });
      return out;
    }
    const w = drivenWeapon(sim.getUnitDef(me)!.weapon!);
    const facing = headingOf(near.x - me.x || 1, near.y - me.y);
    const target = foes.filter((f) => tiles(me, f) <= w.full.rangeTiles && !coverBetween(state, me.x, me.y, f.x, f.y)).sort((p, q) => tiles(me, p) - tiles(me, q) || p.e.id - q.e.id)[0];
    if (play === 'careless') {
      go((facing + wobble) & 255, 1);
      out.push({ type: 'FIRE_AT', unitId: me.id, aim: target?.e.id ?? null });
      return out;
    }
    const contact = foes.some((f) => tiles(me, f) <= f.reach + 1.5);
    if (me.hp * 2 > me.maxHp) this.stubborn = false;
    if (!this.away && !this.stubborn && me.hp * 3 < me.maxHp) {
      this.away = true;
      this.quietSince = sim.tick;
      this.lowest = me.hp;
    }
    if (this.away && this.mended(b, me, contact)) this.away = false;
    const hurt = sim.tick - me.lastHitTick < 20;
    if (hurt && (!me.ability || sim.tick >= me.ability.readyTick) && ABILITIES[abilityOf(sim.getUnitDef(me)!)].speedPct > 0) out.push({ type: 'USE_ABILITY', unitId: me.id });
    const d = tiles(me, near);
    const back = () => go((facing + wobble) & 255, -1);
    if (this.away) {
      // Front to the enemy while he can reach it, then home at full speed.
      if (contact) back();
      else if (foes.some((f) => tiles(me, f) <= f.reach + 5)) go((facing + 128 + wobble) & 255, 1);
      else go(null, 0);
    } else if (hurt && me.hp * 3 < me.maxHp * 2 && this.behind(b, me, near)) {
      const to = this.behind(b, me, near)!;
      const way = headingOf(to.x - me.x || 1, to.y - me.y);
      const reverse = Math.abs(((way - facing + 384) & 255) - 128) > 64;
      go((way + (reverse ? 128 : 0)) & 255, reverse ? -1 : 1);
    } else if (d > w.full.rangeTiles) go((facing + wobble) & 255, 1);
    else if (d < w.full.rangeTiles - 1.5) back();
    else go(facing, 0);
    out.push({ type: 'FIRE_AT', unitId: me.id, aim: target?.e.id ?? null });
    return out;
  }

  /** The nearest place within three tiles where rock stands between it and the enemy, or null. */
  private behind(b: Field, me: Entity, foe: { x: number; y: number }): { x: number; y: number } | null {
    const { state } = b.sim;
    let best: { x: number; y: number } | null = null;
    for (let dy = -3; dy <= 3; dy++) {
      for (let dx = -3; dx <= 3; dx++) {
        const tx = Math.floor(me.x / S) + dx;
        const ty = Math.floor(me.y / S) + dy;
        const at = { x: tx * S + (S >> 1), y: ty * S + (S >> 1) };
        if (!isTilePassable(state, tx, ty) || !coverBetween(state, at.x, at.y, foe.x, foe.y)) continue;
        if (!best || tiles(me, at) < tiles(me, best)) best = at;
      }
    }
    return best;
  }

  /** Mended, or nothing has mended it for twenty seconds out of contact. */
  private mended(b: Field, me: Entity, contact: boolean): boolean {
    const { tick } = b.sim;
    if (contact || me.hp > this.lowest) this.quietSince = tick;
    this.lowest = me.hp;
    if (me.hp * 4 >= me.maxHp * 3) return true;
    if (tick - this.quietSince <= 400) return false;
    this.stubborn = true;
    return true;
  }
}

export interface DriveResult {
  /** Seconds from taking the unit to its first shot given or taken (rides only). */
  trip?: number;
  /** Seconds from the first shot at it, or by it, until it fell; the limit when it did not. */
  life: number;
  /** Those of them with an armed enemy within FIGHT_TILES. */
  inFight: number;
  fell: boolean;
  kills: number;
}

/** One tank of twelve against twelve, in a battle that both sides keep feeding for at most `limit` seconds. */
export function driven(seed: number, play: Play, bigFights: boolean, limit = 900, size = 12): DriveResult {
  const b = new Battle(seed, bigFights, size);
  b.step([b.advance(0, b.army(0)), b.advance(1, b.army(1))]);
  // Light and heavy tanks take turns.
  const me = b.army(0).filter((e) => e.typeId === (seed % 2 ? 'light_tank' : 'heavy_tank'))[0];
  const driver = new Driver();
  let met = -1;
  let next = size;
  let near = 0;
  while (b.sim.tick < limit * TICK_RATE_HZ) {
    const { tick } = b.sim;
    const orders: (Body & { side: 0 | 1 })[] = [];
    if (tick % REINFORCE_TICKS === 0) {
      for (const side of [0, 1] as const) {
        const fresh: Entity[] = [];
        for (let n = b.army(side).length; n < size; n++) fresh.push(b.enter(side, next++, APART / 2 + 4));
        const idle = b.army(side).filter((u) => u.order === 'idle' && u !== me);
        if (idle.length) orders.push(b.advance(side, idle));
      }
    }
    if (play !== 'auto' && tick % DECIDE_EVERY === 0) orders.push(...driver.orders(b, me, play).map((o) => ({ ...o, side: 0 as const })));
    if (play === 'auto' && me.order === 'idle' && tick % DECIDE_EVERY === 0) orders.push(b.advance(0, [me]));
    b.step(orders);
    if (met < 0 && (me.lastHitTick === b.sim.tick || me.lastFireTick === b.sim.tick)) met = b.sim.tick;
    if (met >= 0 && b.army(1).some((e) => tiles(e, me) <= FIGHT_TILES)) near++;
    if (me.hp <= 0) break;
  }
  return { life: seconds(b.sim.tick - Math.max(0, met)), inFight: seconds(near), fell: me.hp <= 0, kills: me.kills };
}

export interface MatchResult {
  /** Most units in one fight, for every two minutes of the match. */
  largest: number[];
  /** Armed units of both nations at the end of every two minutes, and the richest one's bank. */
  armies: number[];
  bank: number[];
  /** Tiles between a straight-firing gun on the ground and the unit it fired at, one per shot. */
  range: number[];
}

/** Units that fired or were hit in the last five seconds, within this many tiles of one of them, are one fight. */
const FIGHT_TILES = 9;

/** Two AI nations of one level. */
export class AIMatch {
  readonly sim: Simulation;
  readonly ais: AIController[];

  constructor(seed: number, mapId: string, level: AIDifficulty, bigFights: boolean) {
    const config: MatchConfig = {
      matchId: 'FIGHTS', matchSeed: seed, tickRateHz: TICK_RATE_HZ, inputDelayTicks: 1, mapId,
      players: ['usa', 'russia'].map((countryId, i) => ({ id: `n-${i}`, name: `N${i}`, slot: i, countryId })),
      airlift: true, mapEvents: true, raids: true, navies: true, ...rules(bigFights),
    };
    this.sim = new Simulation(config);
    this.ais = config.players.map((p) => new AIController(this.sim, p.id, level, new Set()));
  }

  /** `orders`: what a player of the first nation does himself, with the unit he drives out of his AI's hands. */
  step(orders: readonly Body[] = [], ridden = -1): void {
    this.sim.step(
      this.ais
        .flatMap((ai, i) => {
          const own = ai.update().map((c) => ('unitIds' in c && i === 0 ? { ...c, unitIds: c.unitIds.filter((id) => id !== ridden) } : c));
          return [...own.filter((c) => !('unitIds' in c) || c.unitIds.length), ...(i ? [] : orders)].map((c, seq) => ({ ...c, playerId: ai.playerId, tick: this.sim.tick + 1, seq }) as GameCommand);
        })
        .sort(compareCommands),
    );
  }

  digest(): string {
    return `${this.sim.checksum()} ${this.ais.map((ai) => ai.stateDigest()).join()}`;
  }
}

export function match(seed: number, mapId: string, level: AIDifficulty, bigFights: boolean, minutes = 12): MatchResult {
  const m = new AIMatch(seed, mapId, level, bigFights);
  const { sim } = m;
  const out: MatchResult = { largest: [], armies: [], bank: [], range: [] };
  const span = TICK_RATE_HZ * 120;
  while (sim.state.phase !== 'finished' && sim.tick < span * (minutes / 2)) {
    m.step();
    for (const e of sim.state.entities) {
      if (e.kind !== 'unit' || e.layer !== 'ground' || e.lastFireTick !== sim.tick || e.lastFireTargetId === null) continue;
      const t = sim.getEntity(e.lastFireTargetId);
      if (t?.kind === 'unit' && t.layer === 'ground' && !arcs(sim.getUnitDef(e)!.weapon!)) out.range.push(tiles(e, t));
    }
    if (sim.tick % 60) continue;
    const k = Math.floor(sim.tick / span);
    const armed = sim.state.entities.filter((e) => e.kind === 'unit' && e.hp > 0 && sim.getUnitDef(e)?.weapon);
    const busy = armed.filter((e) => Math.max(e.lastFireTick, e.lastHitTick) > sim.tick - 100);
    const most = Math.max(0, ...busy.map((e) => busy.filter((o) => tiles(e, o) <= FIGHT_TILES).length));
    out.largest[k] = Math.max(out.largest[k] ?? 0, most);
    out.armies[k] = armed.length;
    out.bank[k] = Math.max(...sim.state.players.map((p) => p.credits));
  }
  return out;
}

/** Ticks into a match from which somebody rides, and without contact until he takes another unit. */
const RIDES_FROM = TICK_RATE_HZ * 240;
const RIDE_PATIENCE = TICK_RATE_HZ * 60;
const RIDE_LIMIT = TICK_RATE_HZ * 600;

/** Whole matches between two AI nations, one with a player who rides its foremost tank, and the next when that is lost: each ride that met the enemy. */
export function rides(seed: number, mapId: string, level: AIDifficulty, play: Play, bigFights: boolean, minutes = 20): DriveResult[] {
  const m = new AIMatch(seed, mapId, level, bigFights);
  const { sim } = m;
  const rng = new Mulberry32(seed * 7919 + 13);
  const ids = m.ais.map((ai) => ai.playerId);
  const armed = (side: 0 | 1) => sim.state.entities.filter((e) => e.kind === 'unit' && e.layer === 'ground' && e.hp > 0 && e.ownerId === ids[side] && !!sim.getUnitDef(e)?.weapon);
  const theirs = (me: { x: number; y: number }) => sim.state.entities.filter((e) => e.ownerId === ids[1] && e.hp > 0).reduce<Entity | null>((a, e) => (!a || tiles(me, e) < tiles(me, a) ? e : a), null);
  const field: Field = { sim, army: armed, below: (n) => rng.nextU32() % n, goal: (me) => theirs(me) ?? me };
  const out: DriveResult[] = [];
  let ride: { me: Entity; driver: Driver; from: number; met: number; near: number; kills: number } | null = null;
  const end = (fell: boolean) => {
    if (ride && ride.met >= 0) out.push({ trip: seconds(ride.met - ride.from), life: seconds(sim.tick - ride.met), inFight: seconds(ride.near), fell, kills: ride.me.kills - ride.kills });
    ride = null;
  };
  while (sim.state.phase !== 'finished' && sim.tick < minutes * 60 * TICK_RATE_HZ) {
    if (!ride && sim.tick >= RIDES_FROM && sim.tick % 20 === 0) {
      const tanks = armed(0).filter((e) => (e.typeId === 'light_tank' || e.typeId === 'heavy_tank') && e.hp === e.maxHp && sim.tick - e.lastHitTick > 100);
      const at = (e: Entity) => tiles(e, theirs(e) ?? e);
      const me = tanks.sort((a, b) => (FROM_HOME ? at(b) - at(a) : at(a) - at(b)) || a.id - b.id)[0];
      if (me) ride = { me, driver: new Driver(), from: sim.tick, met: -1, near: 0, kills: me.kills };
    }
    const now = ride;
    m.step(now && play !== 'auto' && sim.tick % DECIDE_EVERY === 0 ? now.driver.orders(field, now.me, play) : [], now && play !== 'auto' ? now.me.id : -1);
    if (!now) continue;
    if (now.met < 0 && (now.me.lastHitTick === sim.tick || now.me.lastFireTick === sim.tick)) now.met = sim.tick;
    if (now.met >= 0 && armed(1).some((e) => tiles(e, now.me) <= FIGHT_TILES)) now.near++;
    if (now.me.hp <= 0) end(true);
    else if (now.met >= 0 ? sim.tick - now.met > RIDE_LIMIT : sim.tick - now.from > RIDE_PATIENCE) end(false);
  }
  end(false);
  return out;
}

// ---------------------------------------------------------------------------
// Report
// ---------------------------------------------------------------------------

type Job = { kind: 'fight'; seed: number; size: number; focus: boolean } | { kind: 'driver'; seed: number; play: Play } | { kind: 'match'; seed: number; mapId: string; level: AIDifficulty } | { kind: 'rides'; seed: number; mapId: string; level: AIDifficulty; play: Play } | { kind: 'slot'; seed: number; slot: SlotName; nations: readonly [PlayableCountryId, PlayableCountryId]; against?: SlotName };
type Done = Job & { result: number | FightResult | DriveResult | MatchResult | DriveResult[] };

/** As new battles have it, unless `--without=nativeArms`. */
const NATIVE = !WITHOUT.includes('nativeArms');
const run = (j: Job, big: boolean) => (j.kind === 'slot' ? (j.against ? versus(j.seed, j.slot, j.against, j.nations, NATIVE) : slotFight(j.seed, j.slot, j.nations, NATIVE)) : j.kind === 'fight' ? fight(j.seed, j.size, big, j.focus) : j.kind === 'driver' ? driven(j.seed, j.play, big) : j.kind === 'rides' ? rides(j.seed, j.mapId, j.level, j.play, big) : match(j.seed, j.mapId, j.level, big));
const flag = (name: string, fallback: string) => process.argv.find((a) => a.startsWith(`--${name}=`))?.split('=')[1] ?? fallback;
export const middle = (v: readonly number[], q = 0.5) => [...v].sort((a, b) => a - b)[Math.min(v.length - 1, Math.floor(v.length * q))] ?? 0;
const mean = (v: readonly number[]) => v.reduce((a, b) => a + b, 0) / Math.max(1, v.length);

function all(jobs: Job[]): Promise<Done[]> {
  const done: Done[] = [];
  const workers = Math.min(jobs.length, Number(flag('jobs', String(Math.max(1, os.cpus().length - 3)))));
  return Promise.all(
    Array.from({ length: workers }, () => new Promise<void>((resolve, reject) => {
      const child = fork(fileURLToPath(import.meta.url), [...process.argv.slice(2), '--worker'], { execArgv: process.execArgv });
      const next = () => {
        const job = jobs.shift();
        if (job) child.send(job);
        else child.disconnect();
      };
      child.on('message', (d: Done) => {
        done.push(d);
        next();
      });
      child.on('exit', (code) => (code === 0 ? resolve() : reject(new Error(`fights worker exited with ${code}`))));
      next();
    })),
  ).then(() => done);
}

/** A row a slot: how many percent of its fights each nation wins, a draw being half a win. */
async function slots(fights: number): Promise<void> {
  const chosen = SLOT_IDS.filter((s) => !flag('slot', '') || flag('slot', '').split(',').includes(s));
  const jobs: Job[] = [];
  for (const slot of chosen) {
    for (const [i, a] of PLAYABLE_COUNTRY_IDS.entries()) {
      // Helicopters all meet the same troopers.
      const others = slot === 'attack_helicopter' ? PLAYABLE_COUNTRY_IDS : PLAYABLE_COUNTRY_IDS.slice(i + 1);
      for (const b of others) for (let seed = 2; seed < fights + 2; seed++) jobs.push({ kind: 'slot', seed, slot, nations: [a, b] });
    }
  }
  const done = (await all(jobs)) as (Extract<Job, { kind: 'slot' }> & { result: number })[];
  console.log(`Percent of fights won with equal money of one slot, ${fights} a pair${NATIVE ? ', with nativeArms' : ''}\n${''.padEnd(18)}${PLAYABLE_COUNTRY_IDS.map((n) => n.slice(0, 7).padStart(8)).join('')}`);
  for (const slot of chosen) {
    const of = (n: PlayableCountryId) => done.filter((d) => d.slot === slot).flatMap((d) => (d.nations[0] === n ? [d.result] : d.nations[1] === n && slot !== 'attack_helicopter' ? [1 - d.result] : []));
    console.log(`${slot.padEnd(18)}${PLAYABLE_COUNTRY_IDS.map((n) => String(Math.round(100 * mean(of(n)))).padStart(8)).join('')}`);
  }
}

/** A row a nation: how many percent of its fights one slot wins against another slot of each other nation. */
async function pairs(fights: number): Promise<void> {
  const [slot, against] = [flag('slot', ''), flag('against', '')] as SlotName[];
  if (!VERSUS_IDS.includes(slot) || !VERSUS_IDS.includes(against)) throw new Error(`--slot and --against: each one of ${VERSUS_IDS.join(', ')}`);
  const jobs: Job[] = [];
  for (const a of PLAYABLE_COUNTRY_IDS) for (const b of PLAYABLE_COUNTRY_IDS) if (a !== b) for (let seed = 2; seed < fights + 2; seed++) jobs.push({ kind: 'slot', seed, slot, against, nations: [a, b] });
  const done = (await all(jobs)) as (Extract<Job, { kind: 'slot' }> & { result: number })[];
  console.log(`Percent of fights ${slot} wins against ${against} for equal money, ${fights} a pair${NATIVE ? ', with nativeArms' : ''}`);
  for (const a of PLAYABLE_COUNTRY_IDS) {
    const mine = done.filter((d) => d.nations[0] === a);
    console.log(`${a.padEnd(16)}${String(Math.round(100 * mean(mine.map((d) => d.result)))).padStart(4)}   ${PLAYABLE_COUNTRY_IDS.filter((b) => b !== a).map((b) => `${b.slice(0, 7)} ${Math.round(100 * mean(mine.filter((d) => d.nations[1] === b).map((d) => d.result)))}`).join(', ')}`);
  }
}

async function main(): Promise<void> {
  const t0 = performance.now();
  const big = !process.argv.includes('--before');
  const seeds = Array.from({ length: Number(flag('seeds', '6')) }, (_, i) => i + 1);
  const only = flag('only', '');
  const jobs: Job[] = [];
  if (only === 'slots') return slots(seeds.length * 2);
  if (only === 'versus') return pairs(seeds.length * 2);
  if (!only || only === 'matches') for (const level of ['easy', 'medium', 'normal'] as const) for (const mapId of ['random', 'usa', 'deu']) jobs.push({ kind: 'match', seed: 1, mapId, level });
  if (!only || only === 'rides')
    for (const play of ['careful', 'auto', 'careless'] as const) for (const level of ['easy', 'medium'] as const) for (const mapId of ['random', 'usa', 'deu']) for (const seed of seeds) jobs.push({ kind: 'rides', seed, mapId, level, play });
  if (!only || only === 'driver') for (const play of ['careful', 'auto', 'careless'] as const) for (let k = 1; k <= seeds.length * 4; k++) jobs.push({ kind: 'driver', seed: k, play });
  if (!only || only === 'fights') {
    for (const size of [20, 12, 6]) for (const seed of seeds) jobs.push({ kind: 'fight', seed, size, focus: false });
    for (const seed of seeds) for (const k of [0, 100]) jobs.push({ kind: 'fight', seed: seed + k, size: 8, focus: true });
  }
  const done = await all(jobs);
  console.log(big ? 'With MatchConfig.bigFights' : 'Without MatchConfig.bigFights');
  const of = <R>(pick: (j: Job) => boolean) => done.filter(pick).map((d) => d.result as R);
  for (const size of [6, 12, 20]) {
    const f = of<FightResult>((j) => j.kind === 'fight' && !j.focus && j.size === size);
    if (!f.length) continue;
    const range = f.flatMap((r) => r.range);
    console.log(
      `${size}v${size}: over in ${middle(f.map((r) => r.whole)).toFixed(0)} s (${Math.min(...f.map((r) => r.whole)).toFixed(0)}-${Math.max(...f.map((r) => r.whole)).toFixed(0)}), a quarter of an army lost after ${middle(f.map((r) => r.quarter)).toFixed(0)} s, half after ${middle(f.map((r) => r.half)).toFixed(0)} s; ` +
        `shots from ${middle(range).toFixed(1)} tiles (nearest tenth ${middle(range, 0.1).toFixed(1)}), ${Math.round((100 * range.filter((d) => d < 2).length) / range.length)}% from under 2; ${mean(f.map((r) => r.inAction)).toFixed(0)}% of the units in action, front ${mean(f.map((r) => r.front)).toFixed(0)} tiles; ${mean(f.map((r) => r.left)).toFixed(1)} units of the winner left`,
    );
  }
  const focus = of<FightResult>((j) => j.kind === 'fight' && j.focus);
  if (focus.length) console.log(`8v8 tanks, one side told to shoot at one target at a time: it won ${focus.filter((r) => r.winner === 0).length} of ${focus.length}`);
  for (const play of ['careful', 'auto', 'careless'] as const) {
    const d = of<DriveResult>((j) => j.kind === 'driver' && j.play === play);
    if (!d.length) continue;
    const life = d.map((r) => r.life);
    console.log(`tank in a lasting 12v12, ${play.padEnd(8)}: lives ${middle(life).toFixed(0)} s (mean ${mean(life).toFixed(0)}, quarters ${middle(life, 0.25).toFixed(0)}-${middle(life, 0.75).toFixed(0)}), ${middle(d.map((r) => r.inFight)).toFixed(0)} s of it near the enemy, fell in ${d.filter((r) => r.fell).length} of ${d.length}, ${mean(d.map((r) => r.kills)).toFixed(1)} kills`);
  }
  for (const level of ['easy', 'medium'] as const) {
    for (const play of ['careful', 'auto', 'careless'] as const) {
      const d = of<DriveResult[]>((j) => j.kind === 'rides' && j.play === play && j.level === level).flat();
      if (!d.length) continue;
      const life = d.map((r) => r.life);
      console.log(`${level.padEnd(6)} matches, ${FROM_HOME ? 'rear' : 'front'} tank, ${play.padEnd(8)}: ${d.length} rides live ${middle(life).toFixed(0)} s after the first shot (quarters ${middle(life, 0.25).toFixed(0)}-${middle(life, 0.75).toFixed(0)}), ${Math.round((100 * life.filter((v, i) => d[i].fell && v < 10).length) / life.length)}% end within 10 s, ${mean(d.map((r) => r.kills)).toFixed(1)} kills, ${middle(d.map((r) => r.trip ?? 0)).toFixed(0)} s from taking the tank to the fight`);
    }
  }
  for (const level of ['easy', 'medium', 'normal'] as const) {
    const m = of<MatchResult>((j) => j.kind === 'match' && j.level === level);
    if (!m.length) continue;
    const range = m.flatMap((r) => r.range);
    const under = (d: number) => Math.round((100 * range.filter((v) => v < d).length) / range.length);
    const row = (key: 'largest' | 'armies' | 'bank') => Array.from({ length: 6 }, (_, k) => mean(m.flatMap((r) => (r[key][k] === undefined ? [] : [r[key][k]]))).toFixed(0)).join(' / ');
    console.log(`${level.padEnd(6)} matches, minutes 2 / 4 / ... / 12: largest fight ${row('largest')} units; both armies ${row('armies')}; most banked $${row('bank')}; shots at units from ${middle(range).toFixed(1)} tiles, ${under(2)}% from under 2 and ${under(3)}% from under 3`);
  }
  console.log(`${((performance.now() - t0) / 1000).toFixed(0)} s`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (process.argv.includes('--worker')) process.on('message', (j: Job) => process.send!({ ...j, result: run(j, !process.argv.includes('--before')) }));
  else void main();
}
