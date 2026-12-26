/**
 * The maps of World Crisis (docs/theatre-design.md, sections 6 and 20): every site stands on the ground it needs, real towns lie
 * in their own country, the strait is as narrow as it should be, armies can walk between all bases on the mainland, and every
 * chair has at least three cards to play once its side has its first base abroad.
 */
import { EARTH_MAP_IDS, THEATRE_MAP_CATALOG, THEATRE_MAP_IDS, getMapDefinition, isBattlefieldId, isMapId, type MapDefinition } from '@/config/maps';
import { SUBTILES_PER_TILE, Simulation } from '@/engine';
import { lonLatToTile } from '@/config/maps/georef';
import { reachableFrom } from '@/config/maps/validate';
import { THEATRE_BUILDS, THEATRE_BUILDS_ABROAD, THEATRE_STRUCTURES, THEATRE_UNITS } from '@/config/theatre/forces';
import { THEATRES, matchConfigFor } from '@/config/theatre';
import type { FlightKind, SiteSpec, TheatreDefinition } from '@/config/theatre/types';
import { isAfloat, validateTheatre } from '@/config/theatre/validate';

/** Towns a few tiles or more from any border, and whose they are. */
const TOWNS: readonly (readonly [name: string, lon: number, lat: number, zone: string])[] = [
  ['Tehran', 51.39, 35.69, 'r'], ['Isfahan', 51.67, 32.65, 'r'], ['Shiraz', 52.53, 29.59, 'r'], ['Mashhad', 59.6, 36.3, 'r'], ['Bandar Abbas', 56.27, 27.25, 'r'],
  ['Baghdad', 44.37, 33.31, 'i'], ['Nasiriyah', 46.26, 31.04, 'i'], ['Kuwait City', 47.95, 29.3, 'k'], ['Riyadh', 46.72, 24.69, 's'], ['Dammam', 50.0, 26.4, 's'],
  ['Manama', 50.55, 26.15, 'b'], ['Doha', 51.45, 25.29, 'q'], ['Abu Dhabi', 54.5, 24.35, 'e'], ['Muscat', 58.4, 23.55, 'o'], ['Nizwa', 57.53, 22.93, 'o'],
  ['Turbat', 63.05, 26.0, 'p'], ['Farah', 62.11, 32.37, 'a'], ['Tejen', 60.5, 37.35, 't'],
];
/** Tiles of open water between Iran and the far shore at the narrowest place near the strait's lane. */
const STRAIT = { least: 4, most: 7, near: 16 };

function fail(msg: string): never {
  console.error(`FAIL: theatreMap: ${msg}`);
  process.exit(1);
}

function checkTowns(def: TheatreDefinition, map: MapDefinition): void {
  for (const [name, lon, lat, zone] of TOWNS) {
    const [x, y] = lonLatToTile('gulf', lon, lat).map(Math.floor);
    const near = [-1, 0, 1].flatMap((dy) => [-1, 0, 1].map((dx) => map.zones![y + dy]?.[x + dx]));
    if (!near.includes(zone)) fail(`${def.id}: ${name} at ${x},${y} is in zone '${map.zones![y]?.[x]}', not '${zone}'`);
  }
}

function checkStrait(def: TheatreDefinition, map: MapDefinition): number {
  const lane = def.lanes.find((l) => l.id === 'hormuz')!;
  const shore = (zones: string) => {
    const out: [number, number][] = [];
    for (let y = lane.y - STRAIT.near; y <= lane.y + STRAIT.near; y++) for (let x = lane.x - STRAIT.near; x <= lane.x + STRAIT.near; x++) if (zones.includes(map.zones![y]?.[x] ?? '.')) out.push([x, y]);
    return out;
  };
  const south = shore('oe');
  let least = Infinity;
  for (const [x, y] of shore('r')) for (const [u, v] of south) least = Math.min(least, Math.max(Math.abs(u - x), Math.abs(v - y)) - 1);
  if (least < STRAIT.least || least > STRAIT.most) fail(`${def.id}: the strait is ${least} tiles wide, not ${STRAIT.least} to ${STRAIT.most}`);
  return least;
}

/** From the first army base an army reaches every base on the mainland; those on islands need ships. */
function checkRoads(def: TheatreDefinition, map: MapDefinition): void {
  const from = def.sites.find((s) => s.typeId === 'army_base')!;
  const reach = reachableFrom(map, from.x, from.y);
  for (const s of def.sites) {
    if (isAfloat(s) || s.typeId === 'sea_post' || s.typeId === 'oil_terminal' || s.typeId.startsWith('sam_')) continue;
    if (!reach[s.y * map.width + s.x]) fail(`${def.id}: no army can walk from ${from.id} to ${s.id}`);
  }
}

