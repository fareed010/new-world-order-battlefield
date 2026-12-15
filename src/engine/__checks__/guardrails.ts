/**
 * Production and economy guardrails (backlog M1.10, design (b) entity checks and (j) item 9).
 *
 * One scripted scenario on a nation with four single-role seats (a guarded nation) next to a solo
 * nation with an implicit all-role seat, asserting:
 * - CANCEL_QUEUE_ITEM: rights (the queuing seat, or PREM/PRES) and the full refund of a paid head;
 * - MAX_QUEUED_PER_SEAT per seat per producer (the excess of `count` is rejected);
 * - priority insertion of non-MIL-duty units (harvesters) right behind the active item, FIFO among
 *   themselves, ahead of the military queue;
 * - SET_RALLY: MIL sets the producer rally, MINING sets miningRally (hashed in 'diplomacy' only),
 *   non-harvester MINING-duty units use miningRally, harvesters ignore both;
 * - SELL: a 64-command burst every tick sells exactly one structure per SELL_INTERVAL ticks, invalid
 *   targets do not use up the interval, and the last construction yard is never sold;
 * - the solo nation keeps the old behaviour (no per-seat cap, several sells per tick, last yard);
 * - a captured tech building can never be sold (sellValue 0, SELL ignored), by any nation;
 * - two runs of the scenario hash identically;
 * - once a co-op partner leaves (SEAT_LEFT), the lone remaining seat is no longer guarded: no
 *   per-seat queue cap and several sells per tick (polish loop 13);
 * - Simulation.queueRoomFor (the HUD's read of the same caps) agrees (polish loop 27).
 */

import { compareCommands, RELAY_SEAT_ID, STATE_HASH_PARTS, type GameCommand, type MatchConfig, type MatchSeat, type TilePos } from '@/shared/types';
import { ROLE_MILITARY, ROLE_MINING, ROLE_PREMIER, ROLE_PRESIDENT } from '@/shared/roles';
import { Simulation } from '../Simulation';
import { MAX_PRODUCTION_QUEUE, MAX_QUEUED_PER_SEAT, SELL_INTERVAL } from '../constants';
import type { Entity } from '../types';
import { SUBTILES_PER_TILE } from '@/config/units';

function fail(msg: string): never {
  console.error(`FAIL: guardrails: ${msg}`);
  process.exit(1);
}
function eq(label: string, got: unknown, want: unknown): void {
  const g = JSON.stringify(got);
  const w = JSON.stringify(want);
  if (g !== w) fail(`${label}: got ${g}, expected ${w}`);
}

type Body = Record<string, unknown>;
type Sent = [string, Body];

const A = 'n-a';
const B = 'n-b';
const seat = (id: string, roles: number, order: number): MatchSeat => ({ id, name: id, nationId: A, roles, order, kind: 'human' });

const CONFIG: MatchConfig = {
  matchId: 'GUARD',
  matchSeed: 31337,
  tickRateHz: 20,
  inputDelayTicks: 3,
  mapId: 'random',
  players: [
    { id: A, name: 'A', slot: 0, countryId: 'usa' },
    { id: B, name: 'B', slot: 1, countryId: 'china' },
  ],
  seats: [seat('a-pres', ROLE_PRESIDENT, 0), seat('a-prem', ROLE_PREMIER, 1), seat('a-mil', ROLE_MILITARY, 2), seat('a-mine', ROLE_MINING, 3)],
};

