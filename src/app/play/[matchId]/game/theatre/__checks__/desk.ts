/**
 * The desk of World Crisis (docs/theatre-design.md, section 17), on the real Gulf: every chair of both sides has at most six cards
 * with a picture and a word for each; the lit next step is always an order the match takes and changes something; a card that is
 * armed fires at the place that was pressed (a first touch only shows it); the side's talk keeps its pace; and with the rules of
 * flights and operations in the view, the strip, the preview and the panels are filled.
 */
import { AIM_IDS, CHAIR_AIR, CHAIR_SPECIAL, CHAIR_DEFENCE, CHAIR_FINANCE, CHAIR_GROUND, CHAIR_INTEL, CHAIR_NAVY, CHAIR_ORDER, CHAIR_PRESIDENT, DEFAULT_SHARES, FLIGHTS, FLIGHT_KINDS, NEWS_KINDS, OPS, OP_IDS, WILL_CAUSES, getTheatre, matchConfigFor, type OpId } from '@/config/theatre';
import { Simulation, type Entity, type LocalCommand } from '@/engine';
import { LocalAIDriver } from '@/engine/ai/LocalAIDriver';
import { truceDue } from '@/engine/ai/cabinet/president';
import { compareCommands, type GameCommand } from '@/shared/types';
import { toggleMuted } from '@/lib/muted';
import { hasCrisisIcon } from '@/app/components/icons/CrisisIcon';
import { talkLines } from '../../../hud/crisis/talkLines';
import { attackEffect, hunters, weakText } from '../../matchup';
import { gateCommand } from '../../roleGate';
import { QUICK_TEXT } from '@/shared/talk';
import { answerTo } from '../answers';
import { cannot, counters, dealTerms, wishStep } from '../advice';
import { CHAIR_DECKS, FIRST_PANEL, priceOf, type PanelKind } from '../decks';
import { CrisisDesk } from '../desk';
import { LinePace, OP_LINES, lineOf } from '../lines';
import { aimNow } from '../aimNow';
import { HostWatch, StrikeWatch } from '../strikes';
import { SAVED_FOR, nextStep, targetsOf, type NextStep } from '../nextStep';
import { planAttack } from '../preview';
import { movedShares, panelOf } from '../panels';
import { MarchWatch, ScoutWatch, seenAt } from '../fieldReports';
import { crisisFor, foeWords, groundAt, listName, middleOf, ready, withThe } from '../view';
import { GREAT_LOSS, WillToll } from '../toll';
import { AIM_WORDS, CAUSE_WORDS, WHEEL_PHRASES, aimWords } from '../words';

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
const PANELS: readonly PanelKind[] = ['states', 'money', 'bases', 'units', 'lanes', 'targets', 'stores', 'raids', 'aims', 'peace', 'cabinet', 'will'];
/** Words that have no place in this game. */
const BANNED = /\b(?:kill|killed|dead|death|nuclear|nuke|chemical|biological|terror\w*|martyr\w*|infidel\w*|civilian\w*)\b/i;

/** "1 batteries", "1 are", "2 is": what counts one thing speaks of one. "1 of your ships" is right. */
const ONE_AS_MANY = /(?<![\d,.$:/-])1 (?:[a-z]+ )?(?:batteries|boats|drones|jets|missiles|fighters|helicopters|interceptors|ships|warships|submarines|destroyers|launchers|troops|units|tanks|teams|neighbours|bases|places|minefields|people)\b|(?<![\d,.$:/-])1 (?:are|were|of \d+ (?:teams )?are)\b/;
/** Words that say nothing to a newcomer: what is missing has a number, what is saved for a name, and a number says of what. */
const HALF_SAID = /Not enough in|budget anew|^Saving for (?:point|medium|long range|boat|landing|spot|watch|guard|drone)\b|(?:Send|Call|Take|with) \d+(?: to guard| back| aboard|$)|^\d+ (?:reached|to|are on)\b/;
const badWords = (text: string): boolean => ONE_AS_MANY.test(text) || HALF_SAID.test(text);
check(['1 batteries see your helicopters', '1 of 3 teams are out', 'Not enough in your purse', 'Saving for landing: $1 of $2', '3 reached Iraq'].every(badWords) && !['1 of your ships', '11 batteries guard it', '1 battery guards it', '1 of 3 teams is out', '0.1 s'].some(badWords), 'the words are looked at');

/** One person's machine with the bots of both sides. */
function table(side: 0 | 1, chair: number, later: Record<string, unknown> | null = null) {
  const config = matchConfigFor({ def: DEF, matchId: 'DESK', matchSeed: 129, tickRateHz: 20, inputDelayTicks: 1, people: [{ id: 'me', name: 'Ann', countryId: DEF.sides[side].countryId, chairs: chair }] });
  const sim = new Simulation(config);
  if (later) {
    const plain = sim.theatreView.bind(sim);
    sim.theatreView = ((id: string) => {
      const v = plain(id);
      return v && { ...v, ...later };
    }) as typeof sim.theatreView;
  }
  const bots = LocalAIDriver.forSim(sim)!;
  const queue: LocalCommand[] = [];
  const told: string[] = [];
  const refused: string[] = [];
  const placed: string[] = [];
  let look = { x: 0, y: 0 };
  let seq = 0;
  const desk = new CrisisDesk({
    sim,
    seatId: 'me',
    issue: (cmd) => {
      const no = gateCommand(sim, 'me', sim.nationOfSeat('me')!.id, cmd);
      if (no) return void refused.push(no), false;
      queue.push(cmd);
      return true;
    },
    notice: (t) => void told.push(t),
    refuse: (t) => void refused.push(t),
    place: (id) => void placed.push(id),
    look: () => look,
    goTo: (at) => void (look = at),
    remove: () => {},
    cue: () => {},
  });
  look = desk.home() ?? look;
  const run = (ticks: number) => {
    for (let i = 0; i < ticks; i++) {
      const tick = sim.state.tick + 1;
      const own = queue.splice(0).map((c) => ({ ...c, playerId: 'me', tick, seq: seq++ }) as GameCommand);
      sim.step(bots.merge(tick, own.sort(compareCommands)));
      bots.afterStep(tick);
      desk.afterStep(false, 20);
    }
  };
  const crisis = () => crisisFor(sim, 'me', desk.chair, look)!;
  return { sim, desk, run, crisis, queue, told, refused, placed };
}

/** How many lines this takes with so many letters in each. */
const linesOf = (text: string, letters: number): number => text.split(' ').reduce(([n, used], w) => (used && used + 1 + w.length > letters ? [n + 1, w.length] : [n, used ? used + 1 + w.length : w.length]), [1, 0])[0];
// The decks.
const first = table(0, CHAIR_PRESIDENT).crisis();
for (const chair of CHAIR_ORDER) {
  const deck = CHAIR_DECKS[chair];
  check(deck.length >= 3 && deck.length <= 6, `chair ${chair} has ${deck.length} cards`);
  check(new Set(deck.map((c) => c.id)).size === deck.length, `chair ${chair}: two cards have one name`);
  for (const c of deck) {
    check(hasCrisisIcon(c.picture), `no picture for ${c.picture}`);
    check(SAVED_FOR[c.id] !== undefined || priceOf(first, c) === null || c.id === 'hypersonic', `saving for ${c.id} has no words`);
    // Six cards beside each other leave room for two lines of thirteen letters.
    const fixed = c.line(first);
    if (deck.length >= 6 && !/[0-9]/.test(fixed)) check(linesOf(fixed, 13) <= 2, `${c.label}: "${fixed}" is cut`);
    // A phone has one line for them.
    check(fixed.length <= 18, `${c.label}: "${fixed}" is cut on a phone`);
    check(c.label.length <= (deck.length === 6 ? 11 : 14), `"${c.label}" is too long for a card`);
  }
  check(FIRST_PANEL[chair] !== undefined, `chair ${chair} has no panel of its own`);
}
check(AIM_IDS.every((a) => AIM_WORDS[a].how.length > 10) && WILL_CAUSES.every((c) => CAUSE_WORDS[c]), 'every aim and every cause has its words');
check(WHEEL_PHRASES.length === 8, 'eight phrases on the talk board');

