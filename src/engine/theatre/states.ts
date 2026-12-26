/**
 * The neighbours of a World Crisis (docs/theatre-design.md, section 12): how they stand towards each side, what they grant and
 * take back, and what a side's acts cost it with them. Every state follows the same rules with its own numbers.
 */
import {
  AID_EVERY_TICKS,
  AID_TIERS,
  CHAIR_FINANCE,
  CHAIR_INTEL,
  CHAIR_PRESIDENT,
  DRIFT_TICKS,
  ENVOY,
  FIRM_FAULT_PCT,
  FLIGHTS,
  GARRISON,
  grantNeeds,
  GRANT_KEPT_TICKS,
  GRANT_NOTICE_TICKS,
  GRANT_SLACK,
  OFFENCE,
  PACT,
  REBUILD_TICKS,
  STANDING_MAX,
  STATE_ACTS,
  TARGET_NEAR_TILES,
  WARN,
  WILL,
  type FlightKind,
  type GrantLevel,
  type StateAct,
  type StateSpec,
} from '@/config/theatre';
import type { AskStateCommand, SendAidCommand, TilePos, TradePactCommand } from '@/shared/types';
import { clampInt, isqrt } from '../math';
import { SUBTILES_PER_TILE as S, type Entity } from '../types';
import { distSqTo, tileAt, tileCentre, within, type Field } from './field';
import { evacuate } from './flights';
import { laneOf } from './money';
import { SIDES, otherSide, type SideIndex, type StateState } from './state';
import { garrisons } from './troops';

const GRANTS_STEP_TICKS = 20;

// --- standing --------------------------------------------------------------------------------

/** Moves a state's standing towards a side. A firm ally that lends its bases forgives half. The side hears of it when a loss takes it over a ten. */
export function move(field: Field, i: number, side: SideIndex, change: number): void {
  const n = field.s.states[i];
  const by = change < 0 && n.grant[side] >= 2 && !field.s.def.states[i].swing ? -Math.ceil((-change * FIRM_FAULT_PCT) / 100) : change;
  const before = n.standing[side];
  n.standing[side] = clampInt(before + by, -STANDING_MAX, STANDING_MAX);
  if (by < 0 && Math.floor(n.standing[side] / 10) < Math.floor(before / 10)) field.tell(side, CHAIR_PRESIDENT, 'standing_down', { id: field.s.def.states[i].id, n: n.standing[side] });
}

function moveOthers(field: Field, i: number, side: SideIndex, by: number): void {
  for (let k = 0; k < field.s.states.length; k++) if (k !== i) move(field, k, side, by);
}

/** Takes what is left of this minute's grudge, at most `cost`, and returns it. */
function grudge(field: Field, i: number, side: SideIndex, cost: number): number {
  const n = field.s.states[i];
  const taken = Math.min(cost, OFFENCE.mostAMinute - n.grudge[side]);
  if (taken <= 0) return 0;
  n.grudge[side] += taken;
  move(field, i, side, -taken);
  return taken;
}

/** Something of a side came down there. `aimed`: at an enemy, who may be gone by now. */
export function struck(field: Field, side: SideIndex, at: { x: number; y: number }, aimed: boolean): void {
  const { x, y } = tileAt(at);
  const i = field.stateAt(x, y, TARGET_NEAR_TILES);
  if (i < 0) return;
  const enemy = otherSide(side);
  const guest = aimed || field.host.state.entities.some((e) => e.kind === 'structure' && field.sideOf(e) === enemy && within(distSqTo(e, at.x, at.y), TARGET_NEAR_TILES));
  if (guest) {
    const taken = grudge(field, i, side, OFFENCE.guestStruck.here);
    // Where the guest's own troops stand guard, the state does not hold the strike against him.
    if (taken > 0 && field.s.states[i].grant[enemy] >= 2 && garrisons(field)[i][enemy] < GARRISON.units) move(field, i, enemy, -Math.floor((taken * OFFENCE.guestStruck.userPct) / 100));
  } else {
    move(field, i, side, -OFFENCE.struck.here);
    moveOthers(field, i, side, -OFFENCE.struck.elsewhere);
  }
}

