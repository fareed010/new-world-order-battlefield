/**
 * The end of every unit: tanks throw their turrets or burn off their ammunition, light vehicles roll over, launchers
 * lose their rockets, aircraft spin into the ground, ships list and founder, soldiers fall. What is left keeps the
 * model it had, burnt out, for a while, and vehicles shove it aside.
 */

import { MathUtils } from 'three';
import { SUBTILES_PER_TILE } from '@/engine';
import type { WarheadId } from '@/config/units';
import type { Aftermath, Frame, ModuleContext } from '../contract';
import type { Drawn } from './batch';
import type { P3 } from './kit';
import type { UnitModel } from './models/model';
import { UnitRig } from './rig';
import { WRECK } from './shader';

const { clamp, lerp } = MathUtils;
const between = (a: number, b: number) => a + Math.random() * (b - a);
const sign = () => (Math.random() < 0.5 ? -1 : 1);

/** Wrecks lying about at once; beyond it the oldest fades. */
const MOST = 44;
/** Seconds a machine and a soldier lie there, and take to dissolve. */
const LIFE = { machine: 26, foot: 11 } as const;
const FADE_S = 2.2;
/** Slower than real gravity: at this size a true fall is over before it is seen. */
const GRAVITY = 5.2;
/** Seconds the steel stays hot. */
const COOL_S = 15;

/** What killed it, as far as the player could see. */
export interface Cause {
  warhead: WarheadId;
  /** Unit vector from the shooter. */
  dx: number;
  dz: number;
}

/** A rigid piece in flight or at rest: its middle, and how it is turned. */
interface Body {
  readonly drawn: Drawn;
  /** Middle of the piece in the model, in metres, and half its height, width and length. */
  readonly middle: P3;
  readonly half: P3;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  yawV: number;
  pitchV: number;
  rollV: number;
  /** How it comes to lie. */
  restPitch: number;
  restRoll: number;
  gravity: number;
  landed: boolean;
}

interface Wreck {
  readonly drawn: Drawn;
  readonly model: UnitModel;
  age: number;
  /** Seconds after which it dissolves. */
  life: number;
  solid: number;
  burnt: boolean;
  /** Things still to happen, soonest first. */
  readonly plan: { at: number; run(): void }[];
  /** Moves it, until it lies still. */
  move: ((dt: number) => void) | null;
  turret: Body | null;
  /** Fire at a place on the model: its size in tiles; ammunition burning off until then. */
  fire: number;
  fireAt: P3;
  jetUntil: number;
  checkAt: number;
}

export class Wrecks {
  /** This frame's news for the effects module. */
  readonly events: Aftermath[] = [];
  private readonly pool: Aftermath[] = [];
  private readonly list: Wreck[] = [];

  constructor(
    private readonly ctx: ModuleContext,
    /** More pieces come off this one. */
    private readonly shed: (d: Drawn, count: number, force: number) => void,
  ) {}

  /** Forget last frame's news. */
  begin(): void {
    this.events.length = 0;
  }

  private tell(kind: Aftermath['kind'], x: number, y: number, z: number, size: number): void {
    const n = this.events.length;
    const e = (this.pool[n] ??= { kind, x, y, z, size });
    [e.kind, e.x, e.y, e.z, e.size] = [kind, x, y, z, size];
    this.events.push(e);
  }

