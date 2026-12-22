/**
 * The simulation lets units stand in one spot; here they stand beside each other. Every machine takes up the box of its
 * hull, so two in a file part by a width instead of a length; soldiers step out of the way of machines. Only the picture
 * moves. An enemy stays so close to its simulated place that a click on it or a shot at it still finds it.
 */

import { SUBTILES_PER_TILE, type Entity } from '@/engine';
import { HEADING_YAW, type UnitRig } from './rig';

/** Half the length and width of what stands on the ground, and how far its middle lies before the unit's, in tiles. */
export interface Body {
  readonly long: number;
  readonly wide: number;
  readonly ahead: number;
}

/** Farthest a unit is drawn from its simulated place: friends in tiles, enemies as a share of the radius a click finds. */
const FRIEND = 0.6;
const ENEMY = { foot: 0.75, machine: 0.55 } as const;
/** Air left between two, in tiles: nearer than this they no longer drift back to their places. */
const GAP = 0.05;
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
/** Rounds in which units that come into sight on one spot find their places before anybody sees them. */
const FIRST_ROUNDS = 6;
/** Whoever stands gives way less than whoever drives past. */
const STANDS = 0.3;

class Place {
  rig!: UnitRig;
  body!: Body;
  id = 0;
  x = 0;
  z = 0;
  /** How far the drawn unit is from where it is going. */
  lagX = 0;
  lagZ = 0;
  cos = 1;
  sin = 0;
  foot = false;
  /** 0 = stays where it is. */
  gives = 1;
  most = 0;
  moving = false;
  first = false;
  /** Near somebody this frame, and the way it is pushed. */
  near = false;
  px = 0;
  pz = 0;
}

export class Room {
  private readonly places: Place[] = [];
  private count = 0;
  private anyFirst = false;

  begin(): void {
    this.count = 0;
    this.anyFirst = false;
  }

  /** `held`: it stays where the simulation has it and the others make room. `first`: it was not in sight before. */
  add(e: Readonly<Entity>, rig: UnitRig, body: Body, foe: boolean, held: boolean, first: boolean): void {
    const p = (this.places[this.count] ??= new Place());
    this.count++;
    const { model } = rig;
    const yaw = first ? e.heading * HEADING_YAW : rig.pose.yaw;
    p.rig = rig;
    p.body = body;
    p.id = e.id;
    p.x = e.x / SUBTILES_PER_TILE;
    p.z = e.y / SUBTILES_PER_TILE;
    p.lagX = first ? 0 : rig.pose.x - rig.asideX - p.x;
    p.lagZ = first ? 0 : rig.pose.z - rig.asideZ - p.z;
    p.cos = Math.cos(yaw);
    p.sin = Math.sin(yaw);
    p.foot = model.motion === 'foot';
    p.moving = e.x !== e.prevX || e.y !== e.prevY;
    p.gives = held ? 0 : p.moving || p.foot ? 1 : STANDS;
    p.most = foe ? model.radius * model.scale * (p.foot ? ENEMY.foot : ENEMY.machine) : FRIEND;
    p.first = first;
    this.anyFirst ||= first;
    if (held) rig.asideX = rig.asideZ = 0;
  }

  settle(dt: number): void {
    if (this.anyFirst) for (let i = 0; i < FIRST_ROUNDS; i++) this.round(0, true);
    for (let i = 0; i < this.count; i++) this.places[i].rig.hemmed -= dt;
    this.round(dt, false);
  }

  private round(dt: number, first: boolean): void {
    const { places, count } = this;
    for (let i = 0; i < count; i++) {
      const p = places[i];
      p.px = p.pz = 0;
      p.near = false;
    }
    for (let i = 1; i < count; i++) for (let j = 0; j < i; j++) if (!first || places[i].first || places[j].first) this.part(places[i], places[j]);
    for (let i = 0; i < count; i++) {
      const p = places[i];
      const { rig } = p;
      if (p.gives === 0 || (first && !p.first)) continue;
      const push = Math.hypot(p.px, p.pz);
      if (push > 0) {
        const step = first ? push : Math.min(push * PART[p.foot ? 'foot' : 'machine'], FASTEST[p.foot ? 'foot' : 'machine']) * dt;
        rig.asideX += (p.px / push) * step;
        rig.asideZ += (p.pz / push) * step;
      } else if (!p.near && (p.moving || p.foot)) {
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
    }
  }

  /** Push two apart the shortest way out: along or across one of the hulls. */
  private part(a: Place, b: Place): void {
    const mixed = a.foot !== b.foot;
    const gap = a.foot && b.foot && a.rig.hemmed <= 0 && b.rig.hemmed <= 0 ? SPACING : GAP;
    // Half of the way ahead goes to the length, the other half moves the middle.
    const [la, lb] = [mixed && !a.foot && a.moving ? AHEAD / 2 : 0, mixed && !b.foot && b.moving ? AHEAD / 2 : 0];
    const reach = (mixed ? AHEAD + 1 : 0) + a.body.long + Math.abs(a.body.ahead) + b.body.long + Math.abs(b.body.ahead) + gap * 2;
    let dx = b.x + b.rig.asideX - a.x - a.rig.asideX;
    if (dx > reach || dx < -reach) return;
    let dz = b.z + b.rig.asideZ - a.z - a.rig.asideZ;
    if (dz > reach || dz < -reach) return;
    // Machines sort themselves into lanes by where they are bound; soldiers dodge the machine they see.
    if (mixed) {
      dx += b.lagX - a.lagX;
      dz += b.lagZ - a.lagZ;
    }
    dx += b.cos * (b.body.ahead + lb) - a.cos * (a.body.ahead + la);
    dz += b.sin * (b.body.ahead + lb) - a.sin * (a.body.ahead + la);
    let least = Infinity;
    let [ux, uz] = [0, 0];
    for (let k = 0; k < 4; k++) {
      const o = k < 2 ? a : b;
      const [x, z] = k % 2 ? [o.cos, o.sin] : [-o.sin, o.cos];
      const along = dx * x + dz * z;
      const deep = half(a, la, x, z) + half(b, lb, x, z) + gap - Math.abs(along);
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

/** Half of what a body measures along a direction. */
function half(p: Place, longer: number, x: number, z: number): number {
  return (p.body.long + longer) * Math.abs(p.cos * x + p.sin * z) + p.body.wide * Math.abs(p.cos * z - p.sin * x);
}
