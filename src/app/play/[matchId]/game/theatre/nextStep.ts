/**
 * The one best next step of a chair (docs/theatre-design.md, section 17): what a good bot would do now, in one sentence and one
 * press. It makes a newcomer useful in the first minute. Pure.
 */
import { CHAIR_AIR, CHAIR_DEFENCE, CHAIR_FINANCE, CHAIR_GROUND, CHAIR_INTEL, CHAIR_NAVY, CHAIR_PRESIDENT, CHAIR_SPECIAL, MONEY_ASK_CREDITS, AID_TIERS, OPS, PACT, SERVICE_CHAIRS, STOCK, chairIndex, type FlightKind, type StockId } from '@/config/theatre';
import type { Entity, LocalCommand } from '@/engine';
import type { TheatreOrder } from '@/engine/theatre/Theatre';
import type { TilePos } from '@/shared/types';
import { CHAIR_SHORT } from '@/lib/crisis';
import { ASK_NEEDS, buildersOf, cardOf, damaged, foeAt, nextGrant, priceOf, type Act, type PanelKind } from './decks';
import type { ChairContext } from '@/engine/ai/cabinet';
import { thinkGround } from '@/engine/ai/cabinet/ground';
import { newPlan } from '@/engine/ai/cabinet/plan';
import { betterAim } from '@/engine/ai/cabinet/president';
import { thinkSpecial } from '@/engine/ai/cabinet/special';
import { planStrike, type Strike, type StrikePart } from '@/engine/ai/cabinet/strike';
import { Mulberry32 } from '@/engine/prng';
import type { FlightView } from '@/engine/theatre/view';
import { harmTo, planAttack } from './preview';
import { FLIGHT_WORDS, countOf, defendersAt, distance, inLane, isDown, launchers, middleOf, money, nameOf, placeName, purseOf, ready, refusal, share, tileOf, type Crisis, type Foe } from './view';
import { AIM_WORDS, ASK_WORDS } from './words';

export interface NextStep {
  text: string;
  act: Act;
  /** The card it belongs to is lit as well. */
  card?: string;
}

const step = (text: string, cmd: LocalCommand, card?: string, said?: string): NextStep => ({ text, act: { do: 'command', cmds: [cmd], said }, card });
/** The step, if the match would take its order now. */
const offer = (c: Crisis, text: string, order: LocalCommand & TheatreOrder, card: string): NextStep | null => (refusal(c, order) === null ? step(text, order, card) : null);
const open = (text: string, panel: PanelKind, card?: string): NextStep => ({ text, act: { do: 'panel', panel }, card });

/** What is worth hitting first: what launches, then what sees and guards, then the rest. */
const WORTH: Readonly<Record<string, number>> = { carrier: 95, missile_garrison: 90, air_base: 80, ballistic_launcher: 78, cruise_launcher: 75, drone_launcher: 72, forward_base: 60, destroyer: 45, submarine: 40, missile_boat: 20, early_radar: 70, naval_base: 60, fleet_anchorage: 60, command_centre: 55, oil_terminal: 40, sam_medium: 35, sam_point: 25, army_base: 30, sam_long: 20 };

/** The enemy's known bases, ships and launchers, the best target first: by the aim, by what guards them, and how near they are. */
export function targetsOf(c: Crisis): { e: Foe; guards: number; score: number }[] {
  const aim = c.view.aim?.id;
  const homes = c.own.filter((e) => e.kind === 'structure');
  return c.foes
    .map((e) => {
      const at = middleOf(e);
      const guards = defendersAt(c, at);
      const near = homes.reduce((d, h) => Math.min(d, distance(middleOf(h), at)), 200);
      const wanted = (aim === 'blockade' && e.typeId === 'oil_terminal') || (aim === 'disarm' && ['missile_garrison', 'air_base', 'fleet_anchorage'].includes(e.typeId)) || (aim === 'strait' && e.typeId === 'naval_base') ? 40 : 0;
      return { e, guards, score: (WORTH[e.typeId] ?? 10) + wanted - guards * 15 - near / 8 };
    })
    .sort((a, b) => b.score - a.score || a.e.id - b.e.id);
}

