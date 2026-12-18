'use client';

import Link from 'next/link';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { getCountry, isPlayableCountryId } from '@/config/countries';
import { HOME_NATION_ORDER } from '@/config/countryFacts';
import { BLOCS } from '@/config/blocs';
import { getFeed, type FeedSnapshot } from '@/lib/feedClient';
import type { FeedBattle, FeedEventKind, FeedNationTally, FeedPlayer } from '@/shared/types';
import { NEUTRAL, battleLine, blocTotals, commanderCount, commanderLabel, describe, nationOf, sideName, theatreName, winnersOf } from './feedFormat';

/** The playable superpowers in homepage order (backlog M5.3). */
const TALLY_ORDER = HOME_NATION_ORDER.filter(isPlayableCountryId);

function ago(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 5) return 'now';
  if (s < 60) return `${s}s`;
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  return `${Math.floor(s / 3600)}h`;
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

/** Feed kinds worth interrupting a screen-reader user for (rare and high-signal). */
const ANNOUNCED_KINDS: ReadonlySet<FeedEventKind> = new Set<FeedEventKind>(['match_won', 'match_drawn', 'superweapon_fired']);
/** At most one live-region announcement per this many ms. */
const ANNOUNCE_EVERY_MS = 30_000;

/**
 * The feed's polite live region (polish loop 33): it announced every structure destroyed in every
 * match worldwide, and the whole snapshot on connect. Now only rare kinds, never the snapshot that
 * arrives when the feed goes live, and at most one per ANNOUNCE_EVERY_MS. Writes the region's text
 * directly (no React state per event).
 */
function useFeedAnnouncer(snap: FeedSnapshot) {
  const region = useRef<HTMLParagraphElement>(null);
  const seen = useRef<{ live: boolean; lastId: number; lastAt: number }>({ live: false, lastId: -1, lastAt: -Infinity });
  useEffect(() => {
    const st = seen.current;
    const newest = snap.events[0]?.id ?? -1;
    if (snap.status !== 'live') {
      st.live = false;
      return;
    }
    if (!st.live) {
      // The first value after going live is the snapshot of past events: baseline, not news.
      st.live = true;
      st.lastId = newest;
      return;
    }
    const fresh = snap.events.filter((e) => e.id > st.lastId);
    if (fresh.length === 0) return;
    st.lastId = Math.max(st.lastId, newest);
    const pick = fresh.find((e) => ANNOUNCED_KINDS.has(e.kind));
    const t = Date.now();
    if (!pick || t - st.lastAt < ANNOUNCE_EVERY_MS || !region.current) return;
    st.lastAt = t;
    const d = describe(pick);
    region.current.textContent = `${d.lead} ${d.rest} on ${theatreName(pick.mapId)}`;
  }, [snap.status, snap.events]);
  return region;
}

/** The live feed store (shared by the home ticker, the globe backdrop and /matches Live battles). */
export function useFeed(): FeedSnapshot {
  const feed = getFeed();
  return useSyncExternalStore(feed.subscribe, feed.getSnapshot, feed.getServerSnapshot);
}

/**
 * Home's right column. Polish loop 68: with the feed offline FrontStats, NationTally and BlocRivalry
 * showed about 600px of dashes over the globe; then only HomeLive (its empty state explains the outage)
 * stays. 'connecting' keeps every panel so the first paint does not shift.
 */
