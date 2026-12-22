/**
 * Effects module: turns the battle's events (shots, deaths, strikes, powers, fields, orders) and its moving
 * units into particles, marks, light and shake. Every event is played once, when it is first seen.
 */

import { Vector3, type Object3D } from 'three';
import { MUZZLE_REVEAL_ID, SUBTILES_PER_TILE, type PowerZone } from '@/engine';
import { COUNTRIES } from '@/config/countries';
import { SUPPORT_POWERS } from '@/config/supportPowers';
import type { Pass } from 'three/examples/jsm/postprocessing/Pass.js';
import { STRIKE_WARNING_S } from '../shotPath';
import { pointOnUnit } from '../unitPoint';
import type { WarheadId } from '@/config/units';
import type { CompleteFx, DeathFx, Frame, IncomeFx, Marker, Module3D, ModuleContext, ModuleFactory, ShotFx, UnitPose } from '../contract';
import { AbilityFx } from './abilities';
import { playAftermath } from './aftermath';
import { Atmosphere } from './atmosphere';
import { bulletHit, burstSize, explode, muzzle } from './blasts';
import { BORDER, TARGET, WAVE } from './marks';
import { Movers, burn } from './movers';
import { SPARK } from './particles';
import { Field, playPower, type FieldStyle } from './powers';
import { Prizes } from './prizes';
import { between, rand, spread } from './random';
import { Stage } from './stage';

/** Events older than this when first seen (the module was still loading) are not replayed. */
const STALE_MS = 1000;
/** The 2D renderer lifts shot ends by screen pixels; this many make a tile here. */
const UP_PX_PER_TILE = 16;

/** A place that goes on burning. */
interface Fire {
  x: number;
  y: number;
  z: number;
  size: number;
  born: number;
  until: number;
}

interface ShowField {
  field: Field;
  until: number;
}

