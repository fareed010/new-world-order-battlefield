/**
 * An FPV drone in the player's own hands: from the launch at its team, through the flight, to the view from above when it is over.
 * Pure TypeScript, no DOM and no three. The rules are the simulation's (src/engine/drones.ts); this sends its commands and shows
 * the drone where it will be once the input just sent has run, by the same steps, so that it answers at once.
 *
 * One press launches one drone: from the press until the simulation has it, or has surely refused it, no other launch leaves here.
 */

import { DRONE_RULES } from '@/config/arsenal';
import { ABILITIES } from '@/config/driving';
import { mayHit } from '@/config/reach';
import { SUBTILES_PER_TILE as S, entityCenter, headingCos, headingSin, sideHit, stepFlight, toContact, type Entity, type FlightEnd, type FlightState, type Forecast, type Trouble } from '@/engine';
import type { EntityId } from '@/shared/types';
import type { FpvView } from '../game3d/contract';
import { reachOf, targetFor } from './droneDesk';
import { seenEntities } from './known';
import { CONTROL_GRACE_TICKS, CORRECTION_TAU_S, headingOfYaw, middleOf, turnBetween, type PilotEyes, type PilotHost, type Vec3 } from './pilot';

const TAU = Math.PI * 2;
const HEADING_YAW = TAU / 256;
const R = DRONE_RULES;

/** The look may run ahead of the nose by this; up and down it goes a little, and comes back by itself (per second). */
const LOOK_FREE = (60 * Math.PI) / 180;
const LOOK_PITCH = { min: -0.35, max: 0.3, back: 0.8 } as const;
/** How fast the picture's nose follows the simulated one (per second). */
const NOSE_RATE = 20;
/** A correction longer than this (subtiles) is a new place. */
const JUMP = 2 * S;
/** The hand on the controls says so again after this many ticks. */
const REPEAT_TICKS = 20;

/** From the team: an enemy this far (radians) off the look is the one meant, and the one already chosen a little farther. Named, too, up to so many tiles beyond its reach. */
const PICK = { within: 0.6, stay: 0.7, beyond: 4 } as const;

/** A finger is helped: the drone leans to the enemy this near (radians) to the middle of the picture, less while the finger moves... */
const LEAN = { within: 0.2, reach: 14, pull: 3, most: 0.7, held: 0.25, heldS: 0.25 } as const;
/** ...and boosts by itself after so long on a straight line, while the target is still far (seconds). */
const SELF_BOOST = { aside: 0.09, afterS: 0.5, from: 2.5 } as const;

/** Seconds of torn picture, and of the view from above after it. */
export const STATIC_S = 0.35;
export const STATIC_MOST_S = 0.5;
const ABOVE_S = 2.6;
/** The view from above: tiles from the place and over it, and how fast it drifts round (radians per second). */
const ABOVE = { reach: 5, rise: 4.4, aside: 0.5, drift: 0.12 } as const;
const FORECAST_TICKS = 5;
/** Tiles before a hostile circle at which the picture begins to suffer. */
const JAM_NEAR = 3;

export type SortiePhase = 'team' | 'flight' | 'static' | 'above';

export interface SortieButton {
  /** What a press does, or why it does nothing now. */
  word: string;
  ready: boolean;
}

type Eyes = Pick<PilotEyes, 'unitAt' | 'roofOf' | 'unitSize' | 'heightAt'>;
type Input = { readonly tick: number; readonly do: 'head' | 'press' | 'boost'; readonly heading: number };
type Pose = { x: number; y: number; heading: number; fracX: number; fracY: number };

export class DronePilot {
  phase: SortiePhase = 'team';
  /** Where the player looks in flight. */
  lookYaw = 0;
  lookPitch = 0;
  /** At the team: what a launch goes at. In flight: what the box is on. */
  targetId: EntityId | null = null;
  /** The last flight's one line, told by whoever watches all of them (ended()). */
  line = '';
  end: FlightEnd | null = null;
  /** What the camera flies by. */
  readonly fpv: FpvView = { x: 0, z: 0, yaw: 0, lookYaw: 0, lookPitch: 0, speed: 0, turn: 0, boost: false, over: null, dive: null };
  /** Seconds to contact at plain speed, tiles to the target, and radians from the look to it (right positive). */
  to = Infinity;
  tiles = 0;
  aside = 0;
  locked = false;
  /** A press commits now. */
  open = false;
  committed = false;
  /** 0 a clean picture, 1 to 3 a worse and worse signal. */
  noise: 0 | 1 | 2 | 3 = 0;
  trouble: Trouble | null = null;

