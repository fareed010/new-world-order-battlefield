/**
 * The simulation lets units stand in one spot; here they stand beside each other. Every machine takes up the box of its
 * hull, so two in a file part by a width instead of a length, and none rolls or swings into a hull it sees; soldiers
 * step out of the way of machines. Only the picture moves. An enemy stays so close to its simulated place that a shot at what is drawn still finds it. Soldiers who march
 * together go to their places in the formation (formation.ts), and ships keep their bows off the shore and out of the halls of a yard.
 */

import { Vector3 } from 'three';
import { SUBTILES_PER_TILE, type Entity } from '@/engine';
import type { MapState, Terrain } from '../contract';
import { isOpen, type March } from './formation';
import { HEADING_YAW, type UnitRig } from './rig';

/** Half the length and width of what stands on the ground, and how far its middle lies before the unit's, in tiles. */
export interface Body {
  readonly long: number;
  readonly wide: number;
  readonly ahead: number;
}

/**
 * Farthest a unit is drawn from its simulated place, in tiles. A driver aims at the enemy he sees, and the simulation
 * gives the shot to whoever stands within AIM_BODY_RADIUS and AIM_ASSIST (engine/constants.ts) of that line. `escort`:
 * friends round the unit a player looks out of, who clear his view.
 */
export const MOST = { friend: 0.75, enemy: 0.58, ship: 1.3, harvester: 1.1, escort: 1.5 } as const;
/**
 * A ship is several times as long as the room the simulation gives it. Whoever looks down sees it moved up to its own half length
 * (times this) and `more` tiles, a foe's too: from up there no shot is aimed by hand.
 */
const FLEET = { long: 1, more: 0.5 } as const;
export const fleetRoom = (body: Body, grown: number): number => body.long * grown * FLEET.long + FLEET.more;
/** How fast one falls in, per second of the way. */
const FALL_IN = 2.2;
/** A hull keeps this much water under it, in tiles, and where along and across it that is felt, as shares of its half length and width. */
const DRAUGHT = 0.03;
const KEEL = [[0.95, 0], [0.5, 1], [0.5, -1], [-0.5, 1], [-0.5, -1], [-0.95, 0]] as const;
/** How hard the shore pushes a hull back, in tiles for each place that touches. */
const SHORE = 0.12;
/** Air left between two, in tiles: nearer than this they no longer drift back to their places. */
const GAP = 0.05;
/** The same round a unit somebody looks out of: his windows stay clear. */
const RIDER_GAP = { foot: 0.3, machine: 0.26 } as const;
/** The same between two soldiers: room to lie down beside each other. */
const SPACING = 0.17;
/** Seconds a soldier forgoes that after a hull came near: then every bit of ground counts. */
const HEMMED_S = 4;
/** How fast they part (per second of overlap), the most in tiles per second, and how fast one with room again returns. */
const PART = { foot: 14, machine: 5 } as const;
const FASTEST = { foot: 2.6, machine: 0.9 } as const;
/** Soldiers clear the way this far ahead of a moving machine, in tiles. */
const AHEAD = 0.3;
const RETURN = 0.9;
/** A machine sees a hull in its way this far ahead, in tiles. */
const BRAKES = 0.15;
/** Nearer than this it also minds where its corners swing, this much farther round, in radians. */
const SWINGS = 0.03;
/** Two that already lie this deep in each other, as when the simulation set them on one spot, move freely until they are out. */
const INSIDE = 0.05;
const TURNS = 0.06;
/** Rounds in which units that come into sight on one spot find their places before anybody sees them. */
const FIRST_ROUNDS = 6;
/** Machines drawn larger than life for whoever looks down take up that much more ground, up to this many times life size. */
const GROWS = 1.4;
/** Whoever stands gives way less than whoever drives past. */
const STANDS = 0.3;

class Place {
  rig!: UnitRig;
  body!: Body;
  /** Times life size it takes up. */
  size = 1;
  id = 0;
  x = 0;
  z = 0;
  /** How far the drawn unit is from where it is going. */
  lagX = 0;
  lagZ = 0;
  cos = 1;
  sin = 0;
  foot = false;
  land = false;
  ridden = false;
  /** 0 = stays where it is. */
  gives = 1;
  most = 0;
  moving = false;
  first = false;
  march: March | null = null;
  /** The way it goes in SOON_TICKS. */
  onX = 0;
  onZ = 0;
  /** Near somebody this frame, and the way it is pushed. */
  near = false;
  px = 0;
  pz = 0;
}

