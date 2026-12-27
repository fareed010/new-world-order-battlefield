/**
 * Players drawer, toasts and TeammateList checks (backlog M3.4), run by `npm run test:relay`. Pure: a
 * real Simulation stepped tick by tick, with the controller's per-tick pipeline (snapshot -> diff ->
 * toast events, spend entries) run for several local viewers at once.
 *
 * Acceptance ("a scripted flow in skirmish against the AI policy shows the matching toasts"):
 * 1. Skirmish-shaped match (one human nation, two AI nations, 'open' diplomacy). The AI side answers
 *    with a scripted, RNG-free policy (decline the first proposal, accept the next one). Every step
 *    of the flow (propose, decline, cooldown, accept, cap, early leave, leave notice, leave,
 *    expiry, withdraw) shows the expected toast to each side, and the panel rows show the matching
 *    buttons and disabled reasons.
 * 2. Five nations in blocs with a two-seat nation: a member's veto, "Held by" for a non-President,
 *    ASSIGN_ROLE / SEAT_LEFT / CLAIM_VACANT_ROLE toasts, TeammateList assign options, the spend log
 *    and the queue owner list.
 * 3. The read-only queries agree with the sim: proposalBlock(a, b) === null exactly when a
 *    PROPOSE_ALLIANCE stepped through the sim creates (or accepts) a proposal.
 * 4. Legacy free-for-all (no diplomacy config): no events at all over a quiet run.
 */
import { LEAVE_NOTICE, MIN_MEMBERSHIP, PROPOSAL_TTL, DECLINE_COOLDOWN, Simulation, type LocalCommand } from '@/engine';
import { CANCEL_COOLDOWN } from '@/engine/constants';
import { RELAY_SEAT_ID, compareCommands, type GameCommand, type MatchConfig, type MatchSeat } from '@/shared/types';
import { ROLE_MILITARY, ROLE_MINING, ROLE_PREMIER, ROLE_PRESIDENT, VACANT_ROLE_IDLE } from '@/shared/roles';
import { breakNotices, diplomacyEvents, nationRows, pendingOffers, takeDiplomacySnapshot, type DiplomacyEvent, type DiplomacySnapshot } from '../diplomacy';
import { claimableRoles, spendEntries, teammateRows, type SpendEntry } from '../staff';
import { gateCommand } from '../roleGate';
import { diplomacyToastMs } from '../../useDiplomacyToasts';
import { SUBTILES_PER_TILE } from '@/config/units';

let failures = 0;
let passed = 0;
function check(cond: unknown, msg: string) {
  if (cond) passed++;
  else {
    failures++;
    console.error(`  FAIL ${msg}`);
  }
}

interface Viewer {
  nation: string;
  seat: string;
  prev: DiplomacySnapshot;
  events: DiplomacyEvent[];
  spend: SpendEntry[];
}

function harness(config: MatchConfig, viewers: [nation: string, seat: string][]) {
  const sim = new Simulation(config);
  const seqs = new Map<string, number>();
  const views: Viewer[] = viewers.map(([nation, seat]) => ({ nation, seat, prev: takeDiplomacySnapshot(sim), events: [], spend: [] }));
  const step = (list: [string, LocalCommand | GameCommand][] = []) => {
    const tick = sim.tick + 1;
    const cmds = list.map(([sender, body]) => {
      const seq = seqs.get(sender) ?? 0;
      seqs.set(sender, seq + 1);
      return { ...body, playerId: sender, tick, seq } as unknown as GameCommand;
    });
    cmds.sort(compareCommands);
    sim.step(cmds);
    for (const v of views) {
      const next = takeDiplomacySnapshot(sim);
      v.events.push(...diplomacyEvents(v.prev, next, cmds, v.nation, v.seat));
      v.spend.push(...spendEntries(sim, cmds, v.nation, v.spend.length + 1));
      v.prev = next;
    }
  };
  const idle = (n: number) => {
    for (let i = 0; i < n; i++) step();
  };
  /** Events since the last call (and clear). */
  const drain = (v: Viewer) => v.events.splice(0, v.events.length);
  return { sim, step, idle, views, drain };
}

