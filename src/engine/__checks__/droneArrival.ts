/**
 * How many drones arrive (docs/loops/263-native-weapons-and-fpv.md, sections 1 and 2): straight flights from many directions at a
 * main battle tank with the escort of each row, defenders kept at full health. Each share within 10 points of the plan's: the drone
 * guns' rhythm, damage and reach (src/config/arsenal/drones.ts) and the drone's speed and health are what it measures.
 * First a mixed escort, then each nation's air defence vehicle by itself. 72 flights a row and drone.
 * What a computer player reckons with (shareArriving) says to launch, or not to, wherever the flights do.
 */
import assert from 'node:assert/strict';
import { SUBTILES_PER_TILE as S } from '@/config/units';
import { AI_DRONE_LEAST_PCT } from '@/config/ai';
import { FPV_DRONE } from '@/config/arsenal';
import { NEW_MATCH_RULES, getCountryTechTree, type PlayableCountryId } from '@/config/countries';
import { shareArriving } from '../ai/DroneForce';
import type { Entity } from '../types';
import { Field } from './directControl';

const riflemen = (n: number): string[] => Array<string>(n).fill('rifleman');
const MIXED = [...riflemen(6), 'rocket_trooper', 'rocket_trooper', 'recon_buggy', 'light_tank'];
/** Escort, air defence vehicles, drones at once, and how many of a hundred arrive. */
const ROWS: readonly (readonly [name: string, escort: readonly string[], airGuards: number, atOnce: 1 | 3, share: number])[] = [
  ['nobody', [], 0, 1, 100],
  ['2 riflemen', riflemen(2), 0, 1, 81],
  ['4 riflemen', riflemen(4), 0, 1, 68],
  ['6 riflemen', riflemen(6), 0, 1, 53],
  ['a mixed escort of ten', MIXED, 0, 1, 18],
  ['a mixed escort of ten, three at once', MIXED, 0, 3, 86],
  ['the ten and a Stout', MIXED, 1, 1, 1],
  ['the ten and a Stout, three at once', MIXED, 1, 3, 45],
  ['the ten and two Stouts, three at once', MIXED, 2, 3, 13],
];
/** One air defence vehicle beside the tank, and how many of a hundred arrive of 1, 2 and 3 at once: sent from above, and boosted all the way. */
const GUARDS: readonly (readonly [nation: PlayableCountryId, name: string, sent: readonly number[], boosted: readonly number[]])[] = [
  ['usa', 'Stout', [8, 56, 75], [25, 71, 85]],
  ['china', 'PGZ-09', [13, 9, 7], [54, 48, 42]],
  ['united_kingdom', 'Stormer', [8, 50, 63], [33, 65, 74]],
  ['russia', 'Pantsir', [0, 46, 68], [25, 63, 81]],
  ['iran', 'Majid', [50, 73, 82], [67, 83, 88]],
];
const AWAY = 18;
const AROUND = 24;
/** The tank stands in the middle of the map (64 tiles). */
const [CX, CY] = [32, 32];

/** So near to the share at which a computer launches, either answer is right. */
const OPEN = 4;

