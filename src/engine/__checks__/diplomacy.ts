/**
 * Backlog M1.6 acceptance checks: diplomacy commands and updateDiplomacy (design (b), (d)).
 * Scripted scenarios, each run twice: once with the commands of every tick submitted in script
 * order and once shuffled (seeded) before the canonical compareCommands sort. Both runs must pass
 * every expectation and give identical hash parts at every tick. Covered:
 * - propose / accept, crossed propose (same tick), invalid targets, the outgoing limit, the cap,
 *   two groups never merge, proposals made invalid by a merge are dropped;
 * - decline cooldown, cancel cooldown, veto by a non-lead (and not by an outsider);
 * - `expiry == tick` is unusable;
 * - the leave notice (MIN_MEMBERSHIP, asymmetric fire: the victim may fire, the leaver may not),
 *   the leave itself and the rejoin cooldown (polish loop 66: only against the former partners);
 * - the no-collusion refusal at N=5 with 2 defeated (PROPOSE refused, a live proposal swept);
 * - defeat during the notice freezes membership (and the frozen member shares the win);
 * - an ally serving its leave notice when the last enemy falls is no shared win (the match goes on);
 * - a defeated lead hands the lead to the lowest-index surviving member (proposals redirect to it,
 *   it may propose and accept), while allianceId stays the canonical minimum index;
 * - 'locked' ignores every diplomacy command;
 * - a member serving its leave notice has no veto (polish loop 31).
 */

import { compareCommands, type DiplomacyMode, type GameCommand, type MatchConfig } from '@/shared/types';
import { Simulation } from '../Simulation';
import { Mulberry32 } from '../prng';
import { CANCEL_COOLDOWN, DECLINE_COOLDOWN, LEAVE_NOTICE, MIN_MEMBERSHIP, NEUTRAL_OWNER_ID, PROPOSAL_TTL, REJOIN_COOLDOWN } from '../constants';
import { SUBTILES_PER_TILE, Terrain, type Entity, type PlayerState } from '../types';

const S = SUBTILES_PER_TILE;
const HALF = S >> 1;

function fail(msg: string): never {
  console.error(`FAIL: diplomacy: ${msg}`);
  process.exit(1);
}

const COUNTRIES = ['usa', 'china', 'united_kingdom', 'russia', 'germany', 'japan'];
const id = (i: number) => `n-${i}`;

type Body = Record<string, unknown>;
interface Event {
  /** Commands for this tick as [issuer index, body]; seq follows script order per issuer. */
  cmds?: Array<[number, Body]> | (() => Array<[number, Body]>);
  /** Direct state change applied before stepping this tick (identical in both runs). */
  poke?: (sim: Simulation) => void;
  /** Assertions after this tick was simulated. */
  expect?: (sim: Simulation) => void;
}
interface Scenario {
  name: string;
  nations: number;
  diplomacy: DiplomacyMode;
  blocs?: (string | null)[];
  events: Record<number, Event>;
}

// --- state readers -------------------------------------------------------------------------

const P = (sim: Simulation, i: number): PlayerState => sim.state.players[i];
const groups = (sim: Simulation) => sim.state.players.map((p) => p.allianceId).join(',');
const E = (sim: Simulation, from: number, to: number) => sim.state.proposalExpiry[from * sim.state.players.length + to];
const C = (sim: Simulation, a: number, b: number) => sim.state.pairCooldownUntil[a * sim.state.players.length + b];

function eq(label: string, got: unknown, want: unknown): void {
  if (got !== want) fail(`${label}: got ${String(got)}, expected ${String(want)}`);
}
function expectGroups(sim: Simulation, want: string, label: string): void {
  eq(`${label} (tick ${sim.tick}) groups`, groups(sim), want);
}

// --- pokes ----------------------------------------------------------------------------------

/** Kills every entity of the given nations; updateVictory defeats them on this tick. */
const kill = (...who: number[]) => (sim: Simulation) => {
  const ids = new Set(who.map(id));
  for (const e of sim.state.entities) if (ids.has(e.ownerId)) e.hp = 0;
};

interface SimInternals {
  spawnUnitNear(p: PlayerState, def: PlayerState['techTree']['units'][string], near: Entity): Entity;
}

function armedDef(p: PlayerState): PlayerState['techTree']['units'][string] {
  for (const k of Object.keys(p.techTree.units).sort()) {
    const d = p.techTree.units[k];
    if (d.weapon && d.weapon.targets.includes('ground') && d.category !== 'aircraft' && d.movement !== 'naval') return d;
  }
  return fail(`${p.id} has no armed ground unit`);
}

