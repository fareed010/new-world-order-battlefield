/**
 * Where the player looks from: the globe, the command view, over a unit's shoulder or through its eyes.
 * Owns the 3D view, the opening descent, the flights between views, and the mouse, keys, wheel and touch
 * while a unit is being driven. The GameController asks it first with every input and draws what it says.
 */

import { MCV_UNIT_ID, SUBTILES_PER_TILE, type Entity, type LocalCommand, type Simulation } from '@/engine';
import { theatreFor } from '@/config/theatre';
import type { EntityId, PlayerId, TilePos } from '@/shared/types';
import type { BattleView } from '../game3d/BattleView';
import { PX_PER_TILE } from '../game3d/commandCamera';
import { getAudio } from '@/app/audio/engine';
import { lookBy } from '@/lib/lookSettings';
import { bearingOf } from './driveHud';
import { isDroneTeam } from './droneDesk';
import { DronePilot } from './dronePilot';
import { DECK_PAD, PadReader, curve, padNow, type DeckPadAct } from './gamepad';
import { hullLow, sightOf } from './gunHud';
import { HOSTILE, READY } from './hudInk';
import { KeyLessons, type Lesson } from './keyLessons';
import { hasLanded, hasRidden } from './graphics';
import { RideOffer } from './rideOffer';
import { clearRect, focusOffset, gridToWorld, worldToGrid, type Camera } from './iso';
import { CONTROL_GRACE_TICKS, Pilot, turnBetween, type PilotHost, type PilotMode } from './pilot';
import { hasWebGL2 } from '../game3d/webgl';
import { afterLoss, bestRide, frontRide, goodSeat, inTrouble, type RideOption } from './rideChoice';
import { RideRecord, type LastRide } from './lastRide';
import { openLook } from './openLook';
import { SelfDrive, handBack, type Course, type PlaceKind } from './selfDrive';
import { DriveWay } from './driveWay';
import { frameOf } from './fightFrame';
import { CALL_ALL, SQUAD_ORDERS, Squad, type SquadOrder } from './squad';

/** Why there is no such view: switched off by the player, or beyond this browser. */
const without3D = (what: string) => (hasWebGL2() ? `${what} the 3D battlefield (Menu: Graphics)` : 'This browser cannot show the 3D battlefield');

/** The middle of the sea lanes a theatre is fought over. */
function watersMiddle(sim: Simulation): { x: number; y: number } | null {
  const lanes = theatreFor(sim.config)?.lanes;
  if (!lanes?.length) return null;
  const mean = (of: (l: NonNullable<typeof lanes>[number]) => number) => lanes.reduce((sum, l) => sum + of(l), 0) / lanes.length;
  return { x: mean((l) => l.x), y: mean((l) => l.y) };
}

export type ViewKind = 'globe' | 'command' | PilotMode;

/** Zoom limits of the logical camera: the 2D battlefield, and how close the 3D one comes. */
const FLAT_ZOOM = { min: 0.5, max: 2 } as const;
/** World Crisis without the 3D battlefield: how far out it goes, and how it opens, over the water between the two shores. */
const FLAT_THEATRE = { min: 0.2, max: 2, opens: 0.3, phone: 0.22 } as const;
const NEAREST_ZOOM = 3.6;
/** Zoom the battle opens at, and comes back to from orbit or from a unit. */
const BATTLE_ZOOM = { wide: 1.65, phone: 1.2 } as const;
/** Limits of a view that frames a fight, as shares of that, and how long the flight to it takes: at least, and more per tile. */
const FRAME = { min: 0.7, max: 1.15, ms: 420, perTile: 14, most: 1100 } as const;
/** Below this the wheel climbs faster: there is nothing to see on the way up. */
const HIGH_ZOOM = 0.45;

/** Down from orbit: the first battle's flight shows where on Earth it is, the later ones only lead the eye there. */
const DESCENT_MS = { first: 3000, again: 1200 } as const;
const ORBIT_MS = 2600;
const RETURN_MS = 2200;
const REFIT_MS = 320;
/** A finger means what is this near to it, in pixels: half of the 44 that a button has. */
export const FINGER_PX = 22;
/** How much of the theatre may be moved out of the free part of the screen, on its map. */
const THEATRE_MARGIN = 0.12;

/** Wheel travel at the end of the zoom that carries on into the next view, and the pause after each change. */
const WHEEL_THROUGH = 160;
const WHEEL_REST_MS = 420;

/** Pixels a press may wander and still be a click on the Earth. */
const CLICK_SLACK = 5;

/** Radians per pixel of mouse travel at the widest field of view; per pixel of a finger. */
const MOUSE_TURN = 0.0023;
const TOUCH_TURN = 0.0062;
/** The sight magnifies, so the hand must steady with it. */
const SIGHT_TURN = { third: 0.55, first: 0.28 } as const;

/** Radians per second of a stick pushed all the way, and what a target under the crosshair leaves of it. */
const PAD_TURN = { yaw: 2.9, pitch: 1.7 } as const;
const PAD_GRIP = 0.5;

/** Radians per second that a held key, or the on-screen stick, turns a drone by. */
const DRONE_KEY_TURN = 1.9;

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
/** The way that can be driven gets a place of its own from this angle (radians) off the straight line, and stays before the name of the place it leads to. */
const WAY_OFF = 0.35;
const WAY_WEIGHT = 4.5;

/** How long the view stays where the ridden unit fell: while the player chooses what is next, or with nothing to choose. */
export const CHOICE_MS = 6500;
const FALLEN_MS = 3000;
/** A click or key meant for the unit that has just fallen is not a choice. */
const CHOICE_DEAF_MS = 450;
/** After the view was thrown out of a unit, keys and clicks meant for that unit do nothing for this long. */
const DEAF_MS = 1500;
/** Esc pressed twice to get out of a unit opens no menu: the browser keeps the first one, which frees the mouse, to itself. */
const LEFT_MS = 600;
/** Something worth a place on the compass. `far` = also say how far away it is. */
export interface Landmark {
  x: number;
  y: number;
  /** On the compass, and inside a sentence ("drive to ..."). */
  label: string;
  name: string;
  color: string;
  far: boolean;
  /** Which name stays where two would touch, and which one to drive to first: the higher. */
  weight: number;
  kind: PlaceKind;
  /** The event on the map, where it is one. */
  eventId?: number;
  /** The enemy's base while the army is too weak for it. */
  early?: boolean;
}

export interface CompassMark {
  bearing: number;
  color: string;
  label: string;
  /** Distance to name, in tiles. */
  tiles: number | null;
  weight: number;
}

const courseTo = (l: Landmark): Course => ({ x: l.x, y: l.y, label: l.name, kind: l.kind, eventId: l.eventId, early: l.early });

/** A place this far (radians) off the look is not the one meant when the unit is told to drive on by itself. */
const COURSE_ANGLE = 0.6;
/** A driver who calls this share of an attack leads it from then on. */
const LEAD_SHARE = 0.5;
/** Seconds without a look around after which the view turns with the road, and how fast it does. */
const COURSE_LOOK_S = 1.5;
const COURSE_LOOK_RATE = 1.6;
/** Nobody drives this many tiles in a tick: he was flown. Enemies in sight this near are what he turns to. */
const LEAP_TILES = 3;
const FOE_NEAR = 24;

/** The ridden unit counts as under attack for this long after a hit. */
const UNDER_FIRE_S = 5;

/** The Airlift goes back to where the last unit fell for this long. */
const FELL_RECENTLY_MS = 90_000;

/** Keys that give orders to a selection or to the whole army. */
const ARMY_KEYS: ReadonlySet<string> = new Set(['q', 'x', 'h', 't', 'n', 'j', 'k', 'l']);

