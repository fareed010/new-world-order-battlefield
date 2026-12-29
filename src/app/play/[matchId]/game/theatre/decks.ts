/**
 * The decks of World Crisis: at most six cards a chair, all from one table (docs/theatre-design.md, section 17). A card says what
 * it costs, what stands ready and what a press does; the HUD draws them all the same way. Pure.
 */
import {
  MINES,
  CHAIR_AIR,
  CHAIR_DEFENCE,
  CHAIR_FINANCE,
  CHAIR_GROUND,
  CHAIR_INTEL,
  CHAIR_NAVY,
  CHAIR_PRESIDENT,
  CHAIR_SPECIAL,
  MAX_UNITS_PER_SIDE,
  DIG_IN,
  MUSTER,
  OPS,
  OP_IDS,
  OPS_AT_ONCE,
  PEACE,
  SIDE_NUMBERS,
  type AimId,
  type AskId,
  type FlightKind,
  type OpId,
  type StateAct,
  type StockId,
  type TheatreStructureId,
} from '@/config/theatre';
import { iconOf } from '@/app/arsenal';
import { THEATRE_ARMS, type SideArms } from '@/config/theatre/arms';
import type { Entity, LocalCommand } from '@/engine';
import type { StructureTypeId, TilePos, UnitTypeId } from '@/shared/types';
import { cabinetOf, countOf, distance, groundAt, isDown, launchers, middleOf, money, nameOf, placeName, purseOf, ready, refusal, secondsOf, share, tileOf, withThe, missing, type Crisis, type Foe, type OwnFace } from './view';
import { harmTo, harmWords, planAttack, planLines, raidOdds, raidWay, type AttackPlan } from './preview';
import { aimNow, clock } from './aimNow';

export type PanelKind = 'states' | 'money' | 'bases' | 'units' | 'lanes' | 'targets' | 'stores' | 'raids' | 'aims' | 'peace' | 'cabinet' | 'ask' | 'will';

/** What a press leads to. Commands go through the one way every order takes (GameController.issue). */
export type Act =
  | { do: 'command'; cmds: LocalCommand[]; said?: string }
  | { do: 'arm'; card: string; at?: TilePos }
  | { do: 'place'; typeId: StructureTypeId }
  | { do: 'panel'; panel: PanelKind }
  /** The places another chair can be asked about. */
  | { do: 'ask'; chair: number; ask: AskId }
  | { do: 'look'; at: TilePos; ids?: number[] }
  /** The Navy's money goes to new ships before damaged ones, or the other way round. */
  | { do: 'ships_first'; on: boolean }
  /** Into the seat of this unit. */
  | { do: 'ride'; id: number }
  /** The next click on an enemy sends an FPV drone. */
  | { do: 'drones' }
  | { do: 'mute'; name: string; seatId: string }
  | { do: 'remove'; name: string; seatId: string }
  | { do: 'why'; text: string };

export interface CrisisCard {
  id: string;
  label: string;
  /** The side's own weapon behind it, where there is one: the label says what it is for, this what it is. */
  own?(c: Crisis): OwnFace | null;
  /** CrisisIcon. */
  picture: string;
  /** What one press costs, or null when it costs nothing or the panel says. */
  cost: number | null;
  /** One line: what is ready, on the way or missing. */
  line(c: Crisis): string;
  /** Why it cannot be used now, or null. */
  off(c: Crisis): string | null;
  /** Seconds until it can be used again, for a card that is off for a time of its own. */
  back?(c: Crisis): number;
  press(c: Crisis): Act;
  /** For a card that wants a place. */
  aim?: Aim;
}
export interface Aim {
  /** What the strip above the deck asks for. */
  ask: string;
  /** The weapon, when it is an attack: count, way and defences are shown. */
  flight?: FlightKind;
  /** Radius drawn around the pointer, tiles. */
  radius: number;
  /** What it says about a place before the press: of the very order `fire` would give. */
  about(c: Crisis, at: TilePos, count: number, withId: number | null): { text: string; bad?: boolean }[];
  fire(c: Crisis, at: TilePos, count: number, withId: number | null): Act;
}

