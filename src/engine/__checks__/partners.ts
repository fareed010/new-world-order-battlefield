/**
 * Backlog M2.9 acceptance checks: partners (bonus mode), design (e) "Role 1".
 * - Every grant (PARTNER_GRANTS and DOMESTIC_GRANT) is in the same value class
 *   (PARTNER_GRANT_VALUE_CLASS): percentage changes only, each within the class's band.
 * - The null-partner tree is byte-identical to before partners existed (a fingerprint recorded from
 *   the pre-M2.9 getCountryTechTree).
 * - The grant merges as a third passive, keyed by partner (cache key `${country}|${partner}`).
 * - The sim merges MatchConfig.players[].partnerId (unknown values = no grant) and never checks
 *   eligibility; absent and null partnerIds hash identically.
 * - Eligibility (src/config/blocs.ts): a bloc's partners, the non-aligned partners and 'domestic';
 *   never the nation's own country.
 * - The partner grants are covered by SIM_CONTENT_HASH.
 * (Golden unchanged is proven by checkGolden in determinism.ts.)
 */

import {
  COUNTRY_IDS,
  PARTNER_GRANTS,
  PARTNER_GRANT_VALUE_CLASS,
  applyPct,
  OLD_MATCH_RULES,
  getCountryTechTree,
  getPartnerGrant,
  isPartnerId,
  type PartnerGrant,
} from '@/config/countries';
import { BLOCS, DOMESTIC_GRANT, NONALIGNED_PARTNERS, eligiblePartners, isPartnerEligible } from '@/config/blocs';
import { SIM_CONTENT_HASH, computeContentHash, currentContentTables, fnv1a32 } from '@/shared/contentHash';
import { DOMESTIC_PARTNER, type MatchConfig, type PartnerId } from '@/shared/types';
import { Simulation } from '../Simulation';

function fail(msg: string): never {
  console.error(`FAIL: partners: ${msg}`);
  process.exit(1);
}
function eq(label: string, got: unknown, want: unknown): void {
  const g = JSON.stringify(got);
  const w = JSON.stringify(want);
  if (g !== w) fail(`${label}: got ${g}, expected ${w}`);
}

/**
 * fnv1a32 of JSON.stringify(getCountryTechTree(c, null, OLD_MATCH_RULES)) for every COUNTRY_IDS entry, joined by '\n',
 * recorded from the tree code before partners existed (M2.9). Re-record only together with an
 * intentional change to the country or unit data (a new country, a stat change).
 */
// Re-recorded in polish loop 7: weapons gained a warhead (armour-class damage table).
// Re-recorded in playtest 3 (SIM_VERSION 16): superweapon chargeTicks 7200 -> 6000 (6 -> 5 minutes).
// Re-recorded in M4.3 (tone rewording): passive/superweapon/tagline text only; tone.ts proves the
// text-stripped trees are unchanged, so no stat moved.
// Re-recorded in backlog F1 (SIM_VERSION 20): two new base structures (gun_turret,
// missile_emplacement) in every tree; no existing unit or structure stat moved.
// Re-recorded in playtest 4 (SIM_VERSION 24): every damage-over-time superweapon's damagePerTick about
// doubled, plus a render-only fieldStyle on each; no other unit or structure stat moved.
// Re-recorded in playtest 4 batch 3 (SIM_VERSION 26): the MCV is light-armoured (armour 30 heavy ->
// 15 light); no other unit or structure stat moved.
// Re-recorded in playtest 5 batch 2 (SIM_VERSION 32): display colour only (United Kingdom, Russia and
// Iran, so the five playable nations no longer share blue / teal shades); no stat moved.
// Re-recorded in polish loop 46 (SIM_VERSION 57): superweapons only (ignoresArmor: true on every
// damaging one; Orbital Lance, Tempest Salvo and Northern Bombardment damage 2200, Hammerfall Barrage
// 14/tick, Bushfire Front 8/tick, Raijin Storm 19/tick); no unit or structure stat moved.
// Re-recorded in polish loop 56 (SIM_VERSION 64): repairsUnitsTiles 6 on the Construction Yard and
// War Factory (home repair of idle units); no other unit or structure stat moved.
// Re-recorded in globe loop 61 (SIM_VERSION 85): the balance pass on the five playable nations (types.ts history).
// Re-recorded in loop 276: the tagline of the United States only; tone.ts proves that no stat moved.
const PRE_PARTNER_TREES_FINGERPRINT = '14d0a206';
/** Countries defined after the fingerprint was recorded (their trees are checked in their own step). */
const ADDED_AFTER_RECORDING: ReadonlySet<string> = new Set(['iran']);

