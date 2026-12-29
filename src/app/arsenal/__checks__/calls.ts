/**
 * Special weapons and calls for support look and sound like each nation's own (calls.ts), and only there:
 * - every special weapon and strike of a nation with weapons of its own has a row, and no two nations' are alike;
 * - the first blow is seen when it always was, all fall inside the circle that is hit, and a wave of drones lasts as long as its damage;
 * - without `nativeArms` everything stays as it was.
 * What the damage does is not decided here: the simulation knows nothing of this table (src/engine/__checks__/determinism.ts).
 */
import assert from 'node:assert/strict';
import { PerspectiveCamera } from 'three';
import { playCall, Wave } from '@/app/play/[matchId]/game3d/fx/calls';
import type { Stage } from '@/app/play/[matchId]/game3d/fx/stage';
import { STRIKE_WARNING_S } from '@/app/play/[matchId]/game3d/shotPath';
import { ARSENALS, hasOwnArms } from '@/config/arsenal';
import { COUNTRY_IDS, NEW_MATCH_RULES, getCountryTechTree, type PlayableCountryId } from '@/config/countries';
import { BATTERIES, CALLS, batteryOf, callOf, fallsOf, waveFalls, waveSpot, type Call } from '../calls';

const NATIVE = { ...NEW_MATCH_RULES, nativeArms: true };
const NATIONS = (Object.keys(ARSENALS) as PlayableCountryId[]).filter(hasOwnArms);
/** The first bomb of an airstrike and of a special weapon as they fall for everybody (fx/powers.ts). */
const FIRST = { airstrike: 0.34, special: STRIKE_WARNING_S } as const;

const faults: string[] = [];
const rows: { who: string; kind: string; call: Call; radius: number; special: boolean; ticks: number }[] = [];
for (const nation of NATIONS) {
  const tree = getCountryTechTree(nation, null, NATIVE);
  const sw = tree.superweapon;
  for (const id of Object.keys(CALLS[nation] ?? {})) if (id !== sw.id && !tree.supportPowers.some((p) => p.id === id)) faults.push(`${nation} has no ${id}: its row is never used`);
  for (const p of [sw, ...tree.supportPowers]) {
    const call = callOf(tree, p.id);
    if (!call) {
      if (p === sw || p.kind === 'strike') faults.push(`${nation}: ${p.id} looks like everybody's: give it a row in src/app/arsenal/calls.ts`);
      continue;
    }
    rows.push({ who: `${nation}, ${p.id}`, kind: p === sw ? 'special' : p.id, call, radius: p.radiusTiles, special: p === sw, ticks: 'durationTicks' in p ? p.durationTicks : 0 });
  }
}
rows.forEach((a, i) => {
  for (const b of rows.slice(i + 1))
    if (a.kind === b.kind) {
      if (JSON.stringify(a.call.look) === JSON.stringify(b.call.look)) faults.push(`${a.who} and ${b.who} look alike`);
      const heard = ({ call }: typeof a) => JSON.stringify([call.sounds, 'blows' in call.look && fallsOf(call.look.blows)]);
      if (heard(a) === heard(b)) faults.push(`${a.who} and ${b.who} sound alike`);
    }
});
// The missile battery of the base as well.
const batteries = NATIONS.map((nation) => batteryOf(getCountryTechTree(nation, null, NATIVE), 'missile_emplacement'));
batteries.forEach((b, i) => {
  if (!b) faults.push(`${NATIONS[i]}: its missile battery is everybody's: give it a row in BATTERIES`);
  else if (b.shot.kind !== 'missile') faults.push(`${NATIONS[i]}: its missile battery fires no missile`);
  for (const part of ['report', 'shot'] as const) if (b && batteries.slice(0, i).some((o) => JSON.stringify(o?.[part]) === JSON.stringify(b[part]))) faults.push(`${NATIONS[i]}: the ${part} of its missile battery is another nation's`);
});
assert.equal(Object.keys(BATTERIES).length, NATIONS.length);
assert.deepEqual(faults, []);