/** Top-left of a size x size grass block at least `margin` tiles from every nation's entity. */
function findClearing(sim: Simulation, size: number, margin: number): { x: number; y: number } {
  const st = sim.state;
  const W = st.width;
  const pts = st.entities.filter((e) => e.ownerId !== NEUTRAL_OWNER_ID).map((e) => ({ x: Math.floor(e.x / S), y: Math.floor(e.y / S) }));
  for (let y = 1; y + size < st.height - 1; y++) {
    for (let x = 1; x + size < W - 1; x++) {
      let ok = true;
      for (let dy = 0; dy < size && ok; dy++) for (let dx = 0; dx < size && ok; dx++) ok = st.tiles[(y + dy) * W + x + dx] === Terrain.Grass;
      if (ok && !pts.some((q) => Math.max(Math.abs(q.x - (x + (size >> 1))), Math.abs(q.y - (y + (size >> 1)))) < margin)) return { x, y };
    }
  }
  return fail(`no ${size}x${size} clearing`);
}

function unitAt(sim: Simulation, i: number, tx: number, ty: number): Entity {
  const p = P(sim, i);
  const yard = sim.state.entities.find((e) => e.kind === 'structure' && e.ownerId === p.id);
  if (!yard) fail(`${p.id} has no starting structure`);
  const u = (sim as unknown as SimInternals).spawnUnitNear(p, armedDef(p), yard);
  u.x = u.prevX = tx * S + HALF;
  u.y = u.prevY = ty * S + HALF;
  return u;
}

// --- runner ---------------------------------------------------------------------------------

function makeConfig(s: Scenario): MatchConfig {
  return {
    matchId: `DIPLOMACY-${s.name}`,
    matchSeed: 4242,
    tickRateHz: 20,
    inputDelayTicks: 3,
    mapId: 'random',
    diplomacy: s.diplomacy,
    players: Array.from({ length: s.nations }, (_, i) => ({
      id: id(i),
      name: `N${i}`,
      slot: i,
      countryId: COUNTRIES[i % COUNTRIES.length],
      blocId: s.blocs ? s.blocs[i] : null,
    })),
  };
}

/** Runs the scenario; returns the joined hash parts after every tick. */
function run(s: Scenario, shuffle: boolean): string[] {
  const sim = new Simulation(makeConfig(s));
  const rng = new Mulberry32(0x5eed ^ s.nations);
  const seq = new Array<number>(s.nations).fill(0);
  const last = Math.max(...Object.keys(s.events).map(Number));
  const out: string[] = [];
  for (let t = 0; t <= last; t++) {
    const ev = s.events[t];
    const script = typeof ev?.cmds === 'function' ? ev.cmds() : (ev?.cmds ?? []);
    const cmds: GameCommand[] = script.map(([i, body]) => ({ ...body, playerId: id(i), tick: t, seq: seq[i]++ }) as unknown as GameCommand);
    if (shuffle) {
      for (let k = cmds.length - 1; k > 0; k--) {
        const r = rng.nextInt(k + 1);
        [cmds[k], cmds[r]] = [cmds[r], cmds[k]];
      }
    }
    cmds.sort(compareCommands);
    ev?.poke?.(sim);
    sim.step(cmds);
    if (sim.tick !== t) fail(`${s.name}: tick ${sim.tick} != ${t}`);
    try {
      ev?.expect?.(sim);
    } catch (err) {
      fail(`${s.name} (${shuffle ? 'shuffled' : 'in order'}): ${String(err)}`);
    }
    out.push(sim.stateHashParts().join('.'));
  }
  return out;
}

function runTwice(s: Scenario): void {
  const a = run(s, false);
  const b = run(s, true);
  for (let t = 0; t < a.length; t++) if (a[t] !== b[t]) fail(`${s.name}: shuffled submission order diverged at tick ${t}`);
}

// --- scenarios ------------------------------------------------------------------------------

const propose = (to: number): Body => ({ type: 'PROPOSE_ALLIANCE', to: id(to) });
const respond = (from: number, accept: unknown): Body => ({ type: 'RESPOND_ALLIANCE', from: id(from), accept });
const cancel = (to: number): Body => ({ type: 'CANCEL_PROPOSAL', to: id(to) });
const veto = (to: number): Body => ({ type: 'VETO_PROPOSAL', to: id(to) });
const leave: Body = { type: 'LEAVE_ALLIANCE' };