function checkValueClass(): void {
  const vc = PARTNER_GRANT_VALUE_CLASS;
  const grants: [string, PartnerGrant][] = [
    ...(Object.keys(PARTNER_GRANTS).sort().map((id) => [id, PARTNER_GRANTS[id as keyof typeof PARTNER_GRANTS]!] as [string, PartnerGrant])),
    [DOMESTIC_PARTNER, DOMESTIC_GRANT],
  ];
  if (grants.length < 2) fail('expected partner grants');
  for (const [id, g] of grants) {
    const raw = g as unknown as Record<string, unknown>;
    if ('unitOverrides' in raw) fail(`${id}: a grant may not override stats`);
    const econ = (g.economy ?? {}) as Record<string, number | undefined>;
    if ('startingCredits' in econ) fail(`${id}: a grant may not set starting credits`);
    const pcts: number[] = [];
    for (const k of Object.keys(econ).sort()) {
      if (!k.endsWith('Pct')) fail(`${id}: economy.${k} is not a percentage`);
      pcts.push(econ[k]!);
    }
    for (const m of g.unitModifiers ?? []) {
      if (m.flat !== undefined) fail(`${id}: ${m.label} has a flat part`);
      if (m.pct === undefined) fail(`${id}: ${m.label} has no percentage`);
      pcts.push(m.pct);
    }
    if (pcts.length < 1 || pcts.length > vc.maxEffects) fail(`${id}: ${pcts.length} effects, class allows 1..${vc.maxEffects}`);
    let total = 0;
    for (const p of pcts) {
      if (!Number.isInteger(p)) fail(`${id}: percentage ${p} is not an integer`);
      const d = Math.abs(p - 100);
      if (d === 0 || d > vc.maxPctDelta) fail(`${id}: percentage ${p} outside 100±1..${vc.maxPctDelta}`);
      total += d;
    }
    if (total < vc.totalPctDelta.min || total > vc.totalPctDelta.max)
      fail(`${id}: total change ${total}% outside ${vc.totalPctDelta.min}..${vc.totalPctDelta.max}%`);
    if (!g.name || !g.description) fail(`${id}: a grant needs a name and a description (same card style)`);
  }
  // Every partner the blocs name has a grant, and every grant belongs to a country.
  const named = new Set([...BLOCS.flatMap((b) => b.partners), ...NONALIGNED_PARTNERS]);
  for (const p of [...named].sort()) if (!isPartnerId(p)) fail(`bloc partner ${p} has no grant`);
  for (const id of Object.keys(PARTNER_GRANTS)) if (!(COUNTRY_IDS as readonly string[]).includes(id)) fail(`grant for unknown country ${id}`);
  eq('design (e) grant names', Object.keys(PARTNER_GRANTS).sort(), ['australia', 'brazil', 'germany', 'japan']);
}

function checkNullTree(): void {
  // `playable` (M4.1) is picker metadata the sim never reads: omitted so the recorded bytes still prove
  // the trees themselves are unchanged.
  // Countries added after the recording (Iran, M4.2) are left out, so the bytes still prove every
  // earlier country's tree is unchanged.
  const all = COUNTRY_IDS.filter((c) => !ADDED_AFTER_RECORDING.has(c)).map((c) => JSON.stringify(getCountryTechTree(c, null, OLD_MATCH_RULES), (k, v) => (k === 'playable' ? undefined : v))).join('\n');
  eq('null-partner trees fingerprint (pre-M2.9 bytes)', fnv1a32(all), PRE_PARTNER_TREES_FINGERPRINT);
  for (const c of COUNTRY_IDS) {
    const t = getCountryTechTree(c, null, OLD_MATCH_RULES);
    if ('partnerId' in t || 'partnerGrant' in t) fail(`${c}: a partner-less tree carries partner keys`);
  }
}

