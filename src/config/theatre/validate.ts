/** Whether a theatre's data fits its map (docs/theatre-design.md, section 6). For the map generator and the checks, not for a match. */
import type { StructureDefinition } from '../structures';
import type { UnitDefinition } from '../units';
import { MAP_TILE_CHARS, PASSABLE_MAP_TILES, type MapDefinition } from '../maps/types';
import { THEATRE_STRUCTURES, THEATRE_UNITS } from './forces';
import type { SiteSpec, TheatreDefinition } from './types';
import { ZONE_HOME, ZONE_NONE } from './zones';

const MAX_STATES = 14;
/** What a side may build stands at most this far from an own structure. */
const BUILD_REACH = 10;
/** Tiles a base must offer for batteries and forward bases within that reach. */
const LEAST_ROOM = 16;

const typeOf = (site: SiteSpec): StructureDefinition | undefined => (THEATRE_STRUCTURES as Readonly<Record<string, StructureDefinition>>)[site.typeId];
export const isAfloat = (site: SiteSpec): boolean => typeOf(site)?.placement === 'water';
const swims = (unitTypeId: string) => (THEATRE_UNITS as Readonly<Record<string, UnitDefinition>>)[unitTypeId]?.movement === 'naval';

export function siteTiles(site: SiteSpec): [number, number][] {
  const { w, h } = typeOf(site)?.footprint ?? { w: 0, h: 0 };
  return Array.from({ length: w * h }, (_, i) => [site.x + (i % w), site.y + Math.floor(i / w)]);
}

/** 4-connected regions of tiles with the same key: a number for each tile, -1 where the key is null. */
function regions(width: number, height: number, keyAt: (x: number, y: number) => string | null): Int32Array {
  const out = new Int32Array(width * height).fill(-1);
  let next = 0;
  for (let start = 0; start < out.length; start++) {
    const key = keyAt(start % width, Math.floor(start / width));
    if (out[start] !== -1 || key === null) continue;
    const open = [start];
    out[start] = next;
    for (let i = open.pop(); i !== undefined; i = open.pop()) {
      const x = i % width;
      const y = Math.floor(i / width);
      for (const [u, v] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]]) {
        const j = v * width + u;
        if (u < 0 || v < 0 || u >= width || v >= height || out[j] !== -1 || keyAt(u, v) !== key) continue;
        out[j] = next;
        open.push(j);
      }
    }
    next++;
  }
  return out;
}

