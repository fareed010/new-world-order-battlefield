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
import { liveContacts, type Contact } from '../crisis';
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

if (failures.length) {
  console.error(`frame check failed:\n${failures.map((f) => `  ${f}`).join('\n')}`);
  process.exit(1);
}
console.log(`frame check passed (enemies: ${enemySeen} seen, ${hiddenSeen} hidden, ${rememberedSeen} remembered)`);
