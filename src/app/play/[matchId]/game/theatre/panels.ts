/**
 * What a chair sees beside its cards (docs/theatre-design.md, section 17): neighbours, money, bases, units, lanes, targets, stores,
 * raids, aims, peace and the cabinet. All are the same thing to the HUD: rows with a figure, bars and a few presses. Pure.
 */
import { DRONE_TEAM } from '@/config/arsenal';
import { plainReach } from '@/config/reach';
import { dronesHud } from '../droneDesk';
import {
  GARRISON,
  AID_TIERS,
  CALL,
  AIM_COUNT_FROM_TICK,
  AIM_IDS,
  CHAIR_AIR,
  CHAIR_DEFENCE,
  CHAIR_FINANCE,
  CHAIR_GROUND,
  CHAIR_INTEL,
  CHAIR_NAVY,
  CHAIR_ORDER,
  CHAIR_PRESIDENT,
  CHAIR_SPECIAL,
  DEALS,
  FIRE_POLICIES,
  SERVICE_CHAIRS,
  STOCK_IDS,
  DEBT_PCT,
  UPKEEP,
  priceOf as stockPrice,
  type AimId,
  type AskId,
  type FirePolicy,
  type StockId,
} from '@/config/theatre';
import type { Entity, LocalCommand } from '@/engine';
import { countsNow } from '@/engine/ai/cabinet/president';
import type { TheatreOrder } from '@/engine/theatre/Theatre';
import { CHAIR_LINES, CHAIR_SHORT } from '@/lib/crisis';
import { isMuted } from '@/lib/muted';
import { TICK_RATE_HZ, type StructureTypeId, type TilePos } from '@/shared/types';
import { GRANT_WORDS, PEACE_FROM_TICK, armyFull, buildersOf, nextGrant, opsOf, teamsOut, type Act, type PanelKind } from './decks';
import { targetsOf } from './nextStep';
import { chairTitle, countOf, distance, flightWords, groundAt, inLane, isDown, listName, middleOf, missing, money, nameOf, nearWords, placeName, purseOf, refusal, requestName, secondsOf, share, sourcesFor, flightTicks, tileOf, withThe, type Crisis } from './view';
import { CHAIR_ASKS, askPlaces, bestAsk } from './askPlaces';
import { ASK_WORDS, aimWords, aimWorthWords } from './words';
import { causeWords, willSum } from './report';
import { lossPlace, percentOf, wordsOf, type Loss } from './toll';
import { aimNow } from './aimNow';
import { dealTerms, dealTitle } from './advice';
import { mending } from './waits';
import { batteryOf, coverOf, coverWords, isBare, spotBeside, type Cover } from './cover';
import { harmTo, harmWords } from './preview';

export interface RowAct {
  id: string;
  label: string;
  /** Said when it is pressed though it cannot be done now. */
  off?: string | null;
  on?: boolean;
  tone?: 'main' | 'danger';
  act: Act;
}
export interface Row {
  id: string;
  title: string;
  note?: string;
  /** All of the note is to be read, however long it is. */
  whole?: boolean;
  figure?: string;
  tone?: 'ok' | 'warn' | 'err' | 'main' | 'dim';
  /** Standing or strength, 0..1. */
  bars?: { share: number; tone: 'main' | 'ok' | 'warn' | 'err'; label: string }[];
  /** A chair's seal stands before the title. */
  chair?: number;
  /** A press on the title goes there. */
  at?: TilePos;
  ids?: number[];
  /** What a press on the title opens instead. */
  open?: Act;
  acts?: RowAct[];
}
export interface Panel {
  kind: PanelKind;
  title: string;
  /** One line under the title. */
  note?: string;
  rows: Row[];
  /** The first row is what presses most, and that changes by the second. */
  urgent?: true;
  /** Choices for all of it (fire policy, whose production comes first). */
  choices?: { id: string; label: string; options: RowAct[] }[];
}

const cmd = (c: LocalCommand, said?: string): Act => ({ do: 'command', cmds: [c], said });
const holds = (c: Crisis, chair: number) => (c.roles & chair) !== 0;

