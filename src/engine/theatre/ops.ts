/**
 * Operations of a World Crisis (docs/theatre-design.md, section 12): teams that go by helicopter, and what Intelligence does from
 * afar. Each is paid when it is ordered and decided by one roll at its end.
 */
import {
  ALERT,
  CALL,
  CHAIR_INTEL,
  CHAIR_SPECIAL,
  COUNTER_SPY,
  DECOY,
  DIG_IN,
  ENGINEERS,
  FLIGHTS,
  INFLUENCE,
  LANE_WEIGHTS,
  LISTEN,
  MUSTER,
  RESUPPLY,
  BATTERIES,
  MARK,
  MAX_FLIGHTS_PER_SIDE,
  OPS,
  OPS_AT_ONCE,
  OP_IDS,
  RAID_SOURCES,
  SABOTAGE,
  SATELLITE,
  SONAR,
  SPOT,
  THEATRE_STRUCTURES,
  TRACE,
  WILL,
  WILL_START,
  chairIndex,
  type OpId,
  type TheatreStructureId,
} from '@/config/theatre';
import { ZONE_HOME } from '@/config/theatre/zones';
import type { RunOpCommand, TilePos } from '@/shared/types';
import type { UnitDefinition } from '@/config/units';
import { clampInt } from '../math';
import { SUBTILES_PER_TILE as S, entityCenter, isTerrainNavigable, isTerrainPassable, type Entity } from '../types';
import { distSqTo, tileAt, tileCentre, within, works, type Field } from './field';
import { addFlight, knownEnemy, noteContact, pathLength, ticksFor } from './flights';
import { move, overfly } from './states';
import { otherSide, type Operation, type SideIndex } from './state';
import { guards, isTroop } from './troops';

export type OpOrder = Pick<RunOpCommand, 'op' | 'stateId' | 'targetId' | 'target'>;

const TICKS_A_SECOND = 20;

interface OpPlan {
  op: OpId;
  state: number;
  targetId: number | null;
  target: TilePos;
  /** Where the team starts, and how long it flies; null = nobody flies. */
  from: { e: Entity; ticks: number } | null;
}

const isTile = (field: Field, t: unknown): t is TilePos => {
  const { x, y } = (t ?? {}) as Partial<TilePos>;
  return Number.isInteger(x) && Number.isInteger(y) && x! >= 0 && y! >= 0 && x! < field.host.state.width && y! < field.host.state.height;
};
const isDry = (field: Field, { x, y }: TilePos): boolean => isTerrainPassable(field.host.state.tiles[y * field.host.state.width + x]);

/** Ground where a side's own people can put something up: its home, or a state that opened its bases to it. */
function isFriendly(field: Field, side: SideIndex, { x, y }: TilePos): boolean {
  if (field.zoneAt(x, y) === ZONE_HOME[side]) return true;
  const i = field.stateAt(x, y);
  return i >= 0 && field.s.states[i].grant[side] >= 2;
}

const laneAt = (field: Field, { x, y }: TilePos): number => field.s.def.lanes.findIndex((l) => (l.x - x) ** 2 + (l.y - y) ** 2 <= l.radius ** 2);

/** The nearest base or ship a team can start from. */
function startFor(field: Field, side: SideIndex, to: TilePos): { e: Entity; ticks: number } | null {
  const at = tileCentre(to);
  let best: Entity | null = null;
  for (const e of field.host.state.entities) if (RAID_SOURCES.includes(e.typeId) && field.sideOf(e) === side && works(e) && (!best || distSqTo(e, at.x, at.y) < distSqTo(best, at.x, at.y))) best = e;
  if (!best) return null;
  const way = pathLength(entityCenter(best), null, to);
  return way <= FLIGHTS.raid_helo.rangeTiles * S ? { e: best, ticks: ticksFor(way, 'raid_helo') } : null;
}

