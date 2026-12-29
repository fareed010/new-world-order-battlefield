/**
 * FPV drones as a person commands them from above (MatchConfig.drones): which team answers, what the cursor says before he pays,
 * who hunts him, and how a flight ended. Pure: it reads the match and says words. Nothing here comes from behind the fog: a
 * target, a jammer or a shooter his nation does not see is not named (__checks__/droneDesk.ts).
 */

import { DRONE_TEAM } from '@/config/arsenal';
import { mayHit, plainReach } from '@/config/reach';
import { SUBTILES_PER_TILE, type Entity, type FlightEnd, type Forecast, type Simulation } from '@/engine';
import type { EntityId, PlayerId } from '@/shared/types';
import { CTA, HOSTILE, READY, WARN } from './hudInk';
import { ownEntities, seenEntities } from './known';
import { rightClickOrder } from './relations';
import { isEntityVisibleTo } from './renderer';

const HALF = SUBTILES_PER_TILE >> 1;
/** For so long after its last launch a team asks whether it should go on, in ticks. */
const AGAIN_TICKS = 400;

type May = (e: Entity) => boolean;

/** The launch of a drone team's weapon; undefined for everybody else. */
const launchOf = (sim: Simulation, e: Entity) => (e.kind === 'unit' ? sim.getUnitDef(e)?.weapon?.sends : undefined);
export const isDroneTeam = (sim: Simulation, e: Entity): boolean => launchOf(sim, e) !== undefined;

/** The nation's teams that this seat may command. */
export const droneTeams = (sim: Simulation, nationId: PlayerId, may: May): Entity[] =>
  sim.config.drones ? ownEntities(sim, nationId).filter((e) => e.hp > 0 && e.transportId === null && isDroneTeam(sim, e) && may(e)) : [];

const airborne = (sim: Simulation, nationId: PlayerId): Entity[] => ownEntities(sim, nationId).filter((e) => e.flight && !e.flight.end);

/** Teams that would launch at once: no drone in the air and no target of their own. */
export function readyTeams(sim: Simulation, nationId: PlayerId, may: May): Entity[] {
  const away = new Set(airborne(sim, nationId).map((d) => d.flight!.teamId));
  return droneTeams(sim, nationId, may).filter((t) => !away.has(t.id) && t.order !== 'attack');
}

/** Tiles from a team at which it launches: half a tile more than its card says, as every weapon. */
export const reachOf = (sim: Simulation, team: Entity): number => {
  const w = sim.getUnitDef(team)?.weapon;
  return w ? plainReach(w) + 0.5 : 0;
};

/** What a drone sent at it would do, or null where none may be sent. */
export const targetFor = (sim: Simulation, team: Entity, target: Entity): Forecast | null => {
  const w = sim.getUnitDef(team)?.weapon;
  return w && mayHit(w, target) ? sim.droneForecast(team.id, target.id) : null;
};

const RANK: Readonly<Record<Forecast['says'], number>> = { through: 0, far: 1, jammed: 2 };

/** Of these the one that answers: the nearest of those whose drone gets through, before any that must walk or would be jammed. */
export function answers(sim: Simulation, teams: readonly Entity[], target: Entity): { team: Entity; forecast: Forecast } | null {
  let best: { team: Entity; forecast: Forecast; rank: number; gap: number } | null = null;
  for (const team of teams) {
    const forecast = targetFor(sim, team, target);
    if (!forecast) continue;
    const rank = forecast.jammed ? RANK.jammed : RANK[forecast.says];
    const gap = Math.hypot(team.x - target.x, team.y - target.y);
    if (!best || rank < best.rank || (rank === best.rank && gap < best.gap)) best = { team, forecast, rank, gap };
  }
  return best;
}