function states(c: Crisis): Panel {
  const order = c.view.states.map((s, i) => ({ s, i })).sort((a, b) => b.s.standing[c.side] - a.s.standing[c.side] || a.i - b.i);
  return {
    kind: 'states',
    title: 'Neighbours',
    note: 'Goodwill opens their sky, then their bases',
    rows: [...dealRows(c, CHAIR_PRESIDENT), ...order.map(({ s, i }): Row => {
      const spec = c.view.def.states[i];
      const [own, foe] = [s.standing[c.side], s.standing[1 - c.side]];
      const level = s.grant[c.side];
      const next = nextGrant(level);
      const acts: RowAct[] = [];
      const offer = (id: string, label: string, order: LocalCommand & TheatreOrder, said?: string, more: Partial<RowAct> = {}) => acts.push({ id, label, off: refusal(c, order), act: cmd(order, said), ...more });
      if (holds(c, CHAIR_PRESIDENT)) {
        offer('envoy', `Envoy +${s.envoyGain}`, { type: 'ASK_STATE', stateId: s.id, act: 'envoy' }, `An envoy leaves for ${s.name}`);
        offer('call', `Call +${CALL.gain}`, { type: 'RUN_OP', op: 'call', stateId: s.id }, `On the line to ${s.name}`);
        if (next) offer('ask', { overflight: 'Ask to fly', base: 'Ask for base', supply: 'Ask for supply' }[next as string]!, { type: 'ASK_STATE', stateId: s.id, act: next }, `Asked ${s.name}`, { tone: 'main' });
        if (s.grant[1 - c.side] > 0) offer('warn', 'Warn', { type: 'ASK_STATE', stateId: s.id, act: 'warn' }, `Warned ${s.name} against the enemy`);
      }
      if (holds(c, CHAIR_FINANCE)) {
        offer('trade', s.pact[c.side] ? 'End trade' : 'Trade', { type: 'TRADE_PACT', stateId: s.id, on: !s.pact[c.side] }, undefined, { on: s.pact[c.side] });
        offer('aid', `Aid ${money(AID_TIERS[0].cost)}`, { type: 'SEND_AID', stateId: s.id, tier: 0 }, `Aid for ${s.name}`);
      }
      if (holds(c, CHAIR_INTEL)) offer('influence', 'Influence', { type: 'RUN_OP', op: 'influence', stateId: s.id }, `Influence in ${s.name}`);
      const site = c.view.def.sites.find((q) => q.stateId === s.id);
      return {
        id: s.id,
        title: s.name,
        note: s.envoyAt >= 0 ? `your envoy arrives in ${secondsOf(s.envoyAt - c.view.tick)} s` : s.endsAt[c.side] >= 0 ? `ends in ${secondsOf(s.endsAt[c.side] - c.view.tick)} s: win them back` : s.grant[1 - c.side] >= 2 ? 'hosts the enemy' : level >= 2 ? `${GRANT_WORDS[level]}${troopsIn(c, i) >= GARRISON.units ? ', your troops reassure it' : `: ${GARRISON.units} of your troops there would reassure it`}` : level > 0 ? GRANT_WORDS[level] : s.pact[c.side] ? 'trades with you' : GRANT_WORDS[0],
        tone: s.grant[1 - c.side] >= 2 || s.endsAt[c.side] >= 0 ? 'err' : level >= 2 ? 'ok' : undefined,
        figure: `${own > 0 ? '+' : ''}${own}`,
        bars: [
          { share: (own + 100) / 200, tone: 'ok', label: `Goodwill towards you ${own}` },
          { share: (foe + 100) / 200, tone: 'err', label: `Goodwill towards the enemy ${foe}` },
        ],
        at: site ? { x: site.x, y: site.y } : spec.laneId ? c.view.def.lanes.find((l) => l.id === spec.laneId) : undefined,
        acts,
      };
    })],
  };
}

/** What neighbours ask this chair now, and what it would mean. */
const dealRows = (c: Crisis, chair: number): Row[] =>
  c.view.deals
    .filter((d) => DEALS[d.deal].chair === chair)
    .map((d) => {
      const order = { type: 'ACCEPT_DEAL', dealId: d.id } as const;
      return {
        id: `d${d.id}`,
        title: `${dealTitle(c, d)}?`,
        note: `${dealTerms(d)} · ${secondsOf(d.until - c.view.tick)} s to answer`,
        tone: 'main',
        acts: holds(c, chair) ? [{ id: 'yes', label: 'Agree', tone: 'main', off: refusal(c, order), act: cmd(order, 'Agreed') }] : [],
      };
    });

/** Own ground troops on a neighbour's soil. */
const troopsIn = (c: Crisis, state: number): number =>
  c.own.filter((e) => {
    if (e.kind !== 'unit' || e.naval || e.layer !== 'ground' || e.load || e.transportId !== null) return false;
    const g = groundAt(c, tileOf(e));
    return g.kind === 'state' && g.index === state;
  }).length;

const BUDGET_STEP = 5;
/** The shares with one row moved a step, or null when that cannot be. */
export function movedShares(shares: readonly number[], i: number, by: 1 | -1): number[] | null {
  const next = [...shares];
  next[i] = by > 0 ? Math.ceil((next[i] + 1) / BUDGET_STEP) * BUDGET_STEP : Math.floor((next[i] - 1) / BUDGET_STEP) * BUDGET_STEP;
  if (next[i] < 0) next[i] = 0;
  const over = next.reduce((a, b) => a + b, 0) - 100;
  if (over > 0) next[i] -= over;
  return next[i] === shares[i] ? null : next;
}

/** What a service has on order and what it still costs. */
function waitsFor(c: Crisis, chair: number): string {
  const wants = c.view.requests.some((r) => r.ask === 'money' && r.forChair === chair);
  if (wants) return 'asks for money';
  const tree = c.sim.findPlayer(c.nationId)?.techTree;
  let units = 0;
  for (const e of c.own) for (const u of e.productionQueue) if (tree?.units[u]?.duty === chair) units++;
  return units ? `${units} on order` : 'nothing on order';
}

