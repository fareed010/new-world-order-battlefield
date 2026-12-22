/**
 * Where the player looks from: the globe, the command view, over a unit's shoulder or through its eyes.
 * Owns the 3D view, the opening descent, the flights between views, and the mouse, keys, wheel and touch
 * while a unit is being driven. The GameController asks it first with every input and draws what it says.
 */

import { SUBTILES_PER_TILE, type Entity, type LocalCommand, type Simulation } from '@/engine';
import type { EntityId, PlayerId } from '@/shared/types';
import type { BattleView } from '../game3d/BattleView';
import { bearingOf } from './driveHud';
import { focusOffset, gridToWorld, worldToGrid, type Camera } from './iso';
import { Pilot, type PilotHost, type PilotMode } from './pilot';

export type ViewKind = 'globe' | 'command' | PilotMode;

/** Zoom limits of the logical camera: the 2D battlefield, and how close the 3D one comes. */
const FLAT_ZOOM = { min: 0.5, max: 2 } as const;
const NEAREST_ZOOM = 3.6;
/** Zoom the battle opens at, and comes back to from orbit or from a unit. */
const BATTLE_ZOOM = { wide: 1.5, phone: 1.15 } as const;
/** Below this the wheel climbs faster: there is nothing to see on the way up. */
const HIGH_ZOOM = 0.45;

const DESCENT_MS = 4200;
const ORBIT_MS = 2600;
const RETURN_MS = 2200;

/** Wheel travel at the end of the zoom that carries on into the next view, and the pause after each change. */
const WHEEL_THROUGH = 160;
const WHEEL_REST_MS = 420;

/** Radians per pixel of mouse travel at the widest field of view; per pixel of a finger. */
const MOUSE_TURN = 0.0023;
const TOUCH_TURN = 0.0062;
/** The sight magnifies, so the hand must steady with it. */
const SIGHT_TURN = { third: 0.55, first: 0.28 } as const;

const DRIVE_KEYS: Readonly<Record<string, readonly [ahead: number, side: number]>> = {
  KeyW: [1, 0],
  ArrowUp: [1, 0],
  KeyS: [-1, 0],
  ArrowDown: [-1, 0],
  KeyA: [0, -1],
  ArrowLeft: [0, -1],
  KeyD: [0, 1],
  ArrowRight: [0, 1],
};

const COMPASS_ENEMIES = 6;
const COMPASS_REACH = 18;

export interface ViewHost {
  readonly sim: Simulation;
  readonly seatId: PlayerId;
  readonly nationId: PlayerId;
  readonly cam: Camera;
  canvas(): HTMLCanvasElement | null;
  /** Queue a command, silently refused while nothing may be sent. */
  send(cmd: LocalCommand): boolean;
  sees(e: Readonly<Entity>): boolean;
  selectedUnits(): Entity[];
  /** Every own unit this seat may drive, in id order. */
  driveable(): Entity[];
  select(id: EntityId): void;
  centerOnTile(x: number, y: number): void;
  centerOnHome(): void;
  notice(text: string): void;
  changed(): void;
  reducedMotion(): boolean;
}

interface Flight {
  from: number;
  to: number;
  startMs: number;
  ms: number;
  /** Ground point to come down on (null = the own base). */
  over: { x: number; y: number } | null;
  opening: boolean;
}

export class ViewControl {
  battle: BattleView | null = null;
  pilot: Pilot<BattleView['aim']> | null = null;
  private flight: Flight | null = null;
  private readonly held = new Set<string>();
  private stick: { ahead: number; side: number } | null = null;
  private wheel = 0;
  private wheelRestUntil = 0;
  private hintedRide = false;
  private look: { id: number; x: number; y: number } | null = null;
  private leavingLock = false;
  private opened = false;
  private readonly marks: { bearing: number; color: string; label: string }[] = [];

  constructor(private readonly host: ViewHost) {}

  get kind(): ViewKind {
    return this.pilot?.mode ?? (this.battle?.overGlobe ? 'globe' : 'command');
  }

  /** The opening descent is running: the HUD waits for the landing. */
  get opening(): boolean {
    return this.flight?.opening === true;
  }

  /** The battlefield under the pointer can be pointed at. */
  get commanding(): boolean {
    return !this.pilot && !this.opening && !this.battle?.overGlobe;
  }

