/**
 * How many drones arrive (docs/loops/263-native-weapons-and-fpv.md, section 2): straight flights from many directions at a main
 * battle tank with the escort of each row, defenders kept at full health. Each share within 10 points of the plan's: the drone
 * guns' rhythm, damage and reach (src/config/arsenal/drones.ts) and the drone's speed and health are what it measures.
 * 72 flights a row, 216 where three come at once: 1152 in all.
 */
import assert from 'node:assert/strict';
import { SUBTILES_PER_TILE as S } from '@/config/units';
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
const AWAY = 18;
const AROUND = 24;
/** The tank stands in the middle of the map (64 tiles). */
const [CX, CY] = [32, 32];

function arrive(escort: readonly string[], airGuards: number, atOnce: number): { hit: number; sent: number } {
  let hit = 0;
  let sent = 0;
  for (let seed = 1; seed <= 3; seed++) {
    const f = new Field(undefined, { steadyWar: true, spacing: true, longGuns: true, bigFights: true, finalRules: true, nativeArms: true, drones: true });
    const { sim } = f;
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
  return { hit, sent };
}

let flights = 0;
const wrong: string[] = [];
const said: string[] = [];
for (const [name, escort, airGuards, atOnce, share] of ROWS) {
  const { hit, sent } = arrive(escort, airGuards, atOnce);
  flights += sent;
  const got = Math.round((100 * hit) / sent);
  said.push(`${name}: ${got}% (plan ${share}%)`);
  if (Math.abs(got - share) > 10) wrong.push(`${name}: ${got}% arrive, the plan says ${share}%`);
}
assert.deepEqual(wrong, [], said.join('\n'));
console.log(`drone arrival: ${flights} flights; ${said.join('; ')}`);
