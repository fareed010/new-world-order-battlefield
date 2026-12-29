/**
 * Diplomacy HUD model and toasts (backlog M3.4, design (i) "Players drawer, DiplomacyToasts").
 * Pure TypeScript: reads the live sim through its read-only queries and never feeds anything back.
 *
 * - nationRows(): one row per other nation for the Players drawer, with the action each button
 *   would send and, when the sim would drop it, the reason shown on the disabled button.
 * - takeDiplomacySnapshot() / diplomacyEvents(): the controller snapshots alliance, proposal and
 *   seat state after every simulated tick and diffs it against the previous tick. Causes (declined,
 *   vetoed, withdrawn, expired) come from the agreed commands that tick ran, so every client of the
 *   nation sees the same toasts.
 *
 * Everything is seen from the local nation and seat. Role masks stay here and in the controller;
 * the HUD only receives display strings and booleans.
 */

import { LEAVE_NOTICE, REJOIN_COOLDOWN, aiDiplomacyStance, type AIDiplomacyStance, type DiplomacyBlock, type LeaveBlock, type Simulation } from '@/engine';
import { BLOCS } from '@/config/blocs';
import { ROLE_ORDER, ROLE_PRESIDENT, ROLE_TITLES, type RoleMask } from '@/shared/roles';
import { TICK_RATE_HZ, type GameCommand, type PlayerId } from '@/shared/types';
import { named, nationCalled, whoIs } from './whoIs';
import { leavingSecondsLeft, relationOf, type Relation } from './relations';

/** Whole seconds (rounded up) for a tick count. */
export function secondsOf(ticks: number): number {
  return Math.max(0, Math.ceil(ticks / TICK_RATE_HZ));
}

/** Disabled-button reason for a PROPOSE (design (b) requirements, in the sim's check order). */
export function proposeReason(sim: Simulation, fromId: PlayerId, toId: PlayerId, block: DiplomacyBlock): string {
  switch (block) {
    case 'locked':
      return 'Alliances are locked for this battle';
    case 'unknown':
      return 'Unknown nation';
    case 'self':
      return 'Your own nation';
    case 'defeated':
      return 'Eliminated';
    case 'allied':
      return 'Already allied';
    case 'leaving':
      return 'A leave notice is being served';
    case 'rejoin_cooldown': {
      const me = sim.findPlayer(fromId);
      const lead = sim.allianceLeadId(toId);
      const them = lead ? sim.findPlayer(lead) : undefined;
      const mine = me?.rejoinCooldownUntil ?? 0;
      const until = Math.max(mine, them?.rejoinCooldownUntil ?? 0);
      // Playtest 13: after leaving one alliance every PROPOSE (an AI never allied with too) read only
      // 'Rejoin cooldown: 180s', as if it were about that one partner. The cooldown covers everyone.
      return mine >= until
        ? `Rejoin cooldown: ${secondsOf(until - sim.tick)}s (you left an alliance: no new one with anyone until then)`
        : `Rejoin cooldown: ${secondsOf(until - sim.tick)}s (they left an alliance: no new one until then)`;
    }
    case 'pair_cooldown': {
      // Polish loop 66: a leave now sets this pair cooldown (with the former partners only), as does a
      // declined or withdrawn offer.
      const lead = sim.allianceLeadId(toId) ?? toId;
      return `Cooldown: ${secondsOf(sim.pairCooldownTicks(fromId, lead))}s (after a recent leave or declined offer between you)`;
    }
    case 'both_grouped':
      return 'Both sides are in alliances (alliances never merge)';
    case 'not_lead': {
      const myLead = sim.allianceLeadId(fromId);
      if (myLead && myLead !== fromId) return `${nameOf(sim, myLead)} speaks for your alliance`;
      return 'Only an alliance lead can be approached';
    }
    case 'cap':
      return sim.state.maxAllianceSize < 2 ? 'Alliances need 3+ nations' : `Alliance full: at most ${sim.state.maxAllianceSize} nations per alliance`;
    case 'collusion':
      return 'At least one rival nation must remain';
    case 'pending':
      return 'Proposal pending';
    case 'max_outgoing':
      return 'At most 2 open proposals';
  }
}

