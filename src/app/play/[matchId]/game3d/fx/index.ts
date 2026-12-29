/**
 * Effects module: turns the battle's events (shots, deaths, strikes, powers, fields, orders) and its moving
 * units into particles, marks, light and shake. Every event is played once, when it is first seen.
 */

import { Vector3, type Object3D } from 'three';
import { wasStopped, MUZZLE_REVEAL_ID, SUBTILES_PER_TILE, type Entity, type PowerZone } from '@/engine';
import { COUNTRIES } from '@/config/countries';
import { SUPPORT_POWERS } from '@/config/supportPowers';
import type { Pass } from 'three/examples/jsm/postprocessing/Pass.js';
import { STRIKE_WARNING_S, flightS } from '../shotPath';
import type { WarheadId } from '@/config/units';
import { flightUp, tilesUp } from '../drawnAt';
import { CALLS, batteryOf, callOf, lookAt } from '../arms';
import type { CompleteFx, DeathFx, Frame, IncomeFx, Marker, Module3D, ModuleContext, ModuleFactory, ShotFx, UnitPose } from '../contract';
import { AbilityFx } from './abilities';
import { playAftermath } from './aftermath';
import { Atmosphere } from './atmosphere';
import { burstSize, explode, muzzle } from './blasts';
import { boreOf, launcherBore, leadOf, lobOf, trueUp } from './bore';
import { endOfDrone } from './drones';
import { Flights } from './flights';
import { Frontiers } from './frontiers';
import { bulletHit, burst, type Surface } from './impacts';
import { BORDER, TARGET, WAVE } from './marks';
import { Movers, burn } from './movers';
import { PUFF, PUFFS_URL, SPARK } from './particles';
import { Wave, playCall } from './calls';
import { Field, playPower, type FieldStyle } from './powers';
import { ProtectionFx, STOPPED_AT } from './protection';
import { Prizes } from './prizes';
import { between, rand, spread } from './random';
import { lookOf, rhythmOf, type RoundLook } from './rounds';
import { SeaLanes } from './sea';
import { Hides } from './hides';
import { Stage } from './stage';

/** Events older than this when first seen (the module was still loading) are not replayed. */
const STALE_MS = 1000;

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

/** A strike is looked up among the events of so many ticks: as long as it may wait for its picture. */
const STRIKE_TICKS = 40;
/** Whoever fires: its gun is asked for again while its salvo lasts. */
type Shooter = Readonly<Pick<Entity, 'id' | 'typeId' | 'ownerId'>>;