/** The states a flight passes over that have not given leave, by index, each once. Missiles that leave the air pass above. */
export function skiesCrossed(field: Field, side: SideIndex, kind: FlightKind, from: { x: number; y: number }, via: TilePos | null, to: TilePos): number[] {
  const out: number[] = [];
  if (FLIGHTS[kind].sensed === 'launch') return out;
  const stops = [from, ...(via ? [tileCentre(via)] : []), tileCentre(to)];
  for (let k = 1; k < stops.length; k++) {
    const [a, b] = [stops[k - 1], stops[k]];
    const n = Math.max(1, Math.ceil(isqrt((b.x - a.x) ** 2 + (b.y - a.y) ** 2) / S));
    for (let j = 0; j <= n; j++) {
      const t = tileAt({ x: a.x + Math.trunc(((b.x - a.x) * j) / n), y: a.y + Math.trunc(((b.y - a.y) * j) / n) });
      const i = field.stateAt(t.x, t.y);
      if (i >= 0 && field.s.states[i].grant[side] < 1 && !out.includes(i)) out.push(i);
    }
  }
  return out;
}

/** A flight group sets out. */
export function overfly(field: Field, side: SideIndex, kind: FlightKind, from: { x: number; y: number }, via: TilePos | null, to: TilePos): void {
  for (const i of skiesCrossed(field, side, kind, from, via, to)) grudge(field, i, side, OFFENCE.overflown.here);
}

function trespass(field: Field): void {
  const found: [Set<number>, Set<number>] = [new Set(), new Set()];
  for (const e of field.host.state.entities) {
    if (e.kind !== 'unit' || e.naval || e.layer !== 'ground' || e.hp <= 0 || e.transportId !== null) continue;
    const side = field.sideOf(e);
    const i = side === -1 ? -1 : field.stateAt(Math.floor(e.x / S), Math.floor(e.y / S));
    if (i < 0 || field.s.states[i].grant[side as SideIndex] >= 2) continue;
    const left = field.s.states[i].leaveBy[side as SideIndex] - field.tick;
    // Guests who did not leave in time are sent home; whoever comes later comes uninvited.
    if (left > -OFFENCE.trespass.everyTicks && left <= 0 && field.s.states[i].leaveBy[side as SideIndex] > 0) field.host.sell(e);
    else if (left <= 0) found[side as SideIndex].add(i);
  }
  for (const side of SIDES)
    for (const i of [...found[side]].sort((a, b) => a - b)) {
      move(field, i, side, -OFFENCE.trespass.here);
      moveOthers(field, i, side, -OFFENCE.trespass.elsewhere);
    }
}

function lanesAndPacts(field: Field): void {
  const { s } = field;
  s.def.states.forEach((spec, i) => {
    const lane = laneOf(s.def, spec.laneId);
    for (const side of SIDES) {
      const n = s.states[i];
      if (n.pact[side] && n.standing[side] < PACT.upTo) move(field, i, side, PACT.gain);
      if (lane && s.minefields.some((m) => m.side === side && (m.x - lane.x) ** 2 + (m.y - lane.y) ** 2 <= lane.radius ** 2)) move(field, i, side, -OFFENCE.mined.here);
    }
  });
}

// --- grants ----------------------------------------------------------------------------------

/** Whether what a side has or asks for can stand: the state likes it well enough, and does not host its enemy. */
const holds = (n: StateState, spec: StateSpec, side: SideIndex, level: GrantLevel, troops = 0): boolean => level === 0 || (n.standing[side] >= grantNeeds(spec, level) - GRANT_SLACK - (troops >= GARRISON.units ? GARRISON.slack : 0) && n.grant[otherSide(side)] < 2);

function openBases(field: Field, i: number, side: SideIndex): void {
  for (const e of field.basesOf(i)) if (field.sideOf(e) === -1) field.host.transfer(e, side);
}

/** The bases go back to their state, what the side built there is sold, and its people may leave in peace. */
function closeBases(field: Field, i: number, side: SideIndex): void {
  const { s, host } = field;
  for (const e of field.basesOf(i)) {
    if (field.sideOf(e) !== side) continue;
    host.transfer(e, -1);
    evacuate(field, e, side);
  }
  for (const e of host.state.entities) {
    if (e.kind !== 'structure' || e.hp <= 0 || field.sideOf(e) !== side || field.stateAt(Math.floor(e.x / S), Math.floor(e.y / S)) !== i) continue;
    evacuate(field, e, side);
    host.sell(e);
  }
  s.states[i].leaveBy[side] = field.tick + GRANT_NOTICE_TICKS;
}