/** What a ready team has most to do with, for a look before the click: the enemy in sight nearest to a team whose drone gets through to it, else the first team itself. */
export function droneScene(sim: Simulation, nationId: PlayerId, may: May): Entity | null {
  const teams = readyTeams(sim, nationId, may);
  let best: { at: Entity; rank: number; gap: number } | null = null;
  for (const e of seenEntities(sim, sim.getVisibility(nationId), nationId)) {
    if (e.hp <= 0 || rightClickOrder(sim, nationId, e.ownerId) !== 'ATTACK') continue;
    const a = answers(sim, teams, e);
    if (!a || a.forecast.jammed) continue;
    const rank = RANK[a.forecast.says];
    const gap = Math.hypot(a.team.x - e.x, a.team.y - e.y);
    if (!best || rank < best.rank || (rank === best.rank && gap < best.gap)) best = { at: e, rank, gap };
  }
  return best && best.rank === RANK.through ? best.at : (teams[0] ?? null);
}

/** What stands at the cursor before anybody pays. */
export function forecastWords({ says, tiles, jammed }: Forecast): { text: string; color: string } {
  if (says === 'through') return { text: 'Gets through', color: READY };
  if (says === 'jammed') return { text: 'Will be jammed', color: HOSTILE };
  const far = `${tiles} ${tiles === 1 ? 'tile' : 'tiles'} too far`;
  return jammed ? { text: `${far}, then jammed`, color: HOSTILE } : { text: far, color: WARN };
}

// ---------------------------------------------------------------------------
// The button
// ---------------------------------------------------------------------------

export interface HudDrones {
  ready: number;
  all: number;
  /** The next click on an enemy sends one. */
  aiming: boolean;
  /** A few words under the button. */
  status: string;
  /** Why pressing it does nothing now; null = it can be pressed. */
  why: string | null;
  /** A team has sent all it was told to, and its target still stands. */
  again: { teamId: EntityId; targetId: EntityId; text: string } | null;
}

/** Null without the rule and without a team: then nothing of this is on the screen. */
export function dronesHud(sim: Simulation, nationId: PlayerId, may: May, aiming: boolean): HudDrones | null {
  const teams = droneTeams(sim, nationId, may);
  if (!teams.length) return null;
  const ready = readyTeams(sim, nationId, may).length;
  const { cost, count } = launchOf(sim, teams[0])!;
  const poor = sim.fundsFor(nationId, DRONE_TEAM.id) < cost;
  const flying = airborne(sim, nationId).length > 0;
  const why = ready === 0 ? (flying ? (count > 1 ? 'Your drones are still in the air' : 'Your drone is still in the air') : 'Your drone team is on its way to a target') : poor ? count > 1 ? `${count} drones cost $${cost}` : `A drone costs $${cost}` : null;
  const status = aiming ? 'Pick an enemy' : ready === 0 ? (flying ? 'In the air' : 'On its way') : poor ? `Need $${cost}` : 'Ready';
  return { ready, all: teams.length, aiming, status, why, again: againOf(sim, nationId, teams) };
}

function againOf(sim: Simulation, nationId: PlayerId, teams: readonly Entity[]): HudDrones['again'] {
  let last: Entity | null = null;
  for (const t of teams) {
    const { launches } = t;
    const { most } = launchOf(sim, t)!;
    if (!launches || launches.sent < most || t.order === 'attack' || sim.state.tick - t.lastFireTick > AGAIN_TICKS) continue;
    const target = sim.getEntity(launches.targetId);
    if (!target || !targetFor(sim, t, target)) continue;
    if (!last || t.lastFireTick > last.lastFireTick) last = t;
  }
  return last && { teamId: last.id, targetId: last.launches!.targetId, text: `${last.launches!.sent * launchOf(sim, last)!.count} sent. Again?` };
}

/** On the plate of a team that is selected by itself. */
export function teamHint(sim: Simulation, team: Entity, how: 'tap' | 'click' | 'right-click'): string | null {
  const sends = launchOf(sim, team);
  if (!sends) return null;
  const { count, most, cost } = sends;
  if (team.order === 'attack' && team.launches) return `${team.launches.sent * count} of ${most * count} drones sent · X stops`;
  return `${how[0].toUpperCase()}${how.slice(1)} an enemy: up to ${most * count} drones, ${count > 1 ? `${count} for $${cost}` : `$${cost} each`}`;
}