class BattleFx implements Module3D {
  readonly object: Object3D;
  readonly stage: Stage;
  readonly ready: Promise<void>;
  readonly passes: readonly Pass[];
  readonly atmosphere: Atmosphere;
  private readonly movers: Movers;
  private readonly abilities: AbilityFx;
  private readonly protection: ProtectionFx;
  private readonly prizes: Prizes;
  private readonly flights: Flights;
  private readonly sea: SeaLanes;
  private readonly hides: Hides;
  private readonly frontiers: Frontiers;
  private readonly played = new WeakSet<object>();
  private readonly fields = new WeakMap<PowerZone, Field>();
  /** Zones that are a wave of drones; null: another weapon's. */
  private readonly waves = new WeakMap<PowerZone, Wave | null>();
  private readonly rings = new WeakMap<PowerZone, { at: number }>();
  private readonly fires: Fire[] = [];
  private readonly shows: ShowField[] = [];
  private readonly from = new Vector3();
  private readonly to = new Vector3();
  /** Which way the gun at `from` points; no length = along the flight. */
  private readonly bore = new Vector3();
  private barrels = 1;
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
    this.protection = new ProtectionFx(this.stage, ctx);
    this.prizes = new Prizes(this.stage);
    this.flights = new Flights(this.stage, ctx);
    this.sea = new SeaLanes(this.stage, ctx);
    this.hides = new Hides(ctx);
    this.frontiers = new Frontiers(ctx);
    this.atmosphere = new Atmosphere(this.stage, ctx);
    this.passes = this.stage.shimmer ? [this.stage.shimmer] : [];
    this.stage.blasted = (x, y, z, s, air) => this.atmosphere.blast(x, y, z, s, air);
    this.stage.ignite = (x, y, z, size, seconds) => this.ignite(x, y, z, size, seconds);
    this.ready = this.stage.particles.ready;
    this.object = this.stage.object;
    this.object.add(this.protection.object, this.prizes.object, this.frontiers.mesh, this.sea.object, this.hides.object, this.flights.object);
  }

  update(frame: Frame): void {
    if (this.startMs < 0) this.startMs = frame.nowMs;
    const st = this.stage;
    st.begin(frame, (frame.nowMs - this.startMs) / 1000);
    this.focus.x = frame.view.focusX;
    this.focus.z = frame.view.focusZ;
    this.movers.update(frame);
    this.abilities.update(frame);
    this.protection.update(frame);
    this.prizes.update(frame);
    this.frontiers.update(frame);
    this.sea.update(frame);
    this.hides.update(frame);
    this.flights.update(frame);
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
      const ev = frame.sim.getPowerEvents(state.tick - STRIKE_TICKS).find((p) => p.kind === 'strike' && p.x === s.x && p.y === s.y && p.radiusTiles === s.radiusTiles);
      this.power(frame, ev?.ownerId, ev?.powerId, 'strike', s.x + 0.5, s.y + 0.5, s.radiusTiles);
    }
    for (const p of fx.powers) if (this.fresh(p, nowMs, nowMs)) this.power(frame, p.ownerId, p.powerId, p.kind, p.x + 0.5, p.y + 0.5, p.radiusTiles);
    for (const d of fx.drones) if (this.fresh(d, d.bornMs, nowMs)) endOfDrone(this.stage, d);
    for (const c of fx.completes) if (this.fresh(c, c.bornMs, nowMs)) this.completed(c);
    for (const i of fx.incomes) if (this.fresh(i, i.bornMs, nowMs)) this.income(i);
    for (const m of overlay.markers) if (this.fresh(m, m.bornMs, nowMs)) this.order(m);
    for (const [id, at] of fx.promotes) if (nowMs - at < frame.dt * 1000 + 1) this.promoted(frame, id);
    for (const z of fx.zones) this.zone(frame, z);
  }

  /** What a special weapon or a call for support looks like: its nation's own way, or everybody's. */
  private power(frame: Frame, ownerId: string | undefined, id: string | undefined, kind: string, x: number, z: number, radius: number): void {
    const look = ownerId && id ? callOf(frame.sim.findPlayer(ownerId)?.techTree, id)?.look : undefined;
    if (look && look.kind !== 'wave') playCall(this.stage, look, x, z, radius);
    else playPower(this.stage, id, kind, x, z, radius);
  }

  /** Killed by a strike that is still on its way down in the picture. */
  private struck(strikes: Frame['fx']['strikes'], d: DeathFx): boolean {
    if (this.stage.calm || (d.size !== 'large' && this.ctx.modules.units?.mourns)) return false;
    return strikes.some((s) => Math.abs(s.bornMs - d.bornMs) < 120 && Math.hypot(s.x + 0.5 - d.x / SUBTILES_PER_TILE, s.y + 0.5 - d.y / SUBTILES_PER_TILE) <= s.radiusTiles + Math.max(d.tileW, d.tileH) * 0.5);
  }

  // -------------------------------------------------------------------------
  // Weapons
  // -------------------------------------------------------------------------

  /** The gun that fired: its mouth into `from`, its bore into `bore`. */
  private gun(s: ShotFx): void {
    const { units, structures } = this.ctx.modules;
    const out = this.from;
    this.bore.set(0, 0, 0);
    this.barrels = 1;
    if ((this.walled = !!structures?.muzzle(s.shooterId, out))) return;
    const a = this.shooter && units?.anchors(this.shooter);
    if (a && a.muzzles.length > 1 && this.ownShot?.kind !== 'salvo') this.barrel++;
    if (this.shooter && a && this.mouth(this.shooter, this.ownShot?.kind === 'salvo' ? 0 : this.barrel, out, this.bore)) {
      this.barrels = a.muzzles.length;
      return;
    }
    const x = s.fromX / SUBTILES_PER_TILE;
    const z = s.fromY / SUBTILES_PER_TILE;
    out.set(x, this.stage.ground(x, z) + Math.max(0.25, tilesUp(s.fromUp)), z);
  }
  private barrel = 0;
  private readonly other = new Vector3();
  private readonly otherBore = new Vector3();
  /** Mouth `n` of a unit's gun or tubes, where it stands and points now. False: the unit is not in sight. */
  private mouth(unit: Shooter, n: number, at: Vector3, bore: Vector3): boolean {
    const { units } = this.ctx.modules;
    const a = units?.anchors(unit);
    if (!a?.muzzles.length || !units!.pose(unit.id, this.pose)) return false;
    boreOf(a, n, this.pose, at, bore);
    return true;
  }
  /** The gun belongs to a building. */
  private walled = false;
  /** The shot meets a unit: its pieces come from the units module, in its own paint. */
  private onUnit = false;
  private surface: Surface = 'earth';
  private shooter: Shooter | undefined;
  /** How the shooter's own nation fires, where that differs. */
  private ownShot: RoundLook | null = null;

  /** Where it strikes, into `to`: the target's body, or the near wall of a building. */
  private mark(frame: Frame, s: ShotFx): void {
    const { units, structures } = this.ctx.modules;
    const x = s.toX / SUBTILES_PER_TILE;
    const z = s.toY / SUBTILES_PER_TILE;
    const target = frame.sim.getEntity(s.targetId);
    this.surface = this.surfaceOf(frame, target);
    this.onUnit = !!target && !!units?.pose(s.targetId, this.pose);
    if (this.onUnit) {
      const grown = this.pose.scale ?? 1;
      this.to.set(this.pose.x + spread() * 0.12 * grown, this.pose.y + 0.18 * grown, this.pose.z + spread() * 0.12 * grown);
      return;
    }
    this.to.set(x, this.stage.ground(x, z) + Math.max(0.15, s.at === 'structure' ? 0 : tilesUp(s.toUp)), z);
    if (target?.kind !== 'structure') return;
    const dx = this.from.x - x;
    const dz = this.from.z - z;
    const d = Math.hypot(dx, dz) || 1;
    const back = Math.min(target.tileW, target.tileH) * 0.4;
    this.to.x += (dx / d) * back + spread() * 0.2;
    this.to.z += (dz / d) * back + spread() * 0.2;
    this.to.y = this.stage.ground(x, z) + (structures?.heightOf(target.typeId) ?? 1) * between(0.25, 0.6);
  }

  private surfaceOf(frame: Frame, target: Entity | undefined): Surface {
    if (target?.kind === 'structure') return 'concrete';
    if (target?.kind !== 'unit') return 'earth';
    if (target.layer === 'air') return 'air';
    const armour = frame.sim.getUnitDef(target)?.armorClass;
    return armour === 'heavy' ? 'steel' : armour === 'light' ? 'plate' : 'earth';
  }

  private shot(frame: Frame, s: ShotFx): void {
    const sight = frame.shotSight(s);
    if (sight === 0) return;
    const shooter = frame.sim.getEntity(s.shooterId);
    this.shooter = shooter;
    const def = shooter?.kind === 'unit' ? frame.sim.getUnitDef(shooter) : undefined;
    this.ownShot = def?.weapon ? lookAt(def, def.weapon, s.at ?? null, s.warhead) : shooter?.kind === 'structure' ? (batteryOf(frame.sim.findPlayer(shooter.ownerId)?.techTree, shooter.typeId)?.shot ?? null) : null;
    this.gun(s);
    this.mark(frame, s);
    this.met = wasStopped(shooter, s.targetId) ? (frame.sim.getEntity(s.targetId) ?? null) : null;
    if (this.met) this.fallShort();
    this.fire(s.warhead, s.damage, (sight & 1) !== 0, (sight & 2) !== 0);
  }

  /** What this shot was aimed at, if its active protection stops the shot. */
  private met: Entity | null = null;
  /** `to`, moved to where the rocket is met. */
  private fallShort(): void {
    const { from, to } = this;
    const far = from.distanceTo(to);
    to.lerp(from, Math.min(0.6, STOPPED_AT / Math.max(far, 0.1)));
    to.y += 0.12;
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
    const debris = this.onUnit ? 0 : 1;
    const { bore, surface } = this;
    const look = this.ownShot ?? lookOf(warhead, damage, this.barrels);
    /** Thrown straight up out of a tube that stands upright. */
    const thrown = this.walled && look.kind === 'missile' && !!look.climb;
    if (thrown) bore.set(0, 1, 0);
    else if (this.walled && warhead === 'ap_rocket') launcherBore(dx, dy, dz, bore);
    else trueUp(bore, dx, dy, dz);
    const { x: ux, y: uy, z: uz } = bore;
    const rhythm = rhythmOf(look);
    if (seesGun) this.atmosphere.shot(ax, az, warhead !== 'small_arms');
    switch (look.kind) {
      case 'bullets': {
        const [r, g, b] = look.tint;
        const flight = flightS(warhead, reach);
        // Twin guns take turns, round by round.
        const twin = look.count > 1 && this.barrels > 1 && this.shooter && !this.walled && this.mouth(this.shooter, this.barrel + 1, this.other, this.otherBore) ? this.other : null;
        const [cx, cy, cz] = twin ? [twin.x, twin.y, twin.z] : [ax, ay, az];
        for (let i = 0; i < (st.calm ? 1 : look.count); i++) {
          const wait = rhythm[i];
          const ox = spread() * 0.12;
          const oy = spread() * 0.07;
          const oz = spread() * 0.12;
          const [gx, gy, gz] = i % 2 ? [cx, cy, cz] : [ax, ay, az];
          if (seesGun) st.later(wait, () => muzzle(st, gx, gy, gz, ux, uy, uz, look.flash, false));
          if (flies) st.tracer(gx, gy, gz, bx + ox, by + oy, bz + oz, reach / flight, look.length, look.width, r, g, b, wait);
          if (seesHit) st.later(st.calm ? 0 : wait + flight, () => bulletHit(st, bx + ox, by + oy, bz + oz, dx, dz, look.hit, surface));
          if (flies && (surface === 'steel' || surface === 'concrete') && rand() < 0.3) st.later(wait + flight, () => this.atmosphere.ricochet(bx + ox, by + oy, bz + oz, dx, dz));
        }
        if (flies && look.vapour > 0) this.vapour(reach, flight, look.vapour);
        return;
      }
      case 'shot': {
        if (seesGun) {
          muzzle(st, ax, ay, az, ux, uy, uz, look.flash, true);
          st.shake(ax, ay, az, look.flash * 0.4);
        }
        const flight = flightS(warhead, reach);
        if (flies) {
          const [r, g, b] = look.tint;
          st.tracer(ax, ay, az, bx, by, bz, reach / flight, look.length, look.width, r, g, b);
          this.vapour(reach, flight, look.vapour);
        }
        if (seesHit) st.later(st.calm ? 0 : flight, () => burst(st, bx, by, bz, dx, dy, dz, burstSize(damage) * (look.squash ? 1.45 : 1), surface, { debris: (look.squash ? 9 : 3) * debris, scorch: look.squash ? 22 : 14, smoke: look.squash ? 0.8 : 0.35, fireball: false }));
        return;
      }
      case 'missile': {
        const life = flightS(warhead, reach);
        if (seesGun) {
          muzzle(st, ax, ay, az, ux, uy, uz, 0.3 * look.size, false);
          this.backblast(ax, ay, az, ux, uy, uz, look.size, 6);
        }
        const { met } = this;
        const hit = () => met ? this.protection.stop(met, bx, by, bz, dx, dz) : burst(st, bx, by, bz, dx, dy, dz, burstSize(damage) * 1.1, surface, { debris: 4 * debris, scorch: 14, smoke: 0.45, fireball: false, air: by - st.ground(bx, bz) > 0.8 });
        if (flies) {
          const b = st.bodies.launch('missile', st.now, life, look.size, ax, ay, az, bx, by, bz);
          const on = leadOf(reach);
          b.lead.set(ax + ux * on, ay + uy * on, az + uz * on);
          // High over the last third of the way, so that it comes down steeply.
          if (look.climb) {
            const along = thrown ? 0.2 : 0.62;
            b.lead.set(ax + (bx - ax) * along, Math.max(ay, by) + look.climb * reach * 2, az + (bz - az) * along);
          }
          b.bends = true;
          b.trail = 'rocket';
          b.lifeSize = true;
          b.onEnd = hit;
        } else if (seesHit) st.later(st.calm ? 0 : life, hit);
        return;
      }
      case 'darts': {
        const flight = flightS(warhead, reach);
        if (seesGun) {
          muzzle(st, ax, ay, az, ux, uy, uz, 0.3 * look.size, false);
          this.backblast(ax, ay, az, ux, uy, uz, look.size, 7);
          // The motor that throws them burns out just before the tube.
          for (let i = 0; i < st.many(6); i++) st.smoke(ax + dx * i * 0.16, ay + dy * i * 0.16, az + dz * i * 0.16, dx * 0.5, dy * 0.5, dz * 0.5, 0.05, 0.22 * look.size, between(0.6, 1.1), 0.8, 0.4, 0.3);
        }
        // They leave as one, open into a triangle and stay so: side by side, not one behind the other as bullets are.
        const flat = Math.hypot(dx, dz) || 1;
        for (let i = 0; i < 3; i++) {
          const a = (i / 3) * Math.PI * 2 + 0.2;
          const [side, up] = [Math.cos(a) * look.apart, Math.sin(a) * look.apart];
          const [tx, ty, tz] = [bx - (dz / flat) * side, by + up, bz + (dx / flat) * side];
          if (flies) {
            st.tracer(ax, ay, az, tx, ty, tz, reach / flight, 1.1, 0.03, 13, 12, 10);
            this.vapour(reach, flight, 0.3, tx, ty, tz);
          }
          if (seesHit) st.later(st.calm ? 0 : flight + i * 0.02, () => bulletHit(st, tx, ty, tz, dx, dz, 2.4, surface));
        }
        if (seesHit) st.later(st.calm ? 0 : flight, () => burst(st, bx, by, bz, dx, dy, dz, burstSize(damage) * 0.8, surface, { debris: 2 * debris, scorch: 8, smoke: 0.3, fireball: false, air: by - st.ground(bx, bz) > 0.8 }));
        return;
      }
      case 'shell':
      case 'salvo':
        this.volley(look, rhythm, { warhead, damage, dx, dy, dz, seesGun, seesHit, flies, debris });
    }
  }

  /** Shells or rockets, one after another: every rocket out of the next tube, from where its launcher is by then. */
  private volley(look: Extract<RoundLook, { kind: 'shell' | 'salvo' }>, rhythm: readonly number[], o: { warhead: WarheadId; damage: number; dx: number; dy: number; dz: number; seesGun: boolean; seesHit: boolean; flies: boolean; debris: number }): void {
    const st = this.stage;
    const { surface, walled } = this;
    const { dx, dy, dz, seesGun, seesHit, flies } = o;
    const rockets = look.kind === 'salvo';
    const launcher = walled ? undefined : this.shooter;
    const [from, bore, to] = [this.from.clone(), this.bore.clone(), this.to.clone()];
    const count = st.calm ? 1 : rhythm.length;
    const life = flightS(o.warhead, Math.max(0.1, from.distanceTo(to)));
    // Twelve small bursts are no bigger blow than three.
    const small = 0.8 * Math.min(1, Math.sqrt(4 / count));
    const flash = look.kind === 'shell' ? 0.75 * (look.flash ?? 1) : 0;
    const body = look.kind === 'salvo' ? 1.3 * (look.size ?? 1) : 1.3;
    for (let i = 0; i < count; i++) {
      const wait = rhythm[i];
      // The first one does the damage; the others fall round it.
      const tx = i === 0 ? to.x : to.x + spread() * 1.1;
      const tz = i === 0 ? to.z : to.z + spread() * 1.1;
      const ty = i === 0 ? to.y : st.ground(tx, tz) + 0.1;
      const size = burstSize(o.damage) * (i === 0 ? 1.35 : small);
      const hit = () => burst(st, tx, ty, tz, dx, dy, dz, size, i === 0 ? surface : 'earth', { debris: Math.round((i === 0 ? 6 : 12 / count) * o.debris), scorch: 20, smoke: i === 0 ? 0.6 : 0.35 });
      if (seesGun)
        st.later(wait, () => {
          // A launcher that is gone, or out of sight by now, fires nothing more.
          if (i > 0 && launcher) {
            if (!this.mouth(launcher, rockets ? i : 0, from, bore)) return;
            trueUp(bore, dx, dy, dz);
          }
          const { x: ax, y: ay, z: az } = from;
          if (rockets) {
            // A rocket burns behind itself: no tongue of flame out of the tube, as a gun has.
            st.glow(ax, ay, az, 0.32 * body, 0.08, 7, 3.6, 1.2);
            this.backblast(ax, ay, az, bore.x, bore.y, bore.z, 1.5, count > 4 ? 5 : 8);
          } else {
            muzzle(st, ax, ay, az, bore.x, bore.y, bore.z, flash, true);
            st.shake(ax, ay, az, 0.35);
          }
          if (!flies) return;
          const b = st.bodies.launch(rockets ? 'missile' : 'shell', st.now, life, body, ax, ay, az, tx, ty, tz);
          b.arc = lobOf(bore, Math.hypot(tx - ax, tz - az), ty - ay);
          b.trail = rockets ? 'rocket' : 'shell';
          b.thin = Math.max(1, count / 5);
          b.onEnd = hit;
        });
      if (!flies && seesHit) st.later(st.calm ? 0 : wait + life, hit);
    }
  }

  /** Air a fast round has torn, hanging along its path for a moment: `flight` seconds from the gun to the hit. */
  private vapour(reach: number, flight: number, alpha: number, toX = this.to.x, toY = this.to.y, toZ = this.to.z): void {
    const { stage: st, from } = this;
    const n = st.many(reach * 14);
    for (let i = 0; i < n; i++) {
      const k = (i + rand()) / n;
      const p = st.seed(PUFF, from.x + (toX - from.x) * k, from.y + (toY - from.y) * k, from.z + (toZ - from.z) * k, between(0.35, 0.7), 0.045, between(0.07, 0.1));
      p.delay = k * flight;
      p.r = p.g = p.b = 0.7;
      p.alpha = alpha;
      p.wind = 0.6;
      p.spin = spread();
      st.emit();
    }
  }

  /** What a rocket leaves behind it as it goes. */
  private backblast(x: number, y: number, z: number, ux: number, uy: number, uz: number, size: number, n: number): void {
    const st = this.stage;
    for (let i = 0; i < st.many(n); i++) {
      const v = -between(0.6, 3) * size;
      st.smoke(x - ux * 0.1, y - uy * 0.1, z - uz * 0.1, ux * v + spread() * 0.5, uy * v + spread() * 0.3 + 0.1, uz * v + spread() * 0.5, 0.06, between(0.25, 0.45) * size, between(0.6, 1.4), 0.75, 0.4, 0.3);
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
        const top = was?.y ?? y + d.up;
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
      if (!frame.seesPoint(f.x, f.z)) continue;
      const left = (f.until - st.now) / (f.until - f.born);
      if (left > 0.25) st.column(f.x, f.y, f.z, f.size * (0.5 + 0.5 * left), frame.dt);
      if (!st.inView(f.x, f.y, f.z, 4)) continue;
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
      let wave = this.waves.get(z);
      if (wave === undefined) {
        const look = callOf(frame.sim.findPlayer(z.ownerId)?.techTree, z.powerId)?.look;
        wave = look?.kind === 'wave' ? new Wave(look, x, y, z.radiusTiles, z.superweaponTicks ?? z.untilTick - frame.state.tick) : null;
        this.waves.set(z, wave);
      }
      if (wave) return wave.update(st, z.untilTick - frame.state.tick);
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
    // Whoever fired out of the fog and is in sight needs no pointing at.
    if (z.powerId === MUZZLE_REVEAL_ID) {
      if (!this.movers.near(x, y, 1.2)) st.marks.add(TARGET, st.now, x, y, 0.7, 0.8, 3, 0.35, 0.3, 0.7);
    } else st.marks.add(BORDER, st.now, x, y, z.radiusTiles, 1.1, 0.25, 0.9, 1.5, 0.6);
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
    const lane = (warhead: WarheadId, off: number, length: number, damage = warhead === 'he_shell' ? 90 : 55, surface: Surface = 'earth', barrels = 1) => {
      const up = warhead === 'he_shell' ? 0.7 : 0;
      this.bore.set(Math.cos(up), Math.sin(up), 0);
      this.surface = surface;
      this.barrels = barrels;
      this.ownShot = null;
      this.shooter = undefined;
      this.from.set(x - length / 2, st.ground(x - length / 2, z + off) + 0.35, z + off);
      this.to.set(x + length / 2, st.ground(x + length / 2, z + off) + 0.15, z + off);
      this.fire(warhead, damage, true, true);
    };
    const die = (size: DeathFx['size'], tiles: number, air: boolean) => this.death({ x: x * SUBTILES_PER_TILE, y: z * SUBTILES_PER_TILE, size, tileW: tiles, tileH: tiles, air, up: air ? flightUp({ layer: 'air' }) : 0, bornMs: 0 });
    const own: Readonly<Record<string, () => void>> = {
      small_arms: () => lane('small_arms', 0, 4),
      cannon: () => lane('cannon', 0, 5),
      ap_rocket: () => lane('ap_rocket', 0, 6),
      he_shell: () => lane('he_shell', 0, 9),
      arsenal: () => {
        lane('small_arms', -3, 5, 15, 'earth');
        lane('small_arms', -2, 5, 20, 'concrete');
        lane('small_arms', -1, 5, 70, 'steel');
        lane('cannon', 0, 5, 40, 'plate');
        lane('cannon', 1, 5, 95, 'steel');
        lane('ap_rocket', 2, 5, 25, 'earth');
        lane('ap_rocket', 3, 5, 50, 'concrete');
        lane('he_shell', 4.5, 7, 85, 'earth', 2);
      },
      explosion: () => explode(st, x, y, z, 0.8, { debris: 10 }),
      vehicle_death: () => die('small', 1, false),
      aircraft_death: () => die('small', 1, true),
      building_death: () => die('large', 3, false),
      completed: () => this.completed({ x: x * SUBTILES_PER_TILE, y: z * SUBTILES_PER_TILE, tileW: 3, tileH: 3, bornMs: 0 }),
    };
    if (Object.hasOwn(own, name)) return own[name]();
    const [nation, call] = name.split('.');
    const look = CALLS[nation as keyof typeof CALLS]?.[call]?.look;
    if (look) {
      const { radiusTiles: r } = POWERS.find((p) => p.id === call)!;
      if (look.kind !== 'wave') return playCall(st, look, x, z, r);
      const wave = new Wave(look, x, z, r, SHOWN_WAVE_TICKS);
      const from = st.now;
      const step = () => {
        const left = SHOWN_WAVE_TICKS - (st.now - from) * 20;
        wave.update(st, left);
        if (left > 0) st.later(0.05, step);
      };
      return step();
    }
    const power = POWERS.find((p) => p.id === name);
    if (!power) throw new Error(`fx has no effect "${name}" (it has: ${SHOWS.join(', ')})`);
    if (power.kind === 'damage_over_time') this.shows.push({ field: new Field(x, z, power.radiusTiles, 'fieldStyle' in power ? (power.fieldStyle ?? 'generic') : 'generic'), until: st.now + power.durationTicks / 20 });
    else playPower(st, power.id, power.kind, x, z, power.radiusTiles);
  }

  dispose(): void {
    this.movers.clear();
    this.fires.length = this.shows.length = 0;
    this.protection.dispose();
    this.prizes.dispose();
    this.flights.dispose();
    this.sea.dispose();
    this.hides.dispose();
    this.frontiers.dispose();
    this.stage.dispose();
  }
}

const POWERS = [...Object.values(COUNTRIES).map((c) => c.superweapon), ...Object.values(SUPPORT_POWERS)];
const SHOWS = ['small_arms', 'cannon', 'ap_rocket', 'he_shell', 'arsenal', 'explosion', 'vehicle_death', 'aircraft_death', 'building_death', 'completed', ...POWERS.map((p) => p.id), ...Object.entries(CALLS).flatMap(([nation, calls]) => Object.keys(calls).map((id) => `${nation}.${id}`))];
/** How long a wave of drones lasts in the showcase. */
const SHOWN_WAVE_TICKS = 240;

export const pictures = [PUFFS_URL];

export function create(ctx: ModuleContext): Module3D {
  return new BattleFx(ctx, null);
}

/** `?module=fx,terrain&scene=orbital_lance`: one effect at the view's focus, again every 12 seconds. */
export const scenes: Readonly<Record<string, ModuleFactory<'fx'>>> = Object.fromEntries(
  SHOWS.map((name) => [name, (ctx: ModuleContext) => new BattleFx(ctx, { name, every: 12 })]),
);