function budget(c: Crisis): Panel {
  const total = c.view.income.reduce((n, l) => n + l.credits, 0);
  const lost = c.view.income.filter((l) => l.credits < l.full);
  const mine = holds(c, CHAIR_FINANCE);
  const kept = 100 - c.view.shares.reduce((a, b) => a + b, 0);
  const grant = Math.min(5_000, Math.max(100, Math.floor(c.view.treasury / 200) * 100));
  return {
    kind: 'money',
    title: 'Money',
    note: lost.length ? `${money(total)} every 5 s. Cut off: ${lost.map((l) => l.name).join(', ')}` : `${money(total)} every 5 s, all of it arrives`,
    rows: [
      ...dealRows(c, CHAIR_FINANCE),
      ...c.view.dues.map((d, i): Row => ({ id: `u${i}`, title: `${d.credits > 0 ? 'Supplies pay back' : 'Loan'}: ${withThe(c.view.def.states.find((s) => s.id === d.stateId)?.name ?? '')}`, note: `due in ${secondsOf(d.tick - c.view.tick)} s`, tone: 'dim', figure: `${d.credits > 0 ? '+' : '-'}${money(Math.abs(d.credits))}` })),
      ...(c.view.debt > 0 ? [{ id: 'debt', title: 'Debt', note: `up to ${DEBT_PCT}% of the income goes there until it is paid`, figure: money(c.view.debt), tone: 'err' as const }] : []),
      { id: 'upkeep', chair: CHAIR_DEFENCE, title: 'Interceptors and repairs', note: `gets ${money(UPKEEP.income)} every 5 s of its own, then the Defence purse pays`, figure: money(c.view.upkeep), tone: c.view.upkeep < UPKEEP.income ? 'warn' : 'dim' },
      { id: 'treasury', chair: CHAIR_FINANCE, title: 'Treasury', note: `keeps ${kept}% of what comes in`, figure: money(c.view.treasury), tone: 'main' },
      ...SERVICE_CHAIRS.map((chair, i): Row => {
        const s = c.view.shares[i];
        const [less, more] = [movedShares(c.view.shares, i, -1), movedShares(c.view.shares, i, 1)];
        return {
          id: `s${chair}`,
          chair,
          title: CHAIR_SHORT[chair],
          note: `${s}% · ${waitsFor(c, chair)}`,
          figure: money(purseOf(c, chair)),
          bars: [{ share: s / 50, tone: 'main', label: `${s} percent of the income` }],
          acts: mine
            ? [
                { id: 'less', label: '−', off: less ? null : 'It gets nothing already', act: cmd({ type: 'SET_BUDGET', shares: less ?? [...c.view.shares] }) },
                { id: 'more', label: '+', off: more ? null : 'All the income is given away', act: cmd({ type: 'SET_BUDGET', shares: more ?? [...c.view.shares] }) },
                {
                  id: 'grant',
                  label: `Give ${money(grant)}`,
                  tone: c.view.requests.some((r) => r.ask === 'money' && r.forChair === chair) ? 'main' : undefined,
                  off: c.view.treasury < 100 ? 'The treasury is empty' : null,
                  act: cmd({ type: 'GRANT_FUNDS', chair, amount: grant }, `${money(grant)} for ${CHAIR_SHORT[chair]}`),
                },
              ]
            : [],
        };
      }),
    ],
  };
}

const POLICY_WORDS: Readonly<Record<FirePolicy, string>> = { all: 'Everything', save: 'Spare the best', hold: 'Only at us' };

/** What presses first: a strike on its way, then what is down, bare or damaged. */
const urgency = (e: Entity, v: Cover, empty: boolean): number => (v.strikeIn !== null ? 0 : isDown(e) ? 1 : v.guns === 0 || empty ? 2 : share(e) < 0.99 ? 3 : 4);

/** A battery beside it, the better one when it can be paid. */
function coverAct(c: Crisis, e: Entity): RowAct {
  const tree = c.sim.findPlayer(c.nationId)?.techTree.structures;
  const cost = (id: StructureTypeId) => tree?.[id]?.cost ?? 0;
  const purse = purseOf(c, CHAIR_DEFENCE);
  const id: StructureTypeId = purse < cost('sam_medium') && purse >= cost('sam_point') ? 'sam_point' : 'sam_medium';
  const at = spotBeside(c, id, e);
  return {
    id: 'cover',
    label: `Cover ${money(cost(id))}`,
    tone: 'main',
    off: at ? missing(c, CHAIR_DEFENCE, cost(id)) : 'No room for a battery beside it',
    act: cmd({ type: 'BUILD_STRUCTURE', structureTypeId: id, position: at ?? middleOf(e) }, `${tree?.[id]?.name ?? 'A battery'} beside ${withThe(nameOf(c, e))}`),
  };
}