  /** This unit just died. */
  add(drawn: Drawn, cause: Cause | null, frame: Frame): void {
    const { rig } = drawn;
    const { model } = rig;
    drawn.inside = false;
    rig.recoil = 0;
    const w: Wreck = { drawn, model, age: 0, life: LIFE.machine * between(0.8, 1.15), solid: 1, burnt: true, plan: [], move: null, turret: null, fire: 0, fireAt: [0, model.swayY * 1.2, 0], jetUntil: 0, checkAt: 1 };
    this.list.push(w);
    if (this.list.length > MOST) {
      const old = this.list[this.list.length - 1 - MOST];
      old.life = Math.min(old.life, old.age);
    }
    const calm = frame.reducedMotion;
    switch (model.motion) {
      case 'foot':
        return this.fall(w, cause, calm);
      case 'walker':
        return this.topple(w, calm);
      case 'helicopter':
      case 'jet':
        return this.crash(w, calm);
      case 'ship':
        return this.founder(w, calm);
      case 'hover':
        return this.wet(rig.pose.x, rig.pose.z) ? this.founder(w, calm) : this.burnOut(w, calm);
      case 'tracked':
        return this.cookOff(w, calm);
      case 'wheeled':
        if (model.radius * model.scale < 0.4) return this.rollOver(w, cause, calm);
        return model.lob > 0 && model.turret ? this.loseRockets(w, calm) : this.burnOut(w, calm);
    }
  }

  // -------------------------------------------------------------------------
  // Ways to go
  // -------------------------------------------------------------------------

  private later(w: Wreck, at: number, run: () => void): void {
    w.plan.push({ at, run });
    w.plan.sort((a, b) => a.at - b.at);
  }

  /** A blast at a place on the model. */
  private blast(w: Wreck, at: P3, size: number, kind: 'blast' | 'crash' = 'blast'): void {
    const p = this.at(w.drawn.rig, w.model, at, w.drawn.grow);
    this.tell(kind, p[0], p[1], p[2], size);
  }

  private burnOut(w: Wreck, calm: boolean): void {
    const r = w.model.radius * w.model.scale;
    w.fire = r * 0.5;
    const { rig } = w.drawn;
    if (calm) return;
    this.blast(w, w.fireAt, r * 1.15);
    for (let i = 0, n = 2 + Math.floor(Math.random() * 3); i < n; i++) this.later(w, between(0.5, 5), () => this.blast(w, [between(-0.5, 0.4) * w.model.radius, w.model.swayY, between(-0.8, 0.8)], between(0.16, 0.3)));
    // Tyres burn through on one side and it sinks onto its rims.
    const [lean, nose] = [sign() * between(0.05, 0.1), between(-0.05, 0.03)];
    const from = [rig.pose.roll, rig.pose.pitch, rig.pose.y];
    w.move = () => {
      const k = MathUtils.smoothstep(w.age, 1, 4.5);
      [rig.pose.roll, rig.pose.pitch, rig.pose.y] = [from[0] + lean * k, from[1] + nose * k, from[2] - 0.03 * k];
      rig.swayPitch *= 0.95;
      rig.swayRoll *= 0.95;
      if (k === 1) w.move = null;
    };
  }

  private cookOff(w: Wreck, calm: boolean): void {
    const { model } = w;
    const { rig } = w.drawn;
    const r = model.radius * model.scale;
    const ring: P3 = [model.turret![0], model.turret![1], 0];
    w.fireAt = ring;
    w.fire = r * 0.42;
    if (calm) {
      rig.pose.barrelPitch = -0.12;
      return;
    }
    const siege = model.lob > 0;
    const chance = Math.random();
    const settle = [rig.pose.barrelPitch, rig.pose.turretYaw] as const;
    if (chance < 0.42) {
      // The magazine goes at once.
      this.blast(w, ring, r * (siege ? 1.7 : 1.35));
      this.toss(w, siege ? 1.15 : 1);
    } else if (chance < 0.82 || siege) {
      // It burns off through the hatches first, then goes.
      this.blast(w, ring, r * 0.75);
      const goes = between(1.7, 3.1);
      w.jetUntil = goes;
      this.later(w, goes, () => {
        this.blast(w, ring, r * (siege ? 1.75 : 1.4));
        this.toss(w, siege ? 1.1 : 0.85);
        this.shed(w.drawn, 5, 1.7);
      });
    } else {
      this.blast(w, ring, r * 1.1);
      w.jetUntil = between(0.8, 1.6);
      for (let i = 0; i < 4; i++) this.later(w, between(0.8, 6), () => this.blast(w, [ring[0] + between(-1.5, 0.5), ring[1] + 0.3, between(-0.5, 0.5)], between(0.14, 0.24)));
    }
    // The gun sinks to its stop.
    w.move = () => {
      const k = MathUtils.smoothstep(w.age, 0.1, 1.4);
      rig.pose.barrelPitch = lerp(settle[0], -0.13, k);
      rig.swayPitch *= 0.95;
      rig.swayRoll *= 0.95;
      if (k === 1) w.move = null;
    };
  }

