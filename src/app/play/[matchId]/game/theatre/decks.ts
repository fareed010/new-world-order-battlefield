/**
 * The decks of World Crisis: at most six cards a chair, all from one table (docs/theatre-design.md, section 17). A card says what
 * it costs, what stands ready and what a press does; the HUD draws them all the same way. Pure.
 */
import {
  CHAIR_AIR,
  CHAIR_DEFENCE,
  CHAIR_FINANCE,
  CHAIR_GROUND,
  CHAIR_INTEL,
  CHAIR_NAVY,
  CHAIR_PRESIDENT,
  CHAIR_SPECIAL,
  type FlightKind,
  type OpId,
  type StateAct,
  type StockId,
} from '@/config/theatre';
import type { Entity, LocalCommand } from '@/engine';
import type { StructureTypeId, TilePos, UnitTypeId } from '@/shared/types';
import { NOT_YET, countOf, distance, groundAt, hasFlights, hasOps, isDown, launchers, middleOf, money, nameOf, placeName, purseOf, ready, secondsOf, share, tileOf, type Crisis } from './view';
import { planAttack, planLines, type AttackPlan } from './preview';

export type PanelKind = 'states' | 'money' | 'bases' | 'units' | 'lanes' | 'targets' | 'stores' | 'raids' | 'aims' | 'peace' | 'cabinet';

/** What a press leads to. Commands go through the one way every order takes (GameController.issue). */
export type Act =
  | { do: 'command'; cmds: LocalCommand[]; said?: string }
  | { do: 'arm'; card: string; at?: TilePos }
  | { do: 'place'; typeId: StructureTypeId }
  | { do: 'panel'; panel: PanelKind }
  | { do: 'look'; at: TilePos; ids?: number[] }
  | { do: 'mute'; name: string }
  | { do: 'why'; text: string };

export interface CrisisCard {
  id: string;
  label: string;
  /** CrisisIcon. */
  picture: string;
  /** What one press costs, or null when it costs nothing or the panel says. */
  cost: number | null;
  /** One line: what is ready, on the way or missing. */
  line(c: Crisis): string;
  /** Why it cannot be used now, or null. */
  off(c: Crisis): string | null;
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
  /** What it says about a place before the press. */
  about(c: Crisis, at: TilePos): { text: string; bad?: boolean }[];
  fire(c: Crisis, at: TilePos, count: number, withId: number | null): Act;
}

const why = (text: string): Act => ({ do: 'why', text });
const command = (cmd: LocalCommand, said?: string): Act => ({ do: 'command', cmds: [cmd], said });
const short = (c: Crisis, chair: number, cost: number): string | null => {
  const missing = cost - purseOf(c, chair);
  return missing > 0 ? `Need ${money(missing)} more` : null;
};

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