// Every chair of both sides: all it shows can be drawn, and its next steps are taken by the match.
let steps = 0;
for (const side of [0, 1] as const)
  for (const chair of CHAIR_ORDER) {
    const t = table(side, chair);
    const at = `${DEF.sides[side].countryId}, chair ${chair}`;
    check(t.desk.home() !== null, `${at}: nowhere to start`);
    t.run(40);
    for (const kind of PANELS) {
      const p = panelOf(t.crisis(), kind);
      for (const r of p.rows) for (const text of [r.title, r.note ?? '', ...(r.acts ?? []).map((a) => a.off ?? '')]) check(!badWords(text), `${at}, panel ${kind}: "${text}"`);
      check(p.title.length > 0 && new Set(p.rows.map((r) => r.id)).size === p.rows.length, `${at}: the panel ${kind} has two rows with one name`);
    }
    let did = 0;
    let shown = 0;
    let last = '';
    let same = 0;
    for (let i = 0; i < 12; i++) {
      // The desk knows whom this person has posted.
      const s = nextStep(t.desk.now()!);
      if (s) shown++;
      if (s?.act.do === 'command') {
        const before = t.queue.length;
        t.desk.doNext();
        check(t.queue.length > before, `${at}: "${s.text}" is refused: ${t.refused.at(-1)}`);
        same = s.text === last ? same + 1 : 0;
        last = s.text;
        check(same < 6, `${at}: "${s.text}" leads nowhere`);
        did++;
      }
      t.run(100);
      const hud = t.desk.hud()!;
      check(hud.cards.length === CHAIR_DECKS[chair].length && hud.seals.length === 8 && hud.will[0] > 0, `${at}: the screen is not whole`);
      for (const text of [...hud.cards.map((c) => `${c.label} ${c.line}`), hud.next?.text ?? '', ...hud.lines.map((l) => l.text), ...hud.reports.map((r) => r.text)]) check(!BANNED.test(text) && !/undefined|NaN|\[object/.test(text) && !badWords(text), `${at}: "${text}"`);
    }
    steps += did;
    if ([CHAIR_DEFENCE, CHAIR_FINANCE, CHAIR_GROUND, CHAIR_NAVY, CHAIR_AIR].includes(chair)) check(shown > 0, `${at}: nothing to do in a minute`);
  }

// Money: a purse that was asked for is filled by the lit step of Finance.
{
  const t = table(0, CHAIR_FINANCE);
  t.run(20);
  const bot = t.sim.state.seats.find((s) => s.nationIndex === t.crisis().side && s.id !== 'me' && s.roles !== 0)!;
  // Trade comes first: it pays for the rest.
  for (let i = 0; i < 6 && nextStep(t.crisis())?.card === 'trade'; i++) {
    t.desk.doNext();
    t.run(2);
  }
  check(t.crisis().view.states.some((s) => s.pact[0]), 'the lit trade is signed');
  for (let i = 0; i < 40 && nextStep(t.crisis())?.card !== 'grant'; i++) {
    t.desk.doNext();
    t.run(20);
  }
  const before = t.crisis().view.purses.slice();
  const said = nextStep(t.crisis())?.text;
  t.desk.doNext();
  t.run(2);
  const after = t.crisis().view.purses;
  check(after.some((p, i) => p >= before[i] + 100), `the lit grant reaches a purse: ${said}`);
  check(bot !== undefined, 'a bot holds the other chairs');
}
check(movedShares([25, 25, 25, 25, 0, 0], 0, 1) === null && movedShares([20, 20, 20, 20, 0, 0], 0, 1)?.[0] === 25 && movedShares([0, 0, 0, 0, 0, 0], 2, -1) === null, 'the budget moves in steps of five and stays within a hundred');

// Building asks for the ground; a card that cannot be used says why.
{
  const t = table(1, CHAIR_DEFENCE);
  t.run(20);
  t.desk.pressSlot(1);
  check(t.placed[0] === 'sam_point', 'key 1 of Defence places a point battery');
  t.desk.pressSlot(6);
  t.desk.setPanel('cabinet');
  check(t.desk.hud()!.panel?.rows.length === 8, 'the cabinet has eight rows');
  t.desk.setPanel('cabinet');
  check(t.desk.hud()!.panel === null, 'and closes with the same key');
}
{
  const t = table(0, CHAIR_AIR);
  t.run(5);
  t.desk.pressSlot(1);
  check(t.refused.length === 0 && t.desk.armedCard !== null, 'key 1 of the Air Forces arms a strike');
}
{
  const t = table(0, CHAIR_SPECIAL);
  t.run(5);
  t.desk.pressSlot(1);
  check(t.refused.length === 0 && t.desk.armedCard?.id === 'sabotage', 'key 1 of the Special Forces arms a raid');
  t.desk.press('rescue');
  check(t.refused.at(-1) === 'No crew is down', `a card that cannot be used says why: ${t.refused.at(-1)}`);
}

// A pointer that rests beside every target has made no mistake yet: the strip asks in its usual colour, and only a press there is refused.
{
  const asks = /^Choose (?:an enemy base|the crew|a neighbour|a place at sea)$/;
  for (const chair of [CHAIR_AIR, CHAIR_NAVY, CHAIR_SPECIAL, CHAIR_PRESIDENT]) {
    const c = table(0, chair).crisis();
    let bare = { x: 0, y: 0 };
    for (let y = 20; y < 200 && !bare.x; y += 7) for (let x = 60; x < 300 && !bare.x; x += 7) if (groundAt(c, { x, y }).kind === 'foe' && !c.foes.some((e) => Math.hypot(middleOf(e).x - x, middleOf(e).y - y) < 12)) bare = { x, y };
    for (const card of CHAIR_DECKS[chair]) {
      const lines = card.aim?.about(c, bare, 1, null) ?? [];
      const ask = lines.find((l) => asks.test(l.text));
      if (/enemy base|crew|at sea/.test(card.aim?.ask ?? '')) check(ask && !ask.bad, `${card.label}, beside every target: ${JSON.stringify(lines)}`);
      if (ask) check(card.aim!.fire(c, bare, 1, null).do === 'why', `${card.label}: a press beside every target is no order`);
    }
  }
}

// What is in service on the cards of the Ground Forces and the Navy is all there is in the list beside them.
for (const side of [0, 1] as const)
  for (const chair of [CHAIR_GROUND, CHAIR_NAVY]) {
    const t = table(side, chair);
    t.run(100);
    const c = t.crisis();
    const none = { ...c, view: { ...c.view, purses: c.view.purses.map(() => 90_000) } };
    const served = CHAIR_DECKS[chair].reduce((n, card) => n + Number(/^(\d+) in service/.exec(card.line(none))?.[1] ?? 0), 0);
    // A scout car, a transport under way and the carrier have no card.
    const units = c.own.filter((e) => e.kind === 'unit' && c.sim.getUnitDef(e)?.duty === chair && !['recon_buggy', 'hover_transport', 'carrier'].includes(e.typeId));
    check(served === units.length && units.length > 0, `${DEF.sides[side].countryId}, chair ${chair}: ${served} in service on the cards, ${units.length} on the ground: ${[...new Set(units.map((e) => e.typeId))].join(', ')}`);
  }

// The talk: a chair at most every 8 s, everybody at most every 2 s, and no line without words.
{
  const p = new LinePace();
  check(p.allow(16, 0, 20) && !p.allow(32, 39, 20) && p.allow(32, 40, 20) && !p.allow(16, 100, 20) && p.allow(16, 160, 20), 'the pace of the talk');
  const q = new LinePace();
  check(q.allow(16, 0, 20) && q.allow(16, 1, 20, 'request') && q.allow(4, 2, 20, 'request_done') && !q.allow(16, 45, 20), 'an answer to a person waits for nobody, and the chatter goes on after it');
  check(p.allow(32, 400, 20, 'out_of_stock') && !p.allow(32, 2_700, 20, 'out_of_stock') && p.allow(32, 2_810, 20, 'out_of_stock'), 'that the stores are empty is said once in two minutes');
  const c = table(0, CHAIR_PRESIDENT).crisis();
  for (const kind of NEWS_KINDS)
    for (const chair of [0, CHAIR_NAVY]) {
      const l = lineOf(c, { kind, side: 0, tick: 1, chair, x: 300, y: 300, n: 2, id: kind === 'aim_known' || kind === 'aim_done' ? 'strait' : c.view.def.states[0].id } as never);
      if (l) check(/^[A-Z0-9].*[.]$/.test(l.text) && !BANNED.test(l.text) && !/undefined|null/.test(l.text), `the line for ${kind}: "${l.text}"`);
    }
  // Each event in whole sentences, at a place with a name and at one without.
  const crew = { ...c, view: { ...c.view, chairs: c.view.chairs.map((q) => ({ ...q, bot: true })) } };
  const [port, sea] = [DEF.sites.find((s) => s.id === 'sea_anchorage')!, { x: 230, y: 175 }];
  const said = (kind: string, at: { x: number; y: number }, id = 'drone') => lineOf(crew, { kind, side: 0, tick: 1, chair: CHAIR_NAVY, x: at.x, y: at.y, n: 6, id } as never)?.text;
  check(said('ship_lost', sea, 'destroyer') === 'We lost a ship at sea.', `a ship lost at sea: ${said('ship_lost', sea, 'destroyer')}`);
  check(said('launched', port) === '6 drones away, target the fleet anchorage.' && said('launched', sea) === '6 drones away.', `a launch: ${said('launched', port)} / ${said('launched', sea)}`);
  check(said('spy_caught', port, 'sabotage') === 'Their spies were caught at the fleet anchorage.', `spies: ${said('spy_caught', port, 'sabotage')}`);
  for (const id of OP_IDS) {
    check(OP_LINES[id] !== undefined, `no words for what became of ${id}`);
    for (const kind of ['op_done', 'op_failed'])
      for (const at of [port, sea]) check(!/open sea|open country|undefined|null| {2}/.test(said(kind, at, id)!) && /^[A-Z].*[.]$/.test(said(kind, at, id)!), `${id}, ${kind}: ${said(kind, at, id)}`);
  }
  // What both sides hear is told to each from his own side.
  const both = (kind: string, n: number, id: string) => lineOf(c, { kind, side: -1, tick: 1, chair: CHAIR_PRESIDENT, n, id } as never)!.text;
  check(/^Our people/.test(both('low_will', 200, DEF.sides[0].countryId)) && /Iran/.test(both('low_will', 200, DEF.sides[1].countryId)), `whose people lose the will: ${both('low_will', 200, DEF.sides[1].countryId)}`);
  check(/^We reached/.test(both('aim_done', 0, 'coalition')) && /^The enemy reached/.test(both('aim_done', 1, 'strait')), 'whose aim was reached');
}

// The bar of the war aim says what it waits for.
{
  const c = table(0, CHAIR_PRESIDENT).crisis();
  const at = (tick: number, hosts: number) => ({ ...c, view: { ...c.view, tick, states: c.view.states.map((s, i) => ({ ...s, grant: [i < hosts ? 2 : 0, 0] as never })) } });
  check(aimNow(at(4_000, 4), 'coalition').short === '4 of 5' && /1 more is needed/.test(aimNow(at(4_000, 4), 'coalition').full), `a coalition that lacks one: ${aimNow(at(4_000, 4), 'coalition').full}`);
  check(aimNow(at(4_000, 5), 'coalition').met && !aimNow(at(600, 5), 'coalition').met && aimNow(at(600, 5), 'coalition').short === 'in 2:30' && /[.] Starts counting in 2:30$/.test(aimNow(at(600, 5), 'coalition').full), `before time counts: ${aimNow(at(600, 5), 'coalition').short}`);
  // The strait: what is seen there looks like a win, but the match does not count: something hides.
  const strait = (movedAt: number) => ({ ...c, view: { ...c.view, tick: 5_000, aimSetAt: 100, aimMovedAt: movedAt, lanes: c.view.lanes.map((l) => ({ ...l, closed: [false, true] as const, forces: [{ weight: 9, ships: 9, fields: 0, more: false }, { weight: 1, ships: 0, fields: 1, more: false }] as const })) } });
  check(aimNow(strait(4_990), 'strait').met && !aimNow(strait(3_600), 'strait').met && /hides there$/.test(aimNow(strait(3_600), 'strait').full), `a hidden ship stops the clock, and the bar says so: ${aimNow(strait(3_600), 'strait').full}`);
  const early = { ...c, view: { ...c.view, tick: 600, aimMovedAt: 600 } };
  check(!/Time runs for you/.test(aimNow(early, 'strait').full), `before time counts nobody is told that it runs: ${aimNow(early, 'strait').full}`);
  for (const a of AIM_IDS) for (const tick of [0, 600, 3_590]) check(!/on the clock|\d\d:\d\d/.test(aimNow(at(tick, 5), a).full + aimNow(at(tick, 5), a).short), `reads as a time of day: ${aimNow(at(tick, 5), a).full}`);
  check(panelOf(c, 'aims').rows.every((r) => !r.whole === (r.id !== c.view.aim?.id)), 'the chosen aim is shown whole');
  for (const s of DEF.sides) for (const a of AIM_IDS) check(aimWords(s, a).how.length > 10, `the words of ${a} for ${s.countryId}`);
  for (const a of AIM_IDS) check(aimNow(at(4_000, 1), a).short.length <= 13 && !/undefined/.test(aimNow(at(4_000, 1), a).full), `the state of ${a}`);
}

// While nothing is to be ordered the line says what comes back in a moment, or else what the war aim takes, with its list one press away.
{
  const t = table(0, CHAIR_PRESIDENT);
  t.run(40);
  const idle = (chair: number, readyIn: number, hosts: number) => {
    const c = { ...t.crisis(), chair };
    const states = c.view.states.map((s, i) => ({ ...s, grant: [i < hosts ? 3 : 0, 0], standing: [i < hosts ? 100 : -100, 0], pact: [true, true], envoyAt: -1, endsAt: [-1, -1] }));
    return { ...c, foes: [], own: [], sim: Object.assign(Object.create(c.sim), { theatreRefusal: () => 'No', askRefusal: () => 'No' }), view: { ...c.view, tick: 5_000, treasury: 0, purses: c.view.purses.map(() => 0), states, deals: [], offer: null, foeAim: null, contacts: [], requests: [], flights: [], ops: [], aim: { id: 'coalition', progress: 0 }, aimSetAt: 4_900, opAt: c.view.opAt.map(() => 5_000 + readyIn), hyperReadyAt: 5_000 + readyIn } } as never;
  };
  const far = nextStep(idle(CHAIR_PRESIDENT, 7_440, 3));
  check(far?.text === 'Coalition: 2 more neighbours. Money comes in 5 s' && far.wait && far.act.do === 'panel' && far.act.panel === 'aims', `the President waits for: ${far?.text}`);
  check(nextStep(idle(CHAIR_PRESIDENT, 7_440, 4))?.text === 'Coalition: 1 more neighbour. Money comes in 5 s', `and with one missing: ${nextStep(idle(CHAIR_PRESIDENT, 7_440, 4))?.text}`);
  check(nextStep(idle(CHAIR_PRESIDENT, 300, 3))?.text === 'Coalition: 2 more neighbours. Hypersonic again in 15 s', `what is back in a moment: ${nextStep(idle(CHAIR_PRESIDENT, 300, 3))?.text}`);
  check(nextStep(idle(CHAIR_FINANCE, 1_440, 3))?.text === 'Coalition: 2 more neighbours. Money comes in 5 s' && /^The next convoy in 1\d s$/.test(nextStep(idle(CHAIR_FINANCE, 300, 3))?.text ?? ''), `Finance waits for: ${nextStep(idle(CHAIR_FINANCE, 440, 3))?.text}`);
  let looked = 0;
  for (let i = 0; i < 80 && !looked; i++) {
    t.run(40);
    const next = t.desk.hud()!.next;
    if (next?.wait && next.look) {
      t.desk.lookNext();
      check(t.desk.openPanel !== null && !t.desk.hud()!.next?.look, `"${next.text}": its list opens`);
      t.desk.lookNext();
      check(t.desk.openPanel !== null, 'and a second press does not close it');
      looked++;
    } else t.desk.doNext();
  }
  check(looked > 0, 'a President has nothing to wait for in two minutes');
}

// What became of an own strike.
{
  const c = table(1, CHAIR_AIR).crisis();
  const e = targetsOf(c)[0].e;
  const to = middleOf(e);
  const shot = (after: { hp: number } | null, struck: number, kind = 'drone', launched = 6) => {
    const w = new StrikeWatch();
    const flight = { id: 900, kind, side: 1, own: true, count: launched, launched, phase: 'out', target: to, targetId: e.id };
    const seen = (tick: number, flights: unknown[], hp: number | null) => ({ ...c, foes: hp === null ? c.foes.filter((f) => f.id !== e.id) : c.foes.map((f) => (f.id === e.id ? { ...f, hp, maxHp: 100 } : f)), view: { ...c.view, tick, flights } }) as never;
    w.order(seen(1, [], 100), { type: 'LAUNCH', weapon: kind, target: to, targetId: e.id, count: launched, sourceIds: [] } as never);
    check(w.step(seen(2, [flight], 100), []).length === 0 && w.busy, 'a strike under way is watched');
    const out = w.step(seen(3, [], after?.hp ?? null), struck ? [{ kind: 'impact', side: 1, chair: 0, tick: 3, x: to.x, y: to.y, n: struck, id: kind } as never] : []);
    check(!w.busy && out.length === 1, 'it has one result');
    return out[0]?.text ?? '';
  };
  check(/hit, 60% left$/.test(shot({ hp: 60 }, 6)), `a hit: ${shot({ hp: 60 }, 6)}`);
  check(/hit, 60% left, 2 of 6 shot down$/.test(shot({ hp: 60 }, 4)), `a hit with losses: ${shot({ hp: 60 }, 4)}`);
  check(/out of action, 10% left$/.test(shot({ hp: 10 }, 6)), `out of action: ${shot({ hp: 10 }, 6)}`);
  check(/destroyed$/.test(shot(null, 6)), `destroyed: ${shot(null, 6)}`);
  check(/^Missed/.test(shot({ hp: 100 }, 6)), `a miss: ${shot({ hp: 100 }, 6)}`);
  check(/^Shot down: 6 drones/.test(shot({ hp: 100 }, 0)) && /^Shot down: 2 strike jets lost/.test(shot({ hp: 100 }, 0, 'strike_jet', 2)), `shot down: ${shot({ hp: 100 }, 0, 'strike_jet', 2)}`);
}
// And in a real match: every strike that is sent with the lit step is answered for.
{
  const t = table(0, CHAIR_AIR);
  // Lines are kept by the clock of the page: here it runs with the match.
  const clock = performance.now;
  performance.now = () => t.sim.state.tick * 50;
  let sent = 0;
  const heard = new Set<number>();
  const texts: string[] = [];
  const places = new Set<string>();
  /** Own flights whose target is no more, and how often one was offered to watch. */
  let [lost, shownLost] = [0, 0];
  for (let i = 0; i < 130; i++) {
    const lit = t.desk.hud()?.next?.text;
    if (i < 60 && lit) {
      t.desk.doNext();
      const o = t.queue.at(-1);
      if (o?.type === 'LAUNCH' && FLIGHTS[o.weapon].damage > 0) {
        check(/^Add /.test(lit) || (o.count ?? 0) >= 2, `a wave is no single weapon: ${lit}`);
        // What arrives together has one result.
        if (!/^Add /.test(lit)) sent++;
      }
    }
    for (let j = 0; j < 5; j++) {
      t.run(8);
      // Most go on to another target within a second: for this look one has none.
      const { flights } = (t.sim as unknown as { theatre: { s: { flights: { side: number; phase: string; targetId: number | null }[] } } }).theatre.s;
      const blind = j === 4 ? flights.find((f) => f.side === 0 && f.phase === 'out' && f.targetId !== null) : undefined;
      if (blind) {
        blind.targetId = 999_999;
        t.run(1);
      }
      for (const f of [...t.desk.hud()!.incoming, ...t.desk.hud()!.outgoing]) places.add(f.place);
      const now = t.crisis();
      const aimless = now.view.flights.filter((f) => f.side === now.side && f.phase === 'out' && f.targetId !== null && !now.foes.some((e) => e.id === f.targetId)).map((f) => f.id);
      lost += aimless.length;
      if (t.desk.hud()!.outgoing.some((o) => aimless.includes(o.id)) || t.desk.nextRide()?.flights.some((f) => aimless.includes(f.id))) shownLost++;
      for (const r of t.desk.hud()!.reports) {
        if (!heard.has(r.id)) texts.push(r.text);
        heard.add(r.id);
      }
    }
  }
  check(lost > 0 && shownLost === 0, `of ${lost} looks at flights whose target is gone, ${shownLost} were offered to watch`);
  const bare = [...places].filter((x) => withThe(x) !== x);
  check(places.size > 5 && bare.length === 0, `of ${places.size} places in "7 drones to ...", these lack an article: ${bare.join(', ')}`);
  const results = texts.filter((x) => /left|destroyed|Shot down|Missed|came down/.test(x)).length;
  performance.now = clock;
  check(sent > 0 && results >= sent * 0.8, `${sent} strikes sent, ${results} results: ${texts.slice(0, 4).join(' | ')}`);
}

// A neighbour that takes its bases back is an alert with its reason.
{
  const c = table(0, CHAIR_AIR).crisis();
  const w = new HostWatch();
  const at = (grant: number, standing: number) => ({ ...c, view: { ...c.view, states: c.view.states.map((s, i) => (i ? s : { ...s, grant: [grant, 0], standing: [standing, 0], endsAt: [c.view.tick + 1_200, -1] })) } }) as never;
  const news = (kind: string) => [{ kind, side: 0, chair: CHAIR_PRESIDENT, tick: 1, id: c.view.states[0].id }] as never;
  w.step(at(2, 40), []);
  check(/closes its bases to us in 60 s: goodwill fell to 21/.test(w.step(at(2, 21), news('grant_ending'))[0]?.text ?? ''), 'bases that are about to close');
  check(/closed its bases to us: goodwill is only 21/.test(w.step(at(0, 21), news('grant_lost'))[0]?.text ?? ''), 'bases that closed');
}

// What a loss costs is named with its price, and all prices together are what the match took.
{
  const c = table(0, CHAIR_NAVY).crisis();
  const toll = new WillToll();
  const ship = c.own.find((e) => e.typeId === 'carrier')!;
  const after = (own: typeof c.own, lost: number[]) => ({ ...c, own, view: { ...c.view, willLost: [lost, c.view.willLost[1]] } }) as never;
  const zero = WILL_CAUSES.map(() => 0);
  toll.step(after(c.own, zero));
  check(toll.step(after(c.own, zero)).length === 0, 'nothing lost, nothing said');
  const lost = toll.step(after(c.own.filter((e) => e !== ship), [140, ...zero.slice(1)]))[0];
  check(lost?.what === 'Carrier lost' && lost.price === 'our will -14%' && lost.points >= GREAT_LOSS, `the price of a carrier: ${lost?.what}: ${lost?.price}`);
  check(panelOf(c, 'will', toll.worst).rows.some((r) => /Carrier lost/.test(r.title) && r.figure === '-14%'), 'the list of the will names it');
  check(!toll.step(after(c.own.filter((e) => e !== ship), [145, ...zero.slice(1)])).length, 'half a percent waits for more');
}

// A base that is sabotaged again while it is still shut has its name too.
{
  const c = table(0, CHAIR_NAVY).crisis();
  const toll = new WillToll();
  const base = c.own.find((e) => e.kind === 'structure')!;
  const after = (downUntil: number | undefined, bases: number, tick: number) => ({ ...c, own: c.own.map((e) => (e === base ? { ...e, downUntil } : e)), view: { ...c.view, tick, willLost: [WILL_CAUSES.map((w) => (w === 'bases' ? bases : 0)), c.view.willLost[1]] } }) as never;
  toll.step(after(undefined, 0, 100));
  const [first, second] = [toll.step(after(900, 12, 200))[0], toll.step(after(1_100, 24, 400))[0]];
  check(/sabotaged$/.test(first?.what ?? '') && second?.what === first?.what, `a base sabotaged twice: "${first?.what}", then "${second?.what}"`);
}

// And a great one stands in the middle of the screen.
{
  const t = table(0, CHAIR_NAVY);
  t.run(60);
  const entities = t.sim.state.entities as Entity[];
  const at = entities.findIndex((e) => e.typeId === 'carrier' && e.ownerId === t.sim.nationOfSeat('me')!.id);
  entities.splice(at, 1);
  (t.sim as unknown as { theatre: { s: { sides: { willLost: number[] }[] } } }).theatre.s.sides[0].willLost[0] += 140;
  t.run(21);
  const banner = t.desk.hud()!.banner;
  check(banner && /Carrier/.test(banner.title) && /Our will -1\d%/.test(banner.text) && !banner.good, `the banner of a carrier: ${banner?.title}: ${banner?.text}`);
}

// The lit step stays for eight seconds unless it is pressed or can no longer be done.
for (const side of [0, 1] as const)
  for (const chair of [CHAIR_AIR, CHAIR_NAVY]) {
    const t = table(side, chair);
    t.run(1_200);
    const plain = (s: string) => s.replace(/\d[\d,]*/g, '#');
    let last = '';
    let since = 0;
    let changes = 0;
    let quick = 0;
    /** Whom it was for: when they are lost there is nobody left to order. */
    let units: readonly number[] = [];
    for (let i = 0; i < 480; i++) {
      t.run(5);
      const text = plain(t.desk.hud()?.next?.text ?? '');
      const { act } = (t.desk as unknown as { steady: { held: { step: NextStep } | null } }).steady.held?.step ?? {};
      const order = act?.do === 'command' ? act.cmds[0] : null;
      const lost = units.length > 0 && !units.some((id) => (t.sim.getEntity(id)?.hp ?? 0) > 0);
      units = order && 'unitIds' in order ? order.unitIds : [];
      if (text === last) continue;
      // What arrives with a strike under way is offered while that is possible.
      if (last && !lost && !/^Add /.test(last) && !/^Add /.test(text) && t.sim.state.tick - since < 155) quick++;
      changes++;
      [last, since] = [text, t.sim.state.tick];
    }
    check(quick <= changes / 5, `${DEF.sides[side].countryId}, chair ${chair}: ${quick} of ${changes} lit steps stood for less than eight seconds`);
    console.log(`  lit step, ${DEF.sides[side].countryId} chair ${chair}: ${changes} changes in two minutes, ${quick} of them within 8 s`);
  }

// Taken from the cabinet, a chair opens and the cabinet is closed; its key then opens it at the first press.
{
  const t = table(0, CHAIR_AIR);
  t.run(20);
  t.desk.setPanel('cabinet');
  t.desk.run({ do: 'command', cmds: [{ type: 'CLAIM_VACANT_ROLE', role: CHAIR_NAVY }] });
  t.run(5);
  check(t.desk.chair === CHAIR_NAVY && t.desk.openPanel === null, `after TAKE: chair ${t.desk.chair}, panel ${t.desk.openPanel}`);
  t.desk.setPanel('cabinet');
  t.desk.setChair(CHAIR_AIR);
  check(t.desk.openPanel === 'cabinet', 'another of his chairs leaves the cabinet open');
  t.desk.setPanel('cabinet');
  check(t.desk.openPanel === null, 'its key closes it at the first press');
}

// The talk: a person's word is not pushed out by the bots, and the last place is for what is new.
{
  const line = (key: string, person: boolean, ms: number) => ({ key, person, ms });
  const said = [line('ben', true, 1_000), line('bot1', false, 2_000), line('bot2', false, 4_000), line('bot3', false, 6_000)];
  const keys = (now: number, lines = said) => talkLines(lines, now, 2).map((l) => l.key).join();
  check(keys(6_000) === 'ben,bot3' && keys(30_000) === 'ben,bot3', `a person's line stays: ${keys(6_000)}`);
  check(keys(30_000, [...said, line('cho', true, 20_000)]) === 'bot3,cho', 'until another person speaks');
  check(keys(60_000) === 'bot2,bot3', 'not for ever');
}

// And so are his own words when he plays alone, with the answer to them: no report pushes them out for ten seconds.
{
  const t = table(0, CHAIR_AIR);
  const clock = performance.now;
  performance.now = () => t.sim.state.tick * 50;
  t.run(300);
  const shown = () => talkLines(t.desk.hud()!.lines.map((l) => ({ ...l, key: `${l.id}`, person: l.kept, ms: l.bornMs })), performance.now(), 2);
  t.desk.tell({ who: 'You', chair: 0, text: QUICK_TEXT.cover, at: null, kept: true });
  t.desk.askFor('cover', middleOf(t.crisis().own.find((e) => e.kind === 'structure')!));
  let gone = 0;
  let later = 0;
  for (let i = 0; i < 18; i++) {
    t.run(10);
    const lines = shown();
    if (!lines.some((l) => l.who === 'You')) gone++;
    if (i > 2 && !lines.some((l) => /^Understood/.test(l.text))) gone++;
    if (lines.at(-1)!.person === false) later++;
    check(lines.length <= 3, `${lines.length} lines of talk`);
  }
  check(gone === 0 && later > 0, `his own words or the answer were gone at ${gone} of 18 looks, news at ${later}`);
  performance.now = clock;
}

// A request is answered for: by what that chair sends, or with why nothing came.
{
  const t = table(0, CHAIR_GROUND);
  t.run(1_200);
  const at = middleOf(targetsOf(t.crisis())[0].e);
  t.desk.run({ do: 'command', cmds: [{ type: 'ASK_CHAIR', chair: CHAIR_AIR, ask: 'strike', target: at }] });
  let answer = '';
  for (let i = 0; i < 1_300 && !answer; i += 10) {
    t.run(10);
    answer = t.desk.hud()?.reports.find((r) => r.text.startsWith('Air'))?.text ?? '';
  }
  check(/^Air: \d+ .* to .*, \d+ s$|^Air had no strike to spare for|^Air has nothing loaded that reaches it$/.test(answer), `what became of a request: "${answer}"`);
  console.log(`  a request was answered: "${answer}"`);
}

// What cannot be done is not asked for, and the reason is a thing somebody can change.
{
  const c = table(1, CHAIR_PRESIDENT).crisis();
  const lane = { ...DEF.lanes[0] };
  const hold = { chair: CHAIR_NAVY, ask: 'hold', target: lane, what: 'hold' } as const;
  const at = (purse: number) => ({ ...c, own: c.own.filter((e) => !e.naval), view: { ...c.view, purses: c.view.purses.map(() => purse) } }) as never;
  check(cannot(c, hold) === null && wishStep(c, hold) !== null, 'a navy with ships can be asked to hold the strait');
  check(wishStep(at(0), hold) === null && /^has no ship left and lacks \$[\d,]+ for one$/.test(cannot(at(0), hold) ?? ''), `a navy without ships: ${cannot(at(0), hold)}`);
  check(cannot(at(9_000), hold) === 'has no ship left', `and with money: ${cannot(at(9_000), hold)}`);
  const f = table(1, CHAIR_FINANCE).crisis();
  const rich = { ...f, own: f.own.filter((e) => !e.naval), view: { ...f.view, treasury: 5_000, purses: f.view.purses.map(() => 0), requests: [] } } as never;
  check(/^Give the Navy \$[\d,]+: it has no ship left$/.test(nextStep(rich)?.text ?? ''), `the next step of Finance is then: ${nextStep(rich)?.text}`);
  // Who wants the strait shut does not "open" it.
  const texts = counters({ ...c, view: { ...c.view, foeAim: { id: 'strait', progress: 0 } } } as never).map((w) => w?.what ?? '').join(' | ');
  check(/^win back the Strait of Hormuz: they want it open/.test(texts) && !/shut/.test(texts), `the side that shuts the strait: ${texts}`);
}

// A wave of which too little would arrive is not offered, the line says how many should, and what is only waited for is no order.
{
  const few: string[] = [];
  let [sent, waits] = [0, 0];
  for (const side of [0, 1] as const) {
    const t = table(side, CHAIR_AIR);
    let goal = '';
    for (let i = 0; i < 70; i++) {
      t.run(60);
      const next = t.desk.hud()?.next;
      if (!next) continue;
      const m = /^Send (\d+) .*: about (\d+) gets? through/.exec(next.text);
      if (m && Number(m[2]) * 3 < Number(m[1]) - 1) few.push(next.text);
      if (/^Send/.test(next.text)) sent++;
      if (next.wait) waits++;
      const before = t.queue.length;
      t.desk.doNext();
      if (next.wait) check(t.queue.length === before && t.desk.openPanel === null && /^Nothing to order this second/.test(t.told.at(-1) ?? ''), `"${next.text}" is a wait: ${t.told.at(-1)}`);
      const saves = /^Saving for ([^:]+)/.exec(next.text)?.[1];
      if (saves && goal && saves !== goal) check(false, `the goal jumps from ${goal} to ${saves}`);
      goal = saves ?? goal;
    }
  }
  check(sent > 10 && few.length === 0, `${sent} waves offered, too few would arrive of: ${few.join(' | ')}`);
  console.log(`  ${sent} waves offered, ${waits} waits`);
}

// A phrase that is no request of the rules is answered too, by the chair it is for and at once; whose own work it is gets the list for it.
{
  const t = table(0, CHAIR_AIR);
  t.run(100);
  const ask = (phrase: 'peace' | 'careful' | 'wait') => {
    const known = t.desk.hud()!.lines.at(-1)?.id ?? 0;
    t.desk.askFor(phrase, { x: 100, y: 100 });
    t.run(12);
    return t.desk.hud()!.lines.filter((l) => l.id > known);
  };
  for (const [phrase, chair, says] of [['peace', CHAIR_PRESIDENT, /talks open in [45] min[.]$/], ['careful', CHAIR_DEFENCE, /interceptors|fire at/], ['wait', CHAIR_NAVY, /of ours reach.* in \d+ s|^No strike/]] as const) {
    const line = ask(phrase).find((l) => l.chair === chair && says.test(l.text));
    check(line && / [(]bot[)]$/.test(line.who ?? '') && /^[A-Z\d].*[.]$/.test(line.text), `nobody answers "${QUICK_TEXT[phrase]}"`);
    if (line) console.log(`  "${QUICK_TEXT[phrase]}" ${line.who}: ${line.text}`);
  }
  // Whatever the state of the war is, the words are whole, and nothing is promised that the bot would not do.
  const c = t.crisis();
  const at = (tick: number, will: [number, number], more = {}) => answerTo({ ...c, view: { ...c.view, tick, will, ...more } } as never, 'peace');
  const said = [at(7_000, [800, 700]), at(7_000, [800, 300]), at(7_000, [300, 800]), at(7_000, [500, 100]), at(7_000, [500, 500], { peaceAt: 6_800 }), at(7_000, [500, 500], { offer: { terms: 'truce', until: 7_400 } })].map((a) => (a && 'text' in a ? a.text : ''));
  check(new Set(said).size === said.length && said.every((s) => /^[A-Z].*[.]$/.test(s)) && /I ask them to give in[.]$/.test(said[3]), `answers about peace: ${said.join(' | ')}`);
  // A truce is promised only where the enemy's President would sign it: a bot when both peoples are tired and nobody sits with him, a person at any will.
  const seat = (roles: number) => ({ ...c, sim: Object.create(c.sim, { state: { value: { ...c.sim.state, seats: [...c.sim.state.seats, { id: 'foe', kind: 'human', active: true, nationIndex: 1 - c.side, roles }] } } }) });
  const truce = (will: [number, number], from: object = c) => {
    const a = answerTo({ ...from, view: { ...c.view, tick: 7_000, will } } as never, 'peace');
    return a && 'text' in a && /They may take a truce/.test(a.text);
  };
  for (const will of [[810, 746], [320, 310], [329, 240], [329, 235], [331, 329], [500, 500], [140, 130]] as [number, number][]) check(truce(will) === truceDue(...will), `a truce at ${will}: he says ${truce(will)}, a bot signs it: ${truceDue(...will)}`);
  check(truce([810, 746], seat(CHAIR_PRESIDENT)) && !truce([810, 400], seat(CHAIR_PRESIDENT)) && !truce([320, 310], seat(CHAIR_NAVY)), 'a truce is promised by who sits in the chair of their President');
  const flight = (seconds: number) => {
    const a = answerTo({ ...c, view: { ...c.view, flights: [{ id: 1, own: true, kind: 'drone', phase: 'out', count: 3, targetId: null, target: { x: 100, y: 100 }, arriveAt: c.view.tick + seconds * 20 }] } } as never, 'wait');
    return a && 'text' in a ? a.text : '';
  };
  check(/in 40 s: yours can arrive together[.]$/.test(flight(40)) && /in 2 s: too soon to join/.test(flight(2)), `a strike that arrives in a moment cannot be joined: ${flight(2)}`);
  const own = table(0, CHAIR_PRESIDENT);
  own.run(20);
  own.desk.askFor('peace', { x: 100, y: 100 });
  check(own.desk.openPanel === 'peace', 'a President who speaks of peace has its list open');
}

// What is asked of a bot is answered within a second, also for money the treasury does not have, or that was given a moment ago.
{
  const t = table(0, CHAIR_AIR);
  t.run(200);
  /** Without a chair: whoever of those it can be asked of could do it. */
  const ask = (phrase: 'cover' | 'help' | 'money', chair?: number) => {
    const known = t.desk.hud()!.lines.at(-1)?.id ?? 0;
    t.desk.askFor(phrase, middleOf(t.crisis().own.find((e) => e.kind === 'structure')!));
    t.run(20);
    return t.desk.hud()!.lines.find((l) => l.id > known && (chair === undefined ? /^Understood/.test(l.text) : l.chair === chair))?.text ?? '';
  };
  const treasury = (n: number) => (t.sim.nationOfSeat('me')!.credits = n);
  let late = 0;
  for (let i = 0; i < 12; i++) {
    if (!/^Understood: /.test(ask(i % 2 ? 'cover' : 'help'))) late++;
    t.run(40);
  }
  check(late === 0, `${late} of 12 requests were not answered within a second`);
  treasury(100);
  const poor = ask('money', CHAIR_FINANCE);
  check(/^Only [$][\d,]+ in the treasury: a larger share for Air now, and [$]600 once it is there[.]$/.test(poor), `money that is not there: "${poor}"`);
  treasury(5_000);
  t.run(100);
  const again = ask('money', CHAIR_FINANCE);
  check(again === 'You had money from the treasury a moment ago.', `money a second time: "${again}"`);
}

// Whoever was called is named: the news of a call only knows the own capital.
for (const chair of [CHAIR_AIR, CHAIR_PRESIDENT]) {
  const t = table(0, chair);
  const heard: string[] = [];
  const ids = new Set<number>();
  for (let i = 0; i < 260; i++) {
    if (chair === CHAIR_PRESIDENT && i % 10 === 0) for (const s of t.crisis().view.states.slice(0, 3)) if (t.sim.theatreRefusal('me', { type: 'RUN_OP', op: 'call', stateId: s.id }) === null) t.desk.run({ do: 'command', cmds: [{ type: 'RUN_OP', op: 'call', stateId: s.id }] });
    t.run(10);
    const hud = t.desk.hud()!;
    for (const l of [...hud.lines, ...hud.reports]) {
      if (!/listened to us/.test(l.text) || ids.has(l.id)) continue;
      heard.push(l.text);
      ids.add(l.id);
    }
  }
  const named = heard.filter((x) => DEF.states.some((s) => x.toLowerCase().startsWith(withThe(s.name).toLowerCase())));
  check(heard.length > 0 && named.length === heard.length, `${heard.length} calls, ${named.length} with a name: ${heard[0]}`);
  console.log(`  ${heard.length} calls: ${heard[0]}`);
}

// Little in the treasury and nobody to win over: it goes to whoever can buy something at once with it, and only as much as is missing.
{
  const t = table(0, CHAIR_FINANCE);
  t.run(100);
  const c = t.crisis();
  // Everybody can do his work, the usual budget holds, and no convoy, deal or neighbour is to be had.
  const calm = (navy: number, treasury: number) => {
    const purses = CHAIR_ORDER.map((q) => (q === CHAIR_NAVY ? navy : 2_000));
    const view = { ...c.view, purses, treasury, shares: [...DEFAULT_SHARES], requests: [], deals: [], states: [], lanes: c.view.lanes.map((l) => ({ ...l, forces: l.forces.map((f) => ({ ...f, ships: 99 })) })) };
    return nextStep({ ...c, view } as never);
  };
  const boat = c.sim.findPlayer(c.nationId)!.techTree.units.missile_boat.cost;
  const go = calm(boat - 150, 250);
  const cmd = go?.act.do === 'command' ? go.act.cmds[0] : null;
  check(cmd?.type === 'GRANT_FUNDS' && cmd.chair === CHAIR_NAVY && cmd.amount === 200 && /^Give the Navy [$]200: enough for a missile boat$/.test(go!.text), `$250 in the treasury and a boat lacks $150: "${go?.text}"`);
  check(!/enough for/.test(calm(boat - 150, 150)?.text ?? '') && !/enough for/.test(calm(boat, 250)?.text ?? ''), 'what is not enough, or not needed, is not given');
}

// Intelligence never waits or asks for money while it could find a launcher or a ship again for our missiles.
for (const side of [0, 1] as const) {
  const t = table(side, CHAIR_INTEL);
  let idle = 0;
  let held = 0;
  for (let i = 0; i < 90; i++) {
    t.run(80);
    const c = t.crisis();
    const s = nextStep(c);
    const cmd = s?.act.do === 'command' ? s.act.cmds[0] : null;
    const can = c.view.contacts.some((q) => (q.typeId.endsWith('_launcher') || q.typeId === 'submarine' || q.typeId === 'destroyer') && t.sim.theatreRefusal('me', { type: 'RUN_OP', op: 'confirm', targetId: q.id }) === null);
    if (cmd?.type === 'RUN_OP' && cmd.op === 'confirm') held++;
    if (can && s && (s.wait || /^Ask the treasury/.test(s.text))) idle++;
    t.desk.doNext();
  }
  check(idle === 0 && held > 0, `Intelligence of ${DEF.sides[side].countryId} waited ${idle} times while it could find something again, and found ${held}`);
}

// What a card says while its chair has all its teams out has room on it, and says what is out.
for (const chair of [CHAIR_INTEL, CHAIR_SPECIAL]) {
  const t = table(0, chair);
  t.run(20);
  const c = t.crisis();
  const op = CHAIR_DECKS[chair].find((q) => OPS[q.id as OpId] && !OPS[q.id as OpId].everyTicks)!.id as OpId;
  const busy = { ...c, view: { ...c.view, purses: c.view.purses.map(() => 9_000), ops: [1, 2, 3].map((id) => ({ id, op, target: { x: 9, y: 9 }, startTick: 0, endTick: 900 })) } } as never;
  for (const card of CHAIR_DECKS[chair]) {
    const said = card.line(busy);
    if (OPS[card.id as OpId]) check(linesOf(said, 14) <= 2 && !/under way/.test(said), `${card.label}, all teams out: "${said}"`);
  }
}

// Two launchers near one town are two names, the same in the list and behind "to", and they stay.
{
  const c = table(0, CHAIR_AIR).crisis();
  const site = DEF.sites.find((s) => s.owner === DEF.sides[1].countryId && s.typeId === 'missile_garrison')!;
  const truck = (id: number, by: number) => ({ id, typeId: 'ballistic_launcher', kind: 'unit', ownerId: c.foeId, x: (site.x + by) * 256, y: site.y * 256, tileW: 1, tileH: 1, hp: 100, maxHp: 100 }) as never;
  const [a, b] = [truck(9_001, 1), truck(9_002, 2)];
  check(/^Launcher, [A-Z]/.test(listName(c, a)) && listName(c, b) === `${listName(c, a)} 2` && listName(c, a) !== listName(c, b), `two launchers: ${listName(c, a)} / ${listName(c, b)}`);
  check(foeWords(c, b).startsWith('launcher 2 ') && foeWords(c, a).startsWith('the launcher '), `in a sentence: ${foeWords(c, a)} / ${foeWords(c, b)}`);
}

// Ships are beaten by ships: the hint names those that do it, not tank guns.
{
  const c = table(0, CHAIR_NAVY).crisis();
  const { units } = c.sim.findPlayer(c.nationId)!.techTree;
  const [ship, sub] = [units.destroyer, units.submarine];
  const said = weakText('Destroyers', 'Destroyers', hunters(units, ship.id, ship.armorClass, ship.armor) ?? '');
  check(/^Weak matchup: Destroyers barely scratch Destroyers[.] .*ubmarines/.test(said) && !/tank/.test(said), `against a destroyer: ${said}`);
  check(attackEffect([ship.weapon!], sub.armorClass, sub.armor, [ship.hunts?.[sub.id] ?? 100]) === 'strong', 'a destroyer is no hunter of submarines');
  check(attackEffect([sub.weapon!], ship.armorClass, ship.armor) === 'strong' && attackEffect([sub.weapon!], 'light', 25) !== 'weak', 'a submarine is no danger to a destroyer and a carrier');
  check(/[Dd]estroyers/.test(hunters(units, sub.id, sub.armorClass, sub.armor) ?? ''), `what beats a submarine: ${hunters(units, sub.id, sub.armorClass, sub.armor)}`);
}

// A step that was taken is not held on: the button shows the next one as soon as the match has the order.
{
  const t = table(1, CHAIR_GROUND);
  t.run(60);
  const first = t.desk.hud()?.next?.text;
  t.desk.doNext();
  t.desk.hud();
  t.run(5);
  t.desk.hud();
  t.run(5);
  check(first && t.desk.hud()?.next?.text !== first, `the lit step after its press: ${first} / ${t.desk.hud()?.next?.text}`);
}

// Troops that are sent have a line with their time, and a report at the end; a scout drone says what it saw.
{
  const t = table(1, CHAIR_GROUND);
  t.run(40);
  const c = t.crisis();
  const group = c.own.filter((e) => e.kind === 'unit' && e.typeId === 'light_tank').slice(0, 4);
  const from = { x: group[0].x >> 8, y: group[0].y >> 8 };
  const watch = new MarchWatch();
  check(watch.order(c, { type: 'MOVE', unitIds: group.map((e) => e.id), target: from, attackMove: false }) === null, 'a plain move is no march');
  const said = watch.order(c, { type: 'MOVE', unitIds: group.map((e) => e.id), target: { x: from.x + 20, y: from.y }, attackMove: true });
  check(new RegExp(`^${group.length} units to .+, about \\d+ s$`).test(said ?? ''), `a march is answered: ${said}`);
  check(watch.lines(c).length === 1 && watch.lines(c)[0].what === `${group.length} units` && watch.step(c).length === 0, 'it stands in the list while it is under way');
  const gone = { ...c, own: c.own.filter((e) => !group.includes(e)) };
  check(/^Our \d+ units were lost on the way to /.test(watch.step(gone)[0]?.text ?? '') && !watch.busy, 'a group that is lost is reported once');
  const base = DEF.sites.find((s) => s.owner === DEF.sides[0].countryId) ?? DEF.sites[0];
  const jet = (id: number, typeId: string) => ({ id, typeId, kind: 'unit', ownerId: c.foeId, x: base.x * 256, y: base.y * 256, tileW: 1, tileH: 1, hp: 100, maxHp: 100 }) as never;
  const seen = seenAt({ ...c, foes: [jet(1, 'ballistic_launcher'), jet(2, 'heavy_tank'), jet(3, 'heavy_tank')] } as never, { x: base.x, y: base.y });
  check(/launcher .*: 2 /.test(seen.text) && seen.target === true, `a scout says what stands there: ${seen.text}`);
  const scout = new ScoutWatch();
  const at = { x: base.x, y: base.y };
  const drone = (phase: string) => ({ ...c, view: { ...c.view, flights: [{ id: 9_000, kind: 'recon_drone', own: true, phase, target: at }] } }) as never;
  const none = { ...c, view: { ...c.view, flights: [] } } as never;
  const later = { ...(drone('loiter') as object), view: { ...(drone('loiter') as typeof c).view, tick: c.view.tick + 60 } } as never;
  scout.order(none, { type: 'LAUNCH', sourceIds: [1], weapon: 'recon_drone', count: 1, target: at });
  check(scout.step(drone('out')).length === 0 && scout.step(drone('loiter')).length === 0 && scout.step(later).length === 1 && !scout.busy, 'a scout reports once, after a look around');
  scout.order(none, { type: 'LAUNCH', sourceIds: [1], weapon: 'recon_drone', count: 1, target: at });
  check(scout.step(drone('out')).length === 0 && /shot down/.test(scout.step(none)[0]?.text ?? ''), 'a scout that is lost is reported');
  check(!seenAt({ ...c, foes: [] } as never, { x: base.x, y: base.y }).target, 'where nothing is there is no target');
}

// A person who leaves sees how the war stood, and the terms of a deal give the will in percent.
{
  const t = table(0, CHAIR_NAVY);
  t.run(400);
  const left = t.desk.leftReport();
  check(left && left.report.sides.length === 2 && left.report.chairs.length === 8 && /^You left with the will of .* at \d+% and that of .* at \d+%[.]$/.test(left.report.reason) && /^Tip: /.test(left.tip), `the report of a war that was left: ${left?.report.reason} ${left?.tip}`);
  check(t.desk.hud()?.report === null, 'the war itself is not over');
  check(/our will [+]1%$/.test(dealTerms({ deal: 'mediate' } as never)), `the terms of a mediator: ${dealTerms({ deal: 'mediate' } as never)}`);
}

// Every other person in the match can be muted from the cabinet: friends in a chair and without one, and the enemy's people.
{
  const people = [
    { id: 'me', name: 'Ann', countryId: DEF.sides[0].countryId, chairs: CHAIR_AIR },
    { id: 'p2', name: 'Ben', countryId: DEF.sides[0].countryId, chairs: CHAIR_NAVY },
    { id: 'p3', name: 'Cho', countryId: DEF.sides[0].countryId, chairs: 0 },
    { id: 'p4', name: 'Dee', countryId: DEF.sides[1].countryId, chairs: CHAIR_PRESIDENT },
    { id: 'p5', name: 'Eli', countryId: DEF.sides[1].countryId, chairs: 0 },
  ];
  const sim = new Simulation(matchConfigFor({ def: DEF, matchId: 'MUTE', matchSeed: 1, tickRateHz: 20, inputDelayTicks: 1, people }));
  const rows = panelOf(crisisFor(sim, 'me', CHAIR_AIR, { x: 10, y: 10 })!, 'cabinet').rows;
  const can = rows.flatMap((r) => (r.acts ?? []).flatMap((a) => (a.act.do === 'mute' ? [a.act.name] : []))).sort();
  check(can.join() === 'Ben,Cho,Dee,Eli', `who can be muted: ${can.join()}`);
}

// What a friend asks stands on the screen and rings; once he is muted it does neither.
{
  const people = [
    { id: 'me', name: 'Ann', countryId: DEF.sides[0].countryId, chairs: CHAIR_AIR },
    { id: 'p2', name: 'Ben', countryId: DEF.sides[0].countryId, chairs: CHAIR_NAVY },
  ];
  const sim = new Simulation(matchConfigFor({ def: DEF, matchId: 'ASK', matchSeed: 1, tickRateHz: 20, inputDelayTicks: 1, people }));
  let rang = 0;
  const removed: string[] = [];
  const desk = new CrisisDesk({ sim, seatId: 'me', issue: () => true, notice: () => {}, refuse: () => {}, place: () => {}, look: () => ({ x: 10, y: 10 }), goTo: () => {}, remove: (id) => void removed.push(id), cue: (what) => void (what === 'request' && rang++) });
  const ask = (seq: number) => {
    sim.step([{ type: 'ASK_CHAIR', chair: CHAIR_AIR, ask: seq ? 'cover' : 'strike', target: { x: 120, y: 60 }, playerId: 'p2', tick: sim.state.tick + 1, seq } as GameCommand]);
    desk.afterStep(false, 20);
  };
  ask(0);
  check(desk.hud()!.asked.length === 1 && rang === 1, `a friend asks: ${desk.hud()!.asked.length} on the screen, rang ${rang}`);
  // The list of the muted lives in the browser.
  const page = globalThis as { window?: unknown };
  const kept = new Map<string, string>();
  page.window = { localStorage: { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v) }, addEventListener: () => {} };
  toggleMuted('Ben');
  check(desk.hud()!.asked.length === 0, 'a muted friend still asks on the screen');
  for (let i = 0; i < 1_300; i++) sim.step([]);
  ask(1);
  check(desk.now()!.view.requests.length === 1 && desk.hud()!.asked.length === 0 && rang === 1, 'a muted friend still rings');
  toggleMuted('Ben');
  delete page.window;
  // One press never throws anybody out.
  const out = panelOf(desk.now()!, 'cabinet').rows.flatMap((r) => (r.acts ?? []).flatMap((a) => (a.act.do === 'remove' ? [a.act] : [])));
  desk.run(out[0]);
  check(out.length === 1 && removed.length === 0, `one press removes: ${removed.join()}`);
  desk.run(out[0]);
  check(removed.join() === 'p2', `a second press asks the relay: ${removed.join()}`);
}