/** What is left each frame of the way to a place that has walls or water on it now. */
const WALLED = 0.9;
const SOON_TICKS = 8;
/** Times as far ahead for a machine drawn larger than life. */
const LATER = 2;

const slope = new Vector3();

export class Room {
  constructor(private readonly terrain: Terrain) {}

  private readonly places: Place[] = [];
  private count = 0;
  private anyFirst = false;
  private grown = 1;

  /** The buildings in sight. */
  private walls: readonly Readonly<Entity>[] = [];

  /** `grown`: times life size machines are drawn. */
  begin(grown = 1, walls: readonly Readonly<Entity>[] = []): void {
    this.walls = walls;
    this.grown = Math.min(GROWS, grown);
    this.count = 0;
    this.anyFirst = false;
  }

  /** `held`: it stays where the simulation has it and the others make room. `first`: it was not in sight before. */
  add(e: Readonly<Entity>, rig: UnitRig, body: Body, most: number, held: boolean, first: boolean, march: March | null, ridden: boolean): void {
    const p = (this.places[this.count] ??= new Place());
    this.count++;
    const { model } = rig;
    const yaw = first ? e.heading * HEADING_YAW : rig.pose.yaw;
    p.rig = rig;
    p.body = body;
    p.size = rig.model.motion === 'foot' ? 1 : this.grown;
    p.id = e.id;
    p.x = e.x / SUBTILES_PER_TILE;
    p.z = e.y / SUBTILES_PER_TILE;
    p.lagX = first ? 0 : rig.pose.x - rig.asideX - p.x;
    p.lagZ = first ? 0 : rig.pose.z - rig.asideZ - p.z;
    p.cos = Math.cos(yaw);
    p.sin = Math.sin(yaw);
    p.foot = model.motion === 'foot';
    p.land = !e.naval;
    p.ridden = ridden;
    p.moving = e.x !== e.prevX || e.y !== e.prevY;
    p.gives = held || ridden ? 0 : p.moving || p.foot ? 1 : STANDS;
    p.most = most === MOST.enemy || e.naval ? most : most * p.size;
    p.march = march;
    p.onX = ((e.x - e.prevX) / SUBTILES_PER_TILE) * SOON_TICKS;
    p.onZ = ((e.y - e.prevY) / SUBTILES_PER_TILE) * SOON_TICKS;
    p.first = first;
    this.anyFirst ||= first;
    if (held) rig.asideX = rig.asideZ = 0;
  }

  settle(dt: number, map: Readonly<MapState>): void {
    if (this.anyFirst) for (let i = 0; i < FIRST_ROUNDS; i++) this.round(0, true, map);
    for (let i = 0; i < this.count; i++) this.places[i].rig.hemmed -= dt;
    this.round(dt, false, map);
    this.brake();
  }

  /** Nobody drives his nose into a hull he sees: he waits for it to clear, and of two in each other's way the one with less to catch up on waits. */
  private brake(): void {
    const { places, count } = this;
    for (let i = 0; i < count; i++) {
      const p = places[i];
      p.rig.clear = Infinity;
      p.rig.jamRight = p.rig.jamLeft = false;
      // From here on as it is drawn, and no longer as it is bound.
      if (p.foot || p.first) continue;
      p.x = p.rig.pose.x + p.cos * p.body.ahead * p.size;
      p.z = p.rig.pose.z + p.sin * p.body.ahead * p.size;
    }
    for (let i = 1; i < count; i++) {
      const a = places[i];
      if (a.foot || a.first) continue;
      for (let j = 0; j < i; j++) {
        const b = places[j];
        if (b.foot || b.first) continue;
        const [dx, dz] = [b.x - a.x, b.z - a.z];
        const reach = a.body.long * a.size + b.body.long * b.size + BRAKES;
        if (dx > reach || dx < -reach || dz > reach || dz < -reach) continue;
        const now = overlap(a, b, dx, dz);
        if (now > INSIDE) continue;
        if (now > -SWINGS) {
          jam(a, b, dx, dz, now);
          jam(b, a, -dx, -dz, now);
        }
        const ofA = clearAhead(now, overlap(a, b, dx - a.cos * BRAKES, dz - a.sin * BRAKES));
        const ofB = clearAhead(now, overlap(a, b, dx + b.cos * BRAKES, dz + b.sin * BRAKES));
        if (ofA < Infinity && (ofB === Infinity || b.gives === 0 || !b.moving || behind(a) < behind(b))) a.rig.clear = Math.min(a.rig.clear, ofA);
        else if (ofB < Infinity) b.rig.clear = Math.min(b.rig.clear, ofB);
      }
    }
  }

