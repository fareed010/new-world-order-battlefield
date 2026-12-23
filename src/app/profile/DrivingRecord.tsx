'use client';

import { useState } from 'react';
import Medal from '@/app/identity/Medal';
import { useCareer } from '@/app/identity/useProfile';
import { DRIVER_RANKS, MEDALS, driverRank, drivenKills, mastery, medalProgress, type MedalId } from '@/lib/career';

/** Driver rank, with the way to the next one. */
export function DriverRank() {
  const c = useCareer();
  const total = drivenKills(c);
  const { name, next } = driverRank(total);
  const from = DRIVER_RANKS.find((r) => r.name === name)?.kills ?? 0;
  return (
    <div className="flex flex-col gap-1">
      <p className="menu-name">{name}</p>
      {next && (
        <div
          role="progressbar"
          aria-label={`Towards ${next.name}`}
          aria-valuemin={from}
          aria-valuenow={total}
          aria-valuemax={next.kills}
          className="menu-meter"
          style={{ ['--fill' as string]: `${((total - from) / (next.kills - from)) * 100}%` }}
        />
      )}
      <p className="text-[14px] text-[var(--text)]">
        {next ? `${total} of ${next.kills} driven ${next.kills === 1 ? 'kill' : 'kills'} to ${next.name}` : `${total} driven kills`}
        {c.tiles > 0 && ` · ${c.tiles.toLocaleString('en')} tiles driven`}
      </p>
    </div>
  );
}

/** Mastery of each unit driven to a kill; nothing before the first. */
export function Mastery() {
  const c = useCareer();
  const units = Object.entries(c.units)
    .filter(([, u]) => u.kills > 0)
    .sort(([, a], [, b]) => b.driven - a.driven || b.kills - a.kills);
  if (units.length === 0) return null;
  return (
    <section aria-labelledby="mastery-title" className="flex flex-col gap-2">
      <h2 id="mastery-title" className="menu-label">
        Units
      </h2>
      <ul className="menu-options">
        {units.map(([id, u]) => {
          const { name, next } = mastery(u.driven);
          return (
            <li key={id} className="menu-entry">
              <span className="menu-entry-name min-w-0 flex-1 truncate">{u.name}</span>
              <span className="text-[13px] text-[var(--text-muted)]">
                {u.driven}
                {next && ` of ${next.kills}`} driven · {u.kills} in all
              </span>
              {name && <span className="menu-entry-says">{name}</span>}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** Every medal, struck or still blank; what the one in hand takes stands below. */
export function MedalCase() {
  const c = useCareer();
  const [inHand, take] = useState<MedalId>(() => MEDALS.find((m) => c.medals[m.id])?.id ?? MEDALS[0].id);
  const m = MEDALS.find((x) => x.id === inHand)!;
  const won = c.medals[inHand];
  const progress = won ? null : medalProgress(inHand, c);
  return (
    <section aria-labelledby="medals-title" className="flex flex-col gap-2">
      <h2 id="medals-title" className="menu-label">
        Medals {MEDALS.filter((x) => c.medals[x.id]).length} of {MEDALS.length}
      </h2>
      <ul className="menu-medals">
        {MEDALS.map((x) => (
          <li key={x.id}>
            <button type="button" data-sfx="none" aria-pressed={x.id === inHand} onFocus={() => take(x.id)} onPointerEnter={() => take(x.id)} onClick={() => take(x.id)}>
              <Medal id={x.id} earned={!!c.medals[x.id]} size={52} />
              <span className="sr-only">
                {x.name}: {x.how}. {c.medals[x.id] ? 'Earned' : 'Not earned yet'}
              </span>
            </button>
          </li>
        ))}
      </ul>
      <p aria-hidden className="min-h-[54px] text-[14px] text-[var(--text)]">
        <b className="menu-entry-name block">{m.name}</b>
        {m.how}
        {won ? ` · earned ${new Date(won.at).toLocaleDateString()}` : progress ? ` · ${progress.have.toLocaleString('en')} of ${progress.goal.toLocaleString('en')}` : ''}
      </p>
    </section>
  );
}
