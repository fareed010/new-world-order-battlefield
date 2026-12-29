/**
 * The table of looks and sounds (src/app/arsenal), and the words on a card:
 * - without a row every unit of every nation sounds, fires and is drawn as all of them do;
 * - a row changes them for that nation only, and only where its own weapons are switched on;
 * - a row names what exists, and its words fit the card.
 */
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { RUNNING, footfallOf } from '@/app/audio/running';
import HardwareIcon from '@/app/components/icons/HardwareIcon';
import { UNIT_SHAPES } from '@/app/components/icons/units';
import { CARD_ROOM, madeUpArms } from '@/app/dev3d/madeUpArms';
import type { HudUnitButton } from '@/app/play/[matchId]/game/controller';
import { pluralUnit, pluralsOf, withArticle } from '@/app/play/[matchId]/game/hudText';
import { LONG_ROD, lookOf } from '@/app/play/[matchId]/game3d/fx/rounds';
import { BuildCard } from '@/app/play/[matchId]/hud/BuildDeck';
import { ARSENALS, DRONE_ROWS, DRONE_TEAM, FPV_DRONE, hasOwnArms, type NationalArms } from '@/config/arsenal';
import { COUNTRY_IDS, NEW_MATCH_RULES, buildTechTree, getCountryTechTree, type PlayableCountryId, type ResolvedUnit } from '@/config/countries';
import { incomingOf, type DamageClass } from '@/config/units';
import type { Arms, ArmsTable } from '../arms';
import { SLOTS } from '../arms';
import { ARMS, firedAt, iconOf, ownCard, runningOf } from '../index';
import { ROLES } from '../roles';

const NATIVE = { ...NEW_MATCH_RULES, nativeArms: true, drones: true };
const common = (nation: PlayableCountryId) => getCountryTechTree(nation, null, { ...NEW_MATCH_RULES, nativeArms: false, drones: true }).units;
const native = (nation: PlayableCountryId, arms: NationalArms) => buildTechTree(nation, null, NATIVE, arms).units;
const drawn = (icon: string) => renderToStaticMarkup(createElement(HardwareIcon, { id: icon }));

