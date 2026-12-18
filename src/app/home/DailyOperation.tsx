'use client';

import Link from 'next/link';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { useRouter } from 'next/navigation';
import { getCountry } from '@/config/countries';
import { AI_DIFFICULTY_LABEL } from '@/config/aiLabels';
import { useHistory, useProfile } from '@/app/identity/useProfile';
import { startSkirmish } from '@/lib/quickPlay';
import { SUPERPOWERS, campaignWins, dailyOperation, operationCompleted, operationLine, operationMapName, operationSetupQuery, utcDay } from './operations';
import { setGlobeFocus } from './globeFocus';

/** Today's UTC day number on the client (null on the server and first render: no hydration mismatch). */
const subscribeDay = (notify: () => void) => {
  const id = setInterval(notify, 60_000);
  return () => clearInterval(id);
};
const getDay = () => utcDay(Date.now());
const getServerDay = () => null;

/**
 * The lower half of the home launcher (backlog M5.3): a daily one-click skirmish against a rival
 * superpower, and the "Campaign of five" (a win with each superpower). Local data only.
 */
export default function DailyOperation() {
  const day = useSyncExternalStore(subscribeDay, getDay, getServerDay);
  const history = useHistory();
  const profile = useProfile();
  const router = useRouter();
  const [launching, setLaunching] = useState(false);
  // cacheComponents keeps this route mounted but hidden after the push to /play: the cleanup runs
  // when it is hidden, so the button is live again on the way back to HQ (as in SkirmishClient).
  useEffect(() => () => setLaunching(false), []);
  const op = day === null ? null : dailyOperation(day, history);
  const won = campaignWins(history);
  const done = op !== null && operationCompleted(op, history);

  const launch = () => {
    if (!op || launching) return;
    setLaunching(true);
    router.push(
      startSkirmish({
        playerName: profile.callSign,
        countryId: op.countryId,
        mapId: op.mapId,
        opponents: [{ countryId: op.rivalId, difficulty: op.difficulty }],
        mode: 'ffa',
        // A one-off challenge: never the player's saved setup (PLAY vs AI, Quick skirmish, /skirmish).
        oneOff: true,
        // The results card says when the operation was completed or failed (polish loop 63).
        operation: { codename: op.codename, day: op.day },
      }),
    );
  };

  return (
    <section aria-labelledby="daily-op-title" className="flex flex-col border border-[var(--line)] bg-[var(--panel-solid)]">
      <div className="flex items-baseline justify-between gap-2 border-b border-[var(--line)] px-3 py-2">
        <h2 id="daily-op-title" className="font-mono text-[11px] font-semibold uppercase tracking-[0.16em] text-[var(--text-muted)]">
          Daily operation
        </h2>
        <span className="font-mono text-[10px] uppercase tracking-[0.12em] text-[var(--text-dim)]">New orders 00:00 UTC</span>
      </div>
      {op === null ? (
        // As tall as the orders that replace it (measured at 390 / 768 / 1024 / 1440 px wide): the swap
        // after hydration used to push the home page, and the globe centred on it, down by about 145 px
        // (playtest 8: the only noticeable layout shift in the hub, CLS 0.05).
        <p className="flex min-h-[266px] items-center px-3 py-4 text-sm text-[var(--text-muted)] lg:min-h-[247px]">Decoding today&apos;s orders…</p>
      ) : (
        <OperationBody op={op} done={done} launching={launching} onLaunch={launch} />
      )}
      <Campaign won={won} />
    </section>
  );
}

