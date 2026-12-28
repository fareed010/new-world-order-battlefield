/** Words for the events on the map (src/engine/mapEvents.ts): alert lines, and the label on the marker. */

import type { MapEvent, MapEventNews } from '@/engine';
import { MAP_EVENTS } from '@/config/mapEvents';
import { TICK_RATE_HZ, type PlayerId } from '@/shared/types';

/** Seconds as the player counts them. */
const seconds = (ticks: number) => Math.max(0, Math.ceil(ticks / TICK_RATE_HZ));

/** The alert for a piece of news, or null when it is not worth one. `call`: something to go for now. */
export function mapEventLine(n: MapEventNews, me: PlayerId, nameOf: (id: PlayerId) => string): { text: string; call: boolean } | null {
  const rule = MAP_EVENTS[n.kind];
  const mine = n.playerId === me;
  const who = n.playerId === null ? '' : mine ? 'You' : nameOf(n.playerId);
  const extra = mine && n.inPerson ? ' (+50% for going yourself)' : '';
  switch (n.what) {
    case 'announced':
      // The label on the map counts: a number here would stand still beside it.
      return { text: `${rule.name} soon: ${rule.goal}`, call: true };
    case 'taken':
      if (!mine) return n.kind === 'supply' ? { text: `${who} took a crate`, call: false } : { text: `${who} destroyed a convoy truck`, call: false };
      return { text: `${n.kind === 'supply' ? 'Crate' : 'Truck'}: +$${n.credits}${extra}`, call: false };
    case 'held':
      return { text: mine ? `You hold the ${rule.name.toLowerCase()}: it pays while no rival is in it` : `${who} holds the ${rule.name.toLowerCase()}`, call: false };
    case 'over':
      if (n.kind !== 'satellite') return { text: `${rule.name} over`, call: false };
      if (n.playerId === null) return { text: 'The satellite burned out: nobody took it', call: false };
      return { text: mine ? `Satellite taken: +$${n.credits}${extra}, and you see the whole map for ${seconds(MAP_EVENTS.satellite.intelTicks)} s` : `${who} took the satellite and sees the whole map`, call: false };
    case 'started':
      return null;
  }
}

/** Name and one short line of state for the marker on the battlefield. */
export function mapEventLabel(e: MapEvent, tick: number, me: PlayerId, nameOf: (id: PlayerId) => string): { title: string; detail: string } {
  const title = MAP_EVENTS[e.kind].name;
  if (e.overTick >= 0) return { title, detail: 'over' };
  if (tick < e.startTick) return { title, detail: `in ${seconds(e.startTick - tick)} s` };
  const holder = e.holderId === null ? null : e.holderId === me ? 'you' : nameOf(e.holderId);
  if (e.kind === 'supply') {
    const left = e.crates.filter((c) => c.takenBy === null).length;
    return { title, detail: `${left} ${left === 1 ? 'crate' : 'crates'} left` };
  }
  if (e.kind === 'convoy') {
    const left = e.truckIds.length + MAP_EVENTS.convoy.trucks - e.trucksSent;
    return { title, detail: `${left} ${left === 1 ? 'truck' : 'trucks'} left` };
  }
  if (e.contested) return { title, detail: 'contested' };
  if (e.kind === 'satellite') return { title, detail: holder ? `${holder} ${Math.floor((e.progress * 100) / MAP_EVENTS.satellite.captureTicks)}%` : MAP_EVENTS.satellite.goal };
  return { title, detail: `${holder ? `pays ${holder}` : MAP_EVENTS.zone.goal} · ${seconds(e.endTick - tick)} s` };
}
