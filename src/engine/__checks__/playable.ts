/**
 * Backlog M4.1 acceptance checks: the playable list (design (c) countries.ts, (e) "former nations").
 * - Every CountrySpec states `playable`; PLAYABLE_COUNTRY_IDS is exactly the design's list
 *   [china, iran, russia, united_kingdom, usa] restricted to the defined countries (all five since M4.2),
 *   sorted like COUNTRY_IDS. COUNTRY_IDS still lists every defined country.
 * - isPlayableCountryId: playable ids only; unplayable countries stay defined with full tech trees.
 * - The sim's fallback for an unknown country id is PLAYABLE_COUNTRY_IDS[0].
 * - The golden configs only use defined ids (so the fallback cannot touch golden), and the
 *   `playable` flags are part of SIM_CONTENT_HASH.
 * (Golden unchanged is proven by checkGolden in determinism.ts.)
 */

import {
  COUNTRIES,
  COUNTRY_IDS,
  PLAYABLE_COUNTRY_IDS,
  OLD_MATCH_RULES,
  getCountryTechTree,
  isCountryId,
  isPlayableCountryId,
} from '@/config/countries';
import { SIM_CONTENT_HASH, computeContentHash, currentContentTables } from '@/shared/contentHash';
import type { MatchConfig } from '@/shared/types';
import { Simulation } from '../Simulation';
import { GOLDEN_CONFIGS } from './golden';

/** Design (c): the five playable nations, in COUNTRY_IDS order. */
const DESIGN_PLAYABLE = ['china', 'iran', 'russia', 'united_kingdom', 'usa'] as const;
/** Design (e): defined, but removed from the human pickers. */
const DESIGN_UNPLAYABLE = ['australia', 'brazil', 'germany', 'japan'] as const;

function fail(msg: string): never {
  console.error(`FAIL: playable: ${msg}`);
  process.exit(1);
}
function eq(label: string, got: unknown, want: unknown): void {
  const g = JSON.stringify(got);
  const w = JSON.stringify(want);
  if (g !== w) fail(`${label}: got ${g}, expected ${w}`);
}

function checkList(): void {
  for (const id of COUNTRY_IDS) {
    if (typeof (COUNTRIES[id] as { playable?: unknown }).playable !== 'boolean') fail(`${id}: playable must be a boolean`);
  }
  eq('PLAYABLE_COUNTRY_IDS', PLAYABLE_COUNTRY_IDS, DESIGN_PLAYABLE.filter((id) => isCountryId(id)));
  eq('PLAYABLE_COUNTRY_IDS is sorted', PLAYABLE_COUNTRY_IDS, [...PLAYABLE_COUNTRY_IDS].sort());
  eq('every defined country is either playable or a design former nation', COUNTRY_IDS.filter((id) => !isPlayableCountryId(id)), [...DESIGN_UNPLAYABLE]);
  if (COUNTRY_IDS.length !== PLAYABLE_COUNTRY_IDS.length + DESIGN_UNPLAYABLE.length) fail('COUNTRY_IDS must still list every defined country');

  for (const id of PLAYABLE_COUNTRY_IDS) if (!isPlayableCountryId(id)) fail(`${id} should be playable`);
  for (const id of DESIGN_UNPLAYABLE) {
    if (!isCountryId(id)) fail(`${id} must stay defined`);
    if (isPlayableCountryId(id)) fail(`${id} should not be playable`);
    if (getCountryTechTree(id, null, OLD_MATCH_RULES).unitIds.length === 0) fail(`${id}: tech tree must stay intact`);
  }
  for (const bad of ['atlantis', '', null, undefined, 3, 'USA', '__proto__', 'toString']) {
    if (isPlayableCountryId(bad)) fail(`${JSON.stringify(bad)} is not playable`);
  }
}

function fallbackConfig(countryId: string): MatchConfig {
  return {
    matchId: 'PLAYABLE',
    matchSeed: 31337,
    tickRateHz: 20,
    inputDelayTicks: 3,
    mapId: 'random',
    players: [
      { id: 'p-a', name: 'A', slot: 0, countryId },
      { id: 'p-b', name: 'B', slot: 1, countryId: 'usa' },
    ],
  };
}

function hashes(cfg: MatchConfig, ticks: number): { sim: Simulation; parts: number[][] } {
  const sim = new Simulation(cfg);
  const parts: number[][] = [sim.stateHashParts()];
  for (let t = 0; t < ticks; t++) {
    sim.step([]);
    if (t % 20 === 0) parts.push(sim.stateHashParts());
  }
  return { sim, parts };
}

function checkFallback(): void {
  const first = PLAYABLE_COUNTRY_IDS[0];
  const explicit = hashes(fallbackConfig(first), 100);
  for (const bad of ['atlantis', '']) {
    const got = hashes(fallbackConfig(bad), 100);
    eq(`unknown country ${JSON.stringify(bad)} resolves to ${first}`, got.sim.state.players.find((p) => p.id === 'p-a')?.countryId, first);
    eq(`unknown country ${JSON.stringify(bad)} plays exactly like ${first}`, got.parts, explicit.parts);
  }
  // Unplayable countries are still simulated as themselves (old configs, AI nations).
  const de = new Simulation(fallbackConfig('germany'));
  eq('an unplayable but defined country is kept', de.state.players.find((p) => p.id === 'p-a')?.countryId, 'germany');
}

function checkGoldenAndHash(): void {
  for (const g of GOLDEN_CONFIGS) {
    for (const p of g.config.players) if (!isCountryId(p.countryId)) fail(`golden config ${g.name}: ${p.countryId} is not a defined country`);
  }
  // The playable flags are hashed: without them (the pre-M4.1 table shape) the hash differs.
  const base = currentContentTables();
  const stripped = JSON.parse(JSON.stringify(base, (k, v) => (k === 'playable' ? undefined : v))) as typeof base;
  if (computeContentHash(stripped) === SIM_CONTENT_HASH) fail('the playable flags are not part of SIM_CONTENT_HASH');
  const flipped = JSON.parse(JSON.stringify(base)) as typeof base;
  (flipped.countries as Record<string, { playable: boolean }>).germany.playable = true;
  if (computeContentHash(flipped) === SIM_CONTENT_HASH) fail('flipping one playable flag did not change SIM_CONTENT_HASH');
}

export function checkPlayable(): void {
  checkList();
  checkFallback();
  checkGoldenAndHash();
  console.log(`playable: PASS (${PLAYABLE_COUNTRY_IDS.join(', ')}; fallback ${PLAYABLE_COUNTRY_IDS[0]}; flags hashed; golden ids defined)`);
}