export interface ViewHost {
  readonly sim: Simulation;
  readonly seatId: PlayerId;
  readonly nationId: PlayerId;
  readonly cam: Camera;
  /** The next press chooses a place for an armed order: it is the match's, wherever the view hangs. */
  aiming(): boolean;
  /** A finger on the map of the theatre: true when it only asks what is there. */
  asksWhat(sx: number, sy: number, reach: number): boolean;
  canvas(): HTMLCanvasElement | null;
  /** Queue a command, silently refused while nothing may be sent. */
  send(cmd: LocalCommand): boolean;
  /** Ticks from now until a command sent now runs. */
  lag(): number;
  /** Queue an order to other units: `spoken` ones are answered and refused aloud, renewals are silent. */
  order(cmd: LocalCommand, spoken: boolean): boolean;
  /** Z: open the build cards for the number keys, or go to the next tab. */
  stepBuild(): void;
  /** B: put up the building the base needs next, from the seat. */
  buildNext(): void;
  /** The build cards are up. */
  building(): boolean;
  /** A gamepad's button on the build cards. */
  padBuild(act: DeckPadAct): void;
  /** A gamepad over the battlefield, before each picture: it points with the middle of the screen. */
  padCommand(pad: PadReader, dt: number): void;
  /** The menu of the battle is open. */
  menuUp(): boolean;
  /** A gamepad's Start: ends a pause, else opens or shuts the menu. */
  pressStart(): void;
  /** The whole map can be shown; false says aloud why not. */
  mapReady(): boolean;
  /** Close them; false when they were not open. */
  closeBuild(): boolean;
  /** Queue RELEASE_UNIT, also while the match is paused. */
  release(unitId: EntityId): void;
  /** The own base, a base under attack, and what is known of the enemy's. */
  landmarks(): readonly Landmark[];
  /** Somewhere worth a drive while the enemy base is too strong and nothing else is on: a neutral building, or a look-out. */
  outing(): Course | null;
  /** How an event on the map ended, in a sentence. */
  ended(eventId: number): string;
  /** The key that drives on by itself, or null on a touch screen. */
  driveKey(): string | null;
  /** Where the latest attack or event is, or null. */
  alertPlace(): Course | null;
  /** Where the own base is under attack right now, or null. */
  baseAttack(): Course | null;
  /** An alert about something worse than the fight of unit `of` is up. */
  graver(of: Entity): boolean;
  sees(e: Readonly<Entity>): boolean;
  selectedUnits(): Entity[];
  /** Every own unit this seat may drive, in id order. */
  driveable(): Entity[];
  /** Those, or for a seat that commands none (a chair of the cabinet) the own ships and aircraft to look on from. */
  ridable(): Entity[];
  /** Who commands this unit, where that is not this seat ("the Navy chair"); null = it is the player's own to drive. */
  commander(e: Readonly<Entity>): string | null;
  /** Rides along with an own strike in the air; false = there is none, or `commands` and this seat's units are its first ride. */
  rideStrike(commands: boolean): boolean;
  /** The one-tap ATTACK under way: its units, and where its front is (tiles). */
  attackers(): { units: Entity[]; front: { x: number; y: number } } | null;
  /** No attack or defence is under way or was a moment ago. */
  quiet(): boolean;
  /** What the selection does on the spot: an MCV becomes a base, a transport sets down who is aboard. */
  deploy(): void;
  unload(): void;
  /** Fly the ridden unit to the front, or to `near` when given. */
  airlift(unitId: EntityId, near: TilePos | null): void;
  /** The unit the Airlift can take back to where the last one fell, or null. */
  flightBack(): Entity | null;
  select(id: EntityId): void;
  centerOnTile(x: number, y: number): void;
  centerOnHome(): void;
  /** Where an event is on the canvas, CSS pixels. */
  canvasPoint(ev: { clientX: number; clientY: number }): { x: number; y: number };
  notice(text: string): void;
  changed(): void;
  reducedMotion(): boolean;
}

export interface Whereabouts {
  readonly zoom: number;
  readonly ride: { readonly unitId: EntityId; readonly mode: PilotMode; readonly yaw: number; readonly pitch: number } | null;
}

interface Flight {
  from: number;
  to: number;
  startMs: number;
  ms: number;
  /** Ground point to come down on (null = the own base). */
  over: { x: number; y: number } | null;
  /** Ground point it leaves from, to drift from there to `over` as the view widens. */
  start?: { x: number; y: number };
  /** From one place over the battlefield to another, evenly. */
  level?: boolean;
  /** The map of the theatre fills the free part of the screen again. */
  fit?: boolean;
  /** Up to the globe, or to the map of the theatre. */
  up?: boolean;
  opening: boolean;
}

export class ViewControl {
  battle: BattleView | null = null;
  pilot: Pilot<BattleView['aim']> | null = null;
  /** The drones of the ridden team; null on every other unit. */
  sortie: DronePilot | null = null;
  private sortieSaid = '';
  private flight: Flight | null = null;
  private readonly held = new Set<string>();
  private stick: { ahead: number; side: number } | null = null;
  private readonly pad = new PadReader();
  /** The last input came from a gamepad. */
  onPad = false;
  /** Told of already: the shot, hit, kill and blow last felt or heard. */
  private readonly told = { fired: 0, hit: 0, kill: 0, blow: 0, low: false };
  private wheel = 0;
  private wheelRestUntil = 0;
  private hintedRide = false;
  private look: { id: number; x: number; y: number; from?: { x: number; y: number } } | null = null;
  /** A press on the Earth: a click flies there, a drag turns it. */
  private grip: { x: number; y: number; dragged: boolean } | null = null;
  private leavingLock = false;
  /** When and where the last ridden unit fell. */
  private fellAt: { ms: number; tile: TilePos } = { ms: -Infinity, tile: { x: 0, y: 0 } };
  private opened = false;
  private firstLanding = false;
  private readonly marks: CompassMark[] = [];
  private readonly pilotHost: PilotHost;
  private releasedTick = -Infinity;
  /** When the battle was paused; null = it runs. */
  private heldMs: number | null = null;
  /** The ridden unit was lost: where to go next, the first one by itself when the time is up. */
  fallen: { fromMs: number; untilMs: number; options: readonly RideOption[]; last: LastRide } | null = null;
  private record: RideRecord | null = null;
  readonly squad: Squad;
  private readonly selfDrive: SelfDrive;
  private readonly driveWay: DriveWay;
  private lookedMs = 0;
  /** The whole map in place of the surroundings (with radar). */
  wholeMap = false;
  private helped: { tick: number; unit: Entity | null } = { tick: -1, unit: null };
  readonly lessons = new KeyLessons();
  private offered: EntityId | null = null;
  private readonly offer = new RideOffer();
  private offerNow: { tick: number; unit: Entity | null } = { tick: -1, unit: null };
  private deafUntil = -Infinity;
  private leftMs = -Infinity;
  private suspended = false;
  private unsettled = false;
  /** Units already ridden in this round of E. */
  private readonly ridden = new Set<EntityId>();
  private upNext: { tick: number; from: EntityId; unit: Entity | null } | null = null;

  constructor(private readonly host: ViewHost) {
    this.squad = new Squad({ sim: host.sim, driveable: () => host.driveable(), order: (cmd, spoken) => host.order(cmd, spoken), sees: (e) => host.sees(e) });
    this.driveWay = new DriveWay(host.sim, (id) => {
      const e = host.sim.getEntity(id);
      return !!e && host.sees(e);
    });
    this.selfDrive = new SelfDrive({
      sim: host.sim,
      nationId: host.nationId,
      squad: this.squad,
      lag: () => host.lag(),
      order: (cmd, spoken) => host.order(cmd, spoken),
      home: () => {
        const base = host.landmarks().find((l) => l.kind === 'home');
        return base ? courseTo(base) : null;
      },
      ended: (id) => host.ended(id),
      notice: (text) => host.notice(text),
      changed: () => host.changed(),
      sees: (e) => host.sees(e),
    });
    this.pilotHost = {
      sim: host.sim,
      seatId: host.seatId,
      nationId: host.nationId,
      send: (cmd) => host.send(cmd),
      lag: () => host.lag(),
      sees: (e) => host.sees(e),
      release: (id) => this.release(id),
    };
  }

  private release(id: EntityId): void {
    this.releasedTick = this.host.sim.tick;
    this.host.release(id);
  }

  /** The ridden unit drives there by itself; steering takes the wheel back. */
  get course(): Course | null {
    return this.selfDrive.course;
  }

  get kind(): ViewKind {
    // A short way in ends before anybody could look round up there: the HUD is the base's from the start.
    const passing = this.opening && !this.arriving && !this.crisisOn;
    return this.pilot?.mode ?? (this.battle?.overGlobe && !passing ? 'globe' : 'command');
  }

  /** Where the camera is or is on its way to: what a press on a view, or its key, goes by. The last press counts. */
  get bound(): ViewKind {
    if (this.pilot || !this.flight || this.opening) return this.kind;
    return this.flight.up ? 'globe' : 'command';
  }

  /** World Crisis is run from a map of the whole theatre: it takes the globe's place, and orders are given from it. */
  get warMap(): boolean {
    return this.host.sim.config.theatre !== undefined && this.pilot === null && !!this.battle?.overGlobe;
  }

  /** The battle is paused or goes on: the time to choose after a loss, and to fly back there, stands still with it. */
  hold(on: boolean): void {
    if (on) {
      this.heldMs ??= performance.now();
      return;
    }
    if (this.heldMs === null) return;
    const ms = performance.now() - this.heldMs;
    this.heldMs = null;
    this.fellAt.ms += ms;
    if (!this.fallen) return;
    this.fallen.fromMs += ms;
    this.fallen.untilMs += ms;
  }

  /** What is left of the time to choose, ms. */
  get choiceMs(): number {
    return this.fallen ? this.fallen.untilMs - (this.heldMs ?? performance.now()) : 0;
  }

  /** The opening descent is running. */
  get opening(): boolean {
    return this.flight?.opening === true;
  }

  /** The opening descent of the player's first battle is running: the HUD waits for the landing. */
  get arriving(): boolean {
    return this.opening && this.firstLanding;
  }

  /** The battlefield under the pointer can be pointed at: the camera hangs over it and has arrived there. */
  get commanding(): boolean {
    return !this.pilot && !this.opening && !this.battle?.overGlobe && !this.battle?.flying;
  }

  /** The ridden unit has just been lost; the view is still where it fell. */
  get mourning(): boolean {
    return this.fallen !== null;
  }

  /**
   * A dialog is up (leave, lost connection, defeat, controls): nothing stays pressed and the mouse is free,
   * while the view stays on its unit. The next click on the battlefield takes the mouse again.
   */
  suspend(on: boolean): void {
    if (this.suspended === on) return;
    this.suspended = on;
    this.unsettled = !on;
    if (!on) return;
    this.letGo();
    this.unlock();
  }

  mount(battle: BattleView): void {
    this.battle = battle;
    this.host.cam.projection = battle;
  }

