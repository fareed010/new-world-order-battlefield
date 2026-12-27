/**
 * What the will was lost by, at the end and in the open list: what was lost and what was won back make up exactly what is left, in
 * the whole percents that are shown; and the report says what cost most and what to try next.
 */
import { CHAIR_NAVY, WILL_CAUSES, WILL_START, getTheatre, matchConfigFor } from '@/config/theatre';
import { Simulation } from '@/engine';
import { panelOf } from '../panels';
import { crisisTip, reportOf, willSum } from '../report';
import { crisisFor } from '../view';
import { CAUSE_WORDS } from '../words';

let passed = 0;
let failed = 0;
function check(ok: unknown, what: string): void {
  if (ok) passed++;
  else {
    failed++;
    console.error(`  FAIL ${what}`);
  }
}

const DEF = getTheatre('gulf');
type Side = { will: number; willLost: number[] };
/** A war seen by the first side, after both sides lost so much of their will; one with none left is over. */
function war(own: Side, foe: Side) {
  const sim = new Simulation(matchConfigFor({ def: DEF, matchId: 'REPORT', matchSeed: 129, tickRateHz: 20, inputDelayTicks: 1, people: [{ id: 'me', name: 'Ann', countryId: DEF.sides[0].countryId, chairs: CHAIR_NAVY }] }));
  const { sides } = (sim as unknown as { theatre: { s: { sides: Side[] } } }).theatre.s;
  [own, foe].forEach((s, i) => Object.assign(sides[i], { will: s.will, willLost: [...s.willLost] }));
  if (own.will <= 0 || foe.will <= 0) sim.step([]);
  return crisisFor(sim, 'me', CHAIR_NAVY, { x: 0, y: 0 })!;
}

// Every sum adds up as it is shown, whatever the numbers.
let bad = '';
let n = 7;
const upTo = (most: number) => (n = (n * 1_103 + 12_345) % 65_521) % most;
for (let i = 0; i < 20_000; i++) {
  const lost = WILL_CAUSES.map(() => (upTo(3) ? upTo(i % 2 ? 400 : 12) : 0));
  const total = lost.reduce((a, b) => a + b, 0);
  const will = Math.min(WILL_START, Math.max(0, WILL_START - total) + upTo(Math.min(total, WILL_START) + 1));
  const s = willSum(will, lost);
  const shown = s.causes.reduce((sum, c) => sum + c.percent, 0);
  const near = s.causes.every((c) => c.percent > 0 && Math.abs(c.percent - lost[WILL_CAUSES.indexOf(c.cause)] / 10) <= 1);
  const falls = s.causes.every((c, k) => k === 0 || s.causes[k - 1].percent >= c.percent);
  if (100 - shown + s.wonBack !== s.left || s.wonBack < 0 || !near || !falls) bad ||= `${will} left after ${lost}: ${JSON.stringify(s)}`;
}
check(!bad, `a sum that does not add up: ${bad}`);

// The war of the playtester: 118% lost, nothing left.
const LOST = { will: 0, willLost: [480, 350, 200, 100, 30, 20] };
const HELD = { will: 700, willLost: [170, 160, 120, 0, 30, 10] };
for (const won of [false, true]) {
  const c = won ? war(HELD, LOST) : war(LOST, HELD);
  const r = reportOf(c, new Map())!;
  check(r?.won === won, `the war is over: ${r?.reason}`);
  for (const s of r.sides) check(100 - s.causes.reduce((sum, q) => sum + q.percent, 0) + s.wonBack === s.left && s.wonBack === (s.left ? 19 : 18), `the report adds up: ${JSON.stringify(s)}`);
  check(r.lesson?.includes(`${CAUSE_WORDS.forces}, 48%`) && (won ? /^What cost Iran most: .*To win by more, / : /^What cost you most: .*Next time, /).test(r.lesson), `what cost most, and what to try: ${r.lesson}`);
}

// Each cause has its own advice, for the end and for a war that is left.
const advice = WILL_CAUSES.map((_, k) => war({ will: 0, willLost: WILL_CAUSES.map((__, j) => (j === k ? 1_000 : 0)) }, { will: WILL_START, willLost: WILL_CAUSES.map(() => 0) })).map((c) => [reportOf(c, new Map())!.lesson!, crisisTip(c)]);
check(new Set(advice.map(([l]) => l.split('Next time, ')[1])).size === WILL_CAUSES.length, `advice for each cause: ${JSON.stringify(advice)}`);
check(advice.every(([l, t]) => /[.]$/.test(l) && /^Tip: [A-Z].*[.]$/.test(t)), `whole sentences: ${JSON.stringify(advice)}`);

// Of the enemy's will the words are turned round: his loss came from our aims.
const byAim = { will: 0, willLost: WILL_CAUSES.map((c) => (c === 'aim' ? 1_000 : 0)) };
check(reportOf(war(HELD, byAim), new Map())?.lesson?.startsWith('What cost Iran most: our war aims, 100%.'), 'whose war aims they were');

// The open list says the same while the war goes on, and nothing was won back where nothing was lost.
const rows = panelOf(war(HELD, HELD), 'will').rows;
for (const whose of ['Our will', 'Their will']) check(rows.some((r) => r.title === `${whose}: won back` && r.figure === '+19%'), `the list says what was won back: ${JSON.stringify(rows.map((r) => [r.title, r.figure]))}`);
const fresh = { will: WILL_START, willLost: WILL_CAUSES.map(() => 0) };
check(!panelOf(war(fresh, fresh), 'will').rows.some((r) => /won back/.test(r.title)), 'nothing was won back yet');
check(reportOf(war(HELD, HELD), new Map(), true)?.lesson === null, 'a war that is left has its tip instead');

console.log(`crisis report: ${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
