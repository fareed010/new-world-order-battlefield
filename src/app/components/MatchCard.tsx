'use client';

import { getCountry, isCountryId } from '@/config/countries';
import { getMapCatalogEntry } from '@/config/maps/catalog';
import type { OpenMatch } from '@/shared/types';
import { DIPLOMACY_LABELS } from '@/app/lobby/model';
import NationEmblem from './NationEmblem';

/** Uplink estimate: your round trip plus the room's median, green < 80, neutral <= 150, amber above. */
function uplink(myPing: number | null, roomPing: number | null): { text: string; cls: string } {
  if (myPing === null && roomPing === null) return { text: 'Uplink ?', cls: 'text-[var(--text-muted)]' };
  const ms = (myPing ?? 0) + (roomPing ?? 0);
  return { text: ms < 10 ? 'Uplink <10 ms' : `Uplink ~${Math.round(ms / 10) * 10} ms`, cls: ms < 80 ? 'text-[var(--ok)]' : ms <= 150 ? 'text-[var(--text-muted)]' : 'text-[var(--cta)]' };
}

/** An open room (docs/player-flows.md 6.3) as a row: battlefield, mode, seats, host, uplink and Join. A listing has no code to show. */
export default function MatchCard({
  match,
  myPing,
  busy,
  onJoin,
  mine = false,
}: {
  match: OpenMatch;
  myPing: number | null;
  busy?: boolean;
  /** Join, or back to the room when `mine`. */
  onJoin: () => void;
  /** Polish loop 69: the room this tab waits in (LobbyState.listingId). */
  mine?: boolean;
}) {
  const link = uplink(myPing, match.pingMs);
  const free = Math.max(0, match.maxPlayers - match.humans);
  const nations = match.nations.filter(isCountryId);
  const titleId = `match-${match.listingId}`;
  return (
    <article aria-labelledby={titleId} className="menu-entry">
      <div className="min-w-0 flex-1">
        <h3 id={titleId} className="menu-entry-name truncate">
          {getMapCatalogEntry(match.mapId).name}
        </h3>
        <p className="truncate text-[13px] text-[var(--text)]">
          {mine ? <b className="text-[var(--cta)]">Your room</b> : `Host ${match.hostName}`} · {DIPLOMACY_LABELS[match.diplomacy]} ·{' '}
          {free === 0 ? 'full' : `${free} ${free === 1 ? 'seat' : 'seats'} free`}
          {match.aiNations > 0 ? ` · ${match.aiNations} AI` : ''}
        </p>
      </div>
      <span className="flex shrink-0 gap-1 max-sm:hidden">
        {nations.map((c) => (
          <span key={c} title={getCountry(c).name}>
            <NationEmblem nation={c} size={20} />
          </span>
        ))}
        {nations.length > 0 && <span className="sr-only">Nations: {nations.map((c) => getCountry(c).name).join(', ')}</span>}
      </span>
      <span className={`shrink-0 text-[13px] tabular-nums max-sm:hidden ${link.cls}`}>{link.text}</span>
      <button type="button" onClick={onJoin} disabled={busy} aria-describedby={titleId} className="menu-act">
        {mine ? 'Back' : busy ? 'Joining…' : 'Join'}
      </button>
    </article>
  );
}