/** A purse too small to do anything asks the treasury, if that is allowed now. */
function askMoney(c: Crisis, cost: number): NextStep | null {
  if (purseOf(c, c.chair) >= cost || (c.roles & CHAIR_FINANCE) !== 0) return null;
  if (c.view.requests.some((r) => r.ask === 'money' && r.forChair === c.chair)) return null;
  if (c.sim.askRefusal(c.seatId, { chair: CHAIR_FINANCE, ask: 'money' }) !== null) return null;
  return step(`Ask the treasury for ${money(MONEY_ASK_CREDITS)}`, { type: 'ASK_CHAIR', chair: CHAIR_FINANCE, ask: 'money', target: { ...c.look } });
}

const request = (c: Crisis) => c.view.requests.find((r) => r.chair === c.chair);
const press = (c: Crisis, text: string, id: string): NextStep | null => {
  const card = cardOf(c.chair, id);
  return card && !card.off(c) ? { text, act: card.press(c), card: id } : null;
};

/** So much of a target should be hit before it is worth a salvo; without such a target less will do. */
const WORTH_PCT = 45;
const LAST_PCT = 25;
/** The least that goes out as a wave of its own. */
const WAVE: Readonly<Record<StockId, number>> = { drone: 4, cruise: 2, ballistic: 2, strike_jet: 2, fighter: 2, recon_drone: 1 };
/** For this long after the first weapon others are offered to arrive with it. */
const JOIN_TICKS = 160;
/** The share of what is loaded that one press may send. */
const SHARE_PCT = 75;
const CARDS: Readonly<Partial<Record<FlightKind, string>>> = { drone: 'drones', cruise: 'cruise', ballistic: 'ballistic', strike_jet: 'jets' };

/** What the bot of this chair would think with. Its dice always fall the same way, so the advice holds still. */
const botContext = ({ sim, view, nationId, seatId }: Crisis): ChairContext => ({ sim, view, nationId, seatId, rng: new Mulberry32(1), plan: { ...newPlan(), aim: view.aim?.id ?? null }, sharePct: SHARE_PCT, issue: () => {} });

/** What the bot of a chair would order now, in its order. */
function botOrders(c: Crisis, think: (ctx: ChairContext) => void): LocalCommand[] {
  const orders: LocalCommand[] = [];
  think({ ...botContext(c), issue: (o) => void orders.push(o as LocalCommand) });
  return orders;
}

/**
 * The attack a chair can send now, chosen as its bot chooses (planStrike): what gets through the known air defence, for the war
 * aim. While a salvo is on its way another kind is offered to arrive with it.
 */
function attack(c: Crisis, near: TilePos | null): NextStep | null {
  const asks = near !== null;
  const { view } = c;
  const ctx = botContext(c);
  const fleet = c.chair === CHAIR_NAVY;
  const sources = c.own.filter((e) => e.load && e.complete && !isDown(e) && (fleet ? e.naval && e.typeId !== 'carrier' : !e.naval || e.typeId === 'carrier'));
  const send = (strike: Strike, part: StrikePart, first?: FlightView): NextStep => {
    const { id, x, y } = strike.target;
    const foe = c.foes.find((e) => e.id === id);
    const what = countOf(part.count, part.kind);
    const harm = harmTo(c, { x, y });
    return step(
      first ? `Add ${what}: arrive with the ${FLIGHT_WORDS[first.kind][1]}` : `Send ${what} to ${foe ? nameOf(c, foe) : placeName(c, { x, y })}${harm ? `. ${harm.name}: goodwill -${harm.standing}` : ''}`,
      { type: 'LAUNCH', sourceIds: part.sourceIds, weapon: part.kind, count: part.count, target: { x, y }, targetId: id, ...(first ? { withId: first.id } : {}) },
      fleet ? 'cruise_strike' : CARDS[part.kind],
      `${what} on the way`,
    );
  };
  const going = view.flights.filter((f) => f.own && f.targetId !== null && (f.phase === 'ready' || f.phase === 'out'));
  for (const f of going) {
    if (view.tick - f.legStart > JOIN_TICKS) continue;
    const kinds = going.filter((g) => g.targetId === f.targetId).map((g) => g.kind as StockId);
    const more = planStrike(ctx, sources, SHARE_PCT, 1, { id: f.targetId!, not: kinds });
    if (more) return send(more, more.parts[0], f);
  }
  const skip = new Set(going.map((f) => f.targetId!));
  const best = (near && planStrike(ctx, sources, SHARE_PCT, 1, { at: near })) || planStrike(ctx, sources, SHARE_PCT, WORTH_PCT, { skip }) || planStrike(ctx, sources, SHARE_PCT, LAST_PCT, { skip });
  // A few that are shot down one by one empty the store for nothing: a small wave waits for more.
  const part = best?.parts.find((p) => p.count >= WAVE[p.kind]) ?? (asks ? best?.parts[0] : undefined);
  if (best && part) return send(best, part);
  const small = best?.parts[0];
  return small ? open(`Next wave: ${small.count} of ${WAVE[small.kind]} ${FLIGHT_WORDS[small.kind][1]} are loaded`, 'targets') : null;
}