/** What the strip says of a place the order cannot go to: what is still to be chosen is no mistake, anything else is one. */
const unmet = (text: string): { text: string; bad?: boolean }[] => [/^Choose /.test(text) ? { text } : { text, bad: true }];
const why = (text: string): Act => ({ do: 'why', text });
const command = (cmd: LocalCommand, said?: string): Act => ({ do: 'command', cmds: [cmd], said });

// --- buying units ------------------------------------------------------------------------------

/** Own bases that build it, the nearest to where the player looks first. */
export function buildersOf(c: Crisis, unit: UnitTypeId): Entity[] {
  const me = c.sim.findPlayer(c.nationId);
  if (!me) return [];
  return c.own
    .filter((e) => e.kind === 'structure' && e.complete && !isDown(e) && c.sim.producedAt(me, e).includes(unit))
    .sort((a, b) => a.productionQueue.length - b.productionQueue.length || distance(middleOf(a), c.look) - distance(middleOf(b), c.look) || a.id - b.id);
}

function counts(c: Crisis, types: readonly UnitTypeId[]): { have: number; coming: number } {
  let have = 0;
  let coming = 0;
  for (const e of c.own) {
    if (e.kind === 'unit' && types.includes(e.typeId)) have++;
    for (const u of e.productionQueue) if (types.includes(u)) coming++;
  }
  return { have, coming };
}

/** Why no more units can be ordered, or null: the match drops what goes beyond the limit. */
export const armyFull = (c: Crisis, unit: UnitTypeId): string | null => (c.sim.unitRoom(c.nationId, unit) > 0 ? null : `Army full: ${Math.min(MAX_UNITS_PER_SIDE, c.sim.unitsOf(c.nationId))} of ${MAX_UNITS_PER_SIDE}`);

/** What a card counts beside what it orders: what the side began with is in service too. */
const OF_THE_KIND: Readonly<Record<string, readonly UnitTypeId[]>> = { tanks: ['light_tank'] };

const armsHere = (c: Crisis) => THEATRE_ARMS[c.view.def.sides[c.side].countryId];
/** A squad of two types is called after the first, which is most of it: both names are too long for a card. */
function ownUnits(c: Crisis, types: readonly UnitTypeId[]): OwnFace | null {
  const arms = armsHere(c)?.units;
  const first = arms?.[types[0] as keyof SideArms['units']];
  const def = c.sim.findPlayer(c.nationId)?.techTree.units[types[0]];
  return first && def ? { icon: iconOf(def), short: first.short, ...(types.length === 1 && { name: first.name, trait: def.native?.trait }) } : null;
}

function train(id: string, label: string, chair: number, batch: readonly { unit: UnitTypeId; count: number }[]): CrisisCard {
  const types = batch.map((b) => b.unit);
  const costIn = (c: Crisis) => batch.reduce((n, b) => n + (c.sim.findPlayer(c.nationId)?.techTree.units[b.unit]?.cost ?? 0) * b.count, 0);
  const card: CrisisCard = {
    id,
    label,
    own: (c) => ownUnits(c, types),
    picture: types[0],
    cost: null,
    line(c) {
      const { have, coming } = counts(c, [...types, ...(OF_THE_KIND[id] ?? [])]);
      return card.off(c) ?? (coming ? `${have} now, ${coming} coming` : `${have} in service`);
    },
    off(c) {
      return buildersOf(c, types[0]).length === 0 ? 'No base builds it' : (armyFull(c, types[0]) ?? missing(c, chair, costIn(c)));
    },
    press(c) {
      const no = card.off(c);
      if (no) return why(no);
      const base = buildersOf(c, types[0])[0];
      return {
        do: 'command',
        cmds: batch.map((b) => ({ type: 'BUILD_UNIT', producerId: base.id, unitTypeId: b.unit, count: b.count })),
        said: `${card.own?.(c)?.name ?? label}: ordered at ${nameOf(c, base)}`,
      };
    },
  };
  return card;
}

