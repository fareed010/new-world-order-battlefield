/**
 * One person's desk in a World Crisis: the chair on the screen, the armed card, the open panel, the side's talk, and the one object
 * the HUD draws from (docs/theatre-design.md, section 17). It reads the simulation and gives orders only through its host, the
 * GameController, like every other order.
 */
import { CHAIR_AIR, CHAIR_DEFENCE, CHAIR_FINANCE, CHAIR_GROUND, CHAIR_INTEL, CHAIR_NAVY, CHAIR_ORDER, CHAIR_PRESIDENT, CHAIR_SPECIAL, OPS, TIME_LIMIT_TICKS, WILL, WILL_START, aimTakenOf, chairIndex, firstOffered, type AimId, type AskId, type FlightKind, type NewsKind, type OpId } from '@/config/theatre';
import type { LocalCommand, Simulation } from '@/engine';
import type { FlightView } from '@/engine/theatre/view';
import { CHAIR_LINES, CHAIR_SHORT } from '@/lib/crisis';
import { answerTo } from './answers';
import { AskWatch } from './askWatch';
import { FundsMemory } from './funds';
import { Posts } from './posts';
import { berthFor, mending, yardOf } from './waits';
import { SteadyStep } from './steady';
import type { DroneTally } from '../droneDesk';
import { WillToll } from './toll';
import { MAP_MARKS, type MapMark, type PlayerId, type TilePos } from '@/shared/types';
import type { QuickId } from '@/shared/talk';
import { CHAIR_DECKS, FIRST_PANEL, cardOf, priceOf, type Act, type CrisisCard, type PanelKind } from './decks';
import { ANSWERS, LinePace, byWeight, lineOf, sentenceOf } from './lines';
import type { NextStep } from './nextStep';
import { panelOf, type Asking, type Panel, type Row } from './panels';
import { askNo, markNo, markable, plainMark, type Marked } from './askPlaces';
import { isMuted, toggleMuted } from '@/lib/muted';
import { crisisTip, reportOf, tallyKey, type CrisisReport } from './report';
import { planAttack } from './preview';
import { pressAnswer } from './pressAnswer';
import type { TheatreOrder } from '@/engine/theatre/Theatre';
import { placeOf, type StepPlace } from './stepPlace';
import { cabinetOf, chairTitle, countOf, crisisFor, distance, heldChairs, middleOf, money, nameOf, placeName, purseOf, ready, refusal, requestName, secondsOf, whoHolds, foeWords, withThe, type Crisis, chairOf, unitWords } from './view';
import { ASK_WORDS, aimWords } from './words';
import { aimNow } from './aimNow';
import { ATTACKS, HostWatch, StrikeWatch, type BestStrike, type Report } from './strikes';
import { MarchWatch, ScoutWatch } from './fieldReports';

/** Somebody is removed by a second press within this time. */
const REMOVE_AGAIN_MS = 6_000;
/** On the map of the theatre a finger covers more than a base: a tap this near takes the target, tiles. */
const TAP_TILES = 12;

export interface DeskHost {
  readonly sim: Simulation;
  readonly seatId: PlayerId;
  /** Sends one order; false when it was refused (the player has been told). */
  issue(cmd: LocalCommand): boolean;
  notice(text: string): void;
  refuse(text: string): void;
  /** Lets the player choose the ground for a building. */
  place(typeId: string): void;
  /** The tile the view stands on. */
  look(): TilePos;
  /** Shows a place, and selects what is there. */
  goTo(at: TilePos, ids?: readonly number[]): void;
  /** Puts the player into this unit. */
  ride?(id: number): void;
  /** FPV drones: the next click on an enemy sends one; what became of those of this nation. */
  drones?: { aim(): void; tally(): DroneTally };
  /** Asks the relay to take somebody out of the war. */
  remove(seatId: PlayerId): void;
  /** Somebody spoke, or somebody wants an answer. */
  cue(what: 'talk' | 'request'): void;
  /** There is room for a list beside the map: not on a phone. */
  listBeside?(): boolean;
}

export interface CardHud {
  id: string;
  label: string;
  /** The side's own weapon behind it, in few letters. */
  name: string | null;
  /** What it does otherwise than the other side's. */
  trait: string | null;
  picture: string;
  cost: string | null;
  line: string;
  off: boolean;
  armed: boolean;
  next: boolean;
}
export interface SealHud {
  chair: number;
  title: string;
  /** "Bot", "You" or the person's name. */
  who: string;
  bot: boolean;
  you: boolean;
  /** A request waits there. */
  asked: boolean;
}
export interface LineHud {
  id: number;
  /** Who speaks; null for the war itself. */
  who: string | null;
  chair: number;
  text: string;
  at: TilePos | null;
  /** A person's own words, or what a bot answers to them: the reports of the bots do not push it out. */
  kept: boolean;
  /** An enemy that was found there: a press takes aim at it. */
  foe?: number;
  bornMs: number;
}
/** A press on the map this near to the middle of a place means the place. */
const MARK_TILES = 3;
/** A yard keeps a ship until it has so much of its strength. */
const MENDED = 0.9;
/** The troops under way are looked after twice a second. */
const MARCH_LOOK_TICKS = 10;

/** Long enough to read, gone before the next step is decided. */
const ANSWER_MS = 4_000;

