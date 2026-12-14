'use client';

import Link from 'next/link';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { PLAYABLE_COUNTRY_IDS, getCountry, isCountryId } from '@/config/countries';
import { getMapCatalogEntry } from '@/config/maps/catalog';
import { BASE_STRUCTURES, isBaseStructureId } from '@/config/structures';
import { getFeed, type FeedSnapshot } from '@/lib/feedClient';
import type { FeedBattle, FeedEvent, FeedNationTally, FeedPlayer } from '@/shared/types';

const NEUTRAL = '#9AA7B6';

function nationOf(p: FeedPlayer | null): { name: string; color: string } | null {
  if (!p?.countryId || !isCountryId(p.countryId)) return null;
  const c = getCountry(p.countryId);
  return { name: c.name, color: c.color };
}

function who(p: FeedPlayer | null): string {
  if (!p) return 'A commander';
  const n = nationOf(p);
  return n ? `${p.name} (${n.name})` : p.name;
}

function structureName(id: string | undefined): string {
  return id && isBaseStructureId(id) ? BASE_STRUCTURES[id].name : 'a structure';
}

function mapName(id: string): string {
  return getMapCatalogEntry(id).name;
}

/** One feed line: lead (bold), rest, and the colour of the nation it is about. */
function describe(e: FeedEvent): { lead: string; rest: string; color: string } {
  const color = nationOf(e.actor)?.color ?? nationOf(e.target)?.color ?? NEUTRAL;
  switch (e.kind) {
    case 'match_started': {
      const sides = (e.players ?? []).map((p) => nationOf(p)?.name ?? p.name);
      return sides.length
        ? { lead: 'Battle started:', rest: sides.join(' vs '), color: NEUTRAL }
        : { lead: 'Battle started', rest: '', color: NEUTRAL };
    }
    case 'structure_destroyed':
      return e.actor
        ? { lead: who(e.actor), rest: `destroyed ${who(e.target)}'s ${structureName(e.structureType)}`, color }
        : { lead: who(e.target), rest: `lost a ${structureName(e.structureType)}`, color };
    case 'structure_captured':
      return { lead: who(e.actor), rest: `captured a ${structureName(e.structureType)}`, color };
    case 'superweapon_fired': {
      const c = e.actor?.countryId && isCountryId(e.actor.countryId) ? getCountry(e.actor.countryId) : null;
      return { lead: who(e.actor), rest: `fired ${c ? c.superweapon.name : 'a superweapon'}`, color };
    }
    case 'player_defeated':
      return { lead: who(e.target), rest: 'was defeated', color };
    case 'player_left':
      return { lead: who(e.actor), rest: 'left the battle', color };
    case 'match_won':
      return { lead: who(e.actor), rest: 'won the battle', color };
    case 'match_drawn':
      return { lead: 'Battle ended', rest: 'in a draw', color: NEUTRAL };
  }
}

function ago(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 5) return 'now';
  if (s < 60) return `${s}s`;
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  return `${Math.floor(s / 3600)}h`;
}