// ---------------------------------------------------------------------------
// The one who is hunted, and how it ended
// ---------------------------------------------------------------------------

/** What a person calls this unit of his: with a number where he has several, in the order in which he got them. */
export function calledBy(sim: Simulation, e: Entity): string {
  const name = (e.kind === 'unit' ? sim.getUnitDef(e)?.name : sim.getStructureDef(e)?.name) ?? 'Unit';
  const alike = ownEntities(sim, e.ownerId).filter((o) => o.typeId === e.typeId && o.kind === e.kind && o.hp > 0);
  return alike.length > 1 ? `${name} ${alike.findIndex((o) => o.id === e.id) + 1}` : name;
}

export interface DroneNews {
  kind: 'drone_near' | 'drone_end';
  /** Null: it is seen and heard, and nobody here has to know. */
  text: string | null;
  /** Subtiles: what it is about. */
  x: number;
  y: number;
  /** Where the drone is, and its way of ending. */
  drone: { x: number; y: number; id: EntityId };
  /** Its way, a unit vector. */
  way: { x: number; y: number };
  end: FlightEnd['why'] | null;
}

/** A flight this nation knows of, and what its target is called. */
interface Watched {
  mine: boolean;
  target: string;
}

/** Drones of one nation since the battle began, for its report. */
export interface DroneTally {
  launched: number;
  hit: number;
  shot: number;
}

/** What a hit did to one that still stands, as far as it is seen. `side`: null = it makes no difference there. */
interface HitSeen {
  side: FlightEnd['side'] | null;
  left: number;
}

/** Told every tick, as a drone that is over is there for one tick only. */
export class DroneWatch {
  private readonly flights = new Map<EntityId, Watched>();
  private readonly warned = new Set<EntityId>();
  private readonly counted = new Set<EntityId>();
  readonly tally: DroneTally = { launched: 0, hit: 0, shot: 0 };

  constructor(
    private readonly sim: Simulation,
    private readonly nationId: PlayerId,
  ) {}

  private lastTick = -1;

  /** `shots`: a gun that is seen fired at a drone since the last call. */
  step(): { news: DroneNews[]; shots: { gun: Entity; drone: Entity }[] } {
    const { sim, nationId, lastTick } = this;
    const [news, shots]: [DroneNews[], { gun: Entity; drone: Entity }[]] = [[], []];
    this.lastTick = sim.state.tick;
    if (!sim.config.drones) return { news, shots };
    const vis = sim.getVisibility(nationId);
    for (const d of seenEntities(sim, vis, nationId)) {
      if (d.droneShot && d.droneShot.tick >= lastTick && d.droneShot.tick < sim.state.tick) {
        const drone = sim.getEntity(d.droneShot.targetId);
        if (drone) shots.push({ gun: d, drone });
      }
      const f = d.flight;
      if (!f) continue;
      const mine = d.ownerId === nationId;
      if (mine && !this.counted.has(d.id)) {
        this.counted.add(d.id);
        this.tally.launched++;
      }
      const target = d.targetId === null ? undefined : sim.getEntity(d.targetId);
      const hunted = !mine && !!target && target.hp > 0 && target.ownerId === nationId;
      if (target && target.hp > 0 && (mine ? isEntityVisibleTo(sim, vis, nationId, target) : hunted)) this.flights.set(d.id, { mine, target: this.nameOf(target) });
      const at = { x: d.x, y: d.y, id: d.id };
      const far = Math.hypot(d.x - d.prevX, d.y - d.prevY) || 1;
      const way = { x: (d.x - d.prevX) / far, y: (d.y - d.prevY) / far };
      if (!f.end && hunted && f.lit && !this.warned.has(d.id)) {
        this.warned.add(d.id);
        const c = middleOf(target!);
        news.push({ kind: 'drone_near', text: `Drone at ${calledBy(sim, target!)}`, ...c, drone: at, way, end: null });
      }
      if (!f.end) continue;
      const known = this.flights.get(d.id);
      const by = f.end.otherId === undefined ? undefined : sim.getEntity(f.end.otherId);
      const shooter = by && f.end.why === 'shot' && isEntityVisibleTo(sim, vis, nationId, by) ? this.nameOf(by) : null;
      const text = mine ? endWords(f.end.why, known?.target ?? null, shooter, by && by.hp > 0 ? this.hitSeen(by, f.end, vis) : null) : this.warned.has(d.id) ? SAVED[f.end.why] : undefined;
      news.push({ kind: 'drone_end', text: text ?? null, x: d.x, y: d.y, drone: at, way, end: f.end.why });
      if (mine && f.end.why === 'hit') this.tally.hit++;
      if (mine && f.end.why === 'shot') this.tally.shot++;
      this.flights.delete(d.id);
      this.warned.delete(d.id);
    }
    return { news, shots };
  }