/** The price of a card that has one: units and buildings take it from the side's tree. */
export function priceOf(c: Crisis, card: CrisisCard): number | null {
  if (card.cost !== null) return card.cost;
  const batch = TRAINED[card.id];
  const tree = c.sim.findPlayer(c.nationId)?.techTree;
  if (batch) return batch.reduce((n, b) => n + (tree?.units[b.unit]?.cost ?? 0) * b.count, 0);
  return tree?.structures[card.id]?.cost ?? null;
}

const TRAINED: Readonly<Record<string, readonly { unit: UnitTypeId; count: number }[]>> = {
  infantry: [
    { unit: 'rifleman', count: 4 },
    { unit: 'rocket_trooper', count: 2 },
  ],
  tanks: [{ unit: 'heavy_tank', count: 1 }],
  artillery: [{ unit: 'artillery', count: 1 }],
  landing_group: [{ unit: 'landing_group', count: 1 }],
  missile_boat: [{ unit: 'missile_boat', count: 1 }],
  destroyer: [{ unit: 'destroyer', count: 1 }],
  submarine: [{ unit: 'submarine', count: 1 }],
};
const trained = (id: string, label: string, chair: number) => train(id, label, chair, TRAINED[id]);

// --- building ----------------------------------------------------------------------------------

function build(id: StructureTypeId, label: string): CrisisCard {
  const card: CrisisCard = {
    id,
    label,
    own(c) {
      const arms = armsHere(c)?.structures[id as keyof SideArms['structures']];
      return arms ? { icon: `${id}@${armsHere(c)!.nation}`, short: arms.short, name: arms.name, trait: SIDE_NUMBERS[c.view.def.sides[c.side].countryId]?.structures[id as TheatreStructureId]?.trait } : null;
    },
    picture: id,
    cost: null,
    line(c) {
      const have = c.own.filter((e) => e.typeId === id).length;
      return card.off(c) ?? (have ? `${have} standing` : 'None yet');
    },
    off: (c) => missing(c, CHAIR_DEFENCE, c.sim.findPlayer(c.nationId)?.techTree.structures[id]?.cost ?? 0),
    press: (c) => (card.off(c) ? why(card.off(c)!) : { do: 'place', typeId: id }),
  };
  return card;
}

export const damaged = (c: Crisis) => c.own.filter((e) => e.kind === 'structure' && e.complete && e.hp < e.maxHp).sort((a, b) => share(a) - share(b) || a.id - b.id);

const REPAIR_ALL: CrisisCard = {
  id: 'repair_all',
  label: 'Repair all',
  picture: 'cmd_repair',
  cost: null,
  line(c) {
    const all = damaged(c);
    const at = all.filter((e) => e.repairing).length;
    return all.length === 0 ? 'Everything stands' : `${all.length} damaged${at ? `, ${at} in repair` : ''}`;
  },
  off: (c) => (damaged(c).length === 0 ? 'Nothing is damaged' : null),
  press(c) {
    const idle = damaged(c).filter((e) => !e.repairing);
    if (!damaged(c).length) return why('Nothing is damaged');
    if (!idle.length) return why('Crews are at work on all of it');
    return command({ type: 'REPAIR', structureIds: idle.map((e) => e.id), enabled: true }, `Crews sent to ${idle.length === 1 ? nameOf(c, idle[0]) : `${idle.length} places`}`);
  },
};

// --- attacks -----------------------------------------------------------------------------------

/** What the side buys for a flight; a kind without a store has none. */
const STORE: Partial<Record<FlightKind, StockId>> = { drone: 'drone', cruise: 'cruise', ballistic: 'ballistic', strike_jet: 'strike_jet', fighter: 'fighter', recon_drone: 'recon_drone' };

/** What is known of the enemy at a tile, or null: only bases, ships and launchers can be aimed at. */
export function foeAt(c: Crisis, at: TilePos, onlyBases = false): Foe | null {
  let best: Foe | null = null;
  let d = 3.5;
  for (const e of c.foes) {
    if (onlyBases && e.kind !== 'structure') continue;
    const m = distance(middleOf(e), at);
    if (m < d) [best, d] = [e, m];
  }
  return best;
}