  /** The turret leaves the hull. */
  private toss(w: Wreck, force: number): void {
    const { model, drawn } = w;
    const pivot = model.turret!;
    const rig = new UnitRig(model, 0);
    Object.assign(rig.pose, drawn.rig.pose);
    const half: P3 = [0.5, model.stance[1] * 0.95, model.radius * 0.3];
    const b = this.body({ ...drawn, rig }, [pivot[0], pivot[1] + half[0], pivot[2]], half);
    const way = between(0, Math.PI * 2);
    const out = between(0.45, 1.05);
    b.vx = Math.cos(way) * out;
    b.vz = Math.sin(way) * out;
    b.vy = between(3, 4) * Math.sqrt(force);
    const air = (2 * b.vy) / b.gravity;
    // Most land on their roof, some upright again.
    const over = Math.random() < 0.65;
    b.restRoll = sign() * (over ? Math.PI : Math.PI * 2) + between(-0.16, 0.16);
    b.restPitch = between(-0.1, 0.1);
    b.rollV = (b.restRoll - rig.pose.roll) / air;
    b.pitchV = sign() * between(0.4, 1.3);
    b.yawV = sign() * between(1.5, 5);
    w.turret = b;
  }

  private loseRockets(w: Wreck, calm: boolean): void {
    this.burnOut(w, calm);
    const { model } = w;
    w.fireAt = [model.turret![0], model.turret![1] + 0.6, 0];
    if (calm) return;
    const n = 4 + Math.floor(Math.random() * 4);
    for (let i = 0; i < n; i++)
      this.later(w, 0.25 + i * between(0.18, 0.5), () => {
        const p = this.at(w.drawn.rig, model, [model.turret![0], model.turret![1] + 1.2, between(-0.8, 0.8)]);
        this.tell('rocket', p[0], p[1], p[2], 0.2);
        this.tell('blast', p[0], p[1], p[2], 0.14);
        w.drawn.rig.swayRoll += between(-0.05, 0.05);
      });
    w.jetUntil = 1.8;
    this.later(w, n * 0.45 + 0.6, () => {
      this.blast(w, w.fireAt, model.radius * model.scale * 1.5);
      this.toss(w, 0.6);
      this.shed(w.drawn, 6, 1.8);
    });
  }

  private rollOver(w: Wreck, cause: Cause | null, calm: boolean): void {
    const { model, drawn } = w;
    const { rig } = drawn;
    const r = model.radius * model.scale;
    w.fire = r * 0.6;
    if (calm) return;
    this.blast(w, [0, 0.2, 0], r * 1.5);
    const half: P3 = [model.eye[1] * 0.44, model.stance[1] * 1.12, model.radius * 0.8];
    w.fireAt = [-0.6, half[0], 0];
    const b = this.body(drawn, [0, half[0], 0], half);
    // Away from the shot; thrown the way it was driving as well.
    const [c, s] = [Math.cos(rig.pose.yaw), Math.sin(rig.pose.yaw)];
    const side = cause ? Math.sign(-cause.dx * s + cause.dz * c) || 1 : sign();
    b.vx = (cause?.dx ?? 0) * 0.5 + c * rig.speed * 0.5 - s * side * 0.35;
    b.vz = (cause?.dz ?? 0) * 0.5 + s * rig.speed * 0.5 + c * side * 0.35;
    b.vy = between(1.7, 2.6);
    const air = (2 * b.vy) / b.gravity;
    b.restRoll = side * (Math.random() < 0.5 ? Math.PI / 2 : Math.PI) + between(-0.06, 0.06);
    b.rollV = (b.restRoll - rig.pose.roll) / air;
    b.pitchV = between(-0.7, 0.7);
    b.yawV = between(-1.6, 1.6);
    w.move = (dt) => {
      this.fly(b, dt, w);
      // The wheels run on for a while.
      const spin = 5 * Math.exp(-w.age * 0.9) * dt;
      rig.left += spin;
      rig.right += spin * 0.7;
    };
  }