// Nobody else has them.
for (const nation of COUNTRY_IDS)
  for (const rules of [{ ...NEW_MATCH_RULES, nativeArms: false }, ...(NATIONS.includes(nation) ? [] : [NATIVE])]) {
    const tree = getCountryTechTree(nation, null, rules);
    assert.equal(batteryOf(tree, 'missile_emplacement'), null, `${nation}: its missile battery has changed without weapons of its own`);
    for (const id of [tree.superweapon, ...tree.supportPowers].map((p) => p.id)) assert.equal(callOf(tree, id), null, `${nation}: ${id} has changed without weapons of its own`);
  }

// --- When and where each blow falls, as it is drawn. ---
/** A stage that only counts: `burst` is every explosion, with its time and place. */
function watch(run: (st: Stage) => void, each?: (st: Stage, now: number) => void, seconds = 16): { at: number; x: number; z: number }[] {
  const cues: { at: number; run: () => void }[] = [];
  const seen: { at: number; x: number; z: number }[] = [];
  const flying: { ends: number; body: { onEnd: (() => void) | null } }[] = [];
  const vector = { set() {} };
  const real = {
    now: 0, calm: false, density: 1, ground: () => 0, isWater: () => false, many: () => 0, few: () => 0, inView: () => true,
    ctx: { env: { windX: 0, windZ: 0, daylight: 1 }, camera: new PerspectiveCamera() },
    later: (s: number, f: () => void) => (s <= 0 ? f() : void cues.push({ at: real.now + s, run: f })),
    // The one call that every explosion makes, once.
    blasted: (x: number, _y: number, z: number) => void seen.push({ at: real.now, x, z }),
    bodies: { toss: () => ({}), launch: (_shape: string, now: number, life: number) => { const body = { onEnd: null, lead: vector, turn: vector }; flying.push({ ends: now + life, body }); return body; } },
    marks: { add() {} }, beams: { add() {} },
  };
  const st = new Proxy(real, { get: (o, k) => (k in o ? o[k as keyof typeof o] : () => ({})) }) as unknown as Stage;
  run(st);
  for (; real.now < seconds; real.now += 0.005) {
    each?.(st, real.now);
    for (const c of cues.splice(0)) if (c.at <= real.now) c.run(); else cues.push(c);
    for (const f of flying.splice(0)) if (f.ends <= real.now) f.body.onEnd?.(); else flying.push(f);
  }
  return seen;
}
const said: string[] = [];
for (const { who, call, radius, special, ticks } of rows) {
  const { look } = call;
  if (look.kind === 'drop') continue;
  let due: number[];
  let seen: ReturnType<typeof watch>;
  if (look.kind === 'wave') {
    due = waveFalls(look, ticks).map((t) => t / 20);
    const wave = new Wave(look, 0, 0, radius, ticks);
    seen = watch(() => undefined, (st, now) => now <= ticks / 20 && wave.update(st, ticks - Math.floor(now * 20)));
    assert.ok(due.at(-1)! <= ticks / 20 && due.at(-1)! > ticks / 20 - 1, `${who}: the last drone falls at ${due.at(-1)} s, the damage ends at ${ticks / 20} s`);
    due.forEach((_, i) => assert.ok(Math.hypot(...waveSpot(i)) <= 1, `${who}: drone ${i} is heard outside`));
  } else {
    due = fallsOf(look.blows);
    seen = watch((st) => playCall(st, look, 0, 0, radius));
  }
  assert.ok(Math.abs(due[0] - (special ? FIRST.special : FIRST.airstrike)) < 1e-9, `${who}: the first blow falls at ${due[0]} s, for everybody at ${special ? FIRST.special : FIRST.airstrike} s`);
  assert.equal(seen.length, due.length, `${who}: ${seen.length} blows are seen, ${due.length} are heard`);
  seen.sort((a, b) => a.at - b.at).forEach((b, i) => {
    assert.ok(Math.abs(b.at - due[i]) < 0.07, `${who}: blow ${i + 1} is seen at ${b.at.toFixed(2)} s and heard at ${due[i].toFixed(2)} s`);
    assert.ok(Math.hypot(b.x, b.z) <= radius, `${who}: blow ${i + 1} falls ${Math.hypot(b.x, b.z).toFixed(1)} tiles off, the circle has ${radius}`);
  });
  said.push(`${who} ${seen.length} in ${(due.at(-1)! - due[0]).toFixed(1)} s`);
}
console.log(`calls: ${rows.length} special weapons and calls of ${NATIONS.length} nations are their own; ${said.join('; ')}`);
process.exit(0);