function checkMerge(): void {
  const base = getCountryTechTree('usa', null, OLD_MATCH_RULES);
  // Germany: vehicle hp 108%, nothing else.
  const de = getCountryTechTree('usa', 'germany', OLD_MATCH_RULES);
  if (de === base || getCountryTechTree('usa', 'germany', OLD_MATCH_RULES) !== de) fail('trees are not cached per partner');
  eq('germany partnerId', [de.partnerId, de.partnerGrant?.name], ['germany', 'Engineering Partnership']);
  eq('germany economy', de.economy, base.economy);
  eq('germany unit ids', de.unitIds, base.unitIds);
  let vehicles = 0;
  for (const id of base.unitIds) {
    const b = base.units[id];
    const p = de.units[id];
    if (b.category === 'vehicle') {
      vehicles++;
      eq(`germany ${id} hp`, p.hp, Math.max(1, applyPct(b.hp, 108)));
      eq(`germany ${id} labels`, p.appliedModifiers.length, b.appliedModifiers.length + 1);
    } else eq(`germany ${id} unchanged`, p, b);
  }
  if (vehicles === 0) fail('no vehicles to check');
  eq('germany structures unchanged', de.structures, base.structures);

  // Domestic: structureCostPct 95 multiplies the country's; units unchanged.
  const dom = getCountryTechTree('usa', DOMESTIC_PARTNER, OLD_MATCH_RULES);
  eq('domestic economy', dom.economy, { ...base.economy, structureCostPct: applyPct(base.economy.structureCostPct, 95) });
  eq('domestic units', dom.units, base.units);
  let cheaper = 0;
  for (const id of base.structureIds) {
    if (dom.structures[id].cost > base.structures[id].cost) fail(`domestic made ${id} dearer`);
    if (dom.structures[id].cost < base.structures[id].cost) cheaper++;
  }
  if (cheaper === 0) fail('domestic grant made no structure cheaper');

  // Australia: harvest yield; Brazil: naval cost and speed; Japan: vehicle speed.
  eq('australia yield', getCountryTechTree('china', 'australia', OLD_MATCH_RULES).economy.harvestYieldPct,
    applyPct(getCountryTechTree('china', null, OLD_MATCH_RULES).economy.harvestYieldPct, 108));
  const ru = getCountryTechTree('russia', null, OLD_MATCH_RULES);
  const br = getCountryTechTree('russia', 'brazil', OLD_MATCH_RULES);
  for (const id of ru.unitIds) {
    const b = ru.units[id];
    if (b.category !== 'naval') continue;
    eq(`brazil ${id} cost`, br.units[id].cost, Math.max(0, applyPct(b.cost, 90)));
    eq(`brazil ${id} speed`, br.units[id].speed, Math.max(1, applyPct(b.speed, 110)));
  }
  const jp = getCountryTechTree('united_kingdom', 'japan', OLD_MATCH_RULES);
  const uk = getCountryTechTree('united_kingdom', null, OLD_MATCH_RULES);
  for (const id of uk.unitIds) if (uk.units[id].category === 'vehicle') eq(`japan ${id} speed`, jp.units[id].speed, Math.max(1, applyPct(uk.units[id].speed, 108)));

  // Unknown partners are refused by the tree; isPartnerId is the gate.
  for (const bad of ['usa', 'nope', '']) {
    if (isPartnerId(bad)) fail(`${bad} is not a partner`);
    let threw = false;
    try {
      getCountryTechTree('usa', bad as PartnerId, OLD_MATCH_RULES);
    } catch {
      threw = true;
    }
    if (!threw) fail(`getCountryTechTree accepted partner ${JSON.stringify(bad)}`);
  }
  eq('getPartnerGrant domestic', getPartnerGrant(DOMESTIC_PARTNER).name, 'Domestic Supply Chains');
}