  mount(battle: BattleView): void {
    this.battle = battle;
    this.host.cam.projection = battle;
  }

  unmount(): void {
    this.leave();
    this.battle = null;
    this.flight = null;
    const { cam } = this.host;
    cam.projection = undefined;
    cam.zoom = this.clampZoom(cam.zoom);
  }

  // -------------------------------------------------------------------------
  // Zoom and flights
  // -------------------------------------------------------------------------

  private get battleZoom(): number {
    return this.host.cam.viewW < 640 ? BATTLE_ZOOM.phone : BATTLE_ZOOM.wide;
  }

  clampZoom(zoom: number): number {
    const { min, max } = this.battle ? { min: this.battle.globeZoom(this.host.cam.viewW, this.host.cam.viewH), max: NEAREST_ZOOM } : FLAT_ZOOM;
    return Math.min(max, Math.max(min, zoom));
  }

  /** The battle's first picture: down from orbit to the base. */
  open(nowMs: number): void {
    if (this.opened || !this.battle) return;
    this.opened = true;
    const { cam } = this.host;
    if (this.host.reducedMotion()) {
      cam.zoom = this.battleZoom;
      this.host.centerOnHome();
      this.battle.snap();
      return;
    }
    cam.zoom = this.clampZoom(0);
    this.flight = { from: cam.zoom, to: this.battleZoom, startMs: nowMs, ms: DESCENT_MS, over: null, opening: true };
    this.host.centerOnHome();
    this.battle.snap();
    this.host.changed();
  }

  /** No descent: the match is already under way (a reload), or the view came back after a change of settings. */
  skipOpening(): void {
    this.opened = true;
    this.land();
  }

  /** End a flight where it was going. */
  private land(): void {
    const f = this.flight;
    if (!f) return;
    this.flight = null;
    this.host.cam.zoom = f.to;
    this.goOver(f.over);
    if (f.opening) this.host.changed();
  }

  private goOver(at: Flight['over']): void {
    if (at) this.host.centerOnTile(at.x, at.y);
    else this.host.centerOnHome();
  }

  toggleGlobe(): void {
    const { cam } = this.host;
    if (!this.battle) return this.host.notice('The globe needs the 3D battlefield (Menu: Graphics)');
    this.leave();
    const up = !this.battle.overGlobe;
    const g = worldToGrid(cam.x + focusOffset(cam).x, cam.y + focusOffset(cam).y);
    const over = up ? { x: g.x, y: g.y } : null;
    const to = up ? this.clampZoom(0) : this.battleZoom;
    if (this.host.reducedMotion()) {
      cam.zoom = to;
      this.goOver(over);
    } else this.flight = { from: cam.zoom, to, startMs: performance.now(), ms: up ? ORBIT_MS : RETURN_MS, over, opening: false };
    this.host.changed();
  }

  private fly(nowMs: number): void {
    const f = this.flight;
    if (!f) return;
    const t = Math.min(1, Math.max(0, (nowMs - f.startMs) / f.ms));
    if (t >= 1) return this.land();
    // Zoom is a ratio, so equal times cover equal ratios; ease at both ends.
    const k = t * t * t * (t * (t * 6 - 15) + 10);
    this.host.cam.zoom = f.from * (f.to / f.from) ** k;
    this.goOver(f.over);
  }

  // -------------------------------------------------------------------------
  // On a unit
  // -------------------------------------------------------------------------

  /** Take the player to a unit. Looking on is free; driving needs the seat's right to command it. */
  enter(unit: Entity, mode: PilotMode = 'third'): void {
    if (!this.battle) return this.host.notice('Third and first person need the 3D battlefield');
    if (this.pilot?.unitId === unit.id) return this.setMode(mode);
    const was = this.pilot;
    was?.release();
    this.land();
    const host: PilotHost = this.host;
    this.pilot = new Pilot(host, this.battle, unit, mode, this.battle.aim);
    if (was) this.pilot.lookPitch = was.lookPitch;
    this.host.select(unit.id);
    this.applyInput();
    this.lock();
    this.host.changed();
  }

  setMode(mode: PilotMode): void {
    this.pilot?.setMode(mode);
    this.host.changed();
  }