// --- What all share: engine or feet, report, and the shot of one barrel and of several, as recorded before there was a table. ---
const SHARED: Readonly<Record<string, string>> = {
  rifleman: 'step 0.4, weapon_rifle, bullets 3 3',
  rocket_trooper: 'step 0.4, weapon_rocket, missile',
  engineer: 'step 0.4',
  jade_guard: 'step 0.6, weapon_rifle, shot 0.9 0.9',
  highland_ranger: 'step 0.4, weapon_rifle, shot 1.5 1.5',
  recon_buggy: 'petrol+tyres, weapon_vehicle_mg, bullets 3 3',
  dingo_raider: 'petrol+tyres, weapon_rocket, missile',
  light_tank: 'diesel+tracks, weapon_tank_cannon, shot 0.9 0.9',
  'light_tank united_kingdom': 'diesel+tracks, weapon_tank_cannon, shot 1.5 1.5',
  heavy_tank: 'diesel+tracks, weapon_tank_cannon, shot 1.5 1.5',
  bastion_tank: 'diesel+tracks, weapon_tank_cannon, shot 3.2 3.2',
  raijin_walker: 'servo, stomp 0.8, weapon_tank_cannon, shot 1.5 1.5',
  artillery: 'truck+tyres, weapon_artillery, shell, salvo 3',
  volna_battery: 'truck+tyres, weapon_artillery, shell, salvo 3',
  zagros_battery: 'truck+tyres, weapon_artillery, shell, salvo 3',
  air_guard: 'truck+tyres, weapon_rocket, missile',
  harvester: 'diesel+tracks',
  mcv: 'truck+tyres',
  attack_helicopter: 'rotor, weapon_rocket, missile',
  talon_vtol: 'jet, weapon_rocket, missile',
  gunboat: 'truck+wash, weapon_vehicle_mg, bullets 5 5',
  river_monitor: 'ship+wash, weapon_naval_gun, shot 1.5 1.5',
  destroyer: 'ship+wash, weapon_naval_gun, shell, salvo 3',
  hover_transport: 'fan+wash',
  drone_team: 'step 0.4, weapon_rocket, missile',
  fpv_drone: 'scream, weapon_rocket, missile',
};
function shots(def: ResolvedUnit, at: DamageClass | null): string[] {
  const w = def.weapon;
  if (!w) return [];
  const { shot, warhead } = firedAt(def, w, at);
  const [one, many] = [1, 2].map((barrels) => shot ?? lookOf(warhead, w.damage, barrels));
  if (one.kind === 'bullets' && many.kind === 'bullets') return [`bullets ${one.count} ${many.count}`];
  if (one.kind === 'shot' && many.kind === 'shot') return [`shot ${one.length} ${many.length}`];
  return [...new Set([one, many].map((l) => (l.kind === 'salvo' ? `salvo ${l.count}` : l.kind)))];
}
function heard(def: ResolvedUnit, at: DamageClass | null = null): string {
  const feet = footfallOf(def);
  return [runningOf(def)?.layers.map((l) => l.made).join('+'), feet && `${feet.sound} ${feet.level}`, def.weapon && firedAt(def, def.weapon, at).report.sound, ...shots(def, at)].filter(Boolean).join(', ');
}
let same = 0;
for (const nation of COUNTRY_IDS)
  for (const units of [common(nation), getCountryTechTree(nation, null, NATIVE).units])
    for (const def of Object.values(units)) {
      if (def.native) continue;
      assert.equal(heard(def), SHARED[`${def.id} ${nation}`] ?? SHARED[def.id], `${nation}: ${def.id} no longer sounds or fires as it did`);
      assert.equal(iconOf(def), def.id);
      const shape = UNIT_SHAPES[def.id];
      assert.ok(shape ? drawn(iconOf(def)).includes(renderToStaticMarkup(shape)) : drawn(iconOf(def)) === '', `${nation}: ${def.id} is drawn otherwise`);
      assert.equal(ownCard(def), null, `${nation}: ${def.id} has the card of a weapon of its own`);
      same++;
    }

// --- The real rows. ---
/** What is wrong with a nation's row, in words. */
function faults(nation: PlayableCountryId, arms: NationalArms): string[] {
  const own = new Map(pluralsOf(arms.units));
  return Object.entries(arms.units).flatMap(([id, u]) => {
    const name = u.name ?? '';
    const words = u.trait.trim().split(/\s+/).filter(Boolean).length;
    return [
      !(id in ROLES) && 'has no role for its card: add it to SLOTS and ROLES in src/app/arsenal',
      !name && 'has no name',
      name.length > CARD_ROOM.name && `its name has ${name.length} letters, the card has room for ${CARD_ROOM.name}`,
      (words < 1 || words > CARD_ROOM.traitWords) && `its trait has ${words} words: 1 to ${CARD_ROOM.traitWords}`,
      u.trait.length > CARD_ROOM.trait && `its trait has ${u.trait.length} letters, the card has room for ${CARD_ROOM.trait}`,
      /s$| with /i.test(name) && !own.has(name) && `more than one would be "${pluralUnit(name, 2, own)}": give it a plural`,
    ].flatMap((why) => (why ? [`${nation}, ${id}: ${why}`] : []));
  });
}
/** Rows of looks and sounds for something that is not there. */
const strays = (table: typeof ARMS, arsenals: Readonly<Partial<Record<string, NationalArms>>>): string[] =>
  Object.entries(table).flatMap(([nation, rows]) =>
    Object.keys(rows).flatMap((id) => {
      if (!(id in getCountryTechTree(nation as PlayableCountryId, null, NATIVE).units)) return [`src/app/arsenal: ${nation} has no ${id}`];
      return arsenals[nation]?.units[id] ? [] : [`src/app/arsenal: ${nation} has no ${id} of its own in src/config/arsenal, so its row is never used`];
    }),
  );
