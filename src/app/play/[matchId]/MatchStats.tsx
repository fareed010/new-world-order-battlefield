'use client';

import { useState, type UIEvent } from 'react';
import { bestColumnValues, groupMatchStats, rowStatus, shownCommanders, type MatchStatsRow } from './game/results';
import { splitAiName } from '@/shared/aiNames';

const COLUMNS: { key: keyof MatchStatsRow; label: string; title: string }[] = [
  { key: 'unitsBuilt', label: 'Units built', title: 'Units produced in factories (starting forces, free harvesters and air drops excluded)' },
  { key: 'unitsLost', label: 'Units lost', title: 'Own units destroyed, starting forces, free harvesters and air drops included' },
  { key: 'unitsKilled', label: 'Kills', title: 'Enemy units destroyed' },
  { key: 'structuresBuilt', label: 'Buildings built', title: 'Structures placed' },
  { key: 'structuresLost', label: 'Buildings lost', title: 'Own structures destroyed (selling does not count)' },
  { key: 'structuresKilled', label: 'Buildings razed', title: 'Enemy structures destroyed' },
  { key: 'harvested', label: 'Harvested', title: 'Credits earned from ore' },
  { key: 'peakTerritoryPct', label: 'Most land (now)', title: 'Peak share of the land controlled (now in brackets)' },
];

/** Up to this many nations fit side by side on a phone. */
const PHONE_NATIONS = 3;

function formatCell(row: MatchStatsRow, key: keyof MatchStatsRow): string {
  if (key === 'harvested') return `$${row.harvested.toLocaleString('en-US')}`;
  if (key === 'peakTerritoryPct') return `${row.peakTerritoryPct}% (${row.territoryPct}%)`;
  return String(row[key]);
}

const Star = () => (
  // Playtest 13: '▲ 26' on Units lost (lower is better there) read as an increase.
  <span aria-hidden className="mr-1 text-[11px]">
    ★
  </span>
);