/** Disabled-button reason for LEAVE. */
export function leaveReason(sim: Simulation, nationId: PlayerId, block: LeaveBlock): string {
  switch (block) {
    case 'locked':
      return 'Alliances are locked for this battle';
    case 'defeated':
      return 'Eliminated';
    case 'solo':
      return 'Not in an alliance';
    case 'leaving':
      return 'Leave notice already served';
    case 'min_membership':
      return `Possible in ${secondsOf(sim.leaveWaitTicks(nationId))}s`;
  }
}

/** What leaving costs, shown beside the button before it is pressed. */
export const LEAVE_WARNING = `This cannot be undone. You stop sharing vision at once. For ${secondsOf(LEAVE_NOTICE)}s your allies may fire on you and you cannot fire back. No new alliance with them for ${secondsOf(REJOIN_COOLDOWN) / 60} min.`;

/** Starts every "Suggest to President" chat line: the President's chat strip finds suggestions by it. */
export const SUGGESTION_PREFIX = 'Suggestion: ';

function nameOf(sim: Simulation, id: PlayerId): string {
  return whoIs(named(sim.state.players), id);
}

function blocName(blocId: string | null): string | null {
  if (!blocId) return null;
  return BLOCS.find((b) => b.id === blocId)?.name ?? null;
}

/** One other nation in the Players drawer (display values only). */
export interface DiplomacyNationRow {
  id: PlayerId;
  name: string;
  countryName: string;
  relation: Relation;
  leavingInS: number | null;
  /** Starting alignment ("Eurasian Partnership"), or null. */
  blocName: string | null;
  defeated: boolean;
  /** Its alliance partners other than itself ("with B, C"), or null when solo. */
  partners: string[];
  /** The nation that answers for it (its alliance lead), when not itself. */
  viaLead: string | null;
  /** Seconds left on a live proposal from it (its lead) to the local nation, or null. */
  proposalInS: number | null;
  /** Seconds left on the local nation's live proposal to it (its lead), or null. */
  proposalOutS: number | null;
  /** The nation id a RESPOND must name (the proposer), when proposalInS is set. */
  respondTo: PlayerId | null;
  /** A live proposal between the local alliance's lead and it that the local nation may veto. */
  vetoable: boolean;
  /** Seconds left on that vetoable proposal. */
  negotiationS: number | null;
  /** PROPOSE would be accepted by the sim now. */
  canPropose: boolean;
  /** Why not (shown on the disabled Propose button), or null. */
  reason: string | null;
  /** An AI President answers for it: how it treats an offer from the local nation (backlog M4.4), else null. */
  aiStance: string | null;
  /** The nation that answers for it is an AI whose fixed policy declines the local nation. */
  aiRefuses: boolean;
}

/** Something another nation waits on us for: an offer to answer, or our lead's talks we may veto. */
export interface PendingOffer {
  kind: 'offer' | 'talks';
  /** The proposer, or the outsider our lead is talking to. */
  nationId: PlayerId;
  countryName: string;
  secondsLeft: number;
}

/**
 * Every offer waiting on the local nation, once each. A grouped proposer's offer shows on the row of
 * every member of its alliance, so only the row of the nation that made it counts.
 */
export function pendingOffers(nations: readonly DiplomacyNationRow[]): PendingOffer[] {
  const out: PendingOffer[] = [];
  for (const n of nations) {
    const base = { nationId: n.id, countryName: nationCalled(nations, n.id) };
    if (n.proposalInS !== null && n.respondTo === n.id) out.push({ kind: 'offer', ...base, secondsLeft: n.proposalInS });
    else if (n.vetoable && n.proposalOutS === null && n.negotiationS !== null) out.push({ kind: 'talks', ...base, secondsLeft: n.negotiationS });
  }
  return out;
}