  private round(dt: number, first: boolean, map: Readonly<MapState>): void {
    const { places, count } = this;
    for (let i = 0; i < count; i++) {
      const p = places[i];
      p.px = p.pz = 0;
      p.near = false;
      if (p.rig.model.motion === 'ship') this.shore(p);
      if (!p.land) this.quays(p);
    }
    for (let i = 1; i < count; i++) for (let j = 0; j < i; j++) if (!first || places[i].first || places[j].first) this.part(places[i], places[j]);
    for (let i = 0; i < count; i++) {
      const p = places[i];
      const { rig } = p;
      if (p.gives === 0 || (first && !p.first)) continue;
      const [wasX, wasZ] = [rig.asideX, rig.asideZ];
      if (p.march?.joined) {
        const [x, z] = [p.march.x - rig.asideX, p.march.z - rig.asideZ];
        const way = Math.hypot(x, z);
        const k = first ? 1 : Math.min(1 - Math.exp(-FALL_IN * dt), (FASTEST[p.foot ? 'foot' : 'machine'] * dt) / Math.max(1e-6, way));
        rig.asideX += x * k;
        rig.asideZ += z * k;
      }
      const push = Math.hypot(p.px, p.pz);
      if (push > 0) {
        const step = first ? push : Math.min(push * PART[p.foot ? 'foot' : 'machine'], FASTEST[p.foot ? 'foot' : 'machine']) * dt;
        rig.asideX += (p.px / push) * step;
        rig.asideZ += (p.pz / push) * step;
      } else if (!p.near && !p.march?.joined && (p.moving || p.foot)) {
        // A parked machine stays where it came to rest.
        const back = Math.exp(-RETURN * dt);
        rig.asideX *= back;
        rig.asideZ *= back;
      }
      const far = Math.hypot(rig.asideX, rig.asideZ);
      if (far > p.most) {
        rig.asideX *= p.most / far;
        rig.asideZ *= p.most / far;
      }
      // Nobody on land makes room by stepping into a wall or off a bank: it slides along, or comes back.
      if (p.rig.model.motion === 'ship') {
        // Nor does a ship that floats give way onto the shore.
        if (!this.afloat(p, rig.asideX, rig.asideZ) && this.afloat(p, wasX, wasZ)) [rig.asideX, rig.asideZ] = this.afloat(p, rig.asideX, wasZ) ? [rig.asideX, wasZ] : this.afloat(p, wasX, rig.asideZ) ? [wasX, rig.asideZ] : [wasX, wasZ];
      } else if (p.land && !this.free(p, rig.asideX, rig.asideZ, map)) {
        if (this.free(p, rig.asideX, wasZ, map)) rig.asideZ = wasZ;
        else if (this.free(p, wasX, rig.asideZ, map)) rig.asideX = wasX;
        else {
          rig.asideX = wasX * WALLED;
          rig.asideZ = wasZ * WALLED;
        }
      }
    }
  }

  /** Whether it can stand that far aside, now and in a moment; what takes up more than its size goes farther aside and needs longer to come back. */
  private free({ x, z, onX, onZ, size }: Place, asideX: number, asideZ: number, map: Readonly<MapState>): boolean {
    const [sx, sz] = [x + asideX, z + asideZ];
    return isOpen(map, sx, sz) && isOpen(map, sx + onX, sz + onZ) && (size === 1 || isOpen(map, sx + onX * LATER, sz + onZ * LATER));
  }

  /** Whether a ship so far aside has water under its middle and at both ends of its hull. */
  private afloat(p: Place, asideX: number, asideZ: number): boolean {
    const { terrain } = this;
    const deep = (l: number) => terrain.heightAt(p.x + asideX + p.cos * l * p.size, p.z + asideZ + p.sin * l * p.size) < terrain.waterLevel;
    const { long, ahead } = p.body;
    return deep(ahead) && deep(ahead + long * 0.8) && deep(ahead - long * 0.8);
  }