const LAUNCHER: UnitTypeId = 'ballistic_launcher';
function flight(id: string, label: string, kind: FlightKind, ask: string, anywhere = false): CrisisCard {
  const stock = STORE[kind];
  const plan = (c: Crisis, at: TilePos, count: number, withId: number | null): AttackPlan | string => {
    if (!anywhere && !foeAt(c, at)) return 'Choose an enemy base';
    const foe = anywhere ? null : foeAt(c, at);
    return planAttack(c, kind, foe ? middleOf(foe) : at, count, withId) ?? 'Nothing ready can reach that';
  };
  /** Missiles in store and nothing to launch them from: the card orders a launcher. */
  const orders = (c: Crisis) => kind === 'ballistic' && c.view.stock.ballistic > 0 && launchers(c, kind).length === 0 && buildersOf(c, LAUNCHER).length > 0;
  const launcherCost = (c: Crisis) => c.sim.findPlayer(c.nationId)?.techTree.units[LAUNCHER]?.cost ?? 0;
  const card: CrisisCard = {
    id,
    label,
    own(c) {
      const arms = armsHere(c)?.flights[kind];
      return arms ? { icon: kind, short: arms.short } : null;
    },
    picture: kind,
    cost: null,
    line(c) {
      if (orders(c)) return card.off(c) ?? `No launcher left: order one, ${money(launcherCost(c))}`;
      return `${ready(c, kind)} of ${ready(c, kind) + (stock ? c.view.stock[stock] : 0)} ready`;
    },
    off(c) {
      if (orders(c)) return missing(c, CHAIR_AIR, launcherCost(c));
      if (launchers(c, kind).length === 0) return 'Nothing of yours can launch it';
      return null;
    },
    press(c) {
      const no = card.off(c);
      if (no) return why(no);
      if (orders(c)) return command({ type: 'BUILD_UNIT', producerId: buildersOf(c, LAUNCHER)[0].id, unitTypeId: LAUNCHER, count: 1 }, `${c.sim.findPlayer(c.nationId)?.techTree.units[LAUNCHER]?.name ?? 'Launcher'} ordered at ${nameOf(c, buildersOf(c, LAUNCHER)[0])}`);
      return ready(c, kind) > 0 ? { do: 'arm', card: id } : { do: 'panel', panel: 'stores' };
    },
    aim: {
      ask,
      flight: kind,
      radius: kind === 'fighter' ? 10 : kind === 'recon_drone' ? 8 : 1,
      about(c, at, count, withId) {
        const p = plan(c, at, count, withId);
        if (typeof p === 'string') return unmet(p);
        const harm = anywhere ? '' : harmWords(harmTo(c, at));
        return [...planLines(p), ...(harm ? [{ text: `Hitting it ${harm}`, bad: true }] : [])];
      },
      fire(c, at, count, withId) {
        const p = plan(c, at, count, withId);
        if (typeof p === 'string') return why(p);
        const foe = anywhere ? null : foeAt(c, at);
        return command(
          { type: 'LAUNCH', sourceIds: p.sourceIds, weapon: kind, count: p.count, target: foe ? middleOf(foe) : at, ...(foe ? { targetId: foe.id } : {}), ...(withId === null ? {} : { withId }) },
          `${countOf(c, p.count, kind)} to ${p.place}, ${p.seconds} s`,
        );
      },
    },
  };
  return card;
}

// --- states and operations ---------------------------------------------------------------------

/** The next thing a state can give this side, or null when it gives everything. */
export const nextGrant = (level: number): StateAct | null => (level < 1 ? 'overflight' : level < 2 ? 'base' : level < 3 ? 'supply' : null);
export const GRANT_WORDS = ['no agreement', 'lets you fly over', 'lets you use its bases', 'supplies your forces'] as const;

const stateCard = (id: string, label: string, picture: string, cost: number | null, text: string): CrisisCard => ({
  id,
  label,
  picture,
  cost,
  line: () => text,
  off: () => null,
  press: () => ({ do: 'panel', panel: 'states' }),
});

/** "2 of 3 teams are out". */
export const teamsOut = (n: number): string => `${n} of ${OPS_AT_ONCE} teams ${n === 1 ? 'is' : 'are'} out`;
/** Own operations of this chair under way. */
export const opsOf = (c: Crisis, chair: number) => c.view.ops.filter((o) => OPS[o.op].chair === chair && !OPS[o.op].everyTicks);