  private crash(w: Wreck, calm: boolean): void {
    const { model, drawn } = w;
    const { rig } = drawn;
    const { pose } = rig;
    const r = model.radius * model.scale;
    const jet = model.motion === 'jet';
    const half: P3 = [jet ? 0.9 : 1.25, jet ? 1.5 : 1.15, model.radius * 0.45];
    const b = this.body(drawn, [0, model.swayY, 0], half);
    const [c, s] = [Math.cos(pose.yaw), Math.sin(pose.yaw)];
    const side = sign();
    b.restRoll = side * (jet ? between(0.1, 0.35) : between(0.5, 1.25));
    b.restPitch = between(-0.08, 0.05);
    w.fireAt = [0, model.swayY, 0];
    if (calm) {
      b.y = -1e3;
      this.fly(b, 0.001, w);
      w.fire = r * 0.4;
      return;
    }
    this.blast(w, [-1, model.swayY + 0.6, 0], r * 0.6);
    const ahead = jet ? Math.max(1.9, rig.speed) : Math.max(0.35, rig.speed * 0.7);
    b.vx = c * ahead;
    b.vz = s * ahead;
    b.vy = jet ? 0.1 : 0.35;
    b.gravity = jet ? 2.1 : 1.5;
    let down = false;
    w.move = (dt) => {
      if (!b.landed) {
        if (jet) {
          // Rolls over the dead wing and drops its nose.
          b.rollV = side * Math.min(4.2, 0.6 + w.age * 3.2);
          b.pitchV = -0.55;
        } else {
          // Without the tail rotor the fuselage goes round with the main one, faster and faster.
          b.yawV = side * Math.min(8.5, 1.5 + w.age * 6);
          b.pitchV = -0.12 + Math.sin(w.age * 7) * 0.5;
          b.rollV = Math.sin(w.age * 6 + 1) * 0.7;
          b.vx += Math.cos(pose.yaw) * dt * 0.9;
          b.vz += Math.sin(pose.yaw) * dt * 0.9;
        }
        const p = this.at(rig, model, jet ? [-4, model.swayY, 0] : [-1.4, model.swayY + 0.9, 0]);
        this.tell('trail', p[0], p[1], p[2], r * 0.55);
        this.tell('fire', p[0], p[1], p[2], r * 0.22);
      } else if (!down) {
        down = true;
        const water = this.wet(b.x, b.z);
        this.tell('crash', b.x, this.floor(b.x, b.z), b.z, r * 1.2);
        this.shed(drawn, 7, 1.6);
        w.fire = r * 0.42;
        if (water) {
          w.life = w.age + 4;
          this.sink(w, 0.09);
          return;
        }
        this.later(w, w.age + between(0.7, 2), () => this.blast(w, w.fireAt, r * 0.7));
      }
      rig.spin += dt * (b.landed ? 9 * Math.exp(-(w.age % 100) * 0.5) : 17);
      this.fly(b, dt, w);
    };
  }