  private phaseS = 0;
  private droneId: EntityId | null = null;
  /** A launch is on its way to the simulation; `off`: so is the word that it is called off. */
  private asked: { tick: number; off: boolean } | null = null;
  private inputs: Input[] = [];
  private sentHeading = -1;
  private saidTick = 0;
  /** A hit that the simulation has yet to confirm. */
  private guessTick: number | null = null;
  private prev: Pose = { x: 0, y: 0, heading: 0, fracX: 0, fracY: 0 };
  private next: Pose = { ...this.prev };
  private offX = 0;
  private offY = 0;
  private finger = false;
  private heldS = 0;
  private straightS = 0;
  private place = { x: 0, z: 0 };
  /** The middle of the target as it is drawn (world coordinates), and where it was last seen (tiles) while it is not. */
  readonly mid: Vec3 = { x: 0, y: 0, z: 0 };
  lastSeen: { x: number; z: number } | null = null;
  /** The side that it would hit now, by its course as the simulation has it; null for a building. */
  side: 'front' | 'flank' | 'rear' | null = null;

  constructor(
    private readonly host: PilotHost,
    private readonly eyes: Eyes,
    readonly teamId: EntityId,
  ) {}

  private get team(): Entity | undefined {
    const e = this.host.sim.getEntity(this.teamId);
    return e && e.hp > 0 ? e : undefined;
  }

  private get launch() {
    const { team } = this;
    return team && this.host.sim.getUnitDef(team)?.weapon?.sends;
  }

  /** The drone in the player's hands. */
  get drone(): Entity | undefined {
    return this.droneId === null ? undefined : this.host.sim.getEntity(this.droneId);
  }

  /** What the box is on, as long as his nation sees it, and in flight the drone too: smoke hides it from that alone. */
  get target(): Entity | undefined {
    if (this.drone?.flight?.sees === false) return undefined;
    const e = this.targetId === null ? undefined : this.host.sim.getEntity(this.targetId);
    return e && e.hp > 0 && this.host.sees(e) ? e : undefined;
  }

  /** Finds the middle of the target as it is drawn now (`mid`); false = there is none. */
  aimAt(): boolean {
    const { target } = this;
    if (target) middleOf(this.eyes, target, this.mid);
    return !!target;
  }

  /** The seat is at a drone, not at its team. */
  get flying(): boolean {
    return this.droneId !== null;
  }

  /** The picture is not the team's. */
  get away(): boolean {
    return this.phase !== 'team';
  }

  get launching(): boolean {
    return this.asked !== null;
  }

  // -------------------------------------------------------------------------
  // The one button
  // -------------------------------------------------------------------------

  get button(): SortieButton {
    if (this.asked) return { word: 'LAUNCHING', ready: false };
    if (this.phase === 'flight' || this.phase === 'static') return { word: this.committed ? 'LOCKED IN' : 'STRIKE', ready: this.open };
    const why = this.whyNot();
    if (why) return { word: why, ready: false };
    return { word: this.phase === 'above' ? `NEXT ${this.launch?.cost ?? ''}` : 'LAUNCH', ready: true };
  }

  /** Why no drone leaves now, in a few words for the button. */
  private whyNot(): string | null {
    const { sim, nationId } = this.host;
    const { team, launch, target } = this;
    if (!team || !launch) return 'TEAM LOST';
    if ((sim.findPlayer(nationId)?.credits ?? 0) < launch.cost) return `NEED $${launch.cost}`;
    if (team.cooldown > this.host.lag()) return `${this.phase === 'above' ? 'NEXT' : 'READY'} IN ${Math.ceil(team.cooldown / sim.config.tickRateHz)}`;
    const { forecast } = this;
    if (!target || !forecast) return 'NO TARGET';
    return forecast.says === 'far' ? 'TOO FAR' : null;
  }

  /** How a drone sent at the chosen target would fare; asked for anew every few ticks, as it flies the whole way in thought. */
  get forecast(): Forecast | null {
    const { sim } = this.host;
    const { team, target, told: was } = this;
    if (!team || !target) return null;
    if (was.id !== target.id || sim.tick < was.tick || sim.tick - was.tick >= FORECAST_TICKS) this.told = { id: target.id, tick: sim.tick, says: targetFor(sim, team, target) };
    return this.told.says;
  }
  private told: { id: EntityId | null; tick: number; says: Forecast | null } = { id: null, tick: 0, says: null };