function bases(c: Crisis): Panel {
  const mine = holds(c, CHAIR_DEFENCE);
  const all = c.own
    .filter((e) => e.kind === 'structure' && e.complete)
    .map((e) => {
      const v = coverOf(c, e);
      const gun = batteryOf(c, e) !== null && !isDown(e);
      const empty = gun && !e.battery?.rounds;
      return { e, v, gun, empty, rank: urgency(e, v, empty) };
    })
    .sort((a, b) => a.rank - b.rank || (a.v.strikeIn ?? 0) - (b.v.strikeIn ?? 0) || share(a.e) - share(b.e) || a.v.rounds - b.v.rounds || a.e.id - b.e.id);
  const row = ({ e, v, gun, empty, rank }: (typeof all)[number]): Row => {
    const s = share(e);
    const hurt = s < 1;
    const acts: RowAct[] = [];
    if (v.strikeIn !== null && v.alertable && !v.onAlert) {
      const alert = { type: 'RUN_OP', op: 'alert', target: middleOf(e) } as const;
      acts.push({ id: 'alert', label: 'Alert', tone: 'main', off: refusal(c, alert), act: cmd(alert, `Batteries on alert at ${withThe(nameOf(c, e))}`) });
    }
    const bare = isBare(c, e);
    if (bare) acts.push(coverAct(c, e));
    if (hurt && !acts.length) acts.push({ id: 'engineers', label: 'Engineers', off: refusal(c, { type: 'RUN_OP', op: 'engineers', targetId: e.id }), act: cmd({ type: 'RUN_OP', op: 'engineers', targetId: e.id }, `Engineers to ${withThe(nameOf(c, e))}`) });
    if (hurt) acts.push({ id: 'repair', label: e.repairing ? 'Stop' : 'Repair', on: e.repairing, tone: acts.some((a) => a.tone === 'main') ? undefined : 'main', act: cmd({ type: 'REPAIR', structureIds: [e.id], enabled: !e.repairing }) });
    const state = e.repairing ? 'crews at work' : isDown(e) ? 'out of action' : null;
    const own = e.battery?.rounds ?? 0;
    const guard = v.strikeIn === null && gun ? (empty ? 'no interceptors left' : `${own} ${own === 1 ? 'interceptor' : 'interceptors'} left`) : coverWords(v);
    return {
      id: `e${e.id}`,
      title: nameOf(c, e),
      note: v.strikeIn === null && state ? `${state}${bare ? ', no cover' : ''}` : guard,
      tone: rank <= 1 ? 'err' : rank <= 3 ? 'warn' : 'dim',
      figure: hurt ? `${Math.ceil(s * 100)}%` : undefined,
      bars: [{ share: s, tone: isDown(e) ? 'err' : s < 0.7 ? 'warn' : 'ok', label: 'Health' }],
      at: middleOf(e),
      ids: [e.id],
      acts: mine ? acts : [],
    };
  };
  const count = (f: (q: (typeof all)[number]) => boolean) => all.filter(f).length;
  const hit = count((q) => q.v.strikeIn !== null);
  const open = count((q) => !q.gun && q.v.guns === 0 && !isDown(q.e));
  const down = count((q) => isDown(q.e));
  const first = [
    { chair: 0, label: 'Even' },
    { chair: CHAIR_GROUND, label: 'Ground' },
    { chair: CHAIR_NAVY, label: 'Navy' },
    { chair: CHAIR_AIR, label: 'Air' },
  ];
  return {
    kind: 'bases',
    title: 'Bases',
    note: [hit ? `${hit} under attack` : '', open ? `${open} without cover` : hit || down ? '' : 'All are covered', down ? `${down} of ${all.length} out of action` : ''].filter(Boolean).join(', '),
    rows: all.map(row),
    urgent: true,
    choices: mine
      ? [
          { id: 'first', label: 'Built first', options: first.map((f) => ({ id: `p${f.chair}`, label: f.label, on: c.view.priority === f.chair, act: cmd({ type: 'SET_PRIORITY', chair: f.chair }) })) },
          { id: 'fire', label: 'Batteries shoot at', options: FIRE_POLICIES.map((p) => ({ id: p, label: POLICY_WORDS[p], on: c.view.policy === p, act: cmd({ type: 'SET_FIRE_POLICY', policy: p }) })) },
        ]
      : [],
  };
}

/** Units of one kind standing together: one row, not one each. */
function unitRows(c: Crisis, duty: number): Row[] {
  const groups: { typeId: string; at: TilePos; all: Entity[] }[] = [];
  for (const e of c.own) {
    if (e.kind !== 'unit' || e.transportId !== null || c.sim.getUnitDef(e)?.duty !== duty) continue;
    const at = tileOf(e);
    const g = groups.find((q) => q.typeId === e.typeId && distance(q.at, at) <= 12);
    if (g) g.all.push(e);
    else groups.push({ typeId: e.typeId, at, all: [e] });
  }
  const guns = holds(c, CHAIR_GROUND) && duty === CHAIR_GROUND ? c.own.filter((e) => e.battery && refusal(c, { type: 'RUN_OP', op: 'resupply', targetId: e.id }) === null) : [];
  const low = guns.sort((a, b) => a.battery!.rounds - b.battery!.rounds || a.id - b.id).slice(0, 3).map((e): Row => ({ id: `b${e.id}`, title: nameOf(c, e), note: `${e.battery!.rounds} ${e.battery!.rounds === 1 ? 'interceptor' : 'interceptors'} left`, tone: 'warn', at: middleOf(e), acts: [{ id: 'resupply', label: 'Resupply', tone: 'main', act: cmd({ type: 'RUN_OP', op: 'resupply', targetId: e.id }, `Interceptors for ${withThe(nameOf(c, e))}`) }] }));
  return [...low, ...groups.map((g): Row => {
    const s = g.all.reduce((n, e) => n + share(e), 0) / g.all.length;
    const busy = g.all.filter((e) => e.order !== 'idle').length;
    return {
      id: `u${g.all[0].id}`,
      title: `${g.all.length > 1 ? `${g.all.length} × ` : ''}${c.sim.getUnitDef(g.all[0])?.name ?? g.typeId}`,
      note: `${busy ? 'moving near' : 'at'} ${placeName(c, g.at)}`,
      bars: [{ share: s, tone: s < 0.4 ? 'err' : s < 0.7 ? 'warn' : 'ok', label: 'Health' }],
      at: g.at,
      ids: g.all.map((e) => e.id),
    };
  })];
}

