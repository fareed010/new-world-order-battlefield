/** Field orders' Attack arrives as an army, not as a column, and a player who only does what they say beats Recruit. Run by test:relay. */
import assert from 'node:assert/strict';
import { NO_ARMY, armyPlan, nextToTrain, type TrainOption } from '../armyAdvice';
import { Assault, LINE_TILES } from '../assault';
import { sendArmy, type StartMarch } from './assaultField';
import { DRONE_TEAM } from '@/config/arsenal';
import { PLAYABLE_COUNTRY_IDS, playedTree } from '@/config/countries';
import { strengthOf } from '../hudText';
import { Follower } from './follower';

const middle = (ns: readonly number[]) => [...ns].sort((a, b) => a - b)[ns.length >> 1];

// What to train: tanks first, then what the army lacks; nothing while only soldiers can be paid for beside a factory.
{
  const unit = (id: string, cost: number, warhead: string, infantry = false, available = true): TrainOption => ({ id, cost, warhead, infantry, available });
  const all = [unit('rifleman', 75, 'small_arms', true), unit('rocket_trooper', 225, 'ap_rocket', true), unit('recon_buggy', 375, 'small_arms'), unit('light_tank', 525, 'cannon'), unit('heavy_tank', 900, 'cannon'), unit('artillery', 675, 'he_shell')];
  const poor = all.map((u) => ({ ...u, available: u.infantry }));
  const pick = (options: TrainOption[], mix: Partial<typeof NO_ARMY>, rich = false, factory = true) => nextToTrain(options, { ...NO_ARMY, ...mix }, { rich, factory })?.id ?? null;
  assert.equal(pick(all, {}), 'light_tank');
  assert.equal(pick(all, {}, true), 'heavy_tank');
  assert.equal(pick(all, { tank: 4000 }), 'rocket_trooper');
  assert.equal(pick(all, { tank: 4000, rocket: 1300, foot: 500 }), 'artillery');
  assert.equal(pick(poor, { tank: 1000 }), null, 'saving for a tank, it asks for riflemen');
  // A Drone Team stays behind the lines: it looks like a rocket trooper, but no attack gets stronger by it.
  const { cost, weapon } = DRONE_TEAM;
  const team = unit(DRONE_TEAM.id, cost, weapon!.warhead, true);
  assert.equal(pick([team, all[3]], { tank: 4000 }), 'light_tank', 'asks for a Drone Team to attack with');
  assert.equal(pick([team], {}, false, false), null, 'asks for a Drone Team before there is a factory');
  // 'Build up to strength 24' was no unit count. What is left to train falls by one with each unit trained as advised.
  const named = all.map((u) => ({ ...u, name: u.id, strength: u.infantry ? u.cost / 1000 : u.cost / 500 }));
  const how = { rich: false, factory: true, units: 6, infantry: 0 };
  const few = armyPlan(named, { ...NO_ARMY, tank: 525 }, 2.5, how);
  assert.deepEqual(few.map((u) => u.id), ['light_tank', 'light_tank', 'light_tank']);
  const long = armyPlan(named, { ...NO_ARMY, tank: 3000 }, 14, how);
  const [one] = long;
  assert(new Set(long.map((u) => u.id)).size > 1, 'a large army is planned of one kind');
  assert.equal(armyPlan(named, { ...NO_ARMY, tank: 3000 + one.cost }, 14 - one.strength, { ...how, units: 7 }).length, long.length - 1, 'a unit trained as advised does not lower the number by one');
  assert.equal(armyPlan([], NO_ARMY, 14, how).length, 0);
  assert.equal(pick(all.filter((u) => u.infantry), { foot: 100 }, false, false), 'rocket_trooper', 'without a factory there is nothing to wait for');
}

// A vehicle that only shoots at aircraft takes no base: it is no part of the strength to attack with. China's also fires at soldiers.
for (const nation of PLAYABLE_COUNTRY_IDS) {
  const { air_guard: guard, light_tank: tank } = playedTree(nation).units;
  assert.equal(strengthOf(guard) > 0, guard.weapon!.targets.includes('ground'), `${guard.name} (${nation}) counts ${strengthOf(guard)} for an attack`);
  assert.equal(strengthOf(DRONE_TEAM), 0, 'a Drone Team counts for an attack');
  assert(strengthOf(tank) > 0.5, `${tank.name} (${nation}) counts ${strengthOf(tank)}`);
}

const said: string[] = [];
/** The attack as it was before loop 112: everybody by himself, in a column. */
const column: StartMarch = (host, ids, target) => ({
  gathering: false,
  begin: () => (host.order({ type: 'MOVE', unitIds: [...ids], target, attackMove: true }), true),
  step: () => null,
});