function config(partners: unknown[]): MatchConfig {
  const countries = ['usa', 'russia', 'china'];
  return {
    matchId: 'PARTNERS',
    matchSeed: 4242,
    tickRateHz: 20,
    inputDelayTicks: 3,
    mapId: 'random',
    players: countries.map((countryId, i) => ({
      id: `n-${countryId}`,
      name: countryId,
      slot: i,
      countryId,
      ...(partners[i] === undefined ? {} : { partnerId: partners[i] as PartnerId | null }),
    })),
  };
}

function run(cfg: MatchConfig, ticks: number): { sim: Simulation; parts: number[][] } {
  const sim = new Simulation(cfg);
  const parts: number[][] = [];
  for (let t = 0; t < ticks; t++) {
    sim.step([]);
    if (t % 20 === 0) parts.push(sim.stateHashParts());
  }
  return { sim, parts };
}

function checkSim(): void {
  const absent = run(config([undefined, undefined, undefined]), 80);
  const nulls = run(config([null, null, 'not-a-partner']), 80);
  eq('absent / null / unknown partnerId hash identically', nulls.parts, absent.parts);
  for (const p of nulls.sim.state.players) {
    if (p.partnerId !== null) fail(`${p.id}: partnerId should be null`);
    if (p.techTree !== getCountryTechTree(p.countryId, null, OLD_MATCH_RULES)) fail(`${p.id}: not the partner-less tree`);
  }

  // The sim merges any known partner, eligible or not (eligibility is the relay's job).
  const withPartners = new Simulation(config(['germany', DOMESTIC_PARTNER, 'australia']));
  const got = withPartners.state.players.map((p) => [p.id, p.partnerId, p.techTree === getCountryTechTree(p.countryId, p.partnerId, OLD_MATCH_RULES)]);
  eq('sim partner trees', got, [
    ['n-usa', 'germany', true],
    ['n-russia', DOMESTIC_PARTNER, true],
    ['n-china', 'australia', true],
  ]);
}

function checkEligibility(): void {
  eq('usa', eligiblePartners('usa'), ['germany', 'japan', 'australia', 'brazil', DOMESTIC_PARTNER]);
  eq('united_kingdom', eligiblePartners('united_kingdom'), ['germany', 'japan', 'australia', 'brazil', DOMESTIC_PARTNER]);
  eq('russia', eligiblePartners('russia'), ['brazil', DOMESTIC_PARTNER]);
  eq('china', eligiblePartners('china'), ['brazil', DOMESTIC_PARTNER]);
  eq('germany never partners itself', eligiblePartners('germany'), ['japan', 'australia', 'brazil', DOMESTIC_PARTNER]);
  eq('brazil', eligiblePartners('brazil'), [DOMESTIC_PARTNER]);
  if (isPartnerEligible('russia', 'germany')) fail('germany is not eligible for the Eurasian bloc');
  if (!isPartnerEligible('china', DOMESTIC_PARTNER)) fail('domestic is eligible for everyone');
  for (const c of COUNTRY_IDS) for (const p of eligiblePartners(c)) if (!isPartnerId(p)) fail(`${c}: eligible ${p} has no grant`);
}

function checkContentHash(): void {
  const base = currentContentTables();
  const tables = JSON.parse(JSON.stringify(base)) as typeof base;
  (tables.partnerGrants as { domestic: { economy: { structureCostPct: number } } }).domestic.economy.structureCostPct = 94;
  if (computeContentHash(tables) === SIM_CONTENT_HASH) fail('changing a partner grant did not change the content hash');
  const t2 = JSON.parse(JSON.stringify(base)) as typeof base;
  (t2.partnerGrants as { grants: Record<string, unknown> }).grants.germany = undefined;
  if (computeContentHash(t2) === SIM_CONTENT_HASH) fail('dropping a partner grant did not change the content hash');
}

export function checkPartners(): void {
  checkValueClass();
  checkNullTree();
  checkMerge();
  checkSim();
  checkEligibility();
  checkContentHash();
  console.log('partners: PASS (value class, null tree byte-identical, merge per partner, sim, eligibility, content hash)');
}