/** The scout: the one ground unit without a card of its own. */
function scoutRow(c: Crisis): Row[] {
  const def = c.sim.findPlayer(c.nationId)?.techTree.units.recon_buggy;
  if (!def || !holds(c, CHAIR_GROUND)) return [];
  const base = buildersOf(c, def.id)[0];
  const off = base ? (armyFull(c, def.id) ?? missing(c, CHAIR_GROUND, def.cost)) : 'No base builds it';
  return [{ id: 'scout', title: `Scout: ${def.name}`, note: def.native?.trait, acts: [{ id: 'order', label: `Order, ${money(def.cost)}`, off, act: base ? cmd({ type: 'BUILD_UNIT', producerId: base.id, unitTypeId: def.id, count: 1 }, `${def.name}: ordered at ${nameOf(c, base)}`) : { do: 'why', text: 'No base builds it' } }] }];
}

/** The drone teams, in a war with drones: order one, and send what it has. */
function droneRow(c: Crisis): Row[] {
  const def = c.sim.findPlayer(c.nationId)?.techTree.units[DRONE_TEAM.id];
  const limit = c.sim.unitLimit(c.nationId, DRONE_TEAM.id);
  if (!def || !limit || !holds(c, CHAIR_GROUND)) return [];
  const base = buildersOf(c, def.id)[0];
  const off = !base ? 'No base builds it' : limit.have >= limit.most ? `${limit.most} at most` : (armyFull(c, def.id) ?? missing(c, CHAIR_GROUND, def.cost));
  const now = dronesHud(c.sim, c.nationId, (e) => e.kind === 'unit' && holds(c, CHAIR_GROUND), false);
  const { cost } = def.weapon!.sends!;
  const poor = missing(c, CHAIR_GROUND, cost);
  const send: RowAct = { id: 'send', label: `Send, ${money(cost)}`, tone: 'main', off: now?.why ? (poor ?? now.why) : null, act: { do: 'drones' } };
  const order: RowAct = { id: 'order', label: `Order, ${money(def.cost)}`, off, act: base ? cmd({ type: 'BUILD_UNIT', producerId: base.id, unitTypeId: def.id, count: 1 }, `${def.name}: ordered at ${nameOf(c, base)}`) : { do: 'why', text: 'No base builds it' } };
  return [{ id: 'drones', title: `Drones: ${def.name}`, note: now ? `${now.ready} of ${now.all} ready · flies ${plainReach(def.weapon!)} tiles` : `Flies ${plainReach(def.weapon!)} tiles at what you see`, acts: now ? [send, order] : [order] }];
}

const units = (c: Crisis): Panel => {
  const rows = unitRows(c, CHAIR_GROUND);
  return { kind: 'units', title: 'Ground forces', note: rows.length ? 'Press a group to see and command it' : 'None yet: order some below', rows: [...droneRow(c), ...rows, ...scoutRow(c)] };
};

function lanes(c: Crisis): Panel {
  const ships = unitRows(c, CHAIR_NAVY);
  const { units, cost } = mending(c, CHAIR_NAVY);
  const first = (id: string, label: string, on: boolean): RowAct => ({ id, label, on: (c.shipsFirst ?? false) === on, act: { do: 'ships_first', on } });
  return {
    kind: 'lanes',
    title: 'Sea lanes',
    note: 'Your money comes by sea: keep them open',
    choices: holds(c, CHAIR_NAVY) && (cost > 0 || c.shipsFirst) ? [{ id: 'first', label: 'What is paid first', options: [first('repairs', 'Repairs', false), first('ships', 'A new ship', true)] }] : [],
    rows: [
      ...(cost > 0 ? [{ id: 'mending', title: `${units.length} ${units.length === 1 ? 'ship' : 'ships'} in repair`, note: 'paid from your purse', tone: 'warn' as const, figure: money(cost), at: tileOf(units[0]) }] : []),
      ...c.view.lanes.map((l, i): Row => {
        const lane = c.view.def.lanes[i];
        const own = c.own.filter((e) => e.kind === 'unit' && e.naval && inLane(e, lane)).length;
        const [us, them] = [l.closed[c.side], l.closed[1 - c.side]];
        return {
          id: l.id,
          title: l.name,
          note: `${us ? 'closed to you' : them ? 'closed to them' : 'open to both'} · ${own} of your ships`,
          tone: us ? 'err' : them ? 'ok' : 'dim',
          at: { x: lane.x, y: lane.y },
        };
      }),
      ...ships,
    ],
  };
}

