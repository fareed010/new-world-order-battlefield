/** The people, machines and buildings of a picture as a match that is never played: entities the render modules draw. */

import { SUBTILES_PER_TILE, Simulation, Visibility, type Entity } from '@/engine';
import { NEW_BATTLE } from '@/config/countries';
import { BASE_STRUCTURES } from '@/config/structures';
import { Color } from 'three';
import { nationAccent } from '@/app/theme/nations';
import { FogMemory } from '@/app/play/[matchId]/game/fogMemory';
import type { WorldInput } from '@/app/play/[matchId]/game3d/frame';
import { TICK_RATE_HZ } from '@/shared/types';
import type { Actor, Building, Poster, Spot } from './poster';
import type { MenuNation } from './posters';

const OWNER = 'menu';
const TICK_MS = 1000 / TICK_RATE_HZ;
/** After a pause the scene goes on where it was. */
const MOST_BEHIND_MS = 250;
/** A match some minutes old, so that nothing counts as just built. */
const FIRST_TICK = 6000;
const TURN = 256;
/** Tiles before the end of a leg at which a driver steers for the next one. */
const CORNER = 0.45;
const NOTHING: readonly never[] = [];
const FIRST_MS = 1000;
/** What passes with every frame drawn before anybody sees one. */
const REHEARSED_MS = 1000 / 60;
/** How the picture's time goes: not at all, by the frame while it is got ready, or as fast as ours. */
export type Pace = 'still' | 'rehearsing' | 'live';

/** From the picture's frame to the map, in tiles. */
export function placer({ origin, yaw }: Pick<Poster, 'origin' | 'yaw'>): (spot: Spot) => { x: number; z: number } {
  const a = (yaw * Math.PI) / 180;
  const [c, s] = [Math.cos(a), Math.sin(a)];
  return ([ahead, right]) => ({ x: origin[0] + c * ahead - s * right, z: origin[1] + s * ahead + c * right });
}

/** Nobody else plays this match: its state is set by hand here. */
type Played = Omit<Simulation['state'], 'tick' | 'entities'> & { tick: number; entities: Entity[] };

/** The nation's accent as paint that has seen weather: at eye level a screen colour looks like plastic. */
function paintOf(nation: MenuNation): string {
  const c = new Color(nationAccent(nation));
  const { h, s, l } = c.getHSL({ h: 0, s: 0, l: 0 });
  return `#${c.setHSL(h, s * 0.55, l * 0.55).getHexString()}`;
}

/** Entity ids: the buildings first. */
export const actorId = (poster: Poster, index: number): number => poster.buildings.length + index + 1;

interface Driver {
  readonly unit: Entity;
  readonly route: readonly { x: number; z: number }[];
  /** Tiles per tick. */
  readonly step: number;
  leg: number;
}

export class Cast {
  readonly sim: Simulation;
  private readonly state: Played;
  private readonly input: WorldInput;
  private readonly drivers: Driver[] = [];
  private lastMs = -1;
  private owedMs = 0;
  /** The picture's own time: it starts at the same moment every time, so the first picture is always the still's. */
  private clockMs = FIRST_MS;

  constructor(nation: MenuNation, poster: Poster, reducedMotion: boolean) {
    const sim = new Simulation({
      ...NEW_BATTLE,
      matchId: 'menu',
      matchSeed: 1,
      tickRateHz: TICK_RATE_HZ,
      inputDelayTicks: 1,
      mapId: poster.map,
      players: [{ id: OWNER, name: 'Commander', slot: 0, countryId: nation }],
    });
    this.state = sim.state as Played;
    const { state } = this;
    const [player] = state.players;
    const unit = state.entities.find((e) => e.kind === 'unit' && e.ownerId === OWNER)!;
    const structure = state.entities.find((e) => e.kind === 'structure' && e.ownerId === OWNER)!;
    // Only what is on show has to be modelled.
    player.techTree = { ...player.techTree, unitIds: [...new Set(poster.actors.map((a) => a.type))] };
    state.structureGrid.fill(0);
    state.tick = FIRST_TICK;

    const place = placer(poster);
    const built = poster.buildings.map((b, i) => this.building(b, i + 1, structure, place));
    const manned = poster.actors.map((a, i) => this.actor(a, actorId(poster, i), unit, place, poster.yaw));
    // What guns point at is nobody anyone sees.
    const marks = poster.actors.flatMap((a, i): Entity[] => {
      if (!a.aims) return [];
      const { x, z } = place(a.aims);
      const mark: Entity = { ...unit, id: 1000 + i, x: Math.round(x * SUBTILES_PER_TILE), y: Math.round(z * SUBTILES_PER_TILE), layer: 'ground' };
      mark.prevX = mark.x;
      mark.prevY = mark.y;
      Object.assign(manned[i], { targetId: mark.id, lastFireTargetId: mark.id, order: 'attack' });
      return [mark];
    });
    state.entities.length = 0;
    state.entities.push(...built, ...manned);
    const byId = new Map([...state.entities, ...marks].map((e) => [e.id, e]));
    this.sim = Object.create(sim, { getEntity: { value: (id: number) => byId.get(id) } }) as Simulation;

    const accent = paintOf(nation);
    this.input = {
      dpr: 1,
      cam: { x: 0, y: 0, zoom: 1, viewW: 1, viewH: 1 },
      sim: this.sim,
      localNationId: OWNER,
      vis: new Uint8Array(state.width * state.height).fill(Visibility.Visible),
      memory: new FogMemory(OWNER),
      alpha: 0,
      selection: new Set(),
      colorOf: () => accent,
      placement: null,
      dragRect: null,
      markers: [],
      deathFx: NOTHING,
      reducedMotion,
      nowMs: 0,
    };
  }

