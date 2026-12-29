/**
 * What the will was lost by, at the end and in the open list: what was lost and what was won back make up exactly what is left, in
 * the whole percents that are shown; and the report says what cost most, and what was done in the own chair and what to try there next.
 */
import { CHAIR_AIR, CHAIR_DEFENCE, CHAIR_FINANCE, CHAIR_GROUND, CHAIR_INTEL, CHAIR_NAVY, CHAIR_ORDER, CHAIR_PRESIDENT, CHAIR_SPECIAL, WILL_CAUSES, WILL_START, getTheatre, matchConfigFor, type NewsKind, type OpId } from '@/config/theatre';
import { Simulation } from '@/engine';
import { panelOf } from '../panels';
import { crisisTip, reportOf, tallyKey, willSum } from '../report';
import { crisisFor, heldChairs } from '../view';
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
function war(own: Side, foe: Side, chairs: number = CHAIR_NAVY) {
  const sim = new Simulation(matchConfigFor({ def: DEF, matchId: 'REPORT', matchSeed: 129, tickRateHz: 20, inputDelayTicks: 1, people: [{ id: 'me', name: 'Ann', countryId: DEF.sides[0].countryId, chairs }] }));
  const { sides } = (sim as unknown as { theatre: { s: { sides: Side[] } } }).theatre.s;
  [own, foe].forEach((s, i) => Object.assign(sides[i], { will: s.will, willLost: [...s.willLost] }));
  if (own.will <= 0 || foe.will <= 0) sim.step([]);
  return crisisFor(sim, 'me', heldChairs(chairs)[0], { x: 0, y: 0 })!;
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
  check(r.lesson?.includes(`${CAUSE_WORDS.forces}, 48%`) && (won ? /^What cost Iran most: / : /^What cost you most: /).test(r.lesson), `what cost most: ${r.lesson}`);
}