/** The cards each chair of a side can play with these bases (sections 8 and 17), by chair. */
function cardsOf(def: TheatreDefinition, side: number, abroad: string | undefined): Record<string, string[]> {
  const spec = def.sides[side];
  const open = new Set([...spec.startGrants.filter((g) => g.level >= 2).map((g) => g.stateId), abroad]);
  const mine = def.sites.filter((s) => s.owner === spec.countryId || (s.owner === null && open.has(s.stateId ?? '')));
  const mayBuild = !spec.offMap || open.size > 0;
  const bases: readonly Pick<SiteSpec, 'typeId' | 'stateId'>[] = [...mine, ...(mayBuild ? [{ typeId: 'forward_base', stateId: null }] : [])];
  const units = new Set([...spec.units.map((u) => u.typeId), ...bases.flatMap((b) => (b.stateId === null ? undefined : THEATRE_BUILDS_ABROAD[b.typeId]) ?? THEATRE_BUILDS[b.typeId] ?? [])]);
  const launchers = (kind: FlightKind) =>
    bases.some((b) => THEATRE_STRUCTURES[b.typeId as keyof typeof THEATRE_STRUCTURES].launches?.[kind]) || [...units].some((u) => THEATRE_UNITS[u as keyof typeof THEATRE_UNITS]?.duty !== THEATRE_UNITS.destroyer.duty && THEATRE_UNITS[u as keyof typeof THEATRE_UNITS]?.launches?.[kind]) || (units.has('carrier') && !!THEATRE_UNITS.carrier.launches?.[kind]);
  const teams = bases.some((b) => ['air_base', 'forward_base', 'fleet_anchorage'].includes(b.typeId)) || units.has('carrier');
  return {
    defence: mayBuild ? ['sam_point', 'sam_medium', 'sam_long', 'early_radar', 'forward_base'] : [],
    ground: ['rifleman', 'light_tank', 'artillery', 'landing_group'].filter((u) => units.has(u)),
    navy: ['missile_boat', 'destroyer', 'submarine'].filter((u) => units.has(u)),
    air: (['drone', 'cruise', 'ballistic', 'strike_jet', 'fighter'] as const).filter(launchers),
    special: teams ? ['sabotage', 'spot', 'rescue'] : [],
  };
}

function checkCards(def: TheatreDefinition): void {
  def.sides.forEach((side, i) => {
    const held = new Set(side.startGrants.filter((g) => g.level >= 2).map((g) => g.stateId));
    const first = [...def.states].filter((s) => !held.has(s.id)).sort((a, b) => b.standing[i] - a.standing[i])[0]?.id;
    for (const [chair, cards] of Object.entries(cardsOf(def, i, first))) if (cards.length < 3) fail(`${def.id}: ${side.countryId}'s ${chair} chair has only ${cards.join(', ') || 'no cards'} after a base in ${first}`);
  });
}

/** The simulation takes the theatre as it is: every site stands where the definition says, and the war runs. */
function checkStart(def: TheatreDefinition): void {
  const sim = new Simulation(matchConfigFor({ def, matchId: 'THEATRE', matchSeed: 123, tickRateHz: 20, inputDelayTicks: 2, people: [] }));
  const at = (typeId: string, x: number, y: number) => sim.state.entities.some((e) => e.typeId === typeId && e.x === x * SUBTILES_PER_TILE && e.y === y * SUBTILES_PER_TILE);
  for (const s of def.sites) if (!at(s.typeId, s.x, s.y)) fail(`${def.id}: ${s.id} does not stand at ${s.x},${s.y} when the match starts`);
  const owned = sim.state.entities.length;
  for (let t = 0; t < 100; t++) sim.step([]);
  if (sim.state.entities.length < owned) fail(`${def.id}: ${owned - sim.state.entities.length} units or bases are gone after five quiet seconds`);
}

export function checkTheatreMaps(): void {
  for (const id of THEATRE_MAP_IDS) {
    if (!isMapId(id) || isBattlefieldId(id) || !EARTH_MAP_IDS.includes(id)) fail(`${id}: must be a map, but none to choose for a skirmish`);
    const def = Object.values(THEATRES).find((t) => t.mapId === id) ?? fail(`${id}: no theatre is played on it`);
    const map = getMapDefinition(id);
    const entry = THEATRE_MAP_CATALOG.find((m) => m.id === id);
    if (map.id !== id || map.width !== entry?.width || map.height !== entry.height || map.spawns.length !== entry.maxPlayers) fail(`${id}: the catalog and the map do not agree`);
    const problems = validateTheatre(def, map);
    if (problems.length) fail(`${id}:\n  ${problems.join('\n  ')}`);
    // The check itself: a site in the wrong place must be found.
    const moved = { ...def, sites: def.sites.map((s) => (s.id === 'cc_tehran' ? { ...s, x: s.x + 60, y: s.y + 120 } : s)) };
    if (!validateTheatre(moved, map).some((p) => p.startsWith('cc_tehran'))) fail(`${id}: a command centre in the wrong place is not noticed`);
    checkTowns(def, map);
    checkRoads(def, map);
    checkCards(def);
    checkStart(def);
    console.log(`theatreMap: ${id} ${map.width}x${map.height}, ${def.sites.length} sites on the right ground, ${TOWNS.length} towns in their country, strait ${checkStrait(def, map)} tiles wide, 3 or more cards for every chair`);
  }
}