function targets(c: Crisis): Panel {
  const { weapon } = c;
  const all = targetsOf(c).map((t) => {
    const at = middleOf(t.e);
    const from = weapon && sourcesFor(c, weapon, at)[0];
    return { ...t, at, seconds: from ? secondsOf(flightTicks(weapon, from.tiles)) : null, harm: harmWords(harmTo(c, at)) };
  });
  const rows = weapon ? [...all.filter((t) => t.seconds !== null), ...all.filter((t) => t.seconds === null)] : all;
  return {
    kind: 'targets',
    title: 'Targets',
    note: weapon ? `In reach of your ${flightWords(c, weapon)} first, with the time to get there` : 'The best first. Press a weapon, then a target',
    rows: rows.slice(0, 14).map(({ e, guards, at, seconds, harm }): Row => {
      const guarded = guards === 0 ? 'no known air defence' : `${guards} ${guards === 1 ? 'battery guards' : 'batteries guard'} it`;
      const far = weapon !== undefined && seconds === null;
      return {
        id: `e${e.id}`,
        title: listName(c, e),
        note: far ? `out of reach of your ${flightWords(c, weapon)}` : harm ? `${guarded}, ${harm}` : guarded,
        tone: far ? 'dim' : guards === 0 ? 'ok' : guards > 1 ? 'err' : 'warn',
        figure: seconds === null ? undefined : `${seconds} s`,
        at,
      };
    }),
  };
}

const STOCK_BUYERS: Readonly<Record<StockId, number>> = { drone: CHAIR_AIR, cruise: CHAIR_AIR | CHAIR_NAVY, ballistic: CHAIR_AIR, strike_jet: CHAIR_AIR, fighter: CHAIR_AIR, recon_drone: CHAIR_AIR | CHAIR_INTEL };
const LOTS: Readonly<Record<StockId, readonly number[]>> = { drone: [6, 12], cruise: [2, 4], ballistic: [2, 4], strike_jet: [1, 2], fighter: [1, 2], recon_drone: [1, 2] };

function stores(c: Crisis): Panel {
  const purse = purseOf(c, c.chair);
  const units = ['ballistic_launcher', 'cruise_launcher', 'drone_launcher', 'attack_helicopter'] as const;
  const tree = c.sim.findPlayer(c.nationId)?.techTree.units;
  return {
    kind: 'stores',
    title: 'Stores',
    note: `${money(purse)} in your purse`,
    rows: [
      ...STOCK_IDS.filter((id) => (STOCK_BUYERS[id] & c.chair) !== 0).map((id): Row => {
        const name = flightWords(c, id);
        const price = stockPrice(c.view.def.sides[c.side], id);
        return {
          id,
          title: name[0].toUpperCase() + name.slice(1),
          note: `${money(price)} each`,
          figure: String(c.view.stock[id]),
          acts: LOTS[id].map((n) => ({
            id: `n${n}`,
            label: `+${n}`,
            off: missing(c, c.chair, price * n),
            act: cmd({ type: 'BUY', item: id, count: n }, `Bought ${countOf(c, n, id)}`),
          })),
        };
      }),
      ...(c.chair === CHAIR_AIR
        ? units.flatMap((id): Row[] => {
            const base = buildersOf(c, id)[0];
            const def = tree?.[id];
            if (!def || !base) return [];
            const have = c.own.filter((e) => e.typeId === id).length;
            return [
              {
                id,
                title: def.name,
                note: `${money(def.cost)} · built at ${nameOf(c, base)}`,
                figure: String(have),
                acts: [{ id: 'one', label: '+1', off: armyFull(c, id) ?? missing(c, c.chair, def.cost), act: cmd({ type: 'BUILD_UNIT', producerId: base.id, unitTypeId: id, count: 1 }, `${def.name} ordered`) }],
              },
            ];
          })
        : []),
    ],
  };
}

function raids(c: Crisis): Panel {
  const { crews } = c.view;
  const raid = (id: string, label: string, order: LocalCommand & TheatreOrder, said: string): RowAct[] => (holds(c, CHAIR_SPECIAL) ? [{ id, label, tone: 'main', off: refusal(c, order), act: cmd(order, said) }] : []);
  return {
    kind: 'raids',
    title: 'Raids',
    note: teamsOut(opsOf(c, CHAIR_SPECIAL).length),
    rows: [
      ...crews.map((q): Row => ({ id: `c${q.id}`, title: 'Crew down', note: `near ${placeName(c, q)} · ${secondsOf(q.untilTick - c.view.tick)} s left`, tone: 'err', at: { x: q.x, y: q.y }, acts: raid('rescue', 'Rescue', { type: 'RUN_OP', op: 'rescue', targetId: q.id, target: { x: q.x, y: q.y } }, 'A team leaves for the crew') })),
      ...targetsOf(c)
        .filter((t) => t.e.kind === 'structure' && t.e.typeId !== 'sam_point' && t.e.typeId !== 'sea_post')
        .slice(0, 10)
        .map(({ e, guards }): Row => ({
          id: `e${e.id}`,
          title: nameOf(c, e),
          note: isDown(e) ? 'out of action already' : guards ? `${guards} ${guards === 1 ? 'battery sees' : 'batteries see'} your helicopters` : 'a quiet way in',
          tone: isDown(e) ? 'dim' : guards ? 'warn' : 'ok',
          at: middleOf(e),
acts: raid('sabotage', 'Sabotage', { type: 'RUN_OP', op: 'sabotage', targetId: e.id, target: middleOf(e) }, `A team leaves for ${nameOf(c, e)}`),
        })),
    ],
  };
}

