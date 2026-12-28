/**
 * FPV drones as they are commanded from above (droneDesk.ts): what is said before a launch, which team answers, the warning of the
 * hunted (at least four seconds before contact), a line for every end of a flight, and nothing from behind the fog.
 */
import assert from 'node:assert/strict';
import { DRONE_TEAM } from '@/config/arsenal';
import { NEW_MATCH_RULES, getCountryTechTree, type PlayableCountryId } from '@/config/countries';
import { TICK_RATE_HZ, type MatchConfig } from '@/shared/types';
import type { Entity, FlightEnd } from '@/engine';
import { Field } from '@/engine/__checks__/directControl';
import { firedOf } from '../fired';
import { mayCommandUnit } from '../roleGate';
import { DroneWatch, answers, calledBy, dronesHud, endWords, fallsInside, forecastWords, readyTeams, teamHint, type DroneNews } from '../droneDesk';

const RULES: Partial<MatchConfig> = { steadyWar: true, spacing: true, longGuns: true, bigFights: true, finalRules: true, nativeArms: true, drones: true };
const any = () => true;

class Desk extends Field {
  readonly mine = new DroneWatch(this.sim, 'n-0');
  readonly his = new DroneWatch(this.sim, 'n-1');
  constructor(rules = RULES) {
    super(undefined, rules);
    this.a.credits = this.b.credits = 10_000;
  }
  put(who: 'a' | 'b', type: string, x: number, y: number): Entity {
    const u = this.unit(this[who], type, x, y);
    return Object.assign(u, { holdPosition: true, cooldown: 1_000_000, maxHp: 1_000_000, hp: 1_000_000, order: 'idle' });
  }
  team(x: number, y: number): Entity {
    return Object.assign(this.put('a', DRONE_TEAM.id, x, y), { cooldown: 0 });
  }
  send(team: Entity, t: Entity): Entity {
    this.step(['n-0', { type: 'ATTACK', unitIds: [team.id], targetId: t.id }]);
    const d = this.sim.state.entities.find((e) => e.flight?.teamId === team.id && !e.flight.end);
    assert.ok(d, 'setup: no launch');
    return d;
  }
  /** Until the flight is over: what both sides are told, and when. */
  watch(d: Entity, each: (tick: number) => void = () => {}): { mine: DroneNews[]; his: { at: number; n: DroneNews }[]; end: FlightEnd } {
    const [mine, his]: [DroneNews[], { at: number; n: DroneNews }[]] = [this.mine.step().news, this.his.step().news.map((n) => ({ at: this.sim.tick, n }))];
    for (let i = 0; i < 500 && !d.flight!.end; i++) {
      each(i);
      this.step();
      mine.push(...this.mine.step().news);
      his.push(...this.his.step().news.map((n) => ({ at: this.sim.tick, n })));
    }
    assert.ok(d.flight!.end, 'setup: the flight never ends');
    return { mine, his, end: d.flight!.end };
  }
}

// ---- Before the launch ----
assert.deepEqual(
  [forecastWords({ says: 'through', tiles: 0, jammed: false }), forecastWords({ says: 'jammed', tiles: 0, jammed: true }), forecastWords({ says: 'far', tiles: 6, jammed: false }), forecastWords({ says: 'far', tiles: 1, jammed: true })].map((w) => w.text),
  ['Gets through', 'Will be jammed', '6 tiles too far', '1 tile too far, then jammed'],
);
{
  const f = new Desk();
  const far = f.team(10, 32);
  const near = f.team(24, 32);
  const t = f.put('b', 'harvester', 44, 32);
  f.put('a', 'engineer', 46, 32);
  f.step();
  const teams = readyTeams(f.sim, 'n-0', any);
  assert.deepEqual(teams.map((e) => e.id), [far.id, near.id]);
  assert.equal(answers(f.sim, teams, t)?.team.id, near.id, 'the team far away answers');
  assert.equal(answers(f.sim, [far], t)?.forecast.says, 'far');
  assert.deepEqual([dronesHud(f.sim, 'n-0', any, false)?.ready, dronesHud(f.sim, 'n-0', any, false)?.all], [2, 2]);
  assert.equal(dronesHud(f.sim, 'n-0', () => false, false), null, 'a seat without the duty has the button');
  f.a.credits = 0;
  assert.match(dronesHud(f.sim, 'n-0', any, false)!.why!, /costs \$130/);
  f.a.credits = 10_000;
  const d = f.send(near, t);
  assert.equal(readyTeams(f.sim, 'n-0', any).length, 1, 'a team flies two');
  assert.equal(firedOf(f.sim, near, null), null, 'a launch is drawn as a rocket across the map');
  assert.ok(!mayCommandUnit(f.sim, ~0, 'n-0', d) && mayCommandUnit(f.sim, ~0, 'n-0', near), 'a drone in the air is selected and given orders');
  // Three, and then it asks.
  assert.equal(dronesHud(f.sim, 'n-0', any, false)?.again, null);
  for (let i = 0; i < 1200 && near.order === 'attack'; i++) f.step();
  assert.deepEqual(dronesHud(f.sim, 'n-0', any, false)?.again, { teamId: near.id, targetId: t.id, text: '3 sent. Again?' });
  t.hp = 0;
  f.step();
  assert.equal(dronesHud(f.sim, 'n-0', any, false)?.again, null, 'it asks about a target that is gone');
}
{
  // Each nation's own: where its drone falls inside a circle, and what a launch is and costs.
  const said = (nation: PlayableCountryId) => {
    const f = new Desk();
    f.a.techTree = getCountryTechTree(nation, null, { ...NEW_MATCH_RULES, drones: true });
    const team = f.team(24, 32);
    const t = f.put('b', 'harvester', 44, 32);
    f.put('a', 'engineer', 46, 32);
    f.step();
    const before = teamHint(f.sim, team, 'click');
    f.send(team, t);
    const during = teamHint(f.sim, team, 'click');
    for (let i = 0; i < 1200 && team.order === 'attack'; i++) f.step();
    const again = dronesHud(f.sim, 'n-0', any, false)?.again?.text;
    f.a.credits = 0;
    return [fallsInside(f.sim, 'n-0')!.toFixed(1), before, during, again, dronesHud(f.sim, 'n-0', any, false)!.why];
  };
  assert.deepEqual(said('japan'), ['2.1', 'Click an enemy: up to 3 drones, $130 each', '1 of 3 drones sent · X stops', '3 sent. Again?', 'Your drone is still in the air']);
  assert.deepEqual(said('china'), ['1.7', 'Click an enemy: up to 9 drones, 3 for $150', '3 of 9 drones sent · X stops', '9 sent. Again?', 'Your drones are still in the air']);
  assert.deepEqual(said('russia').slice(0, 2), ['Infinity', 'Click an enemy: up to 3 drones, $135 each']);
  assert.deepEqual((['usa', 'united_kingdom', 'iran'] as const).map((n) => said(n)[0]), ['2.6', '2.3', '1.2']);
}