type RunOp = Extract<LocalCommand, { type: 'RUN_OP' }>;
function op(id: OpId, label: string, text: string, target: { ask: string; radius: number; wants: 'foe' | 'any' | 'crew' | 'state' } | null): CrisisCard {
  const { chair, cost, everyTicks } = OPS[id];
  /** The order for a place, or what is wrong with it. */
  const orderAt = (c: Crisis, at: TilePos): RunOp | string => {
    const order: RunOp = { type: 'RUN_OP', op: id };
    if (target?.wants === 'foe') {
      const foe = foeAt(c, at, true);
      if (!foe) return 'Choose an enemy base';
      order.targetId = foe.id;
      order.target = middleOf(foe);
    } else if (target?.wants === 'crew') {
      const crew = c.view.crews.filter((q) => distance(q, at) <= 4).sort((a, b) => distance(a, at) - distance(b, at))[0];
      if (!crew) return target.ask;
      order.targetId = crew.id;
      order.target = { x: crew.x, y: crew.y };
    } else if (target?.wants === 'state') {
      const g = groundAt(c, at);
      if (g.kind !== 'state') return 'Choose a neighbour';
      order.stateId = g.state.id;
    } else order.target = at;
    return refusal(c, order) ?? order;
  };
  const card: CrisisCard = {
    id,
    label,
    picture: id === 'spot' ? 'watch' : id,
    cost: everyTicks ? null : cost,
    line: (c) => card.off(c) ?? text,
    back: (c) => secondsOf(Math.max(c.view.opAt[OP_IDS.indexOf(id)], id === 'satellite' ? c.view.satelliteAt : 0) - c.view.tick),
    off(c) {
      const again = c.view.opAt[OP_IDS.indexOf(id)] - c.view.tick;
      if (again > 0) return `Again in ${secondsOf(again)} s`;
      if (!everyTicks && opsOf(c, chair).length >= OPS_AT_ONCE) return `All ${OPS_AT_ONCE} teams are out`;
      if (!target) return refusal(c, { type: 'RUN_OP', op: id });
      if (id === 'rescue' && !c.view.crews.length) return 'No crew is down';
      if (id === 'satellite' && c.view.satelliteAt > c.view.tick) return `Back in ${secondsOf(c.view.satelliteAt - c.view.tick)} s`;
      return missing(c, chair, cost);
    },
    press(c) {
      const no = card.off(c);
      if (no) return why(no);
      return target ? { do: 'arm', card: id } : command({ type: 'RUN_OP', op: id }, `${label}: under way`);
    },
    ...(target && {
      aim: {
        ask: target.ask,
        radius: target.radius,
        about(c: Crisis, at: TilePos) {
          const order = orderAt(c, at);
          if (typeof order === 'string') return unmet(order);
          const way = OPS[id].flies && order.target ? raidWay(c, id, order.target) : null;
          const odds = way && order.target ? raidOdds(c, id, order.target) : OPS[id].chancePct;
          return [
            { text: placeName(c, at) },
            { text: everyTicks ? `Free, once in ${secondsOf(everyTicks)} s` : `${money(cost)}, works about ${odds} times in 100`, bad: odds < 50 },
            ...(way?.batteries.length ? [{ text: `${way.batteries.length} known ${way.batteries.length === 1 ? 'battery' : 'batteries'} on the way`, bad: true }] : []),
          ];
        },
        fire(c: Crisis, at: TilePos): Act {
          const order = orderAt(c, at);
          return typeof order === 'string' ? why(order) : command(order, `${label}: ${placeName(c, at)}`);
        },
      } satisfies Aim,
    }),
  };
  return card;
}

const opened = (id: string, label: string, picture: string, panel: PanelKind, line: (c: Crisis) => string, off: (c: Crisis) => string | null = () => null, cost: number | null = null): CrisisCard => ({
  id,
  label,
  picture,
  cost,
  line: (c) => off(c) ?? line(c),
  off,
  press: (c) => (off(c) ? why(off(c)!) : { do: 'panel', panel }),
});

