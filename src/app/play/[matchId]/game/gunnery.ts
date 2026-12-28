/**
 * What the ridden unit's gun did and what is fired at it, read from the simulation after every tick: hits
 * with their exact damage and side, kills and streaks, where incoming fire comes from, and near misses. Pure
 * TypeScript; gunHud.ts draws it. Nothing the nation cannot see is reported, and a hidden shooter only roughly.
 */

import { SUBTILES_PER_TILE, chargesLeft, wasStopped, type Entity, type Simulation } from '@/engine';
import type { WarheadId } from '@/config/units';
import type { EntityId, PlayerId } from '@/shared/types';
import { drawnAt, middleOver, type DrawnPlace, type DrawsUnits, type OwnedUnit } from '../game3d/drawnAt';
import { closeness, flightS, passing, type Pass } from '../game3d/shotPath';

export type HitSide = 'flank' | 'rear' | null;

export interface HitNote {
  targetId: EntityId;
  x: number;
  z: number;
  /** Height over the ground, in tiles. */
  up: number;
  amount: number;
  /** Together with the hits on the same target just before it: one number that grows, not a pile of them. */
  total: number;
  side: HitSide;
  /** The armour took most of it. */
  weak: boolean;
  kill: boolean;
  /** Active protection stopped it; so many charges are left there. Then it is no hit. */
  stopped?: number;
  /** When the shot lands (it may still be flying). */
  atMs: number;
}

export interface KillNote {
  name: string;
  /** Kills in quick succession, this one included. */
  chain: number;
  atMs: number;
}

export interface Threat {
  /** World yaw towards the shooter; null = from nowhere in particular (fire, gas, a strike). */
  yaw: number | null;
  /** The shooter is in sight: the yaw is exact, else it is one of eight directions. */
  exact: boolean;
  /** It hit; else it only came close. */
  hit: boolean;
  /** 0..1 */
  force: number;
  shooterId: EntityId | null;
  atMs: number;
}

/** Kills this soon after one another count as one chain. */
const CHAIN_MS = 9000;
/** Hits on one target this soon after one another add up. */
const STREAM_MS = 900;
const KEEP_MS = 2600;
const MOST = 12;
/** Share of the weapon's own damage below which a hit counts as weak. */
const WEAK = 0.45;
/** cos of the angle between a shot and its target's heading beyond which it meets the rear (as in the simulation). */
const REAR = 0.7;
/** Tiles round the unit within which targets are watched. */
const WATCH = 16;
const FULL_SHOT = 90;
/** Tiles over the middle of what was hit at which the damage is told. */
const TOLD_OVER = 0.5;

interface Watched {
  hp: number;
  x: number;
  z: number;
  up: number;
  heading: number;
  name: string;
  /** It has a front and a back worth hitting. */
  sided: boolean;
  soldier: boolean;
}

export interface GunneryHost {
  readonly sim: Simulation;
  readonly nationId: PlayerId;
  sees(e: Readonly<Entity>): boolean;
}

export interface GunneryEyes extends DrawsUnits {
  unitSize?(unit: OwnedUnit): { height: number } | null;
}

const centreX = (e: Entity) => e.x / SUBTILES_PER_TILE + (e.kind === 'structure' ? e.tileW / 2 : 0);
const centreZ = (e: Entity) => e.y / SUBTILES_PER_TILE + (e.kind === 'structure' ? e.tileH / 2 : 0);

export class Gunnery {
  readonly hits: HitNote[] = [];
  readonly kills: KillNote[] = [];
  readonly threats: Threat[] = [];
  /** Units and buildings destroyed since the player took this unit. */
  streak = 0;
  /** When its own active protection last stopped something. */
  savedMs = -1e9;
  /** When the gun was loaded again. */
  readyMs = -1e9;
  private loading: boolean;
  private tick: number;
  private hp: number;
  private killed: number;
  private watched = new Map<EntityId, Watched>();
  private spare = new Map<EntityId, Watched>();
  private readonly pass: Pass = { x: 0, z: 0, miss: 0, along: 0 };
  private readonly drawn: DrawnPlace = { x: 0, y: 0, up: 0 };

  constructor(
    private readonly host: GunneryHost,
    unit: Entity,
    private readonly eyes: GunneryEyes = {},
  ) {
    this.tick = host.sim.tick;
    this.hp = unit.hp;
    this.killed = unit.kills;
    this.loading = unit.cooldown > 0;
    this.watch(unit);
  }