// ---- The hunted ----
{
  const f = new Desk();
  const team = f.team(20, 32);
  f.put('b', 'harvester', 50, 50);
  const t = f.put('b', 'harvester', 40, 32);
  f.put('a', 'engineer', 43, 32);
  f.step();
  assert.equal(calledBy(f.sim, t), 'Harvester 2');
  const { his, mine, end } = f.watch(f.send(team, t));
  assert.equal(end.why, 'hit');
  const warnings = his.filter(({ n }) => n.kind === 'drone_near');
  assert.deepEqual(warnings.map(({ n }) => n.text), ['Drone at Harvester 2'], 'he is not told, or told twice');
  const seconds = (end.tick - warnings[0].at) / TICK_RATE_HZ;
  assert.ok(seconds >= 4, `he is told ${seconds} s before`);
  assert.deepEqual([warnings[0].n.x, warnings[0].n.y], [t.x, t.y], 'the way to it leads elsewhere');
  assert.deepEqual(mine.map((n) => n.text), ['Drone hit Harvester'], 'what the sender is told');
  console.log(`droneDesk: the hunted has ${seconds.toFixed(1)} s`);
}

// ---- Nothing from behind the fog ----
{
  // It ends far from everything of his: he saw no drone and hears of none.
  const f = new Desk();
  const team = f.team(20, 32);
  const t = f.put('b', 'harvester', 46, 32);
  f.put('a', 'engineer', 48, 32);
  f.step();
  const d = f.send(team, t);
  const { his, end, mine } = f.watch(d, (i) => i === 3 && (team.hp = 0));
  assert.equal(end.why, 'crew');
  assert.deepEqual(his, [], 'he is told of a drone in the fog');
  assert.deepEqual(mine.map((n) => n.text), ['Drone lost: its team is gone']);
}
{
  // The sender does not see who shot it down.
  const f = new Desk();
  const team = f.team(20, 32);
  const t = f.put('b', 'harvester', 46, 32);
  f.put('a', 'engineer', 49, 32);
  f.step();
  const d = f.send(team, t);
  // A turret reaches further than the drone sees.
  const gun = f.structure(f.b, 'gun_turret', 34, 38);
  const { mine, end } = f.watch(d, () => (d.hp = Math.min(d.hp, 1)));
  assert.deepEqual([end.why, end.otherId], ['shot', gun.id], 'setup: the turret did not shoot it');
  const seen = f.sim.getVisibility('n-0')[Math.floor(gun.y / 256) * f.sim.state.width + Math.floor(gun.x / 256)] === 2;
  assert.ok(!seen, 'setup: the turret is seen');
  assert.equal(mine.at(-1)?.text, 'Drone shot down', 'a gun in the fog is named');
}

// ---- Every end has its line, short enough for a phone ----
for (const why of ['hit', 'stopped', 'shot', 'slipped', 'battery', 'jammed', 'far', 'crew'] as const) {
  const text = endWords(why, 'Bradley Fighting Vehicle', null, true);
  assert.ok(text.length > 8 && text.length <= 62, `${why}: "${text}"`);
}

// ---- Without the rule nothing of it is there ----
{
  const f = new Desk({ ...RULES, drones: undefined });
  f.step();
  assert.equal(dronesHud(f.sim, 'n-0', any, false), null);
  assert.deepEqual(f.mine.step(), { news: [], shots: [] });
}
console.log('droneDesk: words, warning, ends and fog are right');