  /** Back to the command view, over where the unit is. */
  leave(): void {
    const p = this.pilot;
    if (!p) return;
    p.release();
    this.pilot = null;
    this.held.clear();
    this.stick = this.look = null;
    this.wheel = 0;
    const { cam } = this.host;
    cam.zoom = this.clampZoom(this.battleZoom * 1.2);
    this.host.centerOnTile(p.drive.x, p.drive.z);
    this.unlock();
    this.host.changed();
  }

  /** V: closer, closer still, and back. False when there is no unit to look from. */
  cycle(): boolean {
    if (this.pilot) {
      if (this.pilot.mode === 'third') this.setMode('first');
      else this.leave();
      return true;
    }
    const unit = this.battle && this.nearestSelected();
    if (!unit) return false;
    this.enter(unit);
    return true;
  }

  /** Straight to a view on a unit: the ridden one, a selected one, else the next armed one. */
  ride(mode: PilotMode): void {
    if (this.pilot) return this.setMode(mode);
    const unit = this.nearestSelected();
    if (unit) return this.enter(unit, mode);
    this.next();
    if (this.pilot) this.setMode(mode);
  }

  /** The next own unit; armed ones only, while an armed one is being driven. */
  next(): void {
    const { sim } = this.host;
    const armed = (e: Entity) => !!sim.getUnitDef(e)?.weapon;
    const at = this.pilot?.unit;
    const all = this.host.driveable();
    const pool = !at || armed(at) ? all.filter(armed) : all;
    const list = pool.length ? pool : all;
    const id = this.pilot?.unitId ?? -1;
    const to = list.find((e) => e.id > id) ?? list[0];
    if (!to || to.id === id) return this.host.notice('No other unit to drive');
    this.enter(to, this.pilot?.mode ?? 'third');
  }

  /** After every simulated tick. */
  afterStep(nowMs: number): void {
    const p = this.pilot;
    if (!p) return;
    if (this.host.sim.state.phase !== 'running') return this.leave();
    if (p.afterStep(nowMs)) return;
    const aboard = (this.host.sim.getEntity(p.unitId)?.transportId ?? null) !== null;
    this.leave();
    this.host.notice(aboard ? `${p.name} went aboard` : `${p.name} destroyed: select another unit and ride it`);
  }

  /** Before each picture: moves the flight and the pilot along, and tells the 3D view where to look from. */
  frame(nowMs: number, dtMs: number, alpha: number): void {
    const { battle, pilot } = this;
    if (!battle) return;
    this.fly(nowMs);
    const { view } = battle;
    view.mode = pilot?.mode ?? 'command';
    view.followId = pilot?.unitId ?? null;
    if (!pilot) {
      view.sight = 0;
      return;
    }
    pilot.frame(dtMs / 1000, alpha);
    view.lookYaw = pilot.lookYaw;
    view.lookPitch = pilot.shownPitch;
    view.sight = pilot.sight ? 1 : 0;
    // The logical camera goes along: sounds are heard from here, and the command view comes back here.
    const { cam } = this.host;
    const w = gridToWorld(pilot.drive.x, pilot.drive.z);
    cam.x = w.x;
    cam.y = w.y;
  }

  /** Bearings for the compass: home, and the nearest enemies in sight. */
  compass(): readonly { bearing: number; color: string; label: string }[] {
    const { pilot, marks } = this;
    marks.length = 0;
    if (!pilot) return marks;
    const { sim, nationId } = this.host;
    const { x, z } = pilot.drive;
    const bearing = (e: Entity) => {
      const half = e.kind === 'structure' ? 0.5 : 0;
      return bearingOf(Math.atan2(e.y / SUBTILES_PER_TILE + e.tileH * half - z, e.x / SUBTILES_PER_TILE + e.tileW * half - x));
    };
    let home: Entity | null = null;
    for (const e of sim.state.entities) {
      if (e.hp <= 0) continue;
      if (!home && e.ownerId === nationId && e.kind === 'structure' && sim.getStructureDef(e)?.role === 'construction') home = e;
      if (marks.length >= COMPASS_ENEMIES || e.kind !== 'unit' || e.transportId !== null || !sim.isHostile(nationId, e.ownerId) || !this.host.sees(e)) continue;
      if (Math.hypot(e.x / SUBTILES_PER_TILE - x, e.y / SUBTILES_PER_TILE - z) <= COMPASS_REACH) marks.push({ bearing: bearing(e), color: '#ff6b5e', label: '' });
    }
    if (home) marks.push({ bearing: bearing(home), color: '#7ef0c1', label: 'BASE' });
    return marks;
  }

