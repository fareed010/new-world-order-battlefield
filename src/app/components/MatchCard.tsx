'use client';

import { getCountry, isCountryId } from '@/config/countries';
import { getMapCatalogEntry } from '@/config/maps/catalog';
import type { OpenMatch } from '@/shared/types';
import { DIPLOMACY_LABELS } from '@/app/lobby/model';
import NationEmblem from './NationEmblem';
import MapThumb from './MapThumb';

function age(s: number): string {
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min`;
  return `${Math.floor(s / 3600)} h`;
}

/** Uplink estimate: your round trip plus the room's median, coloured teal < 80, neutral <= 150, amber above. */
function uplink(myPing: number | null, roomPing: number | null): { text: string; cls: string } {
  if (myPing === null && roomPing === null) return { text: 'Uplink ?', cls: 'text-[var(--text-muted)]' };
  const ms = (myPing ?? 0) + (roomPing ?? 0);
  return { text: ms < 10 ? 'Uplink <10 ms' : `Uplink ~${Math.round(ms / 10) * 10} ms`, cls: ms < 80 ? 'text-[var(--accent)]' : ms <= 150 ? 'text-[var(--text-muted)]' : 'text-[var(--cta)]' };
}

/**
 * An open briefing (docs/player-flows.md 6.3): map thumb, mode, nations, free seats, host, uplink, age
 * and Join. Never shows a room code (listings have none).
 */
export default function MatchCard({
  match,
  myPing,
  busy,
  onJoin,
  compact = false,
  mine = false,
}: {
  match: OpenMatch;
  myPing: number | null;
  busy?: boolean;
  /** Join, or back to the briefing when `mine`. */
  onJoin: () => void;
  /** Polish loop 69: the briefing this tab waits in (LobbyState.listingId): 'Your briefing', 'Back to briefing'. */
  mine?: boolean;
  /**
   * Home (polish loop 53): one fixed-height row (no map thumb), so cards arriving or leaving with the
   * room list never move the nation picks and Daily operation below.
   */
  compact?: boolean;
}) {
  const map = getMapCatalogEntry(match.mapId);
  const free = Math.max(0, match.maxPlayers - match.humans);
  // Humans who share a nation or have not picked one yet: one filled pip each, so the row reads as seats.
  const humanNations = Math.max(0, match.nations.length - match.aiNations);
  const unshown = Math.max(0, match.humans - humanNations);
  const link = uplink(myPing, match.pingMs);
  const mode = DIPLOMACY_LABELS[match.diplomacy];
  const titleId = `match-${match.listingId}`;
  if (compact)
    return (
      <article aria-labelledby={titleId} className="flex h-16 items-center gap-3 overflow-hidden rounded-sm border border-[var(--line)] bg-[var(--panel)] px-3 focus-within:border-[var(--accent)] hover:border-[var(--line-strong)]">
        <div className="flex min-w-0 flex-1 flex-col">
          <h3 id={titleId} className="truncate text-[14px] font-semibold text-[var(--text-strong)]">
            {map.name}
          </h3>
          <span className="truncate font-mono text-[11px] text-[var(--text-muted)]">
            {mode} · {match.humans}/{match.maxPlayers}
            {match.aiNations > 0 ? ` +${match.aiNations} AI` : ''} · {mine ? <span className="text-[var(--accent)]">Your briefing</span> : <>Host <span className="uppercase text-[var(--text)]">{match.hostName}</span></>}
          </span>
        </div>
        <span className={`hidden shrink-0 font-mono text-[11px] tabular-nums min-[400px]:inline ${link.cls}`}>{link.text}</span>
        <button
          type="button"
          onClick={onJoin}
          disabled={busy}
          aria-describedby={titleId}
          className="min-h-[44px] shrink-0 rounded-sm border border-[var(--cta)] px-4 font-mono text-[12px] font-semibold uppercase tracking-[0.18em] text-[var(--text-strong)] hover:bg-[var(--cta)] hover:text-[var(--on-cta)] focus-visible:bg-[var(--cta)] focus-visible:text-[var(--on-cta)] disabled:opacity-60"
        >
          {mine ? 'Back' : busy ? 'Joining…' : 'Join'}
        </button>
      </article>
    );
  return (
    <article aria-labelledby={titleId} className="group bf-ticks flex flex-col overflow-hidden rounded-sm border border-[var(--line)] bg-[var(--panel)] focus-within:border-[var(--accent)] hover:border-[var(--line-strong)]">
      <MapThumb mapId={match.mapId} className="h-28 border-b border-[var(--line)]" />
      <div className="flex flex-1 flex-col gap-2 p-3">
        <div className="flex items-center gap-2">
          <span className="font-mono text-[11px] font-semibold uppercase tracking-[0.16em] text-[var(--text-muted)]">{mode}</span>
          {match.quickPlay && <span className="border border-[var(--accent)] px-1 font-mono text-[10px] uppercase tracking-[0.14em] text-[var(--accent)]">Quick</span>}
          {mine && <span className="border border-[var(--accent)] px-1 font-mono text-[10px] uppercase tracking-[0.14em] text-[var(--accent)]">Your briefing</span>}
          <span className="flex-1" />
          <span className="font-mono text-[11px] text-[var(--text-dim)]">{age(match.ageS)}</span>
        </div>
        <h3 id={titleId} className="text-[15px] font-semibold text-[var(--text-strong)]">
          {map.name}
        </h3>
        {/* aria-label is ignored on a plain div (polish loop 64): the row is read from this text. */}
        <span className="sr-only">
          {`${match.humans} of ${match.maxPlayers} commanders, ${free} seat${free === 1 ? '' : 's'} free`}
          {match.aiNations > 0 ? `, ${match.aiNations} AI` : ''}
          {match.nations.some(isCountryId) ? `. Nations: ${match.nations.filter(isCountryId).map((c) => getCountry(c).name).join(', ')}` : ''}
        </span>
        <div className="flex flex-wrap items-center gap-1" aria-hidden>
          {match.nations.map((c) =>
            isCountryId(c) ? (
              <span key={c} title={getCountry(c).name}>
                <NationEmblem color={getCountry(c).color} size={20} />
              </span>
            ) : null,
          )}
          {Array.from({ length: unshown }, (_, i) => (
            <span key={`seated-${i}`} aria-hidden className="m-[3px] h-3.5 w-3.5 border border-[var(--text-muted)] bg-[var(--line-strong)]" />
          ))}
          {Array.from({ length: free }, (_, i) => (
            <span key={`free-${i}`} aria-hidden className="m-[3px] h-3.5 w-3.5 border border-dashed border-[var(--text-dim)]" />
          ))}
          <span className="ml-1 font-mono text-[11px] tabular-nums text-[var(--text-muted)]">
            {match.humans}/{match.maxPlayers}
            {match.aiNations > 0 ? ` +${match.aiNations} AI` : ''}
          </span>
        </div>
        <div className="flex items-center justify-between gap-2 text-xs">
          <span className="truncate text-[var(--text-muted)]">
            Host <span className="font-mono uppercase text-[var(--text)]">{match.hostName}</span>
          </span>
          <span className={`font-mono tabular-nums ${link.cls}`}>{link.text}</span>
        </div>
        <button
          type="button"
          onClick={onJoin}
          disabled={busy}
          aria-describedby={titleId}
          className="mt-auto min-h-[44px] rounded-sm border border-[var(--line-strong)] font-mono text-[12px] font-semibold uppercase tracking-[0.18em] text-[var(--text-strong)] transition-colors duration-150 group-hover:border-[var(--cta)] group-hover:bg-[var(--cta)] group-hover:text-[var(--on-cta)] group-focus-within:border-[var(--cta)] group-focus-within:bg-[var(--cta)] group-focus-within:text-[var(--on-cta)] disabled:opacity-60"
        >
          {mine ? 'Back to briefing' : busy ? 'Joining…' : 'Join'}
        </button>
      </div>
    </article>
  );
}