function runScenario(): number[] {
  const sim = new Simulation(CONFIG);
  const seqs = new Map<string, number>();
  const step = (list: Sent[] = []): void => {
    const tick = sim.tick + 1;
    const cmds = list.map(([sender, body]) => {
      const seq = seqs.get(sender) ?? 0;
      seqs.set(sender, seq + 1);
      return { ...body, playerId: sender, tick, seq } as unknown as GameCommand;
    });
    sim.step(cmds.sort(compareCommands));
  };
  const idle = (n: number) => {
    for (let i = 0; i < n; i++) step();
  };
  const own = (nation: string, pred: (e: Entity) => boolean = () => true) =>
    sim.state.entities.filter((e) => e.ownerId === nation && e.hp > 0 && pred(e));
  const one = (nation: string, typeId: string): Entity => {
    const e = own(nation, (x) => x.typeId === typeId)[0];
    if (!e) fail(`${nation} has no ${typeId}`);
    return e;
  };
  const seatIndex = (id: string) => sim.state.seats.findIndex((s) => s.id === id);
  const spotFor = (nation: string, sid: string): TilePos => {
    const sp = sim.findPlayer(nation)!.spawn;
    for (let r = 2; r < 16; r++)
      for (let dy = -r; dy <= r; dy++)
        for (let dx = -r; dx <= r; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
          const p = { x: sp.x + dx, y: sp.y + dy };
          if (sim.canPlaceStructure(nation, sid, p)) return p;
        }
    return fail(`no spot for ${nation} ${sid}`);
  };
  const build = (list: [string, string, string][]): void => {
    // [sender, nation, structure]: place them all on one tick, then wait until all are complete.
    const sent: Sent[] = list.map(([sender, nation, sid]) => [sender, { type: 'BUILD_STRUCTURE', structureTypeId: sid, position: spotFor(nation, sid) }]);
    const before = list.map(([, nation, sid]) => own(nation, (e) => e.typeId === sid).length);
    step(sent);
    list.forEach(([, nation, sid], i) => eq(`${nation} placed ${sid}`, own(nation, (e) => e.typeId === sid).length, before[i] + 1));
    for (let i = 0; i < 3000 && list.some(([, nation, sid]) => own(nation, (e) => e.typeId === sid && !e.complete).length > 0); i++) step();
    for (const [, nation, sid] of list) if (own(nation, (e) => e.typeId === sid && !e.complete).length) fail(`${nation} ${sid} never completed`);
  };

  step();
  const a = sim.getPlayer(A);
  const b = sim.getPlayer(B);
  a.credits = 200000;
  b.credits = 200000;

  build([
    ['a-prem', A, 'power_plant'],
    [B, B, 'power_plant'],
  ]);
  build([
    ['a-prem', A, 'barracks'],
    [B, B, 'barracks'],
  ]);
  const barracks = one(A, 'barracks');
  const bBarracks = one(B, 'barracks');
  const MIL = seatIndex('a-mil');
  const MINE = seatIndex('a-mine');

  // --- CANCEL_QUEUE_ITEM refund: a paid head is refunded in full ---------------------------------
  step([['a-mil', { type: 'BUILD_UNIT', producerId: barracks.id, unitTypeId: 'rocket_trooper' }]]);
  step();
  eq('rocket trooper is in progress', [barracks.productionQueue, barracks.productionActive], [['rocket_trooper'], true]);
  let credits = a.credits;
  step([['a-mine', { type: 'CANCEL_QUEUE_ITEM', producerId: barracks.id, index: 0 }]]);
  eq('MINING cannot cancel MIL\'s item', [barracks.productionQueue.length, a.credits], [1, credits]);
  step([['a-mil', { type: 'CANCEL_QUEUE_ITEM', producerId: barracks.id, index: 0 }]]);
  eq('the queuing seat cancels its paid head: full refund', [barracks.productionQueue, barracks.productionActive, barracks.productionProgress, a.credits], [[], false, 0, credits + sim.getPlayer(A).techTree.units.rocket_trooper.cost]);

  // --- MAX_QUEUED_PER_SEAT ------------------------------------------------------------------------
  step([['a-mil', { type: 'BUILD_UNIT', producerId: barracks.id, unitTypeId: 'rifleman', count: 5 }]]);
  step([['a-mil', { type: 'BUILD_UNIT', producerId: barracks.id, unitTypeId: 'rifleman', count: 5 }]]);
  eq('MIL is capped at MAX_QUEUED_PER_SEAT items', barracks.productionSeats.filter((s) => s === MIL).length, MAX_QUEUED_PER_SEAT);
  step([['a-mil', { type: 'BUILD_UNIT', producerId: barracks.id, unitTypeId: 'rifleman' }]]);
  eq('a further item from MIL is rejected', barracks.productionQueue.length, MAX_QUEUED_PER_SEAT);
  // The HUD's read of the same cap (polish loop 27: a 7th click played the confirm cue).
  eq('queueRoomFor: MIL has no room, the seat cap binds', sim.queueRoomFor('a-mil', barracks.id), { room: 0, cap: 'seat' });
  eq('queueRoomFor: MINING still has its own room', sim.queueRoomFor('a-mine', barracks.id), { room: MAX_QUEUED_PER_SEAT, cap: 'seat' });
  step([['a-mine', { type: 'BUILD_UNIT', producerId: barracks.id, unitTypeId: 'engineer', count: 3 }]]);
  eq('the cap is per seat: MINING still queues (engineers are MIL duty too: appended)', [barracks.productionQueue.slice(6), barracks.productionSeats.slice(6)], [['engineer', 'engineer', 'engineer'], [MINE, MINE, MINE]]);
  eq('the queue keeps the seat of every item', barracks.productionSeats.length, barracks.productionQueue.length);

  // --- CANCEL rights on a non-head item (no refund) ---------------------------------------------
  credits = a.credits;
  const len = barracks.productionQueue.length;
  step([['a-mil', { type: 'CANCEL_QUEUE_ITEM', producerId: barracks.id, index: len - 1 }]]);
  eq('MIL cannot cancel MINING\'s item', barracks.productionQueue.length, len);
  step([['a-mine', { type: 'CANCEL_QUEUE_ITEM', producerId: barracks.id, index: len - 1 }]]);
  eq('MINING cancels its own item', barracks.productionQueue.length, len - 1);
  step([['a-pres', { type: 'CANCEL_QUEUE_ITEM', producerId: barracks.id, index: len - 2 }]]);
  eq('PRES cancels another seat\'s item', barracks.productionQueue.length, len - 2);
  step([['a-prem', { type: 'CANCEL_QUEUE_ITEM', producerId: barracks.id, index: 1 }]]);
  eq('PREM cancels another seat\'s item', [barracks.productionQueue.length, barracks.productionSeats[1]], [len - 3, MIL]);
  step([
    ['a-prem', { type: 'CANCEL_QUEUE_ITEM', producerId: barracks.id, index: 99 }],
    ['a-prem', { type: 'CANCEL_QUEUE_ITEM', producerId: barracks.id, index: -1 }],
    ['a-prem', { type: 'CANCEL_QUEUE_ITEM', producerId: bBarracks.id, index: 0 }],
    ['a-prem', { type: 'CANCEL_QUEUE_ITEM', producerId: barracks.id, index: 1.5 }],
  ]);
  eq('out-of-range / foreign / malformed cancels are ignored', barracks.productionQueue.length, len - 3);
  eq('cancelling unpaid items refunds nothing', a.credits <= credits, true);

  // --- Solo nation: no per-seat cap --------------------------------------------------------------
  step([[B, { type: 'BUILD_UNIT', producerId: bBarracks.id, unitTypeId: 'rifleman', count: 5 }]]);
  step([[B, { type: 'BUILD_UNIT', producerId: bBarracks.id, unitTypeId: 'rifleman', count: 5 }]]);
  eq('a single-seat nation keeps the old queue limit', bBarracks.productionQueue.length, 10);

  // Empty the barracks queue (PREM may cancel anything) so it does not interfere below.
  while (barracks.productionQueue.length) step([['a-prem', { type: 'CANCEL_QUEUE_ITEM', producerId: barracks.id, index: barracks.productionQueue.length - 1 }]]);

  // --- CANCEL_QUEUE_ITEM resolves by unit type at execution (polish 7) ---------------------------
  // Two quick right-clicks on Engineer both carry index 2 (computed from the same client view).
  for (const u of ['rifleman', 'engineer', 'engineer', 'rocket_trooper']) step([['a-mil', { type: 'BUILD_UNIT', producerId: barracks.id, unitTypeId: u }]]);
  eq('typed cancel: queue set up', barracks.productionQueue, ['rifleman', 'engineer', 'engineer', 'rocket_trooper']);
  step([
    ['a-mil', { type: 'CANCEL_QUEUE_ITEM', producerId: barracks.id, index: 2, unitTypeId: 'engineer' }],
    ['a-mil', { type: 'CANCEL_QUEUE_ITEM', producerId: barracks.id, index: 2, unitTypeId: 'engineer' }],
  ]);
  eq('two stale-index engineer cancels remove both engineers, not the rocket trooper', barracks.productionQueue, ['rifleman', 'rocket_trooper']);
  step([['a-mil', { type: 'CANCEL_QUEUE_ITEM', producerId: barracks.id, index: 1, unitTypeId: 'engineer' }]]);
  eq('no item of that type left: a no-op', barracks.productionQueue, ['rifleman', 'rocket_trooper']);
  step([['a-mine', { type: 'CANCEL_QUEUE_ITEM', producerId: barracks.id, index: 1, unitTypeId: 'rocket_trooper' }]]);
  eq("a typed cancel still respects seat rights (MINING vs MIL's item)", barracks.productionQueue, ['rifleman', 'rocket_trooper']);
  while (barracks.productionQueue.length) step([['a-prem', { type: 'CANCEL_QUEUE_ITEM', producerId: barracks.id, index: barracks.productionQueue.length - 1 }]]);

  build([['a-mine', A, 'refinery']]);
  build([['a-prem', A, 'war_factory']]);
  const factory = one(A, 'war_factory');

  // --- SET_RALLY / miningRally --------------------------------------------------------------------
  const sp = a.spawn;
  const clampX = (x: number) => Math.max(1, Math.min(sim.state.width - 2, x));
  const clampY = (y: number) => Math.max(1, Math.min(sim.state.height - 2, y));
  const rallyMil = { x: clampX(sp.x + 7), y: clampY(sp.y - 7) };
  const rallyMine = { x: clampX(sp.x - 7), y: clampY(sp.y + 7) };
  step([['a-mil', { type: 'SET_RALLY', structureIds: [factory.id], target: rallyMil }]]);
  eq('MIL sets the producer rally only', [factory.rallyPoint, factory.miningRally], [rallyMil, null]);
  const before = sim.stateHashParts();
  step([['a-mine', { type: 'SET_RALLY', structureIds: [factory.id], target: rallyMine }]]);
  eq('MINING sets miningRally only', [factory.rallyPoint, factory.miningRally], [rallyMil, rallyMine]);
  const after = sim.stateHashParts();
  const di = STATE_HASH_PARTS.indexOf('diplomacy');
  eq('miningRally is hashed in the diplomacy part', before[di] !== after[di], true);
  step([['a-mil', { type: 'SET_RALLY', structureIds: [factory.id], target: rallyMil }]]);
  eq('a MIL-only seat leaves miningRally alone', factory.miningRally, rallyMine);

  const maxIdBefore = sim.state.entities.reduce((m, e) => Math.max(m, e.id), 0);
  step([
    ['a-mil', { type: 'BUILD_UNIT', producerId: factory.id, unitTypeId: 'light_tank' }],
    ['a-mine', { type: 'BUILD_UNIT', producerId: factory.id, unitTypeId: 'harvester' }],
    ['a-mine', { type: 'BUILD_UNIT', producerId: factory.id, unitTypeId: 'recon_buggy' }],
  ]);
  const spawned = new Map<string, { order: string; target: TilePos | null }>();
  for (let i = 0; i < 4000 && spawned.size < 3; i++) {
    step();
    for (const e of sim.state.entities) {
      if (e.id <= maxIdBefore || e.ownerId !== A || e.kind !== 'unit' || spawned.has(e.typeId)) continue;
      spawned.set(e.typeId, { order: e.order, target: e.moveTarget ? { x: e.moveTarget.x, y: e.moveTarget.y } : null });
    }
  }
  eq('light tank heads for the producer rally', spawned.get('light_tank'), { order: 'move', target: rallyMil });
  eq('recon buggy (MINING duty) heads for miningRally', spawned.get('recon_buggy'), { order: 'move', target: rallyMine });
  const harv = spawned.get('harvester');
  if (!harv) fail('no harvester was produced');
  eq('harvesters ignore both rallies', [harv.order, JSON.stringify(harv.target) === JSON.stringify(rallyMil), JSON.stringify(harv.target) === JSON.stringify(rallyMine)], ['harvest', false, false]);

  // --- Priority insertion and the per-seat cap at the war factory ---------------------------------
  step([['a-mil', { type: 'BUILD_UNIT', producerId: factory.id, unitTypeId: 'light_tank', count: 3 }]]);
  step();
  eq('light tank in progress', [factory.productionQueue, factory.productionActive], [['light_tank', 'light_tank', 'light_tank'], true]);
  step([['a-mine', { type: 'BUILD_UNIT', producerId: factory.id, unitTypeId: 'harvester' }]]);
  step([['a-mine', { type: 'BUILD_UNIT', producerId: factory.id, unitTypeId: 'harvester' }]]);
  step([['a-mine', { type: 'BUILD_UNIT', producerId: factory.id, unitTypeId: 'recon_buggy' }]]);
  eq('harvesters go right behind the active item, FIFO; the buggy (MIL duty too) is appended', factory.productionQueue, [
    'light_tank',
    'harvester',
    'harvester',
    'light_tank',
    'light_tank',
    'recon_buggy',
  ]);
  step([['a-mil', { type: 'BUILD_UNIT', producerId: factory.id, unitTypeId: 'light_tank', count: 5 }]]);
  step([['a-mine', { type: 'BUILD_UNIT', producerId: factory.id, unitTypeId: 'harvester', count: 5 }]]);
  const LT = 'light_tank';
  const H = 'harvester';
  eq('both seats capped at 6; priority items stay ahead of the military queue', factory.productionQueue, [LT, H, H, H, H, H, LT, LT, 'recon_buggy', LT, LT, LT]);
  eq('item seats follow the items', factory.productionSeats, [MIL, MINE, MINE, MINE, MINE, MINE, MIL, MIL, MINE, MIL, MIL, MIL]);
  // Empty it again.
  const empty = () => {
    while (factory.productionQueue.length) step([['a-pres', { type: 'CANCEL_QUEUE_ITEM', producerId: factory.id, index: factory.productionQueue.length - 1 }]]);
  };
  empty();

  // FIFO among priority items of different seats: Mining's harvester, then the Premier's MCV.
  build([['a-prem', A, 'radar']]);
  build([['a-prem', A, 'tech_center']]);
  step([['a-mil', { type: 'BUILD_UNIT', producerId: factory.id, unitTypeId: 'light_tank', count: 2 }]]);
  step();
  step([['a-mine', { type: 'BUILD_UNIT', producerId: factory.id, unitTypeId: 'harvester' }]]);
  step([['a-prem', { type: 'BUILD_UNIT', producerId: factory.id, unitTypeId: 'mcv' }]]);
  eq('the MCV goes behind the waiting harvester', factory.productionQueue, [LT, H, 'mcv', LT]);
  step([['a-mine', { type: 'BUILD_UNIT', producerId: factory.id, unitTypeId: 'harvester' }]]);
  eq('priority items keep their arrival order behind the active item', [factory.productionQueue, factory.productionSeats], [
    [LT, H, 'mcv', H, LT],
    [MIL, MINE, seatIndex('a-prem'), MINE, MIL],
  ]);
  empty();
  // No active item (unaffordable head): a priority item goes to the front.
  const saved = a.credits;
  a.credits = 0;
  step([['a-mil', { type: 'BUILD_UNIT', producerId: factory.id, unitTypeId: 'light_tank' }]]);
  step([['a-mine', { type: 'BUILD_UNIT', producerId: factory.id, unitTypeId: 'harvester' }]]);
  eq('with nothing in progress a priority item goes first', [factory.productionQueue, factory.productionActive], [[H, LT], false]);
  empty();
  a.credits = saved;

  // --- A second yard (MCV deploy), then the SELL burst ---------------------------------------------
  const cy = 'construction_yard';
  const mcv = one(A, 'mcv');
  const anchorAround = (): TilePos | null => {
    const tx = Math.floor(mcv.x / SUBTILES_PER_TILE);
    const ty = Math.floor(mcv.y / SUBTILES_PER_TILE);
    for (let dy = -2; dy <= 0; dy++) for (let dx = -2; dx <= 0; dx++) if (sim.canPlaceStructure(A, cy, { x: tx + dx, y: ty + dy })) return { x: tx + dx, y: ty + dy };
    return null;
  };
  let at = mcv.order === 'idle' ? anchorAround() : null;
  for (const [dx, dy] of [[9, 0], [0, 9], [-9, 0], [0, -9], [9, 9], [-9, -9], [9, -9], [-9, 9]]) {
    if (at) break;
    step([['a-prem', { type: 'MOVE', unitIds: [mcv.id], target: { x: clampX(sp.x + dx), y: clampY(sp.y + dy) } }]]);
    for (let i = 0; i < 600 && mcv.order !== 'idle'; i++) step();
    at = anchorAround();
  }
  if (!at) fail('no deploy spot for the MCV');
  step([['a-prem', { type: 'BUILD_STRUCTURE', structureTypeId: cy, position: at }]]);
  step();
  const yards = () => own(A, (e) => e.kind === 'structure' && e.typeId === cy).length;
  eq('two construction yards', yards(), 2);
  idle(SELL_INTERVAL);

  const structs = () => own(A, (e) => e.kind === 'structure');
  const startCount = structs().length;
  const enemyStruct = one(B, 'power_plant');
  const burst = (): Sent[] => {
    // Non-yards first (by id), then the yards; cycled to 64 commands; the first one is a foreign target.
    const list = structs().sort((x, y) => (x.typeId === cy ? 1 : 0) - (y.typeId === cy ? 1 : 0) || x.id - y.id);
    const out: Sent[] = [['a-prem', { type: 'SELL', structureId: enemyStruct.id }]];
    for (let i = 1; i < 64; i++) out.push(['a-prem', { type: 'SELL', structureId: list.length ? list[i % list.length].id : 0 }]);
    return out;
  };
  step([['a-mil', { type: 'SELL', structureId: structs()[0].id }]]);
  eq('MIL cannot sell', structs().length, startCount);
  const t0 = sim.tick + 1;
  const soldAt: number[] = [];
  let soldYards = 0;
  for (let i = 0; i < SELL_INTERVAL * (startCount + 2); i++) {
    const n = structs().length;
    const y = yards();
    step(burst());
    const d = n - structs().length;
    if (d < 0 || d > 1) fail(`tick ${sim.tick}: ${d} structures sold in one tick`);
    if (d === 1) soldAt.push(sim.tick - t0);
    soldYards += y - yards();
  }
  eq('one structure per SELL_INTERVAL ticks until only the last yard is left', soldAt, Array.from({ length: startCount - 1 }, (_, i) => i * SELL_INTERVAL));
  eq('the other yard was sellable, the last one never', [soldYards, yards(), structs().length], [1, 1, 1]);
  eq('lastSellTick records the last sale', a.lastSellTick, t0 + soldAt[soldAt.length - 1]);
  idle(SELL_INTERVAL * 2);
  step([['a-prem', { type: 'SELL', structureId: one(A, cy).id }]]);
  eq('the last yard stays unsellable with the interval free', yards(), 1);

  // --- Captured tech building: never sold (it only changes hands) ---------------------------------
  const tech = sim.state.entities.filter((e) => e.hp > 0 && sim.isTechStructure(e)).sort((x, y) => x.id - y.id)[0];
  if (!tech) fail('the map has no tech building');
  tech.ownerId = B; // as if captured (both runs poke identically)
  eq('a captured tech building has no sell value', sim.sellValue(tech), 0);
  step([[B, { type: 'SELL', structureId: tech.id }]]);
  eq('SELL leaves a captured tech building standing', [tech.hp > 0, sim.getEntity(tech.id) !== undefined, sim.findPlayer(B)!.lastSellTick], [true, true, -1]);

  // --- Foundation cancel refund scales with remaining hp (polish 7) --------------------------------
  {
    const ppCost = sim.getPlayer(B).techTree.structures.power_plant.cost;
    step([[B, { type: 'BUILD_STRUCTURE', structureTypeId: 'power_plant', position: spotFor(B, 'power_plant') }]]);
    const fnd = own(B, (e) => e.typeId === 'power_plant' && !e.complete)[0];
    if (!fnd) fail('no power plant foundation');
    eq('an undamaged foundation cancels for a full refund', sim.sellValue(fnd), ppCost);
    fnd.hp = 1; // as if shot down to 1 hp (both runs poke identically)
    eq('a 1-hp foundation refunds by its remaining hp, not in full', sim.sellValue(fnd), Math.floor(ppCost / fnd.maxHp));
    step([[B, { type: 'SELL', structureId: fnd.id }]]);
    eq('the foundation is gone', sim.getEntity(fnd.id), undefined);
  }

  // --- Solo nation: several sells per tick and its last yard, as before ----------------------------
  const bCount = own(B, (e) => e.kind === 'structure').length;
  step([
    [B, { type: 'SELL', structureId: one(B, 'power_plant').id }],
    [B, { type: 'SELL', structureId: one(B, 'barracks').id }],
    [B, { type: 'SELL', structureId: one(B, cy).id }],
  ]);
  eq('a single-seat nation sells several structures in one tick, its last yard included', own(B, (e) => e.kind === 'structure').length, bCount - 3);

  idle(5);
  return sim.stateHashParts();
}

