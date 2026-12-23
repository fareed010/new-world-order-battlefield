'use client';

import Link from 'next/link';
import { useState, useSyncExternalStore } from 'react';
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

/** Lower right, a line each: a battle to go back to, and the operation that changes every UTC day (backlog M5.3). Local data only. */
export default function MissionCard({ launch, to }: Launch) {
  const day = useSyncExternalStore(subscribeDay, getDay, getServerDay);
  const history = useHistory();
  const { callSign } = useProfile();
  const [open, setOpen] = useState(false);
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
        <button type="button" data-sfx={line.sfx} data-continue={line.kicker} onClick={line.go} className="menu-mission">
          <span className="menu-label">{line.action}</span>
          <span className="menu-name menu-name-long">{line.title}</span>
        </button>
      )}
      <section
        aria-label={`Daily operation ${op.codename}`}
        data-open={open || undefined}
        className="menu-op"
        onBlur={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false);
        }}
      >
        {open && (
          <div id="daily-op" className="menu-op-more">
            <p className="menu-op-line">
              <NationEmblem nation={op.countryId} size={18} /> {getCountry(op.countryId).name} <i>vs</i> <NationEmblem nation={op.rivalId} size={18} /> {getCountry(op.rivalId).name}
            </p>
            <p className="menu-op-line">
              {theatreName(op.mapId)}, {AI_DIFFICULTY_LABEL[op.difficulty]} AI
            </p>
            <div className="menu-op-do">
              <button ref={(el) => el?.focus({ preventScroll: true })} type="button" data-sfx="deploy" onClick={start} disabled={to !== null} className="menu-op-go">
                {done ? 'Fight again' : 'Launch'}
              </button>
              {/* The whole operation (nation, theatre, rival and difficulty), not the last saved setup (polish loop 63). */}
              <Link href={`/skirmish?${operationSetupQuery(op)}`} className="menu-op-go">
                Customise
              </Link>
            </div>
          </div>
        )}
        <button type="button" data-sfx="confirm" aria-expanded={open} aria-controls="daily-op" onClick={() => setOpen(!open)} className="menu-mission">
          <span className="menu-label">Daily operation</span>
          <span className="menu-name">{op.codename}</span>
          {done && <span className="menu-op-done">Won</span>}
          <i aria-hidden className="menu-arrow" />
        </button>
      </section>
    </aside>
  );
}