/** Whether there is anything left to open but batteries. */
const hasBase = (field: Field, i: number): boolean => field.basesOf(i).some((e) => field.host.defOf(e)?.airDefence === undefined);

function setGrant(field: Field, i: number, side: SideIndex, level: GrantLevel): void {
  const n = field.s.states[i];
  const { id } = field.s.def.states[i];
  const before = n.grant[side];
  n.grant[side] = level;
  n.endsAt[side] = -1;
  if (level < 2) n.givenAt[side] = -1;
  else if (before < 2) n.givenAt[side] = field.tick;
  if (before < 2 && level >= 2) {
    openBases(field, i, side);
    field.tell(otherSide(side), CHAIR_INTEL, 'enemy_hosted', { id });
  }
  if (before >= 2 && level < 2) closeBases(field, i, side);
  field.tell(side, CHAIR_PRESIDENT, level > before ? 'grant_given' : 'grant_lost', { id, n: level });
}

function watchGrants(field: Field): void {
  const { s, tick } = field;
  const troops = garrisons(field);
  s.states.forEach((n, i) => {
    if (hasBase(field, i)) n.rebuildAt = -1;
    else if (n.rebuildAt < 0) n.rebuildAt = tick + REBUILD_TICKS;
    else if (tick >= n.rebuildAt) {
      field.rebuild(i);
      n.rebuildAt = -1;
      for (const side of SIDES) if (n.grant[side] >= 2) openBases(field, i, side);
      field.tell(-1, CHAIR_PRESIDENT, 'rebuilt', { id: s.def.states[i].id });
    }
    for (const side of SIDES) {
      if (n.pact[side] && n.standing[side] < 0) {
        n.pact[side] = false;
        field.tell(side, CHAIR_FINANCE, 'grant_lost', { id: s.def.states[i].id, n: n.grant[side] });
      }
      if (n.grant[side] === 0) continue;
      if (holds(n, s.def.states[i], side, n.grant[side], troops[i][side])) n.endsAt[side] = -1;
      else if (n.givenAt[side] >= 0 && tick + GRANT_NOTICE_TICKS < n.givenAt[side] + GRANT_KEPT_TICKS[s.def.states[i].swing ? 'swing' : 'firm'] && n.grant[otherSide(side)] < 2) continue;
      else if (n.endsAt[side] < 0) {
        n.endsAt[side] = tick + GRANT_NOTICE_TICKS;
        field.tell(side, CHAIR_PRESIDENT, 'grant_ending', { id: s.def.states[i].id });
      } else if (tick >= n.endsAt[side]) {
        let level = (n.grant[side] - 1) as GrantLevel;
        while (!holds(n, s.def.states[i], side, level, level >= 2 ? troops[i][side] : 0)) level--;
        // A base lost in a strike is counted as a base; this is a friend lost.
        if (n.grant[side] >= 2 && level < 2) field.loseWill(side, 'politics', WILL.grantLost);
        setGrant(field, i, side, level);
      }
    }
  });
}

// --- orders ----------------------------------------------------------------------------------

type StateOrder = Pick<AskStateCommand, 'type' | 'stateId' | 'act'> | Pick<TradePactCommand, 'type' | 'stateId' | 'on'> | Pick<SendAidCommand, 'type' | 'stateId' | 'tier'>;

export const envoyGain = (sent: number): number => Math.max(ENVOY.least, ENVOY.gain - ENVOY.less * sent);
const LEVELS: Readonly<Partial<Record<StateAct, GrantLevel>>> = { overflight: 1, base: 2, supply: 3 };

function askRefusal(field: Field, side: SideIndex, i: number, act: unknown): string | null {
  const n = field.s.states[i];
  if (!(STATE_ACTS as readonly unknown[]).includes(act)) return 'Not something to ask for';
  if (act === 'envoy') return field.s.states.some((o) => o.envoyAt[side] >= 0) ? 'Your envoy is still travelling' : null;
  if (act === 'warn') return field.s.states.some((o) => o.warnAt[side] >= 0 && field.tick - o.warnAt[side] < WARN.everyTicks) ? 'You warned a neighbour a moment ago' : null;
  const level = LEVELS[act as StateAct]!;
  if (n.grant[side] >= level) return 'You have that already';
  if (n.grant[otherSide(side)] >= 2) return 'They host the enemy';
  if (level === 3 && n.grant[side] < 2) return 'They must open their bases first';
  if (level >= 2 && !hasBase(field, i)) return 'They have no base left';
  const missing = grantNeeds(field.s.def.states[i], level) - n.standing[side];
  return missing > 0 ? `Needs ${missing} more goodwill` : null;
}