  /** How the player sees the battle now, for a 3D view that has to be built anew. */
  whereabouts(): Whereabouts {
    const p = this.pilot;
    return { zoom: this.flight?.to ?? this.host.cam.zoom, ride: p && { unitId: p.unitId, mode: p.mode, yaw: p.lookYaw, pitch: p.lookPitch } };
  }

  /** Back to where the player was before the 3D view had to be built anew. */
  resume({ zoom, ride }: Whereabouts): void {
    this.skipOpening();
    this.host.cam.zoom = this.clampZoom(zoom);
    const unit = ride && this.host.sim.getEntity(ride.unitId);
    if (unit && unit.hp > 0) {
      this.enter(unit, ride.mode);
      if (this.pilot) [this.pilot.lookYaw, this.pilot.lookPitch] = [ride.yaw, ride.pitch];
    }
    this.battle?.snap();
    this.host.changed();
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
    const { viewW, viewH } = this.host.cam;
    const free = clearRect(this.host.cam);
    const { min, max } = this.battle ? { min: (this.crisisOn && this.battle.theatreZoom({ w: free.x1 - free.x0, h: free.y1 - free.y0 }, viewH)) || this.battle.globeZoom(viewW, viewH), max: NEAREST_ZOOM } : this.crisisOn ? FLAT_THEATRE : FLAT_ZOOM;
    return Math.min(max, Math.max(min, zoom));
  }

  /** The first picture of a World Crisis without the 3D battlefield: both shores. False where the base comes first. */
  openFlat(): boolean {
    const { cam, sim } = this.host;
    if (this.battle || !this.crisisOn) return false;
    cam.zoom = cam.viewW < 640 ? FLAT_THEATRE.phone : FLAT_THEATRE.opens;
    this.goOver(watersMiddle(sim));
    return true;
  }

  /** The battle's first picture: down from orbit to the base. `there`: the player has the HUD already, and is not taken away from the ground. */
  open(nowMs: number, there = false): void {
    if (this.opened || !this.battle) return;
    this.opened = true;
    const { cam } = this.host;
    // World Crisis opens on the map of the whole theatre: who stands where comes before any one base.
    const to = this.crisisOn ? this.theatreOpens : this.battleZoom;
    const over = this.crisisOn ? this.theatreMiddleAt(to) : there ? this.middle() : null;
    if (there || this.host.reducedMotion()) {
      cam.zoom = to;
      this.goOver(over);
      this.battle.snap();
      return;
    }
    cam.zoom = this.battle.globeZoom(cam.viewW, cam.viewH);
    this.firstLanding = !hasLanded.get();
    if (this.firstLanding) hasLanded.set(true);
    this.flight = { from: cam.zoom, to, startMs: nowMs, ms: this.firstLanding ? DESCENT_MS.first : DESCENT_MS.again, over, opening: true };
    this.goOver(over);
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
    if (!this.battle) return this.host.notice(without3D('The globe needs'));
    this.leave();
    const up = this.bound !== 'globe';
    const wide = this.crisisOn ? this.theatreOpens : this.clampZoom(0);
    const over = this.crisisOn ? this.theatreMiddleAt(wide) : this.middle();
    if (up) this.cameFrom = this.crisisOn ? (this.flight?.over ?? this.middle()) : null;
    if (!up) this.returnTo(this.cameFrom);
    else if (this.host.reducedMotion()) {
      cam.zoom = wide;
      this.goOver(over);
    } else this.flight = { from: cam.zoom, to: wide, startMs: performance.now(), ms: ORBIT_MS, over, start: this.crisisOn ? this.middle() : undefined, up: true, opening: false };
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
    if (!f.start || !f.over) return this.goOver(f.over);
    const wide = f.level ? k : (1 / this.host.cam.zoom - 1 / f.from) / (1 / f.to - 1 / f.from);
    this.host.centerOnTile(f.start.x + (f.over.x - f.start.x) * wide, f.start.y + (f.over.y - f.start.y) * wide);
  }

  // -------------------------------------------------------------------------
  // On a unit
  // -------------------------------------------------------------------------

  /** Take the player to a unit. Looking on is free; driving needs the seat's right to command it. */
  enter(unit: Entity, mode: PilotMode = 'third'): void {
    if (!this.battle) return this.host.notice(without3D('Third and first person need'));
    if (this.pilot?.unitId === unit.id) return this.setMode(mode);
    const was = this.pilot;
    this.sortie?.release();
    was?.release();
    this.land();
    this.fallen = null;
    this.selfDrive.forget();
    this.pilot = new Pilot(this.pilotHost, this.battle, unit, mode, this.battle.aim);
    this.sortie = isDroneTeam(this.host.sim, unit) && this.host.commander(unit) === null ? new DronePilot(this.pilotHost, this.battle, unit.id) : null;
    this.record = new RideRecord(this.host.sim, unit.id, (e) => this.host.sees(e));
    this.told.low = hullLow(unit);
    if (was) this.pilot.lookPitch = was.lookPitch;
    if (was) this.squad.handOver(was.unitId, unit.id);
    else {
      this.ridden.clear();
      this.host.closeBuild();
    }
    if (!hasRidden.get()) hasRidden.set(true);
    // The first look goes to where something is up, not to wherever the unit was parked.
    const { x, z } = this.pilot.drive;
    const foe = this.nearestFoe(x, z);
    const place = foe || was ? null : this.firstLook(unit);
    // Not across the brook, but along the way that leads over it.
    const up = foe ?? (place && (this.wayTo(unit, place, true) ?? place));
    this.pilot.lookYaw = openLook(this.host.sim.state, x, z, up ? Math.atan2(up.y - z, up.x - x) : this.pilot.lookYaw, up ? Math.hypot(up.x - x, up.y - z) : Infinity);
    this.pilot.lookOut();
    this.ridden.add(unit.id);
    this.host.select(unit.id);
    // A key still down belongs to the unit just left: it must be pressed again to steer this one.
    this.held.clear();
    this.applyInput();
    if (!this.suspended) this.lock();
    this.host.changed();
  }

  /** The next point of the way to a place for a ground unit, where that is not simply straight ahead. */
  private wayTo(unit: Entity, to: { x: number; y: number }, whole = false): { x: number; y: number } | null {
    const at = { x: unit.x / SUBTILES_PER_TILE, y: unit.y / SUBTILES_PER_TILE };
    const by = this.driveWay.next(unit, at, to, this.host.sim.tick, whole);
    if (!by) return null;
    const off = turnBetween(Math.atan2(to.y - at.y, to.x - at.x), Math.atan2(by.y - at.y, by.x - at.x));
    return Math.abs(off) >= WAY_OFF ? by : null;
  }

  /** Where something is up: for a unit of an attack its target, unless there is a fight close by. */
  private firstLook(unit: Entity): { x: number; y: number } | null {
    const to = this.goal();
    if (!to || to.kind === 'enemy' || !this.host.attackers()?.units.includes(unit)) return to;
    const away = (l: Landmark) => Math.hypot(l.x - unit.x / SUBTILES_PER_TILE, l.y - unit.y / SUBTILES_PER_TILE);
    if (to.kind === 'fight' && away(to) < FOE_NEAR) return to;
    return this.host.landmarks().filter((l) => l.kind === 'enemy').sort((a, b) => away(a) - away(b))[0] ?? to;
  }

  /** Over the globe, or on the way there or back. */
  get away(): boolean {
    return this.flight !== null || !!this.battle?.overGlobe;
  }

  /** Down (or back) to the command view over a place on the map (null = the own base). */
  toCommand(at: Flight['over']): void {
    this.leave();
    if (this.away) this.returnTo(at);
    else this.goOver(at);
    this.host.changed();
  }

  /** Where the command view stands over such a fight; null while it is elsewhere, or with no fight. */
  fightView(fight: readonly { x: number; y: number }[]): { x: number; y: number; zoom: number } | null {
    if (!this.battle || this.away || this.pilot || fight.length < 2) return null;
    return frameOf(fight, this.host.cam, { min: this.battleZoom * FRAME.min, max: this.battleZoom * FRAME.max });
  }

  /** Over a whole fight, as near as it fits. */
  frameFight(fight: readonly { x: number; y: number }[]): void {
    const { cam } = this.host;
    if (!this.battle || this.away || this.pilot) {
      const { x, y } = frameOf(fight, cam, { min: 1, max: 1 });
      return this.toCommand({ x, y });
    }
    const { x, y, zoom } = frameOf(fight, cam, { min: this.battleZoom * FRAME.min, max: this.battleZoom * FRAME.max });
    const start = this.middle();
    const far = Math.hypot(x - start.x, y - start.y);
    this.flight = { from: cam.zoom, to: zoom, startMs: performance.now(), ms: Math.min(FRAME.most, FRAME.ms + far * FRAME.perTile), over: { x, y }, start, level: true, opening: false };
    if (this.host.reducedMotion()) this.land();
    this.host.changed();
  }

  private get crisisOn(): boolean {
    return this.host.sim.config.theatre !== undefined;
  }
  /** How near the map of the theatre comes up: all of it in what the panels leave clear. */
  private get theatreOpens(): number {
    return this.clampZoom(0);
  }
  /** The ground in mid-screen when the theatre stands in the middle of what no panel covers. North is up there. */
  private theatreMiddleAt(zoom: number): { x: number; y: number } {
    const { cam, sim } = this.host;
    const free = clearRect(cam);
    const px = PX_PER_TILE * zoom;
    return { x: sim.state.width / 2 - ((free.x0 + free.x1 - cam.viewW) / 2) / px, y: sim.state.height / 2 - ((free.y0 + free.y1 - cam.viewH) / 2) / px };
  }
  /** Where the command view stood before the map of the theatre came up. */
  private cameFrom: Flight['over'] = null;