function train(id: string, label: string, chair: number, batch: readonly { unit: UnitTypeId; count: number }[]): CrisisCard {
  const types = batch.map((b) => b.unit);
  const costIn = (c: Crisis) => batch.reduce((n, b) => n + (c.sim.findPlayer(c.nationId)?.techTree.units[b.unit]?.cost ?? 0) * b.count, 0);
  const card: CrisisCard = {
    id,
    label,
    picture: types[0],
    cost: null,
    line(c) {
      const { have, coming } = counts(c, types);
      return card.off(c) ?? `${have} in service${coming ? `, ${coming} on the way` : ''}`;
    },
    off(c) {
      return buildersOf(c, types[0]).length === 0 ? 'No base of yours builds it' : short(c, chair, costIn(c));
    },
    press(c) {
      const no = card.off(c);
      if (no) return why(no);
      const base = buildersOf(c, types[0])[0];
      return {
        do: 'command',
        cmds: batch.map((b) => ({ type: 'BUILD_UNIT', producerId: base.id, unitTypeId: b.unit, count: b.count })),
        said: `${label}: ordered at ${nameOf(c, base)}`,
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
    picture: id,
    cost: null,
    line(c) {
      const have = c.own.filter((e) => e.typeId === id).length;
      return card.off(c) ?? (have ? `${have} standing` : 'None yet');
    },
    off: (c) => short(c, CHAIR_DEFENCE, c.sim.findPlayer(c.nationId)?.techTree.structures[id]?.cost ?? 0),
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

/** An enemy base at a tile, or null: only bases, ships and launchers can be aimed at. */
export function foeAt(c: Crisis, at: TilePos): Entity | null {
  let best: Entity | null = null;
  let d = 3.5;
  for (const e of c.foes) {
    const m = distance(middleOf(e), at);
    if (m < d) [best, d] = [e, m];
  }
  return best;
}

function flight(id: string, label: string, kind: FlightKind, ask: string, anywhere = false): CrisisCard {
  const stock = STORE[kind];
  const plan = (c: Crisis, at: TilePos, count: number): AttackPlan | string => {
    if (!anywhere && !foeAt(c, at)) return 'Choose an enemy base';
    return planAttack(c, kind, at, count) ?? 'Nothing ready can reach that';
  };
  const card: CrisisCard = {
    id,
    label,
    picture: kind,
    cost: null,
    line(c) {
      if (!hasFlights(c.view)) return NOT_YET;
      return `${ready(c, kind)} ready, ${stock ? c.view.stock[stock] : 0} in store`;
    },
    off(c) {
      if (!hasFlights(c.view)) return NOT_YET;
      if (launchers(c, kind).length === 0) return 'Nothing of yours can launch it';
      return null;
    },
    press(c) {
      const no = card.off(c);
      if (no) return why(no);
      return ready(c, kind) > 0 ? { do: 'arm', card: id } : { do: 'panel', panel: 'stores' };
    },
    aim: {
      ask,
      flight: kind,
      radius: kind === 'fighter' ? 10 : kind === 'recon_drone' ? 8 : 1,
      about(c, at) {
        const p = plan(c, at, 1);
        return typeof p === 'string' ? [{ text: p, bad: true }] : planLines(p);
      },
      fire(c, at, count, withId) {
        const p = plan(c, at, count);
        if (typeof p === 'string') return why(p);
        const foe = anywhere ? null : foeAt(c, at);
        return command(
          { type: 'LAUNCH', sourceIds: p.sourceIds, weapon: kind, count: p.count, target: foe ? middleOf(foe) : at, ...(foe ? { targetId: foe.id } : {}), ...(withId === null ? {} : { withId }) },
          `${countOf(p.count, kind)} to ${p.place}, ${p.seconds} s`,
        );
      },
    },
  };
  return card;
}

// --- states and operations ---------------------------------------------------------------------

export const OP_COST: Readonly<Record<OpId, number>> = { sabotage: 300, spot: 150, rescue: 50, satellite: 250, trace: 300, influence: 350, decoy: 200, counter_spy: 300 };
export const STATE_NEEDS: Readonly<Record<StateAct, number>> = { envoy: -100, overflight: 25, base: 45, supply: 65, warn: -100 };
/** The next thing a state can give this side, or null when it gives everything. */
export const nextGrant = (level: number): StateAct | null => (level < 1 ? 'overflight' : level < 2 ? 'base' : level < 3 ? 'supply' : null);
export const GRANT_WORDS = ['no agreement', 'lets you fly over', 'lets you use its bases', 'supplies your forces'] as const;

const stateCard = (id: string, label: string, picture: string, cost: number | null, text: string): CrisisCard => {
  const card: CrisisCard = {
    id,
    label,
    picture,
    cost,
    line: (c) => card.off(c) ?? text,
    off: (c) => (hasOps(c.view) ? null : NOT_YET),
    press: () => ({ do: 'panel', panel: 'states' }),
  };
  return card;
};

function op(id: OpId, label: string, chair: number, text: string, target: { ask: string; radius: number; wants: 'foe' | 'own' | 'any' | 'crew' | 'state' } | null): CrisisCard {
  const cost = OP_COST[id];
  const picture = id === 'spot' ? 'watch' : id;
  const wrong = (c: Crisis, at: TilePos): string | null => {
    const g = groundAt(c, at);
    if (target?.wants === 'foe') return foeAt(c, at) ? null : 'Choose an enemy base';
    if (target?.wants === 'own') return g.kind === 'home' ? null : 'Only at home';
    if (target?.wants === 'state') return g.kind === 'state' ? null : 'Choose a neighbour';
    if (target?.wants === 'crew') return c.view.crews?.some((q) => distance(q, at) <= 4) ? null : 'No crew is waiting there';
    return null;
  };
  const card: CrisisCard = {
    id,
    label,
    picture,
    cost,
    line: (c) => card.off(c) ?? text,
    off(c) {
      if (!hasOps(c.view)) return NOT_YET;
      if (id === 'rescue' && !c.view.crews?.length) return 'No crew is down';
      return short(c, chair, cost);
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
          const no = wrong(c, at);
          return no ? [{ text: no, bad: true }] : [{ text: placeName(c, at) }, { text: `${money(cost)}, lost if it fails` }];
        },
        fire(c: Crisis, at: TilePos): Act {
          const no = wrong(c, at) ?? short(c, chair, cost);
          if (no) return why(no);
          const g = groundAt(c, at);
          const foe = target.wants === 'foe' ? foeAt(c, at) : null;
          const crew = target.wants === 'crew' ? c.view.crews!.find((q) => distance(q, at) <= 4) : undefined;
          return command(
            {
              type: 'RUN_OP',
              op: id,
              ...(foe ? { targetId: foe.id } : {}),
              ...(crew ? { targetId: crew.id } : {}),
              ...(target.wants === 'state' && g.kind === 'state' ? { stateId: g.state.id } : { target: foe ? tileOf(foe) : at }),
            },
            `${label}: ${placeName(c, at)}`,
          );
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
const needsFlights = (c: Crisis) => (hasFlights(c.view) ? null : NOT_YET);

/** Peace can be spoken of from here on (section 13). */
export const PEACE_FROM_TICK = 6_000;

const HYPERSONIC: CrisisCard = {
  id: 'hypersonic',
  label: 'Hypersonic',
  picture: 'hypersonic',
  cost: null,
  line(c) {
    if (!hasFlights(c.view)) return NOT_YET;
    const left = (c.view.hyperReadyAt ?? 0) - c.view.tick;
    return left > 0 ? `Ready in ${secondsOf(left)} s` : 'One missile ready';
  },
  off: (c) => (!hasFlights(c.view) ? NOT_YET : (c.view.hyperReadyAt ?? 0) > c.view.tick ? `Ready in ${secondsOf((c.view.hyperReadyAt ?? 0) - c.view.tick)} s` : null),
  press: (c) => (HYPERSONIC.off(c) ? why(HYPERSONIC.off(c)!) : { do: 'arm', card: 'hypersonic' }),
  aim: {
    ask: 'Choose an enemy base',
    radius: 2,
    about: (c, at) => (foeAt(c, at) ? [{ text: placeName(c, at) }, { text: 'Almost nothing stops it' }] : [{ text: 'Choose an enemy base', bad: true }]),
    fire(c, at) {
      const foe = foeAt(c, at);
      return foe ? command({ type: 'USE_POWER', powerId: 'hypersonic', target: middleOf(foe) }, `Launched at ${nameOf(c, foe)}`) : why('Choose an enemy base');
    },
  },
};

const boats = (c: Crisis) => c.own.filter((e) => e.typeId === 'missile_boat');
const MINE_COST = 150;
const MINES: CrisisCard = {
  id: 'mines',
  label: 'Mines',
  picture: 'mines',
  cost: MINE_COST,
  line: (c) => MINES.off(c) ?? `${boats(c).length} boats can lay them`,
  off: (c) => needsFlights(c) ?? (boats(c).length === 0 ? 'Needs a missile boat' : short(c, CHAIR_NAVY, MINE_COST)),
  press: (c) => (MINES.off(c) ? why(MINES.off(c)!) : { do: 'arm', card: 'mines' }),
  aim: {
    ask: 'Choose a place at sea',
    radius: 2,
    about: (c, at) => (groundAt(c, at).kind === 'sea' ? [{ text: placeName(c, at) }, { text: 'Open to your ships, closed to theirs' }] : [{ text: 'Only at sea', bad: true }]),
    fire(c, at) {
      if (groundAt(c, at).kind !== 'sea') return why('Only at sea');
      return command({ type: 'LAY_MINES', unitIds: boats(c).slice(0, 12).map((e) => e.id), target: at }, `Mines for ${placeName(c, at)}`);
    },
  },
};

export const CHAIR_DECKS: Readonly<Record<number, readonly CrisisCard[]>> = {
  [CHAIR_PRESIDENT]: [
    opened('aim', 'War aim', 'aim', 'aims', (c) => (c.view.aim ? `${Math.round(c.view.aim.progress)}% done` : 'Not chosen'), needsFlights),
    stateCard('envoy', 'Envoy', 'neighbour', null, 'Wins a neighbour over'),
    stateCard('ask_base', 'Ask for base', 'forward_base', null, 'Fly from next door'),
    HYPERSONIC,
    opened('peace', 'Peace', 'peace', 'peace', (c) => (c.view.offer ? 'They made an offer' : c.view.tick < PEACE_FROM_TICK ? `Talks open in ${Math.ceil(secondsOf(PEACE_FROM_TICK - c.view.tick) / 60)} min` : 'Talks are open'), needsFlights),
    opened('cabinet', 'Cabinet', 'cabinet', 'cabinet', (c) => `${c.view.chairs.filter((q) => !q.bot).length} of 8 are people`),
  ],
  [CHAIR_DEFENCE]: [build('sam_point', 'Point'), build('sam_medium', 'Medium'), build('sam_long', 'Long range'), build('early_radar', 'Radar'), build('forward_base', 'Outpost'), REPAIR_ALL],
  [CHAIR_FINANCE]: [
    opened('budget', 'Budget', 'budget', 'money', (c) => `${100 - c.view.shares.reduce((a, b) => a + b, 0)}% to the treasury`),
    opened('grant', 'Grant', 'coins', 'money', (c) => `${money(c.view.treasury)} to give`),
    stateCard('trade', 'Trade', 'neighbour', null, 'Pays every 5 seconds'),
    stateCard('aid', 'Aid', 'paratrooper_drop', 500, 'Buys goodwill at once'),
  ],
  [CHAIR_GROUND]: [trained('infantry', 'Infantry', CHAIR_GROUND), trained('tanks', 'Tanks', CHAIR_GROUND), trained('artillery', 'Artillery', CHAIR_GROUND), trained('landing_group', 'Landing group', CHAIR_GROUND)],
  [CHAIR_NAVY]: [
    trained('missile_boat', 'Boat', CHAIR_NAVY),
    trained('destroyer', 'Destroyer', CHAIR_NAVY),
    trained('submarine', 'Submarine', CHAIR_NAVY),
    flight('cruise_strike', 'Cruise strike', 'cruise', 'Choose an enemy base'),
    MINES,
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
    op('sabotage', 'Sabotage', CHAIR_SPECIAL, 'Shuts a base for a minute', { ask: 'Choose an enemy base', radius: 1, wants: 'foe' }),
    op('spot', 'Watch', CHAIR_SPECIAL, 'A team that sees far', { ask: 'Choose where to watch', radius: 7, wants: 'any' }),
    op('rescue', 'Rescue', CHAIR_SPECIAL, 'Bring a crew home', { ask: 'Choose the crew', radius: 2, wants: 'crew' }),
  ],
  [CHAIR_INTEL]: [
    op('satellite', 'Satellite', CHAIR_INTEL, 'Lights a wide area', { ask: 'Choose where to look', radius: 12, wants: 'any' }),
    op('trace', 'Trace', CHAIR_INTEL, 'Finds two launchers', { ask: 'Choose where to listen', radius: 40, wants: 'any' }),
    flight('recon', 'Scout drone', 'recon_drone', 'Choose where to look', true),
    op('influence', 'Influence', CHAIR_INTEL, 'Turns a neighbour', { ask: 'Choose a neighbour', radius: 1, wants: 'state' }),
    op('decoy', 'Decoy', CHAIR_INTEL, 'A false launcher', { ask: 'Choose a place at home', radius: 1, wants: 'own' }),
    op('counter_spy', 'Counter-spies', CHAIR_INTEL, 'Guards for two minutes', null),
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