// A list keeps its order while it is open; with a weapon in hand it begins with what that weapon reaches.
{
  const t = table(0, CHAIR_PRESIDENT);
  t.run(20);
  t.desk.setPanel('states');
  const before = t.desk.hud()!.panel!.rows.map((r) => r.id);
  const inner = (t.sim as unknown as { theatre: { s: { states: { standing: number[] }[] } } }).theatre.s;
  inner.states[before.length - 1].standing[0] = 99;
  t.run(1);
  check(before.join() === t.desk.hud()!.panel!.rows.map((r) => r.id).join(), 'a row moved away under the pointer');
  t.desk.setPanel('states');
  t.desk.hud();
  t.desk.setPanel('states');
  check(before.join() !== t.desk.hud()!.panel!.rows.map((r) => r.id).join(), 'opened again, it is in order');
}
{
  const c = { ...table(0, CHAIR_AIR).crisis(), weapon: 'drone' as const };
  const rows = panelOf(c, 'targets').rows;
  const far = rows.findIndex((r) => /out of reach/.test(r.note ?? ''));
  check(rows.some((r) => r.figure?.endsWith(' s')) && (far < 0 || rows.slice(far).every((r) => r.tone === 'dim')), `what the weapon reaches comes first: ${rows.map((r) => r.figure ?? '-').join(' ')}`);
}