/** Problems as text; none = the theatre can be played on this map. */
export function validateTheatre(theatre: TheatreDefinition, map: MapDefinition): string[] {
  const { width, height, rows, zones } = map;
  const problems: string[] = [];
  const expect = (ok: boolean, problem: string) => void (ok || problems.push(problem));
  if (!zones || zones.length !== height || zones.some((r) => r.length !== width)) return [`the zones are not ${height} rows of ${width}`];

  expect(theatre.mapId === map.id, `the theatre is for map ${theatre.mapId}, not ${map.id}`);
  expect(theatre.states.length <= MAX_STATES, `${theatre.states.length} states, at most ${MAX_STATES}`);
  for (const [what, list] of Object.entries({ state: theatre.states, site: theatre.sites, lane: theatre.lanes })) {
    const ids = list.map((e) => e.id);
    expect(new Set(ids).size === ids.length, `two of the ${what}s have the same id`);
  }
  const stateOf = new Map(theatre.states.map((s) => [s.id, s]));
  const hasLane = (id: string) => theatre.lanes.some((l) => l.id === id);
  const chars = [...ZONE_HOME, ...theatre.states.map((s) => s.mapChar)];
  expect(new Set([ZONE_NONE, ...chars]).size === chars.length + 1, 'two countries share a zone character');
  for (const c of new Set(zones.join(''))) expect(c === ZONE_NONE || chars.includes(c), `zone character '${c}' belongs to nobody known`);

  const zoneAt = (x: number, y: number) => zones[y]?.[x] ?? ZONE_NONE;
  const isSea = (x: number, y: number) => rows[y]?.[x] === MAP_TILE_CHARS.WATER || rows[y]?.[x] === MAP_TILE_CHARS.RIVER;
  const isGround = (x: number, y: number) => PASSABLE_MAP_TILES.has(rows[y]?.[x] ?? '');
  const waters = regions(width, height, (x, y) => (isSea(x, y) ? 'sea' : null));
  const grounds = regions(width, height, (x, y) => (isGround(x, y) ? 'ground' : null));
  const sea = waters[theatre.lanes[0].y * width + theatre.lanes[0].x];
  const atSea = (x: number, y: number) => sea !== -1 && waters[y * width + x] === sea;

  const taken = new Map<number, string>();
  for (const site of theatre.sites) {
    if (!typeOf(site)) {
      problems.push(`${site.id}: no structure is called ${site.typeId}`);
      continue;
    }
    const side = theatre.sides.findIndex((s) => s.countryId === site.owner);
    const state = site.stateId === null ? undefined : stateOf.get(site.stateId);
    expect(site.owner === null || side !== -1, `${site.id}: ${site.owner} is no side`);
    expect(site.stateId === null || state !== undefined, `${site.id}: there is no state ${site.stateId}`);
    expect(site.owner !== null || state !== undefined, `${site.id}: belongs to nobody`);
    const zone = state?.mapChar ?? ZONE_HOME[side];
    for (const [x, y] of siteTiles(site)) {
      const at = `${site.id}: tile ${x},${y}`;
      expect(isAfloat(site) ? atSea(x, y) && rows[y][x] === MAP_TILE_CHARS.WATER : rows[y]?.[x] === MAP_TILE_CHARS.LAND, `${at} is '${rows[y]?.[x]}'`);
      if (!isAfloat(site)) expect(zoneAt(x, y) === zone, `${at} lies in zone '${zoneAt(x, y)}', not '${zone}'`);
      expect(!taken.has(y * width + x), `${at} is also taken by ${taken.get(y * width + x)}`);
      taken.set(y * width + x, site.id);
    }
  }

  // Around every base there is room for what defends it: ground of its country, near enough to build on.
  for (const site of theatre.sites) {
    if (site.typeId === 'sea_post' || (site.stateId === null && theatre.sides.find((s) => s.countryId === site.owner)?.offMap)) continue;
    const zone = stateOf.get(site.stateId ?? '')?.mapChar ?? ZONE_HOME[theatre.sides.findIndex((s) => s.countryId === site.owner)];
    let room = 0;
    for (let y = site.y - BUILD_REACH; y <= site.y + BUILD_REACH; y++) for (let x = site.x - BUILD_REACH; x <= site.x + BUILD_REACH; x++) if (zoneAt(x, y) === zone && rows[y][x] === MAP_TILE_CHARS.LAND && !taken.has(y * width + x)) room++;
    expect(room >= LEAST_ROOM, `${site.id}: only ${room} free tiles to build on around it`);
  }

  // A country's ground is one piece: every stretch of it, exclaves apart, can be crossed from end to end.
  const masses = regions(width, height, (x, y) => (zoneAt(x, y) === ZONE_NONE ? null : zoneAt(x, y)));
  const pieces = new Map<string, Map<number, number>>();
  for (let i = 0; i < width * height; i++) {
    const zone = zones[Math.floor(i / width)][i % width];
    if (zone === ZONE_NONE || grounds[i] === -1) continue;
    const key = `${zone}, part ${masses[i]},`;
    const found = pieces.get(key) ?? new Map<number, number>();
    pieces.set(key, found.set(grounds[i], i));
  }
  for (const [key, found] of pieces) expect(found.size === 1, `zone ${key} is ${found.size} pieces of ground, near ${[...found.values()].map((i) => `${i % width},${Math.floor(i / width)}`).join(' and ')}`);

  for (const state of theatre.states) {
    expect(state.laneId === null || hasLane(state.laneId), `${state.id}: there is no lane ${state.laneId}`);
    expect(zones.some((r) => r.includes(state.mapChar)), `${state.id} has no ground on the map`);
    expect(theatre.sites.some((s) => s.owner === null && s.stateId === state.id), `${state.id} has no base to grant`);
    expect(state.standing.every((n) => Number.isInteger(n) && Math.abs(n) <= 100), `${state.id}: standing must be -100..100`);
  }
  for (const lane of theatre.lanes) expect(atSea(lane.x, lane.y), `lane ${lane.id}: its middle is not on the sea all ships share`);
  theatre.sides.forEach((side, i) => {
    const { x, y } = side.home;
    expect(map.spawns[i]?.x === x && map.spawns[i].y === y && map.spawns[i].home === side.countryId, `the map does not start ${side.countryId} at its home`);
    expect(side.offMap || (zoneAt(x, y) === ZONE_HOME[i] && isGround(x, y)), `the home of ${side.countryId} is not on its own ground`);
    for (const u of side.units) {
      expect(swims(u.typeId) ? atSea(u.x, u.y) : isGround(u.x, u.y) && zoneAt(u.x, u.y) === ZONE_HOME[i], `${side.countryId}: ${u.typeId} starts on the wrong ground at ${u.x},${u.y}`);
      expect(!taken.has(u.y * width + u.x), `${side.countryId}: ${u.typeId} starts inside ${taken.get(u.y * width + u.x)}`);
    }
    for (const e of side.exports) expect(hasLane(e.laneId) && (e.siteId === null || theatre.sites.some((s) => s.id === e.siteId && s.owner === side.countryId)), `export ${e.id}: its site or lane does not exist`);
    for (const g of side.startGrants) expect(stateOf.has(g.stateId), `${side.countryId} starts with a grant of ${g.stateId}, which does not exist`);
    expect(side.purses.length === 8, `${side.countryId}: ${side.purses.length} purses`);
  });
  return problems;
}