/** Weapons of a nation's own that would be drawn as everybody's. */
const bare = (table: typeof ARMS, nation: string, arms: NationalArms): string[] => Object.keys(arms.units).flatMap((id) => (table[nation]?.[id]?.icon ? [] : [`${nation}, ${id}: has no icon of its own in src/app/arsenal`]));
/** Armour of the units that have active protection, in all nations. */
const guarded = [...new Set((Object.keys(ARSENALS) as PlayableCountryId[]).flatMap((nation) => Object.values(getCountryTechTree(nation, null, NATIVE).units).flatMap((u) => (u.guards ? [u.armorClass] : []))))];
/** Whatever is drawn as a missile at them is one to active protection (incomingOf), and nothing else is. */
const unlike = (nation: string, unit: ResolvedUnit, w = unit.weapon!): string[] =>
  guarded.flatMap((cls) => {
    const seen = firedAt(unit, w, cls).warhead === 'ap_rocket';
    return seen === (incomingOf(w, cls) === 'rocket') ? [] : [`${nation}, ${unit.id}: at ${cls} it ${seen ? 'is drawn as a missile, which active protection lets through: add missileAt' : 'counts as a missile and is not drawn as one'} (src/config/arsenal, src/app/arsenal)`];
  });
/** Every weapon of a nation's own, with its drones. */
const OWN = Object.fromEntries((Object.entries(ARSENALS) as [PlayableCountryId, NationalArms][]).filter(([nation]) => hasOwnArms(nation)).map(([nation, arms]) => {
  const row = DRONE_ROWS[nation]!;
  return [nation, { ...arms, units: { ...arms.units, [DRONE_TEAM.id]: row.team, [FPV_DRONE.id]: row.drone } }];
})) as Readonly<Partial<Record<PlayableCountryId, NationalArms>>>;
const real = Object.entries(OWN) as [PlayableCountryId, NationalArms][];
assert.deepEqual([...real.flatMap(([nation, arms]) => [...faults(nation, arms), ...bare(ARMS, nation, arms)]), ...strays(ARMS, OWN)], []);

// --- The battery and the special weapon: a name and a line of its own for whoever has his own weapons, everybody's with them off. ---
{
  const words = (nation: PlayableCountryId, rules: typeof NATIVE) => {
    const { structures, superweapon } = getCountryTechTree(nation, null, rules);
    return { battery: structures.missile_emplacement, 'special weapon': superweapon };
  };
  const taken = new Set<string>();
  for (const [nation] of real)
    for (const [what, { name, description }] of Object.entries(words(nation, NATIVE))) {
      const everybodys = Object.entries(words(nation, { ...NATIVE, nativeArms: false })).find(([w]) => w === what)![1];
      assert.notEqual(name, everybodys.name, `${nation}: its ${what} has everybody's name: give it one in src/config/arsenal/${nation}.ts`);
      assert.notEqual(description, everybodys.description, `${nation}: its ${what} has everybody's description`);
      assert.ok(name.length <= CARD_ROOM.name, `${nation}: "${name}" has ${name.length} letters, the card has room for ${CARD_ROOM.name}`);
      assert.ok(description.endsWith('.') && description.length <= 110, `${nation}: "${description}" is not one or two short sentences`);
      assert.ok(!taken.has(name), `two nations have a ${name}`);
      taken.add(name);
    }
  // Numbers are everybody's: with other words, it is the same battery and the same strike.
  const numbers = (nation: PlayableCountryId, rules: typeof NATIVE) => JSON.stringify(words(nation, rules), (key, v: unknown) => (key === 'name' || key === 'description' ? undefined : v));
  for (const [nation] of real) assert.equal(numbers(nation, NATIVE), numbers(nation, { ...NATIVE, nativeArms: false }), `${nation}: a number of its battery or special weapon has changed`);
}