/** Peace can be spoken of from here on (section 13). */
export const PEACE_FROM_TICK = PEACE.fromTick;

/** What gets past even a long-range battery on alert; theatreFair.ts measures it. */
const HYPERSONIC_HITS_PCT = 90;
const HYPERSONIC: CrisisCard = {
  id: 'hypersonic',
  label: 'Hypersonic',
  picture: 'hypersonic',
  cost: null,
  line(c) {
    const left = c.view.hyperReadyAt - c.view.tick;
    return left > 0 ? `Ready in ${clock(secondsOf(left))}` : `Ready, over ${HYPERSONIC_HITS_PCT}% hits`;
  },
  off: (c) => (c.view.hyperReadyAt > c.view.tick ? `Ready in ${clock(secondsOf(c.view.hyperReadyAt - c.view.tick))}` : null),
  back: (c) => secondsOf(c.view.hyperReadyAt - c.view.tick),
  press: (c) => (HYPERSONIC.off(c) ? why(HYPERSONIC.off(c)!) : { do: 'arm', card: 'hypersonic' }),
  aim: {
    ask: 'Choose an enemy base',
    radius: 2,
    about: (c, at) => (foeAt(c, at, true) ? [{ text: placeName(c, at) }, { text: `Hits in more than ${HYPERSONIC_HITS_PCT} of 100` }] : unmet('Choose an enemy base')),
    fire(c, at) {
      const foe = foeAt(c, at, true);
      return foe ? command({ type: 'USE_POWER', powerId: 'hypersonic', target: middleOf(foe) }, `Hypersonic missile away, target ${withThe(nameOf(c, foe))}`) : why('Choose an enemy base');
    },
  },
};

const boats = (c: Crisis) => c.own.filter((e) => e.typeId === 'missile_boat');
const MINE_CARD: CrisisCard = {
  id: 'mines',
  label: 'Mines',
  picture: 'mines',
  cost: MINES.cost,
  line: (c) => MINE_CARD.off(c) ?? `${boats(c).length} ${boats(c).length === 1 ? 'boat' : 'boats'} ready`,
  off: (c) => (boats(c).length === 0 ? 'No missile boat' : missing(c, CHAIR_NAVY, MINES.cost)),
  press: (c) => (MINE_CARD.off(c) ? why(MINE_CARD.off(c)!) : { do: 'arm', card: 'mines' }),
  aim: {
    ask: 'Choose a place at sea',
    radius: 2,
    about: (c, at) => (groundAt(c, at).kind === 'sea' ? [{ text: placeName(c, at) }, { text: 'Open to your ships, closed to theirs' }] : unmet('Choose a place at sea')),
    fire(c, at) {
      if (groundAt(c, at).kind !== 'sea') return why('Only at sea');
      return command({ type: 'LAY_MINES', unitIds: boats(c).slice(0, 12).map((e) => e.id), target: at }, `Mines for ${placeName(c, at)}`);
    },
  },
};

/** "40%, 2 of 3"; breaking their forces is counted in one number. A card of a phone has room for so much and no more (__checks__/aimLine.ts). */
export const aimLine = (aim: { id: AimId; progress: number }, now: { short: string }) => (aim.id === 'disarm' ? `${now.short} done` : `${Math.round(aim.progress)}%, ${now.short}`);

