/**
 * The engine's shortcuts find what the long way finds (loop 357):
 * - a unit that looks for a target among those nearby (Nearby) takes the one it would take out of the whole entity list, in every search of
 *   whole battles: the common and the nations' own weapons, free for all, and World Crisis with its long ranges;
 * - three cases a battle seldom has: a building that reaches into the circle from outside, an aircraft beyond the gun's reach on the ground
 *   (`rangeVs`), and two targets exactly as far, where the older one is taken;
 * - no unit gets further in its turn than NEARBY_SLACK, which the grid allows for;
 * - the computer's place for a building is the same with and without the build area to rule places out;
 * - nothing of it outlives a tick, so a page that plays the match again from its orders, in one go and with a player's screen asking about
 *   places in between, has the same state as one that never stopped.
 */
import { NEW_MATCH_RULES, PLAYABLE_COUNTRY_IDS, getCountryTechTree } from '@/config/countries';
import { PEOPLE_PER_SIDE, getTheatre, matchConfigFor } from '@/config/theatre';
import { SIM_HASH_PART_COUNT, compareCommands, type GameCommand, type MatchConfig, type TilePos } from '@/shared/types';
import { AIController } from '../ai/AIController';
import { LocalAIDriver } from '../ai/LocalAIDriver';
import { NEARBY_SLACK, Nearby } from '../nearby';
import { Mulberry32 } from '../prng';
import { Simulation } from '../Simulation';
import { SUBTILES_PER_TILE as S, Terrain, type Entity, type PlayerState } from '../types';

function assert(cond: unknown, msg: string): asserts cond {
  if (cond) return;
  console.error(`FAIL: nearby: ${msg}`);
  process.exit(1);
}

const TICKS = 6_000;
const HASH_EVERY = 10;
const DELAY = 3;
const BASE = { matchId: 'NEARBY', tickRateHz: 20, inputDelayTicks: DELAY };
const RULES = { airlift: true, mapEvents: true, raids: true, navies: true, steadyWar: true, longGuns: true, spacing: true, lastingOre: true, bigFights: true, finalRules: true };
const nations = (n: number) => ['usa', 'china', 'united_kingdom', 'russia'].slice(0, n).map((countryId, i) => ({ id: `n-${i}`, name: `N${i}`, slot: i, countryId }));

function crisis(matchSeed: number): MatchConfig {
  const def = getTheatre('gulf');
  const vacantIds = def.sides.map((q) => Array.from({ length: PEOPLE_PER_SIDE }, (_, k) => `v-${q.countryId}-${k}`)) as [string[], string[]];
  return matchConfigFor({ ...BASE, def, matchSeed, people: [], vacantIds });
}

interface SimPriv {
  near: unknown;
  acquireTarget(...a: unknown[]): Entity | null;
  updateUnits(): void;
}
interface BotPriv {
  findSpot(me: PlayerState, id: string, yard: Entity, ignoreFunds?: boolean): TilePos | null;
}