/** What a RUN_OP would do, or why it is refused (a string). The one place with its rules. */
export function planOp(field: Field, side: SideIndex, roles: number, cmd: OpOrder): OpPlan | string {
  const { s, tick } = field;
  const op: unknown = cmd.op;
  if (!(OP_IDS as readonly unknown[]).includes(op)) return 'No such operation';
  const id = op as OpId;
  const spec = OPS[id];
  const own = s.sides[side];
  if ((spec.chair & roles) === 0) return 'Another service does that';
  if (own.purses[chairIndex(spec.chair)] < spec.cost) return 'Not enough in your purse';
  if (tick < own.opAt[OP_IDS.indexOf(id)]) return `Ready again in ${Math.ceil((own.opAt[OP_IDS.indexOf(id)] - tick) / TICKS_A_SECOND)} s`;
  if (!spec.everyTicks && s.ops.filter((o) => o.side === side && OPS[o.op].chair === spec.chair && !OPS[o.op].everyTicks).length >= OPS_AT_ONCE) return `At most ${OPS_AT_ONCE} operations at a time`;
  const plan: OpPlan = { op: id, state: -1, targetId: null, target: s.def.sides[side].home, from: null };
  switch (id) {
    case 'counter_spy':
      return own.guardUntil > tick || s.ops.some((o) => o.side === side && o.op === id) ? 'Your counter-spies are at work' : plan;
    case 'alert': {
      if (!isTile(field, cmd.target)) return 'Off the map';
      plan.target = { x: cmd.target.x, y: cmd.target.y };
      const { alert } = own;
      return alert.untilTick > tick && alert.x === plan.target.x && alert.y === plan.target.y ? 'They are on alert there' : plan;
    }
    case 'call': {
      plan.state = s.def.states.findIndex((n) => n.id === cmd.stateId);
      if (plan.state < 0) return 'Choose a neighbour';
      return s.states[plan.state].standing[side] >= CALL.upTo ? 'They could not think better of us' : plan;
    }
    case 'convoy': {
      if (!isTile(field, cmd.target)) return 'Off the map';
      const lane = laneAt(field, cmd.target);
      if (lane < 0) return 'Choose a sea lane';
      plan.target = { x: s.def.lanes[lane].x, y: s.def.lanes[lane].y };
      return (s.closed[lane] >> side) & 1 ? 'That lane is closed to us' : plan;
    }
    case 'dig_in': {
      if (!isTile(field, cmd.target)) return 'Off the map';
      plan.target = { x: cmd.target.x, y: cmd.target.y };
      if (!isFriendly(field, side, plan.target)) return 'Only at home or in a state that opened its bases to you';
      const at = tileCentre(plan.target);
      const here = field.host.state.entities.filter((e) => isTroop(e) && field.sideOf(e) === side && within(distSqTo(e, at.x, at.y), DIG_IN.withinTiles)).length;
      if (here < DIG_IN.units) return `Needs ${DIG_IN.units} of your troops there`;
      const { dugIn } = own;
      return dugIn.untilTick > tick && (dugIn.x - plan.target.x) ** 2 + (dugIn.y - plan.target.y) ** 2 <= DIG_IN.withinTiles ** 2 ? 'They are dug in there' : plan;
    }
    case 'muster': {
      if (!isTile(field, cmd.target)) return 'Off the map';
      plan.target = { x: cmd.target.x, y: cmd.target.y };
      const at = tileCentre(plan.target);
      const { entities } = field.host.state;
      if (!isFriendly(field, side, plan.target) || !entities.some((e) => e.kind === 'structure' && works(e) && field.sideOf(e) === side && within(distSqTo(e, at.x, at.y), MUSTER.withinTiles))) return 'Choose a base of yours that works';
      return entities.filter((e) => isTroop(e) && field.sideOf(e) === side).length >= MUSTER.upTo ? 'There are troops enough' : plan;
    }
    case 'resupply': {
      const e = field.host.entity(cmd.targetId ?? -1);
      const id = e && field.host.defOf(e)?.airDefence;
      if (!e?.battery || !id || e.kind !== 'structure' || field.sideOf(e) !== side || !works(e)) return 'Choose a battery of yours that works';
      if (e.battery.rounds >= BATTERIES[id].magazine) return 'It is full';
      plan.targetId = e.id;
      plan.target = tileAt(entityCenter(e));
      return plan;
    }
    case 'sonar': {
      if (!isTile(field, cmd.target)) return 'Off the map';
      plan.target = { x: cmd.target.x, y: cmd.target.y };
      if (!isTerrainNavigable(field.host.state.tiles[plan.target.y * field.host.state.width + plan.target.x])) return 'Only at sea';
      const at = tileCentre(plan.target);
      return field.host.state.entities.some((e) => LANE_WEIGHTS[e.typeId] && e.hp > 0 && field.sideOf(e) === side && within(distSqTo(e, at.x, at.y), SONAR.withinTiles)) ? plan : 'Needs a ship of yours near it';
    }
    case 'engineers': {
      const e = field.host.entity(cmd.targetId ?? -1);
      if (!e || e.kind !== 'structure' || e.hp <= 0 || !e.complete || field.sideOf(e) !== side) return 'Choose a base of yours';
      if (e.hp >= e.maxHp && e.downUntil === undefined) return 'Nothing is damaged there';
      plan.targetId = e.id;
      plan.target = tileAt(entityCenter(e));
      return plan;
    }
    case 'confirm':
    case 'guide': {
      const c = own.contacts.find((o) => o.id === cmd.targetId);
      if (!c) return 'Nobody knows where that is';
      const base = c.typeId in THEATRE_STRUCTURES;
      if (id === 'confirm' && base) return 'Choose a ship or a launcher';
      if (id === 'guide' && !base) return 'Choose an enemy base';
      if (id === 'guide' && !s.watches.some((w) => w.side === side && w.team && (w.x - c.x) ** 2 + (w.y - c.y) ** 2 <= MARK.teamTiles ** 2)) return 'No team of yours watches it';
      if (s.marks.some((m) => m.side === side && m.id === c.id) || s.ops.some((o) => o.side === side && o.op === id && o.targetId === c.id)) return 'It is marked already';
      plan.targetId = c.id;
      plan.target = { x: c.x, y: c.y };
      return plan;
    }
    case 'influence': {
      plan.state = s.def.states.findIndex((n) => n.id === cmd.stateId);
      if (plan.state < 0) return 'Choose a neighbour';
      const site = s.def.sites.find((q) => q.stateId === cmd.stateId);
      if (site) plan.target = { x: site.x, y: site.y };
      return s.ops.some((o) => o.side === side && o.op === id && o.state === plan.state) ? 'Your people are at work there' : plan;
    }
    case 'sabotage': {
      const known = Number.isInteger(cmd.targetId) ? knownEnemy(field, side, cmd.targetId!) : null;
      const typeId = field.host.entity(cmd.targetId ?? -1)?.typeId ?? own.contacts.find((c) => c.id === cmd.targetId)?.typeId ?? '';
      if (!known || !(typeId in THEATRE_STRUCTURES)) return 'Choose an enemy base';
      if (THEATRE_STRUCTURES[typeId as TheatreStructureId].tech) return 'A post is taken, not sabotaged';
      if (s.ops.some((o) => o.side === side && o.op === id && o.targetId === cmd.targetId)) return 'A team is on its way there';
      plan.targetId = cmd.targetId!;
      plan.target = known.tile;
      break;
    }
    case 'rescue': {
      const crew = s.crews.find((c) => c.side === side && c.id === cmd.targetId);
      if (!crew) return 'No crew is waiting there';
      if (s.ops.some((o) => o.side === side && o.op === id && o.targetId === crew.id)) return 'A team is on its way there';
      plan.targetId = crew.id;
      plan.target = { x: crew.x, y: crew.y };
      break;
    }
    default: {
      if (!isTile(field, cmd.target)) return 'Off the map';
      plan.target = { x: cmd.target.x, y: cmd.target.y };
      if (id === 'satellite' && tick < own.satelliteAt) return 'The satellite is not back yet';
      if (id === 'spot' && !isDry(field, plan.target)) return 'A team needs ground under its feet';
      if (id === 'decoy' && !(isDry(field, plan.target) && isFriendly(field, side, plan.target))) return 'Only at home or in a state that opened its bases to you';
    }
  }
  if (!spec.flies) return plan;
  plan.from = startFor(field, side, plan.target);
  if (!plan.from) return 'Too far for your helicopters';
  if (s.flights.filter((f) => f.side === side).length >= MAX_FLIGHTS_PER_SIDE) return 'Too many of your flights are in the air';
  if (id !== 'rescue') return plan;
  const until = s.crews.find((c) => c.id === plan.targetId)!.untilTick;
  return tick + FLIGHTS.raid_helo.prepareTicks + plan.from.ticks + spec.ticks >= until ? 'They cannot be reached in time' : plan;
}

