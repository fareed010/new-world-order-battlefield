/**
 * Daily operation links and results lines (polish loop 63), run by `npm run test:relay`.
 *
 *   - The Customise link carries the whole operation: parsed back it is the operation's nation, map,
 *     one opponent (the rival at the operation's difficulty), free-for-all and no partners, so a win
 *     started from it satisfies operationCompleted.
 *   - A one-off's Change setup link round-trips its roster (partners and mode included); bad rows are
 *     ignored whole.
 *   - operationResultLines: 'complete' only the first time that day, 'failed' on a loss launched as the
 *     operation, and a campaign line only for a newly lit diamond.
 */
import { DAY_MS, SUPERPOWERS, dailyOperation, operationCompleted, operationResultLines, operationSetupQuery } from '../operations';
import { SKIRMISH_PARTNER_IDS, parseSkirmishQuery, partnerSkirmishHref, skirmishSetupQuery } from '@/lib/skirmish';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { HistoryEntry } from '@/lib/history';

let failures = 0;
let passed = 0;
function check(cond: unknown, msg: string): void {
  if (cond) passed++;
  else {
    failures++;
    console.error(`  FAIL ${msg}`);
  }
}

const parse = (q: string) => {
  const p = new URLSearchParams(q);
  return parseSkirmishQuery((k) => p.get(k));
};

for (let day = 20_000; day < 20_030; day++) {
  const op = dailyOperation(day);
  const q = parse(operationSetupQuery(op));
  check(q.countryId === op.countryId && q.mapId === op.mapId, `day ${day}: Customise keeps the nation and theatre (${JSON.stringify(q)})`);
  check(
    q.opponents?.length === 1 && q.opponents[0].countryId === op.rivalId && q.opponents[0].difficulty === op.difficulty,
    `day ${day}: Customise keeps the rival and difficulty (${JSON.stringify(q.opponents)})`,
  );
  check(q.mode === 'ffa' && q.partners === undefined, `day ${day}: Customise is a one-on-one free-for-all`);
  const win: HistoryEntry = {
    id: `skirmish-${day}`,
    at: day * DAY_MS + 3_600_000,
    mode: 'skirmish',
    mapId: q.mapId!,
    countryId: q.countryId!,
    result: 'win',
    durationS: 600,
    opponents: q.opponents!.map((o) => ({ name: 'AI', countryId: o.countryId as HistoryEntry['countryId'], ai: true, difficulty: o.difficulty })),
    allies: [],
    squad: [],
  };
  check(operationCompleted(op, [win]), `day ${day}: a win from the Customise setup completes the operation`);
}

// Change setup after a one-off: the roster round-trips.
const setup = {
  countryId: 'usa',
  mapId: 'deu',
  opponents: [
    { countryId: 'china', difficulty: 'hard' },
    { countryId: 'random', difficulty: 'easy' },
  ],
  mode: 'balanced',
  partners: [{ countryId: 'random', difficulty: 'normal' }],
} as const;
const back = parse(skirmishSetupQuery({ ...setup, opponents: [...setup.opponents], partners: [...setup.partners] }));
const sameRoster = (a: object, b: object) => JSON.stringify(Object.entries(a).sort()) === JSON.stringify(Object.entries(b).sort());
check(sameRoster(back, setup), `Change setup round-trips the roster (${JSON.stringify(back)})`);
const bad = parse('country=atlantis&map=nowhere&ai=china:hard,usa:godlike&mode=chaos&partners=usa:easy');
check(Object.keys(bad).length === 0, `invalid query fields are all ignored (${JSON.stringify(bad)})`);

// Results card lines.
{
  const day = 20_010;
  const op = dailyOperation(day);
  const entry = (id: string, result: HistoryEntry['result'], countryId = op.countryId, at = day * DAY_MS + 1000): HistoryEntry => ({
    id,
    at,
    mode: 'skirmish',
    mapId: op.mapId,
    countryId,
    result,
    durationS: 600,
    opponents: [{ name: 'AI', countryId: op.rivalId, ai: true, difficulty: op.difficulty }],
    allies: [],
    squad: [],
  });
  const tag = { codename: op.codename, day };
  const first = operationResultLines([entry('m1', 'win')], 'm1', tag);
  check(first.operation === `Operation ${op.codename} complete.`, `first win: operation complete (${first.operation})`);
  check(first.campaign !== null && first.campaign.includes(`(1/${SUPERPOWERS.length})`), `first win with a nation lights a diamond (${first.campaign})`);
  const again = operationResultLines([entry('m2', 'win', op.countryId, day * DAY_MS + 2000), entry('m1', 'win')], 'm2', tag);
  check(again.operation === null && again.campaign === null, `a second win that day says nothing new (${JSON.stringify(again)})`);
  const lost = operationResultLines([entry('m3', 'loss')], 'm3', tag);
  check(lost.operation === `Operation ${op.codename} failed.` && lost.campaign === null, `a loss launched as the operation failed it (${JSON.stringify(lost)})`);
  const plainLoss = operationResultLines([entry('m4', 'loss')], 'm4');
  check(plainLoss.operation === null, 'a plain skirmish loss mentions no operation');
  const notRecorded = operationResultLines([entry('m5', 'abandoned')], 'm5', tag);
  check(notRecorded.operation === null && notRecorded.campaign === null, 'an abandoned record gives no lines');
  // Polish loop 64: launched as the operation before 00:00 UTC, won after it.
  const pastMidnight = { ...entry('m6', 'win', op.countryId, (day + 1) * DAY_MS + 12 * 60_000), operationDay: day };
  check(operationCompleted(op, [pastMidnight]), 'a win past 00:00 UTC completes the operation it was launched as');
  check(!operationCompleted(dailyOperation(day + 1), [pastMidnight]), 'and not the next day\'s');
  const lateLine = operationResultLines([pastMidnight], 'm6', tag);
  check(lateLine.operation === `Operation ${op.codename} complete.`, `the results card says so (${lateLine.operation})`);
}

// Polish loop 68: Home's AI partner cards link to a skirmish with that partner beside you; partners are
// dropped in free-for-all, so every link carries a mode.
{
  for (const id of SKIRMISH_PARTNER_IDS) {
    const href = partnerSkirmishHref(id);
    check(href.startsWith('/skirmish?'), `${id}: partner link goes to the skirmish setup (${href})`);
    const q = parse(href.slice(href.indexOf('?') + 1));
    check(q.partners?.length === 1 && q.partners[0].countryId === id, `${id}: the link parses to that partner row (${JSON.stringify(q.partners)})`);
    check(q.mode !== undefined && q.mode !== 'ffa', `${id}: the link sets a mode other than free-for-all (${q.mode})`);
  }
  const page = readFileSync(join(__dirname, '..', '..', '(hub)', 'page.tsx'), 'utf8');
  check(/href=\{partnerSkirmishHref\(id\)\}/.test(page) && /Fight beside<span className="sr-only">/.test(page), 'Home partner cards link with partnerSkirmishHref');
}

if (failures) {
  console.error(`operationLinks: ${failures} failed, ${passed} passed`);
  process.exit(1);
}
console.log(`operationLinks: PASS (${passed} checks: Customise and Change setup links, results card lines)`);