function play(name: string, config: MatchConfig): void {
  const sim = new Simulation(config);
  const priv = sim as unknown as SimPriv;
  const { entities } = sim.state;
  const searches = { all: 0, found: 0, places: 0 };

  const acquire = priv.acquireTarget.bind(sim);
  priv.acquireTarget = (...a) => {
    const got = acquire(...a);
    const { near } = priv;
    priv.near = null;
    const want = acquire(...a);
    priv.near = near;
    assert(got === want, `${name}, tick ${sim.state.tick}: ${(a[0] as Entity).typeId} takes ${got?.typeId} ${got?.id} from those nearby, ${want?.typeId} ${want?.id} from everybody`);
    if (near) searches.all++;
    if (near && got) searches.found++;
    return got;
  };
  const update = priv.updateUnits.bind(sim);
  priv.updateUnits = () => {
    const before = entities.map((e) => ({ e, x: e.x, y: e.y, aboard: e.transportId !== null }));
    update();
    for (const { e, x, y, aboard } of before)
      assert(aboard || e.transportId !== null || Math.max(Math.abs(e.x - x), Math.abs(e.y - y)) < NEARBY_SLACK, `${name}, tick ${sim.state.tick}: ${e.typeId} went further in one turn than NEARBY_SLACK`);
  };

  const driver = config.theatre ? LocalAIDriver.forSim(sim) : null;
  const bots = driver ? [] : config.players.map((p) => new AIController(sim, p.id, 'hard'));
  for (const bot of bots) {
    const b = bot as unknown as BotPriv;
    const findSpot = b.findSpot.bind(bot);
    b.findSpot = (...a) => {
      const got = findSpot(...a);
      sim.getBuildZone = () => new Uint8Array(sim.state.tiles.length).fill(1);
      const want = findSpot(...a);
      delete (sim as Partial<Simulation>).getBuildZone;
      assert(got?.x === want?.x && got?.y === want?.y, `${name}, tick ${sim.state.tick}: ${a[1]} at ${JSON.stringify(got)}, without the build area at ${JSON.stringify(want)}`);
      searches.places++;
      return got;
    };
  }

  const orders: GameCommand[][] = Array.from({ length: DELAY }, () => []);
  const parts: string[] = [];
  const seqs = bots.map(() => 0);
  for (let t = 0; t < TICKS; t++) {
    if (driver) orders[t] = driver.merge(t, []);
    sim.step(orders[t]);
    assert(priv.near === null, `${name}: the grid outlives tick ${t}`);
    if (t % HASH_EVERY === 0) parts.push(sim.stateHashParts().slice(0, SIM_HASH_PART_COUNT).join('.'));
    if (driver) driver.afterStep(t);
    else orders.push(bots.flatMap((bot, i) => bot.update().map((c) => ({ ...c, seq: seqs[i]++, playerId: bot.playerId, tick: t + DELAY }) as GameCommand)).sort(compareCommands));
  }
  assert(searches.found > 20, `${name}: only ${searches.found} targets found, this battle proves nothing`);
  assert(driver || searches.places > 20, `${name}: only ${searches.places} places looked for`);

  const again = new Simulation(config);
  if (driver) LocalAIDriver.forSim(again);
  const [me] = again.state.players;
  for (let t = 0; t < TICKS; t++) {
    again.step(orders[t]);
    if (t % 97 === 0) for (const id of me.techTree.structureIds) again.canPlaceStructure(me.id, id, { x: me.spawn.x + (t % 13) - 6, y: me.spawn.y + (t % 11) - 5 });
    assert(t % HASH_EVERY !== 0 || again.stateHashParts().slice(0, SIM_HASH_PART_COUNT).join('.') === parts[t / HASH_EVERY], `${name}: played again from its orders it differs at tick ${t}`);
  }
  console.log(`  ${name}: ${searches.all} searches, ${searches.found} targets, ${searches.places} places`);
}

/** The grid alone, against measuring everybody: nobody within reach is left out, wherever he went in his turn. */
function grid(): void {
  const rng = new Mulberry32(357);
  const near = new Nearby(96, 72);
  const at = (tiles: number) => rng.nextInt(tiles * S);
  for (let round = 0; round < 300; round++) {
    const all = Array.from({ length: 60 }, (_, id) => {
      const size = id % 3 === 0 ? 1 + rng.nextInt(5) : 0;
      return { id, kind: size ? 'structure' : 'unit', x: size ? rng.nextInt(90) * S : at(96), y: size ? rng.nextInt(66) * S : at(72), tileW: size || 1, tileH: size || 1 } as Entity;
    });
    near.build(all);
    for (const e of all) if (e.kind === 'unit') for (const k of ['x', 'y'] as const) e[k] += rng.nextInt(2 * NEARBY_SLACK - 1) - NEARBY_SLACK + 1;
    const [x, y, reach] = [at(96), at(72), at(14)];
    const got = new Set(near.around(x, y, reach));
    for (const e of all) {
      const wide = e.kind === 'structure' ? [e.tileW * S - 1, e.tileH * S - 1] : [0, 0];
      const dx = Math.max(e.x - x, 0, x - e.x - wide[0]);
      const dy = Math.max(e.y - y, 0, y - e.y - wide[1]);
      assert(dx * dx + dy * dy > reach * reach || got.has(e), `round ${round}: a ${e.kind} within reach is left out`);
    }
  }
}

