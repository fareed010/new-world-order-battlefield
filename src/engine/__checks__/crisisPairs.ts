/**
 * World Crisis: what the pairs of SIDE_NUMBERS (config/theatre/forces.ts) are worth for equal money, in an open field.
 *
 *   npx tsx src/engine/__checks__/crisisPairs.ts --fights=200 --seed=7000   every pair against each other and against common units; --only=heavy_tank for one
 *
 * As a check it plays a few and holds each pair to its bounds: neither is always the better buy.
 */
import assert from 'node:assert/strict';
import { theatreTechTree, SIDE_NUMBERS } from '@/config/theatre/forces';
import type { ResolvedUnit } from '@/config/countries';
import { SUBTILES_PER_TILE as S } from '@/config/units';
import { Battle } from './fights';

const arg = (name: string, fallback: number) => Number(process.argv.find((a) => a.startsWith(`--${name}=`))?.split('=')[1] ?? fallback);
const FIGHTS = arg('fights', 16);
const SEED = arg('seed', 7_000);
const REPORT = process.argv.some((a) => a.startsWith('--fights='));
const ONLY = process.argv.find((a) => a.startsWith('--only='))?.slice(7);
const SIDES = ['usa', 'iran'] as const;
type Side = (typeof SIDES)[number];

/** About so many units in all. One size alone would tell who gains by the rounding, not who is worth more. */
const SIZES = [8, 10, 12, 14, 16, 18, 20, 22];
/** How many of each, for sums as equal as they get. */
function equalMoney(a: number, b: number, size: number): [number, number] {
  let best: [number, number] = [size / 2, size / 2];
  const off = ([m, n]: [number, number]) => Math.abs(m * a - n * b) / Math.max(m * a, n * b) + Math.abs(m + n - size) / 50;
  for (let m = 2; m <= 18; m++) for (let n = 2; n <= 18; n++) if (off([m, n]) < off(best)) best = [m, n];
  return best;
}

interface Army {
  nation: Side;
  unit: ResolvedUnit;
}
/** 1 = `a` is left with more of its worth, 0 = `b`, a half when neither. Odd seeds change places. */
function duel(seed: number, a: Army, b: Army): number {
  const [m, n] = equalMoney(a.unit.cost, b.unit.cost, SIZES[(seed >> 1) % SIZES.length]);
  const swap = seed % 2 === 1;
  const two = swap ? ([b, a] as const) : ([a, b] as const);
  const counts = swap ? [n, m] : [m, n];
  const none = { id: 'rifleman', count: 0 };
  const f = new Battle(seed >> 1, true, 0, undefined, { nations: [two[0].nation, two[1].nation], armies: [none, none], nativeArms: false, water: a.unit.category === 'naval' });
  for (const i of [0, 1] as const) {
    // Its bases stay: a nation without a Construction Yard has lost after 45 s, and everything of it is gone.
    f.sides[i].techTree = { ...f.sides[i].techTree, units: theatreTechTree(two[i].nation).units };
    for (let k = 0; k < counts[i]; k++) f.enter(i, k, 10 + Math.floor(k / 5), two[i].unit.id);
  }
  f.step([f.advance(0, f.army(0)), f.advance(1, f.army(1))]);
  const worth = (i: 0 | 1) => f.army(i).reduce((sum, e) => sum + (e.hp / e.maxHp) * two[i].unit.cost, 0);
  while (f.sim.tick < 20 * 240 && f.army(0).length && f.army(1).length) {
    const orders: { type: string; side: 0 | 1 }[] = [];
    if (f.sim.tick % 60 === 0)
      for (const side of [0, 1] as const) {
        const idle = f.army(side).filter((u) => u.order === 'idle');
        const foe = f.army(side ? 0 : 1)[0];
        if (idle.length && foe) orders.push({ side, type: 'MOVE', attackMove: true, unitIds: idle.map((u) => u.id), target: { x: Math.floor(foe.x / S), y: Math.floor(foe.y / S) } } as { type: string; side: 0 | 1 });
      }
    f.step(orders);
  }
  assert.equal(f.sim.state.phase, 'running', 'the match ended before the fight');
  const [mine, theirs] = swap ? [worth(1), worth(0)] : [worth(0), worth(1)];
  return mine === theirs ? 0.5 : mine > theirs ? 1 : 0;
}
const share = (a: Army, b: Army) => (Array.from({ length: FIGHTS }, (_, i) => duel(SEED + i, a, b)).reduce((x, y) => x + y, 0) * 100) / FIGHTS;

const of = (nation: Side, id: string): Army => ({ nation, unit: theatreTechTree(nation).units[id] });
/** What both sides have alike: the rest of what the two are good for. */
const COMMON: Readonly<Record<string, readonly string[]>> = { recon_buggy: ['light_tank', 'rocket_trooper', 'rifleman'], heavy_tank: ['light_tank', 'rocket_trooper', 'rifleman'], missile_boat: ['destroyer'] };

for (const id of Object.keys(SIDE_NUMBERS.usa!.units).filter((k) => !ONLY || k === ONLY)) {
  const [a, b] = SIDES.map((n) => of(n, id));
  const direct = share(a, b);
  const rest = (COMMON[id] ?? []).map((foe) => [foe, share(a, of('iran', foe)), share(b, of('usa', foe))] as const);
  console.log(`${a.unit.name} beats ${b.unit.name} for equal money in ${direct.toFixed(0)}% of ${FIGHTS}; ${rest.map(([foe, x, y]) => `against ${foe}: ${x.toFixed(0)}% and ${y.toFixed(0)}%`).join('; ')}`);
  if (REPORT) continue;
  // Alike against a third is a draw, unless both always win or both always lose: that tells nothing.
  const better = [direct, ...rest.flatMap(([, x, y]) => (x === y ? (x % 100 ? [50] : []) : [x > y ? 100 : 0]))];
  assert.ok(better.some((n) => n >= 50) && better.some((n) => n <= 50), `${id}: one of the two is the better buy against everything`);
}