  /** After a tick, with the unit still alive. */
  afterStep(u: Entity, nowMs: number): void {
    const since = this.tick;
    this.tick = this.host.sim.tick;
    if (u.lastCrushTick > since) this.crushed(u, nowMs);
    if (u.lastFireTick > since) this.ownShot(u, since, nowMs);
    this.incoming(u, since, nowMs);
    if (this.loading && u.cooldown === 0) this.readyMs = nowMs;
    this.loading = u.cooldown > 0;
    this.hp = u.hp;
    this.killed = u.kills;
    this.watch(u);
    forget(this.hits, nowMs);
    forget(this.kills, nowMs - CHAIN_MS);
    forget(this.threats, nowMs);
  }

  /** The latest hit that has landed by now, and the latest kill. */
  landed(nowMs: number): { hit: HitNote | null; kill: KillNote | null } {
    return { hit: this.hits.findLast((h) => h.atMs <= nowMs && h.stopped === undefined) ?? null, kill: this.kills.findLast((k) => k.atMs <= nowMs) ?? null };
  }

  private watch(u: Entity): void {
    const { sim, nationId } = this.host;
    const next = this.spare;
    next.clear();
    const [ux, uz] = [centreX(u), centreZ(u)];
    for (const e of sim.state.entities) {
      if (e.hp <= 0 || e.transportId !== null || !sim.isHostile(nationId, e.ownerId)) continue;
      const [x, z] = [centreX(e), centreZ(e)];
      if (Math.abs(x - ux) > WATCH || Math.abs(z - uz) > WATCH || !this.host.sees(e)) continue;
      const def = e.kind === 'structure' ? sim.getStructureDef(e) : sim.getUnitDef(e);
      const w = this.watched.get(e.id) ?? { hp: 0, x: 0, z: 0, up: 0, heading: 0, name: def?.name ?? e.typeId, soldier: e.category === 'infantry', sided: e.kind === 'unit' && e.layer === 'ground' && !e.naval && (sim.getUnitDef(e)?.armorClass ?? 'none') !== 'none' };
      [w.hp, w.x, w.z, w.heading] = [e.hp, x, z, e.heading];
      w.up = e.kind === 'structure' ? 1.1 : drawnAt(this.eyes, e, 1, this.drawn).up + middleOver(e, this.eyes.unitSize?.(e)?.height) + TOLD_OVER;
      next.set(e.id, w);
    }
    this.spare = this.watched;
    this.watched = next;
  }

  /** Soldiers that went under this unit. */
  private crushed(u: Entity, nowMs: number): void {
    const [ux, uz] = [centreX(u), centreZ(u)];
    for (const [id, w] of this.watched) {
      if (u.kills === this.killed) return;
      if (!w.soldier || Math.hypot(w.x - ux, w.z - uz) > 1 || (this.host.sim.getEntity(id)?.hp ?? 0) > 0) continue;
      this.killed++;
      this.watched.delete(id);
      this.hit(id, { x: w.x, z: w.z, up: w.up, amount: w.hp, side: null, weak: false, kill: true, atMs: nowMs });
      this.kill(w.name, nowMs);
    }
  }

  private ownShot(u: Entity, since: number, nowMs: number): void {
    const { sim } = this.host;
    const weapon = sim.getUnitDef(u)?.weapon;
    if (!weapon) return;
    const [ux, uz] = [centreX(u), centreZ(u)];
    const main = u.lastFireTargetId === null ? undefined : this.watched.get(u.lastFireTargetId);
    const at = main ?? (u.lastFireAim ? { x: u.lastFireAim.x / SUBTILES_PER_TILE, z: u.lastFireAim.y / SUBTILES_PER_TILE } : null);
    if (!at) return;
    const lands = nowMs + flightS(weapon.warhead, Math.hypot(at.x - ux, at.z - uz)) * 1000;
    let fell = u.kills - this.killed;
    const met = wasStopped(u, u.lastFireTargetId) ? sim.getEntity(u.lastFireTargetId!) : undefined;
    const guards = met && sim.getUnitDef(met)?.guards;
    if (main && met && guards) {
      this.hit(met.id, { x: main.x, z: main.z, up: main.up, amount: 0, side: null, weak: false, kill: false, stopped: chargesLeft(met, guards, sim.tick), atMs: lands });
      return;
    }
    for (const [id, w] of this.watched) {
      const direct = w === main;
      if (!direct && (weapon.splashTiles <= 0 || Math.hypot(w.x - at.x, w.z - at.z) > weapon.splashTiles + 2)) continue;
      const now = sim.getEntity(id);
      const lost = w.hp - Math.max(0, now?.hp ?? 0);
      if (lost <= 0) continue;
      const dead = !now || now.hp <= 0;
      const amount = Math.max(1, Math.round(lost * this.share(u, id, weapon.damage, since)));
      const kill = dead && fell > 0;
      if (kill) fell--;
      let side: HitSide = null;
      if (direct && w.sided && !weapon.topAttack) {
        const a = (w.heading * Math.PI) / 128;
        const d = Math.hypot(w.x - ux, w.z - uz) || 1;
        const along = ((w.x - ux) * Math.cos(a) + (w.z - uz) * Math.sin(a)) / d;
        side = along > REAR ? 'rear' : along >= -REAR ? 'flank' : null;
      }
      this.hit(id, { x: w.x, z: w.z, up: w.up, amount, side, weak: !dead && direct && amount < weapon.damage * WEAK, kill, atMs: lands });
      if (kill) this.kill(w.name, lands);
    }
  }

