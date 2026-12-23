/**
 * Text for the public live feed on Home and /matches (pure: no React, checked by
 * src/app/home/__checks__/feedSchema.ts). Works on feed messages of every schema version once
 * parseFeedMessage normalised them (docs/feed-schema.md): schema 2 sides carry `commanders`,
 * schema 1 sides (an older relay) only a name.
 */
import { getCountry, isCountryId } from '@/config/countries';
import { BASE_STRUCTURES, isBaseStructureId } from '@/config/structures';
import { RANDOM_MAP_ID, getMapCatalogEntry } from '@/config/maps/catalog';
import { withArticle } from '@/lib/article';
import type { FeedBattle, FeedEvent, FeedPlayer } from '@/shared/types';

export const NEUTRAL = '#9AA7B6';
/** At most this many call signs are spelled out for one nation (then "+N"). */
const MAX_NAMED_COMMANDERS = 2;

/**
 * A map's display name: "China theatre". Most maps are named after a nation, and a bare "China" beside
 * a battle's sides read as a second nation (playtest 5; polish loop 58 for the feed, globe and /matches).
 */
export function theatreName(mapId: string): string {
  const name = getMapCatalogEntry(mapId).name;
  return mapId === RANDOM_MAP_ID ? name : `${name} theatre`;
}

export function nationOf(p: FeedPlayer | null): { name: string; color: string } | null {
  if (!p?.countryId || !isCountryId(p.countryId)) return null;
  const c = getCountry(p.countryId);
  return { name: c.name, color: c.color };
}

/**
 * Who commands a side: its human call signs (schema 2, "+N" past two), else its name (an AI nation,
 * or a side from a schema 1 relay).
 */
export function commanderLabel(p: FeedPlayer): string {
  const c = p.commanders;
  if (!c || c.length === 0) return p.name;
  if (c.length <= MAX_NAMED_COMMANDERS) return c.join(' & ');
  return `${c.slice(0, MAX_NAMED_COMMANDERS).join(', ')} +${c.length - MAX_NAMED_COMMANDERS}`;
}

/** "Call sign (Nation)", or the call sign alone when the country is unknown. */
export function who(p: FeedPlayer | null): string {
  if (!p) return 'A commander';
  const n = nationOf(p);
  const label = commanderLabel(p);
  return n ? `${label} (${n.name})` : label;
}

/** A side's nation name (its own name when the country is unknown). */
export function sideName(p: FeedPlayer): string {
  return nationOf(p)?.name ?? p.name;
}

/** Winners of a finished battle or match_won event: winners (schema 2) or [winner] (schema 1). */
export function winnersOf(winners: FeedPlayer[] | undefined, winner: FeedPlayer | null): FeedPlayer[] {
  return winners && winners.length > 0 ? winners : winner ? [winner] : [];
}

/** How many human commanders fight for a side, or null when unknown (schema 1) / 'ai' (none). */
export function commanderCount(p: FeedPlayer): number | 'ai' | null {
  if (!p.commanders) return null;
  return p.commanders.length === 0 ? 'ai' : p.commanders.length;
}

function structureName(id: string | undefined): string {
  return id && isBaseStructureId(id) ? BASE_STRUCTURES[id].name : 'structure';
}

function aStructure(id: string | undefined): string {
  return withArticle(structureName(id));
}

/** One feed line: lead (bold), rest, and the colour of the nation it is about. */
export function describe(e: FeedEvent): { lead: string; rest: string; color: string } {
  const color = nationOf(e.actor)?.color ?? nationOf(e.target)?.color ?? NEUTRAL;
  switch (e.kind) {
    case 'match_started': {
      const sides = (e.players ?? []).map(sideName);
      return sides.length
        ? { lead: 'Battle started:', rest: sides.join(' vs '), color: NEUTRAL }
        : { lead: 'Battle started', rest: '', color: NEUTRAL };
    }
    case 'structure_destroyed':
      return e.actor
        ? { lead: who(e.actor), rest: `destroyed ${who(e.target)}'s ${structureName(e.structureType)}`, color }
        : { lead: who(e.target), rest: `lost ${aStructure(e.structureType)}`, color };
    case 'structure_captured':
      return { lead: who(e.actor), rest: `captured ${aStructure(e.structureType)}`, color };
    case 'superweapon_fired': {
      const c = e.actor?.countryId && isCountryId(e.actor.countryId) ? getCountry(e.actor.countryId) : null;
      return { lead: who(e.actor), rest: `fired ${c ? c.superweapon.name : 'a superweapon'}`, color };
    }
    case 'player_defeated':
      return { lead: who(e.target), rest: 'was defeated', color };
    case 'player_left':
      return { lead: who(e.actor), rest: 'left the battle', color };
    case 'match_won': {
      const winners = winnersOf(e.winners, e.actor);
      if (winners.length > 1) return { lead: winners.map(sideName).join(' & '), rest: 'won the battle as allies', color };
      return { lead: who(e.actor), rest: 'won the battle', color };
    }
    case 'match_drawn':
      return { lead: 'Battle ended', rest: 'in a draw', color: NEUTRAL };
  }
}

function clock(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/** A battle card's detail line, badge and badge colour. */
export function battleLine(b: FeedBattle, now: number): { detail: string; badge: string; tone: string } {
  const sides = b.players.map(sideName).join(' vs ');
  if (b.phase === 'lobby') {
    return { detail: `Lobby open · ${b.players.length} of ${b.maxPlayers} commanders`, badge: 'waiting', tone: '#F2B544' };
  }
  if (b.phase === 'finished') {
    const winners = winnersOf(b.winners, b.winner);
    const result = winners.length ? `${winners.map(sideName).join(' & ')} won` : 'Draw';
    return { detail: `${sides} · ${result}`, badge: 'ended', tone: NEUTRAL };
  }
  return { detail: `${sides} · ${clock(now - (b.startedAt ?? now))}`, badge: 'live', tone: '#F0727A' };
}

/** Sums one bloc's superpowers over the feed's per-nation tally. */
export function blocTotals(nations: ReadonlyArray<{ countryId: string; winsToday: number; battlesToday: number; activeCommanders: number }> | undefined, members: readonly string[]) {
  let wins = 0;
  let battles = 0;
  let commanders = 0;
  for (const n of nations ?? []) {
    if (!members.includes(n.countryId)) continue;
    wins += n.winsToday;
    battles += n.battlesToday;
    commanders += n.activeCommanders;
  }
  return { wins, battles, commanders };
}
