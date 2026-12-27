/** How a World Crisis is won (docs/theatre-design.md, section 13): the will to fight, war aims and peace. */
import {
  AIMS,
  AIM_CHANGE_TICKS,
  AIM_CHOICE_TICKS,
  AIM_COUNT_FROM_TICK,
  AIM_IDS,
  AIM_KNOWN_PCT,
  AIM_STEP_TICKS,
  BLOCKADE_PCT,
  CHAIR_PRESIDENT,
  DISARM_PCT,
  EXPEL_STATES,
  GARRISON,
  LANE_HOLD,
  LOW_WILL,
  PEACE,
  PEACE_TERMS,
  STRIKE_TYPES,
  TIME_LIMIT_MARGIN,
  TIME_LIMIT_TICKS,
  WEARINESS,
  WEARINESS_TICKS,
  WILL,
  WILL_CAUSES,
  WILL_GAIN_CAUSES,
  WILL_START,
  aimTakenOf,
  coalitionOf,
  type AimId,
  type PeaceTerms,
  type WillCause,
} from '@/config/theatre';
import type { Entity } from '../types';
import type { Field } from './field';
import type { IncomeLine } from './money';
import { SIDES, isHost, otherSide, type SideIndex, type SideState, type TheatreState } from './state';
import { garrisons } from './troops';

export interface TheatreOutcome {
  reason: 'will' | 'peace' | 'time';
  /** The winning side, or -1 for a draw. */
  side: SideIndex | -1;
}

// --- will ------------------------------------------------------------------------------------

/** Takes will from a side; what it loses in the field and in the air lifts the enemy's. */
export function loseWill(field: Field, side: SideIndex, cause: WillCause, amount: number): void {
  const own = field.s.sides[side];
  const enemy = field.s.sides[otherSide(side)];
  const before = own.will;
  own.will = Math.max(0, own.will - amount);
  own.willLost[WILL_CAUSES.indexOf(cause)] += before - own.will;
  if (WILL_GAIN_CAUSES.includes(cause)) enemy.will = Math.min(WILL_START, enemy.will + Math.floor((amount * WILL.gainPct) / 100));
  if (before >= LOW_WILL && own.will < LOW_WILL) field.tell(-1, CHAIR_PRESIDENT, 'low_will', { n: own.will, id: field.s.def.sides[side].countryId });
}

export function willOf(typeId: string, cost: number, isBase: boolean): number {
  return WILL.byType[typeId] ?? Math.max(1, Math.floor(cost / (isBase ? WILL.baseDivisor : WILL.divisor)));
}

/** An entity of a side was destroyed. */
export function countLoss(field: Field, side: SideIndex, e: Entity): void {
  const cost = field.host.defOf(e)?.cost ?? 0;
  const lent = field.isLent(e);
  const worth = willOf(e.typeId, cost, e.kind === 'structure');
  loseWill(field, side, e.kind === 'structure' ? 'bases' : 'forces', lent ? Math.max(1, Math.floor((worth * WILL.lentPct) / 100)) : worth);
  // What a neighbour lent was never part of what the side began with.
  if (lent || !STRIKE_TYPES.includes(e.typeId)) return;
  field.s.sides[side].strikeLost += cost;
  const enemy = field.s.sides[otherSide(side)];
  if (enemy.aim === 'disarm') enemy.aimMovedAt = field.tick;
}

/** A carrier that burns costs will long before it is lost; what is mended and hit again does not count twice. */
export function carrierHurt(field: Field): void {
  if (field.tick % AIM_STEP_TICKS !== 0) return;
  for (const e of field.host.state.entities) {
    if (e.typeId !== 'carrier' || e.hp <= 0) continue;
    const side = field.sideOf(e);
    if (side === -1) continue;
    const own = field.s.sides[side];
    const tenths = Math.ceil((e.hp * 10) / e.maxHp);
    if (tenths >= own.carrierTenths) continue;
    loseWill(field, side, 'forces', (own.carrierTenths - tenths) * WILL.carrierTenth);
    own.carrierTenths = tenths;
  }
}

/** Whoever hosts the enemy counts against a side. */
export function isolate(field: Field): void {
  if (field.tick % WILL.hostedTicks !== 0) return;
  const troops = garrisons(field);
  for (const side of SIDES) {
    const enemy = otherSide(side);
    const weight = field.s.states.reduce((sum, n, i) => sum + (!isHost(n, enemy) ? 0 : troops[i][enemy] >= GARRISON.units ? WILL.garrisoned : WILL.hosted), 0);
    if (weight) loseWill(field, side, 'politics', weight);
  }
}

