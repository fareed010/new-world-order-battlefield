'use client';

import { fallInto } from '@/app/earth/stage';
import Link from 'next/link';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { useRouter } from 'next/navigation';
import { getCountry } from '@/config/countries';
import { AI_DIFFICULTY_LABEL } from '@/config/aiLabels';
import { useHistory, useProfile } from '@/app/identity/useProfile';
import { startSkirmish } from '@/lib/quickPlay';
import NationEmblem from '@/app/components/NationEmblem';
import { dailyOperation, operationCompleted, operationMapName, operationSetupQuery, utcDay } from './operations';

/** Today's UTC day number on the client (null on the server and first render: no hydration mismatch). */
const subscribeDay = (notify: () => void) => {
  const id = setInterval(notify, 60_000);
  return () => clearInterval(id);
};
const getDay = () => utcDay(Date.now());
const getServerDay = () => null;

/**
 * A one-click skirmish that changes every UTC day (backlog M5.3): one line with the matchup, the level and
 * the map. Local data only.
 */
export default function DailyOperation({ className = '' }: { className?: string }) {
  const day = useSyncExternalStore(subscribeDay, getDay, getServerDay);
  const history = useHistory();
  const profile = useProfile();
  const router = useRouter();
  const [launching, setLaunching] = useState(false);
  // cacheComponents keeps this route mounted but hidden after the push to /play: the cleanup runs
  // when it is hidden, so the button is live again on the way back to HQ (as in SkirmishClient).
  useEffect(() => () => setLaunching(false), []);
  const op = day === null ? null : dailyOperation(day, history);
  const done = op !== null && operationCompleted(op, history);

  const launch = () => {
    if (!op || launching) return;
    setLaunching(true);
    router.push(
      fallInto(startSkirmish({
        playerName: profile.callSign,
        countryId: op.countryId,
        mapId: op.mapId,
        opponents: [{ countryId: op.rivalId, difficulty: op.difficulty }],
        mode: 'ffa',
        // A one-off challenge: never the player's saved setup (PLAY vs AI, Quick skirmish, /skirmish).
        oneOff: true,
        // The results card says when the operation was completed or failed (polish loop 63).
        operation: { codename: op.codename, day: op.day },
      })),
    );
  };

  const me = op && getCountry(op.countryId);
  const rival = op && getCountry(op.rivalId);
  // One height before and after the day is known, so nothing below it moves.
  return (
    <section
      aria-labelledby="daily-op-title"
      className={`flex min-h-[140px] flex-wrap items-center gap-x-4 gap-y-2 rounded-sm border border-[var(--line)] bg-[var(--panel)] px-3 py-3 sm:max-md:min-h-[76px] lg:min-h-[88px] xl:min-h-[76px] ${className}`}
    >
      <div className="min-w-0 flex-1 basis-[240px]">
        <h2 id="daily-op-title" className="text-[14px] font-semibold text-[var(--text-strong)]">
          Daily operation{op && `: ${op.codename}`}
          {done && <span className="text-[var(--ok)]"> ✓ Completed</span>}
        </h2>
        {op && me && rival ? (
          <p className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-[13px] text-[var(--text-muted)]">
            <span className="inline-flex items-center gap-1.5">
              <NationEmblem nation={op.countryId} size={16} />
              {me.name} vs
            </span>
            <span className="inline-flex items-center gap-1.5">
              <NationEmblem nation={op.rivalId} size={16} />
              {rival.name}
            </span>
            <span>
              · {AI_DIFFICULTY_LABEL[op.difficulty]} AI · {operationMapName(op)} map
            </span>
          </p>
        ) : (
          <p className="mt-0.5 text-[13px] text-[var(--text-muted)]">Decoding today&apos;s orders…</p>
        )}
      </div>
      {op && (
        <div className="flex items-center gap-2">
          <button
            type="button"
            data-sfx="deploy"
            onClick={launch}
            disabled={launching}
            className="min-h-11 rounded-sm border border-[var(--line-strong)] bg-[var(--panel-raised)] px-4 text-[14px] font-semibold text-[var(--text-strong)] hover:border-[var(--accent)] disabled:opacity-60"
          >
            {launching ? 'Deploying…' : done ? 'Fight it again' : 'Launch'}
          </button>
          <Link
            // The whole operation (nation, theatre, rival and difficulty), not the last saved setup (polish loop 63).
            href={`/skirmish?${operationSetupQuery(op)}`}
            className="flex min-h-11 items-center px-2 text-[13px] text-[var(--text-muted)] underline-offset-4 hover:text-[var(--text-strong)] hover:underline"
          >
            Customise
          </Link>
        </div>
      )}
    </section>
  );
}