export function runOp(field: Field, side: SideIndex, roles: number, cmd: OpOrder): void {
  const plan = planOp(field, side, roles, cmd);
  if (typeof plan === 'string') return;
  const { s, tick } = field;
  const spec = OPS[plan.op];
  s.sides[side].purses[chairIndex(spec.chair)] -= spec.cost;
  const id = s.nextId++;
  let endTick = tick + spec.ticks;
  if (plan.from) {
    const { e, ticks } = plan.from;
    const arriveAt = tick + FLIGHTS.raid_helo.prepareTicks + ticks;
    endTick = arriveAt + spec.ticks;
    addFlight(field, side, 'raid_helo', entityCenter(e), e.id, 1, ticks, { target: plan.target, targetId: null, via: null, arriveAt }, id);
    overfly(field, side, 'raid_helo', entityCenter(e), null, plan.target);
  }
  if (spec.everyTicks) s.sides[side].opAt[OP_IDS.indexOf(plan.op)] = tick + spec.everyTicks;
  if (plan.op === 'satellite') s.sides[side].satelliteAt = tick + SATELLITE.everyTicks;
  s.ops.push({ id, op: plan.op, side, state: plan.state, targetId: plan.targetId, target: plan.target, startTick: tick, endTick });
}

// --- how they end ----------------------------------------------------------------------------