const missiles = (Object.keys(ARSENALS) as PlayableCountryId[]).flatMap((nation) => Object.values(getCountryTechTree(nation, null, NATIVE).units).filter((u) => u.weapon).flatMap((u) => unlike(nation, u)));
assert.deepEqual(missiles, []);
{
  const bradley = getCountryTechTree('usa', null, NATIVE).units.light_tank;
  assert.deepEqual(unlike('usa', bradley, { ...bradley.weapon!, missileAt: undefined }).length, 1, 'a missile that active protection lets through goes unnoticed');
}

// The same on rows that are wrong.
assert.deepEqual(strays({ russia: { artillery: {}, heavy_tank: {} } }, {}), [
  'src/app/arsenal: russia has no artillery',
  'src/app/arsenal: russia has no heavy_tank of its own in src/config/arsenal, so its row is never used',
]);
assert.equal(bare({}, 'usa', { units: { heavy_tank: { trait: '' } } }).length, 1);
assert.equal(faults('usa', { units: { heavy_tank: { name: 'M1A2 Abrams', trait: 'Stops two rockets and drones' }, engineer: { name: 'Sapper', trait: '' } } }).length, 5);
assert.deepEqual(faults('usa', { units: { heavy_tank: { name: 'M1A2 Abrams', plural: 'M1A2 Abrams', trait: 'Stops two rockets' } } }), []);
// @ts-expect-error -- no such unit
void ({ russia: { no_such_tank: {} } } satisfies ArmsTable<'tracks'>);
// @ts-expect-error -- a ship stands in another file
void ({ russia: { destroyer: {} } } satisfies ArmsTable<'tracks'>);
// @ts-expect-error -- no such nation
void ({ atlantis: {} } satisfies ArmsTable<'tracks'>);
// @ts-expect-error -- no such sound
void ({ report: 'weapon_catapult' } satisfies Arms);

// --- A made-up row for Russia's main tank, here and never in the game. ---
const row: Arms = { report: 'weapon_naval_gun', shot: LONG_ROD, running: RUNNING.jet, icon: createElement('path', { d: 'M0 0h64v29H0Z' }) };
const table = ARMS as Record<string, Record<string, Arms>>;
const before = table.russia;
table.russia = { heavy_tank: row };
const madeUpTank = (nation: PlayableCountryId) => native(nation, { units: { heavy_tank: madeUpArms(nation).units.heavy_tank } }).heavy_tank;
const tanks = { russia: madeUpTank('russia'), japan: madeUpTank('japan'), off: common('russia').heavy_tank };
const changed = heard(tanks.russia);
assert.equal(changed, 'jet, weapon_naval_gun, shot 3.2 3.2');
assert.match(drawn(iconOf(tanks.russia)), /M0 0h64v29H0Z/);
for (const [who, def] of [['Japan', tanks.japan], ['Russia without its own weapons', tanks.off]] as const) {
  assert.equal(heard(def), SHARED.heavy_tank, `${who} got Russia's row`);
  assert.equal(drawn(iconOf(def)), drawn('heavy_tank'), `${who} got Russia's silhouette`);
}

// A second weapon, at one class of target only: a missile at heavy armour, a gun at everything else.
table.russia = { heavy_tank: { ...row, at: { heavy: { like: 'ap_rocket' }, air: { like: 'ap_rocket', report: 'weapon_heli_gun', shot: LONG_ROD } } } };
assert.deepEqual(([null, 'light', 'heavy', 'air'] as const).map((at) => heard(tanks.russia, at)), [changed, changed, 'jet, weapon_rocket, missile', 'jet, weapon_heli_gun, shot 3.2 3.2']);
assert.deepEqual([firedAt(tanks.russia, tanks.russia.weapon!, 'heavy').warhead, firedAt(tanks.off, tanks.off.weapon!, 'heavy').warhead], ['ap_rocket', 'cannon'], 'it flies as the gun does');
table.russia = before;

