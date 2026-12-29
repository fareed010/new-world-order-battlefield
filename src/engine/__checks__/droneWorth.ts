/**
 * What drones are worth (docs/loops/263-native-weapons-and-fpv.md, "What must come out"), for each nation with drones of its own:
 * - equal money in Drone Teams and launches loses the field against five main tanks with two rifle squads that come for the teams: all teams
 *   die, and more than half of what came still stands. What the drones took for their money is said beside it;
 * - a launch by a good hand, at the rear or at what is dear and thin, takes far more than one sent from above at the front of a tank.
 * Whole matches between computer players: droneMatches.ts --table.
 */
import assert from 'node:assert/strict';
import { DRONE_ROWS, DRONE_TEAM } from '@/config/arsenal';
import { NEW_MATCH_RULES, getCountryTechTree, type PlayableCountryId } from '@/config/countries';
import { headingOf } from '../drive';
import type { Entity } from '../types';
import { Field } from './directControl';

const RULES = { ...NEW_MATCH_RULES, steadyWar: true, spacing: true, drones: true };
const TANKS = 5;
const NATIONS = Object.keys(DRONE_ROWS) as PlayableCountryId[];
/** No active protection: what a hit does is what the drone does. */
const PLAIN: PlayableCountryId = 'russia';

function field(nation: PlayableCountryId, foe: PlayableCountryId): Field {
  const f = new Field(undefined, RULES);
  f.a.techTree = getCountryTechTree(nation, null, RULES);
  f.b.techTree = getCountryTechTree(foe, null, RULES);
  return f;
}
const costOf = (f: Field, e: Entity) => f.sim.getUnitDef(e)!.cost;
const worth = (f: Field, units: readonly Entity[]) => units.reduce((sum, e) => sum + (costOf(f, e) * Math.max(0, e.hp)) / e.maxHp, 0);
const alive = (units: readonly Entity[]) => units.filter((e) => e.hp > 0);
const flying = (f: Field) => f.sim.state.entities.filter((e) => e.flight && !e.flight.end);

/** As many teams as a nation may have, and the rest of the same money for launches, against tanks that know where they are. */
function fight(nation: PlayableCountryId, foe: PlayableCountryId): { teams: number; standsPct: number; spent: number; took: number } {
  const f = field(nation, foe);
  // Both sides see all of it: neither is helped by the fog.
  Object.assign(f.sim, { seenBy: () => true });
  const line = [...Array.from({ length: TANKS }, (_, i) => f.unit(f.b, 'heavy_tank', 46, 26 + i * 3)), f.unit(f.b, 'rifleman', 47, 30), f.unit(f.b, 'rifleman', 47, 35)];
  const money = worth(f, line);
  const def = f.a.techTree.units[DRONE_TEAM.id];
  const teams = Array.from({ length: def.mostOwned!.with!.most }, (_, i) => Object.assign(f.unit(f.a, DRONE_TEAM.id, 20, 29 + i * 3), { cooldown: 0 }));
  let purse = Math.floor(money - worth(f, teams));
  const start = purse;
  for (let tick = 0; tick < 20 * 120 && alive(line).length && alive(teams).length; tick++) {
    f.a.credits = purse; // no income
    const [target] = alive(teams);
    const prey = alive(line).sort((p, q) => costOf(f, q) - costOf(f, p) || p.hp - q.hp || p.id - q.id)[0];
    f.step(...(tick % 20 ? [] : [
      ...alive(teams).filter((t) => t.order !== 'attack').map((t): ['n-0', { type: 'ATTACK'; unitIds: number[]; targetId: number }] => ['n-0', { type: 'ATTACK', unitIds: [t.id], targetId: prey.id }]),
      ['n-1', { type: 'ATTACK', unitIds: alive(line).map((e) => e.id), targetId: target.id }] as ['n-1', { type: 'ATTACK'; unitIds: number[]; targetId: number }],
    ]));
    purse = Math.min(purse, f.a.credits);
  }
  return { teams: alive(teams).length, standsPct: (100 * worth(f, line)) / money, spent: start - purse + teams.length * def.cost - worth(f, teams), took: money - worth(f, line) };
}

/** Credits that one launch takes of a lone target when all of it arrives, at the side that is turned to it. */
function launch(nation: PlayableCountryId, prey: string, rear: boolean): number {
  const f = field(nation, PLAIN);
  const t = f.unit(f.b, prey, 40, 32);
  const team = Object.assign(f.unit(f.a, DRONE_TEAM.id, 24, 32), { cooldown: 0 });
  f.unit(f.a, 'engineer', 40, 36);
  const turn = () => (t.heading = rear ? headingOf(t.x - team.x, t.y - team.y) : headingOf(team.x - t.x, team.y - t.y));
  f.b.techTree = { ...f.b.techTree, units: Object.fromEntries(Object.entries(f.b.techTree.units).map(([id, u]) => [id, { ...u, droneGun: undefined, weapon: null }])) };
  turn();
  f.silence(2);
  f.step(['n-0', { type: 'ATTACK', unitIds: [team.id], targetId: t.id }]);
  assert.equal(flying(f).length, f.a.techTree.units[DRONE_TEAM.id].weapon!.sends!.count, 'setup: no launch');
  f.step(['n-0', { type: 'STOP', unitIds: [team.id] }]);
  for (let i = 0; i < 400 && flying(f).length && t.hp > 0; i++) {
    turn();
    f.step();
  }
  return costOf(f, t) - worth(f, [t]);
}

const said: string[] = [];
const wrong: string[] = [];
for (const nation of NATIONS) {
  const fights = NATIONS.map((foe) => ({ foe, ...fight(nation, foe) }));
  for (const { foe, teams, standsPct } of fights) if (teams > 0 || standsPct <= 50) wrong.push(`${nation} against ${foe}'s tanks: ${teams} teams live, ${Math.round(standsPct)}% of the tanks stand`);
  const { cost } = getCountryTechTree(nation, null, RULES).units[DRONE_TEAM.id].weapon!.sends!;
  const [front, rear, artillery, harvester] = [launch(nation, 'heavy_tank', false), launch(nation, 'heavy_tank', true), launch(nation, 'volna_battery', false), launch(nation, 'harvester', false)].map(Math.round);
  if (rear < front * 1.5) wrong.push(`${nation}: $${rear} of a T-90M at the rear, $${front} at the front`);
  if (Math.max(artillery, harvester) < front * 1.5) wrong.push(`${nation}: the right target is worth $${artillery} or $${harvester}, a tank's front $${front}`);
  const stands = fights.map((r) => Math.round(r.standsPct));
  said.push(`${nation}: ${Math.min(...stands)} to ${Math.max(...stands)}% of the tanks stand when the last team is dead, $1 took $${(fights.reduce((n, r) => n + r.took, 0) / fights.reduce((n, r) => n + r.spent, 0)).toFixed(2)}; a launch for $${cost} that arrives takes $${front} of a T-90M at the front, $${rear} at the rear, $${artillery} of a Tornado-S, $${harvester} of a harvester`);
}
assert.deepEqual(wrong, [], said.join('\n'));
console.log(`drone worth: equal money loses the field to ${TANKS} main tanks and two rifle squads\n  ${said.join('\n  ')}`);