const has = (evs: DiplomacyEvent[], kind: DiplomacyEvent['kind'], title: string) => evs.some((e) => e.kind === kind && e.title === title);
const show = (evs: DiplomacyEvent[]) => evs.map((e) => `${e.kind}:${e.title}`).join(' | ') || '(none)';

// --- 1. Skirmish against the AI policy ------------------------------------------------------------
{
  const [H, B, C] = ['n-h', 'n-b', 'n-c'];
  const config: MatchConfig = {
    matchId: 'DIPLO',
    matchSeed: 9001,
    tickRateHz: 20,
    inputDelayTicks: 3,
    mapId: 'random',
    diplomacy: 'open',
    players: [
      { id: H, name: 'Commander', slot: 0, countryId: 'usa' },
      { id: B, name: 'Bravo AI', slot: 1, countryId: 'china', control: 'ai' },
      { id: C, name: 'Charlie AI', slot: 2, countryId: 'germany', control: 'ai' },
    ],
  };
  const { sim, step, idle, views, drain } = harness(config, [
    [H, H],
    [B, B],
    [C, C],
  ]);
  const [vh, vb, vc] = views;
  /** Scripted AI policy (no RNG): each AI declines its first proposal and accepts every later one. */
  const answered = new Set<string>();
  const aiPolicy = (): [string, LocalCommand][] => {
    const out: [string, LocalCommand][] = [];
    for (const ai of [B, C]) {
      for (const row of nationRows(sim, ai)) {
        if (row.proposalInS === null || row.respondTo === null) continue;
        const accept = answered.has(ai);
        answered.add(ai);
        out.push([ai, { type: 'RESPOND_ALLIANCE', from: row.respondTo, accept }]);
      }
    }
    return out;
  };
  const row = (from: string, id: string) => nationRows(sim, from).find((r) => r.id === id)!;
  idle(5);

  check(row(H, B).canPropose && row(H, B).reason === null, 'H may propose to B at start');
  check(sim.leaveBlock(H) === 'solo', 'leave blocked: solo');

  // Propose to B -> toasts on both sides, rows show pending / incoming.
  step([[H, { type: 'PROPOSE_ALLIANCE', to: B }]]);
  let eh = drain(vh);
  let eb = drain(vb);
  check(has(eh, 'proposal_out', 'Proposal sent to Bravo AI'), `H sees proposal sent: ${show(eh)}`);
  check(has(eb, 'proposal_in', 'Commander proposes an alliance'), `B sees incoming proposal: ${show(eb)}`);
  // The answerable toast lasts as long as the offer, not the 8 s default (playtest 3).
  const inc = eb.find((e) => e.kind === 'proposal_in');
  check(inc?.expiresInS === PROPOSAL_TTL / 20, `incoming proposal carries its lifetime: ${inc?.expiresInS}`);
  check(diplomacyToastMs(inc?.expiresInS ?? 0) === (PROPOSAL_TTL / 20) * 1000, 'proposal toast stays up for the whole offer');
  // Playtest 4 batch 3: the toast counts down live (endsAt), so its body names no frozen number.
  check(!/\d/.test(inc?.body ?? '') && !/\d/.test(eh.find((e) => e.kind === 'proposal_out')?.body ?? ''), `proposal bodies carry no frozen seconds: ${show(eb)}`);
  check(row(H, B).proposalOutS === PROPOSAL_TTL / 20, `H row: pending ${row(H, B).proposalOutS}s`);
  check(row(B, H).proposalInS === PROPOSAL_TTL / 20 && row(B, H).respondTo === H, 'B row: incoming from H');
  check(row(H, B).reason === 'Proposal pending', `H row reason pending: ${row(H, B).reason}`);

  check(pendingOffers(nationRows(sim, B)).length === 1 && pendingOffers(nationRows(sim, B))[0].nationId === H, 'B has one offer pinned, from H');
  check(pendingOffers(nationRows(sim, H)).length === 0, 'an offer H sent is not pinned for H');

  // AI policy: B declines (its first).
  step(aiPolicy());
  eh = drain(vh);
  eb = drain(vb);
  check(has(eh, 'declined', 'Bravo AI declined your proposal'), `H sees decline: ${show(eh)}`);
  check(has(eb, 'declined', 'You declined Commander'), `B sees own decline: ${show(eb)}`);
  check(!row(H, B).canPropose && row(H, B).reason?.startsWith(`Cooldown: ${DECLINE_COOLDOWN / 20}s`) === true, `decline cooldown reason: ${row(H, B).reason}`);

  // Propose to C; C declines first, then H proposes again later... C's first answer is a decline too.
  // To show acceptance, answer C's first proposal from the policy, then accept a second one.
  step([[H, { type: 'PROPOSE_ALLIANCE', to: C }]]);
  drain(vh);
  check(has(drain(vc), 'proposal_in', 'Commander proposes an alliance'), 'C sees incoming');
  step(aiPolicy()); // C declines (first)
  check(has(drain(vh), 'declined', 'Charlie AI declined your proposal'), 'C declined first');
  idle(DECLINE_COOLDOWN);
  step([[H, { type: 'PROPOSE_ALLIANCE', to: C }]]);
  drain(vh);
  step(aiPolicy()); // C accepts
  eh = drain(vh);
  const ec = drain(vc);
  check(has(eh, 'formed', 'Alliance formed with Charlie AI'), `H sees alliance formed: ${show(eh)}`);
  check(ec.find((e) => e.kind === 'formed')?.clears?.includes(`dip-p-${H}`) === true, `C's "formed" clears the proposal toast: ${show(ec)}`);
  check(has(ec, 'formed', 'Alliance formed with Commander'), `C sees alliance formed: ${show(ec)}`);
  // Playtest 6: the third nation hears about it (it now faces both, and the cap blocks it).
  const ebOthers = drain(vb);
  check(has(ebOthers, 'others_allied', 'Commander and Charlie AI formed an alliance'), `B sees H and C allying: ${show(ebOthers)}`);
  check(!eh.some((e) => e.kind === 'others_allied') && !ec.some((e) => e.kind === 'others_allied'), 'the members get no third-party line');
  check(row(H, C).relation === 'ally', 'C is an ally');
  check(row(H, B).reason === `Alliance full: at most ${sim.state.maxAllianceSize} nations per alliance`, `cap reason: ${row(H, B).reason}`);

  // Too early to leave.
  check(sim.leaveBlock(C) === 'min_membership', 'C may not leave yet');
  idle(MIN_MEMBERSHIP);
  check(sim.leaveBlock(C) === null, 'C may leave after MIN_MEMBERSHIP');
  step([[C, { type: 'LEAVE_ALLIANCE' }]]);
  eh = drain(vh);
  check(has(eh, 'leave_notice', 'Charlie AI is leaving the alliance'), `H sees leave notice: ${show(eh)}`);
  check(has(drain(vc), 'leave_notice', 'Leave notice served'), 'C sees its own notice');
  check(row(H, C).relation === 'leaving' && row(H, C).leavingInS === LEAVE_NOTICE / 20, `leaving row ${row(H, C).leavingInS}`);
  const players = (me: string) => nationRows(sim, me);
  const seen = breakNotices(null, players(H));
  check(seen.length === 1 && seen[0].id === C && seen[0].secondsLeft === LEAVE_NOTICE / 20 && /may fire/.test(seen[0].detail), `H is told C is leaving: ${JSON.stringify(seen)}`);
  const own = breakNotices(LEAVE_NOTICE / 20, players(C));
  check(own.length === 1 && own[0].id === 'self' && /cannot fire back/.test(own[0].detail), 'C gets one notice about itself, not one per ally');
  idle(LEAVE_NOTICE);
  check(breakNotices(null, players(H)).length === 0, 'the notice goes when the alliance has split');
  eh = drain(vh);
  check(has(eh, 'left', 'Charlie AI has left the alliance'), `H sees departure: ${show(eh)}`);
  check(has(drain(vc), 'left', 'You left the alliance'), 'C sees its own departure');
  // Polish loop 66: the rejoin cooldown holds only between the leaver and its former partners.
  check(row(C, H).reason?.startsWith('Cooldown: 180s') === true && /recent leave/.test(row(C, H).reason ?? ''), `rejoin cooldown reason: ${row(C, H).reason}`);
  check(!/cooldown/i.test(row(C, B).reason ?? ''), `the leaver may approach a nation it was never allied with (${row(C, B).reason})`);

  // Expiry and withdraw (pair cooldown with B is long over).
  step([[H, { type: 'PROPOSE_ALLIANCE', to: B }]]);
  drain(vh);
  drain(vb);
  idle(PROPOSAL_TTL);
  check(has(drain(vh), 'expired', 'Proposal to Bravo AI expired'), 'H sees expiry');
  check(has(drain(vb), 'expired', 'Proposal from Commander expired'), 'B sees expiry');
  step([[H, { type: 'PROPOSE_ALLIANCE', to: B }]]);
  drain(vh);
  drain(vb);
  step([[H, { type: 'CANCEL_PROPOSAL', to: B }]]);
  check(has(drain(vh), 'withdrawn', 'Proposal to Bravo AI withdrawn'), 'H sees withdraw');
  check(has(drain(vb), 'withdrawn', 'Commander withdrew its proposal'), 'B sees withdraw');
}