/** Ground for a battery beside the own base that matters most and is guarded least. */
export function batterySpot(c: Crisis, typeId: string): { at: TilePos; base: Entity } | null {
  const def = c.sim.findPlayer(c.nationId)?.techTree.structures[typeId];
  if (!def) return null;
  const guards = c.own.filter((e) => e.kind === 'structure' && c.sim.getStructureDef(e)?.airDefence);
  const bases = c.own
    .filter((e) => e.kind === 'structure' && WORTH[e.typeId] !== undefined && !c.sim.getStructureDef(e)?.airDefence)
    .map((e) => ({ e, score: WORTH[e.typeId] - 40 * guards.filter((g) => distance(middleOf(g), middleOf(e)) <= 12).length }))
    .sort((a, b) => b.score - a.score || a.e.id - b.e.id);
  for (const { e } of bases.slice(0, 5)) {
    const m = middleOf(e);
    for (let r = 3; r <= 8; r++)
      for (const [dx, dy] of [[-1, 0], [0, 1], [1, 0], [0, -1], [-1, 1], [1, 1], [1, -1], [-1, -1]]) {
        const at = { x: m.x + dx * r, y: m.y + dy * r };
        if (c.sim.canPlaceStructureIgnoringFunds(c.nationId, typeId, at)) return { at, base: e };
      }
  }
  return null;
}

function president(c: Crisis): NextStep | null {
  const { view } = c;
  if (view.offer) return open('Answer their offer of peace', 'peace', 'peace');
  const aim = betterAim(botContext(c));
  if (aim) return step(`${view.aim ? 'Change' : 'Set'} the war aim: ${AIM_WORDS[aim].name}`, { type: 'SET_AIM', aim }, 'aim');
  if (view.hyperReadyAt <= view.tick) {
    const t = targetsOf(c).find((q) => q.e.kind === 'structure');
    if (t) return step(`Hypersonic strike on ${nameOf(c, t.e)}`, { type: 'USE_POWER', powerId: 'hypersonic', target: middleOf(t.e) }, 'hypersonic');
  }
  // The neighbour nearest to its next yes.
  const near = view.states
    .map((s) => ({ s, act: nextGrant(s.grant[c.side]) }))
    .filter((q): q is { s: (typeof view.states)[number]; act: 'overflight' | 'base' | 'supply' } => q.act !== null && q.s.grant[1 - c.side] < 2)
    .map((q) => ({ ...q, missing: ASK_NEEDS[q.act]! - q.s.standing[c.side] }))
    .sort((a, b) => a.missing - b.missing);
  for (const { s, act } of near) {
    const words = { overflight: 'let you fly over', base: 'open its bases', supply: 'supply your forces' }[act];
    const yes = offer(c, `Ask ${s.name} to ${words}`, { type: 'ASK_STATE', stateId: s.id, act }, act === 'base' ? 'ask_base' : 'envoy');
    if (yes) return yes;
  }
  const leaving = view.states.find((s) => s.endsAt[c.side] >= 0) ?? near.find((q) => q.missing > 0)?.s;
  const envoy = leaving && offer(c, `Send an envoy to ${leaving.name}`, { type: 'ASK_STATE', stateId: leaving.id, act: 'envoy' }, 'envoy');
  if (envoy) return envoy;
  const host = view.states.filter((s) => s.grant[1 - c.side] >= 2).sort((a, b) => a.standing[1 - c.side] - b.standing[1 - c.side])[0];
  return host ? offer(c, `Warn ${host.name}: it hosts them`, { type: 'ASK_STATE', stateId: host.id, act: 'warn' }, 'envoy') : null;
}

