/**
 * Fog of war at the 3D boundary: render modules draw what FrameBuilder lists, so nothing the 2D renderer
 * hides may be in those lists, and nothing it shows may be missing. Runs a short AI battle.
 */
import { PerspectiveCamera } from 'three';
import { NEUTRAL_OWNER_ID, SUBTILES_PER_TILE, SkirmishHost, Simulation, Visibility, type Entity } from '@/engine';
import { TICK_RATE_HZ } from '@/shared/types';
import { FogMemory } from '../../game/fogMemory';
import type { ShotFx } from '../../game/renderer';
import type { ViewState } from '../contract';
import { CrisisLists, liveContacts, type Contact } from '../crisis';
import { FrameBuilder, type WorldInput } from '../frame';

const failures: string[] = [];
const check = (ok: boolean, what: string) => {
  if (!ok && !failures.includes(what)) failures.push(what);
};

const sim = new Simulation({
  matchId: 'frame-check',
  matchSeed: 7,
  tickRateHz: TICK_RATE_HZ,
  inputDelayTicks: 1,
  mapId: 'random',
  players: [
    { id: 'a', name: 'A', slot: 0, countryId: 'usa' },
    { id: 'b', name: 'B', slot: 1, countryId: 'irn' },
  ],
});
const host = new SkirmishHost(sim, 'a', [
  { playerId: 'a', difficulty: 'hard' },
  { playerId: 'b', difficulty: 'hard' },
]);
const memory = new FogMemory('a');
const view: ViewState = { mode: 'command', followId: null, lookYaw: 0, lookPitch: 0, sight: 0, focusX: 0, focusZ: 0, altitude: 0, globeBlend: 0 };
const frame = new FrameBuilder(new PerspectiveCamera(), view, 'high');
const { width } = sim.state;
let hiddenSeen = 0;
let enemySeen = 0;
let rememberedSeen = 0;

const lit = (vis: Uint8Array, e: Entity) => {
  const x0 = Math.floor(e.x / SUBTILES_PER_TILE);
  const y0 = Math.floor(e.y / SUBTILES_PER_TILE);
  for (let y = y0; y < y0 + e.tileH; y++) for (let x = x0; x < x0 + e.tileW; x++) if (vis[y * width + x] === Visibility.Visible) return true;
  return false;
};

for (let i = 0; i < 6000 && sim.state.phase === 'running'; i++) {
  for (const t of host.drainTicks()) sim.step(t.commands);
  host.submit(sim.state.tick + 1, []);
  const vis = sim.getVisibility('a');
  memory.update(sim, vis);
  if (i % 20) continue;
  const input: WorldInput = {
    dpr: 1,
    cam: { x: 0, y: 0, zoom: 1, viewW: 1, viewH: 1 },
    sim,
    localNationId: 'a',
    vis,
    memory,
    alpha: 1,
    selection: new Set(),
    colorOf: () => '#ffffff',
    placement: null,
    dragRect: null,
    markers: [],
    nowMs: i * 50,
  };
  frame.fill(input, 1, 1, 1, null);
  const listed = new Set([...frame.units, ...frame.structures].map((e) => e.id));
  for (const e of sim.state.entities) {
    const shown = e.hp > 0 && e.transportId === null && (e.ownerId === 'a' || lit(vis, e));
    check(listed.has(e.id) === shown, shown ? 'a visible entity is missing from the frame' : 'a hidden entity is in the frame');
    if (e.ownerId === 'a' || e.ownerId === NEUTRAL_OWNER_ID) continue;
    if (shown) enemySeen++;
    else hiddenSeen++;
    const shot = { shooterId: e.id, targetId: -1, fromX: e.x, fromY: e.y, toX: -1, toY: -1 } as unknown as ShotFx;
    if (e.hp > 0) check(frame.shotSight(shot) === (shown ? 1 : 0), 'shotSight disagrees with what is visible');
  }
  for (const m of frame.remembered) {
    rememberedSeen++;
    check(!listed.has(m.id), 'a structure is both live and remembered');
    check(m.ownerId !== 'a', 'an own structure is drawn from memory');
  }
}
check(hiddenSeen > 0 && enemySeen > 0 && rememberedSeen > 0, `the battle covered too little (hidden ${hiddenSeen}, seen ${enemySeen}, remembered ${rememberedSeen})`);

// A ship last seen where a live one of theirs lies now is not drawn beside it; one farther off, a base and a launcher are.
{
  const contact = (id: number, typeId: string, x: number, site = false): Contact => ({ id, typeId, x, y: 10, tick: 0, hpPct: 100, site });
  const ship = { id: 1, ownerId: 'b', naval: true, x: 10.5 * SUBTILES_PER_TILE, y: 10.5 * SUBTILES_PER_TILE };
  const all = [contact(1, 'destroyer', 20), contact(2, 'destroyer', 12), contact(3, 'destroyer', 16), contact(4, 'ballistic_launcher', 11), contact(5, 'fleet_anchorage', 11, true)];
  const left = (units: Parameters<typeof liveContacts>[1]) => liveContacts(all, units, 'b').map((c) => c.id).join();
  check(left([ship]) === '3,4,5', `beside a ship in sight these contacts are drawn: ${left([ship])}`);
  check(left([{ ...ship, ownerId: 'a' }]) === '1,2,3,4,5', 'an own ship hides what is known of theirs');
}

// A strike on a launcher: hit, it stays where it is drawn; gone before the blow, its picture goes with the blow and comes back with the next sighting.
for (const [what, seen, drawn, moved] of [['missed', 5, '0,1', 0], ['hit', 100, '1,1', 0], ['missed', 95, '1,1', 14]] as const) {
  const lists = new CrisisLists();
  const target = { x: 20, y: 20 };
  const flight = { id: 1, side: 0, kind: 'ballistic', count: 2, x0: 0, y0: 0, x1: 20.5 * SUBTILES_PER_TILE, y1: 20.5 * SUBTILES_PER_TILE, legStart: 0, legEnd: 100, phase: 'out', target, warned: true };
  const at = (tick: number, sighted: number, by = 0) => {
    const theatre = { def: {}, side: 0, states: [], lanes: [], tick, flights: tick < 100 ? [flight] : [], contacts: [{ id: 9, x: target.x + by, y: target.y, tick: sighted, typeId: 'ballistic_launcher', hpPct: 80, site: false }], news: tick < 100 ? [] : [{ kind: 'impact', side: 0, tick: 100, ...target }] };
    return lists.read({ theatreView: () => theatre, state: { players: [{ id: 'a' }, { id: 'b' }] } } as unknown as Simulation, 'a', [])!;
  };
  const before = at(90, 5);
  check(before.contacts.length === 1 && before.struck.length === 1 && !before.struck[0].missed, `${what}: the launcher is drawn until the blow`);
  const after = at(101, seen, moved);
  check(after.struck[0]?.missed === (what === 'missed'), `${what}: the place says so`);
  check([after.contacts.length, at(110, 109).contacts.length].join() === drawn, `${what}: ${after.contacts.length} pictures of it after the blow`);
}

if (failures.length) {
  console.error(`frame check failed:\n${failures.map((f) => `  ${f}`).join('\n')}`);
  process.exit(1);
}
console.log(`frame check passed (enemies: ${enemySeen} seen, ${hiddenSeen} hidden, ${rememberedSeen} remembered)`);