  private returnTo(over: Flight['over']): void {
    const { cam } = this.host;
    if (this.host.reducedMotion()) {
      this.flight = null;
      cam.zoom = this.battleZoom;
      this.goOver(over);
    } else this.flight = { from: cam.zoom, to: this.battleZoom, startMs: performance.now(), ms: RETURN_MS, over, opening: false };
  }

  /** The end of the match, first picture: the command view over the deciding place, wherever the player was. */
  standOver(at: { x: number; y: number }): void {
    this.leave();
    this.flight = null;
    this.host.cam.zoom = this.battleZoom;
    this.host.centerOnTile(at.x, at.y);
  }

  /** Up from there until the Earth is round and the country of the battle still large. */
  riseOverCountry(from: { x: number; y: number }, ms: number, home: { x: number; y: number } | null): void {
    if (!this.battle) return;
    const { cam, sim } = this.host;
    const over = home ?? { x: sim.state.width / 2, y: sim.state.height / 2 };
    this.flight = { from: cam.zoom, to: this.battle.roundZoom(cam.viewW, cam.viewH), startMs: performance.now(), ms, over, start: from, up: true, opening: false };
    this.host.changed();
  }

  setMode(mode: PilotMode): void {
    if (this.sortie?.away) return;
    this.pilot?.setMode(mode);
    this.host.changed();
  }

  /** Back to the command view, over where the unit is. */
  leave(): void {
    const p = this.pilot;
    if (!p) return;
    this.sortie?.release();
    this.sortie = null;
    if (this.battle) this.battle.view.fpv = this.battle.view.orbit = null;
    p.release();
    this.squad.dismiss();
    this.leads = false;
    this.host.closeBuild();
    this.pilot = null;
    this.leftMs = performance.now();
    this.fallen = null;
    this.selfDrive.forget();
    this.held.clear();
    this.stick = this.look = null;
    this.wheel = 0;
    const { cam } = this.host;
    cam.zoom = this.clampZoom(this.battleZoom * 1.2);
    this.host.centerOnTile(p.drive.x, p.drive.z);
    this.unlock();
    this.host.changed();
  }

  /** The player got out of a unit, or was thrown out of it, a moment ago. */
  get justLeft(): boolean {
    const now = performance.now();
    return now - this.leftMs < LEFT_MS || now < this.deafUntil;
  }

  /** Whose unit the player sits in now. */
  private sayRide(unit: Entity): void {
    const by = this.host.commander(unit);
    this.host.notice(by ? `You look on from the ${this.pilot?.name}: ${by} commands it` : `You now have the ${this.pilot?.name}`);
  }

  /** V: onto a unit, then between over its shoulder and through its eyes. Esc leaves it. */
  cycle(): void {
    if (!this.pilot) this.ride('third');
    else this.setMode(this.pilot.mode === 'third' ? 'first' : 'third');
  }

  /** Straight to a view on a unit: the ridden one, the best of the selected ones, else the best near the view. */
  ride(mode: PilotMode): void {
    if (this.pilot) return this.setMode(mode);
    if (this.host.sim.state.phase === 'finished') return;
    if (!this.battle) return this.host.notice(without3D('Third and first person need'));
    const { x, y } = this.middle();
    const picked = this.host.selectedUnits();
    const commands = this.host.driveable().length > 0;
    if ((!commands || !picked.length) && this.host.rideStrike(commands)) return;
    // One unit is a choice; of several the best seat is taken.
    const unit = (picked.length > 1 ? this.seatNear(picked, x, y) : this.bestRide(picked, x, y)) ?? this.firstRide() ?? this.seat(x, y);
    if (!unit) return this.host.notice(commands ? 'No unit to ride yet: train one first' : 'No ship or aircraft of your side to look on from');
    this.enter(unit, mode);
    if (!commands) this.sayRide(unit);
  }

  /** Moves the view over the Earth by pixels; false where the battlefield's own panning applies. */
  panGlobe(dx: number, dy: number): boolean {
    // Whoever moves the view himself on the way to a fight has it at once.
    if ((dx || dy) && this.flight?.level) this.flight = null;
    if (!this.battle?.overGlobe) return false;
    if (this.flight) return true;
    const { cam, sim } = this.host;
    const { x, y } = this.middle();
    const px = PX_PER_TILE * cam.zoom * this.battle.swell;
    // A map of the whole Earth goes round (clampCamera).
    const east = x + dx / px;
    this.host.centerOnTile(this.battle.tilesAround ? east : Math.min(sim.state.width, Math.max(0, east)), Math.min(sim.state.height, Math.max(0, y + dy / px)));
    this.keepTheatre();
    return true;
  }

  /** How many tiles a finger reaches on the map of the theatre; 0 on the battlefield, where a tile is large. */
  get fingerTiles(): number {
    return this.warMap ? FINGER_PX / (PX_PER_TILE * this.host.cam.zoom * (this.battle?.swell ?? 1)) : 0;
  }

  /** The map of the theatre never slides under the panels: moved or zoomed, the theatre fills what they leave clear, but for a margin. */
  keepTheatre(): void {
    if (!this.warMap || this.flight) return;
    const { cam, sim } = this.host;
    const { width, height } = sim.state;
    const free = clearRect(cam);
    const px = PX_PER_TILE * cam.zoom;
    const { x, y } = this.middle();
    const fit = this.theatreMiddleAt(cam.zoom);
    const roomX = Math.max(0, width - (free.x1 - free.x0) / px) / 2 + THEATRE_MARGIN * width;
    const roomY = Math.max(0, height - (free.y1 - free.y0) / px) / 2 + THEATRE_MARGIN * height;
    const at = { x: Math.min(fit.x + roomX, Math.max(fit.x - roomX, x)), y: Math.min(fit.y + roomY, Math.max(fit.y - roomY, y)) };
    if (at.x !== x || at.y !== y) this.host.centerOnTile(at.x, at.y);
  }

  /** The panels cover another part of the screen: a map of the theatre that filled the free part fills it again. `before` was the zoom that did. */
  refitTheatre(before: number): void {
    if (!this.warMap || (this.flight && !this.flight.fit)) return;
    const { cam } = this.host;
    const stood = this.flight?.to ?? cam.zoom;
    const to = this.theatreOpens;
    if (stood > before * 1.02) return this.keepTheatre();
    this.flight = { from: cam.zoom, to, startMs: performance.now(), ms: REFIT_MS, over: this.theatreMiddleAt(to), start: this.middle(), level: true, fit: true, up: true, opening: false };
    if (this.host.reducedMotion()) this.land();
  }

  /** Down to the place on the battlefield under a point of the canvas, or home from anywhere else. */
  private diveAt(at: { clientX: number; clientY: number }, reach?: number): void {
    const p = this.host.canvasPoint(at);
    this.returnTo(this.battle?.placeOnGlobe(p.x, p.y, reach) ?? null);
    this.host.changed();
  }

  private middle(): { x: number; y: number } {
    const { cam } = this.host;
    const off = focusOffset(cam);
    return worldToGrid(cam.x + off.x, cam.y + off.y);
  }

  private bestRide(units: readonly Entity[], x: number, y: number): Entity | null {
    return bestRide(this.host.sim, units, x, y);
  }

  /** Where E goes from here: the best ride nearby not yet taken in this round (null = there is no other). */
  nextUnit(): Entity | null {
    const { sim } = this.host;
    const p = this.pilot;
    if (!p) return null;
    if (this.upNext?.tick === sim.tick && this.upNext.from === p.unitId) return this.upNext.unit;
    const others = this.host.ridable().filter((e) => e.id !== p.unitId);
    let fresh = others.filter((e) => !this.ridden.has(e.id));
    const armed = (e: Entity) => !!sim.getUnitDef(e)?.weapon;
    // The round is over once every armed unit had its turn: start again rather than offer a harvester.
    if (!fresh.some(armed) && others.some(armed)) {
      this.ridden.clear();
      this.ridden.add(p.unitId);
      fresh = others;
    }
    const unit = this.bestRide(fresh, p.drive.x, p.drive.z);
    this.upNext = { tick: sim.tick, from: p.unitId, unit };
    return unit;
  }

  /** E: the next unit; with Shift, the nearest one of the next type. */
  next(otherType = false): void {
    const to = otherType ? this.nextType() : this.nextUnit();
    if (!to) return this.host.notice(otherType ? 'No other kind of unit to drive' : 'No other unit to drive');
    this.enter(to, this.pilot?.mode ?? 'third');
  }

  /** The nearest unit of the type after the ridden one's, armed types first, in a fixed order. */
  private nextType(): Entity | null {
    const { sim } = this.host;
    const p = this.pilot;
    if (!p?.unit) return null;
    const units = this.host.ridable();
    const rank = (typeId: string) => {
      const def = units.find((e) => e.typeId === typeId);
      return def && sim.getUnitDef(def)?.weapon ? 0 : 1;
    };
    const types = [...new Set(units.map((e) => e.typeId))].sort((a, b) => rank(a) - rank(b) || (a < b ? -1 : 1));
    const at = types.indexOf(p.unit.typeId);
    const type = types[(at + 1) % types.length];
    return type === p.unit.typeId ? null : this.bestRide(units.filter((e) => e.typeId === type), p.drive.x, p.drive.z);
  }