  // -------------------------------------------------------------------------
  // Mouse lock
  // -------------------------------------------------------------------------

  private lock(): void {
    const canvas = this.host.canvas();
    // A finger needs no lock, and a locked pointer cannot be captured by the on-screen stick.
    if (window.matchMedia('(pointer: coarse)').matches) return;
    if (!canvas?.requestPointerLock || document.pointerLockElement === canvas) return;
    // Refused without a recent click or key (a wheel step): the next click asks again, and until then
    // the mouse turns the view as it moves.
    void Promise.resolve(canvas.requestPointerLock()).catch(() => undefined);
  }

  private unlock(): void {
    if (typeof document === 'undefined' || !document.pointerLockElement) return;
    this.leavingLock = true;
    document.exitPointerLock();
  }

  /** The browser gave the mouse back. Esc does that without a key event, so it means "out of here". */
  onLockChange(): void {
    if (document.pointerLockElement) return;
    const own = this.leavingLock;
    this.leavingLock = false;
    if (!own && this.pilot && document.hasFocus() && !document.hidden) this.leave();
  }

  // -------------------------------------------------------------------------
  // Input. Each returns true when it was the view's to take.
  // -------------------------------------------------------------------------

  private applyInput(): void {
    const p = this.pilot;
    if (!p) return;
    let ahead = this.stick?.ahead ?? 0;
    let side = this.stick?.side ?? 0;
    for (const k of this.held) {
      ahead += DRIVE_KEYS[k][0];
      side += DRIVE_KEYS[k][1];
    }
    p.ahead = Math.max(-1, Math.min(1, ahead));
    p.side = Math.max(-1, Math.min(1, side));
  }

  /** `letter` = the key's Latin letter, as the hotkeys read it. */
  onKeyDown(ev: KeyboardEvent, letter: string): boolean {
    if (this.opening) {
      this.land();
      return ev.key === 'Escape' || ev.key === ' ';
    }
    const p = this.pilot;
    if (!p) {
      if (ev.key !== 'Escape' || !this.battle?.overGlobe) return false;
      ev.preventDefault();
      this.toggleGlobe();
      return true;
    }
    if (DRIVE_KEYS[ev.code]) {
      this.held.add(ev.code);
      this.applyInput();
    } else if (ev.repeat) return true;
    else if (ev.key === 'Escape') this.leave();
    else if (letter === 'v') this.cycle();
    else if (letter === 'e') this.next();
    else if (letter === 'o') this.toggleGlobe();
    else if (ev.code === 'Space') p.trigger = true;
    // Sound, pause, help and speed work from anywhere; orders to the army wait for the command view.
    else return !['m', 'p', '?', 'F1', 'Pause', '[', ']', 'b', 'Enter', 'c'].includes(letter);
    ev.preventDefault();
    return true;
  }

  onKeyUp(ev: Pick<KeyboardEvent, 'code'>): void {
    this.held.delete(ev.code);
    if (ev.code === 'Space' && this.pilot) this.pilot.trigger = false;
    this.applyInput();
  }

  /** Window blur, a lost lock: nothing stays pressed. */
  letGo(): void {
    this.held.clear();
    this.stick = this.look = null;
    if (this.pilot) this.pilot.trigger = this.pilot.sight = false;
    this.applyInput();
  }

  onMouseDown(ev: MouseEvent): boolean {
    if (this.opening) {
      this.land();
      return true;
    }
    const p = this.pilot;
    if (!p) {
      // A click on the Earth goes back down to the battle.
      if (!this.battle?.overGlobe) return false;
      if (ev.button === 0) this.toggleGlobe();
      return true;
    }
    ev.preventDefault();
    this.lock();
    if (ev.button === 0) p.trigger = true;
    else if (ev.button === 2) p.sight = true;
    return true;
  }

  onMouseUp(ev: MouseEvent): boolean {
    const p = this.pilot;
    if (!p) return false;
    if (ev.button === 0) p.trigger = false;
    else if (ev.button === 2) p.sight = false;
    return true;
  }

