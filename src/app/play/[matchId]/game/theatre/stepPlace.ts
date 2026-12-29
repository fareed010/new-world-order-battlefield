/** Where the lit next step happens: read from the order it would give, so that its ring on the map and the press never mean two places. Pure. */
import { OPS, RAID_SOURCES } from '@/config/theatre';
import type { Entity, LocalCommand } from '@/engine';
import type { TilePos } from '@/shared/types';
import type { NextStep } from './nextStep';
import { distance, isDown, middleOf, nameOf, nearWords, placeWords, readyOn, tileOf, type Crisis } from './view';

export interface StepPlace {
  at: TilePos;
  name: string;
  /** Where what is sent starts from; empty when nothing travels. */
  from: readonly TilePos[];
}

/** More lines than this from as many launchers hide the map. */
const LINES = 3;
const capital = (s: string) => s[0].toUpperCase() + s.slice(1);

/** "Shiraz air base", "Strait of Hormuz", or "Off Chabahar" where nothing has a name. */
const named = (c: Crisis, at: TilePos): string => capital(placeWords(c, at).name ?? nearWords(c, at));

/** Those of the units that stand nearest to the place lead the way. */
const leadOf = (units: readonly Entity[], to: TilePos): TilePos[] => units.map(tileOf).sort((a, b) => distance(a, to) - distance(b, to)).slice(0, 1);

function placeOfOrder(c: Crisis, o: LocalCommand): StepPlace | null {
  const own = (ids: readonly number[]) => c.own.filter((e) => ids.includes(e.id));
  const place = (at: TilePos, from: readonly TilePos[] = []): StepPlace => ({ at, name: named(c, at), from });
  const thing = (e: Entity | undefined): StepPlace | null => (e ? { at: middleOf(e), name: capital(nameOf(c, e)), from: [] } : null);
  const state = (id: string | null | undefined): StepPlace | null => {
    const s = c.view.def.states.find((q) => q.id === id);
    const site = s && c.view.def.sites.find((q) => q.stateId === s.id);
    return s && site ? { at: { x: site.x, y: site.y }, name: s.name, from: [] } : null;
  };
  switch (o.type) {
    case 'LAUNCH': {
      const ready = own(o.sourceIds).filter((e) => readyOn(e, o.weapon) > 0);
      return place(o.target, o.sourceIds.flatMap((id) => ready.filter((e) => e.id === id)).slice(0, Math.min(LINES, o.count)).map(middleOf));
    }
    case 'MOVE':
      return place(o.target, leadOf(own(o.unitIds), o.target));
    case 'LAY_MINES':
      return place(o.target, leadOf(own(o.unitIds), o.target));
    case 'USE_POWER':
      return o.target ? place(o.target) : null;
    case 'RUN_OP': {
      const foe = c.foes.find((e) => e.id === o.targetId);
      const at = o.target ?? (foe && middleOf(foe));
      if (!at) return thing(c.own.find((e) => e.id === o.targetId)) ?? state(o.stateId);
      const bases = OPS[o.op].flies ? c.own.filter((e) => RAID_SOURCES.includes(e.typeId) && e.complete && !isDown(e)) : [];
      return place(at, bases.map(middleOf).sort((a, b) => distance(a, at) - distance(b, at)).slice(0, 1));
    }
    case 'BUILD_STRUCTURE':
      return place(o.position);
    case 'BUILD_UNIT':
      return thing(c.own.find((e) => e.id === o.producerId));
    case 'REPAIR':
      return thing(c.own.find((e) => e.id === o.structureIds[0]));
    case 'ASK_CHAIR':
      return o.ask === 'money' ? null : place(o.target);
    case 'ASK_STATE':
    case 'SEND_AID':
    case 'TRADE_PACT':
      return state(o.stateId);
    case 'ACCEPT_DEAL':
      return state(c.view.deals.find((d) => d.id === o.dealId)?.stateId);
    default:
      return null;
  }
}

/** Null for a step that happens nowhere: money, the budget, a war aim, a list to open, or waiting. */
export function placeOf(c: Crisis, s: NextStep | null): StepPlace | null {
  // Of a wait only what can be watched has a place.
  if (!s || (s.wait && s.act.do !== 'look')) return null;
  if (s.act.do === 'command') return s.act.cmds[0] ? placeOfOrder(c, s.act.cmds[0]) : null;
  if (s.act.do === 'ride') {
    const { id } = s.act;
    const e = c.own.find((o) => o.id === id);
    return e ? { at: tileOf(e), name: capital(nameOf(c, e)), from: [] } : null;
  }
  const at = s.act.do === 'arm' || s.act.do === 'look' ? s.act.at : undefined;
  return at ? { at, name: named(c, at), from: [] } : null;
}