  /** The button, the trigger, the click. False = it did nothing. */
  press(): boolean {
    if (this.asked) return false;
    if (this.phase === 'team' || this.phase === 'above') return this.ask();
    const d = this.drone;
    if (this.phase !== 'flight' || !d?.flight || this.committed) return false;
    const due = this.host.sim.tick + this.host.lag();
    if (due - d.flight.launchedTick < R.deafTicks || !this.locked || this.to * this.host.sim.config.tickRateHz > R.commitTicks + R.earlyTicks) return false;
    if (!this.host.send({ type: 'FIRE_AT', unitId: d.id, aim: this.targetId ?? { x: d.x, y: d.y } })) return false;
    this.inputs.push({ tick: due, do: 'press', heading: 0 });
    return true;
  }

  private ask(): boolean {
    const { target } = this;
    if (!target || this.whyNot()) return false;
    if (!this.host.send({ type: 'FIRE_AT', unitId: this.teamId, aim: target.id })) return false;
    this.asked = { tick: this.host.sim.tick, off: false };
    return true;
  }

  /** The ability. False = not now. */
  boost(): boolean {
    const d = this.drone;
    if (this.phase !== 'flight' || !d || this.boostWait() !== 0 || this.committed) return false;
    if (!this.host.send({ type: 'USE_ABILITY', unitId: d.id })) return false;
    this.inputs.push({ tick: this.host.sim.tick + this.host.lag(), do: 'boost', heading: 0 });
    return true;
  }

  /** Seconds it still boosts. */
  boostLeft(): number {
    return Math.max(0, this.boostUntil - this.shownTick) / this.host.sim.config.tickRateHz;
  }

  /** Seconds until it can boost (0 = now); null = this drone never does. */
  boostWait(): number | null {
    const d = this.drone;
    if (!d || this.host.sim.getUnitDef(d)?.flight?.boostSpeed == null) return null;
    const asked = this.inputs.find((i) => i.do === 'boost');
    const ready = asked ? asked.tick + ABILITIES.boost.cooldownTicks : (d.ability?.readyTick ?? 0);
    return Math.max(0, ready - this.shownTick) / this.host.sim.config.tickRateHz;
  }

  private get boostUntil(): number {
    const asked = this.inputs.find((i) => i.do === 'boost');
    return asked ? asked.tick + ABILITIES.boost.durationTicks : (this.drone?.ability?.untilTick ?? 0);
  }

  /** The tick of the picture: as far ahead as an input takes. */
  private get shownTick(): number {
    return this.host.sim.tick + this.host.lag();
  }

  /** Share of its time in the air that is left. */
  battery(): number {
    const d = this.drone;
    const ticks = d && this.host.sim.getUnitDef(d)?.flight?.ticks;
    return d?.flight && ticks ? Math.max(0, 1 - (this.shownTick - d.flight.launchedTick) / ticks) : 1;
  }

  turn(yaw: number, pitch: number, finger = false): void {
    if (this.phase !== 'flight') return;
    this.finger = finger;
    if (yaw) this.heldS = LEAN.heldS;
    this.lookYaw = turnBetween(0, this.lookYaw + yaw);
    this.lookPitch = Math.max(LOOK_PITCH.min, Math.min(LOOK_PITCH.max, this.lookPitch + pitch));
  }

  /** Out of here: a drone in the air flies on to what it was sent at, one that is only asked for finds nobody at the controls. */
  release(): void {
    if (this.flying || this.asked) this.host.release(this.teamId);
    this.droneId = this.asked = null;
    this.phase = 'team';
  }

  /** From above back to the team, before its time is up. */
  back(): void {
    if (this.phase === 'above' && !this.asked) this.go('team');
  }

  /** The line of the flight that has just ended. */
  ended(droneId: EntityId, text: string): void {
    if (droneId === this.lastId) this.line = text;
  }
  private lastId: EntityId | null = null;

  private go(phase: SortiePhase): void {
    this.phase = phase;
    this.phaseS = 0;
  }

  // -------------------------------------------------------------------------
  // Every tick
  // -------------------------------------------------------------------------

  /** After every tick, with the look from the team and where that stands (tiles). */
  afterStep(lookYaw: number, x: number, z: number): 'launched' | 'over' | null {
    if (this.asked) {
      const d = this.mine();
      if (d) {
        this.begin(d);
        return 'launched';
      }
      this.waitForLaunch();
    }
    if (this.flying) return this.fly();
    if (this.phase === 'team') this.pick(lookYaw, x, z);
    else if (this.phase === 'above' && !this.target) this.pickNear(this.place.x, this.place.z);
    return null;
  }