/** Open, 6 nations (maxAllianceSize 3): proposals, crossed propose, cooldowns, veto, expiry, limits. */
function proposals(): Scenario {
  return {
    name: 'proposals',
    nations: 6,
    diplomacy: 'open',
    events: {
      5: {
        cmds: [
          [0, propose(0)],
          [0, { type: 'PROPOSE_ALLIANCE', to: 'nope' }],
          [0, { type: 'PROPOSE_ALLIANCE', to: NEUTRAL_OWNER_ID }],
          [0, { type: 'PROPOSE_ALLIANCE' }],
          [1, respond(0, true)],
        ],
        expect: (sim) => {
          if (sim.state.proposalExpiry.some((v) => v !== 0)) fail('an invalid proposal was recorded');
          eq('maxAllianceSize', sim.state.maxAllianceSize, 3);
        },
      },
      10: { cmds: [[0, propose(1)]], expect: (sim) => eq('E(0,1)', E(sim, 0, 1), 10 + PROPOSAL_TTL) },
      // A non-boolean accept is ignored; the proposal stays live.
      15: { cmds: [[1, respond(0, 'yes')]], expect: (sim) => eq('E(0,1) after bad respond', E(sim, 0, 1), 10 + PROPOSAL_TTL) },
      20: {
        cmds: [[1, respond(0, true)]],
        expect: (sim) => {
          expectGroups(sim, '0,0,2,3,4,5', 'accept');
          eq('E(0,1) cleared', E(sim, 0, 1), 0);
          eq('joinedTick n0', P(sim, 0).joinedTick, 20);
          eq('joinedTick n1', P(sim, 1).joinedTick, 20);
          eq('alliancesFormed n0', P(sim, 0).alliancesFormed, 1);
          eq('alliancesFormed n1', P(sim, 1).alliancesFormed, 1);
          if (!sim.isAllied(id(0), id(1)) || sim.isHostile(id(0), id(1)) || !sim.sharesVision(id(1), id(0))) fail('n0/n1 not allied after accept');
        },
      },
      // Crossed propose in one tick: n-2's proposal is recorded, n-3's counts as accepting it.
      30: {
        cmds: [
          [3, propose(2)],
          [2, propose(3)],
        ],
        expect: (sim) => {
          expectGroups(sim, '0,0,2,2,4,5', 'crossed propose');
          eq('E(2,3)', E(sim, 2, 3), 0);
          eq('E(3,2)', E(sim, 3, 2), 0);
        },
      },
      // Two grouped sides never merge; a non-lead member cannot propose.
      35: {
        cmds: [
          [0, propose(2)],
          [1, propose(4)],
        ],
        expect: (sim) => {
          eq('E(0,2) group-to-group', E(sim, 0, 2), 0);
          eq('E(1,4) non-lead', E(sim, 1, 4), 0);
        },
      },
      // Decline cooldown.
      40: { cmds: [[4, propose(1)]], expect: (sim) => eq('E(4,0) redirected to the lead', E(sim, 4, 0), 40 + PROPOSAL_TTL) },
      50: {
        cmds: [[0, respond(4, false)]],
        expect: (sim) => {
          eq('E(4,0) declined', E(sim, 4, 0), 0);
          eq('C(4,0)', C(sim, 4, 0), 50 + DECLINE_COOLDOWN);
          eq('C(0,4)', C(sim, 0, 4), 50 + DECLINE_COOLDOWN);
          expectGroups(sim, '0,0,2,2,4,5', 'decline');
        },
      },
      60: {
        cmds: [
          [4, propose(0)],
          [0, propose(4)],
        ],
        expect: (sim) => {
          eq('E(4,0) during decline cooldown', E(sim, 4, 0), 0);
          eq('E(0,4) during decline cooldown', E(sim, 0, 4), 0);
        },
      },
      [49 + DECLINE_COOLDOWN]: { cmds: [[4, propose(0)]], expect: (sim) => eq('E(4,0) one tick early', E(sim, 4, 0), 0) },
      [50 + DECLINE_COOLDOWN]: { cmds: [[4, propose(1)]], expect: (sim) => eq('E(4,0) after cooldown', E(sim, 4, 0), 50 + DECLINE_COOLDOWN + PROPOSAL_TTL) },
      // An outsider cannot veto; a non-lead member can.
      1255: { cmds: [[5, veto(4)]], expect: (sim) => eq('E(4,0) after outsider veto', E(sim, 4, 0), 1250 + PROPOSAL_TTL) },
      1260: {
        cmds: [[1, veto(4)]],
        expect: (sim) => {
          eq('E(4,0) vetoed', E(sim, 4, 0), 0);
          eq('C(0,4) after veto', C(sim, 0, 4), 1260 + DECLINE_COOLDOWN);
          eq('C(4,0) after veto', C(sim, 4, 0), 1260 + DECLINE_COOLDOWN);
          expectGroups(sim, '0,0,2,2,4,5', 'veto');
        },
      },
      // Cancel cooldown (cancel addressed to a member is redirected to its lead).
      1300: { cmds: [[5, propose(2)]], expect: (sim) => eq('E(5,2)', E(sim, 5, 2), 1300 + PROPOSAL_TTL) },
      1305: { cmds: [[5, propose(3)]], expect: (sim) => eq('E(5,2) duplicate propose keeps expiry', E(sim, 5, 2), 1300 + PROPOSAL_TTL) },
      1310: {
        cmds: [[5, cancel(3)]],
        expect: (sim) => {
          eq('E(5,2) cancelled', E(sim, 5, 2), 0);
          eq('C(5,2)', C(sim, 5, 2), 1310 + CANCEL_COOLDOWN);
          eq('C(2,5) cancel cooldown is directed', C(sim, 2, 5), 0);
        },
      },
      1400: { cmds: [[5, propose(2)]], expect: (sim) => eq('E(5,2) during cancel cooldown', E(sim, 5, 2), 0) },
      [1310 + CANCEL_COOLDOWN]: { cmds: [[5, propose(2)]], expect: (sim) => eq('E(5,2) after cancel cooldown', E(sim, 5, 2), 1510 + PROPOSAL_TTL) },
      // expiry == tick is unusable: still live one tick before, gone (and not acceptable) on the tick.
      [1509 + PROPOSAL_TTL]: { expect: (sim) => eq('E(5,2) live one tick before expiry', E(sim, 5, 2), 1510 + PROPOSAL_TTL) },
      [1510 + PROPOSAL_TTL]: {
        cmds: [[2, respond(5, true)]],
        expect: (sim) => {
          expectGroups(sim, '0,0,2,2,4,5', 'accept on expiry tick');
          eq('E(5,2) expired', E(sim, 5, 2), 0);
        },
      },
      // Outgoing limit (2), then an accept drops the newcomer's other proposal (no longer a lead / solo).
      2720: {
        cmds: [
          [4, propose(2)],
          [4, propose(5)],
        ],
        expect: (sim) => {
          eq('E(4,2)', E(sim, 4, 2), 2720 + PROPOSAL_TTL);
          eq('E(4,5)', E(sim, 4, 5), 2720 + PROPOSAL_TTL);
        },
      },
      2730: { cmds: [[4, propose(0)]], expect: (sim) => eq('E(4,0) third outgoing', E(sim, 4, 0), 0) },
      2740: {
        cmds: [[2, respond(4, true)]],
        expect: (sim) => {
          expectGroups(sim, '0,0,2,2,2,5', 'accept into a group');
          eq('joinedTick newcomer n4', P(sim, 4).joinedTick, 2740);
          eq('joinedTick lead n2 unchanged', P(sim, 2).joinedTick, 30);
          eq('alliancesFormed n2', P(sim, 2).alliancesFormed, 2);
          eq('alliancesFormed n4', P(sim, 4).alliancesFormed, 1);
          eq('E(4,5) dropped after the merge', E(sim, 4, 5), 0);
        },
      },
      // The cap: {2,3,4} + n5 would be 4 > 3.
      2750: { cmds: [[5, propose(2)]], expect: (sim) => eq('E(5,2) above the cap', E(sim, 5, 2), 0) },
    },
  };
}