export interface CrisisHud {
  side: 0 | 1;
  countries: readonly [string, string];
  /** Own first: 0..1000. */
  will: readonly [number, number];
  /** `now`: what it waits for at this moment, short and in full. */
  aim: { name: string; short: string; how: string; share: number; /** Its line of now says all there is to say. */ counted: boolean; now: { met: boolean; short: string; full: string } } | null;
  foeAim: { name: string; short: string; share: number } | null;
  secondsLeft: number;
  /** The chair on the screen, and all the seat holds. */
  chair: number;
  title: string;
  held: number[];
  purse: string;
  treasury: string | null;
  cards: CardHud[];
  /** `wait`: nothing to order, only what the chair waits for. `look`: its list is not open yet. */
  next: { text: string; wait: boolean; look: boolean } | null;
  /** What the last press on the lit step did, for some seconds. */
  answer: string | null;
  /** What the armed card asks for and what its place would mean. */
  armed: { label: string; ask: string; lines: { text: string; bad?: boolean }[]; count: number | null; most: number; withOne: { text: string; on: boolean } | null; /** A place is chosen where the order can be given. */ aimed: boolean } | null;
  incoming: { id: number; what: string; place: string; seconds: number; at: TilePos }[];
  /** The own side's strikes in the air: his own that can be watched, then the next to arrive. `watch`: Space follows it down. */
  outgoing: { id: number; what: string; place: string; seconds: number; at: TilePos; watch: boolean }[];
  /** What became of the last own strikes, and what changed next door: the newest last, each for some seconds. */
  reports: { id: number; text: string; tone: Report['tone']; at: TilePos | null; /** What became of an own strike. */ ofStrike: boolean; /** What a press does beyond going there: "Aim", or "Ask Air" for a chair without weapons. */ aim: string | null; /** Something was lost there. */ loss: boolean }[];
  /** A war aim was reached. */
  banner: { id: number; title: string; text: string; good: boolean } | null;
  /** A bot sits in the chair this person was silent in for too long. */
  gone: string | null;
  /** The relay went on without him, because his page or line fell behind: he gets the chair back by himself once he keeps up. */
  behind: boolean;
  /** What others ask of the chairs this person holds. */
  asked: { id: number; text: string; at: TilePos | null; chair: number }[];
  seals: SealHud[];
  /** People in the cabinet; one of them may have several chairs. */
  people: number;
  panel: Panel | null;
  /** The place the open talk board marks, and which marks say nothing there. */
  mark: { name: string; off: readonly MapMark[] } | null;
  /** For eight seconds after taking a chair. */
  job: string | null;
  lines: LineHud[];
  /** performance.now() of this look. */
  nowMs: number;
  /** Once it is over. */
  report: CrisisReport | null;
}

/** An open list of what is urgent is put in order again this often. */
const SORT_TICKS = 40;
/** The bases a chair looks after, the first one first. */
export const HOMES: Readonly<Record<number, readonly string[]>> = {
  [CHAIR_PRESIDENT]: ['command_centre'],
  [CHAIR_DEFENCE]: ['command_centre'],
  [CHAIR_FINANCE]: ['oil_terminal', 'command_centre'],
  [CHAIR_GROUND]: ['army_base'],
  [CHAIR_NAVY]: ['fleet_anchorage', 'naval_base'],
  [CHAIR_AIR]: ['air_base', 'missile_garrison'],
  [CHAIR_SPECIAL]: ['army_base', 'air_base'],
  [CHAIR_INTEL]: ['early_radar', 'command_centre'],
};
const JOB_TICKS = 160;
const KEPT_LINES = 40;
/** An own strike this near its end can be watched. */
const WATCH_S = 9;
/** His own hypersonic missile is worth a longer look. */
const WATCH_HYPERSONIC_S = 20;

/** A strike that can be watched as it comes down. */
export interface Blow {
  at: TilePos;
  flights: readonly FlightView[];
}
/** How long the result of a strike and a reached aim stay on the screen. */
const REPORT_MS = 9_000;
const BANNER_MS = 7_000;
const REPORTS_SHOWN = 2;
/** Two results for one target within this time are one. */
const SAME_MS = 7_000;
const LOOK_TICKS = 20;
/** A bot answers after half a second. */
const REPLY_TICKS = 10;
/** What the holder of a chair is told of his own work. */
const OWN_NEWS: readonly NewsKind[] = ['op_done', 'op_failed'];

/** What a mark or a phrase asks, and of whom: the first of these chairs that is not the asker's own. */
const MEANS: Partial<Record<MapMark | QuickId, { ask: AskId; of: readonly number[] }>> = {
  attack: { ask: 'strike', of: [CHAIR_AIR, CHAIR_NAVY] },
  defend: { ask: 'cover', of: [CHAIR_DEFENCE, CHAIR_AIR, CHAIR_NAVY] },
  cover: { ask: 'cover', of: [CHAIR_AIR, CHAIR_DEFENCE, CHAIR_NAVY] },
  help: { ask: 'hold', of: [CHAIR_GROUND, CHAIR_NAVY] },
  look: { ask: 'scout', of: [CHAIR_INTEL] },
  enemy_here: { ask: 'scout', of: [CHAIR_INTEL] },
  land: { ask: 'land', of: [CHAIR_GROUND] },
  money: { ask: 'money', of: [CHAIR_FINANCE] },
};

export class CrisisDesk {
  chair: number;
  private armed: { id: string; count: number; withId: number | null } | null = null;
  /** Touch: the tile tapped once, shown before the second tap. */
  private tapped: TilePos | null = null;
  private pointer: TilePos | null = null;
  private panel: PanelKind | null = null;
  private roles: number;
  private jobUntil: number;
  private readonly lines: LineHud[] = [];
  private readonly pace = new LinePace();
  private readonly tally = new Map<string, { times: number; sum: number }>();
  private heardTick = -1;
  private lineId = 0;
  private shown: { key: string; at: Crisis } | null = null;

  constructor(private readonly host: DeskHost) {
    this.roles = this.seatRoles;
    this.chair = firstOffered(this.roles);
    this.jobUntil = JOB_TICKS;
  }

  private get seatRoles(): number {
    return this.host.sim.findSeat(this.host.seatId)?.roles ?? 0;
  }

  /** Worked out once for a tick, a chair and a place of the view. */
  now(): Crisis | null {
    const look = this.host.look();
    const { tick } = this.host.sim.state;
    const weapon = this.armedCard?.aim?.flight;
    const key = `${tick}/${this.chair}/${this.roles}/${look.x}/${look.y}/${weapon ?? ''}/${this.shipsFirst}`;
    if (this.shown?.key !== key) {
      const at = crisisFor(this.host.sim, this.host.seatId, this.chair, look);
      this.shown = at && { key, at: { ...at, weapon, posted: this.guards.held(at), funds: this.funds, shipsFirst: this.shipsFirst, drones: this.host.drones?.tally() } };
    }
    return this.shown?.at ?? null;
  }

  // --- pressing --------------------------------------------------------------------------------

  get armedCard(): CrisisCard | null {
    return (this.armed && cardOf(this.chair, this.armed.id)) || null;
  }

  press(id: string): void {
    const c = this.now();
    const card = cardOf(this.chair, id);
    if (!c || !card) return;
    if (this.armed?.id === id) {
      this.disarm();
      return;
    }
    this.run(card.press(c));
  }