  /** The drone that this seat launched from its team. */
  private mine(): Entity | undefined {
    const { sim, seatId, nationId } = this.host;
    const d = sim.drivenUnitOf(seatId);
    return d?.flight?.teamId === this.teamId && d.ownerId === nationId && !d.flight.end ? d : undefined;
  }

  /** Nothing came of it in time: first the word that it is off has to arrive, or the next press would be a second drone. */
  private waitForLaunch(): void {
    const { asked } = this;
    const { sim } = this.host;
    if (!asked || sim.tick <= asked.tick + this.host.lag() + CONTROL_GRACE_TICKS) return;
    if (asked.off) this.asked = null;
    else if (this.host.send({ type: 'FIRE_AT', unitId: this.teamId, aim: null })) this.asked = { tick: sim.tick, off: true };
  }

  private begin(d: Entity): void {
    this.asked = this.end = this.guessTick = null;
    this.droneId = this.lastId = d.id;
    this.line = '';
    this.inputs = [];
    this.sentHeading = -1;
    this.offX = this.offY = this.straightS = this.heldS = 0;
    this.prev = this.next = { x: d.x, y: d.y, heading: d.heading, fracX: 0, fracY: 0 };
    this.lookYaw = this.fpv.yaw = turnBetween(0, d.heading * HEADING_YAW);
    this.lookPitch = 0;
    this.go('flight');
    this.fly();
    // The camera comes over from the team: it needs no slide.
    this.offX = this.offY = 0;
  }

  private fly(): 'over' | null {
    const d = this.drone;
    const f = d?.flight;
    const { sim, seatId } = this.host;
    if (!d || !f || (!f.end && sim.drivenUnitOf(seatId)?.id !== d.id)) {
      // Somebody else has it, or nobody: it flies on without him.
      this.droneId = null;
      this.go('team');
      return 'over';
    }
    this.targetId = d.targetId;
    if (f.end) return this.over(d, f.end);
    this.steer(d, f);
    this.predict(d, f);
    this.signal(d, f);
    return null;
  }

  private steer(d: Entity, f: FlightState): void {
    const { sim } = this.host;
    const heading = headingOfYaw(this.lookYaw);
    const says = sim.tick - this.saidTick >= REPEAT_TICKS;
    if (!says && (heading === this.sentHeading || f.committed)) return;
    if (!this.host.send({ type: 'DRIVE', unitId: d.id, heading, throttle: 1 })) return;
    this.sentHeading = heading;
    this.saidTick = sim.tick;
    this.inputs.push({ tick: sim.tick + this.host.lag(), do: 'head', heading });
  }

  private predict(d: Entity, f: FlightState): void {
    const { sim } = this.host;
    const { tick } = sim;
    const def = sim.getUnitDef(d)!;
    const { flight, speed } = def;
    this.inputs = this.inputs.filter((i) => i.tick > tick);
    const { target } = this;
    const at = target ? entityCenter(target) : { x: f.lastX, y: f.lastY };
    let pose: Pose = { x: d.x, y: d.y, heading: d.heading, fracX: f.fracX, fracY: f.fracY };
    let before = pose;
    let { committed, want, pressedTick } = f;
    let boostUntil = d.ability?.untilTick ?? 0;
    let hit = false;
    for (let t = tick + 1; t <= tick + this.host.lag() && !hit; t++) {
      before = pose;
      for (const i of this.inputs) {
        if (i.tick !== t) continue;
        if (i.do === 'head') want = i.heading;
        else if (i.do === 'press') pressedTick = t;
        else boostUntil = t + ABILITIES.boost.durationTicks;
      }
      const course = !committed && want !== null ? want : headingOfYaw(Math.atan2(at.y - pose.y, at.x - pose.x));
      const fast = !committed && t < boostUntil ? flight!.boostSpeed : null;
      pose = stepFlight(sim.state, pose, course, fast ?? speed, committed ? flight!.committedTurn : flight!.turn);
      if (!target) continue;
      hit = toContact(pose, target) === 0;
      committed ||= pressedTick >= 0 && t - pressedTick <= R.earlyTicks && this.within(pose, target, speed, R.commitTicks);
    }
    // What is on the screen stays put, although the tick before foresaw it elsewhere.
    this.offX += this.next.x - before.x;
    this.offY += this.next.y - before.y;
    if (Math.hypot(this.offX, this.offY) > JUMP) this.offX = this.offY = 0;
    [this.prev, this.next] = [before, pose];
    this.committed = committed;
    this.lastSeen = target ? null : { x: f.lastX / S, z: f.lastY / S };
    this.side = target?.kind === 'unit' ? sideHit(target.heading, headingCos(pose.heading), headingSin(pose.heading)) : null;
    this.to = target ? toContact(pose, target) / speed / sim.config.tickRateHz : Infinity;
    this.locked = !!target && (committed || this.within(pose, target, speed, R.lockTicks));
    this.open = !!target && !committed && this.shownTick - f.launchedTick >= R.deafTicks && this.within(pose, target, speed, R.commitTicks);
    if (hit && this.phase === 'flight' && this.guessTick === null) {
      this.guessTick = tick;
      this.go('static');
    } else if (this.guessTick !== null && !hit && tick > this.guessTick + this.host.lag() + 1) {
      // Shown as a hit, but the target had moved: it flies on.
      this.guessTick = null;
      this.go('flight');
    }
  }