export function wear(field: Field): void {
  if (field.tick % WEARINESS_TICKS !== 0) return;
  const now = WEARINESS.find((w) => field.tick >= w.from);
  if (now) for (const side of SIDES) loseWill(field, side, 'weariness', now.will);
}

// --- aims ------------------------------------------------------------------------------------

/** What exports and pacts bring now, and what they would with every site at work and every lane open. */
function tradeOf(lines: readonly IncomeLine[]): { now: number; full: number } {
  const trade = lines.filter((l) => l.kind === 'export' || l.kind === 'pact');
  return { now: trade.reduce((n, l) => n + l.credits, 0), full: trade.reduce((n, l) => n + l.full, 0) };
}

/** What both sides begin with, for the aims that compare. */
export function measureStart(field: Field): void {
  for (const side of SIDES) {
    const own = field.s.sides[side];
    own.strikeStart = 0;
    for (const e of field.host.state.entities) if (field.sideOf(e) === side && STRIKE_TYPES.includes(e.typeId)) own.strikeStart += field.host.defOf(e)?.cost ?? 0;
  }
}

/** 0..100. */
export function aimProgress(s: TheatreState, side: SideIndex, aim: AimId): number {
  const own = s.sides[side];
  if ((own.aimsDone >> AIM_IDS.indexOf(aim)) & 1) return 100;
  if (aim === 'disarm') {
    const enemy = s.sides[otherSide(side)];
    return Math.min(100, Math.floor((enemy.strikeLost * 10_000) / Math.max(1, enemy.strikeStart * DISARM_PCT)));
  }
  return Math.min(100, Math.floor((own.aimTicks[AIM_IDS.indexOf(aim)] * 100) / AIMS[aim].ticks));
}

/** Whether the aim is fulfilled at this moment. */
function holds(field: Field, side: SideIndex, aim: AimId, incomeOf: (side: SideIndex) => readonly IncomeLine[]): boolean {
  const { s, host } = field;
  const enemy = otherSide(side);
  switch (aim) {
    case 'strait':
      return (s.closed[0] & (1 << enemy)) !== 0 && field.shipsIn(0, side) >= LANE_HOLD.own && field.shipsIn(0, enemy) < LANE_HOLD.enemy;
    case 'blockade': {
      const { now, full } = tradeOf(incomeOf(enemy));
      return now * 100 < full * BLOCKADE_PCT;
    }
    case 'coalition':
      return s.states.filter((n) => isHost(n, side)).length >= coalitionOf(s.def.sides[side]);
    case 'foothold':
      return host.state.entities.some((e) => e.typeId === 'sea_post' && field.sideOf(e) === side);
    case 'expel':
      return s.states.filter((n) => isHost(n, enemy)).length <= EXPEL_STATES;
    case 'disarm':
      return false;
  }
}

/** Why this aim cannot be chosen now, or null. */
export function aimRefusal(field: Field, side: SideIndex, aim: unknown): string | null {
  const own = field.s.sides[side];
  if (!field.s.def.sides[side].aims.includes(aim as AimId)) return 'Not an aim of this side';
  if ((own.aimsDone >> AIM_IDS.indexOf(aim as AimId)) & 1) return 'Reached already';
  if (own.aim === aim) return 'That is the aim already';
  return own.aim !== null && field.tick - own.aimSetAt < AIM_CHANGE_TICKS ? 'The aim was changed a short while ago' : null;
}

export function setAim(field: Field, side: SideIndex, aim: AimId): void {
  if (aimRefusal(field, side, aim) !== null) return;
  const own = field.s.sides[side];
  own.aim = aim;
  own.aimSetAt = field.tick;
  own.aimMovedAt = field.tick;
  field.tell(side, CHAIR_PRESIDENT, 'aim_set', { id: aim });
}