const chairOf = (o: Operation): number => OPS[o.op].chair;

/** What success brings; false when there was nothing left to do it to. */
function succeed(field: Field, o: Operation): boolean {
  const { s, tick, host } = field;
  const enemy = otherSide(o.side);
  const own = s.sides[o.side];
  switch (o.op) {
    case 'sabotage': {
      const e = host.entity(o.targetId ?? -1);
      if (!e || e.hp <= 0 || field.sideOf(e) !== enemy) return false;
      host.cripple(e, SABOTAGE.damagePct, o.side);
      e.downUntil = tick + SABOTAGE.downTicks;
      field.loseWill(enemy, 'bases', WILL.sabotaged);
      noteContact(field, o.side, e, own.contacts.find((c) => c.id === e.id)?.site ?? false);
      return true;
    }
    case 'spot':
      s.watches.push({ side: o.side, ...o.target, radiusTiles: SPOT.radiusTiles, team: true, untilTick: tick + SPOT.ticks });
      return true;
    case 'rescue': {
      if (!s.crews.some((c) => c.id === o.targetId)) return false;
      s.crews = s.crews.filter((c) => c.id !== o.targetId);
      own.will = Math.min(WILL_START, own.will + WILL.crewHome);
      field.tell(o.side, CHAIR_SPECIAL, 'crew_home', { ...o.target });
      return true;
    }
    case 'satellite':
      s.watches.push({ side: o.side, ...o.target, radiusTiles: SATELLITE.radiusTiles, team: false, untilTick: tick + SATELLITE.ticks });
      return true;
    case 'trace': {
      const at = tileCentre(o.target);
      const found = host.state.entities
        .filter((e) => e.kind === 'unit' && e.hp > 0 && !e.naval && field.sideOf(e) === enemy && (host.defOf(e) as UnitDefinition | undefined)?.stealth && within(distSqTo(e, at.x, at.y), TRACE.withinTiles))
        .sort((a, b) => distSqTo(a, at.x, at.y) - distSqTo(b, at.x, at.y) || a.id - b.id)
        .slice(0, TRACE.launchers);
      for (const e of found) noteContact(field, o.side, e);
      return found.length > 0;
    }
    case 'influence': {
      const n = s.states[o.state];
      n.standing[o.side] = clampInt(n.standing[o.side] + INFLUENCE.own, -100, 100);
      n.standing[enemy] = clampInt(n.standing[enemy] - INFLUENCE.enemy, -100, 100);
      return true;
    }
    case 'decoy': {
      const id = -(s.nextId++ + 1);
      s.decoys.push({ id, side: o.side, ...o.target, untilTick: tick + DECOY.ticks });
      const typeId = DECOY.types[s.prng.nextInt(DECOY.types.length)];
      const { contacts } = s.sides[enemy];
      const i = contacts.findIndex((c) => c.id > id);
      contacts.splice(i < 0 ? contacts.length : i, 0, { id, typeId, ...o.target, tick, hpPct: 100, site: false });
      return true;
    }
    case 'counter_spy':
      own.guardUntil = tick + COUNTER_SPY.ticks;
      return true;
    case 'alert':
      own.alert = { ...o.target, untilTick: tick + ALERT.ticks };
      return true;
    case 'call':
      move(field, o.state, o.side, CALL.gain);
      return true;
    case 'convoy': {
      const lane = laneAt(field, o.target);
      if ((s.closed[lane] >> o.side) & 1) return false;
      host.state.players[o.side].credits += s.def.lanes[lane].convoy;
      return true;
    }
    case 'dig_in':
      own.dugIn = { ...o.target, untilTick: tick + DIG_IN.ticks };
      return true;
    case 'muster': {
      let come = 0;
      for (let i = 0; i < MUSTER.count; i++) if (host.deliver(o.side, MUSTER.typeId, o.target)) come++;
      return come > 0;
    }
    case 'resupply': {
      const e = host.entity(o.targetId ?? -1);
      const id = e && host.defOf(e)?.airDefence;
      if (!e?.battery || !id || !works(e) || field.sideOf(e) !== o.side) return false;
      e.battery.rounds = Math.min(BATTERIES[id].magazine, e.battery.rounds + RESUPPLY.rounds);
      return true;
    }
    case 'listen':
      s.watches.push({ side: o.side, ...o.target, radiusTiles: LISTEN.radiusTiles, team: false, untilTick: tick + LISTEN.ticks });
      return true;
    case 'sonar':
      s.watches.push({ side: o.side, ...o.target, radiusTiles: SONAR.radiusTiles, team: false, untilTick: tick + SONAR.ticks });
      return true;
    case 'engineers': {
      const e = host.entity(o.targetId ?? -1);
      if (!e || e.hp <= 0 || field.sideOf(e) !== o.side) return false;
      e.hp = Math.min(e.maxHp, e.hp + Math.floor((e.maxHp * ENGINEERS.mendPct) / 100));
      e.downUntil = undefined;
      return true;
    }
    case 'confirm':
    case 'guide': {
      const e = host.entity(o.targetId ?? 0);
      if (!e || e.hp <= 0 || field.sideOf(e) !== enemy) {
        // Whoever looks this closely sees a false launcher for what it is.
        own.contacts = own.contacts.filter((c) => c.id !== o.targetId);
        return false;
      }
      s.marks.push({ side: o.side, id: e.id, untilTick: tick + MARK.ticks });
      return true;
    }
  }
}