  /** Keys 1-6. True when the key belongs to the deck. */
  pressSlot(n: number): boolean {
    const card = CHAIR_DECKS[this.chair]?.[n - 1];
    if (card) this.press(card.id);
    return n <= 6;
  }

  /** Z, or a press on the lit line. */
  doNext(): void {
    if (this.lost) return this.takeBack();
    const c = this.now();
    const s = c && this.steady.next(c);
    this.steady.done(c);
    if (s?.wait) this.host.notice(`Nothing to order this second. ${s.text}`);
    else if (c && s) {
      const text = pressAnswer(c, s.act);
      this.answer = this.run(s.act, text !== null) && text ? { text, bornMs: performance.now() } : null;
    }
    else this.host.notice('Nothing needs you this second: watch the front');
  }

  /** The list that belongs to what the chair waits for. */
  lookNext(): void {
    const c = this.now();
    const act = c && this.steady.next(c)?.act;
    if (act?.do === 'look' || (act?.do === 'panel' && act.panel !== this.panel)) this.run(act);
  }

  private readonly steady = new SteadyStep();
  private answer: { text: string; bornMs: number } | null = null;

  /** The chairs a bot took over while this person was silent. */
  private lost = 0;
  private get behind(): boolean {
    return this.host.sim.findSeat(this.host.seatId)?.active === false;
  }
  takeBack(): void {
    if (this.behind) return;
    for (const role of heldChairs(this.lost)) this.host.issue({ type: 'CLAIM_VACANT_ROLE', role });
  }

  /** The own strike to look at now, if it is soon enough to wait for: this person's, and one of the others' only while he has none in the air. */
  nextBlow(): Blow | null {
    const c = this.now();
    const s = c && this.strikes(c, true, 1)[0];
    if (!c || !s?.watch) return null;
    const { flights } = c.view;
    const { kind } = flights.find((f) => f.id === s.id)!;
    return { at: s.at, flights: flights.filter((f) => f.side === c.side && f.phase === 'out' && f.kind === kind && f.target.x === s.at.x && f.target.y === s.at.y) };
  }

  /**
   * An own strike to ride along with, however far it still has to go: the last this person sent, also while it is made ready, and one of
   * the others' only when he has none (never with `his`). `what`: "6 drones to Shiraz air base".
   */
  nextRide(his = false): (Blow & { what: string }) | null {
    const c = this.now();
    if (!c) return null;
    const own = c.view.flights.filter((f) => f.side === c.side && (f.phase === 'out' || f.phase === 'ready') && ATTACKS.includes(f.kind) && !this.targetGone(c, f));
    const sent = this.strikesOut.favourites.flatMap((s) => own.filter((f) => s.flights.has(f.id)))[0];
    const lead = sent ?? (his ? undefined : own.filter((f) => f.phase === 'out').sort((a, b) => a.legEnd - b.legEnd || a.id - b.id)[0]);
    if (!lead) return null;
    const flights = own.filter((f) => (f.phase === lead.phase || sent) && f.kind === lead.kind && f.target.x === lead.target.x && f.target.y === lead.target.y);
    return { at: lead.target, flights, what: `${countOf(c, flights.reduce((n, f) => n + f.count, 0), lead.kind)} to ${this.goalOf(c, lead)}` };
  }

  /** An attack he has just ordered that the match has not taken up yet. */
  get strikeOrdered(): boolean {
    return this.strikesOut.ordered;
  }

  /** Everything known to be in the air. */
  get flights(): readonly FlightView[] {
    return this.now()?.view.flights ?? [];
  }

  private removing: { seatId: PlayerId; at: number } | null = null;
  /** `answered`: whoever pressed says himself what it did. */
  run(act: Act, answered = false): boolean {
    switch (act.do) {
      case 'why':
        this.host.refuse(act.text);
        return false;
      case 'panel':
        this.setPanel(act.panel);
        this.disarm();
        return true;
      case 'ask':
        this.disarm();
        this.asking = { chair: act.chair, ask: act.ask };
        this.panel = 'ask';
        return true;
      case 'place':
        this.disarm();
        this.host.place(act.typeId);
        return true;
      case 'mute':
        toggleMuted(act.name, act.seatId);
        return true;
      case 'remove': {
        const sure = this.removing?.seatId === act.seatId && performance.now() - this.removing.at < REMOVE_AGAIN_MS;
        this.removing = sure ? null : { seatId: act.seatId, at: performance.now() };
        if (sure) this.host.remove(act.seatId);
        this.host.notice(sure ? `Asked to remove ${act.name}` : `Press Remove again to ask that ${act.name} leaves this war`);
        return true;
      }
      case 'look':
        this.host.goTo(act.at, act.ids);
        return true;
      case 'ride':
        this.setPanel(null);
        this.disarm();
        this.host.ride?.(act.id);
        return true;
      case 'drones':
        this.setPanel(null);
        this.disarm();
        this.host.drones?.aim();
        return true;
      case 'ships_first':
        return this.putFirst(act.on);
      case 'arm':
        this.armed = { id: act.card, count: this.firstCount(act.card), withId: null };
        this.tapped = act.at ?? null;
        if (!act.at) this.showTargets();
        return true;
      case 'command': {
        const c = this.now();
        const sent = act.cmds.every((cmd) => {
          // The match would drop it without a word.
          const no = c && refusal(c, cmd as TheatreOrder);
          if (no) {
            this.host.refuse(no);
            return false;
          }
          if (!this.host.issue(cmd)) return false;
          if (c) this.strikesOut.order(c, cmd);
          if (c) this.scouts.order(c, cmd);
          if (c) this.guards.order(c, cmd);
          if (c) this.funds.order(c, cmd);
          if (cmd.type === 'BUILD_UNIT' && this.chair === CHAIR_NAVY) this.shipsFirst = false;
          const march = c && this.marches.order(c, cmd);
          if (march && !answered) this.host.notice(march);
          if (c && cmd.type === 'ASK_CHAIR') this.asksOut.sent(c, cmd);
          return true;
        });
        if (sent && act.said && !answered) this.host.notice(act.said);
        return sent;
      }
    }
  }