/** The mines in the strait a destroyer can go to, or the strait itself while none is in sight. */
function sweepOrder(c: Crisis): { ship: Entity; at: TilePos } | null {
  const lane = c.view.def.lanes[0];
  const enemy = 1 - c.side;
  if (!c.view.lanes[0].forces[enemy].fields) return null;
  const ships = c.own.filter((e) => e.typeId === 'destroyer' && share(e) >= SWEEPS_FROM);
  const near = (p: TilePos) => [...ships].sort((a, b) => distance(tileOf(a), p) - distance(tileOf(b), p) || a.id - b.id)[0];
  const seen = c.view.minefields.filter((m) => m.side === enemy && distance(m, lane) <= lane.radius).sort((a, b) => distance(tileOf(near(a) ?? a), a) - distance(tileOf(near(b) ?? b), b) || a.id - b.id)[0];
  const ship = near(seen ?? lane);
  if (!ship) return null;
  const at = seaBeside(c, seen ?? lane, MINES.sweepTiles - 1);
  return at && { ship, at };
}
const SWEEPS_FROM = 0.4;
const SWEEP_COVER = 2;
const COVER_TILES = 25;
const seaBeside = (c: Crisis, p: TilePos, r: number): TilePos | null => {
  for (let d = r; d >= 1; d--) for (const [x, y] of [[0, d], [d, 0], [0, -d], [-d, 0]]) if (groundAt(c, { x: p.x + x, y: p.y + y }).kind === 'sea') return { x: p.x + x, y: p.y + y };
  return null;
};
export const sweepAct = (c: Crisis): Act | null => {
  const go = sweepOrder(c);
  if (!go) return null;
  // It lies still while it sweeps: others keep the enemy off it.
  const guards = c.own
    .filter((e) => e.id !== go.ship.id && (e.typeId === 'destroyer' || e.typeId === 'missile_boat') && !e.moveTarget && share(e) >= SWEEPS_FROM && distance(tileOf(e), tileOf(go.ship)) <= COVER_TILES)
    .sort((a, b) => distance(tileOf(a), tileOf(go.ship)) - distance(tileOf(b), tileOf(go.ship)) || a.id - b.id)
    .slice(0, SWEEP_COVER);
  return command({ type: 'MOVE', unitIds: [go.ship, ...guards].map((e) => e.id), target: go.at }, `${nameOf(c, go.ship)} sweeps the strait${guards.length ? `, ${guards.length} cover it` : ''}`);
};
const SWEEP_CARD: CrisisCard = {
  id: 'sweep',
  label: 'Sweep',
  picture: 'mines',
  cost: null,
  line: (c) => SWEEP_CARD.off(c) ?? `${c.view.lanes[0].forces[1 - c.side].fields} to sweep`,
  off: (c) => (c.view.lanes[0].forces[1 - c.side].fields === 0 ? 'None in the strait' : sweepOrder(c) ? null : 'Needs a destroyer'),
  press: (c) => (SWEEP_CARD.off(c) ? why(SWEEP_CARD.off(c)!) : sweepAct(c)!),
};

const cabinetLine = ({ people, bots }: ReturnType<typeof cabinetOf>): string => `${people === 1 ? '1 person' : `${people} people`}${bots ? `, ${bots} ${bots === 1 ? 'bot' : 'bots'}` : ''}`;

