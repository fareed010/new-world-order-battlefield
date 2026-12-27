/**
 * Placement never closes the last gap around a pocket (playtest 7, SIM_VERSION 43): following Field
 * Orders built a ring of structures around a 4x4 patch next to the yard, and the harvester, the MCV
 * and the starting infantry sat walled in for 4 minutes with funds frozen.
 *
 * - A structure that would seal a small pocket is refused, with a reason the ghost shows.
 * - The same building elsewhere (no pocket) is fine, and a frame left open on another side is fine.
 * - A BUILD_STRUCTURE command for the sealing spot spends nothing and places nothing.
 * - An MCV deploy obeys the same rule (polish loop 37, SIM_VERSION 46): a Construction Yard over the
 *   gap is refused with the same reason, and its BUILD_STRUCTURE leaves the MCV where it is.
 * - One or two empty tiles may be closed off (loop 171, SIM_VERSION 111): a corner of rock or a crack between two buildings
 *   refused good places and said it would wall in the base. Not with a unit in there, and none is set down there later.
 */

import type { GameCommand, MatchConfig } from '@/shared/types';
import type { ResolvedStructure, ResolvedUnit } from '@/config/countries';
import { Simulation } from '../Simulation';
import { isTerrainBuildable, isTerrainPassable, type Entity, type PlayerState } from '../types';

function fail(msg: string): never {
  console.error(`FAIL: pockets: ${msg}`);
  process.exit(1);
}

interface SimPrivate {
  placeStructure(p: PlayerState, def: ResolvedStructure, x: number, y: number, complete: boolean): Entity;
  spawnUnitNear(p: PlayerState, def: ResolvedUnit, near: Entity): Entity;
}

export function checkPockets(): void {
  checkNook();
  const config: MatchConfig = {
    matchId: 'POCKETS',
    matchSeed: 777,
    tickRateHz: 20,
    inputDelayTicks: 3,
    mapId: 'random',
    players: [
      { id: 'n-0', name: 'N0', slot: 0, countryId: 'iran' },
      { id: 'n-1', name: 'N1', slot: 1, countryId: 'usa' },
    ],
  };
  const sim = new Simulation(config);
  let seq = 0;
  const step = (cmds: Record<string, unknown>[] = []) =>
    sim.step(cmds.map((c) => ({ ...c, tick: sim.tick + 1, seq: seq++ }) as unknown as GameCommand));
  step();
  const st = sim.state;
  const W = st.width;
  const me = sim.getPlayer('n-0');
  me.credits = 100_000;
  const open = (x: number, y: number) =>
    x >= 0 && y >= 0 && x < W && y < st.height && isTerrainBuildable(st.tiles[y * W + x]) && isTerrainPassable(st.tiles[y * W + x]) && st.structureGrid[y * W + x] === 0;
  // A 14x14 open square near the spawn (a margin of open ground around the 10x10 frame).
  let spot: { x: number; y: number } | null = null;
  for (let r = 4; r < 40 && !spot; r++)
    for (let y = me.spawn.y - r; y <= me.spawn.y + r && !spot; y++)
      for (let x = me.spawn.x - r; x <= me.spawn.x + r && !spot; x++) {
        let ok = true;
        for (let dy = 0; dy < 14 && ok; dy++) for (let dx = 0; dx < 14 && ok; dx++) ok = open(x + dx, y + dy);
        if (ok) spot = { x, y };
      }
  if (!spot) fail('no open square near the spawn');
  const ox = spot.x + 2;
  const oy = spot.y + 2;
  const plant = me.techTree.structures.power_plant;
  const sim_ = sim as unknown as SimPrivate;
  // A frame of 2x2 plants around a 2x2 hole at (+4, +4), open on its east side at (+6, +4).
  for (const [dx, dy] of [[2, 2], [4, 2], [6, 2], [2, 4], [2, 6], [4, 6], [6, 6]]) sim_.placeStructure(me, plant, ox + dx, oy + dy, true);
  const preview = (x: number, y: number) => sim.getPlacementPreview(me.id, 'power_plant', { x, y }) ?? fail('no preview');
  const seal = preview(ox + 6, oy + 4);
  if (seal.ok || seal.reason !== 'Would wall in your base: leave a gap') fail(`the sealing spot is not refused (${JSON.stringify(seal.reason)})`);
  if (sim.canPlaceStructure(me.id, 'power_plant', { x: ox + 6, y: oy + 4 })) fail('canPlaceStructure allows the sealing spot');
  // Right against the gap (+8, +4) would seal the hole and the gap together; one column further
  // east leaves a lane open.
  if (preview(ox + 8, oy + 4).ok) fail('a building that seals the hole and its gap together is allowed');
  const beside = preview(ox + 9, oy + 4);
  if (!beside.ok) fail(`a building next to the gap is refused (${beside.reason})`);
  const outside = preview(ox + 8, oy + 8);
  if (!outside.ok) fail(`a building clear of the frame is refused (${outside.reason})`);
  // The command for the sealing spot spends nothing and places nothing.
  const before = me.credits;
  const count = st.entities.length;
  step([{ type: 'BUILD_STRUCTURE', playerId: me.id, structureTypeId: 'power_plant', position: { x: ox + 6, y: oy + 4 } }]);
  if (me.credits !== before || st.entities.length !== count || st.structureGrid[(oy + 4) * W + ox + 6] !== 0) fail('the sealing BUILD_STRUCTURE was carried out');
  // An idle MCV unpacking a Construction Yard (3x3) over the gap seals the hole the same way.
  const mcv = st.entities.find((e) => e.ownerId === me.id && e.kind === 'unit' && e.typeId === 'mcv' && e.hp > 0) ?? fail('no MCV');
  const S = 256;
  mcv.x = mcv.prevX = (ox + 9) * S + S / 2;
  mcv.y = mcv.prevY = (oy + 5) * S + S / 2;
  mcv.order = 'idle';
  mcv.path = [];
  const yardAt = { x: ox + 8, y: oy + 4 };
  if (sim.canPlaceStructure(me.id, 'construction_yard', yardAt)) fail('an MCV may deploy over the last gap');
  const yardPreview = sim.getPlacementPreview(me.id, 'construction_yard', yardAt) ?? fail('no yard preview');
  if (yardPreview.ok || yardPreview.reason !== 'Would wall in your base: leave a gap') fail(`the sealing deploy is not refused with the pocket reason (${JSON.stringify(yardPreview.reason)})`);
  step([{ type: 'BUILD_STRUCTURE', playerId: me.id, structureTypeId: 'construction_yard', position: yardAt }]);
  step();
  if (mcv.hp <= 0 || st.structureGrid[yardAt.y * W + yardAt.x] !== 0) fail('the sealing MCV deploy was carried out');
  // One column further east the deploy leaves a lane open and is allowed.
  mcv.x = mcv.prevX = (ox + 10) * S + S / 2;
  mcv.order = 'idle';
  mcv.path = [];
  if (!sim.canPlaceStructure(me.id, 'construction_yard', { x: ox + 9, y: oy + 4 })) fail('an MCV deploy next to the gap is refused');
  console.log('pockets: the last gap around a pocket cannot be built over (nor deployed over); one or two empty tiles may be closed off');
}