// With flights, aims and operations in the view.
{
  const t = table(1, CHAIR_AIR, {
    flights: [
      { id: 7, kind: 'drone', side: 1, count: 6, phase: 'out', x0: 0, y0: 0, x1: 1, y1: 1, legStart: 0, legEnd: 900, target: { x: 10, y: 10 }, targetId: null },
      { id: 8, kind: 'cruise', side: 0, count: 2, phase: 'out', x0: 0, y0: 0, x1: 1, y1: 1, legStart: 0, legEnd: 400, target: { x: 200, y: 200 }, targetId: null },
      { id: 9, kind: 'cruise', side: 0, count: 3, phase: 'out', x0: 0, y0: 0, x1: 1, y1: 1, legStart: 0, legEnd: 380, target: { x: 200, y: 200 }, targetId: null },
      { id: 10, kind: 'fighter', side: 0, count: 2, phase: 'loiter', x0: 0, y0: 0, x1: 1, y1: 1, legStart: 0, legEnd: 380, target: { x: 200, y: 200 }, targetId: null },
    ],
    contacts: [],
    aim: null,
    foeAim: { id: 'strait', progress: 40 },
    policy: 'all',
    hyperReadyAt: 9_000,
    offer: null,
    ops: [],
    crews: [],
  });
  t.run(200);
  for (const e of t.sim.state.entities) if (e.typeId.endsWith('_launcher')) (e as { load?: number[] }).load = FLIGHT_KINDS.map(() => 4);
  t.run(1);
  const hud = t.desk.hud()!;
  check(hud.incoming.length === 1 && /^5 /.test(hud.incoming[0].what) && hud.incoming[0].seconds <= 10, `what flies to one place is one warning, with the first arrival: ${JSON.stringify(hud.incoming)}`);
  check(hud.foeAim?.share === 0.4, 'the known aim of the enemy stands on his bar');
  const target = targetsOf(t.crisis())[0];
  check(target !== undefined, 'the enemy has a base to strike');
  const place = middleOf(target.e);
  const armed = CHAIR_DECKS[CHAIR_AIR].find((c) => c.aim?.flight && !c.off(t.crisis()));
  check(armed !== undefined, 'something stands ready to launch');
  if (armed) {
    t.desk.press(armed.id);
    check(t.desk.armedCard?.id === armed.id, 'a press arms the card');
    t.desk.hover(place);
    const a = t.desk.hud()!.armed!;
    check(a.lines.length >= 2 && a.count !== null, `the preview says what it would mean: ${JSON.stringify(a)}`);
    check(a.withOne?.text === 'Arrive with the 6 drones', `an attack can arrive with the one that flies: ${a.withOne?.text}`);
    t.desk.toggleWith();
    t.desk.aimAt(place, true);
    check(t.queue.length === 0 && t.desk.hud()!.armed!.aimed, 'a first touch only shows the place');
    t.desk.confirm();
    const sent = t.queue.find((c) => c.type === 'LAUNCH') as { withId?: number; count: number; sourceIds: number[] } | undefined;
    check(sent && sent.sourceIds.length > 0 && sent.withId === 7, `the second sends it, together with the drones: ${JSON.stringify(sent ?? t.refused.at(-1))}`);
    check(t.desk.armedCard === null, 'and the card is free again');
  }
}

