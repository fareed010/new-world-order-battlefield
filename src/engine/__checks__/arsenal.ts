/**
 * Native weapons (MatchConfig.nativeArms, src/config/arsenal):
 * - a nation without a row has the same tree with the setting as without, whatever its partner and the other settings;
 * - a row comes before the national bonuses, reaches the nation's exclusive unit, and names only what the nation has.
 */
import assert from 'node:assert/strict';
import { ARSENALS, type NationalArms } from '@/config/arsenal';
import { COUNTRIES, COUNTRY_IDS, LONG_GUNS, NEW_MATCH_RULES, OLD_MATCH_RULES, applyPct, buildTechTree, getCountryTechTree, isPartnerId } from '@/config/countries';
import { ARMY_MODIFIERS } from '@/config/bigFights';
import { BASE_UNITS } from '@/config/units';
import { DOMESTIC_PARTNER, type MatchConfig } from '@/shared/types';
import { Simulation } from '../Simulation';

const partners = [null, DOMESTIC_PARTNER, ...COUNTRY_IDS.filter(isPartnerId)];
const settings = [OLD_MATCH_RULES, { ...OLD_MATCH_RULES, longGuns: true, bigFights: true }, NEW_MATCH_RULES];
let same = 0;
for (const id of COUNTRY_IDS) {
  if (ARSENALS[id]) continue;
  for (const partner of partners) for (const rules of settings) {
    const [common, native] = [false, true].map((nativeArms) => getCountryTechTree(id, partner, { ...rules, nativeArms }));
    assert.notEqual(native, common, `${id}: both settings share one cached tree`);
    assert.equal(JSON.stringify(native), JSON.stringify(common), `${id} with ${partner}: another tree without a row of its own`);
    same++;
  }
}

const config: MatchConfig = {
  matchId: 'ARMS', matchSeed: 1, tickRateHz: 20, inputDelayTicks: 1, mapId: 'random', nativeArms: true,
  players: ['usa', 'china'].map((countryId, slot) => ({ id: `n-${slot}`, name: countryId, slot, countryId })),
};
for (const p of new Simulation(config).state.players) assert.equal(p.techTree, getCountryTechTree(p.countryId, null, { ...OLD_MATCH_RULES, nativeArms: true }), 'the match does not pass the setting on');

// A made-up row for the USA: its aircraft are cheaper by a national bonus.
const bonus = COUNTRIES.usa.unitModifiers.find((m) => m.stat === 'cost')!.pct!;
const army = ARMY_MODIFIERS.find((m) => m.stat === 'cost')!.pct!;
const row: NationalArms = {
  units: { attack_helicopter: { name: 'Own Helicopter', trait: 'Own trait', plural: 'Own Helicopter', cost: 1000, weapon: { rangeTiles: 9 } }, talon_vtol: { name: 'Own Jet', trait: 'Fast', hp: 400 } },
  startingUnits: [{ unitTypeId: 'mcv', count: 1 }, { unitTypeId: 'light_tank', count: 1 }],
  structures: { gun_turret: { name: 'Own Turret', description: 'Fires within 7 tiles.' } },
  superweapon: { name: 'Own Lance', description: 'Own words.' },
};
const rules = { ...NEW_MATCH_RULES, nativeArms: true };
const tree = buildTechTree('usa', null, rules, row);
const { attack_helicopter: helicopter, talon_vtol: jet, heavy_tank: tank } = tree.units;
assert.deepEqual([helicopter.id, helicopter.name, helicopter.cost], ['attack_helicopter', 'Own Helicopter', applyPct(applyPct(1000, bonus), army)], 'bonuses come on top of the row');
assert.equal(helicopter.weapon!.rangeTiles, 9 + LONG_GUNS.rangeTiles, 'longer guns come on top of the row');
assert.equal(helicopter.weapon!.warhead, BASE_UNITS.attack_helicopter.weapon!.warhead, 'the row keeps the rest of the weapon');
assert.deepEqual([jet.name, jet.hp, jet.exclusive], ['Own Jet', applyPct(400, ARMY_MODIFIERS.find((m) => m.stat === 'hp')!.pct!), true], 'the exclusive unit has its own entry');
assert.deepEqual([helicopter.native, jet.native, tank.native], [{ nation: 'usa', trait: 'Own trait' }, { nation: 'usa', trait: 'Fast' }, undefined], 'a unit knows whose own weapon it is');
assert.ok(!('plural' in helicopter) && !('trait' in helicopter), 'texts of the row are among the numbers of the unit');
assert.equal(tank.name, BASE_UNITS.heavy_tank.name, 'a slot the row leaves out stays common');
assert.deepEqual(tree.startingUnits, row.startingUnits);
assert.equal(tree.structures.gun_turret.name, 'Own Turret');
assert.deepEqual([tree.superweapon.name, tree.superweapon.kind], ['Own Lance', COUNTRIES.usa.superweapon.kind]);
assert.throws(() => buildTechTree('usa', null, rules, { units: { no_such_unit: { trait: '' } } }), /no_such_unit/);
assert.throws(() => buildTechTree('usa', null, rules, { units: {}, structures: { no_such_place: { name: '', description: '' } } }), /no_such_place/);

console.log(`arsenal: ${same} trees the same with the setting and no row; a row comes before the bonuses`);