/** An alliance breaking up now: who may fire on whom, for as long as the notice runs. */
export interface BreakNotice {
  id: string;
  title: string;
  detail: string;
  secondsLeft: number;
}

export function breakNotices(
  ownLeavingInS: number | null,
  players: readonly { id: PlayerId; name: string; countryName: string; relation: Relation; leavingInS: number | null; defeated: boolean }[],
): BreakNotice[] {
  if (ownLeavingInS !== null)
    return [{ id: 'self', title: 'You are leaving your alliance', detail: 'Your allies may fire on you. You cannot fire back yet.', secondsLeft: ownLeavingInS }];
  return players
    .filter((p) => p.relation === 'leaving' && p.leavingInS !== null && !p.defeated)
    .map((p) => ({ id: p.id, title: `${nationCalled(players, p.id)} is leaving your alliance`, detail: 'You may fire on it now. It cannot fire back yet.', secondsLeft: p.leavingInS! }));
}

/** Row hint for an AI nation's fixed proposal policy, seen from the local nation. */
export function aiStanceText(stance: AIDiplomacyStance, blocLabel: string | null): string {
  switch (stance) {
    case 'accepts_bloc':
      return blocLabel ? `AI · welcomes ${blocLabel} members` : 'AI · welcomes its bloc mates';
    case 'declines_outsiders':
      return blocLabel ? `AI · declines nations outside the ${blocLabel}` : 'AI · declines nations outside its bloc';
    case 'accepts_strongest':
      return 'AI · non-aligned: accepts the strongest offer';
  }
}

/** True when an AI seat holds President for the nation (it answers proposals), or the caller says so. */
function isAINation(sim: Simulation, p: { id: PlayerId; index: number }, aiNationIds?: ReadonlySet<PlayerId>): boolean {
  if (aiNationIds?.has(p.id)) return true;
  return sim.state.seats.some((s) => s.nationIndex === p.index && s.active && s.kind === 'ai' && (s.roles & ROLE_PRESIDENT) !== 0);
}

/**
 * Players drawer rows: every nation other than the local one, in nation (slot) order. `aiNationIds`
 * names AI nations that have no declared AI seat (skirmish bots play through implicit seats).
 */
export function nationRows(sim: Simulation, localNationId: PlayerId, aiNationIds?: ReadonlySet<PlayerId>): DiplomacyNationRow[] {
  const vetoable = new Set(sim.vetoableWith(localNationId));
  const myLead = sim.allianceLeadId(localNationId);
  const rows: DiplomacyNationRow[] = [];
  for (const p of sim.state.players) {
    if (p.id === localNationId) continue;
    const lead = sim.allianceLeadId(p.id) ?? p.id;
    const members = sim.allianceMembers(p.id).filter((id) => id !== p.id);
    const inTicks = myLead === localNationId ? sim.proposalTicksLeft(lead, localNationId) : 0;
    const outTicks = sim.proposalTicksLeft(localNationId, lead);
    const veto = vetoable.has(p.id);
    const negTicks = veto && myLead ? Math.max(sim.proposalTicksLeft(myLead, p.id), sim.proposalTicksLeft(p.id, myLead)) : 0;
    const block = sim.proposalBlock(localNationId, p.id);
    const leadPlayer = sim.findPlayer(lead);
    const aiRefuses = !!leadPlayer && isAINation(sim, leadPlayer, aiNationIds) && aiDiplomacyStance(sim, lead, localNationId) === 'declines_outsiders';
    const stance = isAINation(sim, p, aiNationIds) ? aiDiplomacyStance(sim, p.id, localNationId) : null;
    rows.push({
      id: p.id,
      name: p.name,
      countryName: p.techTree.country.name,
      relation: relationOf(sim, localNationId, p.id),
      leavingInS: leavingSecondsLeft(sim, localNationId, p.id),
      blocName: blocName(p.blocId),
      defeated: p.defeated,
      partners: members.map((id) => nameOf(sim, id)),
      viaLead: lead !== p.id ? nameOf(sim, lead) : null,
      proposalInS: inTicks > 0 ? secondsOf(inTicks) : null,
      proposalOutS: outTicks > 0 ? secondsOf(outTicks) : null,
      respondTo: inTicks > 0 ? lead : null,
      vetoable: veto,
      negotiationS: negTicks > 0 ? secondsOf(negTicks) : null,
      canPropose: block === null,
      reason: block === null ? null : proposeReason(sim, localNationId, p.id, block),
      aiStance: stance ? aiStanceText(stance, blocName(p.blocId)) : null,
      aiRefuses,
    });
  }
  return rows;
}