  private building({ type, at, health = 1 }: Building, id: number, like: Entity, place: ReturnType<typeof placer>): Entity {
    const { state } = this;
    const def = BASE_STRUCTURES[type];
    const { w, h } = def.footprint;
    const { x, z } = place(at);
    const [tx, tz] = [Math.round(x - w / 2), Math.round(z - h / 2)];
    for (let dz = 0; dz < h; dz++) for (let dx = 0; dx < w; dx++) state.structureGrid[(tz + dz) * state.width + tx + dx] = id;
    const [px, py] = [tx * SUBTILES_PER_TILE, tz * SUBTILES_PER_TILE];
    return { ...like, id, typeId: type, x: px, y: py, prevX: px, prevY: py, tileW: w, tileH: h, maxHp: def.hp, hp: Math.max(1, Math.round(def.hp * health)), productionQueue: [], productionSeats: [] };
  }

  private actor({ type, at, turn, route, speed = 0.6 }: Actor, id: number, like: Entity, place: ReturnType<typeof placer>, yaw: number): Entity {
    const def = this.state.players[0].techTree.units[type];
    if (!def) throw new Error(`${type} is not in this nation's army`);
    const { x, z } = place(at);
    const [px, py] = [Math.round(x * SUBTILES_PER_TILE), Math.round(z * SUBTILES_PER_TILE)];
    const heading = Math.round(((yaw + turn) / 360) * TURN) & (TURN - 1);
    const air = def.category === 'aircraft';
    const unit: Entity = {
      ...like, id, typeId: type, category: def.category, layer: air ? 'air' : 'ground', naval: false,
      x: px, y: py, prevX: px, prevY: py, heading, facing: Math.round(heading / 32) & 7,
      hp: def.hp, maxHp: def.hp, lastFireTick: -1, lastFireTargetId: null, targetId: null,
      // An aircraft with nothing to do would look for a place to land.
      order: route || air ? 'move' : 'idle',
      // Nobody shoots here: the lamps of active protection are off, as this near they outshine the picture.
      guard: { left: 0, fullAt: Infinity },
    };
    if (route) this.drivers.push({ unit, route: route.map(place), step: speed / TICK_RATE_HZ, leg: 0 });
    return unit;
  }

  private step(): void {
    this.state.tick++;
    for (const d of this.drivers) {
      const { unit, route } = d;
      unit.prevX = unit.x;
      unit.prevY = unit.y;
      const to = route[d.leg];
      const [dx, dz] = [to.x - unit.x / SUBTILES_PER_TILE, to.z - unit.y / SUBTILES_PER_TILE];
      const left = Math.hypot(dx, dz);
      if (left < CORNER) d.leg = (d.leg + 1) % route.length;
      const k = (Math.min(d.step, left) / Math.max(left, 1e-6)) * SUBTILES_PER_TILE;
      unit.x += Math.round(dx * k);
      unit.y += Math.round(dz * k);
      unit.heading = Math.round((Math.atan2(dz, dx) / (2 * Math.PI)) * TURN) & (TURN - 1);
      unit.facing = Math.round(unit.heading / 32) & 7;
    }
  }

  /** The picture as it is now. Until it is live nobody moves off, so that it is still the one of the still. */
  frame(nowMs: number, pace: Pace): WorldInput {
    const passed = pace === 'live' && this.lastMs >= 0 ? Math.min(MOST_BEHIND_MS, nowMs - this.lastMs) : 0;
    this.lastMs = nowMs;
    this.clockMs += pace === 'rehearsing' ? REHEARSED_MS : passed;
    this.owedMs += passed;
    for (; this.owedMs >= TICK_MS; this.owedMs -= TICK_MS) this.step();
    this.input.alpha = this.owedMs / TICK_MS;
    this.input.nowMs = this.clockMs;
    return this.input;
  }
}
