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
 *   - The campaign: every operation can be fought as briefed by every nation, and winning one opens the next.
 */
import { DAY_MS, SUPERPOWERS, dailyOperation, operationCompleted, operationResultLines, operationSetupQuery } from '../operations';
import { SKIRMISH_PARTNER_IDS, parseSkirmishQuery, partnerSkirmishHref, planSkirmish, skirmishSetupQuery } from '@/lib/skirmish';
import { blocOf } from '@/config/blocs';
import { CAMPAIGN, CAMPAIGN_LEVELS } from '@/config/campaign';
import { PLAYABLE_NATION_ORDER } from '@/config/countryFacts';
import { getMapCatalogEntry } from '@/config/maps/catalog';
import { weathersOn } from '@/lib/battleConditions';
import { campaignAlly, campaignLine, campaignSetup, followingBattle, hasStar, isFinale, isOpen, nextOperation, readProgress, starTask, withWin, wonCount, type CampaignProgress } from '@/lib/campaign';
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
  const lostAgain = operationResultLines([entry('m7', 'loss', op.countryId, day * DAY_MS + 2000), entry('m1', 'win')], 'm7', tag);
  check(lostAgain.operation === null, `a lost rematch of an operation won that day does not call it failed (${lostAgain.operation})`);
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

// Polish loop 68: the nation panel's AI partners link to a skirmish with that partner beside you; partners are
// dropped in free-for-all, so every link carries a mode.
{
  for (const id of SKIRMISH_PARTNER_IDS) {
    const href = partnerSkirmishHref(id);
    check(href.startsWith('/skirmish?'), `${id}: partner link goes to the skirmish setup (${href})`);
    const q = parse(href.slice(href.indexOf('?') + 1));
    check(q.partners?.length === 1 && q.partners[0].countryId === id, `${id}: the link parses to that partner row (${JSON.stringify(q.partners)})`);
    check(q.mode !== undefined && q.mode !== 'ffa', `${id}: the link sets a mode other than free-for-all (${q.mode})`);
  }
  const page = readFileSync(join(__dirname, '..', '..', 'menu', 'NationPanel.tsx'), 'utf8');
  check(/href=\{partnerSkirmishHref\(p\)\}/.test(page) && /Fight beside an AI partner/.test(page), 'the nation panel\'s partners link with partnerSkirmishHref');
}

// The campaign: for every nation, each battle has the rivals, the ally, the weather and the room its briefing promises.
{
  check(CAMPAIGN.length === 8 && new Set(CAMPAIGN.map((o) => o.mapId)).size === 8, 'eight operations, each on its own map');
  for (const op of CAMPAIGN) {
    check(weathersOn(op.mapId).includes(op.weather), `${op.id}: ${op.mapId} can have ${op.weather}`);
    for (const nation of PLAYABLE_NATION_ORDER) {
      const setup = campaignSetup(op, nation, 'Test');
      const { nations, mode } = planSkirmish(setup);
      const ally = campaignAlly(op, nation);
      check(!ally || blocOf(ally) === null || blocOf(ally) === blocOf(nation), `${op.id} as ${nation}: no ally from the other bloc (${ally})`);
      const changed = parse(skirmishSetupQuery({ ...setup, partners: setup.partners ?? [] }));
      check((changed.partners?.[0]?.countryId ?? null) === ally, `${op.id} as ${nation}: Change setup keeps the ally`);
      const who = (start: string) => nations.filter((n) => n.start === start).map((n) => n.countryId);
      check(nations.length <= getMapCatalogEntry(op.mapId).maxPlayers && new Set(nations.map((n) => n.countryId)).size === nations.length, `${op.id} as ${nation}: every nation once, each with a start`);
      check(who('enemy').length === op.rivals && who('ally').join() === (campaignAlly(op, nation) ?? '') && mode === setup.mode, `${op.id} as ${nation}: ${op.rivals} against, ally ${campaignAlly(op, nation) ?? 'none'} (${JSON.stringify(nations.map((n) => [n.countryId, n.start]))})`);
    }
  }
  for (const op of CAMPAIGN) {
    if (op.goal?.kind !== 'survive') continue;
    check(op.starMinutes < op.goal.minutes, `${op.id}: the star asks for more than to survive (${op.starMinutes} of ${op.goal.minutes} minutes)`);
    check(starTask(op) === `Defeat ${op.rivals > 1 ? 'every rival' : 'the rival'} within ${op.starMinutes} minutes`, `${op.id}: the star says that it takes defeating them (${starTask(op)})`);
  }
  let progress: CampaignProgress = {};
  CAMPAIGN.forEach((op, i) => {
    check(nextOperation(progress) === op && isOpen(op, progress) && (i + 1 >= CAMPAIGN.length || !isOpen(CAMPAIGN[i + 1], progress)), `${op.id}: opens only after the one before it`);
    progress = withWin(progress, op.id, op.starMinutes * 60 + 1, 'easy');
    check(!hasStar(op, progress), `${op.id}: no star for a slow win`);
    const following = followingBattle(campaignSetup(op, 'usa', 'Test'), progress);
    check(following?.op === (CAMPAIGN[i + 1] ?? CAMPAIGN[0]) && following?.forStar === (i === 7), `${op.id}: the results card offers the next operation, and after the last the first star still open`);
  });
  const faster = withWin(progress, CAMPAIGN[0].id, 300, 'easy');
  check(hasStar(CAMPAIGN[0], faster) && withWin(faster, CAMPAIGN[0].id, 900, 'easy')[CAMPAIGN[0].id].seconds === 300, 'the best time stays');
  check(withWin({}, 'no-such-operation', 1, 'easy')['no-such-operation'] === undefined, 'an unknown operation is not recorded');
  check(wonCount(progress) === 8 && campaignLine(CAMPAIGN[0].id, 300, faster) === `Star earned: won within ${CAMPAIGN[0].starMinutes} minutes. Campaign: 8 of 8 operations won.`, 'the results card counts the campaign');
}