  /** Push a ship off the ground its hull would lie on, down the slope of it. */
  private shore(p: Place): void {
    const { terrain } = this;
    const { long, wide, ahead } = p.body;
    for (const [along, across] of KEEL) {
      const [l, w] = [(ahead + long * along) * p.size, wide * across * p.size];
      const [x, z] = [p.x + p.rig.asideX + p.cos * l - p.sin * w, p.z + p.rig.asideZ + p.sin * l + p.cos * w];
      const shoal = terrain.heightAt(x, z) + DRAUGHT * 2 - terrain.waterLevel;
      if (shoal <= 0) continue;
      p.near = true;
      if (shoal <= DRAUGHT) continue;
      terrain.normalAt(x, z, slope);
      const steep = Math.hypot(slope.x, slope.z);
      // On level ground the way back is towards the middle of the hull.
      const [dx, dz] = steep > 0.02 ? [slope.x / steep, slope.z / steep] : [-p.cos * Math.sign(along), -p.sin * Math.sign(along)];
      p.px += dx * SHORE;
      p.pz += dz * SHORE;
    }
  }

  /**
   * Push a vessel out of the buildings its hull reaches into: the simulation lets it stop on the water right before a yard. Straight
   * out from the wall that its place lies before, so that it never comes out on the far side.
   */
  private quays(p: Place): void {
    const { long, wide, ahead } = p.body;
    const reach = (long + Math.abs(ahead) + wide) * p.size + GAP;
    for (const w of this.walls) {
      const [halfX, halfZ] = [w.tileW / 2, w.tileH / 2];
      const [cx, cz] = [w.x / SUBTILES_PER_TILE + halfX, w.y / SUBTILES_PER_TILE + halfZ];
      const [dx, dz] = [p.x + p.rig.asideX + p.cos * ahead * p.size - cx, p.z + p.rig.asideZ + p.sin * ahead * p.size - cz];
      if (Math.abs(dx) > halfX + reach || Math.abs(dz) > halfZ + reach) continue;
      // Air along the axes of the hull parts them as well as air along the walls.
      const alongHull = Math.abs(dx * p.cos + dz * p.sin) - long * p.size - halfX * Math.abs(p.cos) - halfZ * Math.abs(p.sin);
      const acrossHull = Math.abs(dz * p.cos - dx * p.sin) - wide * p.size - halfX * Math.abs(p.sin) - halfZ * Math.abs(p.cos);
      const [deepX, deepZ] = [halfX + half(p, p.size, 0, 1, 0) - Math.abs(dx), halfZ + half(p, p.size, 0, 0, 1) - Math.abs(dz)];
      const deep = Math.min(deepX, deepZ, -alongHull, -acrossHull);
      if (deep <= -GAP) continue;
      p.near = true;
      if (deep <= -GAP / 2) continue;
      const beforeX = Math.abs(p.x - cx) - halfX > Math.abs(p.z - cz) - halfZ;
      if (beforeX) p.px += Math.sign(p.x - cx) * (deep + GAP);
      else p.pz += Math.sign(p.z - cz) * (deep + GAP);
    }
  }

