/**
 * Results and defeat overlay model (backlog M3.6, design (i) "Results"). Pure functions of the live
 * sim, read on the 250 ms HUD pass; nothing here feeds back into the simulation.
 *
 * - Alliance victory: every nation in winnerMask won, defeated members included (membership froze at
 *   defeat). The card reads "Allied victory: United States, United Kingdom"; a winner whose own
 *   nation fell is marked "eliminated".
 * - While the match runs, a defeated nation whose alliance still has a living member sees
 *   "Your nation has fallen. Your alliance fights on." instead of the plain Defeat card.
 * - MatchStats: one row per nation with its commanders (seat names), grouped by final alliance
 *   (winners first, then by alliance id). Legacy free-for-all keeps a flat list (one nation per group,
 *   no headers) and its old Victory / Defeat / Draw copy, so it reads exactly as before.
 */

import type { Simulation } from '@/engine';
import { BLOCS } from '@/config/blocs';
import type { PlayerState } from '@/engine/types';
import type { PlayerId } from '@/shared/types';
import type { DroneTally } from './droneDesk';
import { goalWonText } from './operationGoal';

export type ResultTone = 'win' | 'loss' | 'neutral';

/** The end-of-match card's copy. */
export interface ResultsCopy {
  title: string;
  tone: ResultTone;
  body: string;
  /** The local nation won as part of an alliance but was itself destroyed. */
  eliminated: boolean;
}

/** One post-match scoreboard row (see MatchStats). */
export interface MatchStatsRow {
  id: PlayerId;
  name: string;
  color: string;
  countryName: string;
  isLocal: boolean;
  /** droneLine(), on the own row alone. */
  drones: string | null;
  isWinner: boolean;
  defeated: boolean;
  /** Won with the alliance after its own forces were destroyed. */
  eliminated: boolean;
  /** Seat names commanding this nation (sim seat order); empty for a nation without seats. */
  commanders: string[];
  /** Final alliance id (lowest index in the group; a solo nation's own index). */
  allianceId: number;
  /** Starting bloc's name, or null for a nation that started outside any bloc. */
  blocName?: string | null;
  unitsBuilt: number;
  unitsLost: number;
  unitsKilled: number;
  structuresBuilt: number;
  structuresLost: number;
  structuresKilled: number;
  harvested: number;
  /** Percent of the land (non-water tiles), integers. */
  territoryPct: number;
  peakTerritoryPct: number;
}

/** Scoreboard rows of one final alliance (or one solo nation). */
export interface MatchStatsGroup {
  allianceId: number;
  /** Header, or null in a flat (legacy) scoreboard. */
  label: string | null;
  isWinner: boolean;
  rows: MatchStatsRow[];
}

const isWinnerIndex = (mask: number, index: number) => ((mask >> index) & 1) === 1;

/** Country names of the winning nations, in index order. */
export function winnerNames(sim: Simulation): string[] {
  const st = sim.state;
  return st.players.filter((p) => isWinnerIndex(st.winnerMask, p.index)).map((p) => p.techTree.country.name);
}

/**
 * The local nation is defeated while the match runs and at least one nation of its (frozen) alliance
 * is still alive: "Your alliance fights on".
 */
export function allianceFightsOn(sim: Simulation, localNationId: PlayerId): boolean {
  const st = sim.state;
  if (st.phase !== 'running') return false;
  const me = st.players.find((p) => p.id === localNationId);
  if (!me || !me.defeated) return false;
  return st.players.some((p) => p !== me && !p.defeated && p.allianceId === me.allianceId);
}

/**
 * Copy for the finished-match card. `legacyWinnerName` is the old " & "-joined winner label, kept for
 * single-winner matches so the free-for-all card reads exactly as before.
 */