/** Blocs, 4 nations ({0,1}, 2, 3): leave notice, asymmetric fire, the leave, rejoin cooldown. */
function leaving(): Scenario {
  let victim: Entity | null = null;
  let leaver: Entity | null = null;
  const unit = (e: Entity | null): Entity => e ?? fail('scenario units missing');
  const alive = (sim: Simulation, e: Entity) => sim.state.entities.includes(e) && e.hp > 0;
  const leaveAt = MIN_MEMBERSHIP + LEAVE_NOTICE;
  return {
    name: 'leave',
    nations: 4,
    diplomacy: 'blocs',
    blocs: ['a', 'a', null, null],
    events: {
      5: {
        poke: (sim) => {
          const c = findClearing(sim, 8, 12);
          victim = unitAt(sim, 0, c.x + 3, c.y + 3);
          leaver = unitAt(sim, 1, c.x + 4, c.y + 3);
        },
        expect: (sim) => expectGroups(sim, '0,0,2,3', 'start'),
      },
      600: { cmds: [[1, leave]], expect: (sim) => eq('leaveAtTick before MIN_MEMBERSHIP', P(sim, 1).leaveAtTick, -1) },
      [MIN_MEMBERSHIP - 1]: {
        expect: (sim) => {
          if (!sim.isAllied(id(0), id(1))) fail('n0/n1 not allied before the notice');
          if (unit(victim).hp < unit(victim).maxHp || unit(leaver).hp < unit(leaver).maxHp) fail('allied units fought before the notice');
        },
      },
      [MIN_MEMBERSHIP]: {
        cmds: [[1, leave]],
        expect: (sim) => {
          eq('leaveAtTick', P(sim, 1).leaveAtTick, leaveAt);
          if (!sim.isAllied(id(0), id(1))) fail('the leaver left before the notice ended');
          if (!sim.isHostile(id(0), id(1))) fail('the victim may not fire on the leaver during the notice');
          if (sim.isHostile(id(1), id(0))) fail('the leaver may fire on the victim during the notice');
          if (sim.sharesVision(id(0), id(1)) || sim.sharesVision(id(1), id(0))) fail('vision still shared during the notice');
        },
      },
      // The leaver's ATTACK order is refused; a second LEAVE changes nothing; a leaving nation cannot propose.
      [MIN_MEMBERSHIP + 1]: {
        cmds: () => [
          [1, { type: 'ATTACK', unitIds: [unit(leaver).id], targetId: unit(victim).id }],
          [1, leave],
          [1, propose(2)],
          [2, propose(1)],
        ],
        expect: (sim) => {
          eq('leaveAtTick unchanged', P(sim, 1).leaveAtTick, leaveAt);
          eq('E(1,2) while leaving', E(sim, 1, 2), 0);
          eq('E(2,1) to a leaving nation', E(sim, 2, 1), 0);
          if (unit(leaver).targetId === unit(victim).id || unit(leaver).order === 'attack') fail("the leaver's ATTACK on the victim was carried out");
        },
      },
      [MIN_MEMBERSHIP + 100]: {
        expect: (sim) => {
          const v = unit(victim);
          const l = unit(leaver);
          if (alive(sim, l) && l.hp >= l.maxHp) fail('the victim did not fire on the leaver during the notice');
          if (v.hp < v.maxHp) fail('the leaver fired on the victim during the notice');
          if (l.targetId === v.id) fail('the leaver targets the victim during the notice');
        },
      },
      [leaveAt - 1]: { expect: (sim) => expectGroups(sim, '0,0,2,3', 'one tick before the leave') },
      [leaveAt]: {
        expect: (sim) => {
          expectGroups(sim, '0,1,2,3', 'leave applied');
          eq('leaveAtTick reset', P(sim, 1).leaveAtTick, -1);
          // Polish loop 66 (SIM_VERSION 73): the rejoin cooldown is a pair cooldown with the former partners only.
          eq('rejoinCooldownUntil', P(sim, 1).rejoinCooldownUntil, 0);
          eq('pair cooldown leaver/old ally', sim.pairCooldownTicks(id(1), id(0)), REJOIN_COOLDOWN);
          eq('pair cooldown old ally/leaver', sim.pairCooldownTicks(id(0), id(1)), REJOIN_COOLDOWN);
          eq('no pair cooldown leaver/outsider', sim.pairCooldownTicks(id(1), id(3)), 0);
          eq('block leaver -> old ally', sim.proposalBlock(id(1), id(0)), 'pair_cooldown');
          eq('block leaver -> outsider', sim.proposalBlock(id(1), id(3)), null);
          eq('block outsider -> leaver', sim.proposalBlock(id(2), id(1)), null);
          eq('alliancesLeft n1', P(sim, 1).alliancesLeft, 1);
          eq('alliancesLeft n0', P(sim, 0).alliancesLeft, 0);
          if (!sim.isHostile(id(1), id(0)) || !sim.isHostile(id(0), id(1))) fail('not mutually hostile after the leave');
        },
      },
      [leaveAt + 10]: {
        cmds: [
          [1, propose(0)],
          [0, propose(1)],
          [1, propose(3)],
        ],
        expect: (sim) => {
          eq('E(1,0) in rejoin cooldown', E(sim, 1, 0), 0);
          eq('E(0,1) in rejoin cooldown', E(sim, 0, 1), 0);
          // The leaver may approach a nation it was never allied with at once (it was blocked for 180 s).
          eq('E(1,3) to an outsider at once', E(sim, 1, 3), leaveAt + 10 + PROPOSAL_TTL);
          expectGroups(sim, '0,1,2,3', 'rejoin cooldown');
        },
      },
      [leaveAt + REJOIN_COOLDOWN - 1]: { cmds: [[1, propose(0)]], expect: (sim) => eq('E(1,0) one tick early', E(sim, 1, 0), 0) },
      [leaveAt + REJOIN_COOLDOWN]: {
        cmds: [[1, propose(0)]],
        expect: (sim) => eq('E(1,0) after the rejoin cooldown', E(sim, 1, 0), leaveAt + REJOIN_COOLDOWN + PROPOSAL_TTL),
      },
      [leaveAt + REJOIN_COOLDOWN + 1]: {
        cmds: [[0, respond(1, true)]],
        expect: (sim) => {
          expectGroups(sim, '0,0,2,3', 'rejoined');
          eq('alliancesFormed n1', P(sim, 1).alliancesFormed, 1);
        },
      },
    },
  };
}

