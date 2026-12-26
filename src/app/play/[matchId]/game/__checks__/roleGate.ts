/**
 * Client role gating checks (backlog M3.2), run by `npm run test:relay`. Pure: a real Simulation with
 * a four-seat nation (one role each) next to a legacy nation with an implicit all-role seat.
 *
 * - The acceptance pair: the Premier cannot queue a tank and Mining Command cannot fire powers; both
 *   are refused with "Held by <name> (<title>)" naming the seat that holds the role.
 * - The pre-check mirrors the sim: for every seat and every starting unit, gateCommand(MOVE) allows
 *   the order exactly when the sim, stepping that same MOVE, actually moves the unit (duty filter).
 * - Queue / place / repair / sell / power / rally verdicts equal the sim's rules for every seat.
 * - Roles are read live: after the President hands Chief of Defence to the Premier (ASSIGN_ROLE through
 *   the sim), the Premier may queue the tank and the old holder may not.
 * - The implicit all-role seat (skirmish, legacy rooms) is never refused: play is unchanged.
 * - Field Orders in a shared nation name who does a step and offer no button that would be refused.
 * - Code review aid: HudSnapshot (the only game data in React state) carries no role masks.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { Simulation, type Entity, type LocalCommand } from '@/engine';
import { compareCommands, type GameCommand, type MatchConfig, type MatchSeat } from '@/shared/types';
import { ALL_ROLES, CABINET_ROLES, COMMAND_ROLE_MASK, ROLE_MILITARY, ROLE_MINING, ROLE_PREMIER, ROLE_PRESIDENT, commandAllowed } from '@/shared/roles';
import { structureDuty, unitDuty } from '@/config/roles';
import { SUBTILES_PER_TILE } from '@/config/units';
import { CHAIR_AIR, CHAIR_DEFENCE } from '@/config/theatre';
import { crisisSession } from '@/lib/crisis';
import { dutiesOf, gateCommand, heldBy, mayCommandUnit, mayPlaceStructure, mayQueueUnit, mayRepair, roleTitles, seatRoles } from '../roleGate';
import FieldOrders from '../../FieldOrders';
import type { HudStructureButton, HudUnitButton } from '../controller';

let failures = 0;
let passed = 0;
function check(cond: unknown, msg: string) {
  if (cond) passed++;
  else {
    failures++;
    console.error(`  FAIL ${msg}`);
  }
}

const A = 'n-a';
const B = 'n-b';
const seat = (id: string, name: string, roles: number, order: number): MatchSeat => ({ id, name, nationId: A, roles, order, kind: 'human' });
const SEATS = [
  seat('a-pres', 'Ana', ROLE_PRESIDENT, 0),
  seat('a-prem', 'Ben', ROLE_PREMIER, 1),
  seat('a-mine', 'Cy', ROLE_MINING, 2),
  seat('a-mil', 'Dee', ROLE_MILITARY, 3),
];
const CONFIG: MatchConfig = {
  matchId: 'GATE',
  matchSeed: 777,
  tickRateHz: 20,
  inputDelayTicks: 3,
  mapId: 'random',
  players: [
    { id: A, name: 'A', slot: 0, countryId: 'usa' },
    { id: B, name: 'B', slot: 1, countryId: 'china' },
  ],
  seats: SEATS,
};

function makeSim(): { sim: Simulation; step: (list?: [string, LocalCommand][]) => void } {
  const sim = new Simulation(CONFIG);
  const seqs = new Map<string, number>();
  const step = (list: [string, LocalCommand][] = []) => {
    const tick = sim.tick + 1;
    const cmds = list.map(([sender, body]) => {
      const seq = seqs.get(sender) ?? 0;
      seqs.set(sender, seq + 1);
      return { ...body, playerId: sender, tick, seq } as unknown as GameCommand;
    });
    sim.step(cmds.sort(compareCommands));
  };
  step();
  return { sim, step };
}

const units = (sim: Simulation, nation: string): Entity[] => sim.state.entities.filter((e) => e.ownerId === nation && e.kind === 'unit' && e.hp > 0);

// --- Acceptance: Premier cannot queue a tank; Mining Command cannot fire powers ------------------
{
  const { sim } = makeSim();
  const tank: LocalCommand = { type: 'BUILD_UNIT', producerId: 1, unitTypeId: 'light_tank', count: 1 };
  const power: LocalCommand = { type: 'USE_POWER', powerId: 'airstrike', target: { x: 10, y: 10 } };
  check(gateCommand(sim, 'a-prem', A, tank) === 'Held by Dee (Chief of Defence)', `premier tank refusal: ${gateCommand(sim, 'a-prem', A, tank)}`);
  check(gateCommand(sim, 'a-mil', A, tank) === null, 'chief of defence may queue a tank');
  check(gateCommand(sim, 'a-mine', A, power) === 'Held by Ana (President)', `mining power refusal: ${gateCommand(sim, 'a-mine', A, power)}`);
  check(gateCommand(sim, 'a-prem', A, power) !== null && gateCommand(sim, 'a-mil', A, power) !== null, 'only the President fires powers');
  check(gateCommand(sim, 'a-pres', A, power) === null, 'president may fire powers');
  check(heldBy(sim, 'a-pres', ROLE_PRESIDENT) === null, 'heldBy is null for the holder');
  check(heldBy(sim, 'a-prem', ROLE_MINING | ROLE_MILITARY) === 'Held by Cy (Mining Command) or Dee (Chief of Defence)', 'heldBy lists every holder');
  check(roleTitles(ALL_ROLES).join(',') === 'President,Premier,Mining Command,Chief of Defence', 'role titles in ROLE_ORDER');
}

// --- Mirror: gateCommand(MOVE) == the sim actually moving the unit --------------------------------
{
  for (const s of SEATS) {
    const probe = makeSim();
    for (const u of units(probe.sim, A)) {
      const { sim, step } = makeSim();
      const target = { x: Math.floor(u.x / SUBTILES_PER_TILE) + 3, y: Math.floor(u.y / SUBTILES_PER_TILE) + 3 };
      const cmd: LocalCommand = { type: 'MOVE', unitIds: [u.id], target };
      const allowed = gateCommand(sim, s.id, A, cmd) === null;
      step([[s.id, cmd]]);
      const moved = sim.getEntity(u.id)?.order === 'move';
      check(allowed === moved, `MOVE mirror: seat ${s.id} unit ${u.typeId} gate=${allowed} sim=${moved}`);
      check(allowed === mayCommandUnit(sim, seatRoles(sim, s.id), A, sim.getEntity(u.id)!), `mayCommandUnit agrees for ${s.id}/${u.typeId}`);
    }
  }
}

// --- Fine rules for every seat equal the sim's rules ------------------------------------------------
{
  const { sim } = makeSim();
  const me = sim.findPlayer(A)!;
  for (const s of SEATS) {
    const roles = seatRoles(sim, s.id);
    check(roles === s.roles, `seat ${s.id} roles read from the sim`);
    for (const id of Object.keys(me.techTree.units)) {
      const def = me.techTree.units[id];
      const cmd: LocalCommand = { type: 'BUILD_UNIT', producerId: 1, unitTypeId: id, count: 1 };
      const want = (unitDuty(def) & roles) !== 0;
      check(mayQueueUnit(roles, def) === want && (gateCommand(sim, s.id, A, cmd) === null) === want, `BUILD_UNIT ${id} for ${s.id}`);
    }
    for (const id of me.techTree.structureIds) {
      const def = me.techTree.structures[id];
      const cmd: LocalCommand = { type: 'BUILD_STRUCTURE', structureTypeId: id, position: { x: 1, y: 1 } };
      const want = (structureDuty(def) & roles) !== 0 && commandAllowed('BUILD_STRUCTURE', roles);
      check(mayPlaceStructure(roles, def) === (structureDuty(def) & roles) > 0 && (gateCommand(sim, s.id, A, cmd) === null) === want, `BUILD_STRUCTURE ${id} for ${s.id}`);
    }
    for (const type of ['SELL', 'USE_POWER', 'SET_RALLY', 'PROPOSE_ALLIANCE', 'ASSIGN_ROLE'] as const) {
      const cmd = (
        type === 'SELL'
          ? { type, structureId: 1 }
          : type === 'USE_POWER'
            ? { type, powerId: 'airstrike', target: { x: 1, y: 1 } }
            : type === 'SET_RALLY'
              ? { type, structureIds: [1], target: null }
              : type === 'PROPOSE_ALLIANCE'
                ? { type, to: B }
                : { type, seat: 'a-prem', role: ROLE_MINING }
      ) as LocalCommand;
      check((gateCommand(sim, s.id, A, cmd) === null) === ((COMMAND_ROLE_MASK[type] & roles) !== 0), `${type} coarse gate for ${s.id}`);
    }
  }
  // Repair: PREM on anything, MINING only on mining-duty structures (a construction yard is not).
  const yard = sim.state.entities.find((e) => e.ownerId === A && e.kind === 'structure');
  if (yard) {
    check(mayRepair(sim, ROLE_PREMIER, yard) && !mayRepair(sim, ROLE_MINING, yard), 'repair duty on a non-mining structure');
    const cmd: LocalCommand = { type: 'REPAIR', structureIds: [yard.id], enabled: true };
    check(gateCommand(sim, 'a-mine', A, cmd) === 'Held by Ben (Premier)', 'mining may not repair the yard');
  }
}

// --- Live roles: ASSIGN_ROLE moves Chief of Defence to the Premier ---------------------------------
{
  const { sim, step } = makeSim();
  const tank: LocalCommand = { type: 'BUILD_UNIT', producerId: 1, unitTypeId: 'light_tank', count: 1 };
  step([['a-pres', { type: 'ASSIGN_ROLE', seat: 'a-prem', role: ROLE_MILITARY }]]);
  check(seatRoles(sim, 'a-prem') === (ROLE_PREMIER | ROLE_MILITARY), 'premier now holds Chief of Defence');
  check(gateCommand(sim, 'a-prem', A, tank) === null, 'premier may queue the tank after ASSIGN_ROLE');
  check(gateCommand(sim, 'a-mil', A, { type: 'MOVE', unitIds: [units(sim, A)[0].id], target: { x: 1, y: 1 } }) !== null, 'the old holder (now an observer) is refused');
  check(gateCommand(sim, 'a-mil', A, tank) === 'Held by Ben (Chief of Defence)', 'refusal names the new holder');
}

// --- Implicit seat (skirmish / legacy): never refused ---------------------------------------------
{
  const { sim } = makeSim();
  check(seatRoles(sim, B) === ALL_ROLES, 'implicit seat holds every role');
  const me = sim.findPlayer(B)!;
  const cmds: LocalCommand[] = [
    ...units(sim, B).map((u): LocalCommand => ({ type: 'MOVE', unitIds: [u.id], target: { x: 1, y: 1 } })),
    ...Object.keys(me.techTree.units).map((id): LocalCommand => ({ type: 'BUILD_UNIT', producerId: 1, unitTypeId: id, count: 1 })),
    ...me.techTree.structureIds.map((id): LocalCommand => ({ type: 'BUILD_STRUCTURE', structureTypeId: id, position: { x: 1, y: 1 } })),
    { type: 'USE_POWER', powerId: 'x', target: { x: 1, y: 1 } },
    { type: 'SELL', structureId: 1 },
  ];
  for (const c of cmds) check(gateCommand(sim, B, B, c) === null, `implicit seat allowed ${c.type}`);
}

// --- Code review aid: no role masks in the HUD snapshot (React state) ------------------------------
{
  const src = readFileSync(join(__dirname, '..', 'controller.ts'), 'utf8');
  const start = src.indexOf('export interface HudSnapshot');
  const end = src.indexOf('\n}\n', start);
  const block = src.slice(start, end);
  check(start >= 0 && end > start, 'HudSnapshot found');
  check(!/RoleMask|\broles\s*[:?]/.test(block), 'HudSnapshot carries no role masks');
}

// --- Shared nation: Field Orders name who does a step and what this seat can do meanwhile ----------
{
  const [BEN, CY, DEE] = ['Held by Ben (Premier)', 'Held by Cy (Mining Command)', 'Held by Dee (Chief of Defence)'];
  type Duty = { base?: boolean; mining?: boolean; army?: boolean; president?: boolean };
  const nameOf: Record<string, string> = { construction_yard: 'Construction Yard', power_plant: 'Power Plant', refinery: 'Ore Refinery', barracks: 'Barracks', gun_turret: 'Gun Turret', war_factory: 'War Factory', radar: 'Radar Dome', tech_center: 'Tech Center', superweapon_site: 'Superweapon Site' };
  const structuresFor = (d: Duty, owned: Record<string, number>, over: Record<string, Partial<HudStructureButton>> = {}): HudStructureButton[] =>
    Object.keys(nameOf).map((id) => {
      const ok = !!d.base || (id === 'refinery' && !!d.mining) || (id === 'superweapon_site' && !!d.president);
      return {
        id, name: nameOf[id], description: '', cost: 500, available: true, footprint: '2x2', power: 0, defence: null, constructing: null, constructingCount: 0,
        owned: owned[id] ?? 0, permitted: ok, heldBy: ok ? null : id === 'refinery' ? 'Held by Ben (Premier) or Cy (Mining Command)' : BEN, ...over[id],
      };
    });
  const unitsFor = (d: Duty): HudUnitButton[] => {
    const unit = (id: string, warhead: string | null, ok: boolean, heldBy: string): HudUnitButton => ({
      id, name: id, description: '', matchup: warhead && 'x', warhead, harvester: id === 'harvester', cost: 600, available: true, producerId: 7, exclusive: false,
      queued: 0, progress: null, waitingForFunds: false, repeat: false, permitted: ok, heldBy: ok ? null : heldBy, cancellable: 0,
    });
    return [unit('rifleman', 'small_arms', !!d.army, DEE), unit('light_tank', 'cannon', !!d.army, DEE), unit('recon_buggy', 'small_arms', !!(d.army || d.mining), DEE), unit('harvester', null, !!d.mining, CY), unit('mcv', null, !!d.base, BEN), unit('engineer', null, !!(d.army || d.mining), DEE)];
  };
  const noop = () => {};
  const render = (d: Duty, owned: Record<string, number>, over: Record<string, unknown> = {}, structOver: Record<string, Partial<HudStructureButton>> = {}) => {
    const units = unitsFor(d);
    const html = renderToStaticMarkup(
      createElement(FieldOrders, {
        structures: structuresFor(d, { construction_yard: 1, ...owned }, structOver), units, factoryUnits: units.filter((u) => u.warhead === 'cannon' || u.harvester), harvesters: 2, armyCount: 0, radar: 'no_radar', enemyDirection: null, touch: false,
        onBuild: noop, onTrain: noop, onAttack: noop, onSell: noop, onDeployMcv: noop, onScout: noop, onShowHarvester: noop, onCaptureDerrick: noop, ...over,
      }),
    );
    const [phone, desk] = html.split('Field orders</h2>');
    const buttons = [...html.matchAll(/<button[^>]*>(.*?)<\/button>/g)].map((m) => m[1].replace(/<[^>]*>/g, '')).filter((t) => /^(Build|Train|Sell|Deploy|Attack|Capture)/.test(t));
    return { phone, desk, buttons };
  };
  const president = render({ president: true }, {});
  check(president.phone.includes('Waiting for Ben (Premier) to build a Power Plant') && president.desk.includes('Waiting for Ben (Premier) to build a Power Plant'), 'shared nation: the President reads who builds the Power Plant');
  check(president.desk.includes('fire support powers') && president.buttons.length === 0, `shared nation: with what to do meanwhile and no order that would be refused (${president.buttons.join()})`);
  const low = render({ president: true }, { power_plant: 1 }, { lowPower: true });
  check(low.phone.includes('Power low: Waiting for Ben (Premier)') && !/Power low: build/.test(low.phone + low.desk) && low.buttons.length === 0, 'shared nation: low power names the Premier');
  const vacant = render({ president: true }, {}, {}, { power_plant: { heldBy: 'Held by vacant (Premier)' } });
  check(vacant.phone.includes('Premier is vacant: claim it to build a Power Plant'), 'shared nation: a vacant post says to claim it');
  // Mining Command: past the Premier's plant, to its own refinery; the Chief of Defence: to the army.
  const mining = render({ mining: true }, { power_plant: 1 });
  check(mining.phone.includes('Build an Ore Refinery') && mining.buttons.every((b) => /Ore Refinery/.test(b)) && mining.buttons.length > 0, `shared nation: Mining Command gets its refinery (${mining.buttons.join()})`);
  const army = render({ army: true }, { power_plant: 1, refinery: 1, barracks: 1, war_factory: 1 });
  check(army.phone.includes('Train 5 combat units') && army.buttons.length > 0 && army.buttons.every((b) => /^Train 5/.test(b)), `shared nation: the Chief of Defence trains past the Premier's steps (${army.buttons.join()})`);
  const early = render({ army: true }, {});
  check(early.phone.includes('Waiting for Ben (Premier) to build a Power Plant') && early.desk.includes('You command the army'), 'shared nation: with no Barracks yet the Chief of Defence waits for the base');
  // Opening done: only the army's commander gets ATTACK; nobody is told to rebuild an army they do not run.
  const built = { power_plant: 2, refinery: 2, barracks: 1, gun_turret: 1, war_factory: 1, radar: 1 };
  const late = { armyCount: 9, attackArmyCount: 0, radar: 'online', enemyDirection: 'east', credits: 9000, mcv: 'field' };
  const presLate = render({ president: true }, built, late);
  check(presLate.phone.includes('Waiting for Dee (Chief of Defence) to lead the attack to the east') && presLate.buttons.length === 0, `shared nation: the attack belongs to the Chief of Defence (${presLate.buttons.join()})`);
  const premLate = render({ base: true }, built, late);
  check(premLate.phone.includes('Build a Tech Center') && premLate.buttons.some((b) => /^Build/.test(b)) && !premLate.buttons.some((b) => /^(Attack|Train)/.test(b)), `shared nation: the Premier leads with the next building (${premLate.buttons.join()})`);
  // Emergencies: each names its holder.
  const noHarvester = render({ base: true }, built, { harvesters: 0 });
  check(noHarvester.phone.includes('No harvester: Waiting for Cy (Mining Command) to train one'), 'shared nation: a lost harvester names Mining Command');
  const stalled = render({ army: true }, built, { harvestersStalled: 1 });
  check(!stalled.buttons.some((b) => /^Sell/.test(b)) && /ask Ben \(Premier\) to sell/.test(stalled.desk), 'shared nation: a stalled harvester offers no SELL to a seat that may not sell');
  const noYard = { available: false, reason: 'Requires Construction Yard' };
  const yard = render({ president: true }, built, { mcv: 'field' }, Object.fromEntries(Object.keys(nameOf).map((id) => [id, noYard])));
  check(yard.phone.includes('Waiting for Ben (Premier) to deploy the MCV') && yard.buttons.length === 0, 'shared nation: without a yard the MCV is the Premier\'s');
  // One commander for the whole nation: unchanged.
  const solo = render({ base: true, mining: true, army: true, president: true }, {});
  check(solo.phone.includes('Build a Power Plant') && !/Waiting for/.test(solo.phone + solo.desk) && solo.buttons.length > 0, 'shared nation: a seat with every duty sees the plain orders');
  // The phone's minimap is behind the Map button.
  const radar = render({ base: true, mining: true, army: true, president: true }, { ...built, radar: 0 }, { armyCount: 9, minimapInDrawer: true });
  check(radar.desk.includes('Tap Map to see it.'), 'field orders: the phone radar step points at the Map button');
}

// World Crisis: eight chairs, their own titles, and each may do its own work only.
{
  const { config, playerId } = crisisSession({ theatre: 'gulf', side: 1, chair: CHAIR_AIR }, 'Ada');
  const sim = new Simulation(config);
  const nation = 'n-iran';
  const verdict = (cmd: LocalCommand) => gateCommand(sim, playerId, nation, cmd);
  check(verdict({ type: 'BUY', item: 'drone', count: 4 }) === null, 'crisis: the air chair buys drones');
  const refused = verdict({ type: 'SET_BUDGET', shares: [20, 20, 20, 20, 10, 10] });
  check(/Finance Minister/.test(refused ?? ''), `crisis: the budget is the Finance Minister's (${refused})`);
  const unit = (typeId: string) => sim.state.entities.find((e) => e.kind === 'unit' && e.ownerId === nation && e.typeId === typeId)?.id ?? -1;
  const move = (typeId: string) => verdict({ type: 'MOVE', unitIds: [unit(typeId)], target: { x: 60, y: 60 } });
  check(move('ballistic_launcher') === null, 'crisis: its own launchers move');
  check(/Navy/.test(move('missile_boat') ?? ''), `crisis: a boat belongs to the Navy (${move('missile_boat')})`);
  check(roleTitles(CHAIR_AIR, CABINET_ROLES).join() === 'Air and Missile Forces' && roleTitles(ROLE_PRESIDENT).join() === 'President', 'crisis: the chairs have titles of their own');
  check((dutiesOf(sim).repair & CHAIR_AIR) === 0 && dutiesOf(sim).sell === CHAIR_DEFENCE, 'crisis: repairs and sales are the Defence Minister\'s');
}

console.log(`role gate: ${passed} passed, ${failures} failed`);
if (failures) process.exit(1);
