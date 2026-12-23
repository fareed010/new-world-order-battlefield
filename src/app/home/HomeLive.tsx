'use client';

import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { getFeed, type FeedSnapshot } from '@/lib/feedClient';
import type { FeedBattle, FeedEventKind, FeedPlayer } from '@/shared/types';
import { NEUTRAL, battleLine, commanderCount, commanderLabel, describe, nationOf, sideName, theatreName, winnersOf } from './feedFormat';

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

/** The live feed store (shared by the news in the multiplayer panel, the menu's Earth and /matches Live battles). */
export function useFeed(): FeedSnapshot {
  const feed = getFeed();
  return useSyncExternalStore(feed.subscribe, feed.getSnapshot, feed.getServerSnapshot);
}

/**
 * The latest news of the battles being fought, in the multiplayer panel. Nothing until there is some. The
 * battles themselves are on /matches ("Live battles").
 */
export function HomeLive() {
  const snap = useFeed();
  const now = useNow(snap.clockOffsetMs);
  const announcer = useFeedAnnouncer(snap);
  const news = snap.status === 'live' ? snap.events.slice(0, 3) : [];
  return (
    <>
      {/* Announces only rare news (a win, a draw, a superweapon), at most every 30 s: see useFeedAnnouncer. */}
      <p ref={announcer} aria-live="polite" className="sr-only" />
      {news.length > 0 && (
        <section aria-labelledby="feed-title" className="flex min-w-0 flex-col gap-1.5">
          <h3 id="feed-title" className="menu-label">
            Live from the front
          </h3>
          <ol className="flex flex-col divide-y divide-[var(--line)]">
            {news.map((e) => {
              const d = describe(e);
              return (
                <li key={e.id} className="flex items-center gap-3 py-1.5">
                  {/* The relative time ticks every second: keep it out of the accessibility tree. */}
                  <span aria-hidden="true" className="w-8 shrink-0 font-mono text-[12px] text-[var(--text-dim)]">
                    {ago(now - e.at)}
                  </span>
                  <span className="h-2 w-2 shrink-0 rotate-45" style={{ background: d.color }} />
                  <span className="min-w-0 flex-1 text-[13px] leading-snug text-[var(--text)]">
                    <strong className="font-semibold text-[var(--text-strong)]">{d.lead}</strong> {d.rest}
                  </span>
                  <span className="hidden whitespace-nowrap text-[12px] text-[var(--text-dim)] sm:inline">{theatreName(e.mapId)}</span>
                </li>
              );
            })}
          </ol>
        </section>
      )}
    </>
  );
}

/** Read-only feed battles (no Join: feed rooms carry no code). Used by /matches. */
export function LiveBattles() {
  const snap = useFeed();
  const now = useNow(snap.clockOffsetMs);
  const battles = snap.battles.filter((b) => b.phase !== 'lobby');
  return (
    <section aria-labelledby="live-battles" className="flex flex-col gap-3">
      <h2 id="live-battles" className="text-[16px] font-semibold text-[var(--text-strong)]">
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
                  <span className="text-[13px]" style={{ color: line.tone }}>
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
              <span className="shrink-0 text-[12px] text-[var(--text-dim)]">
                <span aria-hidden>{count === 'ai' ? 'AI' : `×${count}`}</span>
                <span className="sr-only">{count === 'ai' ? ' AI-held' : ` ${count === 1 ? 'commander' : 'commanders'}: ${commanderLabel(p)}`}</span>
              </span>
            )}
            {winner && (
              <span className="shrink-0 text-[12px] text-[var(--accent)]">
                won
              </span>
            )}
          </li>
        );
      })}
    </ul>
  );
}

function EmptyState({ status, what }: { status: FeedSnapshot['status']; what: string }) {
  const text =
    status === 'live' ? what : status === 'connecting' ? 'Connecting to the relay…' : 'The live feed is offline. Retrying…';
  return <p className="rounded-sm border border-dashed border-[var(--line)] bg-[var(--panel-solid)] px-4 py-5 text-sm text-[var(--text-muted)]">{text}</p>;
}
