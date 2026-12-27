/**
 * Ships can leave the yard that built them (loop 165, SIM_VERSION 111). On the map of Britain the first start place has a
 * bay by the base; the suggested Naval Yard stood across its mouth, and 5 of 8 warships of an AI nation never left a pool of
 * 7 tiles. Three things are held here, for everybody's first and second place on every map:
 * - the suggested yard leaves its ships a way to the sea, and each ship it builds gets to a place far away;
 * - a yard across the mouth of the bay is refused, with a reason;
 * - a yard that stands there all the same (an older one, or one that a map brings) sets its ships down outside the pool.
 */
import { TICK_RATE_HZ, type GameCommand, type MatchConfig } from '@/shared/types';
import type { ResolvedStructure } from '@/config/countries';
import { COUNTRY_MAP_IDS } from '@/config/maps';
import { Simulation } from '../Simulation';
import { structureSpot } from '../placementHint';
import { SUBTILES_PER_TILE as S, type Entity, type PlayerState } from '../types';

function assert(cond: unknown, msg: string): asserts cond {
  if (cond) return;
  console.error(`FAIL: harbour: ${msg}`);
  process.exit(1);
}

interface Priv {
  placeStructure(p: PlayerState, def: ResolvedStructure, x: number, y: number, complete: boolean): Entity;
  passableWater(i: number): boolean;
}

function start(mapId: string) {
  const config: MatchConfig = {
    matchId: 'HARBOUR',
    matchSeed: 1,
    tickRateHz: TICK_RATE_HZ,
    inputDelayTicks: 1,
    mapId,
    players: ['usa', 'usa'].map((countryId, i) => ({ id: `n-${i}`, name: `N${i}`, slot: i, countryId })),
    navies: true,
    spacing: true,
    finalRules: true,
    bigFights: true,
  };
  const sim = new Simulation(config);
  const priv = sim as unknown as Priv;
  let seq = 0;
  const step = (c?: Record<string, unknown>) => sim.step(c ? [{ ...c, tick: sim.tick + 1, seq: seq++ } as unknown as GameCommand] : []);
  step();
  const build = (p: PlayerState, id: string, x: number, y: number) => priv.placeStructure(p, p.techTree.structures[id], x, y, true);
  const base = (p: PlayerState) => {
    const yard = sim.state.entities.find((e) => e.ownerId === p.id && e.kind === 'structure')!;
    p.credits = 100_000;
    const at = structureSpot(sim, p.id, 'power_plant');
    assert(at, `${mapId}: no place for a Power Plant`);
    build(p, 'power_plant', at.x, at.y);
    return yard;
  };
  /** Water tiles a ship can sail to from where it is, and the farthest of them. */
  const sea = (from: Entity) => {
    const { width: W, height: H } = sim.state;
    const q = [Math.floor(from.y / S) * W + Math.floor(from.x / S)];
    const seen = new Set(q);
    for (const cur of q) {
      const cx = cur % W;
      const cy = Math.floor(cur / W);
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const [x, y, i] = [cx + dx, cy + dy, (cy + dy) * W + cx + dx];
        if (x < 0 || y < 0 || x >= W || y >= H || seen.has(i) || !priv.passableWater(i)) continue;
        seen.add(i);
        q.push(i);
      }
    }
    return q.length;
  };
  const ships = (p: PlayerState, yard: Entity, count: number) => {
    const before = new Set(sim.state.entities.map((e) => e.id));
    step({ type: 'BUILD_UNIT', playerId: p.id, producerId: yard.id, unitTypeId: 'gunboat', count });
    const made = () => sim.state.entities.filter((e) => e.naval && !before.has(e.id));
    for (let t = 0; t < TICK_RATE_HZ * 90 && made().length < count; t++) step();
    assert(made().length === count, `${mapId}: the yard built ${made().length} of ${count} ships`);
    return made();
  };
  return { sim, step, build, base, sea, ships };
}

const OPEN_SEA_TILES = 400;

export function checkHarbour(): void {
  let yards = 0;
  for (const mapId of COUNTRY_MAP_IDS)
    for (const id of ['n-0', 'n-1']) {
      const m = start(mapId);
      const p = m.sim.getPlayer(id);
      m.base(p);
      const at = structureSpot(m.sim, id, 'naval_yard');
      if (!at) continue;
      yards++;
      for (const e of m.ships(p, m.build(p, 'naval_yard', at.x, at.y), 3)) {
        const tiles = m.sea(e);
        assert(tiles >= OPEN_SEA_TILES, `${mapId}, ${id}: a ship of the suggested Naval Yard at ${at.x},${at.y} is shut in: it reaches ${tiles} tiles of water`);
      }
    }
  assert(yards >= 10, `only ${yards} places with a Naval Yard`);

  // The bay of the first place in Britain.
  const mouth = { x: 32, y: 20 };
  const m = start('gbr');
  const p = m.sim.getPlayer('n-0');
  m.base(p);
  const why = m.sim.getPlacementPreview('n-0', 'naval_yard', mouth)?.reason;
  assert(why?.startsWith('Would shut your ships in'), `a Naval Yard across the mouth of the bay: ${why ?? 'allowed'}`);
  m.step({ type: 'BUILD_STRUCTURE', playerId: 'n-0', structureTypeId: 'naval_yard', position: mouth });
  assert(!m.sim.state.entities.some((e) => e.typeId === 'naval_yard'), 'the order for it still built it');
  const old = m.build(p, 'naval_yard', mouth.x, mouth.y);
  const ships = m.ships(p, old, 3);
  for (const e of ships) assert(m.sea(e) >= OPEN_SEA_TILES, `a yard that already stands there put a ship into the pool, at ${Math.floor(e.x / S)},${Math.floor(e.y / S)}`);
  m.step({ type: 'MOVE', playerId: 'n-0', unitIds: ships.map((e) => e.id), target: { x: 5, y: 60 } });
  for (let t = 0; t < TICK_RATE_HZ * 120; t++) m.step();
  for (const e of ships) assert(Math.hypot(e.x / S - 5, e.y / S - 60) < 6, `a ship sent to 5,60 is at ${Math.floor(e.x / S)},${Math.floor(e.y / S)} two minutes later`);
  console.log(`harbour: ships leave the suggested Naval Yard at ${yards} places; a yard across a bay is refused`);
}