// ---------------------------------------------------------------------------------------------
// Toasts: per-tick snapshot diff
// ---------------------------------------------------------------------------------------------

interface NationSnap {
  id: PlayerId;
  name: string;
  allianceId: number;
  leaveAtTick: number;
  defeated: boolean;
}

interface SeatSnap {
  id: PlayerId;
  name: string;
  nationIndex: number;
  roles: RoleMask;
  active: boolean;
}

export interface DiplomacySnapshot {
  tick: number;
  nations: NationSnap[];
  /** Copy of proposalExpiry ([from * n + to]). */
  expiry: Int32Array;
  seats: SeatSnap[];
  /** Largest alliance the match allows (0 = no diplomacy). */
  maxAllianceSize: number;
}

export function takeDiplomacySnapshot(sim: Simulation): DiplomacySnapshot {
  const st = sim.state;
  return {
    tick: st.tick,
    nations: st.players.map((p) => ({ id: p.id, name: nameOf(sim, p.id), allianceId: p.allianceId, leaveAtTick: p.leaveAtTick, defeated: p.defeated })),
    expiry: Int32Array.from(st.proposalExpiry),
    seats: st.seats.map((s) => ({ id: s.id, name: s.name, nationIndex: s.nationIndex, roles: s.roles, active: s.active })),
    maxAllianceSize: st.maxAllianceSize,
  };
}

export type DiplomacyEventKind =
  | 'proposal_in'
  | 'proposal_out'
  | 'proposal_group'
  | 'formed'
  | 'others_allied'
  | 'declined'
  | 'vetoed'
  | 'withdrawn'
  | 'expired'
  | 'lapsed'
  | 'leave_notice'
  | 'left'
  | 'role_gained'
  | 'role_lost'
  | 'role_moved'
  | 'seat_left';

export interface DiplomacyEvent {
  kind: DiplomacyEventKind;
  /** Toast key: a newer toast with the same key replaces the older one. */
  key: string;
  title: string;
  body?: string;
  tone: 'ok' | 'info' | 'warning' | 'error';
  /** The other nation concerned (proposer for proposal_in, target for proposal_group, ...). */
  nationId?: PlayerId;
  /**
   * Proposals: seconds until the offer lapses (its toast stays up that long, or until answered). Game
   * seconds from diplomacyEvents; the controller emits them as wall seconds (skirmish speed).
   */
  expiresInS?: number;
  /** A paused skirmish or a stalled online match: the offer's clock is stopped, so its toast stays up without counting down. */
  frozen?: boolean;
  /** Re-sent for an open offer (pause / resume / speed / stall): a toast the player closed stays closed. */
  reemit?: boolean;
  /** Toast keys this event settles (a proposal answered by forming the alliance). */
  clears?: string[];
}

function titlesOf(mask: RoleMask): string {
  return ROLE_ORDER.filter((b) => (mask & b) !== 0)
    .map((b) => ROLE_TITLES[b])
    .join(', ');
}

/** Lead index of nation `i`'s group in a snapshot: lowest-index non-defeated member, else the group id. */
function leadIdx(s: DiplomacySnapshot, i: number): number {
  const g = s.nations[i].allianceId;
  const alive = s.nations.findIndex((q) => q.allianceId === g && !q.defeated);
  return alive >= 0 ? alive : g;
}