  private readonly guards = new Posts();
  private readonly funds = new FundsMemory();
  private shipsFirst = false;
  /** Ships that are not mended cost nothing: they leave the yard until the new one is paid, or come back in. */
  private putFirst(on: boolean): boolean {
    const c = this.now();
    if (!c || on === this.shipsFirst) return false;
    const { units } = mending(c, CHAIR_NAVY);
    const berth = on ? berthFor(c, units) : null;
    this.shipsFirst = on;
    if (on && units.length && berth) return this.run({ do: 'command', cmds: [{ type: 'MOVE', unitIds: units.map((e) => e.id), target: berth }], said: `${units.length} damaged ${units.length === 1 ? 'ship waits' : 'ships wait'} outside: the money goes to the new ship` });
    const hurt = on ? [] : c.own.filter((e) => e.naval && e.kind === 'unit' && e.order === 'idle' && !e.repairing && e.hp < e.maxHp * MENDED);
    const yard = hurt[0] && yardOf(c, hurt[0]);
    if (yard) return this.run({ do: 'command', cmds: [{ type: 'MOVE', unitIds: hurt.map((e) => e.id), target: middleOf(yard) }], said: `${hurt.length} damaged ${hurt.length === 1 ? 'ship goes' : 'ships go'} in for repair` });
    this.host.notice(on ? 'New ships are paid first' : 'Damaged ships are mended first');
    return true;
  }

  private firstCount(id: string): number {
    const kind = cardOf(this.chair, id)?.aim?.flight;
    return kind === 'drone' ? 6 : kind === 'recon_drone' ? 1 : 2;
  }

  /** One more or fewer in the armed attack. */
  addCount(by: number): void {
    if (this.armed) this.armed = { ...this.armed, count: Math.max(1, Math.min(24, this.armed.count + by)) };
  }

  /** "Arrive with the drones": on or off. */
  toggleWith(): void {
    const c = this.now();
    if (!this.armed || !c) return;
    const one = this.companion(c);
    this.armed = { ...this.armed, withId: this.armed.withId === null && one ? one.id : null };
  }

  disarm(): boolean {
    const was = this.armed !== null;
    this.armed = null;
    this.tapped = null;
    if (this.covered) this.panel = this.covered.panel;
    this.covered = null;
    return was;
  }

  /** The list that was open before a weapon brought its targets: it comes back unless he opened or closed one himself. */
  private covered: { panel: PanelKind | null } | null = null;
  private showTargets(): void {
    const kind = this.armedCard?.aim?.flight;
    if (!kind || !ATTACKS.includes(kind) || !this.host.listBeside?.()) return;
    this.covered ??= { panel: this.panel };
    this.panel = 'targets';
  }

  /** The place under the mouse, for the line above the deck. */
  hover(at: TilePos | null): void {
    this.pointer = at;
  }

  /** The armed order as it would be given for a place, or null where the match would not take it. */
  private orderFor(c: Crisis, at: TilePos): Act | null {
    const act = this.armed && this.armedCard?.aim?.fire(c, at, this.armed.count, this.armed.withId);
    return act && act.do !== 'why' ? act : null;
  }
  /** What a finger meant: the place itself where the order can be given, else the nearest target beside it. */
  private meant(c: Crisis, at: TilePos, reach: number): TilePos {
    if (this.orderFor(c, at)) return at;
    const near = c.foes.map(middleOf).filter((p) => distance(p, at) <= Math.max(TAP_TILES, reach)).sort((a, b) => distance(a, at) - distance(b, at));
    return near.find((p) => this.orderFor(c, p)) ?? at;
  }

  /** A click on the battlefield while a card is armed. A first touch only shows what it would mean; `reach`: how many tiles a finger covers there. True when it was for the desk. */
  aimAt(at: TilePos, touch: boolean, reach = 0): boolean {
    const card = this.armedCard;
    const c = this.now();
    if (!this.armed || !card?.aim || !c) return false;
    if (touch) {
      const place = this.meant(c, at, reach);
      if (!this.tapped || Math.max(Math.abs(this.tapped.x - place.x), Math.abs(this.tapped.y - place.y)) > 3) {
        this.tapped = place;
        return true;
      }
    }
    const to = touch && this.tapped ? this.tapped : at;
    if (this.run(card.aim.fire(c, to, this.armed.count, this.armed.withId))) this.disarm();
    return true;
  }

  /** The button that confirms a tapped place. */
  confirm(): void {
    if (this.tapped) this.aimAt(this.tapped, true);
  }

  /** Whose places are listed while the panel 'ask' is open. */
  private asking: Asking | null = null;
  setPanel(kind: PanelKind | null): void {
    this.covered = null;
    this.panel = this.panel === kind ? null : kind;
  }
  get openPanel(): PanelKind | null {
    return this.panel;
  }

  /** The row under the pointer: its mark on the map is lit as long as that list shows it. */
  private lit: { row: Row; panel: PanelKind | null; chair: number } | null = null;
  light(row: Row | null): void {
    this.lit = row && { row, panel: this.panel, chair: this.chair };
  }
  get litPlace(): TilePos | null {
    const { lit } = this;
    return (lit && this.panel && lit.panel === this.panel && lit.chair === this.chair && this.rows.ids.includes(lit.row.id) && lit.row.at) || null;
  }
  /** Where the step on the screen happens, as of the last look of the HUD. */
  private stepAt: { place: StepPlace | null; chair: number } | null = null;
  /** The ring of the lit step. It makes way for the row under the pointer and for a card that waits for its own place. */
  get nextPlace(): StepPlace | null {
    if (this.marked) return { at: this.marked.at, name: this.marked.name, from: [] };
    return this.armed || this.litPlace || this.stepAt?.chair !== this.chair ? null : this.stepAt.place;
  }
  /** A press on a row: with a weapon armed it is the target, else the view goes there. */
  pressRow(at: TilePos | undefined, ids: readonly number[] | undefined, touch: boolean): void {
    if (!at) return;
    // On a phone the list lies over the place it leads to.
    if (touch) this.panel = null;
    if (this.armed) this.aimAt(at, touch);
    else this.host.goTo(at, ids);
  }

  /** Where this chair's work is: its view starts there, and H goes back. */
  home(): TilePos | null {
    const c = this.now();
    if (!c) return null;
    const bases = c.own.filter((e) => e.kind === 'structure');
    for (const typeId of HOMES[this.chair] ?? []) {
      const e = bases.find((b) => b.typeId === typeId);
      if (e) return middleOf(e);
    }
    return bases[0] ? middleOf(bases[0]) : null;
  }

