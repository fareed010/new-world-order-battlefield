/** What a press on the lit step did, in a few words for the step itself: what went where, and when it is there. Pure; read before the order is given. */
import { AID_TIERS, OPS, RAID_SOURCES, type AimId, type OpId } from '@/config/theatre';
import type { LocalCommand } from '@/engine';
import { CHAIR_SHORT } from '@/lib/crisis';
import type { TilePos } from '@/shared/types';
import { dealTitle, service } from './advice';
import type { Act } from './decks';
import { wayThere } from './fieldReports';
import { launchOf } from './preview';
import { chairOf, countOf, distance, flightTicks, foeWords, isDown, middleOf, money, nameOf, nearWords, placeWords, secondsOf, unitCount, withThe, type Crisis } from './view';
import { aimWords } from './words';

const placed = (c: Crisis, at: TilePos): string => placeWords(c, at).name ?? nearWords(c, at);

const OP_ANSWERS: Readonly<Record<OpId, (where: string) => string>> = {
  sabotage: (w) => `Team sent to ${w}`,
  spot: (w) => `Watch team sent to ${w}`,
  rescue: (w) => `Rescue on its way to the crew near ${w}`,
  guide: (w) => `Team guides our strikes: ${w}`,
  satellite: (w) => `Satellite turns to ${w}`,
  trace: (w) => `Searching for launchers: ${w}`,
  influence: (w) => `Our people start in ${w}`,
  decoy: (w) => `False launcher goes up: ${w}`,
  counter_spy: () => 'Guards take their posts',
  confirm: (w) => `Looking for ${w} again`,
  alert: (w) => `Batteries on alert: ${w}`,
  call: (w) => `Calling ${w}`,
  convoy: (w) => `Convoy sails: ${w}`,
  dig_in: (w) => `Troops dig in: ${w}`,
  muster: (w) => `Volunteers called up: ${w}`,
  resupply: (w) => `Interceptors sent to ${w}`,
  listen: (w) => `Listening in: ${w}`,
  sonar: (w) => `Listening for submarines: ${w}`,
  engineers: (w) => `Engineers sent to ${w}`,
};

function answerOf(c: Crisis, o: LocalCommand): string | null {
  const own = (ids: readonly number[]) => c.own.filter((e) => ids.includes(e.id));
  const state = (id: string | undefined) => withThe(c.view.def.states.find((s) => s.id === id)?.name ?? 'the neighbour');
  const target = (id: number | undefined, at: TilePos | undefined): string => {
    const foe = c.foes.find((e) => e.id === id);
    const mine = c.own.find((e) => e.id === id);
    return foe ? foeWords(c, foe) : mine ? withThe(nameOf(c, mine)) : at ? placed(c, at) : 'the place';
  };
  const { techTree } = c.sim.findPlayer(c.nationId) ?? {};
  switch (o.type) {
    case 'LAUNCH': {
      const go = launchOf(c, o);
      return `Sent: ${countOf(c, go?.count ?? o.count, o.weapon)} to ${target(o.targetId, o.target)}${go ? `, ${go.seconds} s` : ''}`;
    }
    case 'MOVE': {
      const units = own(o.unitIds);
      const ships = units.some((e) => e.naval);
      return `Sent: ${ships ? `${units.length} ${units.length === 1 ? 'ship' : 'ships'}` : unitCount(units.length)} to ${placed(c, o.target)}, about ${wayThere(c, units, o.target)} s`;
    }
    case 'LAY_MINES':
      return `Boats sent to lay mines: ${placed(c, o.target)}, about ${wayThere(c, own(o.unitIds), o.target)} s`;
    case 'USE_POWER':
      return o.target ? `Hypersonic missile away: ${placed(c, o.target)}` : null;
    case 'RUN_OP': {
      const where = o.stateId ? state(o.stateId) : target(o.op === 'rescue' ? undefined : o.targetId, o.target);
      const spec = OPS[o.op];
      const at = o.target;
      const from = spec.flies && at ? c.own.filter((e) => RAID_SOURCES.includes(e.typeId) && e.complete && !isDown(e)).map((e) => distance(middleOf(e), at)).sort((a, b) => a - b)[0] : undefined;
      return `${OP_ANSWERS[o.op](where)}, ${secondsOf((from === undefined ? 0 : flightTicks('raid_helo', from)) + spec.ticks)} s`;
    }
    case 'BUILD_STRUCTURE': {
      const def = techTree?.structures[o.structureTypeId];
      return `Building: ${def?.name ?? 'a battery'} beside ${placed(c, o.position)}${def ? `, ${secondsOf(def.buildTimeTicks)} s` : ''}`;
    }
    case 'BUILD_UNIT': {
      const [base] = own([o.producerId]);
      const n = o.count ?? 1;
      return `Ordered: ${n > 1 ? `${n} × ` : ''}${techTree?.units[o.unitTypeId]?.name ?? 'unit'}${base ? ` at ${withThe(nameOf(c, base))}` : ''}`;
    }
    case 'REPAIR': {
      const places = own(o.structureIds);
      return places.length === 1 ? `Crews sent to ${withThe(nameOf(c, places[0]))}` : `Crews sent to ${places.length} places`;
    }
    case 'BUY':
      return `Bought: ${countOf(c, o.count, o.item)}, ${c.view.stock[o.item] + o.count} in store`;
    case 'GRANT_FUNDS':
      return `${money(o.amount)} sent to ${service(o.chair)}`;
    case 'SET_BUDGET':
      return 'The new budget counts from the next income';
    case 'SET_PRIORITY':
      return o.chair ? `The yards work for the ${CHAIR_SHORT[o.chair]} first` : 'The yards work for everybody alike';
    case 'SET_AIM':
      return `Our war aim: ${aimWords(c.view.def.sides[c.side], o.aim as AimId).name}`;
    case 'SET_FIRE_POLICY':
      return 'The batteries have your order';
    case 'ASK_CHAIR': {
      const q = chairOf(c.view, o.chair);
      return `${q && !q.bot ? q.name : `The ${CHAIR_SHORT[o.chair]} chair`} has your request`;
    }
    case 'ASK_STATE':
      return o.act === 'envoy' ? `Envoy on the way to ${state(o.stateId)}` : o.act === 'warn' ? `${capital(state(o.stateId))} has our warning` : `${capital(state(o.stateId))} has our question`;
    case 'TRADE_PACT':
      return `Trade signed with ${state(o.stateId)}`;
    case 'SEND_AID':
      return `Aid sent to ${state(o.stateId)}: goodwill +${AID_TIERS[o.tier]?.standing ?? 0}`;
    case 'ACCEPT_DEAL': {
      const d = c.view.deals.find((q) => q.id === o.dealId);
      return d ? `Agreed: ${lower(dealTitle(c, d))}` : null;
    }
    case 'OFFER_PEACE':
      return o.terms === 'demand' ? 'They have our demand' : 'They have our offer';
    case 'ANSWER_PEACE':
      return o.accept ? 'Peace is agreed' : 'Refused: the war goes on';
    case 'LOAD':
      return `${capital(unitCount(o.unitIds.length))} go aboard`;
    case 'UNLOAD':
      return 'The troops go ashore';
    default:
      return null;
  }
}
const capital = (s: string) => s[0].toUpperCase() + s.slice(1);
const lower = (s: string) => s[0].toLowerCase() + s.slice(1);

/** Null for what shows itself: a list that opens, or a card that asks for its place. */
export const pressAnswer = (c: Crisis, act: Act): string | null => (act.do === 'command' && act.cmds[0] ? (answerOf(c, act.cmds[0]) ?? 'Order given') : null);