/** Why a state would not do this, or null. */
export function stateRefusal(field: Field, side: SideIndex, cmd: StateOrder): string | null {
  const { s, tick, host } = field;
  const i = s.def.states.findIndex((q) => q.id === cmd.stateId);
  if (i < 0) return 'No such neighbour';
  const n = s.states[i];
  if (cmd.type === 'ASK_STATE') return askRefusal(field, side, i, cmd.act);
  if (cmd.type === 'TRADE_PACT') {
    if (typeof cmd.on !== 'boolean') return 'Yes or no';
    if (cmd.on === n.pact[side]) return cmd.on ? 'You trade with them already' : 'You do not trade with them';
    if (!cmd.on) return null;
    if (n.standing[side] < PACT.needs) return `Needs goodwill of ${PACT.needs}`;
    return s.states.filter((o) => o.pact[side]).length >= PACT.most ? `At most ${PACT.most} partners` : null;
  }
  const tier = Number.isInteger(cmd.tier) ? AID_TIERS[cmd.tier] : undefined;
  if (!tier) return 'No such aid';
  if (n.aidAt[side] >= 0 && tick - n.aidAt[side] < AID_EVERY_TICKS) return 'They had aid a moment ago';
  return host.state.players[side].credits < tier.cost ? 'Not enough in the treasury' : null;
}

export function stateOrder(field: Field, side: SideIndex, cmd: StateOrder): void {
  if (stateRefusal(field, side, cmd) !== null) return;
  const { s, tick, host } = field;
  const i = s.def.states.findIndex((q) => q.id === cmd.stateId);
  const n = s.states[i];
  const { id } = s.def.states[i];
  if (cmd.type === 'TRADE_PACT') {
    n.pact[side] = cmd.on;
    if (cmd.on) field.tell(side, CHAIR_FINANCE, 'pact', { id });
  } else if (cmd.type === 'SEND_AID') {
    host.state.players[side].credits -= AID_TIERS[cmd.tier].cost;
    n.aidAt[side] = tick;
    move(field, i, side, AID_TIERS[cmd.tier].standing);
    field.tell(side, CHAIR_FINANCE, 'aid', { id, n: AID_TIERS[cmd.tier].standing });
  } else if (cmd.act === 'envoy') n.envoyAt[side] = tick + ENVOY.ticks;
  else if (cmd.act === 'warn') {
    n.warnAt[side] = tick;
    move(field, i, otherSide(side), -WARN.enemy);
    move(field, i, side, -WARN.own);
  } else setGrant(field, i, side, LEVELS[cmd.act]!);
}

// --- a tick ----------------------------------------------------------------------------------

export function updateStates(field: Field): void {
  const { s, tick } = field;
  s.states.forEach((n, i) => {
    for (const side of SIDES) {
      if (n.envoyAt[side] < 0 || tick < n.envoyAt[side]) continue;
      n.envoyAt[side] = -1;
      const gain = envoyGain(n.envoys[side]++);
      move(field, i, side, gain);
      field.tell(side, CHAIR_PRESIDENT, 'envoy_back', { id: s.def.states[i].id, n: gain });
    }
  });
  if (tick % OFFENCE.trespass.everyTicks === 0) trespass(field);
  if (tick % PACT.everyTicks === 0) lanesAndPacts(field);
  if (tick % DRIFT_TICKS === 0)
    s.states.forEach((n) => {
      for (const side of SIDES) {
        n.grudge[side] = 0;
        n.standing[side] += Math.sign(n.home[side] - n.standing[side]);
      }
    });
  if (tick % GRANTS_STEP_TICKS === 0) watchGrants(field);
}

/** Bases whose state feeds the side: its units beside them are repaired. */
export const isSupplied = (field: Field, e: Readonly<Entity>, state: number): boolean => {
  const side = field.sideOf(e);
  return side !== -1 && state >= 0 && field.s.states[state].grant[side] === 3;
};