/** The scoreboard turned on its side for a phone: a column per nation, a line per figure, nothing to swipe. */
function PhoneStats({ rows, best }: { rows: MatchStatsRow[]; best: ReadonlyMap<keyof MatchStatsRow, number | null> }) {
  return (
    <table className="w-full table-fixed border-collapse text-[13px] sm:hidden">
      <caption className="sr-only">Match statistics. A star marks the best value in each line (fewest for losses).</caption>
      <thead>
        <tr className="border-b border-slate-700 align-bottom">
          <td className="w-[31%]" />
          {rows.map((r) => {
            const { callSign, level } = splitAiName(r.name);
            const status = rowStatus(r);
            return (
              <th key={r.id} scope="col" className={`px-1.5 py-1.5 text-right font-normal ${r.isLocal ? 'bg-teal-500/10' : ''}`}>
                <span className={`block break-words font-semibold ${r.eliminated ? 'text-slate-400 line-through decoration-rose-400/70' : 'text-slate-100'}`}>
                  {callSign}
                </span>
                <span className="block text-[12px] text-slate-400">
                  <span aria-hidden className="mr-1.5 inline-block h-2.5 w-2.5 rounded-full" style={{ background: r.color }} />
                  {r.countryName}
                </span>
                {level && <span className="block text-[12px] text-slate-400">{level}</span>}
                {shownCommanders(r).length > 0 && <span className="block break-words text-[12px] text-slate-400">{shownCommanders(r).join(' · ')}</span>}
                {r.isLocal && <span className="block text-[12px] text-teal-300">you</span>}
                {status && <span className={`block text-[12px] ${status === 'winner' ? 'text-amber-300' : 'text-rose-400'}`}>{status}</span>}
              </th>
            );
          })}
        </tr>
      </thead>
      <tbody>
        {COLUMNS.map((c) => (
          <tr key={c.key} className="border-b border-slate-800/80">
            <th scope="row" className="py-1.5 pr-1 text-left font-normal text-slate-400">
              {c.label}
            </th>
            {rows.map((r) => {
              const top = Number(r[c.key]) === best.get(c.key);
              return (
                <td key={r.id} className={`px-1.5 py-1.5 text-right tabular-nums ${r.isLocal ? 'bg-teal-500/10' : ''} ${top ? 'font-semibold text-amber-200' : 'text-slate-300'}`}>
                  {top && <Star />}
                  {formatCell(r, c.key)}
                  {top && <span className="sr-only"> (best)</span>}
                </td>
              );
            })}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/**
 * Post-match scoreboard: one row per nation (with its commanders), best value of each column
 * highlighted. With `grouped` (matches with a diplomacy mode, backlog M3.6) rows sit under their final
 * alliance, winners first; the legacy free-for-all keeps the flat table.
 */
export default function MatchStats({
  rows,
  durationSeconds,
  label = 'Match length',
  grouped = false,
}: {
  rows: MatchStatsRow[];
  durationSeconds: number;
  /** What `durationSeconds` is: the match length (Results), or when the player fell (Defeat). */
  label?: string;
  grouped?: boolean;
}) {
  const groups = groupMatchStats(rows, grouped);
  // Lower is better for losses; higher for everything else. Ties across every nation highlight nothing.
  const best = bestColumnValues(
    rows,
    COLUMNS.map((c) => c.key),
    (k) => k === 'unitsLost' || k === 'structuresLost',
  );
  // Playtest 12 (phone): 'BLDGS LOST' sat half cut at the right edge. A fade marks the edge as
  // scrollable until the table has been swiped to its end.
  const [atEnd, setAtEnd] = useState(false);
  const onScroll = (ev: UIEvent<HTMLDivElement>) => {
    const el = ev.currentTarget;
    setAtEnd(el.scrollLeft + el.clientWidth >= el.scrollWidth - 4);
  };
  const sideways = rows.length <= PHONE_NATIONS;
  const mm = Math.floor(durationSeconds / 60);
  const ss = String(durationSeconds % 60).padStart(2, '0');
  return (
    <div className="mt-5 text-left">
      <p className="mb-2 text-[12px] text-slate-400">
        {label} {mm}:{ss}
      </p>
      {/* Phones with more nations: the commander column stays put (sticky) while the numbers scroll, and a hint says
          there is more to the right. */}
      {sideways ? (
        <PhoneStats rows={groups.flatMap((g) => g.rows)} best={best} />
      ) : (
        <p className="mb-1 text-[12px] text-slate-400 sm:hidden" aria-hidden>
          Swipe the table for all {COLUMNS.length} columns →
        </p>
      )}
      <div className={`relative ${sideways ? 'max-sm:hidden' : ''}`}>
        {!atEnd && (
          <div aria-hidden className="pointer-events-none absolute inset-y-0 right-0 z-[2] w-10 bg-gradient-to-l from-[#0d131a] to-transparent sm:hidden" />
        )}
        <div className="overflow-x-auto" onScroll={onScroll}>
          <table className="w-full border-collapse text-[13px]">
            {/* Polish loop 63: the column definitions were only in title tooltips (never shown on touch
                or to the keyboard), and the best value in a column only had a colour. */}
            <caption className="sr-only">
              Match statistics. {COLUMNS.map((c) => `${c.label}: ${c.title}.`).join(' ')} A star marks the best value in each column (fewest for losses).
            </caption>
            <thead>
              <tr className="border-b border-slate-700 text-[12px] text-slate-400">
                <th scope="col" className="sticky left-0 z-[1] bg-[#0d131a] py-1.5 pr-3 text-left font-normal">{grouped ? 'Nation' : 'Commander'}</th>
                {COLUMNS.map((c) => (
                  <th key={c.key} scope="col" title={c.title} className="px-2 py-1.5 text-right align-bottom font-normal">
                    {c.label}
                  </th>
                ))}
              </tr>
            </thead>
            {groups.map((g) => (
              <tbody key={g.allianceId}>
                {g.label && (
                  <tr className="border-b border-slate-700/80">
                    <th colSpan={COLUMNS.length + 1} scope="rowgroup" className="pb-1 pt-3 text-left font-normal">
                      <span className="flex items-center gap-2 text-[12px] text-slate-400">
                        <span aria-hidden className={`inline-block h-1.5 w-1.5 ${g.isWinner ? 'bg-amber-300' : 'bg-slate-600'}`} />
                        {g.label}
                        {g.isWinner && <span className="text-amber-300">{g.rows.length > 1 ? 'allied victory' : 'victory'}</span>}
                      </span>
                    </th>
                  </tr>
                )}
                {g.rows.map((r) => {
                  const commanders = shownCommanders(r);
                  const status = rowStatus(r);
                  // Polish loop 68: an AI's call sign is the name; its level goes on the country line
                  // ('Japan · Recruit partner AI'), so the name no longer wraps to three lines.
                  const { callSign, level } = splitAiName(r.name);
                  return (
                    <tr key={r.id} className={`border-b border-slate-800/80 ${r.isLocal ? 'bg-teal-500/5' : ''}`}>
                      {/* The sticky cell is opaque (it covers the numbers when scrolled), so the local row's
                          tint is painted into it too, or 'you' was not highlighted where the name is. */}
                      <td className={`sticky left-0 z-[1] min-w-[8.5rem] max-w-[9.5rem] py-1.5 pr-3 sm:max-w-none ${r.isLocal ? 'bg-[#0f1d20]' : 'bg-[#0d131a]'}`}>
                        {/* The dot stays beside the name; only the tags wrap under it on phones. */}
                        <span className="flex flex-wrap items-center gap-x-2 text-slate-100">
                          <span className="flex min-w-0 flex-1 flex-nowrap items-start gap-2">
                            <span className="mt-1 h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: r.color }} />
                            {/* Whole names on phones: wrap instead of "FALCON-…" (playtest 4 batch 2). */}
                            <span className={`min-w-0 flex-1 break-words ${r.eliminated ? 'text-slate-400 line-through decoration-rose-400/70' : ''}`}>{callSign}</span>
                          </span>
                          {r.isLocal && <span className="text-[11px] text-teal-300">you</span>}
                          {status && <span className={`text-[11px] ${status === 'winner' ? 'text-amber-300' : 'text-rose-400'}`}>{status}</span>}
                        </span>
                        <span className="text-[12px] text-slate-400">{level ? `${r.countryName} · ${level}` : r.countryName}</span>
                        {commanders.length > 0 && (
                          <span className="block max-w-[16rem] truncate text-[12px] text-slate-400" title={`Commanders: ${commanders.join(', ')}`}>
                            <span className="sr-only">Commanders: </span>
                            {commanders.join(' · ')}
                          </span>
                        )}
                      </td>
                      {COLUMNS.map((c) => {
                        const top = Number(r[c.key]) === best.get(c.key);
                        return (
                          <td key={c.key} className={`whitespace-nowrap px-2 py-1.5 text-right tabular-nums ${top ? 'font-semibold text-amber-200' : 'text-slate-300'}`}>
                            {top && <Star />}
                            {formatCell(r, c.key)}
                            {top && <span className="sr-only"> (best)</span>}
                          </td>
                        );
                      })}
                    </tr>
                  );
                })}
              </tbody>
            ))}
          </table>
        </div>
      </div>
      {/* Lost can exceed built (playtest 6): say why under the table, not only in a tooltip. */}
      <p className="mt-1.5 text-[12px] text-slate-400">
        Units built counts factory production only; units lost also counts starting forces, free harvesters and air drops.
      </p>
    </div>
  );
}