// --- 2. Blocs, veto, roles, staff -----------------------------------------------------------------
{
  const [A, B, C, D, E] = ['n-a', 'n-b', 'n-c', 'n-d', 'n-e'];
  const seats: MatchSeat[] = [
    { id: 'a1', name: 'Ana', nationId: A, roles: ROLE_PRESIDENT | ROLE_MILITARY, order: 0, kind: 'human' },
    { id: 'a2', name: 'Ben', nationId: A, roles: ROLE_PREMIER | ROLE_MINING, order: 1, kind: 'human' },
  ];
  const config: MatchConfig = {
    matchId: 'BLOCS5',
    matchSeed: 31337,
    tickRateHz: 20,
    inputDelayTicks: 3,
    mapId: 'random',
    diplomacy: 'blocs',
    players: [
      { id: A, name: 'Alpha', slot: 0, countryId: 'usa', blocId: 'x' },
      { id: B, name: 'Bravo', slot: 1, countryId: 'united_kingdom', blocId: 'x' },
      { id: C, name: 'Charlie', slot: 2, countryId: 'china', blocId: 'y' },
      { id: D, name: 'Delta', slot: 3, countryId: 'russia', blocId: 'y' },
      { id: E, name: 'Echo', slot: 4, countryId: 'brazil' },
    ],
    seats,
  };
  const { sim, step, idle, views, drain } = harness(config, [
    [A, 'a1'],
    [A, 'a2'],
    [B, B],
  ]);
  const [va1, va2, vb] = views;
  idle(3);
  check(drain(va1).length === 0 && drain(vb).length === 0, 'starting blocs raise no toasts');

  // Non-President: "Held by Ana (President)" and the panel rows keep their reasons.
  const propose: LocalCommand = { type: 'PROPOSE_ALLIANCE', to: E };
  check(gateCommand(sim, 'a2', A, propose) === 'Held by Ana (President)', `premier refused: ${gateCommand(sim, 'a2', A, propose)}`);
  check(gateCommand(sim, 'a1', A, propose) === null, 'president may propose');
  check(nationRows(sim, B).find((r) => r.id === E)?.reason === 'Alpha speaks for your alliance', 'non-lead member reason');

  // Alpha (lead) proposes to Echo: Bravo sees the negotiation and vetoes it.
  step([['a1', propose]]);
  check(has(drain(va1), 'proposal_out', 'Proposal sent to Echo'), 'lead sees proposal sent');
  check(has(drain(va2), 'proposal_out', 'Proposal sent to Echo'), 'co-seat sees proposal sent');
  check(has(drain(vb), 'proposal_group', 'Alpha is negotiating with Echo'), 'member sees negotiation');
  check(nationRows(sim, B).find((r) => r.id === E)?.vetoable === true, 'member may veto');
  check(pendingOffers(nationRows(sim, B)).map((o) => `${o.kind}:${o.nationId}`).join() === `talks:${E}`, 'the talks are pinned for the member');
  check(pendingOffers(nationRows(sim, A)).length === 0, "the lead's own offer is not pinned for the lead");
  const ais = new Set([C, E]);
  check(nationRows(sim, A, ais).filter((r) => r.aiRefuses).map((r) => r.id).join() === `${C},${D}`, 'the AI of the other bloc refuses, for its whole alliance; a non-aligned AI does not');
  // A grouped nation's offer shows on every row of its alliance but is one offer.
  step([['a1', { type: 'CANCEL_PROPOSAL', to: E }]]);
  step([[C, { type: 'PROPOSE_ALLIANCE', to: E }]]);
  check(nationRows(sim, E).filter((r) => r.proposalInS !== null).length === 2 && pendingOffers(nationRows(sim, E)).map((o) => o.nationId).join() === C, "an alliance's offer is pinned once");
  step([[C, { type: 'CANCEL_PROPOSAL', to: E }]]);
  drain(va1);
  drain(vb);
  idle(CANCEL_COOLDOWN);
  step([['a1', propose]]);
  drain(va1);
  drain(vb);
  step([[B, { type: 'VETO_PROPOSAL', to: E }]]);
  check(has(drain(va1), 'vetoed', 'Bravo vetoed the alliance with Echo'), 'lead sees veto');
  check(has(drain(vb), 'vetoed', 'You vetoed the alliance with Echo'), 'member sees own veto');

  // TeammateList: the President may give Ben any role Ben lacks.
  const rows = teammateRows(sim, 'a1');
  const ben = rows.find((r) => r.id === 'a2')!;
  check(ben.assignable.map((r) => r.key).join(',') === 'president,military', `assign options: ${ben.assignable.map((r) => r.key)}`);
  check(teammateRows(sim, 'a2').every((r) => r.assignable.length === 0), 'non-President has no assign options');
  check(claimableRoles(sim, 'a2').every((c) => !c.ready), 'nothing claimable while Ana is active');

  // ASSIGN_ROLE: Ana gives Chief of Defence to Ben.
  step([['a1', { type: 'ASSIGN_ROLE', seat: 'a2', role: ROLE_MILITARY }]]);
  const e2 = drain(va2);
  check(e2.some((e) => e.kind === 'role_gained' && e.title === 'You are now Chief of Defence' && e.body === 'Assigned by Ana.'), `Ben gains MIL: ${show(e2)}`);
  check(has(drain(va1), 'role_lost', 'Chief of Defence passed to Ben'), 'Ana sees MIL handed over');

  // Spend log + queue owners: Ben (Premier) places a structure; only accepted commands are logged.
  const yard = sim.state.entities.find((e) => e.ownerId === A && e.kind === 'structure');
  check(!!yard, 'Alpha has a construction yard');
  step([['a2', { type: 'BUILD_STRUCTURE', structureTypeId: 'power_plant', position: { x: -5, y: -5 } }]]);
  check(va2.spend.length === 0, 'a refused placement is not logged');
  step([['a2', { type: 'SELL', structureId: yard!.id }]]);
  check(va2.spend.length === 0, 'a refused sale (last yard of a shared nation) is not logged');
  let spot: { x: number; y: number } | null = null;
  for (let r = 3; r < 12 && !spot; r++)
    for (let dy = -r; dy <= r && !spot; dy++)
      for (let dx = -r; dx <= r && !spot; dx++) {
        const p = { x: Math.floor(yard!.x / SUBTILES_PER_TILE) + dx, y: Math.floor(yard!.y / SUBTILES_PER_TILE) + dy };
        if (sim.canPlaceStructure(A, 'power_plant', p)) spot = p;
      }
  check(!!spot, 'found a power plant spot');
  if (spot) {
    step([['a2', { type: 'BUILD_STRUCTURE', structureTypeId: 'power_plant', position: spot }]]);
    const entry = va1.spend[va1.spend.length - 1];
    const cost = sim.getPlayer(A).techTree.structures.power_plant.cost;
    check(entry && entry.seatName === 'Ben' && entry.text === `placed ${sim.getPlayer(A).techTree.structures.power_plant.name}` && entry.amount === cost, `spend log entry: ${JSON.stringify(entry)}`);
  }

  // Idle claim: Ana stays silent for VACANT_ROLE_IDLE ticks -> Ben may claim President.
  idle(VACANT_ROLE_IDLE);
  const claim = claimableRoles(sim, 'a2').find((c) => c.key === 'president');
  check(claim?.ready === true && claim.holder === 'Ana', `President claimable after idle: ${JSON.stringify(claim)}`);
  step([['a2', { type: 'CLAIM_VACANT_ROLE', role: ROLE_PRESIDENT }]]);
  check(drain(va2).some((e) => e.kind === 'role_gained' && e.title === 'You are now President' && e.body === 'Claimed: the post was vacant.'), 'Ben claims President');
  check(has(drain(va1), 'role_lost', 'President passed to Ben'), 'Ana sees President claimed');

  // SEAT_LEFT: Ana (now without a role) leaves.
  step([[RELAY_SEAT_ID, { type: 'SEAT_LEFT', seat: 'a1' } as unknown as GameCommand]]);
  const left = drain(va2);
  check(left.some((e) => e.kind === 'seat_left' && e.title === 'Ana left the battle' && e.body === undefined), `Ben sees Ana leave: ${show(left)}`);
  check(sim.findSeat('a2')!.roles === (ROLE_PRESIDENT | ROLE_PREMIER | ROLE_MINING | ROLE_MILITARY), 'Ben holds every role');
}