// Every chair has its own three deeds and its own tip: one that this chair can carry out.
const CAN: Readonly<Record<number, RegExp>> = {
  [CHAIR_PRESIDENT]: /envoy|head of state|war aim/,
  [CHAIR_FINANCE]: /convoy|treasury|trade|budget/,
  [CHAIR_DEFENCE]: /Alert|battery beside|engineers|unspent|interceptors/,
  [CHAIR_GROUND]: /interceptors to|dig in|unspent|troops/,
  [CHAIR_NAVY]: /ships|submarines|unspent|ship/,
  [CHAIR_AIR]: /drones|weapons|unspent/,
  [CHAIR_SPECIAL]: /raid|watch post|unspent|crews/,
  [CHAIR_INTEL]: /search|listen|unspent|confirm/,
};
const OPS_DONE: readonly (readonly [number, NewsKind, OpId | undefined])[] = [
  [CHAIR_PRESIDENT, 'envoy_back', undefined], [CHAIR_PRESIDENT, 'op_done', 'call'], [CHAIR_FINANCE, 'op_done', 'convoy'], [CHAIR_FINANCE, 'pact', undefined], [CHAIR_FINANCE, 'request_done', undefined],
  [CHAIR_DEFENCE, 'intercepted', undefined], [CHAIR_DEFENCE, 'op_done', 'alert'], [CHAIR_DEFENCE, 'op_done', 'engineers'], [CHAIR_GROUND, 'op_done', 'dig_in'], [CHAIR_GROUND, 'op_done', 'resupply'], [CHAIR_GROUND, 'op_done', 'muster'],
  [CHAIR_NAVY, 'launched', undefined], [CHAIR_NAVY, 'mines_laid', undefined], [CHAIR_NAVY, 'op_done', 'sonar'], [CHAIR_AIR, 'launched', undefined], [CHAIR_AIR, 'impact', undefined],
  [CHAIR_SPECIAL, 'crew_home', undefined], [CHAIR_SPECIAL, 'op_done', 'sabotage'], [CHAIR_SPECIAL, 'op_done', 'spot'], [CHAIR_INTEL, 'op_done', 'satellite'], [CHAIR_INTEL, 'op_done', 'trace'], [CHAIR_INTEL, 'op_done', 'confirm'],
];
const idle = new Map<string, { times: number; sum: number }>();
const busy = new Map(OPS_DONE.map(([chair, kind, id], i) => [tallyKey(chair, kind, id), { times: 201 + i, sum: 201 + i }]));
for (const won of [false, true]) {
  const facts = new Set<string>();
  const tips = new Set<string>();
  for (const chair of CHAIR_ORDER) {
    for (const [what, tally] of [['idle', idle], ['busy', busy]] as const) {
      const r = reportOf(won ? war(HELD, LOST, chair) : war(LOST, HELD, chair), tally)!;
      const own = r.own[0];
      const who = `chair ${chair}, ${won ? 'won' : 'lost'}, ${what}`;
      check(r.own.length === 1 && own.chair === chair && own.deeds.length === 3 && new Set(own.deeds.map((d) => d.fact)).size === 3, `${who}: not three deeds of his own chair: ${JSON.stringify(own)}`);
      check((won ? /^To win by more, [a-z].*[.]$/ : /^Next time, [a-z].*[.]$/).test(own.tip) && CAN[chair].test(own.tip), `${who}: no tip for this chair: ${own.tip}`);
      if (what === 'busy') check(OPS_DONE.filter(([q]) => q === chair).every(([q, kind, id]) => own.deeds.some((d) => d.figure.replace(/\D/g, '') === String(tally.get(tallyKey(q, kind, id))!.sum)) || own.deeds.every((d) => d.figure !== '0')), `${who}: what was done is not told: ${JSON.stringify(own.deeds)}`);
      else own.deeds.forEach((d) => facts.add(d.fact));
      tips.add(`${what} ${own.tip}`);
    }
  }
  check(facts.size >= 3 * CHAIR_ORDER.length - 1, `two chairs share their deeds: ${facts.size}`);
  check(tips.size >= 2 * CHAIR_ORDER.length - 1, `the tips do not follow what was done: ${tips.size}`);
}
// Whoever holds more chairs has each of them, the one he sits in first; whoever leaves has the tip of that one.
const two = war(LOST, HELD, CHAIR_NAVY | CHAIR_PRESIDENT);
check(reportOf({ ...two, chair: CHAIR_NAVY }, idle)!.own.map((o) => o.chair).join() === `${CHAIR_NAVY},${CHAIR_PRESIDENT}`, 'the chair he sits in is not first');
check(/^Tip: [A-Z].*[.]$/.test(crisisTip(two, idle)) && CAN[CHAIR_PRESIDENT].test(crisisTip(two, idle)), `the tip of who leaves: ${crisisTip(two, idle)}`);

// Of the enemy's will the words are turned round: his loss came from our aims.
const byAim = { will: 0, willLost: WILL_CAUSES.map((c) => (c === 'aim' ? 1_000 : 0)) };
check(reportOf(war(HELD, byAim), new Map())?.lesson?.startsWith('What cost Iran most: our war aims, 100%.'), 'whose war aims they were');

// The open list says the same while the war goes on, and nothing was won back where nothing was lost.
const rows = panelOf(war(HELD, HELD), 'will').rows;
for (const whose of ['Our will', 'Their will']) check(rows.some((r) => r.title === `${whose}: won back` && r.figure === '+19%'), `the list says what was won back: ${JSON.stringify(rows.map((r) => [r.title, r.figure]))}`);
const fresh = { will: WILL_START, willLost: WILL_CAUSES.map(() => 0) };
check(!panelOf(war(fresh, fresh), 'will').rows.some((r) => /won back/.test(r.title)), 'nothing was won back yet');
check(reportOf(war(HELD, HELD), new Map(), true)?.lesson === null, 'what cost most is told of a war that was only left');

console.log(`crisis report: ${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