/**
 * Whether the local nation `L` can still form or grow an alliance with anyone: some other living
 * nation outside its alliance whose alliance and ours together fit the cap (playtest 7: with two
 * humans and one AI, the guest was told to 'see who you can still approach' when nobody was left).
 */
function canStillApproach(s: DiplomacySnapshot, L: number): boolean {
  const size = (i: number) => s.nations.filter((q) => !q.defeated && q.allianceId === s.nations[i].allianceId).length;
  const mine = size(L);
  return s.nations.some(
    (q, x) => x !== L && !q.defeated && q.allianceId !== s.nations[L].allianceId && mine + size(x) <= s.maxAllianceSize,
  );
}

/** The closing line of an 'alliance formed elsewhere' notice, as seen from `L`. */
function approachLine(s: DiplomacySnapshot, L: number): string {
  return canStillApproach(s, L) ? 'Open Players to see who you can still approach.' : 'No nation is left to ally with: dig in and fight on alone.';
}

/**
 * Plain reason a proposal between the local nation `L` and `other` vanished without an answer
 * (playtest 5: "Conditions changed…" left the player guessing). The usual case: `other` allied with
 * a third nation that tick, filling its alliance.
 */
function lapsedReason(prev: DiplomacySnapshot, next: DiplomacySnapshot, other: number, L: number): string {
  const nm = (i: number) => next.nations[i].name;
  const together = (s: DiplomacySnapshot, a: number, b: number) => s.nations[a].allianceId === s.nations[b].allianceId;
  if (next.nations[other].defeated) return `${nm(other)} has fallen.`;
  // Our own side took in someone else that tick (often the player's own accept): say so, rather than
  // a vague "conditions changed" that leaves the player guessing it was their click (playtest 6).
  for (let x = 0; x < next.nations.length; x++) {
    if (x === other || x === L || together(prev, x, L) || !together(next, x, L)) continue;
    const size = next.nations.filter((q, i) => !q.defeated && together(next, i, L)).length;
    const max = next.maxAllianceSize;
    return max > 0 && size >= max
      ? `You allied with ${nm(x)}, so your alliance is now full (${size} of ${max} nations).`
      : `You allied with ${nm(x)}; adding ${nm(other)} would pass the limit of ${max} nations per alliance.`;
  }
  for (let x = 0; x < next.nations.length; x++) {
    if (x === other || x === L || together(next, x, L)) continue;
    if (!together(prev, x, other) && together(next, x, other)) {
      const size = next.nations.filter((q, i) => !q.defeated && together(next, i, other)).length;
      const cap = next.maxAllianceSize > 0 && size >= next.maxAllianceSize ? `; alliances hold at most ${next.maxAllianceSize} nations` : '';
      return `${nm(other)} allied with ${nm(x)}${cap}. ${approachLine(next, L)}`;
    }
  }
  if (next.nations[other].leaveAtTick >= 0 && prev.nations[other].leaveAtTick < 0) return `${nm(other)} is leaving its alliance.`;
  if (next.nations[L].leaveAtTick >= 0 && prev.nations[L].leaveAtTick < 0) return 'Your nation is leaving its alliance.';
  return 'Conditions changed: a nation fell, left or an alliance filled up.';
}

/**
 * Toast events for one simulated tick, seen from `localNationId` / `localSeatId`. `prev` is the
 * snapshot before the tick, `next` after it, `commands` the commands the tick ran.
 */