/** Open, 5 nations (cap 3): the no-collusion rule once 2 nations are defeated. */
function noCollusion(): Scenario {
  return {
    name: 'no-collusion',
    nations: 5,
    diplomacy: 'open',
    events: {
      10: {
        cmds: [
          [0, propose(1)],
          [1, propose(0)],
        ],
        expect: (sim) => expectGroups(sim, '0,0,2,3,4', 'pair'),
      },
      20: { poke: kill(4), expect: (sim) => eq('n4 defeated', P(sim, 4).defeated, true) },
      // One defeated: {0,1,2} would leave n3 outside, so the proposal is allowed.
      30: { cmds: [[2, propose(1)]], expect: (sim) => eq('E(2,0) with n3 alive', E(sim, 2, 0), 30 + PROPOSAL_TTL) },
      40: {
        poke: kill(3),
        expect: (sim) => {
          eq('n3 defeated', P(sim, 3).defeated, true);
          eq('phase', sim.state.phase, 'running');
        },
      },
      // Two defeated: the merge would leave nobody outside -> the live proposal is swept next tick.
      41: { expect: (sim) => eq('E(2,0) swept by no-collusion', E(sim, 2, 0), 0) },
      50: {
        cmds: [
          [2, propose(0)],
          [0, propose(2)],
          [0, respond(2, true)],
        ],
        expect: (sim) => {
          eq('E(2,0) refused', E(sim, 2, 0), 0);
          eq('E(0,2) refused', E(sim, 0, 2), 0);
          expectGroups(sim, '0,0,2,3,4', 'no-collusion');
          eq('phase still running', sim.state.phase, 'running');
        },
      },
    },
  };
}