  setChair(chair: number): void {
    if ((this.roles & chair) === 0 || chair === this.chair) return;
    this.sit(chair);
  }

  private sit(chair: number): void {
    this.disarm();
    const { panel } = this;
    this.chair = chair;
    this.shown = null;
    this.jobUntil = this.host.sim.state.tick + JOB_TICKS;
    // The cabinet and the will are those of the whole side.
    this.panel = panel && chair ? (panel === 'cabinet' || panel === 'ask' || panel === 'will' ? panel : FIRST_PANEL[chair]) : null;
  }

  // --- talk ------------------------------------------------------------------------------------

  /** The place the words and marks of the open talk board go to. */
  private marked: Marked | null = null;
  /**
   * Chooses that place: the one with a name that is nearest to where he points. `far`: how far a place on the screen is from there, more where it
   * is not seen beside the board. With `only` ground that is further from every name keeps its own place.
   */
  mark(at: TilePos | null, far: (p: TilePos) => number = () => 0, only = Infinity): TilePos | null {
    const c = at && this.now();
    if (!at || !c) return (this.marked = null);
    let best: { m: Marked; d: number } | null = null;
    for (const m of markable(c)) {
      const d = far(m.at);
      // Whoever presses on a building means the building, however large it looks.
      if ((d <= only || distance(m.at, at) <= MARK_TILES) && (!best || d < best.d)) best = { m, d };
    }
    this.marked = best?.m ?? plainMark(c, at);
    return this.marked.at;
  }
  /** Why that mark says nothing at the marked place, or null. */
  markRefusal(mark: MapMark): string | null {
    return this.marked && markNo(mark, this.marked);
  }


  /** The request a mark or a phrase stands for, sent to the chair it fits. Bots act on it, people see it on a card; to what is no request a bot says how it stands. */
  askFor(what: MapMark | QuickId, at: TilePos): void {
    const means = MEANS[what];
    const c = this.now();
    const answer = c && answerTo(c, what);
    if (answer && 'panel' in answer) this.panel = answer.panel;
    else if (answer) this.replies.push({ ...answer, tick: c.view.tick + REPLY_TICKS });
    if (!means || !c) return;
    const others = means.of.filter((o) => (this.roles & o) === 0);
    const no = (o: number) => c.sim.askRefusal(c.seatId, { chair: o, ask: means.ask });
    // Whoever can do something about it now goes before whoever could only say no.
    const chair = others.find((o) => no(o) === null && (means.ask === 'money' || askNo(c, o, means.ask, at) === null)) ?? others.find((o) => no(o) === null);
    // What cannot be asked now is answered with the reason.
    if (!chair && others.length && chairOf(c.view, others[0])?.bot) this.replies.push({ chair: others[0], text: `${no(others[0])}.`, tick: c.view.tick + REPLY_TICKS });
    if (chair && this.host.issue({ type: 'ASK_CHAIR', chair, ask: means.ask, target: at })) this.asksOut.sent(c, { chair, ask: means.ask, target: at });
  }

  /** What bots answer in a moment: behind the words that were said, which may still be on their way through the relay. */
  private replies: { chair: number; text: string; tick: number }[] = [];
  private reply(tick: number): void {
    for (const r of this.replies) if (r.tick <= tick) this.tell({ who: `${CHAIR_SHORT[r.chair]} (bot)`, chair: r.chair, text: r.text, at: null, kept: true });
    this.replies = this.replies.filter((r) => r.tick > tick);
  }

  /** A line of the side's talk that nobody sent over the network. */
  tell(line: Omit<LineHud, 'id' | 'bornMs'>): void {
    this.lines.push({ ...line, id: ++this.lineId, bornMs: performance.now() });
    if (this.lines.length > KEPT_LINES) this.lines.shift();
    this.host.cue('talk');
  }

  // --- a tick ----------------------------------------------------------------------------------

  /** After every simulated tick; `quiet` while history is replayed: nothing is said about it. */
  afterStep(quiet: boolean, hz: number): void {
    const { sim } = this.host;
    const { tick } = sim.state;
    const roles = this.seatRoles;
    if (roles !== this.roles) {
      const gained = roles & ~this.roles;
      this.lost = roles ? 0 : this.roles;
      this.roles = roles;
      if (gained) {
        // Taken from the cabinet: that is done with, and the next press of its key opens it again.
        if (this.panel === 'cabinet') this.panel = null;
        this.sit(heldChairs(gained)[0]);
      }
      else if ((roles & this.chair) === 0) this.sit(firstOffered(roles));
    }
    if (this.replies.length) this.reply(tick);
    const news = sim.getTheatreNews(this.heardTick);
    const watched = this.strikesOut.busy || this.scouts.busy || (this.marches.busy && tick % MARCH_LOOK_TICKS === 0) || this.hosts.waiting || news.length > 0 ? this.now() : null;
    const reports = watched ? [...this.strikesOut.step(watched, news), ...this.hosts.step(watched, news), ...this.scouts.step(watched), ...this.marches.step(watched)] : [];
    if (!quiet) for (const r of reports) this.report(r);
    this.look(news, tick, quiet);
    if (!news.length) return;
    if (!quiet) this.ring();
    this.heardTick = news[news.length - 1].tick;
    for (const n of news) {
      if (n.side !== this.host.sim.findSeat(this.host.seatId)?.nationIndex) continue;
      for (const key of new Set([tallyKey(n.chair, n.kind), tallyKey(n.chair, n.kind, n.id)])) {
        const t = this.tally.get(key) ?? { times: 0, sum: 0 };
        this.tally.set(key, { times: t.times + 1, sum: t.sum + (n.n ?? 1) });
      }
    }
    if (quiet) return;
    const c = this.now();
    if (!c) return;
    for (const n of byWeight(news)) {
      if (n.side !== c.side && n.side !== -1) continue;
      if (n.kind === 'aim_done') this.celebrate(c, n.id as AimId, n.n === c.side);
      if (OWN_NEWS.includes(n.kind) && (this.roles & OPS[n.id as OpId].chair) !== 0) this.report({ text: sentenceOf(c, n, this.soughtBy(n))!.replace(/\.$/, ''), tone: n.kind === 'op_done' ? 'ok' : 'err', at: n.x === undefined || n.y === undefined ? null : { x: n.x, y: n.y } });
      const line = lineOf(c, n, this.soughtBy(n));
      if (line && this.pace.allow(line.chair, tick, hz, n.kind)) this.tell({ ...line, who: line.chair ? `${CHAIR_SHORT[line.chair]} (bot)` : null, kept: ANSWERS.includes(n.kind) });
    }
  }