// --- 2b. SEAT_LEFT inheritance toast ----------------------------------------------------------------
{
  const A = 'n-a';
  const config: MatchConfig = {
    matchId: 'HEIR',
    matchSeed: 12,
    tickRateHz: 20,
    inputDelayTicks: 3,
    mapId: 'random',
    players: [
      { id: A, name: 'Alpha', slot: 0, countryId: 'usa' },
      { id: 'n-b', name: 'Bravo', slot: 1, countryId: 'china' },
    ],
    seats: [
      { id: 'a1', name: 'Ana', nationId: A, roles: ROLE_PRESIDENT | ROLE_MILITARY, order: 0, kind: 'human' },
      { id: 'a2', name: 'Ben', nationId: A, roles: ROLE_PREMIER | ROLE_MINING, order: 1, kind: 'human' },
    ],
  };
  const { step, idle, views, drain } = harness(config, [[A, 'a2']]);
  idle(2);
  step([[RELAY_SEAT_ID, { type: 'SEAT_LEFT', seat: 'a1' } as unknown as GameCommand]]);
  const ev = drain(views[0]);
  check(ev.some((e) => e.kind === 'seat_left' && e.body === 'President, Chief of Defence passed to you.'), `heir toast: ${show(ev)}`);
  check(ev.some((e) => e.kind === 'role_gained' && e.title === 'You are now President, Chief of Defence' && e.body === 'Inherited from a departed seat.'), 'heir gains roles');
}

