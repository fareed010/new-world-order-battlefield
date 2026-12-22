/**
 * Events on the map (globe loop 28, SIM_VERSION 81; src/engine/mapEvents.ts):
 * - absent setting: no event ever, and the state hashes exactly as without the code (golden.ts holds the rest);
 * - each kind plays through: crates, satellite with its view of the whole map, convoy trucks, the corridor;
 * - two rivals in one place stop each other, and going in person pays more and takes over faster;
 * - sites are fair, and AI nations go for the prizes;
 * - two sims given the same commands agree on every tick.
 */

import { IN_PERSON, MAP_EVENTS, MAP_EVENT_KINDS, type MapEventKind } from '@/config/mapEvents';
import { compareCommands, type GameCommand, type MatchConfig } from '@/shared/types';
import { AIController } from '../ai/AIController';
import type { MapEvent, MapEvents } from '../mapEvents';
import { Simulation } from '../Simulation';
import { SUBTILES_PER_TILE as S, type Entity } from '../types';

function assert(cond: unknown, msg: string): asserts cond {
  if (cond) return;
  console.error(`FAIL: mapEvents: ${msg}`);
  process.exit(1);
}

const config = (over: Partial<MatchConfig> = {}): MatchConfig => ({
  matchId: 'EVENTS',
  matchSeed: 7,
  tickRateHz: 20,
  inputDelayTicks: 1,
  mapId: 'deu',
  players: ['china', 'russia'].map((c, i) => ({ id: `n-${i}`, name: `N${i}`, slot: i, countryId: c })),
  mapEvents: true,
  ...over,
});
const inner = (sim: Simulation) => (sim as unknown as { mapEvents: MapEvents }).mapEvents;

/** Starts an event now, skipping the wait for it. */
function begin(sim: Simulation, kind: MapEventKind): MapEvent {
  const e = inner(sim).announce(kind);
  assert(e, `no place for a ${kind}`);
  while (sim.tick < e.startTick) sim.step([]);
  return e;
}
const soldier = (sim: Simulation, owner: string, n = 0): Entity => {
  const u = sim.state.entities.filter((e) => e.ownerId === owner && e.kind === 'unit' && !!sim.getUnitDef(e)?.weapon && e.layer !== 'air')[n];
  assert(u, `${owner} has no soldier ${n}`);
  return u;
};
/** Puts a unit on a tile, holding fire so that two rivals can stand together. */
function put(u: Entity, x: number, y: number): void {
  u.x = u.prevX = x * S + S / 2;
  u.y = u.prevY = y * S + S / 2;
  u.cooldown = 100_000;
}
const drive = (sim: Simulation, u: Entity): GameCommand => ({ type: 'DRIVE', playerId: u.ownerId, seq: 0, tick: sim.tick + 1, unitId: u.id, heading: 0, throttle: 0 }) as unknown as GameCommand;