  private founder(w: Wreck, calm: boolean): void {
    const { model } = w;
    const { rig } = w.drawn;
    const { pose } = rig;
    const r = model.radius * model.scale;
    const [roll0, pitch0, y0] = [pose.roll, pose.pitch, pose.y];
    // Some go down by the bow, some by the stern, all over one side.
    const hover = model.motion === 'hover';
    const [list, trim] = [sign() * (hover ? between(0.2, 0.4) : between(0.55, 1.25)), sign() * between(0.14, 0.34)];
    const deep = (model.eye[1] + model.radius * Math.sin(Math.abs(trim)) * 0.8) * model.scale + 0.12;
    const lasts = calm ? 3 : between(8.5, 11.5);
    w.life = lasts;
    w.fireAt = [-model.radius * 0.15, model.swayY + 1.6, 0];
    w.fire = r * 0.3;
    if (!calm) {
      this.blast(w, w.fireAt, Math.min(0.8, r * 0.85));
      this.later(w, between(0.7, 1.5), () => this.blast(w, [model.radius * between(0.2, 0.5), model.swayY + 1, 0], r * 0.5));
      this.later(w, between(2, 3.6), () => {
        this.blast(w, [-model.radius * between(0.2, 0.6), model.swayY + 1, 0], r * 0.7);
        this.shed(w.drawn, 5, 1.4);
      });
    }
    w.move = () => {
      const t = clamp(w.age / lasts, 0, 1);
      const k = calm ? 0 : MathUtils.smoothstep(t, 0, 0.75);
      const bob = Math.sin(w.age * 1.4) * 0.02 * (1 - t);
      pose.roll = roll0 + (list * k + bob);
      pose.pitch = pitch0 + trim * k * (0.35 + 0.65 * t);
      pose.y = y0 - deep * (calm ? t : 0.12 * k + 0.88 * MathUtils.smoothstep(t, 0.32, 1) ** 1.35);
      rig.spin *= 0.98;
      const afloat = 1 - t;
      w.fire = r * 0.32 * clamp(afloat * 1.7 - 0.35, 0, 1);
      this.tell('founder', pose.x, this.ctx.terrain.waterLevel, pose.z, r * (0.35 + 0.35 * t));
    };
  }

  private sink(w: Wreck, speed: number): void {
    const { pose } = w.drawn.rig;
    w.move = (dt) => {
      pose.y -= speed * dt * (1 + w.age * 0.2);
      w.fire = Math.max(0, w.fire - dt * 0.1);
      this.tell('founder', pose.x, this.ctx.terrain.waterLevel, pose.z, w.model.radius * w.model.scale * 0.6);
    };
  }

  private topple(w: Wreck, calm: boolean): void {
    const { model } = w;
    const { rig } = w.drawn;
    const { pose } = rig;
    const r = model.radius * model.scale;
    const forward = Math.random() < 0.55;
    const way = sign();
    w.fireAt = [0, model.turret![1] + 0.2, 0];
    w.fire = r * 0.45;
    if (!calm) this.blast(w, w.fireAt, r * 0.95);
    const base = pose.y;
    let [angle, speed] = [0.04, 0.15];
    let bounced = 0;
    const lies = Math.PI / 2 - 0.08;
    w.move = (dt) => {
      speed += Math.sin(angle) * 6.5 * dt;
      angle = calm ? lies : angle + speed * dt;
      if (angle >= lies) {
        angle = lies;
        if (bounced === 0 && !calm) {
          const [c, s] = forward ? [Math.cos(pose.yaw), Math.sin(pose.yaw)] : [-Math.sin(pose.yaw), Math.cos(pose.yaw)];
          const at = model.turret![1] * model.scale * way;
          this.tell('thud', pose.x + c * at, base, pose.z + s * at, r * 1.1);
          this.later(w, w.age + between(0.5, 1.6), () => this.blast(w, w.fireAt, r * 1.2));
          this.shed(w.drawn, 4, 1.2);
        }
        speed *= -0.16;
        if (++bounced > 3 || calm) w.move = null;
      }
      if (forward) pose.pitch = -angle * way;
      else pose.roll = angle * way;
      // It lies on its side, not in the ground.
      pose.y = base + Math.sin(angle) * (forward ? 0.55 : 1.0) * model.scale;
      rig.pose.turretYaw *= 0.97;
      rig.pose.barrelPitch *= 0.97;
    };
  }

