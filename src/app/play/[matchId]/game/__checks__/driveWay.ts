/**
 * The first drive on the map of the USA (game/driveWay.ts, Pilot.barred), run by test:relay: the enemy HQ lies behind a brook.
 * Whoever drives straight at it, holding W or in short pushes, is told of the water before he stands in it, and the way
 * shown on the compass gets him there without ever being held up.
 */
import assert from 'node:assert/strict';
import { Pathfinder, SUBTILES_PER_TILE as S, Simulation, Terrain, isTerrainPassable, type LocalCommand } from '@/engine';
import { TICK_RATE_HZ, type GameCommand } from '@/shared/types';
import { DriveWay, TILES_A_TICK } from '../driveWay';
import { WaySearch } from '../waySearch';
import { Pilot, type PilotEyes } from '../pilot';

const DELAY = 2;
const eyes: PilotEyes = {
  eye: { x: 0, y: 5, z: 0 }, look: { x: 1, y: 0, z: 0 },
  groundAhead: () => 2, heightAt: () => 0, unitSize: () => null, roofOf: () => 1, houseAt: () => false, hasTurret: () => false, cabinOf: () => false,
  motionOf: () => 'wheeled', drawnUnit: () => null,
} as unknown as PilotEyes;

function start() {
  const sim = new Simulation({
    matchId: 'BROOK', matchSeed: 5, tickRateHz: TICK_RATE_HZ, inputDelayTicks: DELAY, mapId: 'usa', finalRules: true, bigFights: true,
    players: ['usa', 'russia'].map((countryId, slot) => ({ id: `n-${slot}`, name: `N${slot}`, slot, countryId })),
  });
  const wire: { at: number; cmd: LocalCommand }[] = [];
  const step = () => {
    const next = sim.tick + 1;
    sim.step(wire.filter((w) => w.at === next).map(({ cmd }, seq) => ({ ...cmd, playerId: 'n-0', tick: next, seq }) as unknown as GameCommand));
  };
  step();
  const unit = sim.state.entities.find((e) => e.ownerId === 'n-0' && e.typeId === 'recon_buggy');
  assert(unit, 'no buggy to drive');
  const send = (cmd: LocalCommand) => (wire.push({ at: sim.tick + DELAY + 1, cmd }), true);
  const pilot = new Pilot({ sim, seatId: 'n-0', nationId: 'n-0', send, lag: () => DELAY, release: () => undefined, sees: () => true }, eyes, unit, 'third', { x: 0, y: 0, z: 0 });
  const foe = sim.getPlayer('n-1').spawn;
  return { sim, step, unit, pilot, hq: { x: foe.x + 0.5, y: foe.y + 0.5 }, at: () => ({ x: unit.x / S, y: unit.y / S }) };
}
const yaw = (from: { x: number; y: number }, to: { x: number; y: number }) => Math.atan2(to.y - from.y, to.x - from.x);

for (const [how, held] of [['holding W', () => true], ['pressing W in short pushes', (t: number) => t % 9 < 6]] as const) {
  // Off the line to the HQ by so much (radians): the brook runs aslant, and from some sides its other bank is straight ahead.
  for (const [mode, off] of [['third', 0], ['first', 0], ['third', 0.2], ['third', 0.4], ['third', 0.5], ['third', 0.59], ['third', 0.7]] as const) {
    const r = start();
    r.pilot.setMode(mode);
    r.pilot.lookYaw = yaw(r.at(), r.hq) + off;
    let told = -1;
    let stood = -1;
    let silent = 0;
    let rock = 0;
    const rockNear = () => {
      const { tiles, width } = r.sim.state;
      const { x, y } = r.at();
      return tiles.some((tile, i) => tile === Terrain.Rock && Math.hypot((i % width) + 0.5 - x, Math.floor(i / width) + 0.5 - y) < 2);
    };
    let last = { x: r.unit.x, y: r.unit.y, tick: 0 };
    for (let t = 0; t < 60 * TICK_RATE_HZ && (stood < 0 || t < stood + 60); t++) {
      r.pilot.ahead = held(t) ? 1 : 0;
      r.step();
      r.pilot.afterStep(t * 50);
      const hint = r.pilot.blocked ?? r.pilot.barred?.side ?? null;
      if (Math.hypot(r.unit.x - last.x, r.unit.y - last.y) > 32) last = { x: r.unit.x, y: r.unit.y, tick: t };
      if (stood < 0 && t - last.tick > 20 && t > 40) stood = last.tick;
      if (r.pilot.barred?.by === 'rock') rock++;
      if (hint === null) told = stood < 0 ? -1 : told;
      else if (told < 0) told = t;
      if (stood >= 0 && hint === null) silent++;
    }
    assert(stood > 0, `${how}: the brook stops nobody, so this proves nothing`);
    assert(told >= 0 && told < stood, `${how}, ${mode} person: stands at the water from tick ${stood} on and is told ${told < 0 ? 'nothing' : `at ${told}`}`);
    assert.equal(silent, 0, `${how}, ${mode} person: the hint goes out for ${silent} ticks while he stands there`);
    assert(rock === 0 || rockNear(), `${how}, ${mode} person, ${off} aside: the brook is called a rock for ${rock} ticks`);
    console.log(`driveWay: ${how}, ${mode} person, ${off} aside: told ${((stood - told) / TICK_RATE_HZ).toFixed(1)} s before the water`);
  }
}