function arrive(defender: PlayableCountryId, escort: readonly string[], airGuards: number, atOnce: number, speed = FPV_DRONE.speed): { hit: number; sent: number } {
  let hit = 0;
  let sent = 0;
  let reckoned = 0;
  for (let seed = 1; seed <= 3; seed++) {
    const f = new Field(undefined, { steadyWar: true, spacing: true, longGuns: true, bigFights: true, finalRules: true, nativeArms: true, drones: true });
    const { sim } = f;
    [f.a.techTree, f.b.techTree] = (['japan', defender] as const).map((nation) => getCountryTechTree(nation, null, { ...NEW_MATCH_RULES, drones: true })); // Japan has the common drone
    f.a.techTree = { ...f.a.techTree, units: { ...f.a.techTree.units, [FPV_DRONE.id]: { ...f.a.techTree.units[FPV_DRONE.id], speed } } };
    // Shots at the crews and at the spotter are not what is measured, nor is jamming: the plan's flights had none.
    const quiet = Object.fromEntries(Object.entries(f.b.techTree.units).map(([id, u]) => [id, { ...u, weapon: null, guards: undefined, jamsTiles: undefined }]));
    f.b.techTree = { ...f.b.techTree, units: quiet };
    const tank = f.unit(f.b, 'heavy_tank', CX, CY);
    tank.maxHp = 1_000_000; // three hits at once are its end
    const keep = [tank];
    escort.forEach((type, i) => {
      const [a, r] = [i * 2.399 + seed, 1.5 + (i % 4)];
      keep.push(f.unit(f.b, type, CX + Math.round(r * Math.cos(a)), CY + Math.round(r * Math.sin(a))));
    });
    for (let g = 0; g < airGuards; g++) keep.push(f.unit(f.b, 'air_guard', CX + 2 - g * 4, CY + 1));
    // Hidden from no one and in nobody's way.
    const spotter = f.unit(f.a, 'engineer', CX, CY + 3);
    const teams = Array.from({ length: atOnce }, () => f.unit(f.a, 'drone_team', CX, CY - AWAY));
    const heal = () => [...keep, spotter, ...teams].forEach((e) => (e.hp = e.maxHp));
    f.silence(8);
    reckoned = shareArriving(f.a.techTree.units[FPV_DRONE.id], atOnce, keep.flatMap((e) => f.b.techTree.units[e.typeId].droneGun ?? []));
    for (let n = 0; n < AROUND; n++) {
      f.a.credits = 10_000;
      teams.forEach((t, k) => {
        const a = n * 0.262 + k * 0.12;
        t.x = t.prevX = tank.x + Math.round(AWAY * S * Math.cos(a));
        t.y = t.prevY = tank.y + Math.round(AWAY * S * Math.sin(a));
        t.cooldown = 0;
      });
      heal();
      f.step(['n-0', { type: 'ATTACK', unitIds: teams.map((t) => t.id), targetId: tank.id }]);
      const up = sim.state.entities.filter((e): e is Entity => !!e.flight);
      assert.equal(up.length, atOnce, `setup: ${up.length} drones in the air instead of ${atOnce}`);
      sent += up.length;
      f.step(['n-0', { type: 'STOP', unitIds: teams.map((t) => t.id) }]);
      for (let t = 0; up.some((d) => !d.flight!.end); t++) {
        assert.ok(t < 400, 'a drone flies on for ever');
        heal();
        f.step();
      }
      hit += up.filter((d) => d.flight!.end!.why === 'hit').length;
      f.silence(1 + ((n * 37 + seed * 11) % 80)); // at every beat of the guns, not at a few
    }
  }
  const share = (100 * hit) / sent;
  if (speed !== FPV_DRONE.speed) return { hit, sent }; // no computer boosts
  if (Math.abs(share - AI_DRONE_LEAST_PCT) > OPEN && share >= AI_DRONE_LEAST_PCT !== reckoned >= AI_DRONE_LEAST_PCT) wrong.push(`${defender}: ${escort.length} beside the tank and ${airGuards} air defence, ${atOnce} at once: ${Math.round(share)}% arrive, a computer reckons with ${reckoned}%`);
  far = Math.max(far, reckoned - share);
  return { hit, sent };
}

let flights = 0;
let far = 0;
const wrong: string[] = [];
const said: string[] = [];

for (const [name, escort, airGuards, atOnce, share] of ROWS) {
  const { hit, sent } = arrive('usa', escort, airGuards, atOnce);
  flights += sent;
  const got = Math.round((100 * hit) / sent);
  said.push(`${name}: ${got}% (plan ${share}%)`);
  if (Math.abs(got - share) > 10) wrong.push(`${name}: ${got}% arrive, the plan says ${share}%`);
}
for (const [nation, name, ...rows] of GUARDS)
  for (const [i, speed] of [FPV_DRONE.speed, FPV_DRONE.flight!.boostSpeed!].entries()) {
    const got = [1, 2, 3].map((atOnce) => {
      const { hit, sent } = arrive(nation, [], 1, atOnce, speed);
      flights += sent;
      return Math.round((100 * hit) / sent);
    });
    const line = `one ${name}, ${i ? 'boosted' : 'sent from above'}: ${got.join(' / ')}% (plan ${rows[i].join(' / ')}%)`;
    said.push(line);
    if (got.some((g, k) => Math.abs(g - rows[i][k]) > 10)) wrong.push(line);
  }
if (far > 20) wrong.push(`a computer is up to ${Math.round(far)} points too hopeful`);
assert.deepEqual(wrong, [], said.join('\n'));
console.log(`drone arrival: ${flights} flights; ${said.join('; ')}; a computer is at most ${Math.round(far)} points too hopeful`);