function aims(c: Crisis): Panel {
  const side = c.view.def.sides[c.side];
  const own = side.aims;
  const ready = (a: AimId) => c.view.tick >= AIM_COUNT_FROM_TICK && (c.view.aims.find((q) => q.id === a)?.progress ?? 0) < 100 && countsNow(c.view, a);
  return {
    kind: 'aims',
    title: 'War aim',
    note: c.view.foeAim ? `Theirs: ${aimWords(c.view.def.sides[1 - c.side], c.view.foeAim.id).name}, ${Math.round(c.view.foeAim.progress)}%` : `Reaching yours ${aimWorthWords(c.view.def.sides[1 - c.side])}. Theirs is not known`,
    rows: AIM_IDS.filter((a) => own.includes(a)).map((a) => {
      const on = c.view.aim?.id === a;
      return {
        id: a,
        title: aimWords(side, a).name,
        note: on ? `${aimNow(c, a).full}. ${aimWords(side, a).how}` : `${ready(a) ? 'Its time would run now. ' : ''}${aimWords(side, a).how}`,
        whole: on,
        tone: on ? 'main' : ready(a) ? 'ok' : 'dim',
        figure: on && a !== 'disarm' ? `${Math.round(c.view.aim!.progress)}%` : undefined,
        acts: holds(c, CHAIR_PRESIDENT) && !on ? [{ id: 'set', label: 'Choose', tone: 'main' as const, act: cmd({ type: 'SET_AIM', aim: a }, `War aim: ${aimWords(side, a).name}`) }] : [],
      };
    }),
  };
}

function peace(c: Crisis): Panel {
  const [own, foe] = [c.view.will[c.side], c.view.will[1 - c.side]];
  const early = c.view.tick < PEACE_FROM_TICK ? `Talks open in ${Math.ceil((PEACE_FROM_TICK - c.view.tick) / TICK_RATE_HZ / 60)} min` : null;
  const { offer } = c.view;
  return {
    kind: 'peace',
    title: 'Peace',
    note: early ?? 'A truce is a draw. A demand ends it as your victory',
    rows: [
      ...(offer
        ? [
            {
              id: 'offer',
              title: offer.terms === 'truce' ? 'They offer a truce' : 'They demand that you give in',
              note: `${secondsOf(offer.until - c.view.tick)} s to answer`,
              tone: 'main' as const,
              acts: [
                { id: 'yes', label: 'Accept', tone: 'main' as const, act: cmd({ type: 'ANSWER_PEACE', accept: true }) },
                { id: 'no', label: 'Refuse', act: cmd({ type: 'ANSWER_PEACE', accept: false }) },
              ],
            },
          ]
        : []),
      { id: 'truce', title: 'Offer a truce', note: 'A draw, while both wills are close', acts: [{ id: 'go', label: 'Offer', off: early ?? (Math.abs(own - foe) > 300 ? 'One side is too far ahead' : null), act: cmd({ type: 'OFFER_PEACE', terms: 'truce' }, 'A truce is offered') }] },
      { id: 'demand', title: 'Demand that they give in', note: 'When their will is nearly gone', acts: [{ id: 'go', label: 'Demand', off: early ?? (foe >= 300 ? 'Their will is still too strong' : null), act: cmd({ type: 'OFFER_PEACE', terms: 'demand' }, 'They have your demand') }] },
    ],
  };
}

/** People without a row of their own among the chairs: friends without a chair, and the people of the enemy. Everybody can be muted here. */
const others = (c: Crisis): Row[] =>
  c.sim.state.seats
    .filter((s) => s.kind === 'human' && s.active && s.id !== c.seatId && (s.nationIndex !== c.side || s.roles === 0))
    .map((s) => ({
      id: `p${s.id}`,
      title: s.name,
      note: s.nationIndex === c.side ? 'on your side, without a chair' : `plays for ${c.sim.state.players[s.nationIndex]?.name ?? 'the enemy'}`,
      tone: 'dim',
      acts: [muteAct(s.name, s.id), removeAct(s.name, s.id)],
    }));
const muteAct = (name: string, seatId: string): RowAct => ({ id: 'mute', label: isMuted(name, seatId) ? 'Unmute' : 'Mute', act: { do: 'mute', name, seatId } });
const removeAct = (name: string, seatId: string): RowAct => ({ id: 'remove', label: 'Remove', act: { do: 'remove', name, seatId } });

const askFor = (chair: number, ask: AskId, at: TilePos, name?: string): Act => cmd({ type: 'ASK_CHAIR', chair, ask, target: { x: at.x, y: at.y } }, `Asked ${CHAIR_SHORT[chair]}${name ? `: ${ASK_WORDS[ask].verb.toLowerCase()} ${withThe(name)}` : ''}`);

/** The places one chair can be asked about, the best first: its button is lit. */
function asking(c: Crisis, { chair, ask }: Asking): Panel {
  const places = askPlaces(c, chair, ask);
  const open = c.view.requests.find((r) => r.chair === chair && r.ask === ask);
  const others = CHAIR_ASKS[chair].filter((a) => a !== 'money');
  return {
    kind: 'ask',
    title: `Ask ${CHAIR_SHORT[chair]}`,
    note: places.length ? undefined : 'There is no place for it now',
    rows: places.map((p, i): Row => {
      const asked = open !== undefined && distance(open.target, p.at) === 0;
      return {
        id: `p${p.at.x}/${p.at.y}`,
        title: p.name,
        note: p.no ?? p.note,
        tone: asked ? 'ok' : p.no ? 'dim' : i === 0 ? 'main' : undefined,
        at: p.at,
        figure: asked ? 'Asked' : undefined,
        acts: asked ? [] : [{ id: 'ask', label: ASK_WORDS[ask].verb, tone: i === 0 && !p.no ? 'main' : undefined, off: p.no, act: askFor(chair, ask, p.at, p.name) }],
      };
    }),
    choices: others.length > 1 ? [{ id: 'what', label: 'What for', options: others.map((a) => ({ id: a, label: ASK_WORDS[a].verb, on: a === ask, act: { do: 'ask', chair, ask: a } })) }] : [],
  };
}