  /** The unit a player who has never ridden one is asked to take, from the command view and only now and then (RideOffer); null = nothing to ask. */
  firstRide(): Entity | null {
    const { sim } = this.host;
    if (!this.battle || !this.commanding || hasRidden.get() || sim.state.phase !== 'running' || this.offer.over(sim.tick)) return null;
    if (this.offerNow.tick !== sim.tick) {
      const unit = this.unitToOffer();
      this.offerNow = { tick: sim.tick, unit: unit && this.offer.up(sim.tick, goodSeat(sim, unit), this.host.quiet()) ? unit : null };
    }
    return this.offerNow.unit;
  }

  private unitToOffer(): Entity | null {
    const { sim } = this.host;
    const units = this.host.driveable().filter((e) => sim.getUnitDef(e)?.weapon);
    if (!units.length) return null;
    const same = units.find((e) => e.id === this.offered);
    if (same && goodSeat(sim, same)) return same;
    const { x, y } = this.middle();
    const best = this.seat(x, y);
    // Offered while there was nothing better, the soldier and the scout car give way to the first whole tank.
    const unit = same && !(best && goodSeat(sim, best)) ? same : best;
    this.offered = unit?.id ?? null;
    return unit;
  }

  /** The best seat in the army that is attacking: a sound tank near its front. */
  private attackRide(): Entity | null {
    const army = this.host.attackers();
    return army && frontRide(this.host.sim, army.units, army.front);
  }

  /** With nothing selected: a whole tank of the attack, else one near its front or near the view, before anything lesser. */
  private seat(x: number, y: number): Entity | null {
    const { sim } = this.host;
    const front = this.attackRide();
    if (front && goodSeat(sim, front)) return front;
    const at = this.host.attackers()?.front ?? { x, y };
    const near = this.seatNear(this.host.ridable(), at.x, at.y);
    return front && !(near && goodSeat(sim, near)) ? front : near;
  }

  /** Without an attack: a sound tank near this place, a soldier only where nothing armed has wheels or tracks. */
  private seatNear(units: readonly Entity[], x: number, y: number): Entity | null {
    return frontRide(this.host.sim, units, { x, y }) ?? this.bestRide(units, x, y);
  }

  /** False when nothing is offered now. */
  takeFirstRide(): boolean {
    const unit = this.firstRide();
    if (unit) this.enter(unit);
    return !!unit;
  }

  /** Another own armed unit under fire (null = none, it is this one, or a graver alert is up: G answers what is shown). */
  trouble(): Entity | null {
    const { sim } = this.host;
    const p = this.pilot;
    if (!p) return null;
    if (this.helped.tick !== sim.tick) this.helped = { tick: sim.tick, unit: inTrouble(sim, this.host.driveable().filter((e) => e.id !== p.unitId), p.drive.x, p.drive.z) };
    return this.helped.unit && !this.host.graver(this.helped.unit) ? this.helped.unit : null;
  }

  /** G: into the unit under fire that needs it most, else over to the latest attack. */
  help(): void {
    if (this.sortie?.away) {
      const at = this.host.baseAttack() ?? this.host.alertPlace();
      return at ? this.toCommand(at) : this.host.notice('No attack to go to right now');
    }
    const to = this.trouble();
    if (to) {
      this.enter(to, this.pilot?.mode ?? 'third');
      return this.host.notice(`You now have the ${this.pilot?.name}`);
    }
    const at = this.host.alertPlace();
    if (!at) return this.host.notice(this.underFire() ? 'You are the one under attack: no other unit needs you' : 'No other attack or event to go to right now');
    if (this.pilot) this.driveTo(at);
    else this.toCommand(at);
  }

  /** The ridden unit was hit a moment ago. */
  private underFire(): boolean {
    const { sim } = this.host;
    const u = this.pilot?.unit;
    return !!u && u.lastHitTick > 0 && sim.tick - u.lastHitTick <= UNDER_FIRE_S * sim.config.tickRateHz;
  }

  /** The place R drives to from here: the one the player looks at, else the weightiest. */
  courseAhead(): Course | null {
    const p = this.pilot;
    if (!p?.unit) return null;
    if (this.selfDrive.wayBack) return this.selfDrive.wayBack;
    let best: Landmark | null = null;
    let least = COURSE_ANGLE;
    for (const l of this.host.landmarks()) {
      const off = Math.abs(turnBetween(p.lookYaw, Math.atan2(l.y - p.drive.z, l.x - p.drive.x)));
      if (off < least && !this.tooStrong(l)) [best, least] = [l, off];
    }
    const to = best ?? this.goal();
    if (to && !this.tooStrong(to)) return courseTo(to);
    return this.host.outing() ?? (to && { ...courseTo(to), early: true });
  }

  /** The enemy's base, and no army for it yet; who leads an attack from his seat has one. */
  private tooStrong(l: Landmark): boolean {
    return !!l.early && !(this.leads && this.squad.ids.size > 0);
  }

  /** The player called an attack to follow him: it is his to lead. */
  leads = false;

  /** What is most worth going to: an attack on the own side, else whatever is nearest; an enemy that is too strong comes last. */
  private goal(): Landmark | null {
    const p = this.pilot;
    if (!p) return null;
    let best: Landmark | null = null;
    let least = Infinity;
    for (const l of this.host.landmarks()) {
      if (l.kind === 'home') continue;
      const d = l.kind === 'fight' ? 0 : Math.hypot(l.x - p.drive.x, l.y - p.drive.z) + (this.tooStrong(l) ? 1000 : 0);
      if (d < least) [best, least] = [l, d];
    }
    return best;
  }

  /** R: the unit drives on by itself, or the player takes the wheel back. */
  toggleCourse(): void {
    if (this.course && this.pilot) {
      this.selfDrive.stop(this.pilot);
      this.learn('course');
      return this.host.notice(handBack(this.host.sim, this.pilot.unit));
    }
    const to = this.courseAhead();
    if (to) {
      this.driveTo(to);
      this.learn('course');
    } else this.host.notice('Nowhere known to go to yet');
  }

  /** Send the ridden unit to a place and stay in it: look round, shoot and build on the way. */
  driveTo(at: Course): void {
    const p = this.pilot;
    if (!p?.unit || this.fallen || this.suspended) return;
    if (!this.selfDrive.start(p, at)) return;
    this.lookedMs = 0;
    this.host.changed();
  }

  /** An order to the units around the ridden one. */
  command(order: SquadOrder): void {
    const p = this.pilot;
    if (!p?.unit || this.fallen || this.suspended) return;
    const target = p.sighted.entity ?? p.lead.entity;
    const attack = order === 'follow' ? (this.host.attackers()?.units ?? []).filter((e) => e.id !== p.unitId) : [];
    // Told to follow once more, or with nobody near: the idle army comes too, wherever it stands.
    if (order === 'follow' && (this.squad.order === 'follow' || !this.squad.members(p.drive).length)) {
      const more = this.squad.away(p.drive).length;
      const all = more ? this.squad.call(p.drive, Infinity, CALL_ALL) : 0;
      if (all) {
        this.host.notice(`${Math.min(more, all)} more ${more === 1 ? 'unit is' : 'units are'} coming to you: ${all} in your squad`);
        return this.host.changed();
      }
    }
    const n = this.squad.give(order, p.drive, order === 'attack' ? target : null, p.drive.aim);
    if (!n) return this.host.notice(this.squad.members(p.drive).length ? 'Your squad cannot do that now' : 'No armed units near you to order');
    const joined = attack.filter((e) => this.squad.ids.has(e.id)).length;
    if (joined > 0 && joined >= attack.length * LEAD_SHARE) {
      this.squad.enlist(attack, p.drive);
      this.leads = true;
      const key = this.host.driveKey();
      this.host.notice(`The army follows you: ${key ? `${key} takes it to the enemy` : 'lead it to the enemy'}`);
      return this.host.changed();
    }
    const who = n === 1 ? '1 unit' : `${n} units`;
    const { sim } = this.host;
    const name = target && ((target.kind === 'structure' ? sim.getStructureDef(target)?.name : sim.getUnitDef(target)?.name) ?? 'target');
    this.host.notice(order === 'follow' ? `${who} following you` : order === 'hold' ? `${who} holding here` : name ? `${who} attacking the ${name}` : `${who} attacking where you point`);
    this.host.changed();
  }

  /** Number keys on a unit: the choice after a loss, else an order to the squad. */
  onDigit(n: number): void {
    if (this.fallen) return this.choose(n - 1);
    if (this.sortie?.away) return;
    const o = SQUAD_ORDERS[n - 1];
    if (o) this.command(o.order);
  }

  /** Where to go after a loss, by its place in the list. */
  choose(i: number): void {
    const f = this.fallen;
    const o = f?.options[i];
    if (!f || !o || performance.now() < f.fromMs + CHOICE_DEAF_MS) return;
    this.takeOver(o.id);
  }

  toggleMap(): void {
    if (!this.wholeMap && !this.host.mapReady()) return;
    this.wholeMap = !this.wholeMap;
    if (this.wholeMap) this.learn('map');
    this.host.changed();
  }