class BattleFx implements Module3D {
  readonly object: Object3D;
  readonly stage: Stage;
  readonly ready: Promise<void>;
  readonly passes: readonly Pass[];
  readonly atmosphere: Atmosphere;
  private readonly movers: Movers;
  private readonly abilities: AbilityFx;
  private readonly prizes: Prizes;
  private readonly played = new WeakSet<object>();
  private readonly fields = new WeakMap<PowerZone, Field>();
  private readonly rings = new WeakMap<PowerZone, { at: number }>();
  private readonly fires: Fire[] = [];
  private readonly shows: ShowField[] = [];
  private readonly from = new Vector3();
  private readonly to = new Vector3();
  private readonly pose: UnitPose = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0, turretYaw: 0, barrelPitch: 0 };
  private startMs = -1;
  private focus = { x: 0, z: 0 };
  private repeatAt = 0;

  constructor(
    private readonly ctx: ModuleContext,
    /** A showcase: this plays again and again at the view's focus, and the battle's own events do not. */
    private readonly show: { name: string; every: number } | null,
  ) {
    this.stage = new Stage(ctx);
    this.movers = new Movers(this.stage);
    this.abilities = new AbilityFx(this.stage, ctx);
    this.prizes = new Prizes(this.stage);
    this.atmosphere = new Atmosphere(this.stage, ctx);
    this.passes = this.stage.shimmer ? [this.stage.shimmer] : [];
    this.stage.blasted = (x, y, z, s, air) => this.atmosphere.blast(x, y, z, s, air);
    this.stage.ignite = (x, y, z, size, seconds) => this.ignite(x, y, z, size, seconds);
    this.ready = this.stage.particles.ready;
    this.object = this.stage.object;
    this.object.add(this.prizes.object);
  }

  update(frame: Frame): void {
    if (this.startMs < 0) this.startMs = frame.nowMs;
    const st = this.stage;
    st.begin(frame, (frame.nowMs - this.startMs) / 1000);
    this.focus.x = frame.view.focusX;
    this.focus.z = frame.view.focusZ;
    this.movers.update(frame);
    this.abilities.update(frame);
    this.prizes.update(frame);
    if (!this.show) this.events(frame);
    else if (st.now >= this.repeatAt) {
      this.repeatAt = st.now + this.show.every;
      this.play(this.show.name);
    }
    const wrecks = this.ctx.modules.units?.aftermath;
    if (wrecks) for (let i = 0; i < wrecks.length; i++) playAftermath(st, wrecks[i], frame.dt);
    this.burnOn(frame);
    this.atmosphere.update(frame);
    st.end(frame);
  }

  lighten(level: 0 | 1 | 2): void {
    this.stage.soft = level < 2 && this.ctx.quality !== 'low';
    if (this.stage.shimmer) this.stage.shimmer.allowed = level < 1;
  }

  /** True once per event object, and only while it is fresh. */
  private fresh(event: object, bornMs: number, nowMs: number): boolean {
    if (this.played.has(event)) return false;
    this.played.add(event);
    return nowMs - bornMs < STALE_MS;
  }

  private events(frame: Frame): void {
    const { fx, overlay, nowMs, state } = frame;
    for (const s of fx.shots) if (this.fresh(s, s.bornMs, nowMs)) this.shot(frame, s);
    for (const d of fx.deaths) if (this.fresh(d, d.bornMs, nowMs)) this.stage.later(this.struck(fx.strikes, d) ? STRIKE_WARNING_S : 0, () => this.death(d));
    for (const s of fx.strikes) {
      if (!this.fresh(s, s.bornMs, nowMs)) continue;
      // The event carries no power id; the nations' strike weapons differ in radius.
      const owner = state.players.find((p) => p.techTree.superweapon.kind === 'strike' && p.techTree.superweapon.radiusTiles === s.radiusTiles);
      playPower(this.stage, owner?.techTree.superweapon.id, 'strike', s.x + 0.5, s.y + 0.5, s.radiusTiles);
    }
    for (const p of fx.powers) if (this.fresh(p, nowMs, nowMs)) playPower(this.stage, p.powerId, p.kind, p.x + 0.5, p.y + 0.5, p.radiusTiles);
    for (const c of fx.completes) if (this.fresh(c, c.bornMs, nowMs)) this.completed(c);
    for (const i of fx.incomes) if (this.fresh(i, i.bornMs, nowMs)) this.income(i);
    for (const m of overlay.markers) if (this.fresh(m, m.bornMs, nowMs)) this.order(m);
    for (const [id, at] of fx.promotes) if (nowMs - at < frame.dt * 1000 + 1) this.promoted(frame, id);
    for (const z of fx.zones) this.zone(frame, z);
  }

  /** Killed by a strike that is still on its way down in the picture. */
  private struck(strikes: Frame['fx']['strikes'], d: DeathFx): boolean {
    if (this.stage.calm || (d.size !== 'large' && this.ctx.modules.units?.mourns)) return false;
    return strikes.some((s) => Math.abs(s.bornMs - d.bornMs) < 120 && Math.hypot(s.x + 0.5 - d.x / SUBTILES_PER_TILE, s.y + 0.5 - d.y / SUBTILES_PER_TILE) <= s.radiusTiles + Math.max(d.tileW, d.tileH) * 0.5);
  }

  // -------------------------------------------------------------------------
  // Weapons
  // -------------------------------------------------------------------------

  /** World position of the gun that fired, into `from`. */
  private gun(s: ShotFx): void {
    const { units, structures } = this.ctx.modules;
    const out = this.from;
    if (structures?.muzzle(s.shooterId, out)) return;
    const e = this.shooterType;
    const a = e ? units?.anchors(e) : undefined;
    const p = this.pose;
    if (a && a.muzzles.length > 0 && units!.pose(s.shooterId, p)) {
      const held = a.eyeOn === 'head';
      pointOnUnit(a.muzzles[this.barrel++ % a.muzzles.length], a.hasTurret || held ? a.turretPivot : null, p.turretYaw, held ? p.barrelPitch : 0, p, out);
      return;
    }
    const x = s.fromX / SUBTILES_PER_TILE;
    const z = s.fromY / SUBTILES_PER_TILE;
    out.set(x, this.stage.ground(x, z) + Math.max(0.25, s.fromUp / UP_PX_PER_TILE), z);
  }
  private barrel = 0;
  /** The shot meets a unit: its pieces come from the units module, in its own paint. */
  private onUnit = false;
  /** The shot meets steel or concrete, which rounds glance off. */
  private onArmour = false;
  private shooterType: string | null = null;

  /** Where it strikes, into `to`: the target's body, or the near wall of a building. */
  private mark(frame: Frame, s: ShotFx): void {
    const { units, structures } = this.ctx.modules;
    const x = s.toX / SUBTILES_PER_TILE;
    const z = s.toY / SUBTILES_PER_TILE;
    const target = frame.sim.getEntity(s.targetId);
    this.onArmour = target?.kind === 'structure' || (target?.kind === 'unit' && frame.sim.getUnitDef(target)?.armorClass === 'heavy');
    this.onUnit = !!target && !!units?.pose(s.targetId, this.pose);
    if (this.onUnit) {
      this.to.set(this.pose.x + spread() * 0.12, this.pose.y + 0.18, this.pose.z + spread() * 0.12);
      return;
    }
    this.to.set(x, this.stage.ground(x, z) + (s.toUp > 14 ? s.toUp / UP_PX_PER_TILE : 0.15), z);
    if (target?.kind !== 'structure') return;
    const dx = this.from.x - x;
    const dz = this.from.z - z;
    const d = Math.hypot(dx, dz) || 1;
    const back = Math.min(target.tileW, target.tileH) * 0.4;
    this.to.x += (dx / d) * back + spread() * 0.2;
    this.to.z += (dz / d) * back + spread() * 0.2;
    this.to.y = this.stage.ground(x, z) + (structures?.heightOf(target.typeId) ?? 1) * between(0.25, 0.6);
  }

  private shot(frame: Frame, s: ShotFx): void {
    const sight = frame.shotSight(s);
    if (sight === 0) return;
    this.shooterType = frame.sim.getEntity(s.shooterId)?.typeId ?? null;
    this.gun(s);
    this.mark(frame, s);
    this.fire(s.warhead, s.damage, (sight & 1) !== 0, (sight & 2) !== 0);
  }

  /** One shot between `from` and `to`. */
  private fire(warhead: WarheadId, damage: number, seesGun: boolean, seesHit: boolean): void {
    const st = this.stage;
    const { x: ax, y: ay, z: az } = this.from;
    const { x: bx, y: by, z: bz } = this.to;
    const reach = Math.max(0.1, Math.hypot(bx - ax, by - ay, bz - az));
    const dx = (bx - ax) / reach;
    const dy = (by - ay) / reach;
    const dz = (bz - az) / reach;
    const flies = seesGun && seesHit && !st.calm;
    const chunks = this.onUnit ? 0 : 1;
    if (seesGun) this.atmosphere.shot(ax, az, warhead !== 'small_arms');
    switch (warhead) {
      case 'small_arms': {
        const hard = this.onArmour;
        for (let i = 0; i < 3; i++) {
          const wait = i * 0.075;
          const ox = spread() * 0.12;
          const oy = spread() * 0.07;
          const oz = spread() * 0.12;
          if (seesGun) st.later(st.calm ? 0 : wait, () => muzzle(st, ax, ay, az, dx, dy, dz, 0.17, false));
          if (flies) st.tracer(ax, ay, az, bx + ox, by + oy, bz + oz, 42, 0.9, 0.012, 7, 4.6, 1.7, wait);
          if (seesHit) st.later(st.calm ? 0 : wait + reach / 42, () => bulletHit(st, bx + ox, by + oy, bz + oz));
          if (flies && hard && rand() < 0.3) st.later(wait + reach / 42, () => this.atmosphere.ricochet(bx + ox, by + oy, bz + oz, dx, dz));
          if (st.calm) break;
        }
        return;
      }
      case 'cannon': {
        if (seesGun) {
          muzzle(st, ax, ay, az, dx, dy, dz, 0.55, true);
          st.shake(ax, ay, az, 0.22);
        }
        if (flies) {
          st.tracer(ax, ay, az, bx, by, bz, 34, 1.5, 0.022, 10, 5.2, 1.8);
          for (let i = 0; i < st.many(reach * 2.5); i++) {
            const k = rand();
            st.smoke(ax + (bx - ax) * k, ay + (by - ay) * k, az + (bz - az) * k, 0, 0, 0, 0.02, 0.09, 0.7, 0.75, 0.16);
          }
        }
        if (seesHit) st.later(st.calm ? 0 : reach / 34, () => explode(st, bx, by, bz, burstSize(damage), { debris: 3 * chunks, scorch: 14, smoke: 0.35, fireball: false }));
        return;
      }
      case 'ap_rocket': {
        const life = 0.14 + reach * 0.05;
        if (seesGun) {
          muzzle(st, ax, ay, az, dx, dy, dz, 0.3, false);
          for (let i = 0; i < st.many(6); i++) st.smoke(ax - dx * 0.1, ay, az - dz * 0.1, -dx * between(0.6, 3) + spread() * 0.5, spread() * 0.3 + 0.1, -dz * between(0.6, 3) + spread() * 0.5, 0.06, between(0.25, 0.45), between(0.6, 1.4), 0.75, 0.4, 0.3);
        }
        const hit = () => explode(st, bx, by, bz, burstSize(damage) * 1.1, { debris: 4 * chunks, scorch: 14, smoke: 0.45, fireball: false, air: by - st.ground(bx, bz) > 0.8 });
        if (flies) {
          const b = st.bodies.launch('missile', st.now, life, 1, ax, ay, az, bx, by, bz);
          b.arc = reach * between(0.03, 0.09);
          b.sway = spread() * reach * 0.12;
          b.trail = 'rocket';
          b.onEnd = hit;
        } else if (seesHit) st.later(st.calm ? 0 : life, hit);
        return;
      }
      case 'he_shell': {
        const life = 0.34 + reach * 0.045;
        if (seesGun) {
          muzzle(st, ax, ay, az, dx, dy + 0.45, dz, 0.75, true);
          st.shake(ax, ay, az, 0.35);
        }
        const hit = () => explode(st, bx, by, bz, burstSize(damage) * 1.35, { debris: 6 * chunks, scorch: 20, smoke: 0.6, earth: true });
        if (flies) {
          const b = st.bodies.launch('shell', st.now, life, 1.3, ax, ay, az, bx, by, bz);
          b.arc = reach * 0.26;
          b.trail = 'shell';
          b.onEnd = hit;
        } else if (seesHit) st.later(st.calm ? 0 : life, hit);
      }
    }
  }

  // -------------------------------------------------------------------------
  // Losses
  // -------------------------------------------------------------------------

  private death(d: DeathFx): void {
    const st = this.stage;
    const x = d.x / SUBTILES_PER_TILE;
    const z = d.y / SUBTILES_PER_TILE;
    const y = st.ground(x, z);
    if (d.size === 'large') {
      const span = Math.max(d.tileW, d.tileH);
      for (let i = 0; i < 2 + span; i++) {
        const px = x + spread() * d.tileW * 0.36;
        const pz = z + spread() * d.tileH * 0.36;
        const s = between(0.55, 0.85) + span * 0.06;
        st.later(st.calm ? 0 : i * 0.13, () => explode(st, px, y + 0.4, pz, s, { debris: 7, scorch: 0, smoke: 1 }));
        this.ignite(px, y + 0.05, pz, 0.4, between(9, 18));
      }
      st.later(st.calm ? 0 : 0.3, () => explode(st, x, y + 0.3, z, 0.6 + span * 0.28, { debris: 18, scorch: 0, smoke: 1.7 }));
      st.dust(x, z, 34, span * 0.7, 0.8, 3.6, 0.65);
      st.scorch(x, z, span * 0.85, 26, 1);
      return;
    }
    if (this.ctx.modules.units?.mourns?.(d)) return;
    const was = this.movers.at(x, z);
    const build = d.air ? 'aircraft' : (was?.build ?? (st.isWater(x, z) ? 'ship' : 'wheels'));
    const yaw = was?.yaw ?? rand() * 6.28;
    switch (build) {
      case 'infantry':
        st.dust(x, z, 7, 0.16, 0.2, 1.1, 0.45);
        return;
      case 'aircraft': {
        const top = was?.y ?? y + 1.6;
        explode(st, x, top, z, 0.5, { debris: 0, scorch: 0, smoke: 0.7, air: true });
        const ex = x + Math.cos(yaw) * 1.7;
        const ez = z + Math.sin(yaw) * 1.7;
        const ey = st.ground(ex, ez);
        const crash = () => {
          explode(st, ex, ey, ez, 0.75, { debris: 0, scorch: 24, smoke: 1.4 });
          this.ignite(ex, ey + 0.05, ez, 0.3, 14);
        };
        if (st.calm) return crash();
        const b = st.bodies.launch('airframe', st.now, 0.85, 1, x, top, z, ex, ey, ez);
        b.arc = 0.35;
        b.sway = 0.7;
        b.trail = 'burning';
        b.onEnd = crash;
        return;
      }
      case 'ship':
        explode(st, x, y + 0.15, z, 0.9, { debris: 0, smoke: 1.6 });
        this.ignite(x, y + 0.05, z, 0.4, 9);
        return;
      default: {
        explode(st, x, y + 0.12, z, 0.68, { debris: 0, scorch: 26, smoke: 1.3 });
        const hulk = st.bodies.launch('hulk', st.now, 24, build === 'tracks' ? 1.08 : 0.86, x, y, z, x, y, z);
        hulk.level = true;
        hulk.sink = 3;
        hulk.turn.set(spread() * 0.1, -yaw + spread() * 0.35, spread() * 0.08);
        this.ignite(x, y + 0.22, z, 0.3, 17);
      }
    }
  }

  private ignite(x: number, y: number, z: number, size: number, seconds: number): void {
    if (this.fires.length >= 48) this.fires.shift();
    const { now } = this.stage;
    this.fires.push({ x, y, z, size, born: now, until: now + seconds });
  }

  private burnOn(frame: Frame): void {
    const st = this.stage;
    let n = 0;
    for (let i = 0; i < this.fires.length; i++) {
      const f = this.fires[i];
      if (st.now >= f.until) continue;
      this.fires[n++] = f;
      if (!frame.seesPoint(f.x, f.z) || !st.inView(f.x, f.y, f.z, 4)) continue;
      const left = (f.until - st.now) / (f.until - f.born);
      burn(st, f.x, f.y, f.z, f.size * (0.5 + 0.5 * left), frame.dt * (0.4 + 0.6 * left), left > 0.3);
    }
    this.fires.length = n;
    n = 0;
    for (let i = 0; i < this.shows.length; i++) {
      const s = this.shows[i];
      if (st.now >= s.until) continue;
      this.shows[n++] = s;
      s.field.update(st, frame.dt, Math.min(1, s.until - st.now));
    }
    this.shows.length = n;
  }

  // -------------------------------------------------------------------------
  // Fields and signs
  // -------------------------------------------------------------------------

  private zone(frame: Frame, z: PowerZone): void {
    const st = this.stage;
    const x = z.x + 0.5;
    const y = z.y + 0.5;
    if (z.kind === 'damage_over_time') {
      let field = this.fields.get(z);
      if (!field) {
        const weapon = frame.sim.findPlayer(z.ownerId)?.techTree.superweapon;
        const style: FieldStyle = weapon?.kind === 'damage_over_time' && weapon.id === z.powerId ? (weapon.fieldStyle ?? 'generic') : 'generic';
        field = new Field(x, y, z.radiusTiles, style);
        this.fields.set(z, field);
      }
      field.update(st, frame.dt, Math.max(0, Math.min(1, (z.untilTick - frame.state.tick) / 20)));
      return;
    }
    let ring = this.rings.get(z);
    if (!ring) {
      ring = { at: 0 };
      this.rings.set(z, ring);
    }
    if (st.now < ring.at) return;
    ring.at = st.now + 0.55;
    if (z.powerId === MUZZLE_REVEAL_ID) st.marks.add(TARGET, st.now, x, y, 0.9, 0.8, 3, 0.35, 0.3, 0.8);
    else st.marks.add(BORDER, st.now, x, y, z.radiusTiles, 1.1, 0.25, 0.9, 1.5, 0.6);
  }

  private order(m: Marker): void {
    const c = this.stage.tint.set(m.color);
    this.stage.marks.add(TARGET, this.stage.now, m.tx + 0.5, m.ty + 0.5, 0.62, 0.65, c.r * 2.2, c.g * 2.2, c.b * 2.2, 1);
  }

  private completed(c: CompleteFx): void {
    const st = this.stage;
    const x = c.x / SUBTILES_PER_TILE;
    const z = c.y / SUBTILES_PER_TILE;
    const span = Math.max(c.tileW, c.tileH);
    st.marks.add(WAVE, st.now, x, z, span * 1.25, 1, 0.35, 2.2, 1.8, 1);
    st.dust(x, z, 24, span * 0.42, 0.45, 1.8, 0.4);
    for (let i = 0; i < st.many(40); i++) {
      const edge = rand() < 0.5;
      const px = x + (edge ? (rand() < 0.5 ? 0.5 : -0.5) : spread() * 0.5) * c.tileW;
      const pz = z + (edge ? spread() * 0.5 : rand() < 0.5 ? 0.5 : -0.5) * c.tileH;
      this.mote(px, pz, 0.8, 5, 4.2, 1.4);
    }
  }

  private income(i: IncomeFx): void {
    const x = i.x / SUBTILES_PER_TILE;
    const z = i.y / SUBTILES_PER_TILE;
    for (let k = 0; k < this.stage.many(14); k++) this.mote(x + spread() * 0.6, z + spread() * 0.6, 1.1, 7, 4.8, 1.1, 0.8);
  }

  private promoted(frame: Frame, id: number): void {
    const { units } = this.ctx.modules;
    const e = frame.sim.getEntity(id);
    if (!e || !frame.sees(e) || !units?.pose(id, this.pose)) return;
    const { x, z } = this.pose;
    this.stage.marks.add(WAVE, this.stage.now, x, z, 0.9, 0.6, 2.6, 1.8, 0.4, 1);
    for (let k = 0; k < this.stage.many(18); k++) this.mote(x + spread() * 0.3, z + spread() * 0.3, 1.2, 8, 5.6, 1.4);
  }

  /** A point of light drifting up. */
  private mote(x: number, z: number, speed: number, r: number, g: number, b: number, up = 0.05): void {
    const st = this.stage;
    const s = st.seed(SPARK, x, st.ground(x, z) + up, z, between(0.6, 1.3), 0.014, 0.005);
    s.vy = between(0.5, 1.3) * speed;
    s.drag = 0.6;
    s.stretch = 0.05;
    s.r = r;
    s.g = g;
    s.b = b;
    st.emit();
  }

  // -------------------------------------------------------------------------
  // Showcase
  // -------------------------------------------------------------------------

  /** Play one effect at the view's focus, by its name in `scenes` (workbench and checks). */
  play(name: string, x = this.focus.x, z = this.focus.z): void {
    const st = this.stage;
    const y = st.ground(x, z);
    const lane = (warhead: WarheadId, off: number, length: number) => {
      this.from.set(x - length / 2, st.ground(x - length / 2, z + off) + 0.35, z + off);
      this.to.set(x + length / 2, st.ground(x + length / 2, z + off) + 0.15, z + off);
      this.fire(warhead, warhead === 'he_shell' ? 90 : 55, true, true);
    };
    const die = (size: DeathFx['size'], tiles: number, air: boolean) => this.death({ x: x * SUBTILES_PER_TILE, y: z * SUBTILES_PER_TILE, size, tileW: tiles, tileH: tiles, air, bornMs: 0 });
    const own: Readonly<Record<string, () => void>> = {
      small_arms: () => lane('small_arms', 0, 4),
      cannon: () => lane('cannon', 0, 5),
      ap_rocket: () => lane('ap_rocket', 0, 6),
      he_shell: () => lane('he_shell', 0, 9),
      explosion: () => explode(st, x, y, z, 0.8, { debris: 10 }),
      vehicle_death: () => die('small', 1, false),
      aircraft_death: () => die('small', 1, true),
      building_death: () => die('large', 3, false),
      completed: () => this.completed({ x: x * SUBTILES_PER_TILE, y: z * SUBTILES_PER_TILE, tileW: 3, tileH: 3, bornMs: 0 }),
    };
    if (Object.hasOwn(own, name)) return own[name]();
    const power = POWERS.find((p) => p.id === name);
    if (!power) throw new Error(`fx has no effect "${name}" (it has: ${SHOWS.join(', ')})`);
    if (power.kind === 'damage_over_time') this.shows.push({ field: new Field(x, z, power.radiusTiles, 'fieldStyle' in power ? (power.fieldStyle ?? 'generic') : 'generic'), until: st.now + power.durationTicks / 20 });
    else playPower(st, power.id, power.kind, x, z, power.radiusTiles);
  }

  dispose(): void {
    this.movers.clear();
    this.fires.length = this.shows.length = 0;
    this.prizes.dispose();
    this.stage.dispose();
  }
}

const POWERS = [...Object.values(COUNTRIES).map((c) => c.superweapon), ...Object.values(SUPPORT_POWERS)];
const SHOWS = ['small_arms', 'cannon', 'ap_rocket', 'he_shell', 'explosion', 'vehicle_death', 'aircraft_death', 'building_death', 'completed', ...POWERS.map((p) => p.id)];

export function create(ctx: ModuleContext): Module3D {
  return new BattleFx(ctx, null);
}

/** `?module=fx,terrain&scene=orbital_lance`: one effect at the view's focus, again every 12 seconds. */
export const scenes: Readonly<Record<string, ModuleFactory<'fx'>>> = Object.fromEntries(
  SHOWS.map((name) => [name, (ctx: ModuleContext) => new BattleFx(ctx, { name, every: 12 })]),
);