/** Blocs, 4 nations ({0,1}, 2, 3): the leaver is defeated during its notice; membership freezes. */
function defeatDuringNotice(): Scenario {
  return {
    name: 'defeat-during-notice',
    nations: 4,
    diplomacy: 'blocs',
    blocs: ['a', 'a', null, null],
    events: {
      [MIN_MEMBERSHIP]: { cmds: [[1, leave]], expect: (sim) => eq('leaveAtTick', P(sim, 1).leaveAtTick, MIN_MEMBERSHIP + LEAVE_NOTICE) },
      [MIN_MEMBERSHIP + 100]: {
        poke: kill(1),
        expect: (sim) => {
          eq('n1 defeated', P(sim, 1).defeated, true);
          eq('leaveAtTick frozen', P(sim, 1).leaveAtTick, -1);
          expectGroups(sim, '0,0,2,3', 'defeat during notice');
        },
      },
      [MIN_MEMBERSHIP + LEAVE_NOTICE + 10]: {
        expect: (sim) => {
          expectGroups(sim, '0,0,2,3', 'after the would-be leave tick');
          eq('alliancesLeft', P(sim, 1).alliancesLeft, 0);
          eq('rejoinCooldownUntil', P(sim, 1).rejoinCooldownUntil, 0);
        },
      },
      [MIN_MEMBERSHIP + LEAVE_NOTICE + 20]: {
        poke: kill(2, 3),
        expect: (sim) => {
          eq('phase', sim.state.phase, 'finished');
          eq('winnerMask includes the frozen member', sim.state.winnerMask, 0b11);
        },
      },
    },
  };
}

/**
 * Blocs, 3 nations ({0,1}, 2): n1 serves its leave notice when the last enemy falls. The pair is
 * already hostile, so it is no shared win: the match goes on, the leave applies, and the survivor wins.
 */
function leavingAllyNoSharedWin(): Scenario {
  const leaveAt = MIN_MEMBERSHIP + LEAVE_NOTICE;
  return {
    name: 'leaving-ally-no-shared-win',
    nations: 3,
    diplomacy: 'blocs',
    blocs: ['a', 'a', null],
    events: {
      [MIN_MEMBERSHIP]: { cmds: [[1, leave]], expect: (sim) => eq('leaveAtTick', P(sim, 1).leaveAtTick, leaveAt) },
      [MIN_MEMBERSHIP + 10]: {
        poke: kill(2),
        expect: (sim) => {
          eq('n2 defeated', P(sim, 2).defeated, true);
          eq('phase with an ally leaving', sim.state.phase, 'running');
          eq('winnerMask', sim.state.winnerMask, 0);
          if (!sim.isHostile(id(0), id(1))) fail('the pair should already be hostile');
        },
      },
      [leaveAt]: {
        expect: (sim) => {
          expectGroups(sim, '0,1,2', 'leave applied');
          eq('phase after the leave', sim.state.phase, 'running');
        },
      },
      [leaveAt + 5]: {
        poke: kill(1),
        expect: (sim) => {
          eq('phase', sim.state.phase, 'finished');
          eq('winnerMask: n0 alone', sim.state.winnerMask, 0b001);
        },
      },
    },
  };
}