export function checkMapEvents(): void {
  // Off: nothing happens.
  const off = new Simulation(config({ mapEvents: undefined }));
  for (let t = 0; t < 4000; t++) {
    off.step([]);
    assert(off.state.mapEvents.length === 0, 'an event in a match without the setting');
  }

  // Supply drop: a unit takes the crate it stands on, a driven one gets more for it.
  {
    const sim = new Simulation(config());
    const e = begin(sim, 'supply');
    assert(e.crates.length >= 3, `only ${e.crates.length} crates`);
    const p = sim.getPlayer('n-0');
    const [a, b] = [soldier(sim, 'n-0'), soldier(sim, 'n-0', 1)];
    let before = p.credits;
    put(a, e.crates[0].x, e.crates[0].y);
    sim.step([]);
    assert(e.crates[0].takenBy === 'n-0' && p.credits - before === MAP_EVENTS.supply.creditsEach, `a crate paid ${p.credits - before}`);
    sim.step([drive(sim, b)]);
    assert(b.drive, 'the unit is not driven');
    put(b, e.crates[1].x, e.crates[1].y);
    before = p.credits;
    sim.step([]);
    assert(p.credits - before === (MAP_EVENTS.supply.creditsEach * IN_PERSON.creditsPct) / 100, `a crate taken in person paid ${p.credits - before}`);
  }

  // Satellite: held alone it changes hands and shows the whole map; a rival in it stops the clock.
  {
    const sim = new Simulation(config());
    const e = begin(sim, 'satellite');
    const [a, b] = [soldier(sim, 'n-0'), soldier(sim, 'n-1')];
    put(a, e.x, e.y);
    for (let t = 0; t < 40; t++) sim.step([]);
    assert(e.holderId === 'n-0' && e.progress === 40, `progress ${e.progress} after 40 ticks`);
    put(b, e.x + 1, e.y);
    a.hp = b.hp = 100_000;
    for (let t = 0; t < 40; t++) sim.step([]);
    assert(e.contested && e.progress === 40, 'a rival at the crash site does not stop the takeover');
    b.hp = 0;
    sim.step([]);
    const at = e.progress;
    sim.step([drive(sim, a)]);
    assert(e.progress - at === IN_PERSON.captureRate, `in person it goes ${e.progress - at} a tick`);
    while (e.overTick < 0 && sim.tick < e.endTick) sim.step([]);
    const until = sim.mapIntelUntil('n-0');
    assert(until > sim.tick && sim.mapIntelUntil('n-1') < 0, 'the satellite gives no view of the map');
    for (let t = 0; t < 8; t++) sim.step([]);
    assert(sim.getVisibility('n-0').every((v) => v === 2) && !sim.getVisibility('n-1').every((v) => v === 2), 'the map is not in view');
    while (sim.tick < until + 8) sim.step([]);
    assert(!sim.getVisibility('n-0').every((v) => v === 2), 'the view of the map never ends');
  }

  // Convoy: it gets through when nobody stops it, and a shot truck pays.
  {
    const sim = new Simulation(config());
    const e = begin(sim, 'convoy');
    const from = { x: e.x, y: e.y };
    const goal = e.route[e.route.length - 1];
    let nearest = Infinity;
    let most = 0;
    while (e.overTick < 0) {
      sim.step([]);
      for (const id of e.truckIds) {
        const t = sim.getEntity(id)!;
        nearest = Math.min(nearest, Math.hypot(t.x / S - goal.x, t.y / S - goal.y));
      }
      most = Math.max(most, e.truckIds.length);
    }
    assert(most === MAP_EVENTS.convoy.trucks && nearest < 3 && sim.tick < e.endTick, `the convoy from ${from.x},${from.y} did not get through (${most} trucks, ${nearest.toFixed(1)} tiles short)`);
    assert(sim.state.entities.every((u) => u.kind !== 'unit' || u.ownerId !== ''), 'trucks left on the map');
    const second = begin(sim, 'convoy');
    sim.step([]);
    const truck = sim.getEntity(second.truckIds[0])!;
    const p = sim.getPlayer('n-0');
    const a = soldier(sim, 'n-0');
    put(a, Math.floor(truck.x / S), Math.floor(truck.y / S));
    a.cooldown = 0;
    truck.hp = 1;
    const before = p.credits;
    for (let t = 0; t < 60 && truck.hp > 0; t++) sim.step([]);
    assert(truck.hp <= 0 && p.credits - before === MAP_EVENTS.convoy.creditsEach, `a truck paid ${p.credits - before}`);
  }

  // Corridor: pays the only side in it.
  {
    const sim = new Simulation(config());
    const e = begin(sim, 'zone');
    const p = sim.getPlayer('n-0');
    put(soldier(sim, 'n-0'), e.x, e.y);
    const before = p.credits;
    for (let t = 0; t < 200; t++) sim.step([]);
    assert(p.credits - before === (200 / MAP_EVENTS.zone.payTicks) * MAP_EVENTS.zone.creditsEach, `10 s in the corridor paid ${p.credits - before}`);
  }

  // Sites: every map has places for every kind, no nearer to a start than the rule, and fair for two.
  const gaps: number[] = [];
  for (const mapId of ['random', 'deu', 'irn', 'jpn', 'gbr']) {
    const sim = new Simulation(config({ mapId, matchSeed: 11 }));
    for (const kind of MAP_EVENT_KINDS) {
      const e = inner(sim).announce(kind);
      assert(e, `${mapId}: no place for a ${kind}`);
      if (kind === 'convoy') continue;
      const [a, b] = sim.state.players.map((p) => Math.hypot(p.spawn.x - e.x, p.spawn.y - e.y));
      gaps.push(Math.abs(a - b) / Math.max(a, b));
    }
  }
  const mean = gaps.reduce((s, g) => s + g, 0) / gaps.length;
  assert(mean < 0.3, `sites lean to one nation by ${(mean * 100).toFixed(0)}% of the way`);

  // Two sims with AI nations: the same on every tick, and the AI takes prizes.
  const players = ['china', 'russia', 'usa'].map((c, i) => ({ id: `n-${i}`, name: `N${i}`, slot: i, countryId: c }));
  const [x, y] = [0, 1].map(() => new Simulation(config({ players, matchSeed: 3 })));
  const bots = players.map((p) => new AIController(x, p.id, 'hard'));
  const seq = new Map<string, number>();
  let taken = 0;
  let seen = 0;
  for (let t = 0; t < 9000; t++) {
    const cmds = bots.flatMap((b) => b.update().map((c) => {
      const n = seq.get(b.playerId) ?? 0;
      seq.set(b.playerId, n + 1);
      return { ...c, seq: n, playerId: b.playerId, tick: t } as GameCommand;
    })).sort(compareCommands);
    x.step(cmds);
    y.step(JSON.parse(JSON.stringify(cmds)) as GameCommand[]);
    if (t % 20 === 0) assert(x.checksum() === y.checksum(), `two sims differ at tick ${t}`);
    for (const n of x.getMapEventNews(t - 1)) {
      if (n.what === 'announced') seen++;
      if (n.playerId !== null) taken++;
    }
  }
  assert(seen >= 3, `only ${seen} events in 7.5 minutes`);
  assert(taken >= 3, `the AI took ${taken} prizes`);
  console.log(`mapEvents: ${seen} events, ${taken} prizes taken by the AI, sites lean by ${(mean * 100).toFixed(0)}%`);
}