  /** After every simulated tick. */
  afterStep(nowMs: number): void {
    const { sim } = this.host;
    if (sim.state.phase !== 'running') return this.leave();
    this.reconcile();
    const p = this.pilot;
    if (!p) return;
    if (this.fallen) {
      if (nowMs >= this.fallen.untilMs) this.moveOn();
      return;
    }
    if (this.stepSortie(p, nowMs)) return;
    const goal = this.course ? null : this.goal();
    p.way = goal && p.unit ? this.wayTo(p.unit, goal) : null;
    if (p.afterStep(nowMs)) {
      this.landed(p);
      this.record?.afterStep();
      this.selfDrive.afterStep(p);
      this.squad.afterStep(p.drive);
      return;
    }
    p.release();
    if ((sim.getEntity(p.unitId)?.transportId ?? null) !== null) {
      this.host.notice(`${p.name} went aboard`);
      this.thrownOut();
      return;
    }
    const done = this.record?.usedUp();
    if (done) {
      this.thrownOut();
      this.host.centerOnTile(done.x, done.y);
      this.host.notice(done.text);
      return;
    }
    this.fellAt = { ms: performance.now(), tile: { x: Math.floor(p.drive.x), y: Math.floor(p.drive.z) } };
    const last = (this.record ?? new RideRecord(sim, p.unitId, (e) => this.host.sees(e))).fell();
    const options = afterLoss(sim, this.host.ridable(), p.drive.x, p.drive.z, this.squad.ids);
    this.fallen = { fromMs: performance.now(), untilMs: nowMs + (options.length ? CHOICE_MS : FALLEN_MS), options, last };
    this.host.closeBuild();
    // The choice can be clicked.
    this.unlock();
    this.held.clear();
    this.applyInput();
    this.host.changed();
  }

  /** The drone of the ridden team, after every tick. True = the picture is not the team's. */
  private stepSortie(p: Pilot, nowMs: number): boolean {
    const s = this.sortie;
    if (!s) return false;
    const what = s.afterStep(p.lookYaw, p.drive.x, p.drive.z);
    if (what === 'launched') p.stepAside();
    else if (what === 'over' && p.unit) {
      p.takeOver();
      const { target } = s;
      if (target) p.face(Math.atan2(target.y / SUBTILES_PER_TILE - p.drive.z, target.x / SUBTILES_PER_TILE - p.drive.x));
    }
    const { word, ready } = s.button;
    const said = `${s.phase}${word}${ready}${Math.ceil(s.boostWait() ?? 0)}${s.boostLeft() > 0}`;
    if (said !== this.sortieSaid) this.host.changed();
    this.sortieSaid = said;
    if (!s.away) return false;
    // The seat is at the team again before the picture is: its controls stay his.
    if (!s.flying && p.unit) p.afterStep(nowMs);
    this.record?.afterStep();
    return true;
  }

  /** The one button of a drone team: launch, strike, the next one. */
  private fireDrone(): void {
    const { pilot: p, sortie: s } = this;
    if (!p || !s || this.fallen || this.suspended) return;
    if (s.phase === 'team' && !p.takeOver()) return;
    if (s.press()) {
      if (s.phase === 'team') this.learn('fire');
      getAudio().playSfx('ui_confirm');
      this.rumble(0.5, 90);
      this.host.changed();
    } else if (!s.away && !s.launching) getAudio().playSfx('ui_error');
  }

  /** Set down somewhere else by the Airlift, the unit and its rider turn to the nearest enemy in sight, or else to where the enemy is known to be. */
  private landed(p: Pilot): void {
    const u = p.unit;
    if (!u) return;
    const was = this.stood;
    this.stood = { id: u.id, x: u.x, y: u.y };
    if (was?.id !== u.id || Math.hypot(u.x - was.x, u.y - was.y) < LEAP_TILES * SUBTILES_PER_TILE) return;
    const [x, z] = [u.x / SUBTILES_PER_TILE, u.y / SUBTILES_PER_TILE];
    const away = (at: { x: number; y: number }) => Math.hypot(at.x - x, at.y - z);
    const to = this.nearestFoe(x, z) ?? this.host.landmarks().filter((l) => l.kind === 'enemy').sort((a, b) => away(a) - away(b))[0];
    if (to) p.face(Math.atan2(to.y - z, to.x - x));
  }
  private stood: { id: EntityId; x: number; y: number } | null = null;

  /** The nearest enemy in sight, in tiles; null = none near. */
  private nearestFoe(x: number, z: number): { x: number; y: number } | null {
    const { sim, nationId } = this.host;
    let to: { x: number; y: number } | null = null;
    let least = FOE_NEAR;
    const nearer = (at: { x: number; y: number }) => {
      const d = Math.hypot(at.x - x, at.y - z);
      if (d < least) [to, least] = [at, d];
    };
    for (const e of sim.state.entities) if (e.hp > 0 && e.transportId === null && sim.isHostile(nationId, e.ownerId) && !sim.isTechStructure(e) && this.host.sees(e)) nearer({ x: (e.x / SUBTILES_PER_TILE) + (e.kind === 'structure' ? e.tileW / 2 : 0), y: (e.y / SUBTILES_PER_TILE) + (e.kind === 'structure' ? e.tileH / 2 : 0) });
    return to;
  }

  private takeOver(id: EntityId): void {
    const unit = this.host.ridable().find((e) => e.id === id);
    if (!unit) return this.moveOn();
    this.enter(unit, this.pilot?.mode ?? 'third');
    this.sayRide(unit);
  }

  /** From a lost unit to the first choice still standing, else to the nearest armed one, else back over the battlefield. */
  private moveOn(): void {
    const { sim } = this.host;
    const p = this.pilot;
    if (!p) return;
    const able = this.host.ridable().filter((e) => sim.getUnitDef(e)?.weapon);
    const first = this.fallen?.options.find((o) => able.some((e) => e.id === o.id));
    const to = first ? able.find((e) => e.id === first.id) : this.bestRide(able, p.drive.x, p.drive.z);
    if (!to) {
      this.host.notice(`${p.name} destroyed, and no armed unit is left to take over`);
      return this.thrownOut();
    }
    this.enter(to, p.mode);
    this.sayRide(to);
  }

  private thrownOut(): void {
    this.leave();
    this.deafUntil = performance.now() + DEAF_MS;
  }

  /**
   * The simulation is the judge of who drives: a unit this seat still holds without a pilot in it (the page was
   * reloaded, a release got lost) is given back.
   */
  private reconcile(): void {
    const { sim, seatId } = this.host;
    if (this.pilot?.driving || this.sortie?.flying || sim.tick <= this.releasedTick + this.host.lag() + CONTROL_GRACE_TICKS) return;
    const driven = sim.drivenUnitOf(seatId);
    if (driven) this.release(driven.id);
  }

  private learn(lesson: Lesson, amount?: number): void {
    this.lessons.used(lesson, this.onPad, performance.now(), amount);
  }

  /** Before each picture: moves the flight and the pilot along, and tells the 3D view where to look from. */
  frame(nowMs: number, dtMs: number, alpha: number): void {
    const { battle, pilot } = this;
    if (!battle) {
      // In 2D a gamepad has only the menu, where 3D can be chosen again.
      if (this.pad.read(padNow())) this.padStart();
      return;
    }
    this.fly(nowMs);
    this.readPad(dtMs / 1000);
    if (this.pilot !== pilot) return this.frame(nowMs, 0, alpha);
    const { view } = battle;
    view.mode = pilot?.mode ?? 'command';
    view.followId = pilot?.unitId ?? null;
    if (pilot && this.sortie && this.filmSortie(battle, this.sortie, dtMs / 1000, alpha)) return;
    if (!pilot) {
      view.sight = 0;
      return;
    }
    pilot.frame(dtMs / 1000, alpha);
    if (pilot.ahead || pilot.side) this.learn('drive', dtMs / 1000);
    if (this.course && nowMs - this.lookedMs > COURSE_LOOK_S * 1000 && !pilot.trigger && !pilot.sight)
      pilot.level(1 - Math.exp((-dtMs / 1000) * COURSE_LOOK_RATE), pilot.drive.yaw);
    view.lookYaw = pilot.lookYaw;
    view.lookPitch = pilot.shownPitch;
    view.sight = pilot.sight ? (pilot.mode === 'first' ? this.sightStrength(pilot) : 1) : 0;
    this.tell(pilot, nowMs);
    // The logical camera goes along: sounds are heard from here, and the command view comes back here.
    const { cam } = this.host;
    const w = gridToWorld(pilot.drive.x, pilot.drive.z);
    cam.x = w.x;
    cam.y = w.y;
  }

  /** The picture of a drone: its own, and then the one from above. False = it is the team's. */
  private filmSortie(battle: BattleView, s: DronePilot, dt: number, alpha: number): boolean {
    const { view } = battle;
    if (s.phase === 'flight') {
      let side = this.stick?.side ?? 0;
      for (const k of this.held) side += DRIVE_KEYS[k][1];
      if (side) s.turn(Math.max(-1, Math.min(1, side)) * DRONE_KEY_TURN * dt, 0);
    }
    const turned = s.frame(dt, alpha);
    if (turned) {
      // A cut: the torn picture has covered it.
      if (s.phase === 'above') battle.snap();
      this.host.changed();
    }
    const above = s.phase === 'above';
    view.fpv = s.phase === 'flight' || s.phase === 'static' ? s.fpv : null;
    view.orbit = above ? s.orbit(this.host.reducedMotion()) : null;
    if (!s.away) return false;
    view.mode = above ? 'command' : 'first';
    view.followId = above ? null : (s.drone?.id ?? view.followId);
    view.sight = 0;
    view.lookYaw = s.fpv.lookYaw;
    view.lookPitch = s.fpv.lookPitch;
    const at = view.orbit ?? s.fpv;
    const { cam } = this.host;
    const w = gridToWorld(at.x, at.z);
    cam.x = w.x;
    cam.y = w.y;
    return true;
  }