/** Open, 7 nations (cap 4): two groups of 2 would fit the cap but groups never merge. */
function noGroupMerge(): Scenario {
  return {
    name: 'no-group-merge',
    nations: 7,
    diplomacy: 'open',
    events: {
      10: {
        cmds: [
          [0, propose(1)],
          [1, propose(0)],
          [2, propose(3)],
          [3, propose(2)],
        ],
        expect: (sim) => {
          eq('maxAllianceSize', sim.state.maxAllianceSize, 4);
          expectGroups(sim, '0,0,2,2,4,5,6', 'two pairs');
        },
      },
      20: {
        cmds: [
          [0, propose(2)],
          [2, propose(1)],
          [4, propose(1)],
        ],
        expect: (sim) => {
          expectGroups(sim, '0,0,2,2,4,5,6', 'group to group');
          eq('E(0,2) group to group', E(sim, 0, 2), 0);
          eq('E(2,0) group to group', E(sim, 2, 0), 0);
          eq('E(4,0) solo to group', E(sim, 4, 0), 20 + PROPOSAL_TTL);
        },
      },
    },
  };
}

/** Blocs, 5 nations ({0,1}, 2, 3, 4; cap 3): the group's lowest-index member n0 is defeated. */
function defeatedLead(): Scenario {
  return {
    name: 'defeated-lead',
    nations: 5,
    diplomacy: 'blocs',
    blocs: ['a', 'a', null, null, null],
    events: {
      10: { poke: kill(0), expect: (sim) => eq('n0 defeated', P(sim, 0).defeated, true) },
      20: {
        cmds: [
          [1, propose(2)],
          [3, propose(0)],
        ],
        expect: (sim) => {
          eq('E(1,2) surviving member proposes', E(sim, 1, 2), 20 + PROPOSAL_TTL);
          eq('E(3,1) proposal to the group redirects to the surviving lead', E(sim, 3, 1), 20 + PROPOSAL_TTL);
          eq('E(3,0) nothing addressed to the defeated member', E(sim, 3, 0), 0);
        },
      },
      30: {
        cmds: [[2, respond(1, true)]],
        expect: (sim) => {
          expectGroups(sim, '0,0,0,3,4', 'joined the group of a defeated lead');
          // Polish loop 39: the defeated n0 fills no slot (2 living of cap 3), so n3's offer stays live.
          eq('E(3,1) not swept: a fallen member fills no slot', E(sim, 3, 1), 20 + PROPOSAL_TTL);
          eq('proposalBlock(4,1) at the living cap', sim.proposalBlock(id(4), id(1)), null);
        },
      },
    },
  };
}

/** 'locked': every diplomacy command is ignored. */
function locked(): Scenario {
  return {
    name: 'locked',
    nations: 4,
    diplomacy: 'locked',
    blocs: ['a', 'a', null, null],
    events: {
      [MIN_MEMBERSHIP]: {
        cmds: [
          [1, leave],
          [2, propose(3)],
          [3, propose(2)],
          [2, propose(0)],
        ],
        expect: (sim) => {
          eq('leaveAtTick', P(sim, 1).leaveAtTick, -1);
          if (sim.state.proposalExpiry.some((v) => v !== 0)) fail('locked: a proposal was recorded');
          expectGroups(sim, '0,0,2,3', 'locked');
        },
      },
    },
  };
}

/**
 * Open, 6 nations (polish loop 31): a member serving its leave notice cannot veto its old group's
 * proposals (it cannot be pulled into anything), and the panel offers it no Veto.
 */
function leaverNoVeto(): Scenario {
  const T = 10 + MIN_MEMBERSHIP;
  return {
    name: 'leaver-no-veto',
    nations: 6,
    diplomacy: 'open',
    events: {
      5: { cmds: [[0, propose(1)]] },
      10: { cmds: [[1, respond(0, true)]], expect: (sim) => expectGroups(sim, '0,0,2,3,4,5', 'allied') },
      [T]: { cmds: [[1, leave]], expect: (sim) => eq('leaveAtTick', P(sim, 1).leaveAtTick, T + LEAVE_NOTICE) },
      [T + 1]: {
        cmds: [[0, propose(2)]],
        expect: (sim) => {
          eq('E(0,2)', E(sim, 0, 2), T + 1 + PROPOSAL_TTL);
          eq('vetoableWith(leaver)', sim.vetoableWith(id(1)).join(','), '');
        },
      },
      [T + 2]: {
        cmds: [[1, veto(2)]],
        expect: (sim) => {
          eq("E(0,2) after the leaver's veto", E(sim, 0, 2), T + 1 + PROPOSAL_TTL);
          eq("C(0,2) after the leaver's veto", C(sim, 0, 2), 0);
          eq("C(2,0) after the leaver's veto", C(sim, 2, 0), 0);
        },
      },
      [T + 3]: { cmds: [[2, respond(0, true)]], expect: (sim) => expectGroups(sim, '0,0,0,3,4,5', 'the lead found a new ally') },
    },
  };
}

