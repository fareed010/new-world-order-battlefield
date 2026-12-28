/**
 * World Crisis: each side has its own weapons by name, looks and sounds, and no card claims a difference that is not there.
 * - the numbers of the two sides are the same, whatever they are called; a pair that differs one day may say how (`trait`), no other;
 * - every unit, battery and flight has the name of its side, or is one of those that keep the plain word;
 * - a weapon looks and sounds like what it is in this mode, not like the nation's other weapon in that slot;
 * - names stay out of the content hash.
 */
import assert from 'node:assert/strict';
import { ARSENALS } from '@/config/arsenal';
import type { CountryTechTree, ResolvedUnit } from '@/config/countries';
import * as THEATRE_CONFIG from '@/config/theatre';
import { THEATRE_ARMS } from '@/config/theatre/arms';
import { theatreTechTree } from '@/config/theatre/forces';
import type { StructureDefinition } from '@/config/structures';
import { armsOf, firedAt, iconOf, ownCard } from '../index';
import { hasCrisisIcon } from '@/app/components/icons/CrisisIcon';

const SIDES = ['usa', 'iran'] as const;
type Def = Readonly<ResolvedUnit> | Readonly<StructureDefinition>;
/** All of a unit or battery but how it is called and drawn. */
const numbers = (def: Def) => ({ ...def, name: '', native: undefined });
const same = (a: Def, b: Def): boolean => {
  try {
    assert.deepStrictEqual(numbers(a), numbers(b));
    return true;
  } catch {
    return false;
  }
};

/** Cards that claim something although the other side has exactly the same. */
function falseClaims(a: Pick<CountryTechTree, 'units'>, b: Pick<CountryTechTree, 'units'>): string[] {
  return [[a, b], [b, a]].flatMap(([own, other]) =>
    Object.values(own.units).flatMap((u) => {
      const trait = ownCard(u)?.trait ?? u.native?.trait;
      return trait && same(u, other.units[u.id]) ? [`"${trait}" on ${u.name}, which is exactly what the other side has`] : [];
    }),
  );
}

const [usa, iran] = SIDES.map(theatreTechTree);
assert.deepEqual(usa.unitIds, iran.unitIds);
for (const id of usa.unitIds) assert.ok(same(usa.units[id], iran.units[id]), `${id}: the numbers or the description of the two sides differ`);
for (const id of usa.structureIds) assert.ok(same(usa.structures[id], iran.structures[id]), `${id}: the numbers or the description of the two sides differ`);
assert.deepEqual(falseClaims(usa, iran), []);

// The check finds the old mistake: the arsenal's card of the Abrams on a tank that stops nothing.
const { trait } = ARSENALS.usa!.units.heavy_tank;
const boast: ResolvedUnit = { ...usa.units.heavy_tank, native: { nation: 'usa', trait } };
assert.deepEqual(falseClaims({ units: { ...usa.units, heavy_tank: boast } }, iran), [`"${trait}" on M1A2 Abrams, which is exactly what the other side has`]);
assert.deepEqual(falseClaims({ units: { ...usa.units, heavy_tank: { ...boast, hp: boast.hp + 1 } } }, iran), [], 'a pair that does differ may say so');

const PLAIN = ['carrier', 'hover_transport', 'landing_group', 'submarine'];
SIDES.forEach((nation, i) => {
  const [own, other] = i ? [iran, usa] : [usa, iran];
  const arms = THEATRE_ARMS[nation]!;
  for (const u of Object.values(own.units)) {
    const named = arms.units[u.id as keyof typeof arms.units];
    assert.equal(!named, PLAIN.includes(u.id), `${nation}: ${u.id} ${named ? 'has a name nobody expects' : 'has no name of its own'}`);
    assert.equal(u.name === other.units[u.id].name, !named, `${nation}: ${u.name} is what both sides call their ${u.id}`);
    if (!named) continue;
    assert.equal(u.native?.nation, nation);
    assert.ok(named.name.includes(named.short.split(' ')[0]), `${nation}: the card says ${named.short}, everything else ${named.name}`);
    const card = ownCard(u);
    assert.ok(card?.role, `${u.name}: no plain word for what it is (roles.ts)`);
    assert.ok(hasCrisisIcon(iconOf(u)), `${u.name}: no picture`);
    // The rifle, gun or missile that is seen and heard is of the kind that hits.
    if (!u.weapon) continue;
    const { shot } = firedAt(u, u.weapon, null);
    const fits = { small_arms: ['bullets'], cannon: ['bullets', 'shot'], ap_rocket: ['missile', 'darts'], he_shell: ['shell', 'salvo'] }[u.weapon.warhead];
    assert.ok(!shot || fits.includes(shot.kind), `${u.name} hits with ${u.weapon.warhead} and is seen to fire ${shot?.kind}`);
  }
  for (const [id, { name }] of Object.entries(arms.structures)) {
    assert.equal(own.structures[id].name, name);
    assert.notEqual(other.structures[id].name, name);
  }
});
assert.equal(armsOf(iran.units.artillery), armsOf({ id: 'zagros_battery', native: { nation: 'iran' } }), "Iran's rocket launcher does not look like its own");
assert.equal(iran.units.artillery.name, 'Fajr-5 Rocket Launcher');

assert.ok(!('THEATRE_ARMS' in THEATRE_CONFIG), 'names would become part of SIM_CONTENT_HASH: do not export ./arms.ts from config/theatre/index.ts');
console.log(`crisis arms: ok, ${usa.unitIds.length} units and ${usa.structureIds.length} structures alike on both sides but for their names, no false claim`);