  /** Push two apart the shortest way out: along or across one of the hulls. */
  private part(a: Place, b: Place): void {
    const rider = a.ridden || b.ridden;
    // Two in one formation have a place each, but a rider's windows come first.
    if (!rider && a.march && b.march && a.march.leader === b.march.leader && (a.march.joined || b.march.joined) && a.march.placed && b.march.placed) return;
    const mixed = a.foot !== b.foot;
    const gap = rider ? RIDER_GAP[a.foot && b.foot ? 'foot' : 'machine'] : a.foot && b.foot && a.rig.hemmed <= 0 && b.rig.hemmed <= 0 ? SPACING : GAP;
    // Half of the way ahead goes to the length, the other half moves the middle.
    const [la, lb] = [mixed && !a.foot && a.moving ? AHEAD / 2 : 0, mixed && !b.foot && b.moving ? AHEAD / 2 : 0];
    // Soldiers have room enough beside a machine as large as life: more would press them into walls.
    const [sa, sb] = mixed ? [1, 1] : [a.size, b.size];
    const reach = (mixed ? AHEAD + 1 : 0) + (a.body.long + Math.abs(a.body.ahead)) * sa + (b.body.long + Math.abs(b.body.ahead)) * sb + gap * 2;
    let dx = b.x + b.rig.asideX - a.x - a.rig.asideX;
    if (dx > reach || dx < -reach) return;
    let dz = b.z + b.rig.asideZ - a.z - a.rig.asideZ;
    if (dz > reach || dz < -reach) return;
    // Machines sort themselves into lanes by where they are bound; soldiers dodge the machine they see.
    if (mixed) {
      dx += b.lagX - a.lagX;
      dz += b.lagZ - a.lagZ;
    }
    dx += b.cos * (b.body.ahead * sb + lb) - a.cos * (a.body.ahead * sa + la);
    dz += b.sin * (b.body.ahead * sb + lb) - a.sin * (a.body.ahead * sa + la);
    let least = Infinity;
    let [ux, uz] = [0, 0];
    for (let k = 0; k < 4; k++) {
      const o = k < 2 ? a : b;
      const [x, z] = k % 2 ? [o.cos, o.sin] : [-o.sin, o.cos];
      const along = dx * x + dz * z;
      const deep = half(a, sa, la, x, z) + half(b, sb, lb, x, z) + gap - Math.abs(along);
      if (deep <= 0) return;
      if (deep >= least) continue;
      least = deep;
      // Two on the very same line part by who came first.
      const side = Math.abs(along) > 0.01 ? Math.sign(along) : a.id < b.id ? 1 : -1;
      ux = x * side;
      uz = z * side;
    }
    a.near = b.near = true;
    if (mixed) a.rig.hemmed = b.rig.hemmed = HEMMED_S;
    const deep = least - gap / 2;
    if (deep <= 0) return;
    // A machine only steers round soldiers who cannot get out of its way.
    const [ga, gb] = [mixed && !a.foot && !stuck(b) ? 0 : a.gives, mixed && !b.foot && !stuck(a) ? 0 : b.gives];
    const all = ga + gb;
    if (all === 0) return;
    a.px -= (ux * deep * ga) / all;
    a.pz -= (uz * deep * ga) / all;
    b.px += (ux * deep * gb) / all;
    b.pz += (uz * deep * gb) / all;
  }
}

/** As far from its place as it may go. */
const stuck = (p: Place): boolean => p.gives === 0 || p.rig.asideX * p.rig.asideX + p.rig.asideZ * p.rig.asideZ > p.most * p.most * 0.95;

/** How far two hulls lie in each other the shortest way out, in tiles; less than 0: the air between them. */
function overlap(a: Place, b: Place, dx: number, dz: number): number {
  let least = Infinity;
  for (let k = 0; k < 4; k++) {
    const o = k < 2 ? a : b;
    const [x, z] = k % 2 ? [o.cos, o.sin] : [-o.sin, o.cos];
    least = Math.min(least, half(a, a.size, 0, x, z) + half(b, b.size, 0, x, z) - Math.abs(dx * x + dz * z));
  }
  return least;
}

/** Note the way round in which `a` would swing deeper into `b`. */
function jam(a: Place, b: Place, dx: number, dz: number, now: number): void {
  const { cos, sin } = a;
  for (const way of [1, -1]) {
    a.cos = cos - way * TURNS * sin;
    a.sin = sin + way * TURNS * cos;
    if (overlap(a, b, dx, dz) <= Math.max(now, 0)) continue;
    if (way > 0) a.rig.jamRight = true;
    else a.rig.jamLeft = true;
  }
  a.cos = cos;
  a.sin = sin;
}

const behind = (p: Place): number => p.lagX * p.lagX + p.lagZ * p.lagZ;

/** How far a hull may still roll, from its overlap with another now and BRAKES farther on. */
const clearAhead = (now: number, then: number): number => (then <= 0 || then <= now ? Infinity : now >= 0 ? 0 : (-now / (then - now)) * BRAKES);

/** Half of what a body, `size` times as large as life, measures along a direction. */
function half(p: Place, size: number, longer: number, x: number, z: number): number {
  return (p.body.long * size + longer) * Math.abs(p.cos * x + p.sin * z) + p.body.wide * size * Math.abs(p.cos * z - p.sin * x);
}
