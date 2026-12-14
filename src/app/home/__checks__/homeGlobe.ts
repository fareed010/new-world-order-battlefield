/**
 * Homepage order and globe checks (backlog M5.3), run by `npm run test:relay`.
 *
 *   - HOME_NATION_ORDER lists every country exactly once, the five playable superpowers first
 *     (Iran included), then the partners.
 *   - public/geo/globe.json is exactly what scripts/buildGlobe.ts builds today (no hand edits, no
 *     stale file), and holds an outline and a capital pin for every nation, IRN included, with the
 *     pin inside the outline's bounding box and equal to COUNTRY_FACTS.
 *   - The daily operation: deterministic per UTC day, always a superpower against a different one
 *     from another starting bloc, every superpower played within five days; completion needs that
 *     day's win with that nation against that rival; the Campaign of five counts wins only.
 *   - blocTotals sums only the bloc's own superpowers.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { COUNTRY_IDS, isPlayableCountryId, PLAYABLE_COUNTRY_IDS } from '@/config/countries';
import { COUNTRY_FACTS, HOME_NATION_ORDER } from '@/config/countryFacts';
import { BLOCS, blocOf } from '@/config/blocs';
import { buildGlobe } from '../../../../scripts/buildGlobe';
import { DAY_MS, SUPERPOWERS, campaignWins, dailyOperation, operationCompleted, utcDay } from '../operations';
import { blocTotals } from '../feedFormat';

let failures = 0;
let passed = 0;
function check(name: string, body: () => void): void {
  try {
    body();
    passed++;
    console.log(`  ok   ${name}`);
  } catch (err) {
    failures++;
    console.error(`  FAIL ${name}\n       ${err instanceof Error ? err.message : String(err)}`);
  }
}
function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(msg);
}

check('home order: every country once, the five superpowers first', () => {
  assert(new Set(HOME_NATION_ORDER).size === HOME_NATION_ORDER.length, 'duplicate id');
  assert(HOME_NATION_ORDER.length === COUNTRY_IDS.length, `${HOME_NATION_ORDER.length} listed, ${COUNTRY_IDS.length} countries`);
  for (const id of COUNTRY_IDS) assert((HOME_NATION_ORDER as readonly string[]).includes(id), `${id} missing`);
  const n = PLAYABLE_COUNTRY_IDS.length;
  assert(n === 5, `expected 5 playable superpowers, got ${n}`);
  HOME_NATION_ORDER.forEach((id, i) => assert(isPlayableCountryId(id) === i < n, `${id} at ${i}: playable ones must come first`));
  assert(HOME_NATION_ORDER.slice(0, n).includes('iran'), 'Iran among the first five');
  for (const b of BLOCS) for (const id of b.superpowers) assert(isPlayableCountryId(id), `bloc superpower ${id} playable`);
});

check('globe.json is the buildGlobe output', () => {
  const onDisk = readFileSync(path.join(process.cwd(), 'public/geo/globe.json'), 'utf8').trim();
  assert(onDisk === JSON.stringify(buildGlobe()), 'public/geo/globe.json is stale: run npm run globe:build');
});

check('globe.json: an outline and a capital pin for every nation, IRN included', () => {
  const g = JSON.parse(readFileSync(path.join(process.cwd(), 'public/geo/globe.json'), 'utf8')) as {
    countries: Record<string, Array<Array<[number, number]>>>;
    capitals: Record<string, [number, number]>;
  };
  assert(g.countries.IRN?.length > 0, 'IRN outline');
  assert(g.capitals.IRN, 'IRN capital');
  for (const id of COUNTRY_IDS) {
    const f = COUNTRY_FACTS[id];
    const rings = g.countries[f.iso3];
    assert(rings && rings.length > 0, `${f.iso3} outline`);
    const pin = g.capitals[f.iso3];
    assert(pin && pin[0] === f.capitalLonLat[0] && pin[1] === f.capitalLonLat[1], `${f.iso3} capital pin matches COUNTRY_FACTS`);
    // The capital sits inside one of the outline's rings' bounding boxes (catches a wrong country).
    const inside = rings.some((r) => {
      const xs = r.map((p) => p[0]);
      const ys = r.map((p) => p[1]);
      return pin[0] >= Math.min(...xs) && pin[0] <= Math.max(...xs) && pin[1] >= Math.min(...ys) && pin[1] <= Math.max(...ys);
    });
    assert(inside, `${f.iso3} capital inside its outline's bounds`);
  }
});

check('daily operation: deterministic, superpower vs another-bloc superpower', () => {
  const start = utcDay(Date.UTC(2026, 0, 1));
  const played = new Set<string>();
  for (let d = start; d < start + 60; d++) {
    const a = dailyOperation(d);
    const b = dailyOperation(d);
    assert(JSON.stringify(a) === JSON.stringify(b), 'same day, same operation');
    assert(SUPERPOWERS.includes(a.countryId) && SUPERPOWERS.includes(a.rivalId), 'superpowers only');
    assert(a.countryId !== a.rivalId, 'rival differs');
    assert(blocOf(a.countryId) === null || blocOf(a.countryId) !== blocOf(a.rivalId), `${a.countryId} vs ${a.rivalId}: rival from another bloc`);
    if (d < start + 5) played.add(a.countryId);
  }
  assert(played.size === SUPERPOWERS.length, 'every superpower within five days');
  assert(dailyOperation(-3).countryId !== undefined, 'a clock before 1970 still yields an operation');
});

check('daily operation: completion and the Campaign of five', () => {
  const day = utcDay(Date.UTC(2026, 11, 15));
  const op = dailyOperation(day);
  const at = day * DAY_MS + 3_600_000;
  const win = { at, countryId: op.countryId, result: 'win', opponents: [{ countryId: op.rivalId }] };
  assert(operationCompleted(op, [win]), 'the matching win completes it');
  assert(!operationCompleted(op, [{ ...win, result: 'loss' }]), 'a loss does not');
  assert(!operationCompleted(op, [{ ...win, at: at - DAY_MS }]), 'yesterday does not');
  const other = SUPERPOWERS.find((id) => id !== op.rivalId && id !== op.countryId)!;
  assert(!operationCompleted(op, [{ ...win, opponents: [{ countryId: other }] }]), 'another rival does not');
  const wins = campaignWins([win, { ...win, countryId: other, result: 'loss' }, { ...win }]);
  assert(wins.length === 1 && wins[0] === op.countryId, 'one nation won');
});

check('bloc totals: only the bloc superpowers count', () => {
  const t = blocTotals(
    [
      { countryId: 'usa', winsToday: 2, battlesToday: 3, activeCommanders: 4 },
      { countryId: 'united_kingdom', winsToday: 1, battlesToday: 1, activeCommanders: 0 },
      { countryId: 'russia', winsToday: 9, battlesToday: 9, activeCommanders: 9 },
    ],
    BLOCS[0].superpowers,
  );
  assert(t.wins === 3 && t.battles === 4 && t.commanders === 4, JSON.stringify(t));
  assert(blocTotals(undefined, BLOCS[1].superpowers).wins === 0, 'no data');
});

console.log(`home globe checks: ${passed} passed, ${failures} failed`);
if (failures > 0) process.exit(1);