  /** What each operation under way goes for, or whom it is about: its news only knows the place. */
  private readonly sought = new Map<string, string>();
  private soughtBy(n: { id?: string; x?: number; y?: number }): string | null {
    return this.sought.get(`${n.id}/${n.x}/${n.y}`) ?? null;
  }
  private seek(c: Crisis): void {
    for (const o of c.view.ops) {
      const foe = o.targetId === null ? undefined : c.foes.find((e) => e.id === o.targetId);
      // A call goes out from home: its place says nothing of the neighbour.
      const state = o.op === 'call' ? c.view.def.states.find((s) => s.id === o.stateId) : undefined;
      const what = state ? withThe(state.name) : foe && foeWords(c, foe);
      if (what) this.sought.set(`${o.op}/${o.target.x}/${o.target.y}`, what);
    }
  }

  private readonly strikesOut = new StrikeWatch();
  private readonly scouts = new ScoutWatch();
  private readonly marches = new MarchWatch();
  private readonly hosts = new HostWatch();
  private readonly reports: (Report & { id: number; bornMs: number })[] = [];
  private banner: (NonNullable<CrisisHud['banner']> & { bornMs: number }) | null = null;

  private readonly toll = new WillToll();
  private readonly asksOut = new AskWatch();
  /** Once a second: what the side lost its will by, what became of requests, and who sits where. */
  private look(news: Parameters<WillToll['hear']>[0], tick: number, quiet: boolean): void {
    this.toll.hear(news);
    if (tick % LOOK_TICKS !== 0) return;
    for (const s of this.host.sim.state.seats) if (s.kind === 'human' && s.active && s.roles) this.posts.set(s.id, s.roles);
    const c = this.now();
    if (!c) return;
    this.seek(c);
    const losses = this.toll.step(c);
    const answers = this.asksOut.busy ? this.asksOut.step(c) : [];
    if (quiet) return;
    for (const r of answers) this.report(r);
    for (const l of losses) {
      this.report({ text: `${l.what}: ${l.price}`, tone: 'err', at: l.at, loss: true, ...(l.row < 0 ? {} : { about: `loss/${l.row}` }) });
    }
  }

  /** The country somebody plays for. */
  countryOf(seatId: PlayerId): string | null {
    const seat = this.host.sim.findSeat(seatId);
    return (seat && this.host.sim.state.players[seat.nationIndex]?.countryId) ?? null;
  }

  /** The chairs each person had last. */
  private readonly posts = new Map<PlayerId, number>();
  /** Which chair somebody had who is out of contact, "President of Iran", and whether he is an enemy. */
  postOf(seatId: PlayerId): { post: string; foe: boolean } | null {
    const seat = this.host.sim.findSeat(seatId);
    const nation = seat && this.host.sim.state.players[seat.nationIndex];
    const chair = heldChairs(this.posts.get(seatId) ?? 0)[0];
    if (!seat || !nation || !chair) return null;
    return { post: `${chairTitle(chair)} of ${withThe(nation.name)}`, foe: seat.nationIndex !== this.host.sim.findSeat(this.host.seatId)?.nationIndex };
  }

  /** Something the side has found: the view goes there, and a weapon of this chair that reaches it takes aim. */
  aimFound(at: TilePos, foe: number): void {
    const c = this.now();
    if (!c) return;
    const now = c.foes.find((e) => e.id === foe);
    const to = now ? middleOf(now) : at;
    this.host.goTo(to, [foe]);
    if (!now) return this.host.notice('It is gone from there by now');
    const card = CHAIR_DECKS[this.chair]?.find((q) => q.aim?.flight && ATTACKS.includes(q.aim.flight) && ready(c, q.aim.flight) > 0 && planAttack(c, q.aim.flight, to, 1));
    if (card) this.run({ do: 'arm', card: card.id, at: to });
  }

  private report(r: Report): void {
    const old = r.about ? this.reports.findIndex((q) => q.about === r.about && (r.loss || performance.now() - q.bornMs < SAME_MS)) : -1;
    // A row of losses that grows stays the same row.
    let id = ++this.lineId;
    if (old >= 0) {
      // The rest of the same blow: a target that is gone was not missed.
      const [was] = this.reports.splice(old, 1);
      if (r.loss) id = was.id;
      if (was.tone === 'ok' && r.tone !== 'ok') r = { ...r, text: was.text, tone: was.tone };
    }
    this.reports.push({ ...r, id, bornMs: performance.now() });
    if (this.reports.length > REPORTS_SHOWN) this.reports.shift();
  }

  /** A reached aim decides wars: it has the middle of the screen for a moment. */
  private celebrate(c: Crisis, aim: AimId, ours: boolean): void {
    const [taken, won] = [Math.round(aimTakenOf(c.view.def.sides[ours ? 1 - c.side : c.side]) / 10), Math.round(WILL.aimReached / 10)];
    const they = c.sim.state.players[1 - c.side]?.name ?? 'The enemy';
    this.banner = {
      id: ++this.lineId,
      title: `${ours ? 'We' : they} ${aimWords(c.view.def.sides[ours ? c.side : 1 - c.side], aim).done(ours ? 'their' : 'our')}`,
      text: ours ? `Their will -${taken}%, our will +${won}%` : `Our will -${taken}%, their will +${won}%`,
      good: ours,
      bornMs: performance.now(),
    };
  }

  /** What others ask of the chairs this person holds; nothing of somebody he has muted, whose marks and phrases become requests too. */
  private asks(requests: Crisis['view']['requests']): Crisis['view']['requests'][number][] {
    return requests.filter((r) => {
      const from = this.host.sim.state.seats[r.fromSeat];
      return (this.roles & r.chair) !== 0 && from?.id !== this.host.seatId && !(from && isMuted(from.name, from.id));
    });
  }

  /** A request to one of the own chairs that was not there before. */
  private ring(): void {
    const asked = this.asks(this.now()?.view.requests ?? []).filter((r) => r.id > this.rung);
    if (!asked.length) return;
    this.rung = Math.max(...asked.map((r) => r.id));
    this.host.cue('request');
  }
  private rung = -1;