  private sightStrength(p: Pilot): number {
    const def = p.unit && this.host.sim.getUnitDef(p.unit);
    return def ? sightOf(def).strength : 1;
  }

  /** What the look is slowed by behind a sight. */
  private sightTurn(p: Pilot): number {
    if (!p.sight) return 1;
    return p.mode === 'first' ? 1 + (SIGHT_TURN.first - 1) * this.sightStrength(p) : SIGHT_TURN.third;
  }

  /** Hits, kills, blows and a failing hull, by ear and in the hands. */
  private tell(p: Pilot, nowMs: number): void {
    const { told } = this;
    const audio = getAudio();
    const { hit, kill } = p.gunnery.landed(nowMs);
    if (p.firedMs > told.fired) {
      told.fired = p.firedMs;
      if (p.trigger) this.learn('fire');
      this.rumble(0.25 + 0.75 * p.firedForce, 60 + 120 * p.firedForce);
    }
    const died = kill !== null && kill.atMs > told.kill;
    if (hit && hit.atMs > told.hit) {
      told.hit = hit.atMs;
      if (!died) audio.playSfx('hitmark', { rate: hit.side === 'rear' ? 1.25 : hit.weak ? 0.75 : 1, gain: hit.weak ? 0.5 : 1 });
    }
    if (died) {
      told.kill = kill.atMs;
      audio.playSfx('killmark', { rate: 1 + Math.min(4, kill.chain - 1) * 0.12 });
    }
    for (const t of p.gunnery.threats) {
      if (!t.hit || t.atMs > nowMs || t.atMs <= told.blow) continue;
      told.blow = t.atMs;
      this.rumble(0.4 + 0.6 * t.force, 160);
    }
    const low = !!p.unit && hullLow(p.unit);
    if (low && !told.low) audio.playSfx('hullwarn');
    told.low = low;
  }

  private rumble(force: number, ms: number): void {
    if (!this.onPad || this.host.reducedMotion()) return;
    const motor = padNow()?.vibrationActuator;
    void motor?.playEffect('dual-rumble', { duration: ms, strongMagnitude: force, weakMagnitude: force * 0.6 }).catch(() => undefined);
  }

  /** Start, unless another dialog than the menu is up. */
  private padStart(): boolean {
    if (!this.pad.pressed('menu') || this.opening || (this.suspended && !this.host.menuUp())) return false;
    this.host.pressStart();
    return true;
  }

  /** The gamepad has no events: it is asked before every picture. */
  private readPad(dt: number): void {
    const { pad } = this;
    const had = this.onPad;
    const { unsettled } = this;
    this.unsettled = false;
    if (!pad.read(padNow())) {
      this.onPad = false;
      if (had) this.applyInput();
      return;
    }
    if (pad.active) this.onPad = true;
    if (this.padStart()) return;
    // The button that closed a dialog is not one for the battlefield.
    if (!this.onPad || this.suspended || unsettled) return;
    if (this.opening) {
      if (pad.pressed('ability') || pad.pressed('view')) this.land();
      return;
    }
    const p = this.pilot;
    if (!p) {
      if (pad.pressed('view')) this.ride('third');
      else if (pad.pressed('map') || (pad.pressed('command') && this.bound === 'globe')) this.toggleGlobe();
      else if (this.commanding || this.warMap) this.host.padCommand(pad, dt);
      return;
    }
    if (this.fallen) {
      if (pad.pressed('command')) this.leave();
      else if (pad.pressed('next') || pad.pressed('follow')) this.moveOn();
      else if (pad.pressed('airlift')) this.airlift();
      else if (pad.pressed('attack')) this.choose(1);
      else if (pad.pressed('hold')) this.choose(2);
      return;
    }
    const grip = p.sighted.entity && !this.sortie?.away ? PAD_GRIP : 1;
    const k = dt * this.sightTurn(p) * grip;
    this.turnLook(p, curve(pad.look.x) * PAD_TURN.yaw * k, -curve(pad.look.y) * PAD_TURN.pitch * k);
    const fire = pad.turned('fire');
    if (fire !== null) this.setTrigger(fire);
    if (this.sortie?.away) {
      if (pad.pressed('ability')) this.useAbility();
      else if (pad.pressed('alert')) this.help();
      else if (pad.pressed('command')) this.leave();
      return;
    }
    const sight = pad.turned('sight');
    if (sight) this.learn('sight');
    p.sight = sight ?? p.sight;
    this.applyInput();
    if (pad.pressed('map')) this.toggleMap();
    if (this.host.building()) {
      if (pad.pressed('command')) this.host.closeBuild();
      else for (const [button, act] of DECK_PAD) if (pad.pressed(button)) this.host.padBuild(act);
      return;
    }
    if (pad.pressed('build')) return this.host.stepBuild();
    if (pad.pressed('ability')) this.useAbility();
    if (pad.pressed('airlift')) this.airlift();
    if (pad.pressed('deploy')) this.doDeed();
    if (pad.pressed('course')) this.toggleCourse();
    for (const { order } of SQUAD_ORDERS) if (pad.pressed(order)) this.command(order);
    if (pad.pressed('alert')) this.help();
    else if (pad.pressed('next')) {
      this.learn('next');
      this.next();
    } else if (pad.pressed('view')) {
      this.learn('view');
      this.cycle();
    } else if (pad.pressed('command')) {
      this.learn('command');
      this.leave();
    }
  }

  /** Bearings for the compass: the nearest enemies in sight, home, trouble at home, and the enemy's base. */
  compass(): readonly CompassMark[] {
    const { pilot, marks } = this;
    marks.length = 0;
    if (!pilot) return marks;
    const { sim, nationId } = this.host;
    const { x, z } = pilot.drive;
    const bearing = (tx: number, ty: number) => bearingOf(Math.atan2(ty - z, tx - x));
    for (const e of sim.state.entities) {
      if (marks.length >= COMPASS_ENEMIES) break;
      if (e.hp <= 0 || e.kind !== 'unit' || e.transportId !== null || !sim.isHostile(nationId, e.ownerId) || !this.host.sees(e)) continue;
      const [ex, ey] = [e.x / SUBTILES_PER_TILE, e.y / SUBTILES_PER_TILE];
      if (Math.hypot(ex - x, ey - z) <= COMPASS_REACH) marks.push({ bearing: bearing(ex, ey), color: HOSTILE, label: '', tiles: null, weight: 0 });
    }
    for (const l of this.host.landmarks()) marks.push({ bearing: bearing(l.x, l.y), color: l.color, label: l.label, tiles: l.far ? Math.round(Math.hypot(l.x - x, l.y - z)) : null, weight: l.weight });
    if (pilot.way) marks.push({ bearing: bearing(pilot.way.x, pilot.way.y), color: READY, label: 'WAY ROUND', tiles: null, weight: WAY_WEIGHT });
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
    if (document.pointerLockElement) {
      // Granted after the player had already left the unit, or under a dialog.
      if (!this.pilot || this.suspended) this.unlock();
      return;
    }
    const own = this.leavingLock;
    this.leavingLock = false;
    if (own || !this.pilot || !document.hasFocus() || document.hidden) return;
    // With the build cards up it only closes them; the next click takes the mouse again.
    if (!this.host.closeBuild()) this.leave();
  }

  // -------------------------------------------------------------------------
  // Input. Each returns true when it was the view's to take.
  // -------------------------------------------------------------------------

  private applyInput(): void {
    const p = this.pilot;
    if (!p) return;
    const pad = this.onPad && !this.suspended ? this.pad.drive : null;
    let ahead = (this.stick?.ahead ?? 0) - (pad?.y ?? 0);
    let side = (this.stick?.side ?? 0) + (pad?.x ?? 0);
    for (const k of this.held) {
      ahead += DRIVE_KEYS[k][0];
      side += DRIVE_KEYS[k][1];
    }
    p.ahead = Math.max(-1, Math.min(1, ahead));
    p.side = Math.max(-1, Math.min(1, side));
  }

