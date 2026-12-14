/**
 * Backlog M1.3 acceptance checks: alliance state and the 'diplomacy' hash part (design (a), (d), (j)).
 * - 4 nations / 2 blocs produce the expected canonical group ids (minimum member index), for
 *   'blocs' and 'locked', regardless of the order of MatchConfig.players;
 * - 'open' (and absent / invalid diplomacy) starts everyone solo;
 * - maxAllianceSize = (n+1)>>1, and a bloc above the cap starts its highest-slot members solo;
 * - fresh nation alliance fields, empty pair tables, winnerMask 0 while running;
 * - the predicates follow the groups (isAllied / isHostile / sharesVision);
 * - the 'diplomacy' part directly follows the M1.0 parts and is the only one besides 'derived'
 *   (shared vision, M1.5) that differs between a blocs config and the same config in 'open' at
 *   construction;
 * - a blocs match driven by AIs is deterministic across two runs and a shuffled players array;
 * - more than MAX_NATIONS nations is rejected.
 * (The golden regeneration with unchanged non-diplomacy parts is proven by checkGolden.)
 */

import { SIM_HASH_PART_COUNT, STATE_HASH_PARTS, compareCommands, type DiplomacyMode, type GameCommand, type MatchConfig } from '@/shared/types';
import { Simulation } from '../Simulation';
import { AIController } from '../ai/AIController';
import { MAX_NATIONS } from '../constants';

function fail(msg: string): never {
  console.error(`FAIL: ${msg}`);
  process.exit(1);
}

const COUNTRIES = ['usa', 'china', 'united_kingdom', 'russia', 'germany', 'japan', 'brazil', 'australia'];

function makeConfig(blocs: (string | null | undefined)[], diplomacy?: unknown, seed = 777): MatchConfig {
  return {
    matchId: 'ALLIANCES',
    matchSeed: seed,
    tickRateHz: 20,
    inputDelayTicks: 3,
    mapId: 'random',
    diplomacy: diplomacy as DiplomacyMode | undefined,
    players: blocs.map((blocId, i) => ({ id: `n-${i}`, name: `N${i}`, slot: i, countryId: COUNTRIES[i % COUNTRIES.length], blocId })),
  };
}

const groups = (sim: Simulation) => sim.state.players.map((p) => p.allianceId).join(',');

function expectGroups(label: string, cfg: MatchConfig, want: number[]): Simulation {
  const sim = new Simulation(cfg);
  if (groups(sim) !== want.join(',')) fail(`alliances: ${label}: groups ${groups(sim)}, expected ${want.join(',')}`);
  return sim;
}

/** Runs an AI-driven match for `ticks` and returns the hash parts at every 100th tick. */
function runAI(cfg: MatchConfig, ticks: number): string[] {
  const sim = new Simulation(cfg);
  const ids = [...cfg.players].sort((a, b) => a.slot - b.slot).map((p) => p.id);
  const bots = ids.map((id) => new AIController(sim, id, 'hard'));
  const seq = ids.map(() => 0);
  const out: string[] = [];
  let pending: GameCommand[] = [];
  for (let t = 0; t <= ticks; t++) {
    sim.step(pending);
    if (t % 100 === 0) out.push(sim.stateHashParts().join('.'));
    pending = [];
    bots.forEach((bot, i) => {
      for (const c of bot.update()) pending.push({ ...c, seq: seq[i]++, playerId: bot.playerId, tick: t + 1 } as GameCommand);
    });
    pending.sort(compareCommands);
  }
  return out;
}