// --- 2c. A proposal that lapses because the other side allied elsewhere says so (playtest 5) -------
{
  const [X, A, B] = ['n-x', 'n-a', 'n-b'];
  const config: MatchConfig = {
    matchId: 'LAPSE',
    matchSeed: 77,
    tickRateHz: 20,
    inputDelayTicks: 3,
    mapId: 'random',
    diplomacy: 'open',
    players: [
      { id: X, name: 'Bastion', slot: 0, countryId: 'russia' },
      { id: A, name: 'FALCON-61', slot: 1, countryId: 'iran' },
      { id: B, name: 'VIPER-12', slot: 2, countryId: 'china' },
    ],
  };
  const { sim, step, idle, views, drain } = harness(config, [[B, B]]);
  idle(2);
  step([
    [X, { type: 'PROPOSE_ALLIANCE', to: A }],
    [X, { type: 'PROPOSE_ALLIANCE', to: B }],
  ]);
  check(sim.proposalTicksLeft(X, B) > 0 && sim.proposalTicksLeft(X, A) > 0, 'lapse: both proposals live');
  drain(views[0]);
  step([[A, { type: 'RESPOND_ALLIANCE', from: X, accept: true }]]);
  const ev = drain(views[0]);
  const lapsed = ev.find((e) => e.kind === 'lapsed');
  check(sim.isAllied(X, A), 'lapse: X allied with A');
  check(
    // Playtest 7: VIPER-12 cannot join a full alliance and nobody else is left, so no 'still approach'.
    lapsed?.body === `Bastion allied with FALCON-61; alliances hold at most ${sim.state.maxAllianceSize} nations. No nation is left to ally with: dig in and fight on alone.`,
    `lapse: plain reason: ${lapsed?.body}`,
  );
}

