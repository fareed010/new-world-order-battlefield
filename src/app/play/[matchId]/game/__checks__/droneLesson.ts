/**
 * The Field order that the first enemy drone brings (droneLesson.ts): it names what the player's own nation has, claims only what
 * his weapons do, comes with the first drone his nation sees and not before, and once in a player's life, not once in a match.
 */
import assert from 'node:assert/strict';
import { COUNTRY_IDS, NEW_MATCH_RULES, getCountryTechTree } from '@/config/countries';
import { Field } from '@/engine/__checks__/directControl';
import type { MatchConfig } from '@/shared/types';

const kept = new Map<string, string>();
Object.assign(globalThis, { window: { localStorage: { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => kept.set(k, v), removeItem: (k: string) => kept.delete(k) }, addEventListener: () => {}, removeEventListener: () => {} } });

async function main(): Promise<void> {
  const { DroneLesson, droneOrder } = await import('../droneLesson');
  const said: string[] = [];
  for (const nation of COUNTRY_IDS) {
    const tree = getCountryTechTree(nation, null, { ...NEW_MATCH_RULES, drones: true });
    const { air_guard: guard } = tree.units;
    for (const cable of [false, true]) {
      const order = droneOrder(tree, cable)!;
      const all = `${order.text} ${order.why}`;
      assert.ok(order.text.includes(guard.name) && order.text.length <= 72, `${nation}: "${order.text}"`);
      assert.equal(/ jams them close by/.test(all), !cable && guard.jamsTiles !== undefined, `${nation}, cable ${cable}: what its vehicle jams: ${all}`);
      assert.equal(/Radar/.test(all), !cable, `${nation}, cable ${cable}: a Radar against a cable, or none against a radio: ${all}`);
      assert.ok(tree.structures.radar.jamsTiles && guard.droneGun && tree.units.rifleman.droneGun && Object.values(tree.units).some((u) => u.armorClass === 'heavy' && u.droneGun), `${nation}: what it names does nothing against drones`);
      assert.ok(tree.units[order.unitId], 'it asks for what the nation does not have');
    }
    said.push(guard.name);
  }
  assert.equal(droneOrder(getCountryTechTree('usa', null, { ...NEW_MATCH_RULES, drones: false }), false), null, 'it speaks of drones where there are none');

  const RULES: Partial<MatchConfig> = { steadyWar: true, spacing: true, longGuns: true, bigFights: true, finalRules: true, nativeArms: true, drones: true };
  /** A battle in which his tank is hunted; what he is told each half second, read at once or never. */
  const battle = (rules: Partial<MatchConfig>, reads: boolean) => {
    const f = new Field(undefined, rules);
    const lesson = new DroneLesson(f.sim, 'n-0');
    const told: (string | null)[] = [];
    const look = (ms: number) => {
      lesson.look(ms);
      told.push(lesson.now()?.text ?? null);
      if (reads && lesson.now()) lesson.read();
    };
    look(performance.now());
    if (rules.drones) {
      f.b.credits = 10_000;
      const t = Object.assign(f.unit(f.a, 'heavy_tank', 40, 32), { hp: 1e6, maxHp: 1e6 });
      const team = Object.assign(f.unit(f.b, 'drone_team', 60, 32), { cooldown: 0 });
      f.unit(f.b, 'engineer', 40, 36);
      f.step(['n-1', { type: 'ATTACK', unitIds: [team.id], targetId: t.id }]);
      assert.equal(f.sim.canSee('n-0', f.sim.state.entities.find((e) => e.flight)!), false, 'setup: seen from the start');
      look(performance.now());
      for (let i = 0; i < 200 && lesson.now() === null; i++) {
        f.step();
        if (i % 10 === 0) look(performance.now());
      }
    }
    look(performance.now() + 24_000);
    look(performance.now() + 26_000);
    return told;
  };
  const line = 'Drones: keep a Sgt Stout and riflemen beside your tanks';
  assert.deepEqual([...new Set(battle({ ...RULES, drones: undefined }, true))], [null], 'without the rule');
  const unread = battle(RULES, false);
  assert.deepEqual([unread[0], unread[1], unread.at(-1)], [null, null, line], 'not before he sees one, and it stays until it is read');
  const first = battle(RULES, true);
  assert.deepEqual(first.slice(-3), [line, line, null], 'read, it goes after a while');
  assert.deepEqual([...new Set(battle(RULES, true))], [null], 'told again in the next match');
  assert.ok(kept.get('rts.droneLesson')?.includes('true'));
  console.log(`droneLesson: once in a life, not before the first drone; names ${[...new Set(said)].join(', ')}`);
}
void main();