/** On open ground, tiles from the map's corner: whom a British rocket trooper told to hold his place aims at. */
function aimsAt(who: { type: string; x: number }[], trooperX: number): number | undefined {
  const sim = new Simulation({ ...BASE, matchSeed: 3, mapId: 'random', players: ['united_kingdom', 'russia'].map((countryId, i) => ({ id: `n-${i}`, name: `N${i}`, slot: i, countryId })), ...RULES, nativeArms: true });
  const { tiles, structureGrid, width, height, players } = sim.state;
  for (let i = 0; i < tiles.length; i++) if (structureGrid[i] === 0) tiles[i] = Terrain.Grass;
  const y = height >> 1;
  const put = (p: PlayerState, type: string, x: number): Entity => {
    const e = (sim as unknown as { spawnUnitNear(p: PlayerState, def: unknown, near: object): Entity }).spawnUnitNear(p, p.techTree.units[type], { x: x * S, y: y * S, tileW: 1, tileH: 1 });
    e.x = e.prevX = x * S + (S >> 1);
    e.y = e.prevY = y * S + (S >> 1);
    e.order = 'idle';
    return e;
  };
  assert(players.every((p) => Math.abs(p.spawn.y - y) > 14 || Math.abs(p.spawn.x - trooperX) > 25) && trooperX + 12 < width, 'the place for the staged cases is not empty');
  const trooper = put(players[0], 'rocket_trooper', trooperX);
  trooper.holdPosition = true;
  const ids = who.map(({ type, x }) => put(players[1], type, trooperX + x).id);
  sim.step([]);
  for (let t = 0; t < 6 && trooper.targetId === null; t++) sim.step([]);
  return ids.indexOf(trooper.targetId ?? -1);
}

// A new unit that is too fast for the grid is named here, not found by a battle that happens to have one.
for (const nativeArms of [false, true])
  for (const nation of PLAYABLE_COUNTRY_IDS)
    for (const u of Object.values(getCountryTechTree(nation, null, { ...NEW_MATCH_RULES, nativeArms }).units))
      assert(u.speed * 2 < NEARBY_SLACK, `${nation}'s ${u.id} drives ${u.speed} subtiles a tick and may do more on a road: raise NEARBY_SLACK (src/engine/nearby.ts)`);

grid();
// The last tile of a square of the grid (8 tiles): nine tiles on is two squares away, and his reach on the ground ends in the next one.
const CORNER = 47;
const aircraft = Object.values(getCountryTechTree('russia', null, { ...NEW_MATCH_RULES, nativeArms: true }).units).find((u) => u.category === 'aircraft')!.id;
assert(aimsAt([{ type: aircraft, x: 9 }], CORNER) === 0, 'an aircraft within reach only of a gun that carries further into the air is not seen');
assert(aimsAt([{ type: 'harvester', x: 9 }], CORNER) === -1, 'the same place on the ground is beyond his reach, so the case above proves nothing');
// The younger one stands in the square that is looked through first.
assert(aimsAt([{ type: 'harvester', x: 3 }, { type: 'harvester', x: -3 }], CORNER + 2) === 0, 'of two targets exactly as far the older one is not taken');

play('world', { ...BASE, matchSeed: 7, mapId: 'world', players: nations(4), ...RULES });
play('own weapons', { ...BASE, matchSeed: 3, mapId: 'random', players: nations(3), ...RULES, nativeArms: true });
play('old rules', { ...BASE, matchSeed: 5, mapId: 'random', players: nations(4) });
play('World Crisis', crisis(7));
console.log('PASS: nearby');
