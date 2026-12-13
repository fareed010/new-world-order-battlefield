'use client';

import type { MatchStatsRow } from './game/controller';

const COLUMNS: { key: keyof MatchStatsRow; label: string; title: string }[] = [
  { key: 'unitsBuilt', label: 'Units built', title: 'Units produced (starting forces excluded)' },
  { key: 'unitsLost', label: 'Units lost', title: 'Own units destroyed' },
  { key: 'unitsKilled', label: 'Kills', title: 'Enemy units destroyed' },
  { key: 'structuresBuilt', label: 'Bldgs built', title: 'Structures placed' },
  { key: 'structuresLost', label: 'Bldgs lost', title: 'Own structures destroyed (selling does not count)' },
  { key: 'structuresKilled', label: 'Bldgs razed', title: 'Enemy structures destroyed' },
  { key: 'harvested', label: 'Harvested', title: 'Credits earned from ore' },
  { key: 'peakTerritoryPct', label: 'Territory', title: 'Peak share of the land controlled (now in brackets)' },
];

function formatCell(row: MatchStatsRow, key: keyof MatchStatsRow): string {
  if (key === 'harvested') return `$${row.harvested.toLocaleString('en-US')}`;
  if (key === 'peakTerritoryPct') return `${row.peakTerritoryPct}% (${row.territoryPct}%)`;
  return String(row[key]);
}

/** Post-match scoreboard: one row per commander, best value of each column highlighted. */
export default function MatchStats({ rows, durationSeconds }: { rows: MatchStatsRow[]; durationSeconds: number }) {
  const best = new Map<keyof MatchStatsRow, number>();
  for (const c of COLUMNS) {
    // Lower is better for losses; higher for everything else.
    const values = rows.map((r) => Number(r[c.key]));
    best.set(c.key, c.key === 'unitsLost' || c.key === 'structuresLost' ? Math.min(...values) : Math.max(...values));
  }
  const mm = Math.floor(durationSeconds / 60);
  const ss = String(durationSeconds % 60).padStart(2, '0');
  return (
    <div className="mt-5 text-left">
      <p className="mb-2 font-mono text-[10px] uppercase tracking-[0.3em] text-slate-500">Match length {mm}:{ss}</p>
      <div className="overflow-x-auto">
        <table className="w-full border-collapse font-mono text-xs">
          <thead>
            <tr className="border-b border-slate-700 text-[10px] uppercase tracking-wider text-slate-500">
              <th className="py-1.5 pr-3 text-left font-normal">Commander</th>
              {COLUMNS.map((c) => (
                <th key={c.key} title={c.title} className="px-2 py-1.5 text-right font-normal">
                  {c.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} className={`border-b border-slate-800/80 ${r.isLocal ? 'bg-teal-500/5' : ''}`}>
                <td className="py-1.5 pr-3">
                  <span className="flex items-center gap-2 text-slate-100">
                    <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: r.color }} />
                    <span className="truncate">{r.name}</span>
                    {r.isLocal && <span className="text-[9px] uppercase text-teal-300">you</span>}
                    {r.isWinner && <span className="text-[9px] uppercase text-amber-300">winner</span>}
                    {!r.isWinner && r.defeated && <span className="text-[9px] uppercase text-rose-400">defeated</span>}
                  </span>
                  <span className="text-[10px] text-slate-500">{r.countryName}</span>
                </td>
                {COLUMNS.map((c) => {
                  const top = rows.length > 1 && Number(r[c.key]) === best.get(c.key);
                  return (
                    <td key={c.key} className={`px-2 py-1.5 text-right tabular-nums ${top ? 'text-amber-200' : 'text-slate-300'}`}>
                      {formatCell(r, c.key)}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