// --- 2d. A proposal that lapses because the player's own accept filled their alliance (playtest 6) --
{
  const [X, A, B] = ['n-x', 'n-a', 'n-b'];
  const config: MatchConfig = {
    matchId: 'LAPS2',
    matchSeed: 78,
    tickRateHz: 20,
    inputDelayTicks: 3,
    mapId: 'random',
    diplomacy: 'open',
    players: [
      { id: X, name: 'Bastion', slot: 0, countryId: 'russia' },
      { id: A, name: 'FALCON-61', slot: 1, countryId: 'iran' },
      { id: B, name: 'VIPER-12', slot: 2, countryId: 'china' },
    ],
  };
  const { sim, step, idle, views, drain } = harness(config, [[A, A]]);
  idle(2);
  step([
    [X, { type: 'PROPOSE_ALLIANCE', to: A }],
    [B, { type: 'PROPOSE_ALLIANCE', to: A }],
  ]);
  check(sim.proposalTicksLeft(X, A) > 0 && sim.proposalTicksLeft(B, A) > 0, 'own-full: both proposals live');
  drain(views[0]);
  step([[A, { type: 'RESPOND_ALLIANCE', from: B, accept: true }]]);
  const ev = drain(views[0]);
  const lapsed = ev.find((e) => e.kind === 'lapsed');
  check(sim.isAllied(A, B), 'own-full: A allied with B');
  const max = sim.state.maxAllianceSize;
  const want = max <= 2 ? `You allied with VIPER-12, so your alliance is now full (2 of ${max} nations).` : `You allied with VIPER-12; adding Bastion would pass the limit of ${max} nations per alliance.`;
  check(
    lapsed !== undefined && lapsed.body === want,
    `own-full: plain reason: ${lapsed?.body}`,
  );
}