  /** The simulation's rule for the box and the press, on the place that is shown. */
  private within(at: Pose, t: Entity, speed: number, ticks: number): boolean {
    const c = entityCenter(t);
    return toContact(at, t) <= ticks * speed && Math.abs(turnBetween(at.heading * HEADING_YAW, Math.atan2(c.y - at.y, c.x - at.x))) <= (R.cone + 0.5) * HEADING_YAW;
  }

  private signal(d: Entity, f: FlightState): void {
    const { sim, nationId } = this.host;
    const flight = sim.getUnitDef(d)!.flight!;
    this.trouble = f.committed ? null : f.trouble;
    this.noise = 0;
    if (flight.linkTicks === null || f.committed) return;
    if (f.trouble) this.noise = f.link * 2 > flight.linkTicks ? 2 : 3;
    else if (f.link < flight.linkTicks || sim.knownJammers(nationId).some((j) => Math.hypot(j.x - this.next.x, j.y - this.next.y) < (j.tiles + JAM_NEAR) * S)) this.noise = 1;
  }

  private over(d: Entity, end: FlightEnd): 'over' {
    const c = end.otherId !== undefined && end.why !== 'shot' && this.target ? entityCenter(this.target) : d;
    this.place = { x: c.x / S, z: c.y / S };
    this.end = end;
    this.droneId = this.guessTick = null;
    this.open = this.locked = this.committed = false;
    if (this.phase !== 'static') this.go('static');
    return 'over';
  }

  // -------------------------------------------------------------------------
  // What to send it at
  // -------------------------------------------------------------------------

  /** Enemies in sight that a drone can hit. */
  private *hostiles(): Generator<Entity> {
    const { sim, nationId } = this.host;
    const weapon = this.team && sim.getUnitDef(this.team)?.weapon;
    if (!weapon) return;
    for (const e of seenEntities(sim, sim.getVisibility(nationId), nationId)) if (e.hp > 0 && e.transportId === null && sim.isHostile(nationId, e.ownerId) && !sim.isTechStructure(e) && mayHit(weapon, e)) yield e as Entity;
  }

  /** The enemy nearest to the look that a drone can be sent at. */
  private pick(lookYaw: number, x: number, z: number): void {
    const { team } = this;
    if (!team) return void (this.targetId = null);
    let best: EntityId | null = null;
    let least: number = PICK.within;
    const reach = reachOf(this.host.sim, team) + PICK.beyond;
    for (const e of this.hostiles()) {
      const c = entityCenter(e);
      const [dx, dz] = [c.x / S - x, c.y / S - z];
      const off = Math.abs(turnBetween(lookYaw, Math.atan2(dz, dx))) * (e.id === this.targetId ? PICK.stay : 1);
      if (off < least && Math.hypot(dx, dz) <= reach) [best, least] = [e.id, off];
    }
    this.targetId = best;
  }

  /** The nearest to a place that the team reaches. */
  private pickNear(x: number, z: number): void {
    const { team } = this;
    if (!team) return;
    let best: EntityId | null = null;
    let least = Infinity;
    const reach = reachOf(this.host.sim, team);
    for (const e of this.hostiles()) {
      const c = entityCenter(e);
      const far = Math.hypot(c.x / S - x, c.y / S - z);
      if (far < least && Math.hypot(c.x - team.x, c.y - team.y) <= reach * S) [best, least] = [e.id, far];
    }
    this.targetId = best;
  }

  // -------------------------------------------------------------------------
  // Every frame
  // -------------------------------------------------------------------------

