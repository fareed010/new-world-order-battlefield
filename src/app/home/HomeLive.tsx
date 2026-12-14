'use client';

import Link from 'next/link';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { getCountry, isCountryId } from '@/config/countries';
import { getMapCatalogEntry } from '@/config/maps/catalog';
import { BASE_STRUCTURES, isBaseStructureId } from '@/config/structures';
import { getFeed, type FeedSnapshot } from '@/lib/feedClient';
import type { FeedBattle, FeedEvent, FeedPlayer } from '@/shared/types';
import { Globe } from './Globe';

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
      return { lead: 'Battle started', rest: sides.length ? `: ${sides.join(' vs ')}` : '', color: NEUTRAL };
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

export function HomeLive() {
  const feed = getFeed();
  const snap: FeedSnapshot = useSyncExternalStore(feed.subscribe, feed.getSnapshot, feed.getServerSnapshot);
  const now = useNow(snap.clockOffsetMs);
  const stats = snap.stats;
  const live = snap.status === 'live';
  const inProgress = snap.battles.filter((b) => b.phase === 'in_game');
  const fronts = new Set(inProgress.map((b) => b.mapId)).size;

  return (
    <>
      <header className="mx-auto flex w-full max-w-[1360px] flex-wrap items-center gap-6 px-8 pb-12 pt-6">
        <div className="flex min-w-0 flex-[1_1_440px] flex-col gap-6">
          <LiveBadge status={snap.status} battles={stats?.battlesInProgress ?? 0} fronts={fronts} />
          <h1 className="text-5xl font-bold leading-[1.02] tracking-tight text-slate-50 sm:text-6xl">
            Eight nations.
            <br />
            One world at war.
            <br />
            <span className="text-[#F2B544]">Right now.</span>
          </h1>
          <p className="max-w-[520px] text-lg leading-relaxed text-slate-300">
            A real-time strategy game in your browser. Pick a nation whose strengths come from its real geography and
            industry, build a base, and fight live commanders on battlefields across the globe.
          </p>
          <div className="flex flex-wrap gap-3">
            <Link
              href="/lobby"
              className="inline-flex min-h-[52px] items-center rounded-lg bg-[#F2B544] px-7 text-[17px] font-bold text-[#120D02] transition hover:bg-[#FFC75F]"
            >
              Play online
            </Link>
            <Link
              href="/skirmish"
              className="inline-flex min-h-[52px] items-center rounded-lg border border-[#2A3846] px-6 font-semibold text-slate-100 transition hover:border-slate-400"
            >
              Skirmish vs AI
            </Link>
          </div>
          <dl className="grid max-w-[520px] grid-cols-3 gap-3 pt-2">
            <Stat value={stats?.battlesInProgress} label="battles in progress" />
            <Stat value={stats?.commandersOnline} label="commanders online" />
            <Stat value={stats?.structuresRazedToday} label="buildings destroyed today" />
          </dl>
        </div>
        <div className="relative flex min-w-0 flex-[1_1_560px] justify-center">
          <Globe battles={snap.battles} />
          <div className="pointer-events-none absolute bottom-2 left-2 flex flex-col gap-1.5 text-xs text-slate-400">
            <span className="flex items-center gap-2">
              <span className="h-2.5 w-2.5 rounded-full border-2 border-[#F0525A]" />
              Battle in progress
            </span>
            <span className="flex items-center gap-2">
              <span className="h-0.5 w-[18px] bg-[#F2B544]" />
              Commander deployed from
            </span>
            <span>Drag to spin</span>
          </div>
        </div>
      </header>

      <section aria-labelledby="feed-title" className="mx-auto flex w-full max-w-[1360px] flex-wrap gap-6 px-8 pb-14 pt-6">
        <div className="flex min-w-0 flex-[2_1_560px] flex-col gap-3.5">
          <div className="flex flex-wrap items-baseline gap-3">
            <h2 id="feed-title" className="text-[28px] font-semibold text-slate-50">
              Live from the front
            </h2>
            <span className="text-xs text-slate-400">Events from online matches being played right now</span>
          </div>
          {/* Announce only the newest event, and only when it changes (not the ticking timestamps). */}
          <p aria-live="polite" className="sr-only">
            {snap.events[0] ? `${describe(snap.events[0]).lead} ${describe(snap.events[0]).rest} on ${mapName(snap.events[0].mapId)} map` : ''}
          </p>
          {snap.events.length === 0 ? (
            <EmptyState status={snap.status} what="No battle news yet. Start a match and it shows up here." />
          ) : (
            <ol className="flex flex-col gap-2">
              {snap.events.slice(0, 8).map((e, i) => {
                const d = describe(e);
                return (
                  <li
                    key={e.id}
                    className={`flex items-center gap-3 rounded-lg border px-3.5 py-3 ${
                      i === 0 ? 'border-[#5B4A22] bg-[#F2B544]/10' : 'border-[#1F2A36] bg-[#0D131A]/70'
                    }`}
                  >
                    {/* The relative time ticks every second: keep it out of the accessibility tree. */}
                    <span aria-hidden="true" className="w-12 shrink-0 font-mono text-xs text-slate-400">
                      {ago(now - e.at)}
                    </span>
                    <span className="h-2.5 w-2.5 shrink-0 rotate-45" style={{ background: d.color }} />
                    <span className="min-w-0 flex-1 text-sm leading-snug text-slate-200">
                      <strong className="font-semibold text-slate-50">{d.lead}</strong> {d.rest}
                    </span>
                    <span className="whitespace-nowrap text-xs text-slate-400">{mapName(e.mapId)} map</span>
                  </li>
                );
              })}
            </ol>
          )}
        </div>
        <aside className="flex min-w-0 flex-[1_1_320px] flex-col gap-3.5">
          <h2 className="text-[28px] font-semibold text-slate-50">Battlefields now</h2>
          {snap.battles.length === 0 ? (
            <EmptyState status={snap.status} what="No rooms open. Be the first: create one in the lobby." />
          ) : (
            snap.battles.slice(0, 8).map((b) => {
              const line = battleLine(b, now);
              return (
                <div key={b.id} className="flex items-center gap-3 rounded-lg border border-[#1F2A36] bg-[#0D131A]/70 px-3.5 py-3">
                  <span className="flex flex-1 flex-col gap-0.5">
                    <span className="font-semibold text-slate-100">{mapName(b.mapId)} map</span>
                    <span className="text-xs text-slate-400">{line.detail}</span>
                  </span>
                  <span className="font-mono text-xs uppercase" style={{ color: line.tone }}>
                    {line.badge}
                  </span>
                </div>
              );
            })
          )}
          <Link href="/lobby" className="text-sm text-[#F2B544] hover:text-[#FFD27A]">
            {!live || !stats?.openLobbies
              ? 'Open the lobby →'
              : stats.openLobbies === 1
                ? 'Join the open lobby →'
                : `Join one of ${stats.openLobbies} open lobbies →`}
          </Link>
        </aside>
      </section>
    </>
  );
}

