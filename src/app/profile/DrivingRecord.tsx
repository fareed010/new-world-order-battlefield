'use client';

import Medal from '@/app/identity/Medal';
import { useCareer } from '@/app/identity/useProfile';
import { DRIVER_RANKS, MEDALS, driverRank, drivenKills, mastery, medalProgress } from '@/lib/career';

function Bar({ from, have, to, label }: { from: number; have: number; to: number; label: string }) {
  return (
    <div role="progressbar" aria-label={label} aria-valuemin={from} aria-valuenow={have} aria-valuemax={to} className="h-1 w-full bg-[var(--line)]">
      <div className="h-full bg-[var(--accent)]" style={{ width: `${((have - from) / (to - from)) * 100}%` }} />
    </div>
  );
}

/** Driver rank and mastery per unit type. */
export function DriverRank() {
  const c = useCareer();
  const total = drivenKills(c);
  const rank = driverRank(total);
  const from = DRIVER_RANKS.find((r) => r.name === rank.name)?.kills ?? 0;
  const units = Object.entries(c.units)
    .filter(([, u]) => u.kills > 0)
    .sort(([, a], [, b]) => b.driven - a.driven || b.kills - a.kills);
  return (
    <>
      <div className="flex flex-col gap-2">
        <p className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <span className="text-xl font-bold text-[var(--text-strong)]">{rank.name}</span>
          <span className="text-xs text-[var(--text-muted)]">
            {rank.next ? `${total} of ${rank.next.kills} driven ${rank.next.kills === 1 ? 'kill' : 'kills'} to ${rank.next.name}` : `${total} driven kills`}
            {c.tiles > 0 && ` · ${c.tiles.toLocaleString('en')} tiles driven`}
          </span>
        </p>
        {rank.next && <Bar from={from} have={total} to={rank.next.kills} label={`Towards ${rank.next.name}`} />}
      </div>
      {units.length === 0 ? (
        <p className="text-sm text-[var(--text-muted)]">Take the wheel of a unit in battle (V, or zoom in on it). Kills you make while driving count here.</p>
      ) : (
        <table className="w-full text-left text-sm">
          <thead>
            <tr className="text-xs text-[var(--text-dim)]">
              <th className="py-1 font-normal">Unit</th>
              <th className="py-1 font-normal">Mastery</th>
              <th className="py-1 text-right font-normal">Driven kills</th>
              <th className="py-1 text-right font-normal">All kills</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--line)]">
            {units.map(([id, u]) => {
              const level = mastery(u.driven);
              return (
                <tr key={id}>
                  <td className="py-1.5 pr-2 text-[var(--text-strong)]">{u.name}</td>
                  <td className={`py-1.5 pr-2 ${level.name ? 'text-[var(--accent)]' : 'text-[var(--text-dim)]'}`}>{level.name ?? '–'}</td>
                  <td className="py-1.5 text-right tabular-nums text-[var(--text-muted)]">
                    {u.driven}
                    {level.next && <span className="text-[var(--text-dim)]"> / {level.next.kills}</span>}
                  </td>
                  <td className="py-1.5 text-right tabular-nums text-[var(--text-muted)]">{u.kills}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </>
  );
}

/** Every medal: earned ones struck, the rest in outline with what they take. */
export function MedalCase() {
  const c = useCareer();
  return (
    <ul className="grid grid-cols-1 gap-x-4 gap-y-4 sm:grid-cols-2 lg:grid-cols-3">
      {MEDALS.map((m) => {
        const won = c.medals[m.id];
        const progress = won ? null : medalProgress(m.id, c);
        return (
          <li key={m.id} className="flex items-center gap-3">
            <Medal id={m.id} earned={!!won} />
            <span className="min-w-0">
              <span className={`block text-sm font-semibold ${won ? 'text-[var(--text-strong)]' : 'text-[var(--text-muted)]'}`}>{m.name}</span>
              <span className="block text-xs text-[var(--text-muted)]">{m.how}</span>
              <span className="block text-xs text-[var(--text-dim)]">
                {won ? `Earned ${new Date(won.at).toLocaleDateString()}` : progress ? `${progress.have.toLocaleString('en')} of ${progress.goal.toLocaleString('en')}` : 'Not earned yet'}
              </span>
            </span>
          </li>
        );
      })}
    </ul>
  );
}