  private fall(w: Wreck, cause: Cause | null, calm: boolean): void {
    const { rig } = w.drawn;
    const { pose } = rig;
    const s = w.model.skeleton!;
    w.burnt = false;
    w.life = LIFE.foot * between(0.85, 1.3);
    const facing = cause ? cause.dx * Math.cos(pose.yaw) + cause.dz * Math.sin(pose.yaw) : between(-1, 1);
    const thrown = cause !== null && cause.warhead !== 'small_arms' && !calm;
    const clip = (thrown || Math.random() > 0.3 ? (facing > 0 ? s.front : s.back) : s.heap) ?? s.heap;
    if (!clip) return;
    if (calm) return rig.play(clip, 1);
    // Whoever was down already has less far to fall.
    const [begin, seconds] = [clamp(rig.low * 0.36, 0, 0.72), thrown ? 0.85 : between(0.75, 1)];
    let up = 0;
    let vy = thrown ? between(1.5, 2.3) : 0;
    const push = thrown ? between(0.6, 1.2) : 0.12;
    // A blast turns him the way it throws him.
    const turn = thrown && cause ? wrap(Math.atan2(cause.dz, cause.dx) + (facing > 0 ? 0 : Math.PI) - pose.yaw) : between(-0.4, 0.4);
    const [yaw0, twist, nod] = [pose.yaw, pose.turretYaw, pose.barrelPitch];
    let landed = false;
    w.move = (dt) => {
      const t = clamp(begin + w.age / seconds, 0, 1);
      rig.play(clip, t);
      pose.yaw = yaw0 + turn * MathUtils.smoothstep(t, 0, 0.7);
      pose.turretYaw = twist * (1 - t);
      pose.barrelPitch = nod * (1 - t);
      rig.heave *= 0.9;
      vy -= GRAVITY * dt;
      up = Math.max(0, up + vy * dt);
      const slide = up > 0 || !thrown ? push * (1 - t * (thrown ? 0.3 : 1)) : 0;
      this.shift(w, (cause?.dx ?? 0) * slide * dt, (cause?.dz ?? 0) * slide * dt);
      pose.y = this.floor(pose.x, pose.z) + up;
      if (t >= 0.86 && up === 0 && !landed) {
        landed = true;
        this.tell('thud', pose.x, pose.y, pose.z, 0.16);
      }
      if (t === 1 && up === 0) {
        w.move = null;
        this.lieOnSlope(w);
      }
    };
  }

  /** A body follows the ground it lies on. */
  private lieOnSlope(w: Wreck): void {
    const { pose } = w.drawn.rig;
    const [c, s] = [Math.cos(pose.yaw), Math.sin(pose.yaw)];
    const reach = 0.8 * w.model.scale;
    const rise = (dx: number, dz: number) => this.floor(pose.x + dx, pose.z + dz) - this.floor(pose.x - dx, pose.z - dz);
    pose.pitch = Math.atan2(rise(c * reach, s * reach), 2 * reach);
    pose.roll = -Math.atan2(rise(-s * reach, c * reach), 2 * reach);
  }

  // -------------------------------------------------------------------------
  // Bodies
  // -------------------------------------------------------------------------

  private body(drawn: Drawn, middle: P3, half: P3): Body {
    const { rig } = drawn;
    const [x, y, z] = this.at(rig, rig.model, middle);
    return { drawn, middle, half, x, y, z, vx: 0, vy: 0, vz: 0, yawV: 0, pitchV: 0, rollV: 0, restPitch: 0, restRoll: 0, gravity: GRAVITY, landed: false };
  }

