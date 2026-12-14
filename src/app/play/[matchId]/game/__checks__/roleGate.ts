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
 * - Code review aid: HudSnapshot (the only game data in React state) carries no role masks.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Simulation, type Entity, type LocalCommand } from '@/engine';
import { compareCommands, type GameCommand, type MatchConfig, type MatchSeat } from '@/shared/types';
import { ALL_ROLES, COMMAND_ROLE_MASK, ROLE_MILITARY, ROLE_MINING, ROLE_PREMIER, ROLE_PRESIDENT, commandAllowed } from '@/shared/roles';
import { structureDuty, unitDuty } from '@/config/roles';
import { SUBTILES_PER_TILE } from '@/config/units';
import { gateCommand, heldBy, mayCommandUnit, mayPlaceStructure, mayQueueUnit, mayRepair, roleTitles, seatRoles } from '../roleGate';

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

console.log(`role gate: ${passed} passed, ${failures} failed`);
if (failures) process.exit(1);
