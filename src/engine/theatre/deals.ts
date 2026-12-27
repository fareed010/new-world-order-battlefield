/**
 * What neighbours come with (docs/theatre-design.md, section 12): a short question to the President or the Finance Minister, money
 * against goodwill, now against later. Both sides hear them at the same pace and by the same rules.
 */
import { CHAIR_FINANCE, CHAIR_PRESIDENT, DEALS, DEAL_IDS, DEAL_TIMES, DEFAULT_COST, GRANT_SLACK, QUARREL, STANDING_MAX, WILL_START, grantNeeds, type DealId } from '@/config/theatre';
import type { Field } from './field';
import { SIDES, otherSide, type SideIndex } from './state';
import { move } from './states';

const ASKED: readonly number[] = [CHAIR_PRESIDENT, CHAIR_FINANCE];

/** Nobody lends to who has not paid back. */
const owes = ({ s }: Field, side: SideIndex): boolean => s.sides[side].debt > 0 || s.dues.some((d) => d.side === side && d.credits < 0);

/** Whether a state would come to a side with this now. */
function comes(field: Field, side: SideIndex, id: DealId, i: number): boolean {
  const { s } = field;
  const n = s.states[i];
  if (n.grant[otherSide(side)] >= 2) return false;
  switch (DEALS[id].from) {
    case 'host':
      return n.grant[side] >= 1;
    case 'partner':
      return n.pact[side] && !s.dues.some((d) => d.side === side && d.state === i) && !(DEALS[id].later < 0 && owes(field, side));
    case 'wary':
      return s.def.states[i].wary !== undefined && n.standing[side] >= 0;
    case 'quarrel':
      return false;
    case 'other':
      return n.grant[side] === 0 && n.standing[side] > -50;
  }
}

function open(field: Field, side: SideIndex, chair: number): void {
  const { s, tick } = field;
  const able = DEAL_IDS.filter((id) => DEALS[id].chair === chair).flatMap((deal) => s.states.flatMap((_, state) => (comes(field, side, deal, state) ? [{ deal, state }] : [])));
  if (!able.length) return;
  // First what it is about, then who: ten neighbours who would trade do not drown the one who mediates.
  const kinds = [...new Set(able.map((a) => a.deal))];
  const deal = kinds[s.prng.nextInt(kinds.length)];
  const from = able.filter((a) => a.deal === deal);
  s.deals.push({ id: s.nextId++, side, ...from[s.prng.nextInt(from.length)], untilTick: tick + DEAL_TIMES.openTicks });
}

/** A friend falls out with its side, and both Presidents hear of it. */
function fallOut(field: Field, i: number): void {
  const { s, tick } = field;
  const n = s.states[i];
  const friend: SideIndex = n.home[0] >= n.home[1] ? 0 : 1;
  const other = otherSide(friend);
  n.home[friend] -= QUARREL.home;
  n.home[other] += QUARREL.home;
  n.standing[friend] = Math.max(-STANDING_MAX, Math.min(QUARREL.friendMost, n.standing[friend] - QUARREL.friend));
  n.standing[other] = Math.min(STANDING_MAX, Math.max(QUARREL.otherLeast, n.standing[other] + QUARREL.other));
  for (const side of SIDES) s.deals.push({ id: s.nextId++, side, deal: 'quarrel', state: i, untilTick: tick + QUARREL.openTicks });
  field.tell(-1, CHAIR_PRESIDENT, 'quarrel', { id: s.def.states[i].id, n: friend });
}

export function updateDeals(field: Field): void {
  const { s, tick, host } = field;
  if (s.quarrels.some((q) => q.tick <= tick)) {
    for (const q of s.quarrels) if (q.tick <= tick) fallOut(field, q.state);
    s.quarrels = s.quarrels.filter((q) => q.tick > tick);
  }
  if (s.deals.some((d) => d.untilTick <= tick)) {
    for (const d of s.deals) {
      const { no } = DEALS[d.deal];
      if (d.untilTick > tick || !no) continue;
      // Silence sours a friendship; by itself it never closes what a state has opened.
      const n = s.states[d.state];
      const keeps = grantNeeds(s.def.states[d.state], n.grant[d.side]) - GRANT_SLACK;
      if (n.standing[d.side] + no >= keeps) move(field, d.state, d.side, no);
    }
    s.deals = s.deals.filter((d) => d.untilTick > tick);
  }
  if (s.dues.some((d) => d.tick <= tick)) {
    for (const d of s.dues) {
      if (d.tick > tick) continue;
      const p = host.state.players[d.side];
      p.credits += d.credits;
      if (p.credits >= 0) continue;
      s.sides[d.side].debt -= p.credits;
      p.credits = 0;
      s.states[d.state].pact[d.side] = false;
      move(field, d.state, d.side, -DEFAULT_COST);
    }
    s.dues = s.dues.filter((d) => d.tick > tick);
  }
  if (tick < DEAL_TIMES.fromTick) return;
  // The two chairs take turns, so that not everything comes at once.
  const half = DEAL_TIMES.everyTicks >> 1;
  if (tick % half !== 0) return;
  for (const side of SIDES) open(field, side, ASKED[(tick / half) % 2]);
}

/** Why this deal cannot be taken, or null. */
export function dealRefusal(field: Field, side: SideIndex, roles: number, dealId: unknown): string | null {
  const d = field.s.deals.find((o) => o.id === dealId && o.side === side);
  if (!d) return 'They no longer ask';
  const spec = DEALS[d.deal];
  if (spec.later < 0 && owes(field, side)) return 'You still owe money';
  if ((spec.chair & roles) === 0) return 'That is for another minister';
  return field.host.state.players[side].credits + spec.now < 0 ? 'Not enough in the treasury' : null;
}

export function acceptDeal(field: Field, side: SideIndex, roles: number, dealId: unknown): void {
  if (dealRefusal(field, side, roles, dealId) !== null) return;
  const { s, tick, host } = field;
  const d = s.deals.find((o) => o.id === dealId)!;
  const spec = DEALS[d.deal];
  // A friend that is up for the taking goes with whoever answers first.
  s.deals = s.deals.filter((o) => o !== d && !(d.deal === 'quarrel' && o.deal === d.deal && o.state === d.state));
  host.state.players[side].credits += spec.now;
  if (spec.later) s.dues.push({ side, state: d.state, credits: spec.later, tick: tick + spec.laterTicks });
  if (spec.yes) move(field, d.state, side, spec.yes);
  s.sides[side].will = Math.min(WILL_START, s.sides[side].will + spec.will);
}