  private fly(b: Body, dt: number, w: Wreck): void {
    const { rig } = b.drawn;
    const { pose } = rig;
    const { scale } = rig.model;
    if (!b.landed) {
      b.vy -= b.gravity * dt;
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      b.z += b.vz * dt;
      pose.yaw += b.yawV * dt;
      pose.pitch += b.pitchV * dt;
      pose.roll += b.rollV * dt;
    }
    rig.swayPitch *= 0.9;
    rig.swayRoll *= 0.9;
    const thick = (Math.abs(Math.cos(pose.roll) * Math.cos(pose.pitch)) * b.half[0] + Math.abs(Math.sin(pose.roll)) * b.half[1] + Math.abs(Math.sin(pose.pitch)) * b.half[2]) * scale;
    const floor = this.floor(b.x, b.z) + thick;
    if (b.landed || b.y <= floor) {
      if (!b.landed) {
        this.tell('thud', b.x, floor - thick, b.z, rig.model.radius * scale * 0.6);
        b.landed = true;
        // The nearest way to lie as meant to, from wherever the tumbling left it.
        b.restRoll += Math.round((pose.roll - b.restRoll) / (Math.PI * 2)) * Math.PI * 2;
        b.restPitch += Math.round((pose.pitch - b.restPitch) / (Math.PI * 2)) * Math.PI * 2;
        b.vy *= -0.24;
        b.y = floor;
      }
      const k = 1 - Math.exp(-9 * dt);
      pose.roll += (b.restRoll - pose.roll) * k;
      pose.pitch += (b.restPitch - pose.pitch) * k;
      const drag = Math.exp(-3.4 * dt);
      b.vx *= drag;
      b.vz *= drag;
      b.yawV *= drag;
      pose.yaw += b.yawV * dt;
      b.x += b.vx * dt;
      b.z += b.vz * dt;
      b.vy -= b.gravity * dt;
      b.y = Math.max(this.floor(b.x, b.z) + thick, b.y + b.vy * dt);
      if (Math.hypot(b.vx, b.vz) < 0.02 && Math.abs(b.restRoll - pose.roll) < 0.01 && Math.abs(b.restPitch - pose.pitch) < 0.01 && b.y - this.floor(b.x, b.z) - thick < 0.002) {
        if (w.turret === b) b.vx = b.vz = 0;
        else w.move = null;
      }
    }
    const [ox, oy, oz] = offset(rig, b.middle);
    pose.x = b.x - ox * scale;
    pose.y = b.y - oy * scale;
    pose.z = b.z - oz * scale;
  }

  /** World place of a point of the model. */
  private at(rig: UnitRig, model: UnitModel, p: P3, grow = 1): P3 {
    const [x, y, z] = offset(rig, p);
    const scale = model.scale * grow;
    return [rig.pose.x + x * scale, rig.pose.y + y * scale, rig.pose.z + z * scale];
  }

  private floor(x: number, z: number): number {
    return Math.max(this.ctx.terrain.waterLevel, this.ctx.terrain.heightAt(x, z));
  }

  private wet(x: number, z: number): boolean {
    return this.ctx.terrain.heightAt(x, z) < this.ctx.terrain.waterLevel;
  }

  private shift(w: Wreck, dx: number, dz: number): void {
    const { pose } = w.drawn.rig;
    const was = this.floor(pose.x, pose.z);
    const y = this.floor(pose.x + dx, pose.z + dz);
    if (Math.abs(y - was) > 0.12 || this.wet(pose.x + dx, pose.z + dz)) return;
    pose.x += dx;
    pose.z += dz;
    pose.y += y - was;
  }

  // -------------------------------------------------------------------------