function finance(c: Crisis): NextStep | null {
  const { view } = c;
  const asked = view.requests.find((r) => r.chair === CHAIR_FINANCE && r.ask === 'money' && r.forChair !== 0);
  if (asked && view.treasury >= 100) {
    const amount = Math.min(MONEY_ASK_CREDITS, view.treasury);
    return step(`Give ${CHAIR_SHORT[asked.forChair]} ${money(amount)}: they asked`, { type: 'GRANT_FUNDS', chair: asked.forChair, amount }, 'grant');
  }
  if (view.states.filter((s) => s.pact[c.side]).length < PACT.most)
    for (const s of [...view.states].sort((a, b) => b.standing[c.side] - a.standing[c.side])) {
      const trade = s.pact[c.side] ? null : offer(c, `Trade with ${s.name}`, { type: 'TRADE_PACT', stateId: s.id, on: true }, 'trade');
      if (trade) return trade;
    }
  // Aid where it opens the next door at once.
  for (const s of view.states) {
    const next = nextGrant(s.grant[c.side]);
    const missing = next && s.grant[1 - c.side] < 2 ? ASK_NEEDS[next]! - s.standing[c.side] : 0;
    const tier = AID_TIERS.findIndex((t) => t.standing >= missing);
    const aid = missing > 0 && tier >= 0 ? offer(c, `Aid for ${s.name}, ${money(AID_TIERS[tier].cost)}: it wavers`, { type: 'SEND_AID', stateId: s.id, tier }, 'aid') : null;
    if (aid) return aid;
  }
  if (view.treasury < 1_000) return null;
  const poorest = [...SERVICE_CHAIRS].sort((a, b) => purseOf(c, a) - purseOf(c, b))[0];
  const amount = Math.floor(view.treasury / 200) * 100;
  return step(`Give ${CHAIR_SHORT[poorest]} ${money(amount)}: it has the least`, { type: 'GRANT_FUNDS', chair: poorest, amount: Math.min(5_000, amount) }, 'grant');
}

function defence(c: Crisis): NextStep | null {
  const hurt = damaged(c).filter((e) => !e.repairing && share(e) < 0.9);
  if (hurt.length) return step(hurt.length === 1 ? `Repair ${nameOf(c, hurt[0])}` : `Repair ${hurt.length} damaged places`, { type: 'REPAIR', structureIds: hurt.map((e) => e.id), enabled: true }, 'repair_all');
  const purse = purseOf(c, CHAIR_DEFENCE);
  const tree = c.sim.findPlayer(c.nationId)?.techTree.structures;
  for (const id of ['sam_medium', 'sam_point'] as const) {
    // A magazine refills from the same purse: some of it stays.
    if (!tree || purse < tree[id].cost + 800) continue;
    const spot = batterySpot(c, id);
    if (spot) return step(`${tree[id].name} beside ${nameOf(c, spot.base)}`, { type: 'BUILD_STRUCTURE', structureTypeId: id, position: spot.at }, id);
  }
  return askMoney(c, 800);
}

