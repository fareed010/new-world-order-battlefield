'use client';

import { useState, type UIEvent } from 'react';
import { bestColumnValues, groupMatchStats, rowStatus, shownCommanders, type MatchStatsRow } from './game/results';
import { splitAiName } from '@/shared/aiNames';
import { Figure, HudFact, HudLabel, clock, edge } from './hud/ui';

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
  <span aria-hidden className="mr-1 text-[12px]">
    ★
  </span>
);

function Cell({ row, column, best }: { row: MatchStatsRow; column: keyof MatchStatsRow; best: ReadonlyMap<keyof MatchStatsRow, number | null> }) {
  const top = Number(row[column]) === best.get(column);
  return (
    <td>
      <Figure size="s" tone={top ? 'main' : undefined}>
        {top && <Star />}
        {formatCell(row, column)}
        {top && <span className="sr-only"> (best)</span>}
      </Figure>
    </td>
  );
}

/** Which nation this is, and how it ended for it. */
function Tags({ row }: { row: MatchStatsRow }) {
  const status = rowStatus(row);
  return (
    <>
      {row.isLocal && <HudLabel tone="main">You</HudLabel>}
      {status && <HudLabel tone={status === 'winner' ? 'ok' : 'err'}>{status}</HudLabel>}
    </>
  );
}

const nameClass = (r: MatchStatsRow) => (r.eliminated ? 'line-through' : '');

/** The scoreboard turned on its side for a phone: a column per nation, a line per figure, nothing to swipe. */
function PhoneStats({ rows, best }: { rows: MatchStatsRow[]; best: ReadonlyMap<keyof MatchStatsRow, number | null> }) {
  return (
    <table className="hud-score table-fixed @min-[600px]:hidden">
      <caption className="sr-only">Battle statistics. A star marks the best value in each line (fewest for losses).</caption>
      <thead>
        <tr>
          <td className="w-[31%]" />
          {rows.map((r) => {
            const { callSign, level } = splitAiName(r.name);
            return (
              <th key={r.id} scope="col">
                <span aria-hidden className="mb-1 ml-auto block h-1.5 w-10" style={{ background: r.color }} />
                <HudLabel className={`block break-words text-[19px] ${nameClass(r)}`}>{callSign}</HudLabel>
                <HudFact className="block">{r.countryName}</HudFact>
                {level && <HudFact className="block">{level}</HudFact>}
                {shownCommanders(r).length > 0 && <HudFact className="block break-words">{shownCommanders(r).join(' · ')}</HudFact>}
                <span className="flex flex-col">
                  <Tags row={r} />
                </span>
              </th>
            );
          })}
        </tr>
      </thead>
      <tbody>
        {COLUMNS.map((c) => (
          <tr key={c.key}>
            <th scope="row">
              <HudFact>{c.label}</HudFact>
            </th>
            {rows.map((r) => (
              <Cell key={r.id} row={r} column={c.key} best={best} />
            ))}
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
  label = 'Battle length',
  grouped = false,
}: {
  rows: MatchStatsRow[];
  durationSeconds: number;
  /** What `durationSeconds` is: the match length (Results), or when the player fell (Defeat). */
  label?: string;
  grouped?: boolean;
}) {
  const groups = groupMatchStats(rows, grouped);
  const drones = rows.find((r) => r.isLocal)?.drones;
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
  return (
    <div className="hud-plate @container bg-[var(--panel-solid)] shrink-0 text-left">
      <HudLabel tone="main">
        {label} <Figure>{clock(durationSeconds)}</Figure>
      </HudLabel>
      {/* Where it is narrow, with more nations: the commander column stays put (sticky) while the numbers scroll, and a
          hint says there is more to the right. */}
      {sideways ? (
        <PhoneStats rows={groups.flatMap((g) => g.rows)} best={best} />
      ) : (
        <HudFact className="block @min-[600px]:hidden" aria-hidden>
          Swipe the table for all {COLUMNS.length} columns →
        </HudFact>
      )}
      <div className={`relative ${sideways ? 'hidden @min-[600px]:block' : ''}`}>
        {!atEnd && <div aria-hidden className="pointer-events-none absolute inset-y-0 right-0 z-[2] w-10 bg-gradient-to-l from-[var(--panel-solid)] to-transparent @min-[600px]:hidden" />}
        <div className="overflow-x-auto" onScroll={onScroll}>
          <table className="hud-score">
            {/* Polish loop 63: the column definitions were only in title tooltips (never shown on touch
                or to the keyboard), and the best value in a column only had a colour. */}
            <caption className="sr-only">
              Battle statistics. {COLUMNS.map((c) => `${c.label}: ${c.title}.`).join(' ')} A star marks the best value in each column (fewest for losses).
            </caption>
            <thead>
              <tr>
                <th scope="col" className="hud-score-name">
                  <HudFact>{grouped ? 'Nation' : 'Commander'}</HudFact>
                </th>
                {COLUMNS.map((c) => (
                  <th key={c.key} scope="col" title={c.title}>
                    <HudFact>{c.label}</HudFact>
                  </th>
                ))}
              </tr>
            </thead>
            {groups.map((g) => (
              <tbody key={g.allianceId}>
                {g.label && (
                  <tr>
                    <th colSpan={COLUMNS.length + 1} scope="rowgroup">
                      <HudLabel tone={g.isWinner ? undefined : 'dim'}>{g.label}</HudLabel>
                      {g.isWinner && (
                        <HudLabel tone="ok" className="ml-3">
                          {g.rows.length > 1 ? 'Allied victory' : 'Victory'}
                        </HudLabel>
                      )}
                    </th>
                  </tr>
                )}
                {g.rows.map((r) => {
                  const commanders = shownCommanders(r);
                  // Polish loop 68: an AI's call sign is the name; its level goes on the country line
                  // ('Japan · Recruit partner AI'), so the name no longer wraps to three lines.
                  const { callSign, level } = splitAiName(r.name);
                  return (
                    <tr key={r.id} data-local={r.isLocal || undefined}>
                      <td className="hud-score-name min-w-[9rem] max-w-[11rem] @min-[600px]:max-w-none" style={edge(r.color)}>
                        {/* Whole names on phones: wrap instead of "FALCON-…" (playtest 4 batch 2). */}
                        <span className="flex flex-wrap items-baseline gap-x-2.5">
                          <HudLabel className={`min-w-0 break-words text-[20px] ${nameClass(r)}`}>{callSign}</HudLabel>
                          <Tags row={r} />
                        </span>
                        <HudFact className="block">{level ? `${r.countryName} · ${level}` : r.countryName}</HudFact>
                        {commanders.length > 0 && (
                          <HudFact className="block max-w-[16rem] truncate" title={`Commanders: ${commanders.join(', ')}`}>
                            <span className="sr-only">Commanders: </span>
                            {commanders.join(' · ')}
                          </HudFact>
                        )}
                      </td>
                      {COLUMNS.map((c) => (
                        <Cell key={c.key} row={r} column={c.key} best={best} />
                      ))}
                    </tr>
                  );
                })}
              </tbody>
            ))}
          </table>
        </div>
      </div>
      {drones && <p className="mt-2 text-[15px] leading-snug text-[var(--text)]">{drones}</p>}
      {/* Lost can exceed built (playtest 6): say why under the table, not only in a tooltip. */}
      <p className="mt-2 text-[12px] leading-snug text-[var(--text-muted)]">
        Units built counts factory production only; units lost also counts starting forces, free harvesters and air drops.
      </p>
    </div>
  );
}