// Silent for three minutes, a person loses the chair to a bot, is told so, and has it back with one key.
{
  const t = table(1, CHAIR_AIR);
  t.run(3_800);
  check(t.desk.hud()!.gone === 'Air and Missile Forces', `the screen says a bot has the chair: ${t.desk.hud()!.gone}`);
  t.desk.doNext();
  t.run(3);
  check(t.desk.chair === CHAIR_AIR && t.desk.hud()!.gone === null, `Z takes it back: ${t.refused.at(-1) ?? 'not refused'}`);
}

// What V rides along with: the strike just ordered from the moment the match has it, though a bot's arrives sooner, and none of a bot's while his own is under way.
{
  const t = table(0, CHAIR_AIR);
  t.run(1_200);
  let others = false;
  for (let i = 0; i < 1_500 && !others; i++) {
    t.run(1);
    others = t.desk.nextRide() !== null;
  }
  check(others, 'a strike of the bots can be ridden along with while he has none');
  const [target, plan] = targetsOf(t.crisis()).map(({ e }) => [e, planAttack(t.crisis(), 'drone', middleOf(e), 1)] as const).find(([, p]) => p) ?? [];
  if (target && plan) t.desk.run({ do: 'command', cmds: [{ type: 'LAUNCH', sourceIds: plan.sourceIds, weapon: 'drone', count: 1, target: middleOf(target), targetId: target.id }] });
  check(t.desk.strikeOrdered && t.desk.nextRide(true) === null, `an order on its way: ${t.refused.at(-1) ?? 'none'}`);
  let ready = false;
  let ridden = 0;
  for (let i = 0; i < 400; i++) {
    t.run(1);
    const ride = t.desk.nextRide(true);
    if (!ride) {
      if (ridden) break;
      continue;
    }
    ridden++;
    ready ||= ride.flights[0].phase === 'ready';
    check(ride.at.x === t.desk.nextRide()!.at.x && ride.flights.every((f) => f.kind === 'drone'), 'V takes a strike of the bots instead of his own');
    const row = t.desk.hud()!.outgoing.find((o) => o.watch);
    check(!row || row.what.includes('drone'), `Space takes a strike of the bots: ${row?.what} to ${row?.place}`);
  }
  check(ready && ridden > 40, `his strike can be ridden along with while it is made ready (${ridden} ticks)`);
}