function sendUnits(c: Crisis, units: readonly Entity[], to: TilePos, text: string): NextStep | null {
  // Those that fight or are on their way there need no second order.
  const away = units.filter((e) => distance(tileOf(e), to) > 5 && e.order !== 'attack' && !(e.moveTarget && distance(e.moveTarget, to) <= 12)).slice(0, 60);
  return away.length ? step(text, { type: 'MOVE', unitIds: away.map((e) => e.id), target: { x: to.x, y: to.y }, attackMove: true }) : null;
}

function ground(c: Crisis): NextStep | null {
  const asked = request(c);
  const land = c.own.filter((e) => e.kind === 'unit' && !e.naval && e.layer === 'ground' && e.transportId === null && c.sim.getUnitDef(e)?.duty === CHAIR_GROUND);
  if (asked && (asked.ask === 'hold' || asked.ask === 'land')) {
    const near = [...land].sort((a, b) => distance(tileOf(a), asked.target) - distance(tileOf(b), asked.target)).slice(0, 12);
    const go = sendUnits(c, near, asked.target, `${ASK_WORDS[asked.ask].short}: ${placeName(c, asked.target)}`);
    if (go) return go;
  }
  // A shore, a post, a host or a damaged base that nobody stands at.
  const move = botOrders(c, thinkGround).find((o) => o.type === 'MOVE');
  if (move) return step(`Send ${move.unitIds.length} to guard ${placeName(c, move.target)}`, move);
  for (const [id, text] of [['tanks', 'Order a tank'], ['infantry', 'Train a squad']] as const) {
    const card = cardOf(CHAIR_GROUND, id)!;
    if (card.off(c)) continue;
    const base = buildersOf(c, id === 'tanks' ? 'heavy_tank' : 'rifleman')[0];
    return press(c, `${text} at ${nameOf(c, base)}`, id);
  }
  const abroad = cardOf(CHAIR_GROUND, 'landing_group')!;
  return (abroad.off(c) ? null : press(c, 'Order a landing group', 'landing_group')) ?? askMoney(c, buildersOf(c, 'rifleman').length ? 700 : (priceOf(c, abroad) ?? 700));
}

function navy(c: Crisis): NextStep | null {
  const ships = c.own.filter((e) => e.kind === 'unit' && e.naval && c.sim.getUnitDef(e)?.duty === CHAIR_NAVY);
  const asked = request(c);
  if (asked && asked.ask !== 'strike') {
    const go = sendUnits(c, ships.filter((e) => e.typeId !== 'carrier'), asked.target, `${ASK_WORDS[asked.ask].short}: ${placeName(c, asked.target)}`);
    if (go) return go;
  }
  const strike = attack(c, asked?.ask === 'strike' ? asked.target : null);
  if (asked && strike) return strike;
  const closed = c.view.lanes.findIndex((l) => l.closed[c.side]);
  if (closed >= 0) {
    const lane = c.view.def.lanes[closed];
    const far = ships.filter((e) => e.typeId !== 'carrier' && !inLane(e, lane));
    const go = sendUnits(c, far, lane, `Send the fleet to open ${lane.name}`);
    if (go) return go;
  }
  return (strike?.act.do === 'command' ? strike : null) ?? press(c, 'Order a missile boat', 'missile_boat') ?? askMoney(c, 600) ?? strike;
}

function air(c: Crisis): NextStep | null {
  const asked = request(c);
  const order = asked?.ask === 'strike' ? asked.target : null;
  const refill = refillAir(c);
  // What arrives with a wave that is under way, and what a friend asked for, comes first; then the store; then a wave of its own.
  const go = attack(c, order);
  const sends = go?.act.do === 'command' ? go.act.cmds[0] : null;
  if (sends && (order || !refill || (sends.type === 'LAUNCH' && sends.withId !== undefined))) return go;
  if (refill) return refill;
  if (asked?.ask === 'cover' && ready(c, 'fighter') >= 2) {
    const plan = planAttack(c, 'fighter', asked.target, 2);
    if (plan) return step(`Fighters over ${plan.place}`, { type: 'LAUNCH', sourceIds: plan.sourceIds, weapon: 'fighter', count: 2, target: asked.target }, 'patrol');
  }
  return askMoney(c, 420) ?? go;
}

