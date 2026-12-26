/**
 * The desk of World Crisis (docs/theatre-design.md, section 17), on the real Gulf: every chair of both sides has at most six cards
 * with a picture and a word for each; the lit next step is always an order the match takes and changes something; a card that is
 * armed fires at the place that was pressed (a first touch only shows it); the side's talk keeps its pace; and with the rules of
 * flights and operations in the view, the strip, the preview and the panels are filled.
 */
import { AIM_IDS, CHAIR_AIR, CHAIR_SPECIAL, CHAIR_DEFENCE, CHAIR_FINANCE, CHAIR_GROUND, CHAIR_NAVY, CHAIR_ORDER, CHAIR_PRESIDENT, FLIGHT_KINDS, NEWS_KINDS, WILL_CAUSES, getTheatre, matchConfigFor } from '@/config/theatre';
import { Simulation, type LocalCommand } from '@/engine';
import { LocalAIDriver } from '@/engine/ai/LocalAIDriver';
import { compareCommands, type GameCommand } from '@/shared/types';
import { hasCrisisIcon } from '@/app/components/icons/CrisisIcon';
import { gateCommand } from '../../roleGate';
import { CHAIR_DECKS, FIRST_PANEL, type PanelKind } from '../decks';
import { CrisisDesk } from '../desk';
import { LinePace, lineOf } from '../lines';
import { nextStep, targetsOf } from '../nextStep';
import { movedShares, panelOf } from '../panels';
import { crisisFor, middleOf } from '../view';
import { AIM_WORDS, CAUSE_WORDS, WHEEL_PHRASES } from '../words';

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
const PANELS: readonly PanelKind[] = ['states', 'money', 'bases', 'units', 'lanes', 'targets', 'stores', 'raids', 'aims', 'peace', 'cabinet'];
/** Words that have no place in this game. */
const BANNED = /\b(?:kill|killed|dead|death|nuclear|nuke|chemical|biological|terror\w*|martyr\w*|infidel\w*|civilian\w*)\b/i;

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

// The decks.
for (const chair of CHAIR_ORDER) {
  const deck = CHAIR_DECKS[chair];
  check(deck.length >= 3 && deck.length <= 6, `chair ${chair} has ${deck.length} cards`);
  check(new Set(deck.map((c) => c.id)).size === deck.length, `chair ${chair}: two cards have one name`);
  for (const c of deck) {
    check(hasCrisisIcon(c.picture), `no picture for ${c.picture}`);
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
      check(p.title.length > 0 && new Set(p.rows.map((r) => r.id)).size === p.rows.length, `${at}: the panel ${kind} has two rows with one name`);
    }
    let did = 0;
    let shown = 0;
    let last = '';
    let same = 0;
    for (let i = 0; i < 12; i++) {
      const s = nextStep(t.crisis());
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
      for (const text of [...hud.cards.map((c) => `${c.label} ${c.line}`), hud.next?.text ?? '', ...hud.lines.map((l) => l.text)]) check(!BANNED.test(text) && !/undefined|NaN|\[object/.test(text), `${at}: "${text}"`);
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
  const before = t.crisis().view.purses.slice();
  t.desk.doNext();
  t.run(2);
  const after = t.crisis().view.purses;
  check(after.some((p, i) => p >= before[i] + 100), 'the lit grant reaches a purse');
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

// The talk: a chair at most every 8 s, everybody at most every 2 s, and no line without words.
{
  const p = new LinePace();
  check(p.allow(16, 0, 20) && !p.allow(32, 39, 20) && p.allow(32, 40, 20) && !p.allow(16, 100, 20) && p.allow(16, 160, 20), 'the pace of the talk');
  const c = table(0, CHAIR_PRESIDENT).crisis();
  for (const kind of NEWS_KINDS)
    for (const chair of [0, CHAIR_NAVY]) {
      const l = lineOf(c, { kind, side: 0, tick: 1, chair, x: 300, y: 300, n: 2, id: kind === 'aim_known' || kind === 'aim_done' ? 'strait' : c.view.def.states[0].id } as never);
      if (l) check(/^[A-Z0-9].*[.]$/.test(l.text) && !BANNED.test(l.text) && !/undefined|null/.test(l.text), `the line for ${kind}: "${l.text}"`);
    }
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
  check(r?.sides[won ? 1 : 0].causes[0]?.points === 1_000 && r.sides[won ? 1 : 0].will === 0, 'what the will was lost to');
  check(r?.chairs.length === 8 && r.chairs.every((c) => c.figure && c.fact) && r.chairs.filter((c) => c.you).length === 1, 'every chair has its number');
}

console.log(`crisis desk: ${passed} passed, ${failed} failed (${steps} next steps taken)`);
if (failed) process.exit(1);