{
  const r = start();
  const way = new DriveWay(r.sim, () => true);
  const first = way.next(r.unit, r.at(), r.hq, r.sim.tick, true);
  assert(first && Math.abs(yaw(r.at(), first) - yaw(r.at(), r.hq)) > 0.35, 'the first heading leads straight into the brook');
  const from = Math.hypot(r.hq.x - r.at().x, r.hq.y - r.at().y);
  let held = 0;
  let t = 0;
  for (; t < 180 * TICK_RATE_HZ && Math.hypot(r.hq.x - r.at().x, r.hq.y - r.at().y) > 20; t++) {
    const to = way.next(r.unit, r.at(), r.hq, r.sim.tick);
    if (to) r.pilot.lookYaw = yaw(r.at(), to);
    r.pilot.way = to;
    r.pilot.ahead = 1;
    r.step();
    r.pilot.afterStep(t * 50);
    if (r.pilot.blocked !== null) held++;
  }
  const left = Math.hypot(r.hq.x - r.at().x, r.hq.y - r.at().y);
  assert(left <= 20, `along the way he comes from ${from.toFixed(0)} to ${left.toFixed(0)} tiles from the HQ and no nearer`);
  assert.equal(held, 0, `along the way he is held up for ${held} ticks`);
  assert.equal(way.next({ layer: 'air', naval: false }, r.at(), r.hq, r.sim.tick), null, 'an aircraft is led round a brook');
  console.log(`driveWay: ${from.toFixed(0)} tiles to the HQ, there in ${(t / TICK_RATE_HZ).toFixed(0)} s along the way`);
}
{
  // A building the player cannot know of does not bend the way: that would show it.
  const r = start();
  const seen = new DriveWay(r.sim, () => true);
  const straight = seen.next(r.unit, r.at(), r.hq, 1, true)!;
  const { width, structureGrid } = r.sim.state;
  for (let y = 40; y < 62; y++) for (let x = 18; x < 40; x++) if (Math.hypot(x - straight.x, y - straight.y) < 3) structureGrid[y * width + x] = 9999;
  assert.deepEqual(new DriveWay(r.sim, () => false).next(r.unit, r.at(), r.hq, 1, true), straight, 'the way goes round a building hidden by the fog');
  assert.notDeepEqual(new DriveWay(r.sim, () => true).next(r.unit, r.at(), r.hq, 1, true), straight, 'the way goes through a building');
}
{
  // Searched a part at a time, it is the way the engine's own search finds, also to where nobody can stand or get to.
  const { width, height, tiles, structureGrid } = start().sim.state;
  const open = Uint8Array.from(tiles, (t, i) => (isTerrainPassable(t) && structureGrid[i] === 0 ? 1 : 0));
  const land = [...open.keys()].filter((i) => open[i]);
  const whole = new Pathfinder(width, height);
  let cutOff = 0;
  for (let i = 0; i < 300; i++) {
    const [from, to] = [land[(i * 7919) % land.length], (i * 104729) % (width * height)];
    const search = new WaySearch(width, height, from, to, open);
    while (!search.go(500));
    assert.deepEqual(search.way, whole.findPath(from, to, (t) => open[t] === 1, width * height), `the way from ${from} to ${to} is another`);
    if (!search.reached) cutOff++;
  }
  assert(cutOff > 20, `only ${cutOff} places cannot be reached, so this proves little`);
}
{
  // A place nobody can get to is searched for once, a few tiles of the map a tick, until the unit is somewhere else.
  const r = start();
  const { width, height, tiles } = r.sim.state;
  const island = { x: Math.floor(r.hq.x), y: Math.floor(r.hq.y) };
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) if (Math.max(Math.abs(x - island.x), Math.abs(y - island.y)) === 14) tiles[y * width + x] = Terrain.Water;
  let most = 0;
  const go = WaySearch.prototype.go;
  const seen = new Set<WaySearch>();
  WaySearch.prototype.go = function (n) {
    seen.add(this);
    most = Math.max(most, n);
    return go.call(this, n);
  };
  const way = new DriveWay(r.sim, () => true);
  const at = r.at();
  for (let t = 1; t <= 500; t++) way.next(r.unit, at, r.hq, t);
  assert.equal(seen.size, 1, `the way to a place that cannot be reached was searched for ${seen.size} times in 25 s`);
  assert.equal(most, TILES_A_TICK, 'a tick searched more than its share');
  WaySearch.prototype.go = go;
}