  /** Moves the picture on. True = the phase has just changed. */
  frame(dt: number, alpha: number): boolean {
    const was = this.phase;
    this.phaseS += dt;
    if (this.phase === 'flight') this.film(dt, alpha);
    else if (this.phase === 'static' && !this.flying && this.phaseS >= STATIC_S) this.go('above');
    else if (this.phase === 'above' && !this.asked && this.phaseS >= ABOVE_S) this.go('team');
    return this.phase !== was;
  }

  /** How torn the picture is, 0 to 1. Never for longer than STATIC_MOST_S, however late the simulation's word comes. */
  tear(): number {
    return this.phase === 'static' && this.phaseS < STATIC_MOST_S ? Math.min(1, this.phaseS / 0.06) : 0;
  }

  private film(dt: number, alpha: number): void {
    const { fpv, prev, next } = this;
    const keep = Math.exp(-dt / CORRECTION_TAU_S);
    this.offX *= keep;
    this.offY *= keep;
    fpv.x = (prev.x + (next.x - prev.x) * alpha + this.offX) / S;
    fpv.z = (prev.y + (next.y - prev.y) * alpha + this.offY) / S;
    const from = prev.heading * HEADING_YAW;
    const nose = from + turnBetween(from, next.heading * HEADING_YAW) * alpha;
    const step = turnBetween(fpv.yaw, nose) * (1 - Math.exp(-NOSE_RATE * dt));
    fpv.yaw = turnBetween(0, fpv.yaw + step);
    fpv.turn = dt > 0 ? step / dt : 0;
    fpv.speed = (Math.hypot(next.x - prev.x, next.y - prev.y) * this.host.sim.config.tickRateHz) / S;
    fpv.boost = this.boostLeft() > 0 && !this.committed;
    const { target } = this;
    fpv.over = target?.kind === 'structure' ? target.id : null;
    if (target && this.aimAt()) {
      const [dx, dz] = [this.mid.x - fpv.x, this.mid.z - fpv.z];
      this.tiles = Math.hypot(dx, dz);
      this.aside = turnBetween(this.lookYaw, Math.atan2(dz, dx));
      fpv.dive = this.committed ? { x: this.mid.x, y: this.mid.y, z: this.mid.z, s: this.to } : null;
    } else fpv.dive = null;
    this.lookPitch *= Math.exp(-dt * LOOK_PITCH.back);
    if (this.committed) this.lookYaw += turnBetween(this.lookYaw, fpv.yaw) * (1 - Math.exp(-10 * dt));
    else if (this.finger) this.help(dt);
    const off = turnBetween(fpv.yaw, this.lookYaw);
    this.lookYaw = turnBetween(0, fpv.yaw + Math.max(-LOOK_FREE, Math.min(LOOK_FREE, off)));
    fpv.lookYaw = this.lookYaw;
    fpv.lookPitch = this.lookPitch;
  }

  /** A thumb steers coarsely: it is led the last bit, and spared the second button. */
  private help(dt: number): void {
    this.heldS = Math.max(0, this.heldS - dt);
    let aside: number | null = this.target && Math.abs(this.aside) < LEAN.within ? this.aside : null;
    if (aside === null)
      for (const e of this.hostiles()) {
        const c = entityCenter(e);
        const [dx, dz] = [c.x / S - this.fpv.x, c.y / S - this.fpv.z];
        const off = turnBetween(this.lookYaw, Math.atan2(dz, dx));
        if (Math.hypot(dx, dz) <= LEAN.reach && Math.abs(off) < Math.abs(aside ?? LEAN.within)) aside = off;
      }
    if (aside === null) return void (this.straightS = 0);
    const most = (this.heldS > 0 ? LEAN.held : LEAN.most) * dt;
    this.lookYaw += Math.max(-most, Math.min(most, aside * LEAN.pull * dt));
    this.straightS = Math.abs(aside) < SELF_BOOST.aside ? this.straightS + dt : 0;
    if (this.straightS > SELF_BOOST.afterS && this.to > SELF_BOOST.from && this.to < Infinity) this.boost();
  }

  /** The camera of the view from above; `still`: it does not drift. */
  orbit(still: boolean): { x: number; z: number; yaw: number; reach: number; rise: number } {
    const { x, z } = this.place;
    return { x, z, yaw: this.fpv.yaw + Math.PI - ABOVE.aside - (still ? 0 : this.phaseS * ABOVE.drift), reach: ABOVE.reach, rise: ABOVE.rise };
  }
}