  // --- what the HUD draws ----------------------------------------------------------------------

  private companion(c: Crisis): FlightView | null {
    return c.view.flights.filter((f) => f.side === c.side && (f.phase === 'ready' || f.phase === 'out') && ATTACKS.includes(f.kind)).sort((a, b) => b.legEnd - a.legEnd)[0] ?? null;
  }

  private armedHud(c: Crisis): CrisisHud['armed'] {
    const card = this.armedCard;
    if (!this.armed || !card?.aim) return null;
    const at = this.tapped ?? this.pointer;
    const { flight } = card.aim;
    const plan = flight && at ? planAttack(c, flight, at, this.armed.count) : null;
    const other = flight && ATTACKS.includes(flight) ? this.companion(c) : null;
    const aimed = this.tapped !== null && this.orderFor(c, this.tapped) !== null;
    const lines = at ? card.aim.about(c, at, this.armed.count, this.armed.withId) : [];
    return {
      label: flight ? countOf(c, plan?.count ?? this.armed.count, flight) : card.label,
      ask: card.aim.ask,
      // A finger has chosen this place, a mouse only rests there: only the first can be a mistake.
      lines: this.tapped && !aimed ? lines.map((l) => ({ ...l, bad: true })) : lines,
      count: flight ? (plan?.count ?? this.armed.count) : null,
      most: plan?.most ?? 24,
      withOne: other ? { text: `Arrive with the ${countOf(c, other.count, other.kind)}`, on: this.armed.withId === other.id } : null,
      aimed,
    };
  }

  /** Names of targets, kept from the launch on: what is destroyed or lost from sight keeps the name the strike was sent with. */
  private readonly goals = new Map<number, string>();
  /** What a flight goes to: "Shiraz air base", "their submarine off Chabahar", "our destroyer". */
  private goalOf(c: Crisis, f: FlightView): string {
    if (f.targetId === null) return withThe(placeName(c, f.target));
    const foe = c.foes.find((e) => e.id === f.targetId);
    if (foe) this.goals.set(foe.id, foeWords(c, foe));
    const own = foe ? undefined : c.own.find((e) => e.id === f.targetId);
    if (own) return own.kind === 'unit' ? `our ${unitWords(c, own)}` : withThe(nameOf(c, own));
    return this.goals.get(f.targetId) ?? withThe(placeName(c, f.target));
  }

  /** An own flight whose target was destroyed or lost before it came: it falls on empty ground or water, and there is nothing to watch. */
  private targetGone(c: Crisis, f: FlightView): boolean {
    return f.side === c.side && f.targetId !== null && !c.foes.some((e) => e.id === f.targetId) && !c.own.some((e) => e.id === f.targetId);
  }

  private strikes(c: Crisis, own: boolean, most: number): CrisisHud['outgoing'] {
    const { tick } = c.view;
    const groups = new Map<string, { id: number; ids: number[]; kind: FlightKind; count: number; end: number; at: TilePos; goal: string }>();
    for (const f of c.view.flights) {
      if (own !== (f.side === c.side) || f.phase !== 'out' || !ATTACKS.includes(f.kind) || this.targetGone(c, f)) continue;
      const key = `${f.kind}/${f.target.x}/${f.target.y}`;
      const g = groups.get(key);
      if (g) {
        g.count += f.count;
        g.ids.push(f.id);
        g.end = Math.min(g.end, f.legEnd);
      } else groups.set(key, { id: f.id, ids: [f.id], kind: f.kind, count: f.count, end: f.legEnd, at: f.target, goal: this.goalOf(c, f) });
    }
    const mine = own ? this.strikesOut.favourites : [];
    const soon = (g: { kind: FlightKind; end: number }, his: boolean) => secondsOf(g.end - tick) <= (his && g.kind === 'hypersonic' ? WATCH_HYPERSONIC_S : WATCH_S);
    const his = (g: { kind: FlightKind; ids: number[] }) => mine.some((s) => g.ids.some((id) => s.flights.has(id)));
    const list = [...groups.values()].sort((a, b) => a.end - b.end);
    // His own goes before the rest as soon as it can be watched.
    const first = mine.map((s) => list.find((g) => soon(g, true) && g.ids.some((id) => s.flights.has(id)))).find((g) => g) ?? list[0];
    return (first ? [first, ...list.filter((g) => g !== first)] : [])
      .slice(0, most)
      .map((g, i) => ({ watch: own && i === 0 && soon(g, his(g)) && (!mine.length || his(g)), id: g.id, what: countOf(c, g.count, g.kind, own ? c.side : 1 - c.side), place: g.goal, seconds: secondsOf(g.end - tick), at: g.at }));
  }

  /** Strikes and marches under way: two lines, one of them for the troops while there are any. */
  private outgoing(c: Crisis): CrisisHud['outgoing'] {
    const marches = this.marches.lines(c).slice(-1).map(({ id, what, place, seconds, at }) => ({ id, what, place, seconds, at, watch: false }));
    return [...this.strikes(c, true, 2 - marches.length), ...marches];
  }
  /** The ways of the troops this person sent, for the map. */
  get routes(): readonly { from: TilePos; to: TilePos }[] {
    const c = this.marches.busy ? this.now() : null;
    return c ? this.marches.lines(c).map(({ at, to }) => ({ from: at, to })) : [];
  }

  private weaponCard(c: Crisis) {
    return CHAIR_DECKS[this.chair]?.find((q) => q.aim?.flight && ATTACKS.includes(q.aim.flight) && q.off(c) === null) ?? null;
  }
  private asksAir(c: Crisis, at: TilePos | null): boolean {
    return at !== null && (this.roles & CHAIR_AIR) === 0 && c.sim.askRefusal(c.seatId, { chair: CHAIR_AIR, ask: 'strike' }) === null;
  }
  /** A press on what a scout found: it is the target of the first weapon that is ready, or Air is asked to strike it. */
  aimReport(id: number): void {
    const at = this.reports.find((r) => r.id === id && r.target)?.at;
    const c = this.now();
    if (!at || !c) return;
    this.host.goTo(at);
    const card = this.weaponCard(c);
    if (card) this.run({ do: 'arm', card: card.id, at });
    else if (this.asksAir(c, at)) this.run({ do: 'command', cmds: [{ type: 'ASK_CHAIR', chair: CHAIR_AIR, ask: 'strike', target: at }], said: `Asked Air to strike ${withThe(placeName(c, at))}` });
  }