export function finishedCopy(sim: Simulation, localNationId: PlayerId, legacyWinnerName: string | null): ResultsCopy {
  const st = sim.state;
  const me = st.players.find((p) => p.id === localNationId);
  const winners = st.players.filter((p) => isWinnerIndex(st.winnerMask, p.index));
  const won = !!me && isWinnerIndex(st.winnerMask, me.index);
  if (winners.length === 0) return { title: 'Draw', tone: 'neutral', body: 'No commander survived.', eliminated: false };
  const goal = won && sim.objectiveStatus?.met ? goalWonText(sim.objectiveStatus) : null;
  // Every beaten nation was abandoned (all its commanders left): say so, nothing was "eliminated".
  const beaten = st.players.filter((p) => !isWinnerIndex(st.winnerMask, p.index));
  const allLeft = beaten.length > 0 && beaten.every((p) => p.abandonedAtTick >= 0);
  // Why the local nation lost (playtest 6: the card only named the winner, after a 120 s MCV clock ran out).
  const why = !won && me ? lossReason(me) : '';
  if (winners.length === 1) {
    return won
      ? { title: 'Victory', tone: 'win', body: goal ? goal : allLeft ? 'Your opponents abandoned the battle.' : 'All enemy forces have been eliminated.', eliminated: false }
      : { title: 'Defeat', tone: 'loss', body: `${why}${legacyWinnerName ?? winners[0].name} controls the battlefield.`, eliminated: false };
  }
  const allied = `Allied victory: ${winnerNames(sim).join(', ')}`;
  if (!won) return { title: 'Defeat', tone: 'loss', body: `${why}${allied}. Their alliance controls the battlefield.`, eliminated: false };
  if (me.defeated) {
    return { title: 'Allied victory', tone: 'win', body: `${allied}. Your nation was eliminated, but your alliance held the field.`, eliminated: true };
  }
  return { title: 'Allied victory', tone: 'win', body: `${allied}. ${goal ? goal : allLeft ? 'The opposing commanders abandoned the battle.' : 'All enemy forces have been eliminated.'}`, eliminated: false };
}

/**
 * The first sentence of a defeat card (with a trailing space), or '' when there is nothing to add.
 * baseLostAtTick stays set once a defeated nation's last structure went (it only resets while a
 * structure stands), so the base fell and no new one went up (an MCV deploy would have reset it): true
 * both for a nation overrun at once and for one whose surrender clock ran out. The sim keeps no defeat
 * tick, so the two are not told apart.
 */
export function lossReason(p: Pick<PlayerState, 'defeated' | 'abandonedAtTick' | 'baseLostAtTick'>): string {
  if (!p.defeated) return '';
  if (p.abandonedAtTick >= 0) return 'Your nation left the battle. ';
  if (p.baseLostAtTick >= 0) return 'Your base fell and no new one was built. ';
  return '';
}

/** Copy for the mid-match defeat card (the match is still running). */
export function defeatCopy(sim: Simulation, localNationId: PlayerId): ResultsCopy {
  if (allianceFightsOn(sim, localNationId)) {
    const st = sim.state;
    const me = st.players.find((p) => p.id === localNationId)!;
    const alive = st.players.filter((p) => p !== me && !p.defeated && p.allianceId === me.allianceId).map((p) => p.techTree.country.name);
    return {
      title: 'Nation fallen',
      tone: 'neutral',
      body: `Your nation has fallen. Your alliance fights on. Still in the field: ${alive.join(', ')}. If they prevail, the victory is yours too.`,
      eliminated: true,
    };
  }
  return { title: 'Defeat', tone: 'loss', body: 'Your forces have been destroyed. Keep watching, or move on.', eliminated: false };
}

/** The report's line on this nation's own FPV drones; null = it launched none. */
export const droneLine = ({ launched, hit, shot }: DroneTally): string | null => (launched ? `Your FPV drones: ${launched} launched, ${hit} hit, ${shot} shot down.` : null);

