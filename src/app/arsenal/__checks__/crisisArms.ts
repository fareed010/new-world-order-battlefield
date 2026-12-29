/**
 * World Crisis: each side has its own weapons by name, looks and sounds, and no card claims a difference that is not there.
 * - the numbers of the two sides are the same but in the pairs of DIFFERS, whatever they are called; those say how (`trait`), and it is true; no other may;
 * - every unit, battery and flight has the name of its side, or is one of those that keep the plain word;
 * - a weapon looks and sounds like what it is in this mode, not like the nation's other weapon in that slot;
 * - names stay out of the content hash.
 */
import assert from 'node:assert/strict';
import { ARSENALS } from '@/config/arsenal';
import type { CountryTechTree, ResolvedUnit } from '@/config/countries';
import * as THEATRE_CONFIG from '@/config/theatre';
import { THEATRE_ARMS } from '@/config/theatre/arms';
import { BATTERIES } from '@/config/theatre/weapons';
import { SIDE_NUMBERS, theatreTechTree } from '@/config/theatre/forces';
import type { StructureDefinition } from '@/config/structures';
import { farthestReach } from '@/config/reach';
import { vsPct, type DamageClass } from '@/config/units';
import { armsOf, firedAt, iconOf, ownCard } from '../index';
import { hasCrisisIcon } from '@/app/components/icons/CrisisIcon';

const SIDES = ['usa', 'iran'] as const;
/** The pairs of docs/loops/263-native-weapons-and-fpv.md. A new one is measured (`npm run crisis`) before it comes in here. */
const DIFFERS: readonly string[] = ['recon_buggy', 'heavy_tank', 'missile_boat', 'sam_point'];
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

const isUnit = (def: Def): def is ResolvedUnit => 'speed' in def;
const toughness = (d: Def) => (d.hp * 100) / (100 - d.armor);
/** Damage in a hundred ticks to this class, before armour. */
const hurts = (d: Def, cls: DamageClass) => (isUnit(d) && d.weapon ? (d.weapon.damage * vsPct(d.weapon, cls)) / d.weapon.cooldownTicks : 0);
const battery = (d: Def) => BATTERIES[d.airDefence!];
/** Drones that one battery is likely to stop in a hundred ticks. */
const stopsDrones = (d: Def) => (battery(d).shots * battery(d).chances[0]) / battery(d).volleyTicks;
/** What a card of a pair may say, and when that is true of it beside the other side's. */
const CLAIMS: Readonly<Record<string, (own: Def, other: Def) => boolean>> = {
  'Tougher scout': (a, b) => toughness(a) > toughness(b),
  'Hunts tanks': (a, b) => hurts(a, 'heavy') > 2 * hurts(b, 'heavy') && hurts(a, 'heavy') > hurts(a, 'light'),
  'Stops rockets': (a) => isUnit(a) && a.guards?.charges === 2 && a.guards.against.includes('rocket'),
  'Cheaper tank': (a, b) => a.cost < b.cost,
  'Tougher boat': (a, b) => toughness(a) > toughness(b),
  'Faster boat': (a, b) => isUnit(a) && isUnit(b) && a.speed > b.speed,
  'Stops swarms': (a, b) => stopsDrones(a) > stopsDrones(b),
  'Longer reach': (a, b) => battery(a).rangeTiles > battery(b).rangeTiles,
};
const structureTrait = (side: string, id: string) => (SIDE_NUMBERS as Readonly<Record<string, { structures: Readonly<Record<string, { trait: string } | undefined>> } | undefined>>)[side]?.structures[id]?.trait;

type Tree = Pick<CountryTechTree, 'units' | 'structures' | 'countryId'>;
/** Cards that claim something although the other side has exactly the same, or what is not so. */
function falseClaims(a: Tree, b: Tree): string[] {
  return [[a, b], [b, a]].flatMap(([own, other]) =>
    [
      ...Object.values(own.units).map((u) => [u, other.units[u.id], ownCard(u)?.trait ?? u.native?.trait] as const),
      ...Object.values(own.structures).map((q) => [q, other.structures[q.id], structureTrait(own.countryId, q.id)] as const),
    ].flatMap(([def, rival, trait]) => {
      if (!trait) return [];
      if (same(def, rival)) return [`"${trait}" on ${def.name}, which is exactly what the other side has`];
      return CLAIMS[trait]?.(def, rival) ? [] : [`"${trait}" on ${def.name} is not true, or nothing here proves it`];
    }),
  );
}

const [usa, iran] = SIDES.map((c) => theatreTechTree(c));
assert.deepEqual(usa.unitIds, iran.unitIds);
for (const id of [...usa.unitIds, ...usa.structureIds]) {
  const [a, b] = [usa, iran].map((t): Def => t.units[id] ?? t.structures[id]);
  assert.equal(same(a, b), !DIFFERS.includes(id), DIFFERS.includes(id) ? `${id}: a pair that should differ is the same` : `${id}: the numbers or the description of the two sides differ`);
  if (!DIFFERS.includes(id)) continue;
  for (const [nation, def] of [['usa', a], ['iran', b]] as const) {
    const trait = isUnit(def) ? def.native?.trait : structureTrait(nation, id);
    assert.ok(trait && trait.split(' ').length <= 4 && trait.length <= 13, `${def.name}: its card has to say in a few words what is different`);
    if (isUnit(def) && def.weapon) assert.ok(def.sightTiles >= farthestReach(def.weapon) || def.category === 'naval', `${def.name} shoots further than it sees`);
  }
}
assert.ok(DIFFERS.every((id) => usa.units[id] ?? usa.structures[id]));
assert.deepEqual(falseClaims(usa, iran), []);

// The check finds the old mistake: a boast of the arsenal on a tank that stops nothing.
const { guards } = ARSENALS.usa!.units.heavy_tank;
const trait = 'Stops rockets';
const boast: ResolvedUnit = { ...usa.units.light_tank, native: { nation: 'usa', trait } };
const withTank = (light_tank: ResolvedUnit) => falseClaims({ ...usa, units: { ...usa.units, light_tank } }, iran);
assert.deepEqual(withTank(boast), [`"${trait}" on M2A4 Bradley, which is exactly what the other side has`]);
assert.equal(withTank({ ...boast, hp: boast.hp + 1 }).length, 1, 'nor may one that differs in something else');
assert.deepEqual(withTank({ ...boast, guards }), [], 'one that does stop them may say so');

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
console.log(`crisis arms: ok, ${usa.unitIds.length} units and ${usa.structureIds.length} structures alike on both sides but for their names and ${DIFFERS.length} pairs, no false claim`);