function OperationBody({
  op,
  done,
  launching,
  onLaunch,
}: {
  op: ReturnType<typeof dailyOperation>;
  done: boolean;
  launching: boolean;
  onLaunch: () => void;
}) {
  const me = getCountry(op.countryId);
  const rival = getCountry(op.rivalId);
  const edge = me.passives[0];
  const unique = me.exclusiveUnits[0]?.name;
  return (
    <div className="flex flex-col gap-3 px-3 py-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-lg font-bold leading-tight text-[var(--text-strong)]">Operation {op.codename}</p>
        {done ? (
          <span className="rounded-sm border border-[var(--accent)] px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-[0.14em] text-[var(--accent)]">
            Completed
          </span>
        ) : (
          <span className="rounded-sm border border-[var(--line)] px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-[0.14em] text-[var(--text-muted)]">
            AI {AI_DIFFICULTY_LABEL[op.difficulty]}
          </span>
        )}
      </div>
      <div
        className="grid grid-cols-[1fr_auto_1fr] items-center gap-2"
        // A real mouse only (polish loop 36): a tap on a tablet sent an emulated mouseenter with no
        // mouseleave until the next tap elsewhere, and the faded live panels looked broken meanwhile.
        onPointerMove={(e) => {
          if (e.pointerType === 'mouse') setGlobeFocus(op.countryId);
        }}
        onPointerLeave={() => setGlobeFocus(null)}
      >
        <NationBadge name={me.name} color={me.color} caption="You" />
        <span aria-hidden className="font-mono text-[11px] font-bold uppercase tracking-[0.16em] text-[var(--text-dim)]">
          vs
        </span>
        <NationBadge name={rival.name} color={rival.color} caption="AI rival" alignEnd />
      </div>
      <p className="sr-only">{operationLine(op)}</p>
      <p className="flex items-baseline gap-2 font-mono text-[10px] uppercase tracking-[0.14em] text-[var(--text-dim)]">
        <span>Theatre</span>
        <span className="text-[11px] font-semibold text-[var(--text)]">{operationMapName(op)}</span>
      </p>
      <p className="text-xs leading-relaxed text-[var(--text-muted)]">
        <span className="font-semibold text-[var(--text)]">Your edge: {edge.name}.</span> {edge.description}
        {unique ? ` Field the ${unique}.` : ''}
      </p>
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={onLaunch}
          disabled={launching}
          className="flex min-h-[44px] flex-1 items-center justify-center rounded-sm border border-[var(--accent)] bg-[rgba(45,212,191,0.08)] px-4 font-mono text-[12px] font-semibold uppercase tracking-[0.16em] text-[var(--text-strong)] hover:bg-[rgba(45,212,191,0.16)] disabled:opacity-60"
        >
          {launching ? 'Deploying…' : done ? 'Fight it again' : 'Launch operation'}
        </button>
        <Link
          // The whole operation (nation, theatre, rival and difficulty), not the last saved setup (polish loop 63).
          href={`/skirmish?${operationSetupQuery(op)}`}
          className="flex min-h-[44px] items-center px-2 font-mono text-[11px] uppercase tracking-[0.14em] text-[var(--accent)] hover:underline"
        >
          Customise →
        </Link>
      </div>
    </div>
  );
}

function NationBadge({ name, color, caption, alignEnd }: { name: string; color: string; caption: string; alignEnd?: boolean }) {
  return (
    <span className={`flex min-w-0 flex-col gap-0.5 rounded-sm border border-[var(--line)] bg-[var(--panel)] px-2.5 py-2 ${alignEnd ? 'items-end text-right' : ''}`}>
      <span className="font-mono text-[10px] uppercase tracking-[0.16em] text-[var(--text-dim)]">{caption}</span>
      <span className={`flex min-w-0 items-center gap-1.5 text-[13px] font-semibold text-[var(--text-strong)] ${alignEnd ? 'flex-row-reverse' : ''}`}>
        <span aria-hidden className="h-2.5 w-2.5 shrink-0 rotate-45" style={{ background: color }} />
        <span className="truncate">{name}</span>
      </span>
    </span>
  );
}

/**
 * One diamond per superpower: lit once this device has won a match with it. Each diamond opens a
 * skirmish setup as that nation (playtest 11: they were decoration, so the next goal was not one tap away).
 */
function Campaign({ won }: { won: readonly string[] }) {
  const all = won.length === SUPERPOWERS.length;
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-t border-[var(--line)] px-3 py-2.5">
      <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-[var(--text-muted)]">Campaign of five</span>
      <ul aria-label="Superpowers you have won with" className="flex items-center gap-0.5">
        {SUPERPOWERS.map((id) => {
          const c = getCountry(id);
          const lit = won.includes(id);
          return (
            <li key={id} className="flex">
              <Link
                href={`/skirmish?country=${id}`}
                title={`${c.name}: ${lit ? 'won' : 'no win yet'}. Play a skirmish as ${c.name}.`}
                // A real mouse only, as the nation picks (polish loop 36).
                onPointerMove={(e) => {
                  if (e.pointerType === 'mouse') setGlobeFocus(id);
                }}
                onPointerLeave={() => setGlobeFocus(null)}
                className="flex h-8 w-8 items-center justify-center rounded-sm outline-none hover:bg-[rgba(45,212,191,0.10)] focus-visible:ring-2 focus-visible:ring-[var(--accent)] pointer-coarse:h-11 pointer-coarse:w-11"
              >
                <span
                  aria-hidden
                  className={`h-3 w-3 rotate-45 border ${lit ? '' : 'border-dashed'}`}
                  // Unlit: a full-strength hollow outline (polish loop 42: at 55% opacity it fell under 3:1).
                  style={lit ? { background: c.color, borderColor: c.color } : { borderColor: c.color, background: 'transparent' }}
                />
                <span className="sr-only">
                  {c.name}: {lit ? 'won' : 'no win yet'}. Play a skirmish as {c.name}.
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
      <span className={`ml-auto font-mono text-[11px] tabular-nums ${all ? 'text-[var(--accent)]' : 'text-[var(--text)]'}`}>
        {all ? 'All five won' : `${won.length}/${SUPERPOWERS.length} won`}
      </span>
      {/* Visible, not only in title tooltips (touch never shows those, playtest 5). */}
      <p className="w-full text-[11px] leading-snug text-[var(--text-muted)]">
        {all ? 'You have won with every superpower.' : 'Win a match with each superpower to light its diamond. Pick a diamond to play that nation.'}
      </p>
    </div>
  );
}
