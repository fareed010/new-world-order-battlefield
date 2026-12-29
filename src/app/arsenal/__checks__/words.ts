/**
 * What cards and hints say of a nation's own weapon is true of its numbers, and everybody else's words stay as they were:
 * its ranges, what it is good against, what the army advice takes it for, and its name in the text of a bonus.
 */
import assert from 'node:assert/strict';
import { COUNTRY_IDS, NEW_MATCH_RULES, buildTechTree, describePassive, getCountryTechTree, playedTree, type CountryTechTree, type PlayableCountryId } from '@/config/countries';
import { WARHEAD_MATCHUP, type WeaponDefinition } from '@/config/units';
import { actsLike, matchupWords, rangeWords } from '@/config/weaponWords';

/** Everybody's weapons, as battles before loop 276 have them. */
const COMMON = { ...NEW_MATCH_RULES, nativeArms: false };
const own = (nation: PlayableCountryId) => getCountryTechTree(nation, null, { ...NEW_MATCH_RULES, nativeArms: true });
const gun = (id: string): WeaponDefinition => own('russia').units[id].weapon!;

assert.deepEqual(['rifleman', 'rocket_trooper', 'destroyer'].map((id) => rangeWords(gun(id))), ['5', '8 (7 at buildings)', '13 (8 at aircraft)']);
assert.equal(rangeWords(gun('destroyer'), ' tiles'), '13 tiles (8 at aircraft)');
assert.equal(rangeWords({ ...gun('destroyer'), targets: ['ground'] }), '13', 'a range at aircraft it cannot hit');

const bmp = gun('light_tank');
assert.match(matchupWords(bmp, true), /^Strong vs .*\bstructures\b/);
assert.doesNotMatch(matchupWords({ ...bmp, vs: undefined }, true), /strong vs [^,]*structures/i);
assert.doesNotMatch(matchupWords(bmp, true), /aircraft/, 'it cannot hit them');
assert.equal(matchupWords({ ...bmp, vs: { none: 60, light: 60, heavy: 60, structure: 60 } }, true), 'No special targets');
assert.equal(matchupWords({ ...bmp, vs: { none: 20, light: 150, heavy: 150, structure: 120 } }, true), 'Strong vs vehicles and structures, weak vs infantry');

assert.equal(actsLike(bmp), 'cannon');
assert.equal(actsLike({ warhead: 'cannon', vs: { none: 200, light: 40, heavy: 10, air: 60, structure: 20 } }), 'small_arms');

let same = 0;
for (const nation of COUNTRY_IDS) {
  const tree = getCountryTechTree(nation, null, COMMON);
  for (const u of Object.values(tree.units)) {
    if (!u.weapon) continue;
    assert.equal(matchupWords(u.weapon, !!u.native), WARHEAD_MATCHUP[u.weapon.warhead]);
    assert.equal(rangeWords(u.weapon), String(u.weapon.rangeTiles));
    assert.equal(actsLike(u.weapon), u.weapon.warhead);
    same++;
  }
}

// The bonus on China's riflemen names what China fields.
const named = (tree: CountryTechTree) => tree.country.passives.flatMap((p) => describePassive(p, tree)).filter((line) => /rifle/i.test(line));
const china = buildTechTree('china', null, NEW_MATCH_RULES, { units: { rifleman: { name: 'QBZ-191 Rifleman', trait: 'Quick' } } });
assert.ok(named(getCountryTechTree('china', null, COMMON)).every((line) => line.startsWith('Rifleman')));
assert.ok(named(playedTree('china')).every((line) => line.startsWith('QBZ-191 Rifleman')), 'the menus show another rifle than is played');
assert.ok(named(china).length > 0 && named(china).every((line) => line.startsWith('QBZ-191 Rifleman')), named(china).join());

console.log(`words: ${same} common weapons read as before; the BMP-3 is "${matchupWords(bmp, true)}", Kornet reaches ${rangeWords(gun('rocket_trooper'))}`);