// The end of the campaign: its own words with the stars, then the first operation without one.
{
  const finale = CAMPAIGN[CAMPAIGN.length - 1];
  const won = (star: (i: number) => boolean) => CAMPAIGN.reduce<CampaignProgress>((p, op, i) => withWin(p, op.id, op.starMinutes * 60 + (star(i) ? 0 : 1), 'easy'), {});
  const some = won((i) => i < 2 || i === 5);
  const line = campaignLine(finale.id, 9999, some);
  check(/^All 8 operations are won, .* You have 3 of 8 stars\.$/.test(line), `the last win closes the campaign with its stars (${line})`);
  check(!campaignLine(CAMPAIGN[0].id, 9999, some).includes('All 8'), 'a rematch of another operation does not');
  const lastBattle = campaignSetup(finale, 'usa', 'Test');
  check(followingBattle(lastBattle, some)?.op === CAMPAIGN[2], 'then comes the first operation without a star');
  check(followingBattle(lastBattle, won(() => true)) === null && campaignLine(finale.id, 60, won(() => true)).endsWith('Every star is yours too.'), 'with every star nothing is left to offer');
  check(isFinale(finale.id) && !isFinale(CAMPAIGN[0].id) && !isFinale(undefined), 'only the last operation ends the campaign');
}

// The campaign's levels: Recruit unless another is chosen; it goes on with the player, and the hardest one won stays.
{
  const [first, second] = CAMPAIGN;
  const levels = (op: (typeof CAMPAIGN)[number], ...level: [] | [(typeof CAMPAIGN_LEVELS)[number]]) => [...new Set(campaignSetup(op, 'usa', 'Test', ...level).opponents.map((o) => o.difficulty))].join();
  for (const op of CAMPAIGN) check(levels(op) === 'easy' && CAMPAIGN_LEVELS.every((level) => levels(op, level) === level), `${op.id}: every rival plays at the level chosen, Recruit without a choice`);
  const won = withWin({}, first.id, 600, 'medium');
  check(withWin(won, first.id, 500, 'easy')[first.id].level === 'medium' && withWin(won, first.id, 900, 'normal')[first.id].level === 'normal', 'the hardest level won stays, whatever is won later');
  check(followingBattle(campaignSetup(first, 'usa', 'Test', 'medium'), won)?.setup.opponents[0].difficulty === 'medium', 'the next operation is fought at the level of the one just won');
  // The browser's store: seconds alone are a win against Recruit from before there were levels; the rest is left out.
  const read = readProgress({ [first.id]: 600, [second.id]: { seconds: 500.7, level: 'normal' }, [CAMPAIGN[2].id]: { seconds: 'x' }, [CAMPAIGN[3].id]: { seconds: 60, level: 'constructor' }, [CAMPAIGN[4].id]: -1, [CAMPAIGN[5].id]: null, other: 5 });
  check(
    JSON.stringify(read) === JSON.stringify({ [first.id]: { seconds: 600, level: 'easy' }, [second.id]: { seconds: 500, level: 'normal' }, [CAMPAIGN[3].id]: { seconds: 60, level: 'easy' } }),
    `stored progress, old and damaged (${JSON.stringify(read)})`,
  );
  check(readProgress([1]) === null && readProgress('x') === null && readProgress(null) === null, 'a store that holds no progress is refused');
}

if (failures) {
  console.error(`operationLinks: ${failures} failed, ${passed} passed`);
  process.exit(1);
}
console.log(`operationLinks: PASS (${passed} checks: Customise and Change setup links, results card lines, campaign)`);
