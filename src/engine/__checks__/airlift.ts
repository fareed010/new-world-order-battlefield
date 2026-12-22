/**
 * The Airlift (globe loop 45, SIM_VERSION 83; src/engine/airlift.ts):
 * - absent setting: no such power (golden.ts holds the rest);
 * - the unit its seat drives flies, and stays driven; nobody driving, the dearest one does;
 * - refused without a cost: hostile land, unexplored ground, a unit under fire, an enemy in view, too little money;
 * - it saves a driver most of the way back to the front;
 * - Seasoned AI nations use it, and two sims given the same commands agree on every tick.
 */

import { AIRLIFT } from '@/config/supportPowers';
import { compareCommands, type GameCommand, type MatchConfig, type TilePos } from '@/shared/types';
import { AIController } from '../ai/AIController';
import { airliftRefusal, airliftUnit, landingSpot } from '../airlift';
import { Simulation } from '../Simulation';
import { SUBTILES_PER_TILE as S, type Entity } from '../types';

function assert(cond: unknown, msg: string): asserts cond {
  if (cond) return;
  console.error(`FAIL: airlift: ${msg}`);
  process.exit(1);
}

const config = (over: Partial<MatchConfig> = {}): MatchConfig => ({
  matchId: 'AIRLIFT',
  matchSeed: 7,
  tickRateHz: 20,
  inputDelayTicks: 1,
  mapId: 'deu',
  players: ['china', 'russia'].map((c, i) => ({ id: `n-${i}`, name: `N${i}`, slot: i, countryId: c })),
  airlift: true,
  ...over,
});
const command = (sim: Simulation, playerId: string, c: object): GameCommand => ({ playerId, seq: 0, tick: sim.tick + 1, ...c }) as unknown as GameCommand;
const lift = (sim: Simulation, target: TilePos) => sim.step([command(sim, 'n-0', { type: 'USE_POWER', powerId: AIRLIFT.id, target })]);
const tile = (e: Entity): TilePos => ({ x: Math.floor(e.x / S), y: Math.floor(e.y / S) });
const apart = (a: TilePos, b: TilePos) => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));

/** A match with the Airlift charged and the whole map explored, and the ground halfway to the enemy. */
function ready(): { sim: Simulation; mid: TilePos; units: Entity[] } {
  const sim = new Simulation(config());
  while (!sim.isPowerReady('n-0', AIRLIFT.id)) {
    sim.step([]);
    assert(sim.tick <= AIRLIFT.cooldownTicks + 1, 'never ready');
  }
  const vis = sim.getVisibility('n-0');
  for (let i = 0; i < vis.length; i++) vis[i] = Math.max(1, vis[i]);
  const [a, b] = [sim.getPlayer('n-0').spawn, sim.getPlayer('n-1').spawn];
  const mid = landingSpot(sim, 'n-0', { x: (a.x + b.x) >> 1, y: (a.y + b.y) >> 1 });
  assert(mid, 'no landing halfway');
  const units = sim.state.entities.filter((e) => e.ownerId === 'n-0' && e.kind === 'unit' && !!sim.getUnitDef(e)?.weapon && e.layer !== 'air' && !e.naval);
  assert(units.length >= 2, 'too few starting units');
  return { sim, mid, units };
}