/**
 * Open, 4 nations (cap 2; polish loop 39): an ally destroyed mid-match keeps its frozen membership
 * but fills no slot, so its survivor may take a new partner (it was refused 'cap' and left 1 vs 2).
 * The newcomer joins the survivor's group, so the fallen member stays with it.
 */
function survivorReallies(): Scenario {
  return {
    name: 'survivor-reallies',
    nations: 4,
    diplomacy: 'open',
    events: {
      5: { cmds: [[0, propose(1)]] },
      10: { cmds: [[1, respond(0, true)]], expect: (sim) => expectGroups(sim, '0,0,2,3', 'allied') },
      20: { poke: kill(1), expect: (sim) => eq('n1 defeated', P(sim, 1).defeated, true) },
      21: {
        cmds: [[0, propose(2)]],
        expect: (sim) => {
          eq('proposalBlock(0,3) with a fallen ally', sim.proposalBlock(id(0), id(3)), null);
          eq('E(0,2)', E(sim, 0, 2), 21 + PROPOSAL_TTL);
        },
      },
      22: {
        cmds: [[2, respond(0, true)]],
        expect: (sim) => {
          expectGroups(sim, '0,0,0,3', 'the survivor found a new ally (the fallen member stays)');
          eq('proposalBlock(3,0) at the cap', sim.proposalBlock(id(3), id(0)), 'cap');
          eq('proposalBlock(3,2) at the cap', sim.proposalBlock(id(3), id(2)), 'cap');
        },
      },
    },
  };
}

/**
 * Open, 4 nations (polish loop 64): a survivor whose only ally fell has no living partner, so it is
 * solo for leaving and vetoing too: LEAVE_ALLIANCE is dropped (it locked the survivor out of new
 * alliances for the rejoin cooldown and gained nothing) and the panel offers it no Veto.
 */
function survivorNoLeave(): Scenario {
  const T = 10 + MIN_MEMBERSHIP;
  return {
    name: 'survivor-no-leave',
    nations: 4,
    diplomacy: 'open',
    events: {
      5: { cmds: [[0, propose(1)]] },
      10: { cmds: [[1, respond(0, true)]], expect: (sim) => expectGroups(sim, '0,0,2,3', 'allied') },
      20: { poke: kill(1), expect: (sim) => eq('n1 defeated', P(sim, 1).defeated, true) },
      [T - 1]: { expect: (sim) => eq('leaveBlock(survivor)', sim.leaveBlock(id(0)), 'solo') },
      [T]: {
        cmds: [[0, leave], [2, propose(0)]],
        expect: (sim) => {
          eq('leaveAtTick after LEAVE_ALLIANCE', P(sim, 0).leaveAtTick, -1);
          eq('proposalBlock(0,3) after LEAVE_ALLIANCE', sim.proposalBlock(id(0), id(3)), null);
          eq('E(2,0)', E(sim, 2, 0), T + PROPOSAL_TTL);
          eq('vetoableWith(survivor)', sim.vetoableWith(id(0)).join(','), '');
        },
      },
      [T + 1]: {
        cmds: [[0, veto(2)]],
        expect: (sim) => {
          eq("E(2,0) after the survivor's veto", E(sim, 2, 0), T + PROPOSAL_TTL);
          eq("C(0,2) after the survivor's veto", C(sim, 0, 2), 0);
        },
      },
      [T + 2]: { cmds: [[0, respond(2, true)]], expect: (sim) => expectGroups(sim, '0,0,0,3', 'the survivor accepted a new ally') },
    },
  };
}

export function checkDiplomacy(): void {
  const scenarios = [proposals(), noGroupMerge(), leaving(), noCollusion(), defeatDuringNotice(), leavingAllyNoSharedWin(), defeatedLead(), locked(), leaverNoVeto(), survivorReallies(), survivorNoLeave()];
  for (const s of scenarios) runTwice(s);
  console.log(`diplomacy: ${scenarios.map((s) => s.name).join(', ')} ok (each in order and shuffled)`);
}