function decide(field: Field, o: Operation): void {
  const { s, tick } = field;
  const enemy = otherSide(o.side);
  const spying = o.op === 'influence' || o.op === 'sabotage';
  const chance = OPS[o.op].chancePct - (spying && s.sides[enemy].guardUntil > tick ? COUNTER_SPY.lessPct : 0) - (o.op === 'sabotage' ? guards(field, enemy, o.target) : 0);
  const caught = s.prng.nextInt(100) >= chance;
  const ok = !caught && succeed(field, o);
  field.tell(o.side, chairOf(o), ok ? 'op_done' : 'op_failed', { ...o.target, id: o.op, ...(o.op === 'convoy' ? { n: s.def.lanes[laneAt(field, o.target)].convoy } : {}) });
  if (!caught || !spying) return;
  if (o.op === 'influence') {
    const n = s.states[o.state];
    n.standing[o.side] = clampInt(n.standing[o.side] - INFLUENCE.caught, -100, 100);
  }
  field.tell(enemy, CHAIR_INTEL, 'spy_caught', { ...o.target, id: o.op });
}

export function updateOps(field: Field): void {
  const { s, tick, host } = field;
  if (s.ops.length) {
    const over = new Set<Operation>();
    for (const o of s.ops) {
      // Without its helicopter over the place there is no team.
      const f = OPS[o.op].flies ? s.flights.find((q) => q.opId === o.id && q.phase !== 'back') : null;
      if (f === undefined) field.tell(o.side, CHAIR_SPECIAL, 'op_failed', { ...o.target, id: o.op });
      else if (tick < o.endTick) continue;
      else decide(field, o);
      over.add(o);
    }
    if (over.size) s.ops = s.ops.filter((o) => !over.has(o));
  }
  if (s.marks.some((m) => m.untilTick <= tick || !host.entity(m.id)?.hp)) s.marks = s.marks.filter((m) => m.untilTick > tick && !!host.entity(m.id)?.hp);
  if (s.watches.some((w) => w.untilTick <= tick)) s.watches = s.watches.filter((w) => w.untilTick > tick);
  if (s.decoys.length && tick % DECOY.renewTicks === 0) {
    s.decoys = s.decoys.filter((d) => {
      const c = s.sides[otherSide(d.side)].contacts.find((o) => o.id === d.id);
      if (c && d.untilTick > tick) c.tick = tick;
      else if (c) s.sides[otherSide(d.side)].contacts = s.sides[otherSide(d.side)].contacts.filter((o) => o !== c);
      // Somebody looked closely.
      else field.tell(d.side, CHAIR_INTEL, 'decoy_hit', { x: d.x, y: d.y, n: 0 });
      return !!c && d.untilTick > tick;
    });
  }
  for (const e of host.state.entities) if (e.downUntil !== undefined && e.downUntil <= tick) e.downUntil = undefined;
}

/** What came down there took false launchers with it. */
export function decoysStruck(field: Field, by: SideIndex, at: { x: number; y: number }, reachSq: number, n: number): void {
  const { s } = field;
  const gone = s.decoys.filter((d) => {
    const c = tileCentre(d);
    return d.side !== by && (c.x - at.x) ** 2 + (c.y - at.y) ** 2 <= reachSq;
  });
  if (!gone.length) return;
  s.decoys = s.decoys.filter((d) => !gone.includes(d));
  s.sides[by].contacts = s.sides[by].contacts.filter((c) => !gone.some((d) => d.id === c.id));
  for (const d of gone) field.tell(d.side, CHAIR_INTEL, 'decoy_hit', { x: d.x, y: d.y, n });
}