  onMouseMove(ev: MouseEvent): boolean {
    const p = this.pilot;
    if (!p) return false;
    const k = MOUSE_TURN * (p.sight ? SIGHT_TURN[p.mode] : 1);
    p.turn(ev.movementX * k, -ev.movementY * k);
    return true;
  }

  /** The wheel at the ends of its zoom carries on into the next view; on a unit it steps between them. */
  onWheel(ev: WheelEvent): boolean {
    const now = performance.now();
    if (this.opening) {
      this.land();
      this.wheelRestUntil = now + WHEEL_REST_MS;
      return true;
    }
    if (!this.battle) return false;
    if (now < this.wheelRestUntil) return this.pilot !== null || ev.deltaY < 0;
    const p = this.pilot;
    if (!p) {
      this.flight = null;
      const { cam } = this.host;
      if (ev.deltaY >= 0 || cam.zoom < NEAREST_ZOOM * 0.995) {
        this.wheel = 0;
        return false;
      }
      this.wheel -= ev.deltaY;
      if (this.wheel < WHEEL_THROUGH) return true;
      this.rest(now);
      const unit = this.nearestSelected();
      if (unit) this.enter(unit);
      else if (!this.hintedRide) {
        this.hintedRide = true;
        this.host.notice('Select one of your units, then keep zooming in to ride with it');
      }
      return true;
    }
    this.wheel = Math.sign(this.wheel) === -Math.sign(ev.deltaY) ? this.wheel - ev.deltaY : -ev.deltaY;
    if (Math.abs(this.wheel) < WHEEL_THROUGH * 0.6) return true;
    const closer = this.wheel > 0;
    this.rest(now);
    if (closer) this.setMode('first');
    else if (p.mode === 'first') this.setMode('third');
    else this.leave();
    return true;
  }

  private rest(now: number): void {
    this.wheel = 0;
    this.wheelRestUntil = now + WHEEL_REST_MS;
  }

  /** How much faster the wheel zooms up here. */
  wheelGain(): number {
    return this.battle && this.host.cam.zoom < HIGH_ZOOM ? 2.2 : 1;
  }

  private nearestSelected(): Entity | null {
    const { cam } = this.host;
    const off = focusOffset(cam);
    const g = worldToGrid(cam.x + off.x, cam.y + off.y);
    let best: Entity | null = null;
    let bestD = Infinity;
    for (const e of this.host.selectedUnits()) {
      const d = Math.hypot(e.x / SUBTILES_PER_TILE - g.x, e.y / SUBTILES_PER_TILE - g.y);
      if (d < bestD) [best, bestD] = [e, d];
    }
    return best;
  }

  // Touch ---------------------------------------------------------------------

  onTouch(ev: TouchEvent): boolean {
    if (this.opening) {
      this.land();
      return true;
    }
    const p = this.pilot;
    if (!p) {
      if (!this.battle?.overGlobe || this.flight) return false;
      // A tap on the Earth goes down; two fingers still zoom.
      if (ev.type !== 'touchend' || ev.touches.length > 0 || !this.look) {
        const t = ev.type === 'touchstart' && ev.touches.length === 1 ? ev.touches[0] : null;
        this.look = t && { id: t.identifier, x: t.clientX, y: t.clientY };
        return false;
      }
      this.look = null;
      this.toggleGlobe();
      return true;
    }
    if (ev.type === 'touchend' || ev.type === 'touchcancel') {
      for (const t of ev.changedTouches) if (t.identifier === this.look?.id) this.look = null;
      return true;
    }
    for (const t of ev.changedTouches) {
      if (ev.type === 'touchstart') this.look ??= { id: t.identifier, x: t.clientX, y: t.clientY };
      else if (t.identifier === this.look?.id) {
        const k = TOUCH_TURN * (p.sight ? SIGHT_TURN[p.mode] : 1);
        p.turn((t.clientX - this.look.x) * k, -(t.clientY - this.look.y) * k);
        this.look.x = t.clientX;
        this.look.y = t.clientY;
      }
    }
    return true;
  }

  /** The on-screen stick, each axis -1..1 (null = let go). */
  setStick(at: { ahead: number; side: number } | null): void {
    this.stick = at;
    this.applyInput();
  }

  setTrigger(on: boolean): void {
    if (this.pilot) this.pilot.trigger = on;
  }

  toggleSight(): void {
    if (this.pilot) this.pilot.sight = !this.pilot.sight;
  }
}