function LiveBadge({ status, battles, fronts }: { status: FeedSnapshot['status']; battles: number; fronts: number }) {
  if (status !== 'live') {
    return (
      <span className="inline-flex items-center gap-2.5 self-start rounded-full border border-[#2A3846] px-3 py-1.5 text-xs font-semibold uppercase tracking-[0.08em] text-slate-400">
        <span className="h-2 w-2 rounded-full bg-slate-500" />
        {status === 'connecting' ? 'Connecting to the front…' : 'Live feed offline'}
      </span>
    );
  }
  const text =
    battles === 0 ? 'Live · quiet on all fronts' : `Live · ${battles} ${battles === 1 ? 'battle' : 'battles'}${fronts > 1 ? ` on ${fronts} fronts` : ''}`;
  return (
    <span className="inline-flex items-center gap-2.5 self-start rounded-full border border-[#5B2A30] bg-[#F0525A]/10 px-3 py-1.5 text-xs font-semibold uppercase tracking-[0.08em] text-[#F7A6AC]">
      <span className="h-2 w-2 animate-pulse rounded-full bg-[#F0525A]" />
      {text}
    </span>
  );
}

function Stat({ value, label }: { value: number | undefined; label: string }) {
  return (
    <div className="flex flex-col-reverse gap-0.5 rounded-lg border border-[#1F2A36] bg-[#0D131A]/70 px-3.5 py-3">
      <dt className="text-xs text-slate-400">{label}</dt>
      <dd className="font-mono text-2xl font-semibold text-slate-50">{value === undefined ? '–' : value.toLocaleString('en-US')}</dd>
    </div>
  );
}

function EmptyState({ status, what }: { status: FeedSnapshot['status']; what: string }) {
  const text =
    status === 'live' ? what : status === 'connecting' ? 'Connecting to the relay…' : 'The live feed is offline. Retrying…';
  return <p className="rounded-lg border border-dashed border-[#1F2A36] px-4 py-6 text-sm text-slate-400">{text}</p>;
}