/** One scoreboard row per nation, in nation index order. */
export function matchStatsRows(
  sim: Simulation,
  localNationId: PlayerId,
  /** The nation's colour in the active colour mode (the map's and the legend's). */
  colorOf: (p: { id: PlayerId; slot: number }) => string,
  landTiles: number,
  drones: DroneTally | null = null,
): MatchStatsRow[] {
  const st = sim.state;
  const pct = (n: number) => Math.round((n * 100) / Math.max(1, landTiles));
  return st.players.map((p) => {
    const isWinner = isWinnerIndex(st.winnerMask, p.index);
    return {
      id: p.id,
      name: p.name,
      color: colorOf(p),
      countryName: p.techTree.country.name,
      isLocal: p.id === localNationId,
      drones: p.id === localNationId && drones ? droneLine(drones) : null,
      isWinner,
      defeated: p.defeated,
      eliminated: isWinner && p.defeated,
      commanders: st.seats.filter((s) => s.nationIndex === p.index).map((s) => s.name),
      allianceId: p.allianceId,
      blocName: BLOCS.find((b) => b.id === p.blocId)?.name ?? null,
      unitsBuilt: p.unitsProduced,
      unitsLost: p.unitsLost,
      unitsKilled: p.unitsKilled,
      structuresBuilt: p.structuresBuilt,
      structuresLost: p.structuresLost,
      structuresKilled: p.structuresKilled,
      harvested: p.creditsHarvested,
      territoryPct: pct(p.territoryTiles),
      peakTerritoryPct: pct(p.peakTerritoryTiles),
    };
  });
}

/**
 * Rows grouped by final alliance: winners first, then by alliance id; rows keep index order. With
 * `grouped` false (legacy free-for-all) a single headerless group keeps the old flat table.
 */
/**
 * The value to highlight per scoreboard column (MatchStats), or NaN for none: lower is better for
 * the `lowerBetter` columns, higher for the rest. A column where every nation has the same value
 * (all zeros after a short match) has no leader, nor does a higher-is-better column whose best is 0,
 * so it highlights nothing (every cell was amber before).
 */
export function bestColumnValues<K extends keyof MatchStatsRow>(
  rows: readonly MatchStatsRow[],
  keys: readonly K[],
  lowerBetter: (key: K) => boolean,
): Map<K, number> {
  const best = new Map<K, number>();
  for (const key of keys) {
    const values = rows.map((r) => Number(r[key]));
    const low = lowerBetter(key);
    const min = Math.min(...values);
    const max = Math.max(...values);
    const allSame = values.length < 2 || values.every((v) => v === values[0]);
    best.set(key, allSame || (!low && max === 0) ? NaN : low ? min : max);
  }
  return best;
}

export function groupMatchStats(rows: readonly MatchStatsRow[], grouped: boolean): MatchStatsGroup[] {
  if (!grouped) return [{ allianceId: -1, label: null, isWinner: rows.some((r) => r.isWinner), rows: [...rows] }];
  const byId = new Map<number, MatchStatsRow[]>();
  for (const r of rows) {
    const list = byId.get(r.allianceId);
    if (list) list.push(r);
    else byId.set(r.allianceId, [r]);
  }
  const groups: MatchStatsGroup[] = [...byId.entries()].map(([allianceId, list]) => ({
    allianceId,
    // A lone nation that started in a bloc is named by it (playtest 11: the enemy side of a balanced-blocs
    // skirmish read "Unaligned: United Kingdom"); only a nation from outside every bloc is unaligned.
    label: list.length > 1 ? `Alliance: ${list.map((r) => r.countryName).join(', ')}` : `${list[0].blocName ?? 'Unaligned'}: ${list[0].countryName}`,
    isWinner: list.some((r) => r.isWinner),
    rows: list,
  }));
  groups.sort((a, b) => Number(b.isWinner) - Number(a.isWinner) || a.allianceId - b.allianceId);
  return groups;
}

/** Commander names worth showing under a row: hidden when the only seat carries the nation's name. */
export function shownCommanders(row: Pick<MatchStatsRow, 'name' | 'commanders'>): string[] {
  return row.commanders.length === 1 && row.commanders[0] === row.name ? [] : row.commanders;
}

/**
 * The one status tag a scoreboard row shows (playtest 11: a partner that fell before its alliance won
 * read WINNER and ELIMINATED together). A fallen winner is 'eliminated' (its group header says victory).
 */
export function rowStatus(row: Pick<MatchStatsRow, 'isWinner' | 'defeated' | 'eliminated'>): 'winner' | 'eliminated' | 'defeated' | null {
  if (row.eliminated) return 'eliminated';
  if (row.isWinner) return 'winner';
  return row.defeated ? 'defeated' : null;
}
