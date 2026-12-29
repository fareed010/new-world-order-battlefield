/**
 * What a bot answers to a phrase that is no request of the rules (ASK_IDS): how it stands with what he was asked, and what that
 * chair does about it by itself. It promises nothing its program would not do. Pure.
 */
import { BATTERIES, CHAIR_AIR, CHAIR_DEFENCE, CHAIR_NAVY, CHAIR_PRESIDENT, PEACE, type FirePolicy } from '@/config/theatre';
import { thinkDefence } from '@/engine/ai/cabinet/defence';
import { TRUCE_UNDER, TRUCE_WITHIN, thinkPresident, truceDue } from '@/engine/ai/cabinet/president';
import type { MapMark } from '@/shared/types';
import type { QuickId } from '@/shared/talk';
import { botOrders } from './nextStep';
import type { PanelKind } from './decks';
import { ATTACKS } from './strikes';
import { chairOf, countOf, foeWords, placeName, secondsOf, withThe, type Crisis } from './view';

export interface Answer {
  chair: number;
  text: string;
}

/** Whether their President could sign a truce now: a person decides for himself, a bot asks his program and signs nothing for people. */
function truceWith(c: Crisis, mine: number, theirs: number): 'may' | 'people' | 'early' {
  const people = c.sim.state.seats.filter((s) => s.kind === 'human' && s.active && s.nationIndex === 1 - c.side);
  if (people.some((s) => (s.roles & CHAIR_PRESIDENT) !== 0)) return 'may';
  if (people.length) return 'people';
  return truceDue(theirs, mine) ? 'may' : 'early';
}

function ofPeace(c: Crisis): string {
  const { view } = c;
  const [mine, theirs] = [view.will[c.side], view.will[1 - c.side]];
  if (view.offer) return 'They made us an offer. Only a person answers it: take my chair (B).';
  if (view.tick < PEACE.fromTick) return `It is too early: talks open in ${Math.ceil(secondsOf(PEACE.fromTick - view.tick) / 60)} min.`;
  const again = view.peaceAt < 0 ? 0 : view.peaceAt + PEACE.betweenTicks - view.tick;
  if (again > 0) return `We made an offer already: the next can go out in ${secondsOf(again)} s.`;
  if (botOrders(c, thinkPresident).some((o) => o.type === 'OFFER_PEACE')) return 'Their will is nearly gone: I ask them to give in.';
  if (Math.abs(mine - theirs) <= PEACE.truceWithin) {
    const truce = truceWith(c, mine, theirs);
    if (truce === 'may') return 'They may take a truce. I sign none without you: take my chair (B) and offer it.';
    if (truce === 'people') return 'No truce yet: their President is a bot and signs nothing for his people. One of them must take his chair.';
    return `No truce yet: a bot signs one only when both wills are under ${TRUCE_UNDER / 10}% and within ${TRUCE_WITHIN / 10}% of each other.`;
  }
  return mine > theirs ? `We are ahead: I ask them to give in when their will is nearly gone. It is at ${Math.ceil(theirs / 10)}%.` : `They are too far ahead for a truce: we must come within ${PEACE.truceWithin / 10}% of their will.`;
}

const FIRE: Readonly<Record<FirePolicy, string>> = { all: 'Our batteries fire at everything', save: 'We spare the best interceptors', hold: 'We only fire at what comes at us' };
function ofInterceptors(c: Crisis): string {
  const order = botOrders(c, thinkDefence).find((o) => o.type === 'SET_FIRE_POLICY');
  let [left, full] = [0, 0];
  for (const e of c.own) {
    const id = e.battery && (e.kind === 'unit' ? c.sim.getUnitDef(e) : c.sim.getStructureDef(e))?.airDefence;
    if (!e.battery || !id) continue;
    left += e.battery.rounds;
    full += BATTERIES[id].magazine;
  }
  return `${FIRE[order?.type === 'SET_FIRE_POLICY' ? order.policy : c.view.policy]}: ${Math.floor((left * 100) / Math.max(1, full))}% are loaded.`;
}

/** Nothing that is made ready now arrives sooner than this. */
const JOIN_S = 15;
/** Of the strikes under way the one that arrives last: with that one there is most time to join. */
function ofWaiting(c: Crisis): string {
  const f = c.view.flights.filter((q) => q.own && ATTACKS.includes(q.kind) && (q.phase === 'ready' || q.phase === 'out')).sort((a, b) => b.arriveAt - a.arriveAt || a.id - b.id)[0];
  if (!f) return 'No strike of ours is on its way: you miss nothing.';
  const foe = c.foes.find((e) => e.id === f.targetId);
  const where = foe ? foeWords(c, foe) : withThe(placeName(c, f.target));
  const left = secondsOf(f.arriveAt - c.view.tick);
  const flies = (c.roles & (CHAIR_AIR | CHAIR_NAVY)) !== 0;
  return `${countOf(c, f.count, f.kind)} of ours ${f.count === 1 ? 'reaches' : 'reach'} ${where} in ${left} s: ${left < JOIN_S ? 'too soon to join, wait for the next' : flies ? 'yours can arrive together' : 'be ready by then'}.`;
}

/** Who answers, the first chair that is not the asker's own; and where he does it himself when it is. */
const ANSWERS: Readonly<Partial<Record<MapMark | QuickId, { of: readonly number[]; own?: PanelKind; say: (c: Crisis) => string }>>> = {
  peace: { of: [CHAIR_PRESIDENT], own: 'peace', say: ofPeace },
  careful: { of: [CHAIR_DEFENCE], own: 'bases', say: ofInterceptors },
  wait: { of: [CHAIR_AIR, CHAIR_NAVY], say: ofWaiting },
};

/** The answer of a bot, the list of the asker's own where it is his own work, or null: a person answers for himself. */
export function answerTo(c: Crisis, phrase: MapMark | QuickId): Answer | { panel: PanelKind } | null {
  const a = ANSWERS[phrase];
  if (!a) return null;
  const chair = a.of.find((q) => (c.roles & q) === 0);
  if (!chair) return a.own ? { panel: a.own } : null;
  return chairOf(c.view, chair)?.bot ? { chair, text: a.say(c) } : null;
}