/** The eight chairs: who sits there, what is asked of them, and what one can do about it. */
function cabinet(c: Crisis): Panel {
  const own = CHAIR_ORDER.filter((b) => holds(c, b)).length;
  return {
    kind: 'cabinet',
    title: 'Cabinet',
    note: 'Ask a chair for help, or take one from a bot',
    rows: [...CHAIR_ORDER.map((chair): Row => {
      const q = c.view.chairs.find((o) => o.chair === chair);
      const mine = holds(c, chair);
      const open = c.view.requests.find((r) => r.chair === chair);
      const { ask, place } = bestAsk(c, chair);
      const no = ask === 'money' ? c.sim.askRefusal(c.seatId, { chair, ask }) : (place?.no ?? (place ? null : 'There is no place for it now'));
      return {
        id: `c${chair}`,
        chair,
        title: chairTitle(chair),
        note: open ? `${ASK_WORDS[open.ask].short}${open.ask === 'money' ? ` for ${CHAIR_SHORT[open.forChair] ?? ''}` : `: ${requestName(c, open.ask, open.target) ?? nearWords(c, open.target)}`}` : mine ? CHAIR_LINES[chair].does : ask === 'money' ? undefined : 'Or another place',
        // A bot's chair is known by the press that takes it.
        figure: mine ? 'You' : q?.bot ? undefined : (q?.name ?? 'Bot'),
        tone: mine ? 'main' : q && !q.bot ? 'ok' : 'dim',
        ...(mine || ask === 'money' ? {} : { open: { do: 'ask', chair, ask } as const }),
        acts: mine
          ? own > 1
            ? [{ id: 'back', label: 'Give to a bot', act: cmd({ type: 'RELEASE_ROLE', role: chair }) }]
            : []
          : [
              { id: 'ask', label: place ? `${ASK_WORDS[ask].verb} ${place.short}` : ASK_WORDS[ask].button, off: no, act: askFor(chair, ask, place?.at ?? c.look, place?.name) },
              ...(q && !q.bot ? [muteAct(q.name, q.seatId), removeAct(q.name, q.seatId)] : []),
              ...(q?.bot ? [{ id: 'take', label: 'Take', tone: 'main' as const, act: cmd({ type: 'CLAIM_VACANT_ROLE', role: chair }) }] : []),
            ],
      };
    }), ...others(c)],
  };
}

/** What each side lost its will by up to now, as the results will show it, and which losses cost the own side most. */
function will(c: Crisis, worst: readonly Loss[]): Panel {
  const causes = (i: number, whose: string): Row[] => {
    const { causes: lost, wonBack } = willSum(c.view.will[i], c.view.willLost[i]);
    const [bad, good] = whose === 'Our will' ? (['err', 'ok'] as const) : (['ok', 'err'] as const);
    return [
      ...lost.map(({ cause, percent }): Row => ({ id: `${whose}-${cause}`, title: `${whose}: ${causeWords(cause, i === c.side)}`, figure: `-${percent}%`, tone: bad })),
      ...(wonBack > 0 ? [{ id: `${whose}-back`, title: `${whose}: won back`, figure: `+${wonBack}%`, tone: good }] : []),
    ];
  };
  const own = causes(c.side, 'Our will');
  return {
    kind: 'will',
    title: `Our will ${Math.ceil(c.view.will[c.side] / 10)}%, theirs ${Math.ceil(c.view.will[1 - c.side] / 10)}%`,
    note: 'Whose will is gone has lost the war',
    rows: [
      ...own,
      ...(own.length ? [] : [{ id: 'none', title: 'Nothing lost yet', tone: 'dim' as const }]),
      ...worst.filter((l) => l.points >= 5).map((l) => ({ id: `loss-${l.name}-${l.fate}`, title: wordsOf([l]), note: lossPlace(c, l), figure: percentOf(l.points), ...(l.at ? { at: l.at } : {}) })),
      ...causes(1 - c.side, 'Their will'),
    ],
  };
}

/** The chair and the request whose places are listed. */
export interface Asking {
  chair: number;
  ask: AskId;
}
const PANELS: Readonly<Record<Exclude<PanelKind, 'ask'>, (c: Crisis, worst: readonly Loss[]) => Panel>> = { states, money: budget, bases, units, lanes, targets, stores, raids, aims, peace, cabinet, will };
/** `worst`: the costliest losses, for the panel of the will. */
export const panelOf = (c: Crisis, kind: PanelKind, worst: readonly Loss[] = [], ask: Asking | null = null): Panel => (kind !== 'ask' ? PANELS[kind](c, worst) : ask ? asking(c, ask) : cabinet(c));