function clock(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

function battleLine(b: FeedBattle, now: number): { detail: string; badge: string; tone: string } {
  const sides = b.players.map((p) => nationOf(p)?.name ?? p.name).join(' vs ');
  if (b.phase === 'lobby') {
    return { detail: `Lobby open · ${b.players.length} of ${b.maxPlayers} commanders`, badge: 'waiting', tone: '#F2B544' };
  }
  if (b.phase === 'finished') {
    const result = b.winner ? `${nationOf(b.winner)?.name ?? b.winner.name} won` : 'Draw';
    return { detail: `${sides} · ${result}`, badge: 'ended', tone: NEUTRAL };
  }
  return { detail: `${sides} · ${clock(now - (b.startedAt ?? now))}`, badge: 'live', tone: '#F0727A' };
}

/** Re-render every second so ages and match clocks tick. */
function useNow(offsetMs: number): number {
  const [now, setNow] = useState(0);
  useEffect(() => {
    const tick = () => setNow(Date.now() + offsetMs);
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [offsetMs]);
  return now;
}

/** The live feed store (shared by the home ticker, the globe backdrop and /matches Live battles). */
export function useFeed(): FeedSnapshot {
  const feed = getFeed();
  return useSyncExternalStore(feed.subscribe, feed.getSnapshot, feed.getServerSnapshot);
}

/**
 * Home's live section (docs/player-flows.md 6.1): the feed ticker plus a link to Matches. The
 * battlefield list moved to /matches ("Live battles").
 */
export function HomeLive() {
  const snap = useFeed();
  const now = useNow(snap.clockOffsetMs);
  const stats = snap.stats;
  const inProgress = snap.battles.filter((b) => b.phase === 'in_game');
  const fronts = new Set(inProgress.map((b) => b.mapId)).size;
  const open = stats?.openLobbies ?? 0;

  return (
    <section aria-labelledby="feed-title" className="flex min-w-0 flex-col gap-3 rounded-sm bg-[rgba(8,12,16,0.82)] p-3 backdrop-blur-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="feed-title" className="font-mono text-[12px] font-semibold uppercase tracking-[0.18em] text-[var(--text-muted)]">
          Live from the front
        </h2>
        <LiveBadge status={snap.status} battles={stats?.battlesInProgress ?? 0} fronts={fronts} />
      </div>
      {/* Announce only the newest event, and only when it changes (not the ticking timestamps). */}
      <p aria-live="polite" className="sr-only">
        {snap.events[0] ? `${describe(snap.events[0]).lead} ${describe(snap.events[0]).rest} on ${mapName(snap.events[0].mapId)} map` : ''}
      </p>
      {snap.events.length === 0 ? (
        <EmptyState status={snap.status} what="No battle news yet. PLAY and your battle shows up here." />
      ) : (
        <ol className="flex flex-col divide-y divide-[var(--line)] border border-[var(--line)] bg-[var(--panel-solid)]">
          {snap.events.slice(0, 6).map((e, i) => {
            const d = describe(e);
            return (
              <li key={e.id} className={`flex items-center gap-3 px-3 py-2.5 ${i === 0 ? 'bg-[rgba(242,181,68,0.06)]' : ''}`}>
                {/* The relative time ticks every second: keep it out of the accessibility tree. */}
                <span aria-hidden="true" className="w-10 shrink-0 font-mono text-[11px] text-[var(--text-dim)]">
                  {ago(now - e.at)}
                </span>
                <span className="h-2 w-2 shrink-0 rotate-45" style={{ background: d.color }} />
                <span className="min-w-0 flex-1 text-[13px] leading-snug text-[var(--text)]">
                  <strong className="font-semibold text-[var(--text-strong)]">{d.lead}</strong> {d.rest}
                </span>
                <span className="hidden whitespace-nowrap font-mono text-[10px] uppercase tracking-[0.12em] text-[var(--text-dim)] sm:inline">{mapName(e.mapId)}</span>
              </li>
            );
          })}
        </ol>
      )}
      <Link href="/matches" className="inline-flex items-center self-start pointer-coarse:min-h-10 font-mono text-[11px] uppercase tracking-[0.14em] text-[var(--accent)] hover:underline">
        {/* openLobbies counts private rooms too, so it is worded as activity, not as joinable briefings. */}
        {open > 0 ? `${open} lobb${open === 1 ? 'y' : 'ies'} forming worldwide · Browse matches →` : 'Browse matches →'}
      </Link>
    </section>
  );
}

/** Front statistics as a stencil strip. */
export function FrontStats() {
  const stats = useFeed().stats;
  return (
    <dl className="grid grid-cols-3 divide-x divide-[var(--line)] border border-[var(--line)] bg-[var(--panel-solid)]">
      <Stat value={stats?.battlesInProgress} label="Battles live" />
      <Stat value={stats?.commandersOnline} label="Online" />
      <Stat value={stats?.structuresRazedToday} label="Razed today" />
    </dl>
  );
}

/**
 * Per-nation tally (backlog M5.1): for each playable nation, commanders fighting for it right now
 * and today's battles and wins. The relay sends counts only, so nothing here names a player.
 */
export function NationTally() {
  const stats = useFeed().stats;
  const rows = new Map<string, FeedNationTally>((stats?.nations ?? []).map((n) => [n.countryId, n]));
  const known = stats?.nations !== undefined;
  return (
    <section aria-labelledby="nation-tally-title" className="flex flex-col border border-[var(--line)] bg-[var(--panel-solid)]">
      <div className="flex items-baseline justify-between gap-2 border-b border-[var(--line)] px-3 py-2">
        <h2 id="nation-tally-title" className="font-mono text-[11px] font-semibold uppercase tracking-[0.16em] text-[var(--text-muted)]">
          Nations at war
        </h2>
        <span aria-hidden="true" className="font-mono text-[10px] uppercase tracking-[0.12em] text-[var(--text-dim)]">
          Now · Battles · Wins today
        </span>
      </div>
      <table className="w-full text-[13px]">
        <thead className="sr-only">
          <tr>
            <th scope="col">Nation</th>
            <th scope="col">Commanders in battle now</th>
            <th scope="col">Battles today</th>
            <th scope="col">Wins today</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-[var(--line)]">
          {PLAYABLE_COUNTRY_IDS.map((id) => {
            const c = getCountry(id);
            const n = rows.get(id);
            const cell = (v: number | undefined) => (known && v !== undefined ? v.toLocaleString('en-US') : '–');
            const active = (n?.activeCommanders ?? 0) > 0;
            return (
              <tr key={id}>
                <th scope="row" className="px-3 py-1.5 text-left font-semibold text-[var(--text-strong)]">
                  <span className="flex items-center gap-2">
                    <span aria-hidden className="h-2 w-2 shrink-0 rotate-45" style={{ background: c.color }} />
                    {c.name}
                  </span>
                </th>
                <td className={`w-14 px-2 py-1.5 text-right font-mono tabular-nums ${active ? 'text-[#F7A6AC]' : 'text-[var(--text-muted)]'}`}>
                  {cell(n?.activeCommanders)}
                </td>
                <td className="w-14 px-2 py-1.5 text-right font-mono tabular-nums text-[var(--text)]">{cell(n?.battlesToday)}</td>
                <td className="w-14 px-3 py-1.5 text-right font-mono tabular-nums text-[var(--accent)]">{cell(n?.winsToday)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </section>
  );
}

/** Read-only feed battles (no Join: feed rooms carry no code). Used by /matches. */
export function LiveBattles() {
  const snap = useFeed();
  const now = useNow(snap.clockOffsetMs);
  const battles = snap.battles.filter((b) => b.phase !== 'lobby');
  return (
    <section aria-labelledby="live-battles" className="flex flex-col gap-3">
      <h2 id="live-battles" className="font-mono text-[12px] font-semibold uppercase tracking-[0.18em] text-[var(--text-muted)]">
        Live battles
      </h2>
      {battles.length === 0 ? (
        <EmptyState status={snap.status} what="No battles running right now." />
      ) : (
        <ul className="grid grid-cols-1 gap-2 md:grid-cols-2 lg:grid-cols-3">
          {battles.slice(0, 9).map((b) => {
            const line = battleLine(b, now);
            return (
              <li key={b.id} className="flex items-center gap-3 rounded-sm border border-[var(--line)] bg-[var(--panel)] px-3 py-2.5">
                <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <span className="font-semibold text-[var(--text-strong)]">{mapName(b.mapId)}</span>
                  <span className="truncate text-xs text-[var(--text-muted)]">{line.detail}</span>
                </span>
                <span className="font-mono text-[11px] uppercase tracking-[0.12em]" style={{ color: line.tone }}>
                  {line.badge}
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

function LiveBadge({ status, battles, fronts }: { status: FeedSnapshot['status']; battles: number; fronts: number }) {
  if (status !== 'live') {
    return (
      <span className="inline-flex items-center gap-2 font-mono text-[11px] font-semibold uppercase tracking-[0.12em] text-[var(--text-muted)]">
        <span className="h-2 w-2 bg-slate-500" />
        {status === 'connecting' ? 'Connecting to the front…' : 'Live feed offline'}
      </span>
    );
  }
  // No battles: a calm steady dot, not the red pulsing LIVE alarm.
  if (battles === 0)
    return (
      <span className="inline-flex items-center gap-2 font-mono text-[11px] font-semibold uppercase tracking-[0.12em] text-[var(--text-muted)]">
        <span className="h-2 w-2 bg-[var(--accent)]" />
        Quiet on all fronts
      </span>
    );
  const text = `Live · ${battles} ${battles === 1 ? 'battle' : 'battles'}${fronts > 1 ? ` on ${fronts} fronts` : ''}`;
  return (
    <span className="inline-flex items-center gap-2 font-mono text-[11px] font-semibold uppercase tracking-[0.12em] text-[#F7A6AC]">
      <span className="bf-pulse h-2 w-2 bg-[#F0525A]" />
      {text}
    </span>
  );
}

function Stat({ value, label }: { value: number | undefined; label: string }) {
  return (
    <div className="flex flex-col-reverse gap-0.5 px-3 py-2.5">
      <dt className="font-mono text-[10px] uppercase tracking-[0.14em] text-[var(--text-muted)]">{label}</dt>
      <dd className="font-mono text-xl font-semibold tabular-nums text-[var(--text-strong)]">{value === undefined ? '–' : value.toLocaleString('en-US')}</dd>
    </div>
  );
}

function EmptyState({ status, what }: { status: FeedSnapshot['status']; what: string }) {
  const text =
    status === 'live' ? what : status === 'connecting' ? 'Connecting to the relay…' : 'The live feed is offline. Retrying…';
  return <p className="rounded-sm border border-dashed border-[var(--line)] bg-[var(--panel-solid)] px-4 py-5 text-sm text-[var(--text-muted)]">{text}</p>;
}