  private hitSeen(e: Entity, end: FlightEnd, vis: Uint8Array): HitSeen | 'unseen' {
    if (!isEntityVisibleTo(this.sim, vis, this.nationId, e)) return 'unseen';
    const armored = e.kind === 'unit' && (this.sim.getUnitDef(e)?.armorClass ?? 'none') !== 'none';
    return { side: armored ? end.side : null, left: Math.min(99, Math.max(1, Math.round((e.hp * 100) / e.maxHp))) };
  }

  private nameOf(e: Entity): string {
    if (e.ownerId === this.nationId) return calledBy(this.sim, e);
    return (e.kind === 'unit' ? this.sim.getUnitDef(e)?.name : this.sim.getStructureDef(e)?.name) ?? 'target';
  }
}

const middleOf = (e: Entity): { x: number; y: number } => ({ x: e.x + (e.kind === 'structure' ? e.tileW * HALF : 0), y: e.y + (e.kind === 'structure' ? e.tileH * HALF : 0) });

const SIDE_WORD = { front: 'front', flank: 'side', rear: 'rear' } as const;

/** One plain line for each way a flight of one's own ends. `stands`: what it hit is still there; null = it is not. */
export function endWords(why: FlightEnd['why'], target: string | null, shooter: string | null, stands: HitSeen | 'unseen' | null): string {
  switch (why) {
    case 'hit':
      if (!target) return 'Drone hit its target';
      if (!stands) return `Drone destroyed ${target}`;
      return stands === 'unseen' ? `Drone hit ${target}` : `Drone hit ${target}: ${stands.side ? `${SIDE_WORD[stands.side]}, ` : ''}${stands.left}% left`;
    case 'stopped':
      return `${target ?? 'Its target'} stopped the drone: send another`;
    case 'shot':
      return shooter ? `Drone shot down by ${shooter}` : 'Drone shot down';
    case 'slipped':
      return `Drone missed${target ? ` ${target}` : ''}`;
    case 'battery':
      return 'Drone lost: battery empty';
    case 'jammed':
      return 'Drone lost: jammed';
    case 'far':
      return 'Drone lost: too far from its team';
    case 'crew':
      return 'Drone lost: its team is gone';
  }
}

/** To the one it was sent at. A hit has a line of its own already: the unit under attack, or lost. */
const SAVED: Readonly<Partial<Record<FlightEnd['why'], string>>> = {
  stopped: 'Enemy drone stopped',
  shot: 'Enemy drone shot down',
  slipped: 'Enemy drone missed',
  battery: 'Enemy drone fell',
  jammed: 'Enemy drone jammed',
  far: 'Enemy drone fell',
  crew: 'Enemy drone fell',
};

/** How far inside a hostile circle a drone of this nation falls, in tiles: it flies on without a signal for a while. */
export function fallsInside(sim: Simulation, nationId: PlayerId): number | null {
  const units = sim.findPlayer(nationId)?.techTree.units;
  const sends = units?.[DRONE_TEAM.id]?.weapon?.sends;
  const drone = sends && units?.[sends.unit];
  if (!drone?.flight) return null;
  return drone.flight.linkTicks === null ? Infinity : ((drone.flight.linkTicks + 1) * drone.speed) / SUBTILES_PER_TILE;
}

/** The colours of a circle on the ground. */
export const RING = { reach: CTA, jam: HOSTILE } as const;