/** A 2-seat nation whose partner left plays like a single-seat nation again (polish loop 13). */
function checkPartnerLeft(): void {
  const cfg: MatchConfig = {
    ...CONFIG,
    matchId: 'GUARD-LEFT',
    seats: [seat('a-1', ROLE_PRESIDENT | ROLE_MILITARY, 0), seat('a-2', ROLE_PREMIER | ROLE_MINING, 1)],
  };
  const sim = new Simulation(cfg);
  const seqs = new Map<string, number>();
  const step = (list: Sent[] = []): void => {
    const tick = sim.tick + 1;
    const cmds = list.map(([sender, body]) => {
      const seq = seqs.get(sender) ?? 0;
      seqs.set(sender, seq + 1);
      return { ...body, playerId: sender, tick, seq } as unknown as GameCommand;
    });
    sim.step(cmds.sort(compareCommands));
  };
  const own = (pred: (e: Entity) => boolean) => sim.state.entities.filter((e) => e.ownerId === A && e.hp > 0 && pred(e));
  const spot = (sid: string): TilePos => {
    const sp = sim.findPlayer(A)!.spawn;
    for (let r = 2; r < 16; r++)
      for (let dy = -r; dy <= r; dy++)
        for (let dx = -r; dx <= r; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
          const p = { x: sp.x + dx, y: sp.y + dy };
          if (sim.canPlaceStructure(A, sid, p)) return p;
        }
    return fail(`no spot for ${sid}`);
  };
  step();
  sim.getPlayer(A).credits = 200000;
  for (const sid of ['power_plant', 'barracks']) {
    step([['a-2', { type: 'BUILD_STRUCTURE', structureTypeId: sid, position: spot(sid) }]]);
    for (let i = 0; i < 3000 && own((e) => e.typeId === sid && !e.complete).length > 0; i++) step();
    if (own((e) => e.typeId === sid && e.complete).length !== 1) fail(`partner-left: ${sid} never completed`);
  }
  step([[RELAY_SEAT_ID, { type: 'SEAT_LEFT', seat: 'a-2' }]]);
  eq('partner-left: a-2 inactive', sim.state.seats.filter((s) => s.id.startsWith('a-')).map((s) => s.active), [true, false]);
  const barracks = own((e) => e.typeId === 'barracks')[0];
  step([
    ['a-1', { type: 'BUILD_UNIT', producerId: barracks.id, unitTypeId: 'rifleman', count: 5 }],
    ['a-1', { type: 'BUILD_UNIT', producerId: barracks.id, unitTypeId: 'rifleman', count: 5 }],
  ]);
  eq('partner-left: the lone seat is not capped at MAX_QUEUED_PER_SEAT', barracks.productionQueue.length, 10);
  eq('partner-left: queueRoomFor counts only the whole queue', sim.queueRoomFor('a-1', barracks.id), { room: MAX_PRODUCTION_QUEUE - 10, cap: 'queue' });
  const before = own((e) => e.kind === 'structure').length;
  step([
    ['a-1', { type: 'SELL', structureId: own((e) => e.typeId === 'power_plant')[0].id }],
    ['a-1', { type: 'SELL', structureId: barracks.id }],
  ]);
  eq('partner-left: the lone seat sells several structures in one tick', own((e) => e.kind === 'structure').length, before - 2);
}

export function checkGuardrails(): void {
  const t = Date.now();
  const h1 = runScenario();
  console.log('guardrails: cancel rights/refund, per-seat cap, priority insertion, miningRally, harvesters ignore rallies ok');
  console.log(`guardrails: 64xSELL bursts sell one structure per ${SELL_INTERVAL} ticks; the last yard is unsellable; solo nations unchanged`);
  const h2 = runScenario();
  eq('two scenario runs hash identically', h2, h1);
  console.log(`guardrails: two runs agree (${Date.now() - t} ms)`);
  checkPartnerLeft();
  console.log('guardrails: a nation whose partner left is unguarded again (no per-seat cap, free selling)');
}