export function diplomacyEvents(
  prev: DiplomacySnapshot,
  next: DiplomacySnapshot,
  commands: readonly GameCommand[],
  localNationId: PlayerId,
  localSeatId: PlayerId,
): DiplomacyEvent[] {
  const out: DiplomacyEvent[] = [];
  const n = next.nations.length;
  const L = next.nations.findIndex((p) => p.id === localNationId);
  if (L < 0 || prev.nations.length !== n) return out;
  const name = (i: number) => next.nations[i].name;
  const allied = (s: DiplomacySnapshot, a: number, b: number) => s.nations[a].allianceId === s.nations[b].allianceId;
  const nationOfSeat = (seatId: PlayerId): number => {
    const seat = next.seats.find((s) => s.id === seatId);
    return seat ? seat.nationIndex : next.nations.findIndex((p) => p.id === seatId);
  };
  const idx = (id: unknown) => (typeof id === 'string' ? next.nations.findIndex((p) => p.id === id) : -1);
  // 0 = no proposal (cleared slots are 0; before the first tick the sim's tick is below 0).
  const live = (s: DiplomacySnapshot, k: number) => s.expiry[k] > 0 && s.expiry[k] > s.tick;

  // --- Alliances formed (one toast for every nation that joined us, or that we joined) ---
  const joined: number[] = [];
  for (let x = 0; x < n; x++) if (x !== L && !allied(prev, x, L) && allied(next, x, L)) joined.push(x);
  /** Proposal toasts settled by an alliance forming this tick (their Accept / Decline is stale). */
  const settled: string[] = [];
  if (joined.length) {
    out.push({
      kind: 'formed',
      key: 'dip-formed',
      title: `Alliance formed with ${joined.map(name).join(', ')}`,
      body: 'Shared vision; allied units hold fire on each other.',
      tone: 'ok',
      nationId: next.nations[joined[0]].id,
    });
  }

  // --- Alliances formed between other nations (playtest 6: a remote player was left alone against
  // two nations with no word; the alliance cap then blocked it too). One line per alliance that grew.
  const grown = new Map<number, number[]>();
  for (let x = 0; x < n; x++) {
    if (x === L || allied(next, x, L) || next.nations[x].defeated) continue;
    for (let y = 0; y < n; y++) {
      if (y === x || y === L || next.nations[y].defeated) continue;
      if (!allied(prev, x, y) && allied(next, x, y)) {
        const g = next.nations[x].allianceId;
        const list = grown.get(g) ?? [];
        if (!list.includes(x)) list.push(x);
        grown.set(g, list);
        break;
      }
    }
  }
  for (const [g] of grown) {
    const members: number[] = [];
    for (let x = 0; x < n; x++) if (!next.nations[x].defeated && next.nations[x].allianceId === g) members.push(x);
    if (members.length < 2) continue;
    const names = members.map(name);
    const list = names.length === 2 ? `${names[0]} and ${names[1]}` : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
    out.push({
      kind: 'others_allied',
      key: `dip-others-${next.nations[members[0]].id}`,
      title: `${list} formed an alliance`,
      body: `They share vision and fight side by side. ${approachLine(next, L)}`,
      tone: 'warning',
      nationId: next.nations[members[0]].id,
    });
  }

  // --- Proposals involving the local nation or its alliance lead ---
  const inMyGroup = (s: DiplomacySnapshot, i: number) => allied(s, i, L);
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) {
      if (i === j) continue;
      const k = i * n + j;
      const was = live(prev, k);
      const is = live(next, k);
      if (was === is) continue;
      const s = is ? next : prev;
      const mine = i === L || j === L;
      // A proposal between the local alliance's lead and an outsider (the local nation is a member).
      const group = !mine && inMyGroup(s, i) !== inMyGroup(s, j) && (leadIdx(s, L) === i || leadIdx(s, L) === j);
      if (!mine && !group) continue;
      const other = mine ? (i === L ? j : i) : inMyGroup(s, i) ? j : i;
      const otherId = next.nations[other].id;
      const secs = secondsOf(next.expiry[k] - next.tick);
      if (is) {
        if (i === L) out.push({ kind: 'proposal_out', key: `dip-p-${otherId}`, title: `Proposal sent to ${name(j)}`, body: 'It lapses unless answered.', tone: 'info', nationId: otherId, expiresInS: secs });
        else if (j === L) out.push({ kind: 'proposal_in', key: `dip-p-${otherId}`, title: `${name(i)} proposes an alliance`, body: 'Answer before it lapses.', tone: 'info', nationId: otherId, expiresInS: secs });
        else
          out.push({
            kind: 'proposal_group',
            key: `dip-p-${otherId}`,
            title: `${name(leadIdx(next, L))} is negotiating with ${name(other)}`,
            body: 'Any member may veto: nobody is pulled into an alliance against its will.',
            tone: 'info',
            nationId: otherId,
            expiresInS: secs,
          });
        continue;
      }
      // Gone by forming the alliance: the "Alliance formed" toast settles the proposal's toast.
      if (allied(next, i, j)) {
        settled.push(`dip-p-${otherId}`);
        continue;
      }
      // Gone without forming an alliance: find the cause in this tick's commands.
      let ev: DiplomacyEvent | null = null;
      for (const c of commands) {
        const by = nationOfSeat(c.playerId);
        if (c.type === 'RESPOND_ALLIANCE' && c.accept === false && by === j && idx(c.from) === i) {
          ev =
            j === L
              ? { kind: 'declined', key: `dip-p-${otherId}`, title: `You declined ${name(i)}`, body: 'Neither side may propose again for 60s.', tone: 'info', nationId: otherId }
              : { kind: 'declined', key: `dip-p-${otherId}`, title: `${name(j)} declined ${i === L ? 'your proposal' : `${name(i)}'s proposal`}`, body: 'Cooldown: 60s.', tone: 'warning', nationId: otherId };
          break;
        }
        if (c.type === 'CANCEL_PROPOSAL' && by === i) {
          ev =
            i === L
              ? { kind: 'withdrawn', key: `dip-p-${otherId}`, title: `Proposal to ${name(j)} withdrawn`, tone: 'info', nationId: otherId }
              : { kind: 'withdrawn', key: `dip-p-${otherId}`, title: `${name(i)} withdrew its proposal`, tone: 'info', nationId: otherId };
          break;
        }
        if (c.type === 'VETO_PROPOSAL' && by >= 0 && (allied(prev, by, i) || allied(prev, by, j))) {
          ev = {
            kind: 'vetoed',
            key: `dip-p-${otherId}`,
            title: by === L ? `You vetoed the alliance with ${name(other)}` : by === other ? `${name(by)} vetoed the alliance` : `${name(by)} vetoed the alliance with ${name(other)}`,
            body: 'Cooldown: 60s.',
            tone: 'warning',
            nationId: otherId,
          };
          break;
        }
      }
      if (!ev) {
        ev =
          next.tick >= prev.expiry[k]
            ? { kind: 'expired', key: `dip-p-${otherId}`, title: `Proposal ${i === L ? 'to' : 'from'} ${name(other)} expired`, tone: 'info', nationId: otherId }
            : {
                kind: 'lapsed',
                key: `dip-p-${otherId}`,
                title: `Proposal with ${name(other)} lapsed`,
                body: lapsedReason(prev, next, other, L),
                tone: 'info',
                nationId: otherId,
              };
      }
      out.push(ev);
    }
  }

  if (settled.length) {
    const formed = out.find((e) => e.kind === 'formed');
    if (formed) formed.clears = settled;
  }

  // --- Leave notices and departures ---
  for (let x = 0; x < n; x++) {
    const a = prev.nations[x];
    const b = next.nations[x];
    if (a.leaveAtTick < 0 && b.leaveAtTick >= 0 && allied(next, x, L)) {
      const secs = secondsOf(b.leaveAtTick - next.tick);
      out.push(
        x === L
          ? {
              kind: 'leave_notice',
              key: 'dip-leave-self',
              title: 'Leave notice served',
              body: `You leave the alliance in ${secs}s. Your allies may fire on you now; you may not fire on them until then.`,
              tone: 'warning',
            }
          : {
              kind: 'leave_notice',
              key: `dip-leave-${b.id}`,
              title: `${b.name} is leaving the alliance`,
              body: `${secs}s notice. You may fire on them now; they may not fire on you until it ends.`,
              tone: 'warning',
              nationId: b.id,
            },
      );
    }
  }
  const gone: number[] = [];
  for (let x = 0; x < n; x++) if (x !== L && allied(prev, x, L) && !allied(next, x, L)) gone.push(x);
  if (gone.length) {
    const selfLeft = prev.nations[L].leaveAtTick >= 0 && next.nations[L].leaveAtTick < 0;
    if (selfLeft) out.push({ kind: 'left', key: 'dip-leave-self', title: 'You left the alliance', body: `No new alliance with your former partners for ${secondsOf(REJOIN_COOLDOWN)}s; you may approach any other nation now.`, tone: 'warning' });
    else
      for (const x of gone)
        out.push({
          kind: 'left',
          key: `dip-leave-${next.nations[x].id}`,
          title: `${name(x)} has left the alliance`,
          body: next.nations[x].defeated ? 'Its command was abandoned.' : 'It is now hostile.',
          tone: 'warning',
          nationId: next.nations[x].id,
        });
  }

  // --- Seats and roles of the local nation ---
  const prevSeat = new Map(prev.seats.map((s) => [s.id, s]));
  const local = next.seats.find((s) => s.id === localSeatId);
  if (!local) return out;
  const nation = local.nationIndex;
  const holderOf = (bit: RoleMask) => next.seats.find((s) => s.nationIndex === nation && (s.roles & bit) !== 0);
  const inherited = new Set<PlayerId>();
  for (const s of next.seats) {
    const p = prevSeat.get(s.id);
    if (!p || s.nationIndex !== nation || s.id === localSeatId || !p.active || s.active) continue;
    const heirs = ROLE_ORDER.filter((b) => (p.roles & b) !== 0)
      .map((b) => holderOf(b))
      .filter((h): h is SeatSnap => !!h && h.id !== s.id);
    for (const h of heirs) inherited.add(h.id);
    const heir = heirs[0];
    out.push({
      kind: 'seat_left',
      key: `dip-seat-${s.id}`,
      title: `${s.name} left the battle`,
      body: p.roles === 0 ? undefined : heir ? `${titlesOf(p.roles)} passed to ${heir.id === localSeatId ? 'you' : heir.name}.` : `${titlesOf(p.roles)} is vacant.`,
      tone: 'warning',
    });
  }
  const before = prevSeat.get(localSeatId);
  if (before) {
    const gained = local.roles & ~before.roles;
    const lost = before.roles & ~local.roles;
    if (gained) {
      let how = '';
      for (const c of commands) {
        const issuer = next.seats.find((s) => s.id === c.playerId);
        if (c.type === 'ASSIGN_ROLE' && c.seat === localSeatId && issuer) how = `Assigned by ${issuer.name}.`;
        else if (c.type === 'CLAIM_VACANT_ROLE' && c.playerId === localSeatId) how = 'Claimed: the post was vacant.';
      }
      if (!how && inherited.has(localSeatId)) how = 'Inherited from a departed seat.';
      out.push({ kind: 'role_gained', key: 'dip-role-self', title: `You are now ${titlesOf(gained)}`, body: how || undefined, tone: 'ok' });
    }
    if (lost) {
      for (const bit of ROLE_ORDER) {
        if ((lost & bit) === 0) continue;
        const h = holderOf(bit);
        out.push({
          kind: 'role_lost',
          key: `dip-role-lost-${bit}`,
          title: `${ROLE_TITLES[bit]} passed to ${h ? h.name : 'nobody'}`,
          body: local.roles === 0 ? 'You now observe your nation.' : `Your post: ${titlesOf(local.roles)}.`,
          tone: 'info',
        });
      }
    }
    // Moves between other seats (a President reassigning, a claim by a teammate).
    for (const s of next.seats) {
      const p = prevSeat.get(s.id);
      if (!p || s.nationIndex !== nation || s.id === localSeatId || inherited.has(s.id)) continue;
      const g = s.roles & ~p.roles & ~lost;
      if (g) out.push({ kind: 'role_moved', key: `dip-role-${s.id}`, title: `${s.name} is now ${titlesOf(g)}`, tone: 'info' });
    }
  }
  return out;
}