/** What the Air Forces keep in store, and what they buy at once when less is left. */
const KEEP: readonly { item: StockId; least: number; lot: number }[] = [
  { item: 'drone', least: 6, lot: 6 },
  { item: 'cruise', least: 2, lot: 4 },
  { item: 'ballistic', least: 2, lot: 2 },
];
function refillAir(c: Crisis): NextStep | null {
  const purse = purseOf(c, CHAIR_AIR);
  for (const { item, least, lot } of KEEP) {
    if (c.view.stock[item] >= least || purse < STOCK[item].cost * lot || !launchers(c, item).length) continue;
    return step(`Buy ${countOf(lot, item)}: ${c.view.stock[item] ? `only ${c.view.stock[item]} in store` : 'the store is empty'}`, { type: 'BUY', item, count: lot }, 'buy');
  }
  return null;
}

function special(c: Crisis): NextStep | null {
  for (const crew of c.view.crews) {
    const go = offer(c, `Bring the crew near ${placeName(c, crew)} home`, { type: 'RUN_OP', op: 'rescue', targetId: crew.id, target: { x: crew.x, y: crew.y } }, 'rescue');
    if (go) return go;
  }
  const asked = request(c);
  const wanted = asked && foeAt(c, asked.target, true);
  // The bot knows which ways are quiet.
  const raid = wanted ? undefined : botOrders(c, thinkSpecial).find((o) => o.type === 'RUN_OP' && o.op === 'sabotage');
  const prey = raid?.type === 'RUN_OP' ? c.foes.find((e) => e.id === raid.targetId) : undefined;
  if (raid && prey) return step(`Sabotage ${nameOf(c, prey)}`, raid, 'sabotage');
  const go = wanted && offer(c, `Sabotage ${nameOf(c, wanted)}`, { type: 'RUN_OP', op: 'sabotage', targetId: wanted.id, target: middleOf(wanted) }, 'sabotage');
  if (go) return go;
  return askMoney(c, OPS.sabotage.cost);
}

function intel(c: Crisis): NextStep | null {
  const asked = request(c);
  const look = asked?.ask === 'scout' ? offer(c, `Satellite over ${placeName(c, asked.target)}`, { type: 'RUN_OP', op: 'satellite', target: { ...asked.target } }, 'satellite') : null;
  if (look) return look;
  if (c.view.contacts.filter((q) => q.typeId.endsWith('_launcher')).length < 3) {
    const garrison = c.foes.find((e) => e.typeId === 'missile_garrison' || e.typeId === 'forward_base');
    const trace = garrison && !c.view.ops.some((o) => o.op === 'trace') && offer(c, `Trace launchers near ${nameOf(c, garrison)}`, { type: 'RUN_OP', op: 'trace', target: middleOf(garrison) }, 'trace');
    if (trace) return trace;
  }
  for (const s of c.view.states) {
    const sway = s.grant[1 - c.side] >= 2 ? offer(c, `Influence in ${s.name}: it hosts them`, { type: 'RUN_OP', op: 'influence', stateId: s.id }, 'influence') : null;
    if (sway) return sway;
  }
  return askMoney(c, OPS.trace.cost);
}

const STEPS: Readonly<Record<number, (c: Crisis) => NextStep | null>> = {
  [CHAIR_PRESIDENT]: president,
  [CHAIR_DEFENCE]: defence,
  [CHAIR_FINANCE]: finance,
  [CHAIR_GROUND]: ground,
  [CHAIR_NAVY]: navy,
  [CHAIR_AIR]: air,
  [CHAIR_SPECIAL]: special,
  [CHAIR_INTEL]: intel,
};

/** What this chair should do now, or null when waiting is right. */
export const nextStep = (c: Crisis): NextStep | null => (chairIndex(c.chair) < 0 || c.sim.state.phase !== 'running' ? null : (STEPS[c.chair]?.(c) ?? null));