  /** `show` draws one piece. */
  update(frame: Frame, show: (d: Drawn) => void): void {
    const { dt } = frame;
    let n = 0;
    for (let i = 0; i < this.list.length; i++) {
      const w = this.list[i];
      w.age += dt;
      w.solid = clamp(1 - (w.age - w.life) / FADE_S, 0, 1);
      if (w.solid <= 0) continue;
      this.list[n++] = w;
      const { rig } = w.drawn;
      const { pose } = rig;
      const heard = this.events.length;
      while (w.plan.length > 0 && w.plan[0].at <= w.age) w.plan.shift()!.run();
      w.move?.(dt);
      if (w.turret) this.fly(w.turret, dt, w);
      if (!w.move && w.burnt) this.makeWay(w, frame);
      // Fades early where something gets built on it.
      if (w.age > w.checkAt) {
        w.checkAt = w.age + 0.5;
        if (w.age < w.life && built(frame, pose.x, pose.z)) w.life = w.age;
      }
      if (!frame.seesPoint(pose.x, pose.z)) {
        this.events.length = heard;
        continue;
      }
      if (w.fire > 0.02) {
        const p = this.at(rig, w.model, w.fireAt, w.drawn.grow);
        const dies = clamp((w.life - w.age) / 8, 0, 1);
        if (dies > 0) this.tell('fire', p[0], p[1], p[2], w.fire * w.drawn.grow * (0.35 + 0.65 * dies));
        if (w.age < w.jetUntil) this.tell('jet', p[0], p[1] + 0.03, p[2], w.model.radius * w.model.scale * (0.5 + 0.5 * Math.min(1, w.age)));
      }
      const heat = w.burnt ? Math.max(0, 1 - w.age / COOL_S) : -1;
      this.dress(w.drawn, w.turret ? WRECK.hull : WRECK.whole, w.solid, heat);
      show(w.drawn);
      if (w.turret) {
        this.dress(w.turret.drawn, WRECK.turret, w.solid, heat);
        show(w.turret.drawn);
      }
    }
    this.list.length = n;
  }

  private dress(d: Drawn, shows: number, solid: number, heat: number): void {
    d.damage = shows + solid;
    d.light = heat;
  }

  /** A vehicle that drives into a burnt-out one pushes it along. */
  private makeWay(w: Wreck, frame: Frame): void {
    const { pose } = w.drawn.rig;
    const own = w.model.radius * w.model.scale;
    for (let i = 0; i < frame.units.length; i++) {
      const e = frame.units[i];
      if (e.layer === 'air' || e.naval) continue;
      const [dx, dz] = [pose.x - e.x / SUBTILES_PER_TILE, pose.z - e.y / SUBTILES_PER_TILE];
      if (Math.abs(dx) > 0.8 || Math.abs(dz) > 0.8 || (e.x === e.prevX && e.y === e.prevY) || frame.sim.getUnitDef(e)?.category !== 'vehicle') continue;
      const d = Math.hypot(dx, dz) || 0.01;
      const inside = 0.3 + own * 0.7 - d;
      if (inside <= 0) continue;
      const push = inside * (1 - Math.exp(-7 * frame.dt));
      this.shift(w, (dx / d) * push, (dz / d) * push);
      pose.yaw += (push / own) * 0.35 * Math.sign(dx * Math.sin(pose.yaw) - dz * Math.cos(pose.yaw));
    }
  }

  /** How many lie about (checks). */
  get count(): number {
    return this.list.length;
  }
}

/** Shortest way round, in radians. */
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/** A point of the model turned as the unit is, in metres from its origin. */
function offset({ pose }: UnitRig, p: P3): P3 {
  const [cy, sy, cp, sp, cr, sr] = [Math.cos(pose.yaw), Math.sin(pose.yaw), Math.cos(pose.pitch), Math.sin(pose.pitch), Math.cos(pose.roll), Math.sin(pose.roll)];
  const [ux, uy, uz] = [-cy * sp, cp, -sy * sp];
  return [
    cy * cp * p[0] + (ux * cr - sy * sr) * p[1] + (-sy * cr - ux * sr) * p[2],
    sp * p[0] + uy * cr * p[1] - uy * sr * p[2],
    sy * cp * p[0] + (uz * cr + cy * sr) * p[1] + (cy * cr - uz * sr) * p[2],
  ];
}

function built(frame: Frame, x: number, z: number): boolean {
  for (const s of frame.structures) {
    const [sx, sz] = [s.x / SUBTILES_PER_TILE, s.y / SUBTILES_PER_TILE];
    if (x > sx && z > sz && x < sx + s.tileW && z < sz + s.tileH) return true;
  }
  return false;
}