export function updateAims(field: Field, incomeOf: (side: SideIndex) => readonly IncomeLine[]): void {
  const { s, tick } = field;
  if (tick % AIM_STEP_TICKS !== 0) return;
  for (const side of SIDES) {
    const own: SideState = s.sides[side];
    if (own.aim === null) {
      const next = s.def.sides[side].aims.find((a) => ((own.aimsDone >> AIM_IDS.indexOf(a)) & 1) === 0);
      if (tick >= own.aimDueAt && next) setAim(field, side, next);
      continue;
    }
    const { aim } = own;
    const i = AIM_IDS.indexOf(aim);
    if (tick >= AIM_COUNT_FROM_TICK && holds(field, side, aim, incomeOf)) {
      own.aimTicks[i] += AIM_STEP_TICKS;
      own.aimMovedAt = tick;
    } else if (tick <= AIM_COUNT_FROM_TICK) own.aimMovedAt = tick;
    const done = aimProgress(s, side, aim);
    if (done >= AIM_KNOWN_PCT && ((own.aimsKnown >> i) & 1) === 0) {
      own.aimsKnown |= 1 << i;
      field.tell(-1, CHAIR_PRESIDENT, 'aim_known', { id: aim, n: side });
    }
    if (done < 100) continue;
    own.aimsDone |= 1 << i;
    own.aim = null;
    own.aimDueAt = tick + AIM_CHOICE_TICKS;
    own.will = Math.min(WILL_START, own.will + WILL.aimReached);
    field.tell(-1, CHAIR_PRESIDENT, 'aim_done', { id: aim, n: side });
    loseWill(field, otherSide(side), 'aim', aimTakenOf(s.def.sides[otherSide(side)]));
  }
}

// --- peace and the end -----------------------------------------------------------------------

const apart = (s: TheatreState): number => Math.abs(s.sides[0].will - s.sides[1].will);

export function offerRefusal(field: Field, side: SideIndex, terms: unknown): string | null {
  const { s, tick } = field;
  if (!(PEACE_TERMS as readonly unknown[]).includes(terms)) return 'Not terms of peace';
  if (tick < PEACE.fromTick) return 'Too early to talk of peace';
  const { peaceAt } = s.sides[side];
  if (peaceAt >= 0 && tick - peaceAt < PEACE.betweenTicks) return 'Your last offer is too fresh';
  return terms === 'truce' && apart(s) > PEACE.truceWithin ? 'The two sides are too far apart for a truce' : null;
}

export function offerPeace(field: Field, side: SideIndex, terms: PeaceTerms): void {
  if (offerRefusal(field, side, terms) !== null) return;
  const { s, tick } = field;
  s.sides[side].peaceAt = tick;
  s.offers = [...s.offers.filter((o) => o.side !== side), { side, terms, untilTick: tick + PEACE.openTicks }];
  field.tell(-1, CHAIR_PRESIDENT, 'peace_offer', { id: terms, n: side });
}

/** Why the enemy's offer cannot be accepted, or null. */
export function acceptRefusal(field: Field, side: SideIndex): string | null {
  const { s } = field;
  const offer = s.offers.find((o) => o.side === otherSide(side));
  if (!offer) return 'There is no offer';
  if (offer.terms === 'truce') return apart(s) > PEACE.truceWithin ? 'The two sides are too far apart for a truce' : null;
  return s.sides[side].will >= PEACE.demandUnder ? 'Your people would not accept that yet' : null;
}

/** The outcome when the answer ends the war, else null. */
export function answerPeace(field: Field, side: SideIndex, accept: boolean): TheatreOutcome | null {
  const enemy = otherSide(side);
  const offer = field.s.offers.find((o) => o.side === enemy);
  if (!offer) return null;
  if (accept) return acceptRefusal(field, side) === null ? { reason: 'peace', side: offer.terms === 'truce' ? -1 : enemy } : null;
  field.s.offers = field.s.offers.filter((o) => o !== offer);
  field.tell(-1, CHAIR_PRESIDENT, 'peace_no', { id: offer.terms, n: side });
  return null;
}

export function dropOldOffers(field: Field): void {
  if (field.s.offers.some((o) => o.untilTick <= field.tick)) field.s.offers = field.s.offers.filter((o) => o.untilTick > field.tick);
}

export function outcomeNow(s: TheatreState, tick: number): TheatreOutcome | null {
  const [a, b] = [s.sides[0].will, s.sides[1].will];
  if (a <= 0 || b <= 0) return { reason: 'will', side: a <= 0 && b <= 0 ? -1 : a <= 0 ? 1 : 0 };
  if (tick < TIME_LIMIT_TICKS) return null;
  return { reason: 'time', side: Math.abs(a - b) < TIME_LIMIT_MARGIN ? -1 : a > b ? 0 : 1 };
}