// --- 3. proposalBlock agrees with the sim ---------------------------------------------------------
{
  const ids = ['n-1', 'n-2', 'n-3', 'n-4'];
  const config: MatchConfig = {
    matchId: 'AGREE',
    matchSeed: 5,
    tickRateHz: 20,
    inputDelayTicks: 3,
    mapId: 'random',
    diplomacy: 'open',
    players: ids.map((id, i) => ({ id, name: id, slot: i, countryId: (['usa', 'china', 'russia', 'germany'] as const)[i] })),
  };
  const { sim, step } = harness(config, [['n-1', 'n-1']]);
  step();
  // A deterministic stream of diplomacy commands; before each, predict the effect from proposalBlock.
  let agree = 0;
  let total = 0;
  for (let r = 0; r < 120; r++) {
    const a = ids[(r * 7) % 4];
    const b = ids[(r * 3 + 1) % 4];
    const kind = r % 5;
    if (kind <= 2) {
      const predicted = a !== b ? sim.proposalBlock(a, b) === null : false;
      const before = Int32Array.from(sim.state.proposalExpiry);
      const alliesBefore = sim.allianceMembers(a).length;
      step([[a, { type: 'PROPOSE_ALLIANCE', to: b }]]);
      const changed = sim.state.proposalExpiry.some((v, i) => v !== before[i] && v > sim.tick) || sim.allianceMembers(a).length !== alliesBefore;
      total++;
      if (predicted === changed) agree++;
      else console.error(`  mismatch r=${r} ${a}->${b} predicted=${predicted} changed=${changed}`);
    } else if (kind === 3) {
      const row = nationRows(sim, b).find((x) => x.proposalInS !== null);
      step(row?.respondTo ? [[b, { type: 'RESPOND_ALLIANCE', from: row.respondTo, accept: r % 2 === 0 }]] : []);
    } else {
      step(sim.leaveBlock(a) === null ? [[a, { type: 'LEAVE_ALLIANCE' }]] : []);
      for (let i = 0; i < 40; i++) step();
    }
  }
  check(agree === total, `proposalBlock agrees with the sim: ${agree}/${total}`);
}

// --- 4. Legacy free-for-all: no events ------------------------------------------------------------
{
  const config: MatchConfig = {
    matchId: 'FFA',
    matchSeed: 42,
    tickRateHz: 20,
    inputDelayTicks: 3,
    mapId: 'random',
    players: [
      { id: 'p1', name: 'One', slot: 0, countryId: 'usa' },
      { id: 'p2', name: 'Two', slot: 1, countryId: 'china' },
    ],
  };
  const { idle, views } = harness(config, [['p1', 'p1']]);
  idle(400);
  check(views[0].events.length === 0, 'legacy free-for-all raises no diplomacy toasts');
}