/** A crack of two tiles between four plants, closed by the last of them. */
function checkNook(): void {
  const config: MatchConfig = {
    matchId: 'NOOK',
    matchSeed: 777,
    tickRateHz: 20,
    inputDelayTicks: 3,
    mapId: 'random',
    players: ['iran', 'usa'].map((countryId, i) => ({ id: `n-${i}`, name: `N${i}`, slot: i, countryId })),
  };
  const sim = new Simulation(config);
  sim.step([]);
  const st = sim.state;
  const W = st.width;
  const S = 256;
  const me = sim.getPlayer('n-0');
  me.credits = 100_000;
  const free = (x: number, y: number) => x >= 0 && y >= 0 && x < W && y < st.height && isTerrainBuildable(st.tiles[y * W + x]) && st.structureGrid[y * W + x] === 0;
  let at: { x: number; y: number } | null = null;
  for (let r = 4; r < 40 && !at; r++)
    for (let y = me.spawn.y - r; y <= me.spawn.y + r && !at; y++)
      for (let x = me.spawn.x - r; x <= me.spawn.x + r && !at; x++) if ([...Array(100).keys()].every((k) => free(x + (k % 10), y + Math.floor(k / 10)))) at = { x, y };
  if (!at) fail('no open square for the nook');
  const { x: ox, y: oy } = at;
  const plant = me.techTree.structures.power_plant;
  const sim_ = sim as unknown as SimPrivate;
  // Around the tiles (+4, +4) and (+4, +5); the last plant closes them from below.
  const first = [[4, 2], [2, 4], [5, 4]].map(([dx, dy]) => sim_.placeStructure(me, plant, ox + dx, oy + dy, true));
  const last = { x: ox + 4, y: oy + 6 };
  const nook = (e: Entity) => Math.floor(e.x / S) === ox + 4 && [oy + 4, oy + 5].includes(Math.floor(e.y / S));
  const why = () => (sim.getPlacementPreview(me.id, 'power_plant', last) ?? fail('no preview')).reason ?? null;
  const guest = st.entities.find((e) => e.ownerId === me.id && e.kind === 'unit') ?? fail('no unit');
  const [gx, gy] = [guest.x, guest.y];
  guest.x = guest.prevX = (ox + 4) * S + S / 2;
  guest.y = guest.prevY = (oy + 4) * S + S / 2;
  if (why() !== 'Would wall in your base: leave a gap') fail(`a unit may be shut in a nook (${why()})`);
  guest.x = guest.prevX = gx;
  guest.y = guest.prevY = gy;
  if (why() !== null) fail(`two empty tiles between buildings refuse a good place (${why()})`);
  // A unit under the new building steps out of it, and those that come out of the buildings around do so too.
  guest.x = guest.prevX = (ox + 4) * S + S / 2;
  guest.y = guest.prevY = (oy + 6) * S + S / 2;
  first.push(sim_.placeStructure(me, plant, last.x, last.y, true));
  const born = first.flatMap((b) => [1, 2, 3, 4, 5, 6].map(() => sim_.spawnUnitNear(me, me.techTree.units.light_tank, b)));
  for (let t = 0; t < 40; t++) sim.step([]);
  if ([guest, ...born].some(nook)) fail('a unit was set down in a closed nook');
}