export function LivePanels() {
  const offline = useFeed().status === 'offline';
  if (offline) return <HomeLive />;
  return (
    <>
      <FrontStats />
      <NationTally />
      <HomeLive />
      <BlocRivalry />
    </>
  );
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
  const announcer = useFeedAnnouncer(snap);

  return (
    <section aria-labelledby="feed-title" className="flex min-w-0 flex-col gap-3 rounded-sm bg-[rgba(8,12,16,0.82)] p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="feed-title" className="font-mono text-[12px] font-semibold uppercase tracking-[0.18em] text-[var(--text-muted)]">
          Live from the front
        </h2>
        <LiveBadge status={snap.status} battles={stats?.battlesInProgress ?? 0} fronts={fronts} />
      </div>
      {/* Announces only rare news (a win, a draw, a superweapon), at most every 30 s: see useFeedAnnouncer. */}
      <p ref={announcer} aria-live="polite" className="sr-only" />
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
                <span className="hidden whitespace-nowrap font-mono text-[10px] uppercase tracking-[0.12em] text-[var(--text-dim)] sm:inline">{theatreName(e.mapId)}</span>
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
          {TALLY_ORDER.map((id) => {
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

/**
 * Bloc rivalry (backlog M5.3): today's wins of the two starting blocs as a tug-of-war bar, from the
 * same per-nation counts as the tally. Starting alignment only, as in the lobby.
 */
export function BlocRivalry() {
  const stats = useFeed().stats;
  const known = stats?.nations !== undefined;
  const [a, b] = BLOCS;
  if (!a || !b) return null;
  const ta = blocTotals(stats?.nations, a.superpowers);
  const tb = blocTotals(stats?.nations, b.superpowers);
  const total = ta.wins + tb.wins;
  const share = total === 0 ? 50 : Math.round((ta.wins * 100) / total);
  const colorA = getCountry(a.superpowers[0]).color;
  const colorB = getCountry(b.superpowers[0]).color;
  const side = (bloc: typeof a, t: typeof ta, end: boolean) => (
    <div className={`flex min-w-0 flex-col gap-1 ${end ? 'items-end text-right' : ''}`}>
      <span className={`flex items-center gap-1 ${end ? 'flex-row-reverse' : ''}`} aria-hidden>
        {bloc.superpowers.map((id) => (
          <span key={id} className="h-2 w-2 shrink-0 rotate-45" style={{ background: getCountry(id).color }} />
        ))}
      </span>
      <span className="text-[13px] font-semibold leading-tight text-[var(--text-strong)]">{bloc.name}</span>
      <span className="font-mono text-[11px] tabular-nums text-[var(--text-muted)]">
        {known ? `${t.wins.toLocaleString('en-US')} ${t.wins === 1 ? 'win' : 'wins'} · ${t.commanders.toLocaleString('en-US')} in battle` : '–'}
      </span>
    </div>
  );
  return (
    <section aria-labelledby="bloc-rivalry-title" className="flex flex-col gap-2.5 border border-[var(--line)] bg-[var(--panel-solid)] px-3 py-2.5">
      <div className="flex items-baseline justify-between gap-2">
        <h2 id="bloc-rivalry-title" className="font-mono text-[11px] font-semibold uppercase tracking-[0.16em] text-[var(--text-muted)]">
          Bloc rivalry today
        </h2>
        <span className="font-mono text-[10px] uppercase tracking-[0.12em] text-[var(--text-dim)]">Nation wins</span>
      </div>
      <div className="grid grid-cols-2 gap-3">
        {side(a, ta, false)}
        {side(b, tb, true)}
      </div>
      <div
        role="img"
        aria-label={
          known
            ? `${a.name} ${ta.wins} ${ta.wins === 1 ? 'win' : 'wins'}, ${b.name} ${tb.wins} ${tb.wins === 1 ? 'win' : 'wins'} today.`
            : 'Bloc wins today: no data yet.'
        }
        className="relative flex h-2 overflow-hidden rounded-sm bg-[var(--panel)]"
      >
        <span className="h-full transition-[width] duration-500" style={{ width: `${share}%`, background: colorA, opacity: total ? 0.9 : 0.35 }} />
        <span className="h-full flex-1" style={{ background: colorB, opacity: total ? 0.9 : 0.35 }} />
        <span aria-hidden className="absolute inset-y-0 left-1/2 w-px bg-[var(--panel-solid)]" />
      </div>
      <p className="text-[11px] leading-snug text-[var(--text-dim)]">
        Starting alignment only, loosely based on present-day agreements; not a judgement. Presidents can change alliances in a match.
      </p>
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
              <li key={b.id} className="flex flex-col gap-2 rounded-sm border border-[var(--line)] bg-[var(--panel)] px-3 py-2.5">
                <span className="flex items-center gap-3">
                  <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <span className="font-semibold text-[var(--text-strong)]">{theatreName(b.mapId)}</span>
                    <span className="truncate text-xs text-[var(--text-muted)]">{line.detail}</span>
                  </span>
                  <span className="font-mono text-[11px] uppercase tracking-[0.12em]" style={{ color: line.tone }}>
                    {line.badge}
                  </span>
                </span>
                <BattleSides battle={b} />
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

/**
 * The nations in a battle (feed schema 2: who commands each, "won" on the winners). A schema 1
 * relay sends no commanders: the chips then show the nation alone.
 */
function BattleSides({ battle }: { battle: FeedBattle }) {
  const won = new Set(battle.phase === 'finished' ? winnersOf(battle.winners, battle.winner).map((w) => `${w.countryId}|${w.name}`) : []);
  if (battle.players.length === 0) return null;
  return (
    <ul aria-label="Nations" className="flex flex-wrap gap-1.5">
      {battle.players.map((p: FeedPlayer, i) => {
        const color = nationOf(p)?.color ?? NEUTRAL;
        const count = commanderCount(p);
        const winner = won.has(`${p.countryId}|${p.name}`);
        const title = count === null ? sideName(p) : count === 'ai' ? `${sideName(p)}: AI-held` : `${sideName(p)}: ${commanderLabel(p)}`;
        return (
          <li
            key={`${p.countryId ?? 'x'}-${i}`}
            title={title}
            className={`flex max-w-full items-center gap-1.5 rounded-sm border px-1.5 py-0.5 text-[11px] ${winner ? 'border-[var(--accent)] text-[var(--text-strong)]' : 'border-[var(--line)] text-[var(--text-muted)]'}`}
          >
            <span aria-hidden className="h-1.5 w-1.5 shrink-0 rotate-45" style={{ background: color }} />
            <span className="truncate font-semibold">{sideName(p)}</span>
            {count !== null && (
              <span className="shrink-0 font-mono text-[10px] uppercase tracking-[0.1em] text-[var(--text-dim)]">
                <span aria-hidden>{count === 'ai' ? 'AI' : `×${count}`}</span>
                <span className="sr-only">{count === 'ai' ? ' AI-held' : ` ${count === 1 ? 'commander' : 'commanders'}: ${commanderLabel(p)}`}</span>
              </span>
            )}
            {winner && (
              <span className="shrink-0 font-mono text-[10px] uppercase tracking-[0.1em] text-[var(--accent)]">
                won
              </span>
            )}
          </li>
        );
      })}
    </ul>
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