  /** How much of a target's loss is this unit's when others hit it in the same tick. */
  private share(u: Entity, targetId: EntityId, damage: number, since: number): number {
    const { sim } = this.host;
    let all = damage;
    for (const e of sim.state.entities) {
      if (e === u || e.lastFireTick <= since || e.lastFireTargetId !== targetId) continue;
      all += (e.kind === 'structure' ? sim.getStructureDef(e)?.weapon : sim.getUnitDef(e)?.weapon)?.damage ?? 0;
    }
    return damage / all;
  }

  private hit(targetId: EntityId, note: Omit<HitNote, 'targetId' | 'total'>): void {
    const last = this.hits.findLast((h) => h.targetId === targetId);
    push(this.hits, { ...note, targetId, total: note.amount + (last && note.atMs - last.atMs < STREAM_MS ? last.total : 0) });
  }

  private kill(name: string, atMs: number): void {
    const last = this.kills.at(-1);
    this.streak++;
    push(this.kills, { name, chain: last && atMs - last.atMs < CHAIN_MS ? last.chain + 1 : 1, atMs });
  }

  private incoming(u: Entity, since: number, nowMs: number): void {
    const { sim, nationId } = this.host;
    const [ux, uz] = [centreX(u), centreZ(u)];
    let explained = false;
    for (const e of sim.state.entities) {
      if (e.lastFireTick <= since || e.id === u.id || !sim.isHostile(nationId, e.ownerId)) continue;
      const weapon = (e.kind === 'structure' ? sim.getStructureDef(e) : sim.getUnitDef(e))?.weapon;
      if (!weapon) continue;
      const [ax, az] = [centreX(e), centreZ(e)];
      const target = e.lastFireTargetId === null ? undefined : sim.getEntity(e.lastFireTargetId);
      const bx = target ? centreX(target) : e.lastFireAim ? e.lastFireAim.x / SUBTILES_PER_TILE : null;
      const bz = target ? centreZ(target) : e.lastFireAim ? e.lastFireAim.y / SUBTILES_PER_TILE : null;
      if (bx === null || bz === null) continue;
      const burst = Math.hypot(bx - ux, bz - uz);
      const hit = e.lastFireTargetId === u.id || (this.hp > u.hp && weapon.splashTiles > 0 && burst <= weapon.splashTiles + 0.1);
      const flight = flightS(weapon.warhead, Math.hypot(bx - ax, bz - az)) * 1000;
      if (hit) {
        explained = true;
        if (wasStopped(e, u.id)) this.savedMs = nowMs + flight;
        this.threat(e, ax - ux, az - uz, true, Math.max(0.2, Math.min(1, weapon.damage / FULL_SHOT)), nowMs + flight);
        continue;
      }
      const near = this.near(weapon.warhead, weapon.damage, ax, az, bx, bz, ux, uz, burst);
      if (near > 0.08) this.threat(e, ax - ux, az - uz, false, near, nowMs + flight * (weapon.warhead === 'he_shell' ? 1 : this.pass.along));
    }
    if (!explained && u.hp < this.hp) push(this.threats, { yaw: null, exact: false, hit: true, force: Math.min(1, ((this.hp - u.hp) / u.maxHp) * 8), shooterId: null, atMs: nowMs });
  }

  private near(warhead: WarheadId, damage: number, ax: number, az: number, bx: number, bz: number, x: number, z: number, burst: number): number {
    return closeness(warhead, damage, passing(ax, az, bx, bz, x, z, this.pass), burst);
  }

  private threat(e: Entity, dx: number, dz: number, hit: boolean, force: number, atMs: number): void {
    const exact = this.host.sees(e);
    const yaw = Math.atan2(dz, dx);
    push(this.threats, { yaw: exact ? yaw : (Math.round(yaw / (Math.PI / 4)) * Math.PI) / 4, exact, hit, force, shooterId: exact ? e.id : null, atMs });
  }
}

function push<T>(list: T[], item: T): void {
  if (list.length >= MOST) list.shift();
  list.push(item);
}

function forget(list: { atMs: number }[], nowMs: number): void {
  while (list.length && nowMs - list[0].atMs > KEEP_MS) list.shift();
}