// The Air Forces: an empty store is no reason to buy more while a full wave stands ready to go.
{
  const t = table(1, CHAIR_AIR);
  for (let i = 0; i < 60 && ready(t.crisis(), 'drone') < 12; i++) t.run(40);
  const c = t.crisis();
  const empty = { ...c, view: { ...c.view, stock: { ...c.view.stock, drone: 0 } } };
  check(ready(c, 'drone') >= 12, `a wave of drones is loaded: ${ready(c, 'drone')}`);
  check(!/^Buy .*drones/.test(nextStep(empty)?.text ?? ''), `with ${ready(c, 'drone')} drones ready the next step is: ${nextStep(empty)?.text}`);
}

// The end: a reason, both wills, and a number for each chair.
for (const won of [true, false]) {
  const t = table(0, CHAIR_NAVY);
  t.run(300);
  check(t.desk.hud()!.report === null, 'no report while it runs');
  const inner = (t.sim as unknown as { theatre: { s: { sides: { will: number; willLost: number[] }[] } } }).theatre.s;
  inner.sides[won ? 1 : 0].willLost[0] = 1_000;
  inner.sides[won ? 1 : 0].will = 0;
  t.run(2);
  const r = t.desk.hud()!.report;
  check(r?.won === won && r.reason.startsWith(won ? 'Iran has lost' : 'United States has lost'), `the reason: ${r?.reason}`);
  check(r?.sides[won ? 1 : 0].causes[0]?.percent === 100 && r.sides[won ? 1 : 0].will === 0, 'what the will was lost to');
  check(r?.chairs.length === 8 && r.chairs.every((c) => c.figure && c.fact) && r.chairs.filter((c) => c.you).length === 1, 'every chair has its number');
}

console.log(`crisis desk: ${passed} passed, ${failed} failed (${steps} next steps taken)`);
if (failed) process.exit(1);