// Between the first and the last tenth of the army at the enemy's base. How long depends on what stands there (the nations'
// bonuses of loop 113 give this base more), so the column that meets the same base is the measure. On Germany, where the way is long.
for (const [level, size, after] of [['easy', 40, 8], ['easy', 60, 10], ['medium', 40, 8], ['medium', 60, 10]] as const) {
  const runs = [1, 2, 3].map((seed) => sendArmy({ seed, mapId: 'deu', level, size, after }));
  const gap = middle(runs.map((r) => r.gap));
  // Five seeds: where the column dies on the way, two of them say little.
  const alone = middle([1, 2, 3, 4, 5].map((seed) => sendArmy({ seed, mapId: 'deu', level, size, after, march: column }).gap));
  assert(runs.every((r) => r.arrived >= 5) && gap >= 0 && gap <= 30 && gap <= 0.75 * alone, `${size} units against ${level} reach the base over ${runs.map((r) => r.gap.toFixed(0)).join(', ')} s, in a column ${alone.toFixed(0)} s`);
  assert(runs.every((r) => r.together >= 0.5), `${size} units against ${level} go in with ${runs.map((r) => Math.round(100 * r.together)).join(', ')}% in line`);
  if (level === 'easy') assert(middle(runs.map((r) => r.left)) >= size / 2, `${size} units lose to Recruit's base`);
  said.push(`${size} at ${level} ${gap.toFixed(0)} s`);
}

// A long way goes from line to line, each nearer to the enemy than the one before; the last stands LINE_TILES short of him.
{
  const lines: number[] = [];
  const watched: StartMarch = (host, ids, target) => {
    const march = new Assault(host, ids, target);
    const look = () => {
      const d = march.gathering && march.line ? Math.hypot(march.line.x - target.x, march.line.y - target.y) : -1;
      if (d >= 0 && d !== lines.at(-1)) lines.push(d);
    };
    return { begin: () => { const sent = march.begin(); look(); return sent; }, step: () => { const news = march.step(); look(); return news; }, get gathering() { return march.gathering; } };
  };
  sendArmy({ seed: 1, mapId: 'deu', level: 'easy', size: 40, after: 1, march: watched });
  assert(lines.length >= 2 && lines.every((d, i) => i === 0 || d < lines[i - 1]) && Math.abs(lines.at(-1)! - LINE_TILES) <= 1, `the army forms lines ${lines.map((d) => d.toFixed(0)).join(', ')} tiles short of the enemy`);
}

// An army that a shore or a cliff holds where it is goes in all the same: it does not form the same line for ever.
{
  let went = false;
  const held: StartMarch = (host, ids, target) => {
    const march = new Assault({ ...host, order: () => true }, ids, target);
    return { begin: () => march.begin(), step: () => { const news = march.step(); went ||= !!news; return news; }, get gathering() { return march.gathering; } };
  };
  sendArmy({ seed: 1, mapId: 'deu', level: 'easy', size: 12, after: 1, march: held });
  assert(went, 'an army that comes no nearer forms its line again and again');
}

// Units trained since the army left come up behind its line and go in with it; nobody waits for them.
{
  let called = 0;
  let joined = 0;
  let of = 0;
  let there = 0;
  const followed: StartMarch = (host, ids, target) => {
    const march = new Assault(host, ids.slice(0, 20), target);
    const late = ids.slice(20);
    const units = () => late.map((id) => host.sim.getEntity(id)!).filter((e) => e && e.hp > 0);
    return {
      begin: () => march.begin(),
      step: () => {
        if (march.gathering && host.sim.tick % 100 === 0) {
          called++;
          joined += march.join(units()).length;
        }
        const news = march.step();
        if (news) {
          of = news.of;
          there = units().filter((e) => march.line && Math.hypot(e.x / 256 - march.line.x, e.y / 256 - march.line.y) < 20).length;
        }
        return news;
      },
      get gathering() { return march.gathering; },
    };
  };
  sendArmy({ seed: 1, mapId: 'deu', level: 'easy', size: 24, after: 1, march: followed });
  assert(called > 1 && joined === 4 && of === 24 && there >= 3, `of 4 units trained since the army left ${joined} were called up, ${there} stand behind the line, and ${of} of 24 go in`);
}

const seeds = [1, 2, 3, 4, 5];
const nations = ['usa', 'russia', 'china', 'iran', 'united_kingdom'] as const;
const won = seeds.filter((seed) => new Follower({ seed, level: 'easy', mapId: seed & 1 ? 'usa' : 'deu', nation: nations[seed - 1], enemy: nations[seed % 5], minutes: 25, pace: 15 }).run().won);
assert(won.length >= 4, `a player who follows Field orders beats Recruit in ${won.length} of ${seeds.length} matches`);

console.log(`assault: first to last tenth ${said.join(', ')}; Field orders beat Recruit in ${won.length} of ${seeds.length}`);