  /** `letter` = the key's Latin letter, as the hotkeys read it. */
  onKeyDown(ev: KeyboardEvent, letter: string): boolean {
    this.onPad = false;
    if (this.opening) {
      this.land();
      return ev.key === 'Escape' || ev.key === ' ';
    }
    const p = this.pilot;
    if (!p) {
      if (ev.key === 'Escape' && (this.battle?.overGlobe || this.bound === 'globe')) {
        ev.preventDefault();
        if (this.bound === 'globe') this.toggleGlobe();
        return true;
      }
      const deaf = performance.now() < this.deafUntil && (letter === 'e' || letter === 'v' || ev.code === 'Space');
      if (deaf) ev.preventDefault();
      return deaf;
    }
    if (this.fallen) {
      if (letter === 'p' || letter === 'Pause') return false;
      if (ev.key === 'Escape') this.leave();
      else if (letter === 'e' && !ev.repeat) this.moveOn();
      else if (letter === 'y' && !ev.repeat) this.airlift();
      ev.preventDefault();
      return true;
    }
    if (DRIVE_KEYS[ev.code]) {
      if (!ev.repeat) this.held.add(ev.code);
      this.applyInput();
    } else if (ev.repeat) return true;
    else if (this.sortie?.away) {
      // Sound, pause and the menu work as everywhere; what is the team's waits for its return.
      if (ev.key === 'Escape') this.leave();
      else if (ev.code === 'Space') this.setTrigger(true);
      else if (letter === 'q') this.useAbility();
      else if (letter === 'g') this.help();
      else if (letter === 'e') this.next(ev.shiftKey);
      else return !['p', 'm', '?', 'F1', 'Pause'].includes(letter);
    }
    else if (ev.key === 'Escape') {
      if (!this.host.closeBuild()) {
        this.learn('command');
        this.leave();
      }
    } else if (ev.key === 'Tab') this.toggleMap();
    else if (letter === 'z') this.host.stepBuild();
    else if (letter === 'b') this.host.buildNext();
    else if (letter === 'v') {
      this.learn('view');
      this.cycle();
    } else if (letter === 'e') {
      this.learn('next');
      this.next(ev.shiftKey);
    }
    else if (letter === 'o') this.toggleGlobe();
    else if (letter === 'q') this.useAbility();
    else if (ev.code === 'Space') this.setTrigger(true);
    else if (letter === 'g') this.help();
    else if (letter === 'y') this.airlift();
    else if (letter === 'r') this.toggleCourse();
    else if (ARMY_KEYS.has(letter) || (letter === 'i' && !this.crisisOn && this.host.sim.config.drones)) this.host.notice('Orders to the army work from the command view (Esc)');
    // Sound, pause, help, speed, and the unit's own deploy and unload work from here too.
    else {
      const deed = letter === 'f' ? 'deploy' : letter === 'u' ? 'unload' : null;
      if (deed && this.deed()?.what === deed) this.learn(deed);
      return false;
    }
    ev.preventDefault();
    return true;
  }

  /** Where the last ridden unit fell, for as long as the Airlift goes back there. */
  fellPlace(): TilePos | null {
    return (this.heldMs ?? performance.now()) - this.fellAt.ms < FELL_RECENTLY_MS ? this.fellAt.tile : null;
  }

  /** Y: the ridden unit flies to the front, or to where the last one fell; right after a loss, another unit does with its player. */
  airlift(): void {
    const p = this.pilot;
    if (!p || this.suspended) return;
    if (!this.fallen) return this.host.airlift(p.unitId, this.fellPlace());
    if (performance.now() < this.fallen.fromMs + CHOICE_DEAF_MS) return;
    const unit = this.host.flightBack();
    if (!unit) return this.host.notice('No unit can fly there now');
    this.enter(unit, p.mode);
    this.host.airlift(unit.id, this.fellPlace());
  }

  /** What the ridden unit does on the spot besides shooting: an MCV becomes a base, a transport sets down so many. Null = nothing, or it is not the player's to order. */
  deed(): { what: 'deploy' | 'unload'; count: number } | null {
    const unit = this.pilot?.unit;
    if (!unit || this.fallen || this.host.commander(unit) !== null) return null;
    if (unit.typeId === MCV_UNIT_ID) return { what: 'deploy', count: 1 };
    const count = this.host.sim.passengersOf(unit.id).length;
    return count ? { what: 'unload', count } : null;
  }

  /** The button for it. */
  doDeed(): void {
    const deed = this.suspended ? null : this.deed();
    if (!deed) return;
    this.learn(deed.what);
    this.host[deed.what]();
  }

  /** The ridden unit's ability (Q). */
  useAbility(): void {
    const p = this.pilot;
    if (!p || this.fallen || this.suspended) return;
    if (this.sortie?.away) return void (this.sortie.boost() && this.host.changed());
    if (p.useAbility()) return this.learn('ability');
    const a = p.ability();
    if (a) this.host.notice(`${a.def.name}: ready in ${Math.ceil(a.wait)} s`);
  }

  onKeyUp(ev: Pick<KeyboardEvent, 'code'>): void {
    this.held.delete(ev.code);
    if (ev.code === 'Space') this.setTrigger(false);
    this.applyInput();
  }

  /** Window blur, a lost lock: nothing stays pressed. */
  letGo(): void {
    this.held.clear();
    this.stick = this.look = this.grip = null;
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
      if (!this.battle?.overGlobe) return performance.now() < this.deafUntil || !!this.battle?.flying;
      if (this.host.aiming()) return false;
      if (ev.button === 0) this.grip = { x: ev.clientX, y: ev.clientY, dragged: false };
      return true;
    }
    ev.preventDefault();
    if (this.suspended) return true;
    if (this.fallen) return true;
    this.lock();
    if (ev.button === 0) this.setTrigger(true);
    else if (ev.button === 2 && !this.sortie?.away) {
      p.sight = true;
      this.learn('sight');
    }
    return true;
  }

  onMouseUp(ev: MouseEvent): boolean {
    const p = this.pilot;
    const { grip } = this;
    if (grip && ev.button === 0) {
      this.grip = null;
      if (!grip.dragged && !p && this.battle?.overGlobe) this.diveAt(ev);
      return true;
    }
    if (!p) return false;
    if (ev.button === 0) this.setTrigger(false);
    else if (ev.button === 2) p.sight = false;
    return true;
  }

  onMouseMove(ev: MouseEvent): boolean {
    const p = this.pilot;
    const { grip } = this;
    if (grip) {
      const [dx, dy] = [ev.clientX - grip.x, ev.clientY - grip.y];
      if (!grip.dragged && Math.hypot(dx, dy) < CLICK_SLACK) return true;
      grip.dragged = true;
      grip.x = ev.clientX;
      grip.y = ev.clientY;
      this.panGlobe(-dx, -dy);
      return true;
    }
    if (Math.abs(ev.movementX) + Math.abs(ev.movementY) > 2) this.onPad = false;
    if (!p) return false;
    if (this.suspended || this.fallen) return true;
    this.lookedMs = performance.now();
    const k = MOUSE_TURN * this.sightTurn(p);
    this.turnLook(p, ev.movementX * k, -ev.movementY * k);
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
      const { x, y } = this.middle();
      const unit = this.bestRide(this.host.selectedUnits(), x, y);
      if (unit) this.enter(unit);
      else if (!this.hintedRide) {
        this.hintedRide = true;
        this.host.notice('Select one of your units, then keep zooming in to ride with it');
      }
      return true;
    }
    if (this.sortie?.away) return true;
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

  // Touch ---------------------------------------------------------------------

  onTouch(ev: TouchEvent): boolean {
    if (this.opening) {
      this.land();
      return true;
    }
    const p = this.pilot;
    if (!p) {
      if (!this.battle?.overGlobe || this.flight || this.host.aiming()) return false;
      // A tap on the Earth goes down; two fingers still zoom.
      if (ev.type !== 'touchend' || ev.touches.length > 0 || !this.look) {
        const t = ev.type === 'touchstart' && ev.touches.length === 1 ? ev.touches[0] : null;
        this.look = t && { id: t.identifier, x: t.clientX, y: t.clientY };
        return false;
      }
      const { x, y } = this.look;
      this.look = null;
      const lifted = ev.changedTouches[0];
      if (lifted && Math.hypot(lifted.clientX - x, lifted.clientY - y) > CLICK_SLACK * 2) return false;
      const p = this.host.canvasPoint({ clientX: x, clientY: y });
      if (this.warMap && this.host.asksWhat(p.x, p.y, FINGER_PX)) return true;
      this.diveAt({ clientX: x, clientY: y }, FINGER_PX);
      return true;
    }
    if (ev.type === 'touchend' || ev.type === 'touchcancel') {
      for (const t of ev.changedTouches) {
        if (t.identifier !== this.look?.id) continue;
        const { from } = this.look;
        this.look = null;
        // A tap beside the build cards puts them away.
        if (ev.type === 'touchend' && from && Math.hypot(t.clientX - from.x, t.clientY - from.y) <= CLICK_SLACK * 2 && this.host.building()) this.host.closeBuild();
      }
      return true;
    }
    for (const t of ev.changedTouches) {
      if (ev.type === 'touchstart') this.look ??= { id: t.identifier, x: t.clientX, y: t.clientY, from: { x: t.clientX, y: t.clientY } };
      else if (t.identifier === this.look?.id) {
        this.dragLook(t.clientX - this.look.x, t.clientY - this.look.y);
        this.look.x = t.clientX;
        this.look.y = t.clientY;
      }
    }
    return true;
  }

  /** A finger moved this many pixels, on the picture or on the Fire button: the view turns with it. */
  dragLook(dx: number, dy: number): void {
    const p = this.pilot;
    if (!p) return;
    const k = TOUCH_TURN * this.sightTurn(p);
    this.turnLook(p, dx * k, -dy * k, true);
  }

  private turnLook(p: Pilot, yaw: number, pitch: number, finger = false): void {
    const by = lookBy(yaw, pitch);
    if (this.sortie?.away) this.sortie.turn(by[0], by[1], finger);
    else p.turn(...by);
  }

  /** The on-screen stick, each axis -1..1 (null = let go). */
  setStick(at: { ahead: number; side: number } | null): void {
    this.stick = at;
    this.applyInput();
  }

  setTrigger(on: boolean): void {
    if (!this.pilot) return;
    if (!this.sortie) this.pilot.trigger = on;
    // A press is one drone: holding it does nothing more.
    else if (on) this.fireDrone();
  }

  toggleSight(): void {
    if (this.pilot) this.pilot.sight = !this.pilot.sight;
  }
}