  /** The order of the open list, kept while it is open: a row never moves away under the pointer. Only a list of what is urgent is put in order again, now and then, while nobody points at it. */
  private rows: { key: string; ids: string[]; sinceTick: number } = { key: '', ids: [], sinceTick: 0 };
  private inOrder(p: Panel, tick: number): Panel {
    const key = `${p.kind}/${this.chair}/${this.armed?.id ?? ''}/${this.asking?.chair}/${this.asking?.ask}`;
    const anew = this.rows.key !== key || (p.urgent === true && !this.lit && tick - this.rows.sinceTick >= SORT_TICKS);
    const known = anew ? [] : this.rows.ids.filter((id) => p.rows.some((r) => r.id === id));
    const ids = [...known, ...p.rows.map((r) => r.id).filter((id) => !known.includes(id))];
    this.rows = { key, ids, sinceTick: anew ? tick : this.rows.sinceTick };
    return { ...p, rows: ids.map((id) => p.rows.find((r) => r.id === id)!) };
  }

  hud(): CrisisHud | null {
    const c = this.now();
    if (!c) return null;
    const { view } = c;
    const next: NextStep | null = this.steady.next(c);
    this.stepAt = { place: placeOf(c, next), chair: this.chair };
    const now = performance.now();
    const { aim, foeAim } = view;
    const words = aim && aimWords(view.def.sides[c.side], aim.id);
    if (!this.panel) this.rows = { key: '', ids: [], sinceTick: 0 };
    const panel = this.panel && this.inOrder(panelOf(c, this.panel, this.toll.worst, this.asking), c.view.tick);
    // A row that went from under the pointer never says that the pointer left it.
    if (!this.litPlace) this.lit = null;
    return {
      side: c.side,
      countries: [view.def.sides[c.side].countryId, view.def.sides[1 - c.side].countryId],
      will: [view.will[c.side], view.will[1 - c.side]],
      aim: aim && words ? { name: words.name, short: words.short, how: words.how, share: aim.progress / 100, counted: aim.id === 'disarm', now: aimNow(c, aim.id) } : null,
      foeAim: foeAim ? { name: aimWords(view.def.sides[1 - c.side], foeAim.id).name, short: aimWords(view.def.sides[1 - c.side], foeAim.id).short, share: foeAim.progress / 100 } : null,
      secondsLeft: secondsOf(TIME_LIMIT_TICKS - view.tick),
      chair: this.chair,
      title: chairTitle(this.chair),
      held: heldChairs(this.roles),
      purse: money(purseOf(c, this.chair)),
      treasury: this.chair === CHAIR_FINANCE ? null : money(view.treasury),
      cards: (CHAIR_DECKS[this.chair] ?? []).map((card) => {
        const price = priceOf(c, card);
        const own = card.own?.(c) ?? null;
        return { id: card.id, label: card.label, name: own?.short ?? null, trait: own?.trait ?? null, picture: own?.icon ?? card.picture, cost: price === null ? null : money(price), line: card.line(c), off: card.off(c) !== null, armed: this.armed?.id === card.id, next: next?.card === card.id };
      }),
      next: next && { text: next.text, wait: next.wait === true, look: next.wait === true && (next.act.do === 'look' || (next.act.do === 'panel' && next.act.panel !== this.panel)) },
      answer: this.answer && now - this.answer.bornMs < ANSWER_MS ? this.answer.text : null,
      armed: this.armedHud(c),
      incoming: this.strikes(c, false, 3),
      outgoing: this.outgoing(c),
      reports: this.reports.filter((r) => now - r.bornMs < REPORT_MS).map(({ id, text, tone, at, about, target, loss }) => ({ id, text, tone, at, loss: loss === true, ofStrike: about !== undefined && !loss && !about.startsWith('march'), aim: target ? (this.weaponCard(c) ? 'Aim' : this.asksAir(c, at) ? 'Ask Air' : null) : null })),
      banner: this.banner && now - this.banner.bornMs < BANNER_MS ? this.banner : null,
      gone: this.chair || !this.lost ? null : heldChairs(this.lost).map(chairTitle).join(', '),
      behind: this.behind,
      asked: this.asks(view.requests).map((r) => {
          const from = c.sim.state.seats[r.fromSeat];
          const by = r.forChair ? whoHolds(view, r.forChair) : (from?.name ?? 'Somebody');
          return { id: r.id, chair: r.chair, text: `${by} ${ASK_WORDS[r.ask].ask}${r.ask === 'money' ? '' : ` ${requestName(c, r.ask, r.target) ?? placeName(c, r.target)}`}`, at: r.ask === 'money' ? null : r.target };
        }),
      people: cabinetOf(view).people,
      seals: CHAIR_ORDER.map((chair) => {
        const q = view.chairs.find((o) => o.chair === chair);
        const you = (this.roles & chair) !== 0;
        return { chair, title: chairTitle(chair), who: you ? 'You' : q && !q.bot ? q.name : 'Bot', bot: !you && (!q || q.bot), you, asked: view.requests.some((r) => r.chair === chair) };
      }),
      panel,
      mark: this.marked && { name: withThe(this.marked.name), off: MAP_MARKS.filter((m) => this.markRefusal(m) !== null) },
      job: view.tick < this.jobUntil && chairIndex(this.chair) >= 0 ? CHAIR_LINES[this.chair].first : null,
      lines: this.lines.slice(-12),
      nowMs: now,
      report: reportOf(c, this.tally),
    };
  }

  /** How the war stood when this person left it, with a tip for the next one. */
  leftReport(): { report: CrisisReport; tip: string } | null {
    const c = this.now();
    const report = c && reportOf(c, this.tally, true);
    return c && report && { report, tip: crisisTip(c, this.tally) };
  }
  /** The chairs this person holds. */
  get chairs(): number {
    return this.roles;
  }

  /** The best strike this person sent, for the results. */
  get bestStrike(): BestStrike | null {
    return this.strikesOut.best;
  }

  /** The own side's will as a share, for sound and pictures. */
  get willShare(): number {
    const c = this.now();
    return c ? c.view.will[c.side] / WILL_START : 1;
  }
}