// --- Words. ---
const own = new Map(pluralsOf({ heavy_tank: { name: 'M1A2 Abrams', plural: 'M1A2 Abrams', trait: '' } }));
assert.deepEqual([pluralUnit('M1A2 Abrams', 3, own), pluralUnit('M1A2 Abrams', 1, own), pluralUnit('T-90M', 3, own), pluralUnit('AK-12 Rifleman', 3, own)], ['M1A2 Abrams', 'M1A2 Abrams', 'T-90Ms', 'AK-12 Riflemen']);
assert.deepEqual(['M1A2 Abrams', 'M142 HIMARS', 'L85A3 Rifleman', 'HJ-12 Missile Trooper', 'NLAW and Starstreak Trooper', 'T-90M', 'F-35B', 'Z-10', 'Safir Jeep'].map(withArticle), ['an M1A2 Abrams', 'an M142 HIMARS', 'an L85A3 Rifleman', 'an HJ-12 Missile Trooper', 'a NLAW and Starstreak Trooper', 'a T-90M', 'an F-35B', 'a Z-10', 'a Safir Jeep']);

const none = () => {};
const card = (def: ResolvedUnit, seen: Partial<HudUnitButton>) => {
  const item: HudUnitButton = { id: def.id, name: def.name, description: '', matchup: null, warhead: null, harvester: false, cost: def.cost, available: true, producerId: null, exclusive: false, queued: 0, progress: null, waitingForFunds: false, repeat: false, permitted: true, heldBy: null, cancellable: 0, ...seen };
  return renderToStaticMarkup(createElement(BuildCard, { card: { kind: 'unit', item }, n: 1, armed: false, active: false, next: false, needed: false, credits: 9000, lowPower: false, onPick: none, onDetail: none }));
};
const seen = (def: ResolvedUnit) => ({ icon: iconOf(def), own: ownCard(def) });
const said = (html: string) => [...html.matchAll(/>([^<>]+)</g)].map((m) => m[1]).filter((t) => /[a-z]{3}/i.test(t));
assert.deepEqual(said(card(tanks.russia, seen(tanks.russia))), ['Main tank', 'Challenger 2', 'Stops two rockets']);
assert.equal(card(tanks.off, seen(tanks.off)), card(tanks.off, {}), 'a card without a weapon of its own has changed');
assert.deepEqual(said(card(tanks.off, seen(tanks.off))), ['Heavy Tank']);

// The pictures of /dev3d?cards=longest prove the room there is only while the made-up words fill it.
const longest = COUNTRY_IDS.flatMap((nation) => Object.values(madeUpArms(nation).units));
assert.equal(Math.max(...longest.map((u) => u.name!.length)), CARD_ROOM.name);
assert.equal(Math.min(...longest.map((u) => u.trait.length)), CARD_ROOM.trait);
assert.equal(Object.keys(ROLES).length, Object.values(SLOTS).flat().length);

// --- Nobody goes round the table or the tree. ---
const APP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const round = (file: string, source: string): string[] => [
  ...(/\bcommon(Running|Report)\b/.test(source) && !/^(arsenal\/index|audio\/running|play\/\[matchId\]\/game\/gunSounds)\.ts$/.test(file) ? [`${file} asks for the sound every nation shares: use runningOf or firedAt of src/app/arsenal`] : []),
  // The one name no tree has: the unit that a nation's own replaces.
  ...(/BASE_UNITS\[[^\]]+\]!?\.name|getCountry\([^)]*\)\.(superweapon|exclusiveUnits\S*)\.name/.test(source) && file !== 'lobby/room/NationIntel.tsx' ? [`${file} takes a name from the common table: take it from the nation's tree (playedTree, getUnitDef)`] : []),
];
assert.equal(round('x.ts', 'commonRunning(def); BASE_UNITS[id].name').length, 2);
assert.deepEqual(readdirSync(APP, { recursive: true, encoding: 'utf8' }).filter((f) => /\.tsx?$/.test(f) && !f.includes('__checks__')).flatMap((f) => round(f, readFileSync(path.join(APP, f), 'utf8'))), []);

console.log(`arms: ${same} units look and sound as before; a row for Russia changes "${SHARED.heavy_tank}" to "${changed}" for Russia alone; ${real.length} nations have rows`);
