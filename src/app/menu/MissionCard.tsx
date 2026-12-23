'use client';

import Link from 'next/link';
import { useSyncExternalStore } from 'react';
import NationEmblem from '@/app/components/NationEmblem';
import { useContinue } from '@/app/home/ContinueCard';
import { theatreName } from '@/app/home/feedFormat';
import { dailyOperation, operationCompleted, operationSetupQuery, utcDay } from '@/app/home/operations';
import { useHistory, useProfile } from '@/app/identity/useProfile';
import { AI_DIFFICULTY_LABEL } from '@/config/aiLabels';
import { getCountry } from '@/config/countries';
import { startSkirmish } from '@/lib/quickPlay';
import type { Launch } from './launch';

/** Today's UTC day number on the client (null on the server and first render: no hydration mismatch). */
const subscribeDay = (notify: () => void) => {
  const id = setInterval(notify, 60_000);
  return () => clearInterval(id);
};
const getDay = () => utcDay(Date.now());
const getServerDay = () => null;

/** Lower right: a battle to go back to, and the operation that changes every UTC day (backlog M5.3). Local data only. */
export default function MissionCard({ launch, to }: Launch) {
  const day = useSyncExternalStore(subscribeDay, getDay, getServerDay);
  const history = useHistory();
  const { callSign } = useProfile();
  const line = useContinue(true);
  const op = day === null ? null : dailyOperation(day, history);
  if (!op) return null;
  const done = operationCompleted(op, history);
  const start = () =>
    launch(() =>
      startSkirmish({
        playerName: callSign,
        countryId: op.countryId,
        mapId: op.mapId,
        opponents: [{ countryId: op.rivalId, difficulty: op.difficulty }],
        mode: 'ffa',
        // A one-off challenge: never the player's saved setup (Rematch, /skirmish).
        oneOff: true,
        // The results card says when the operation was completed or failed (polish loop 63).
        operation: { codename: op.codename, day: op.day },
      }),
    );
  return (
    <aside aria-label="Missions" className="menu-missions">
      {line && (
        <button type="button" data-sfx={line.sfx} data-continue={line.kicker} onClick={line.go} className="menu-continue">
          <span className="menu-continue-do">{line.action}</span>
          <span className="menu-continue-what">{line.title}</span>
        </button>
      )}
      <section aria-labelledby="daily-op-title" className="menu-mission">
        <p className="menu-label">
          Daily operation
          {done && <span className="text-[var(--ok)]"> ✓ Completed</span>}
        </p>
        <h2 id="daily-op-title" className="menu-name">
          {op.codename}
        </h2>
        <p className="menu-mission-line">
          <NationEmblem nation={op.countryId} size={16} /> {getCountry(op.countryId).name} vs <NationEmblem nation={op.rivalId} size={16} /> {getCountry(op.rivalId).name}
        </p>
        <p className="menu-mission-line text-[var(--text-muted)]">
          {theatreName(op.mapId)}, {AI_DIFFICULTY_LABEL[op.difficulty]} AI
        </p>
        <div className="menu-mission-do">
          <button type="button" data-sfx="deploy" onClick={start} disabled={to !== null} className="menu-mission-go">
            {done ? 'Fight again' : 'Launch'}
          </button>
          {/* The whole operation (nation, theatre, rival and difficulty), not the last saved setup (polish loop 63). */}
          <Link href={`/skirmish?${operationSetupQuery(op)}`} className="menu-link">
            Customise
          </Link>
        </div>
      </section>
    </aside>
  );
}