export function checkAlliances(): void {
  // 4 nations / 2 blocs (interleaved slots) -> groups {0,2} and {1,3}.
  const blocs4 = ['atlantic', 'eurasian', 'atlantic', 'eurasian'];
  const sim = expectGroups('4 nations / 2 blocs', makeConfig(blocs4, 'blocs'), [0, 1, 0, 1]);
  expectGroups('4 nations / 2 blocs, locked', makeConfig(blocs4, 'locked'), [0, 1, 0, 1]);
  const shuffled = makeConfig(blocs4, 'blocs');
  shuffled.players = [shuffled.players[2], shuffled.players[0], shuffled.players[3], shuffled.players[1]];
  expectGroups('4 nations / 2 blocs, shuffled players', shuffled, [0, 1, 0, 1]);
  expectGroups('4 nations / 2 blocs, blocks of slots', makeConfig(['eurasian', 'eurasian', 'atlantic', 'atlantic'], 'blocs'), [0, 0, 2, 2]);
  expectGroups('first bloc member not at index 0', makeConfig([null, 'x', 'x', 'y'], 'blocs'), [0, 1, 1, 3]);

  // 'open', absent and invalid modes: everyone solo; '' / null / absent blocId = no bloc.
  expectGroups('open', makeConfig(blocs4, 'open'), [0, 1, 2, 3]);
  expectGroups('diplomacy absent', makeConfig(blocs4), [0, 1, 2, 3]);
  expectGroups('diplomacy invalid', makeConfig(blocs4, 'chaos'), [0, 1, 2, 3]);
  expectGroups('no blocIds', makeConfig(['', null, undefined, ''], 'blocs'), [0, 1, 2, 3]);
  if (new Simulation(makeConfig(blocs4, 'chaos')).state.diplomacy !== 'open') fail('alliances: invalid diplomacy should become open');

  // Cap: n=5 -> 3. A 4-member bloc keeps its 3 lowest slots; the highest-slot member starts solo.
  const capSim = expectGroups('cap 3 of 4', makeConfig(['a', 'a', 'b', 'a', 'a'], 'blocs'), [0, 0, 2, 0, 4]);
  if (capSim.state.maxAllianceSize !== 3) fail(`alliances: maxAllianceSize for 5 nations is ${capSim.state.maxAllianceSize}, expected 3`);
  // Two excess members start solo (not a second group of the same bloc).
  expectGroups('cap 2 of 4', makeConfig(['a', 'a', 'a', 'a'], 'blocs'), [0, 0, 2, 3]);
  for (const [n, cap] of [[2, 1], [3, 2], [4, 2], [5, 3], [8, 4]] as const) {
    const got = new Simulation(makeConfig(new Array<string>(n).fill('a'), 'blocs')).state.maxAllianceSize;
    if (got !== cap) fail(`alliances: maxAllianceSize(${n}) = ${got}, expected ${cap}`);
  }

  // Fresh state.
  const st = sim.state;
  for (const p of st.players) {
    if (p.leaveAtTick !== -1 || p.abandonedAtTick !== -1 || p.lastSellTick !== -1) fail(`alliances: ${p.id} has non-default tick fields`);
    if (p.joinedTick !== 0 || p.rejoinCooldownUntil !== 0 || p.alliancesFormed !== 0 || p.alliancesLeft !== 0) fail(`alliances: ${p.id} has non-default counters`);
  }
  if (st.proposalExpiry.length !== 16 || st.pairCooldownUntil.length !== 16) fail('alliances: pair tables are not n*n');
  if (st.proposalExpiry.some((v) => v !== 0) || st.pairCooldownUntil.some((v) => v !== 0)) fail('alliances: pair tables not empty');
  if (st.winnerMask !== 0 || st.winnerId !== null) fail('alliances: winnerMask set before the match ended');

  // Predicates follow the groups.
  const [a, b, c, d] = st.players.map((p) => p.id);
  if (!sim.isAllied(a, c) || !sim.isAllied(c, a) || !sim.isAllied(b, d)) fail('alliances: bloc mates are not allied');
  if (sim.isAllied(a, b) || sim.isAllied(c, d)) fail('alliances: different blocs are allied');
  if (sim.isHostile(a, c) || sim.isHostile(d, b) || !sim.isHostile(a, b) || !sim.isHostile(b, c)) fail('alliances: isHostile does not follow the groups');
  if (!sim.sharesVision(a, c) || sim.sharesVision(a, d)) fail('alliances: sharesVision does not follow the groups');
  if (sim.isAllied(a, '') || sim.isAllied('', a) || sim.isAllied(a, 'unknown')) fail('alliances: neutral / unknown ids are allied');

  // Hash layout: 'diplomacy' appended after the five M1.0 parts; only it (and 'derived', which
  // covers the shared fog) differs between blocs and open at construction.
  const di = STATE_HASH_PARTS.indexOf('diplomacy');
  if (di !== 5) fail("alliances: 'diplomacy' is not the sixth hash part");
  const dv = STATE_HASH_PARTS.indexOf('derived');
  const hb = sim.stateHashParts();
  const ho = new Simulation(makeConfig(blocs4, 'open')).stateHashParts();
  if (hb.length !== SIM_HASH_PART_COUNT) fail('alliances: stateHashParts length does not match SIM_HASH_PART_COUNT');
  STATE_HASH_PARTS.slice(0, SIM_HASH_PART_COUNT).forEach((name, i) => {
    if (i !== di && i !== dv && hb[i] !== ho[i]) fail(`alliances: part '${name}' differs between blocs and open at construction`);
  });
  if (hb[di] === ho[di]) fail("alliances: 'diplomacy' part does not reflect the starting groups");
  // blocId itself is config, not hashed: renaming the blocs (same grouping) keeps every part.
  const renamed = new Simulation(makeConfig(['p', 'q', 'p', 'q'], 'blocs')).stateHashParts();
  if (renamed.join('.') !== hb.join('.')) fail('alliances: blocId names leaked into the state hash');

  // Determinism of a blocs match: two runs, and a run from a shuffled players array.
  const cfgRun = makeConfig(blocs4, 'blocs', 4242);
  const r1 = runAI(cfgRun, 1500);
  const r2 = runAI(JSON.parse(JSON.stringify(cfgRun)) as MatchConfig, 1500);
  const shuffledRun = { ...cfgRun, players: [cfgRun.players[3], cfgRun.players[1], cfgRun.players[0], cfgRun.players[2]] };
  const r3 = runAI(shuffledRun, 1500);
  for (let i = 0; i < r1.length; i++) {
    if (r1[i] !== r2[i] || r1[i] !== r3[i]) fail(`alliances: blocs AI run diverged at tick ${i * 100}`);
  }

  // Nation limit (winnerMask is a 16-bit mask).
  let threw = false;
  try {
    new Simulation(makeConfig(new Array<string>(MAX_NATIONS + 1).fill('a'), 'blocs'));
  } catch {
    threw = true;
  }
  if (!threw) fail(`alliances: more than ${MAX_NATIONS} nations was accepted`);
  new Simulation(makeConfig(new Array<string>(MAX_NATIONS).fill('a'), 'blocs'));

  console.log('alliances: starting groups, cap, predicates, diplomacy hash part and blocs determinism ok');
}