export function checkAirlift(): void {
  const off = new Simulation(config({ airlift: undefined }));
  assert(off.getPlayer('n-0').techTree.supportPowers.length === 2 && !off.isPowerReady('n-0', AIRLIFT.id), 'the power exists without the setting');

  // The driven unit goes first, stays driven, and lands where asked.
  {
    const { sim, mid, units } = ready();
    const p = sim.getPlayer('n-0');
    const cost = (e: Entity) => sim.getUnitDef(e)!.cost;
    const cheap = units.reduce((a, e) => (cost(e) < cost(a) ? e : a));
    const dear = airliftUnit(sim, 'n-0', 'n-0', mid);
    assert(dear && cost(dear) === Math.max(...units.map(cost)), 'not the dearest unit');
    sim.step([command(sim, 'n-0', { type: 'DRIVE', unitId: cheap.id, heading: 0, throttle: 0 })]);
    const before = p.credits;
    const way = apart(tile(cheap), mid);
    lift(sim, mid);
    assert(apart(tile(cheap), mid) <= 1, 'the driven unit did not fly');
    assert(cheap.drive?.seatIndex === 0, 'its driver lost the controls');
    assert(before - p.credits === AIRLIFT.cost, `it cost ${before - p.credits}`);
    assert(!sim.isPowerReady('n-0', AIRLIFT.id), 'no cooldown');
    // What it is for: the same way by road, at the speed of the quickest starting unit.
    const speed = Math.max(...units.map((e) => sim.getUnitDef(e)!.speed));
    console.log(`airlift: ${way} tiles in one tick, ${Math.round((way * S) / speed / 20)} s by road for the quickest starting unit`);
  }

  // Refusals cost nothing.
  {
    const { sim, mid, units } = ready();
    const p = sim.getPlayer('n-0');
    const refused = (what: string, to: TilePos, say: RegExp) => {
      const why = airliftRefusal(sim, 'n-0', 'n-0', to);
      assert(why && say.test(why), `${what}: ${why}`);
      const [credits, places] = [p.credits, units.map((e) => `${e.x},${e.y}`).join()];
      lift(sim, to);
      assert(p.credits === credits && units.map((e) => `${e.x},${e.y}`).join() === places && sim.isPowerReady('n-0', AIRLIFT.id), `${what}: something was spent`);
    };
    const { owners } = sim.getTerritory();
    const W = sim.state.width;
    const hostile = owners.findIndex((o, i) => o === 2 && sim.state.tiles[i] === 0 && sim.state.structureGrid[i] === 0);
    refused('hostile land', { x: hostile % W, y: Math.floor(hostile / W) }, /enemy borders/);
    const vis = sim.getVisibility('n-0');
    vis[mid.y * W + mid.x] = 0;
    refused('unexplored', mid, /explored/);
    vis[mid.y * W + mid.x] = 1;
    for (const e of units) e.lastHitTick = sim.tick;
    refused('under fire', mid, /Nobody can fly/);
    for (const e of units) e.lastHitTick = sim.tick - AIRLIFT.quietTicks - 1;
    const credits = p.credits;
    p.credits = AIRLIFT.cost - 1;
    refused('poor', mid, /costs/);
    p.credits = credits;
    const foe = sim.state.entities.find((e) => e.ownerId === 'n-1' && e.kind === 'unit');
    assert(foe, 'no foe');
    foe.x = foe.prevX = (mid.x + 2) * S + S / 2;
    foe.y = foe.prevY = mid.y * S + S / 2;
    assert(airliftRefusal(sim, 'n-0', 'n-0', mid) === null, 'an enemy out of view gives itself away');
    vis[mid.y * W + mid.x + 2] = 2;
    assert(/too close/.test(airliftRefusal(sim, 'n-0', 'n-0', mid) ?? ''), 'lands beside an enemy in view');
  }

  // Two AI nations on two sims: they use it, and the sims agree.
  {
    const sims = [0, 1].map(() => new Simulation(config({ players: config().players.map((p) => ({ ...p, control: 'ai' as const, aiDifficulty: 'normal' as const })) })));
    const ais = sims.map((sim) => ['n-0', 'n-1'].map((id) => new AIController(sim, id, 'normal')));
    let flown = 0;
    for (let t = 0; t < 20 * 60 * 10 && flown < 2; t++) {
      const [a, b] = sims.map((sim, k) => ais[k].flatMap((ai) => ai.update().map((c, seq) => ({ ...c, playerId: ai.playerId, tick: sim.tick + 1, seq }) as GameCommand)).sort(compareCommands));
      assert(JSON.stringify(a) === JSON.stringify(b), `the AIs part at tick ${t}`);
      sims[0].step(a);
      sims[1].step(b);
      if (t % 100 === 0) assert(sims[0].checksum() === sims[1].checksum(), `the sims part at tick ${t}`);
      flown += sims[0].getPowerEvents(sims[0].tick).filter((e) => e.kind === 'airlift').length;
    }
    assert(sims[0].checksum() === sims[1].checksum(), 'the sims part at the end');
    assert(flown >= 2, `the AI flew ${flown} units in ten minutes`);
    console.log(`airlift: the AI flew ${flown} units by minute ${(sims[0].tick / 1200).toFixed(1)}`);
  }
}