export const CHAIR_DECKS: Readonly<Record<number, readonly CrisisCard[]>> = {
  [CHAIR_PRESIDENT]: [
    opened('aim', 'War aim', 'aim', 'aims', (c) => (c.view.aim ? aimLine(c.view.aim, aimNow(c, c.view.aim.id)) : 'Not chosen')),
    stateCard('envoy', 'Envoy', 'neighbour', null, 'Wins goodwill'),
    stateCard('ask_base', 'Base rights', 'forward_base', null, 'Fly from next door'),
    HYPERSONIC,
    opened('peace', 'Peace', 'peace', 'peace', (c) => (c.view.offer ? 'They made an offer' : c.view.tick < PEACE_FROM_TICK ? `Talks in ${Math.ceil(secondsOf(PEACE_FROM_TICK - c.view.tick) / 60)} min` : 'Talks are open')),
    opened('cabinet', 'Cabinet', 'cabinet', 'cabinet', (c) => cabinetLine(cabinetOf(c.view))),
  ],
  [CHAIR_DEFENCE]: [build('sam_point', 'Point'), build('sam_medium', 'Medium'), build('sam_long', 'Long range'), build('early_radar', 'Radar'), build('forward_base', 'Outpost'), REPAIR_ALL],
  [CHAIR_FINANCE]: [
    opened('budget', 'Budget', 'budget', 'money', (c) => `${100 - c.view.shares.reduce((a, b) => a + b, 0)}% to treasury`),
    opened('grant', 'Grant', 'coins', 'money', (c) => `${money(c.view.treasury)} to give`),
    stateCard('trade', 'Trade', 'neighbour', null, 'Pays every 5 s'),
    stateCard('aid', 'Aid', 'paratrooper_drop', 500, 'Instant goodwill'),
    op('convoy', 'Convoy', 'Pays on arrival', { ask: 'Choose a sea lane that is open to you', radius: 1, wants: 'any' }),
  ],
  [CHAIR_GROUND]: [trained('infantry', 'Infantry', CHAIR_GROUND), trained('tanks', 'Tanks', CHAIR_GROUND), trained('artillery', 'Artillery', CHAIR_GROUND), trained('landing_group', 'Landing', CHAIR_GROUND), op('dig_in', 'Dig in', 'Troops heal', { ask: `Choose a place with ${DIG_IN.units} of your troops`, radius: DIG_IN.withinTiles, wants: 'any' }), op('muster', 'Volunteers', 'Two base guards', { ask: 'Choose a base of yours', radius: MUSTER.withinTiles, wants: 'any' })],
  [CHAIR_NAVY]: [
    trained('missile_boat', 'Boat', CHAIR_NAVY),
    trained('destroyer', 'Destroyer', CHAIR_NAVY),
    trained('submarine', 'Submarine', CHAIR_NAVY),
    flight('cruise_strike', 'Cruise', 'cruise', 'Choose an enemy base'),
    MINE_CARD,
    SWEEP_CARD,
  ],
  [CHAIR_AIR]: [
    flight('drones', 'Drones', 'drone', 'Choose an enemy base'),
    flight('cruise', 'Cruise', 'cruise', 'Choose an enemy base'),
    flight('ballistic', 'Ballistic', 'ballistic', 'Choose an enemy base'),
    flight('jets', 'Jets', 'strike_jet', 'Choose an enemy base'),
    flight('patrol', 'Patrol', 'fighter', 'Choose what to guard', true),
    opened('buy', 'Buy', 'coins', 'stores', (c) => `${money(purseOf(c, CHAIR_AIR))} to spend`),
  ],
  [CHAIR_SPECIAL]: [
    op('sabotage', 'Sabotage', 'Shuts a base 60 s', { ask: 'Choose an enemy base', radius: 1, wants: 'foe' }),
    op('spot', 'Watch', 'A team sees far', { ask: 'Choose where to watch', radius: 7, wants: 'any' }),
    op('rescue', 'Rescue', 'Bring a crew home', { ask: 'Choose the crew', radius: 2, wants: 'crew' }),
    op('guide', 'Guide', 'Strikes hit harder', { ask: 'Choose a base your team watches', radius: 1, wants: 'foe' }),
  ],
  [CHAIR_INTEL]: [
    op('satellite', 'Satellite', 'Lights a wide area', { ask: 'Choose where to look', radius: 12, wants: 'any' }),
    op('trace', 'Trace', 'Finds 2 launchers', { ask: 'Choose where to listen', radius: 40, wants: 'any' }),
    flight('recon', 'Drone', 'recon_drone', 'Choose where to look', true),
    op('influence', 'Influence', 'Turns a neighbour', { ask: 'Choose a neighbour', radius: 1, wants: 'state' }),
    op('decoy', 'Decoy', 'A false launcher', { ask: 'Choose friendly ground', radius: 1, wants: 'any' }),
    op('counter_spy', 'Guard', 'Guards for 2 min', null),
  ],
};

export const cardOf = (chair: number, id: string | null): CrisisCard | undefined => CHAIR_DECKS[chair]?.find((q) => q.id === id);
/** What each chair sees beside its cards when it sits down. */
export const FIRST_PANEL: Readonly<Record<number, PanelKind>> = {
  [CHAIR_PRESIDENT]: 'states',
  [CHAIR_DEFENCE]: 'bases',
  [CHAIR_FINANCE]: 'money',
  [CHAIR_GROUND]: 'units',
  [CHAIR_NAVY]: 'lanes',
  [CHAIR_AIR]: 'targets',
  [CHAIR_SPECIAL]: 'raids',
  [CHAIR_INTEL]: 'states',
};