// --- 5. Two nations: no alliance is possible, and the reason says so (polish loop 10) ----------------
{
  const config: MatchConfig = {
    matchId: 'DIPLO2',
    matchSeed: 5,
    tickRateHz: 20,
    inputDelayTicks: 3,
    mapId: 'random',
    diplomacy: 'blocs',
    players: [
      { id: 'n-a', name: 'Alpha', slot: 0, countryId: 'australia' },
      { id: 'n-b', name: 'Bravo', slot: 1, countryId: 'brazil' },
    ],
  };
  const { sim, idle } = harness(config, [['n-a', 'n-a']]);
  idle(3);
  const r = nationRows(sim, 'n-a').find((x) => x.id === 'n-b')!;
  check(sim.state.maxAllianceSize < 2, `2 nations: cap ${sim.state.maxAllianceSize}`);
  check(!r.canPropose && r.reason === 'Alliances need 3+ nations', `2 nations: propose reason ${r.reason}`);
}

// 6. AI policy hint (backlog M4.4): rows of AI nations show their fixed proposal policy.
{
  const config: MatchConfig = {
    matchId: 'DIPLOAI',
    matchSeed: 9,
    tickRateHz: 20,
    inputDelayTicks: 3,
    mapId: 'random',
    diplomacy: 'open',
    players: [
      { id: 'n-us', name: 'Host', slot: 0, countryId: 'usa', blocId: 'atlantic_pacific' },
      { id: 'n-ru', name: 'AI 1', slot: 1, countryId: 'russia', blocId: 'eurasian', control: 'ai' },
      { id: 'n-uk', name: 'AI 2', slot: 2, countryId: 'united_kingdom', blocId: 'atlantic_pacific', control: 'ai' },
      { id: 'n-br', name: 'Guest', slot: 3, countryId: 'brazil' },
    ],
    seats: [
      { id: 'seat-h', name: 'Host', nationId: 'n-us', roles: 15, order: 0, kind: 'human' },
      { id: 'ai-ru', name: 'AI 1', nationId: 'n-ru', roles: 15, order: 0, kind: 'ai' },
      { id: 'ai-uk', name: 'AI 2', nationId: 'n-uk', roles: 15, order: 0, kind: 'ai' },
      { id: 'seat-g', name: 'Guest', nationId: 'n-br', roles: 15, order: 0, kind: 'human' },
    ],
  };
  const { sim, idle } = harness(config, [['n-us', 'seat-h']]);
  idle(2);
  const rows = nationRows(sim, 'n-us');
  const hint = (id: string) => rows.find((x) => x.id === id)?.aiStance ?? null;
  check(hint('n-ru') === 'AI · declines nations outside the Eurasian Partnership', `AI hint (other bloc): ${hint('n-ru')}`);
  check(hint('n-uk') === 'AI · welcomes Atlantic–Pacific Partnership members', `AI hint (same bloc): ${hint('n-uk')}`);
  check(hint('n-br') === null, `no AI hint for a human nation: ${hint('n-br')}`);
  const fromBr = nationRows(sim, 'n-br').find((x) => x.id === 'n-ru')?.aiStance;
  check(fromBr === 'AI · declines nations outside the Eurasian Partnership', `AI hint seen by a non-aligned nation: ${fromBr}`);
  // Skirmish bots (implicit seats) are named by the controller.
  const skirmish = new Simulation({ ...config, diplomacy: 'open', seats: undefined, players: config.players.map((p) => ({ ...p, blocId: null, control: undefined })) });
  const sk = nationRows(skirmish, 'n-us', new Set(['n-ru'])).find((x) => x.id === 'n-ru')?.aiStance;
  check(sk === 'AI · non-aligned: accepts the strongest offer', `skirmish bot hint: ${sk}`);
  check(nationRows(skirmish, 'n-us').every((x) => x.aiStance === null), 'no hint without AI nations');
}

console.log(`diplomacyPanel: ${passed} passed, ${failures} failed`);
if (failures) process.exit(1);
