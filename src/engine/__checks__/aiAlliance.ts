/**
 * AI alliance awareness (backlog M4.4, design (g)):
 * - AI-vs-AI 'blocs' match (2 vs 2, Hard): no AI ever orders an attack on, fires a damaging power
 *   next to, or lands a damage call on an allied nation's entity, while the blocs do fight each
 *   other; two runs of the same config end on an identical state hash (every tick compared);
 * - 'open' diplomacy: bloc mates ally by think 3 (not before: the policy waits for think 3) and
 *   nations of different blocs stay hostile;
 * - proposal answers: a bloc-aligned AI declines an outsider (pair cooldown), a non-aligned AI
 *   accepts the strongest live proposer; 'locked' and legacy free-for-all AIs never send a
 *   diplomacy command;
 * - ally assist: an AI's home army engages enemies at an allied construction yard within 24 tiles,
 *   and does not without the alliance;
 * - power targeting skips a cluster next to allied entities;
 * - subsystems follow the seat's role mask, re-read on every think.
 */

import { compareCommands, type GameCommand, type MatchConfig, type PlayerId } from '@/shared/types';
import { ALL_ROLES, ROLE_MILITARY, ROLE_MINING, ROLE_PREMIER, ROLE_PRESIDENT } from '@/shared/roles';
import { SUBTILES_PER_TILE as S } from '@/config/units';
import { unitDuty } from '@/config/roles';
import { AI_ALLY_ASSIST_RADIUS_TILES, AI_BASE_RADIUS_TILES, AI_DIFFICULTIES, AI_PARTNER_HOME_GUARD, AI_PROPOSE_FROM_THINK, AI_REPROPOSE_GAP_TICKS } from '@/config/ai';
import { PROPOSAL_TTL } from '../constants';
import { Simulation } from '../Simulation';
import { AIController, aiDiplomacyStance, type AIDifficulty } from '../ai/AIController';
import type { Entity, PlayerState } from '../types';

function fail(msg: string): never {
  console.error(`FAIL: aiAlliance: ${msg}`);
  process.exit(1);
}

type SimPrivate = {
  damage: (t: Entity, dmg: number, source?: Entity | null, byPlayer?: PlayerId | null) => void;
  footprintError: (p: PlayerState, x: number, y: number, w: number, h: number, ignoreId: number) => string | null;
  placeStructure: (p: PlayerState, def: unknown, x: number, y: number, complete: boolean) => Entity;
  spawnUnitNear: (p: PlayerState, def: unknown, near: Entity) => Entity;
  st: { tick: number };
};
const priv = (sim: Simulation) => sim as unknown as SimPrivate;
const thinksOf = (ai: AIController) => (ai as unknown as { thinks: number }).thinks;

type Nation = { id: string; countryId: string; blocId?: string | null };

function config(seed: number, diplomacy: MatchConfig['diplomacy'], nations: Nation[]): MatchConfig {
  return {
    matchId: 'AIALLY',
    matchSeed: seed,
    tickRateHz: 20,
    inputDelayTicks: 3,
    mapId: 'random',
    ...(diplomacy ? { diplomacy } : {}),
    players: nations.map((n, i) => ({ id: n.id, name: n.id.toUpperCase(), slot: i, countryId: n.countryId, blocId: n.blocId ?? null })),
  };
}

function yardOf(sim: Simulation, owner: string): Entity {
  return sim.state.entities.find((e) => e.ownerId === owner && e.typeId === 'construction_yard' && e.hp > 0) ?? fail(`${owner} has no yard`);
}

/** One tick: every bot thinks on the current state, its commands run on the next tick (plus `extra`). */
function stepBots(sim: Simulation, bots: AIController[], extra: GameCommand[] = [], onCmd?: (bot: AIController, c: GameCommand) => void): GameCommand[] {
  const all: GameCommand[] = [...extra];
  for (const bot of bots) {
    bot.update().forEach((c, i) => {
      const cmd = { ...c, seq: i, playerId: bot.playerId, tick: sim.tick + 1 } as GameCommand;
      onCmd?.(bot, cmd);
      all.push(cmd);
    });
  }
  all.sort(compareCommands);
  sim.step(all);
  return all;
}

const DIPLOMACY_TYPES = new Set(['PROPOSE_ALLIANCE', 'RESPOND_ALLIANCE', 'CANCEL_PROPOSAL', 'VETO_PROPOSAL', 'LEAVE_ALLIANCE', 'ASSIGN_ROLE']);

// ---------------------------------------------------------------------------------------------
// 1. AI-vs-AI blocs: never damages allies; identical across runs.
// ---------------------------------------------------------------------------------------------

const BLOC_NATIONS: Nation[] = [
  { id: 'us', countryId: 'usa', blocId: 'atlantic_pacific' },
  { id: 'ru', countryId: 'russia', blocId: 'eurasian' },
  { id: 'uk', countryId: 'united_kingdom', blocId: 'atlantic_pacific' },
  { id: 'cn', countryId: 'china', blocId: 'eurasian' },
];
const BLOC_TICKS = 9000;

function runBlocs(seed: number): { hashes: number[]; hostileHits: number } {
  const sim = new Simulation(config(seed, 'blocs', BLOC_NATIONS));
  if (!sim.isAllied('us', 'uk') || !sim.isAllied('ru', 'cn') || sim.isAllied('us', 'ru')) fail('blocs: starting alliances are not 2 vs 2');
  const p = priv(sim);
  const original = p.damage.bind(sim);
  let hostileHits = 0;
  p.damage = (t, dmg, source = null, byPlayer = source?.ownerId ?? null) => {
    if (byPlayer !== null && byPlayer !== t.ownerId && t.ownerId !== '' && dmg > 0) {
      if (!sim.isHostile(byPlayer, t.ownerId)) fail(`blocs seed ${seed}: ${byPlayer} damaged its ally ${t.ownerId} (entity ${t.id}) at tick ${sim.tick}`);
      hostileHits++;
    }
    original(t, dmg, source, byPlayer);
  };
  const diffs: AIDifficulty[] = ['hard', 'hard', 'hard', 'hard'];
  const bots = BLOC_NATIONS.map((n, i) => new AIController(sim, n.id, diffs[i]));
  const hashes: number[] = [];
  const check = (bot: AIController, c: GameCommand) => {
    if (c.type === 'ATTACK' || (c.type === 'MOVE' && c.attackMove)) {
      // Waves are attack-moves (SIM_VERSION 37): the structure on the target tile is the target.
      const t = c.type === 'ATTACK' ? sim.getEntity(c.targetId) : sim.getEntity(sim.state.structureGrid[c.target.y * sim.state.width + c.target.x]);
      if (t && t.ownerId !== bot.nationId && sim.isAllied(bot.nationId, t.ownerId) && !sim.isHostile(bot.nationId, t.ownerId)) {
        fail(`blocs seed ${seed}: ${bot.nationId} ordered an attack on its ally ${t.ownerId} at tick ${sim.tick}`);
      }
    } else if (c.type === 'USE_POWER') {
      const me = sim.getPlayer(bot.nationId);
      const all = [...me.techTree.supportPowers, me.techTree.superweapon];
      const def = all.find((x) => x.id === c.powerId);
      if (def && (def.kind === 'strike' || def.kind === 'damage_over_time')) {
        const keep = (def.radiusTiles + 1) * S;
        const cx = c.target.x * S + (S >> 1);
        const cy = c.target.y * S + (S >> 1);
        for (const e of sim.state.entities) {
          if (e.hp <= 0 || e.transportId !== null || e.ownerId === bot.nationId || !sim.isAllied(bot.nationId, e.ownerId)) continue;
          if ((e.x - cx) ** 2 + (e.y - cy) ** 2 <= keep * keep) fail(`blocs seed ${seed}: ${bot.nationId} aimed ${def.id} next to its ally's entity ${e.id}`);
        }
      }
    } else if (DIPLOMACY_TYPES.has(c.type) && c.type !== 'RESPOND_ALLIANCE' && c.type !== 'PROPOSE_ALLIANCE') {
      fail(`blocs seed ${seed}: an AI sent ${c.type}`);
    }
  };
  for (let t = 0; t < BLOC_TICKS && sim.state.phase === 'running'; t++) {
    stepBots(sim, bots, [], check);
    if (sim.tick % 100 === 0) hashes.push(sim.checksum());
  }
  hashes.push(sim.checksum());
  return { hashes, hostileHits };
}

function checkBlocs(): void {
  for (const seed of [5, 99]) {
    const a = runBlocs(seed);
    if (a.hostileHits === 0) fail(`blocs seed ${seed}: the blocs never fought (no hostile damage)`);
    const b = runBlocs(seed);
    if (a.hashes.length !== b.hashes.length || a.hashes.some((h, i) => h !== b.hashes[i])) fail(`blocs seed ${seed}: two runs diverged`);
  }
}

// ---------------------------------------------------------------------------------------------
// 2. 'open' diplomacy: bloc mates ally by think 3.
// ---------------------------------------------------------------------------------------------

function checkOpenAllyByThink3(): void {
  for (const diff of ['easy', 'normal', 'hard'] as AIDifficulty[]) {
    const nations: Nation[] = [...BLOC_NATIONS, { id: 'br', countryId: 'brazil', blocId: null }];
    const sim = new Simulation(config(17, 'open', nations));
    const bots = nations.map((n) => new AIController(sim, n.id, diff));
    for (const n of nations) if (sim.allianceMembers(n.id).length !== 1) fail('open: a nation did not start solo');
    const pairs: [string, string][] = [
      ['us', 'uk'],
      ['ru', 'cn'],
    ];
    let proposedEarly = false;
    for (let t = 0; t < 2000; t++) {
      stepBots(sim, bots, [], (bot, c) => {
        if (c.type === 'PROPOSE_ALLIANCE' && thinksOf(bot) < AI_PROPOSE_FROM_THINK) proposedEarly = true;
        if (c.type === 'PROPOSE_ALLIANCE' && bot.nationId === 'br') fail('open: a non-aligned AI proposed');
      });
      for (const [a, b] of pairs) {
        const ba = bots[nations.findIndex((n) => n.id === a)];
        const bb = bots[nations.findIndex((n) => n.id === b)];
        // Commands of think k run on the next tick: once both bloc mates have had think 3 and that
        // tick has run, they must be allied.
        if (thinksOf(ba) >= AI_PROPOSE_FROM_THINK && thinksOf(bb) >= AI_PROPOSE_FROM_THINK) {
          const lastThink3 = Math.max(thinksOf(ba), thinksOf(bb));
          if (lastThink3 > AI_PROPOSE_FROM_THINK && !sim.isAllied(a, b)) fail(`open (${diff}): ${a} and ${b} are not allied after think 3`);
        } else if (sim.isAllied(a, b)) fail(`open (${diff}): ${a} and ${b} allied before think 3`);
      }
    }
    if (proposedEarly) fail(`open (${diff}): an AI proposed before think ${AI_PROPOSE_FROM_THINK}`);
    for (const [a, b] of pairs) if (!sim.isAllied(a, b)) fail(`open (${diff}): ${a} and ${b} never allied`);
    if (sim.isAllied('us', 'ru') || sim.isAllied('uk', 'cn') || sim.allianceMembers('br').length !== 1) fail(`open (${diff}): nations of different blocs allied`);
  }
}

// ---------------------------------------------------------------------------------------------
// 2b. One offer at a time (playtest 5, SIM_VERSION 32): with two silent human bloc mates the AI
// never has two live proposals, so the humans cannot race to accept and shut each other out.
// ---------------------------------------------------------------------------------------------

function checkOneProposalAtATime(): void {
  const nations: Nation[] = [
    { id: 'ai', countryId: 'russia', blocId: 'eurasian' },
    { id: 'h1', countryId: 'china', blocId: 'eurasian' },
    { id: 'h2', countryId: 'iran', blocId: 'eurasian' },
  ];
  const sim = new Simulation(config(23, 'open', nations));
  const bot = new AIController(sim, 'ai', 'normal');
  let proposals = 0;
  for (let t = 0; t < 3000; t++) {
    stepBots(sim, [bot], [], (_b, c) => {
      if (c.type === 'PROPOSE_ALLIANCE') proposals++;
    });
    const live = ['h1', 'h2'].filter((h) => sim.proposalTicksLeft('ai', h) > 0).length;
    if (live > 1) fail(`one offer: the AI had ${live} live proposals at tick ${sim.tick}`);
  }
  if (proposals === 0) fail('one offer: the AI never proposed to a human bloc mate');
}

/**
 * Playtest 7 (SIM_VERSION 43): the AI's first offer goes to the weakest human bloc mate, ties in a
 * seed-rotated order, never always the lowest index (the host got every offer and the guest was left
 * 1 vs 2). Equal humans: over a few seeds both get the first offer. A weakened human gets it.
 */
function checkProposalTarget(): void {
  const nations: Nation[] = [
    { id: 'ai', countryId: 'russia', blocId: 'eurasian' },
    { id: 'h1', countryId: 'china', blocId: 'eurasian' },
    { id: 'h2', countryId: 'china', blocId: 'eurasian' },
  ];
  const firstOffer = (seed: number, weaken?: string): string => {
    const sim = new Simulation(config(seed, 'open', nations));
    if (weaken) for (const e of sim.state.entities as Entity[]) if (e.ownerId === weaken && e.kind === 'unit') e.hp = 0;
    const bot = new AIController(sim, 'ai', 'normal');
    let to: string | null = null;
    for (let t = 0; t < 2000 && !to; t++) {
      stepBots(sim, [bot], [], (_b, c) => {
        if (c.type === 'PROPOSE_ALLIANCE' && !to) to = (c as { to: string }).to;
      });
    }
    return to ?? fail(`proposal target: no offer (seed ${seed})`);
  };
  const targets = new Set([1, 2, 3, 4, 5, 6].map((seed) => firstOffer(seed)));
  if (targets.size !== 2) fail(`proposal target: equal humans, but every seed offered to ${[...targets].join(', ')}`);
  for (const seed of [1, 2]) {
    if (firstOffer(seed, 'h1') !== 'h1') fail(`proposal target: the weakened h1 did not get the offer (seed ${seed})`);
    if (firstOffer(seed, 'h2') !== 'h2') fail(`proposal target: the weakened h2 did not get the offer (seed ${seed})`);
  }
}

/**
 * Playtest 9 (SIM_VERSION 56): while the AI's own offer is live, a direct proposal from the other
 * human waits. Before, the AI accepted it at once and the human it had offered to was shut out
 * (1 vs 2 at 0:16). The offered human can still accept; if it lets the offer lapse, the waiting
 * proposal is accepted.
 */
function checkOfferNotJumped(): void {
  const nations: Nation[] = [
    { id: 'h1', countryId: 'china', blocId: 'eurasian' },
    { id: 'ai', countryId: 'russia', blocId: 'eurasian' },
    { id: 'h2', countryId: 'iran', blocId: 'eurasian' },
  ];
  for (const answer of [true, false]) {
    const sim = new Simulation(config(5, 'open', nations));
    const bot = new AIController(sim, 'ai', 'easy');
    let offer: string | null = null;
    while (!offer && sim.tick < 2000) {
      stepBots(sim, [bot], [], (_b, c) => {
        if (c.type === 'PROPOSE_ALLIANCE') offer = (c as { to: string }).to;
      });
    }
    if (!offer) fail('offer not jumped: the AI never proposed');
    const offered: string = offer;
    const other = offered === 'h1' ? 'h2' : 'h1';
    for (let t = 0; t < 200; t++) stepBots(sim, [bot]); // the playtest's proposal came ~10 s after the offer
    stepBots(sim, [bot], [{ type: 'PROPOSE_ALLIANCE', to: 'ai', seq: 0, playerId: other, tick: sim.tick + 1 } as GameCommand]);
    for (let t = 0; t < 200; t++) stepBots(sim, [bot]);
    if (sim.isAllied('ai', other)) fail(`offer not jumped: the AI accepted ${other} while its offer to ${offered} was live`);
    if (sim.proposalTicksLeft('ai', offered) <= 0) fail('offer not jumped: the AI offer vanished');
    if (answer) {
      stepBots(sim, [bot], [{ type: 'RESPOND_ALLIANCE', from: 'ai', accept: true, seq: 0, playerId: offered, tick: sim.tick + 1 } as GameCommand]);
      if (!sim.isAllied('ai', offered)) fail('offer not jumped: the offered human could not accept');
    } else {
      while (sim.proposalTicksLeft('ai', offered) > 0) stepBots(sim, [bot]);
      for (let t = 0; t < 100; t++) stepBots(sim, [bot]);
      if (!sim.isAllied('ai', other)) fail('offer not jumped: after the offer lapsed, the waiting proposal was not accepted');
    }
  }
}

/**
 * Playtest 11 (SIM_VERSION 63): an ignored offer lapses and the AI waits AI_REPROPOSE_GAP_TICKS before
 * it asks again (it re-proposed 2 s after the lapse: a toast every minute for a player staying solo).
 */
function checkReproposeGap(): void {
  const nations: Nation[] = [
    { id: 'ai', countryId: 'russia', blocId: 'eurasian' },
    { id: 'h1', countryId: 'china', blocId: 'eurasian' },
    { id: 'h2', countryId: 'iran', blocId: 'eurasian' },
  ];
  const sim = new Simulation(config(5, 'open', nations));
  const bot = new AIController(sim, 'ai', 'normal');
  const at: number[] = [];
  const horizon = 2 * (PROPOSAL_TTL + AI_REPROPOSE_GAP_TICKS) + 1200;
  while (sim.tick < horizon) {
    stepBots(sim, [bot], [], (_b, c) => {
      if (c.type === 'PROPOSE_ALLIANCE') at.push(c.tick);
    });
  }
  if (at.length < 2) fail(`repropose gap: the AI asked ${at.length} time(s) in ${horizon} ticks (it should ask again after the gap)`);
  for (let i = 1; i < at.length; i++)
    if (at[i] - at[i - 1] < PROPOSAL_TTL + AI_REPROPOSE_GAP_TICKS) fail(`repropose gap: offers at ticks ${at[i - 1]} and ${at[i]} (gap ${at[i] - at[i - 1]})`);
}

// ---------------------------------------------------------------------------------------------
// 3. Answers to proposals; 'locked' and free-for-all send nothing.
// ---------------------------------------------------------------------------------------------

function checkResponses(): void {
  // a (human, Atlantic–Pacific), b (AI, Eurasian), c (AI, non-aligned), d (human, Atlantic–Pacific).
  const nations: Nation[] = [
    { id: 'a', countryId: 'usa', blocId: 'atlantic_pacific' },
    { id: 'b', countryId: 'russia', blocId: 'eurasian' },
    { id: 'c', countryId: 'brazil', blocId: null },
    { id: 'd', countryId: 'united_kingdom', blocId: 'atlantic_pacific' },
  ];
  const sim = new Simulation(config(3, 'open', nations));
  const bots = [new AIController(sim, 'b', 'normal'), new AIController(sim, 'c', 'normal')];
  const human = (id: string, c: Record<string, unknown>, seq = 0) => ({ ...c, seq, playerId: id, tick: sim.tick + 1 }) as GameCommand;
  if (aiDiplomacyStance(sim, 'b', 'a') !== 'declines_outsiders' || aiDiplomacyStance(sim, 'c', 'a') !== 'accepts_strongest') fail('stance: wrong policy hint');
  if (aiDiplomacyStance(sim, 'b', 'b') !== 'accepts_bloc') fail('stance: bloc mate hint');
  // d is clearly stronger than a.
  const dp = sim.getPlayer('d');
  for (let k = 0; k < 6; k++) priv(sim).spawnUnitNear(dp, dp.techTree.units.light_tank, yardOf(sim, 'd'));
  stepBots(sim, bots, [
    human('a', { type: 'PROPOSE_ALLIANCE', to: 'b' }),
    human('a', { type: 'PROPOSE_ALLIANCE', to: 'c' }, 1),
    human('d', { type: 'PROPOSE_ALLIANCE', to: 'c' }),
  ]);
  if (sim.proposalTicksLeft('a', 'b') <= 0 || sim.proposalTicksLeft('a', 'c') <= 0 || sim.proposalTicksLeft('d', 'c') <= 0) fail('responses: setup proposals not live');
  for (let t = 0; t < 120; t++) stepBots(sim, bots);
  if (sim.proposalTicksLeft('a', 'b') > 0 || sim.isAllied('a', 'b')) fail('responses: the Eurasian AI did not decline an outsider');
  if (sim.pairCooldownTicks('a', 'b') <= 0) fail('responses: the decline set no pair cooldown');
  if (!sim.isAllied('c', 'd')) fail('responses: the non-aligned AI did not accept the strongest proposer');
  if (sim.isAllied('a', 'c') || sim.proposalTicksLeft('a', 'c') > 0) fail('responses: the weaker proposal is still open or accepted');

  // 'locked' blocs and the legacy free-for-all: the AI never sends a diplomacy command.
  for (const [mode, ns] of [
    ['locked', BLOC_NATIONS],
    [undefined, BLOC_NATIONS.map((n) => ({ ...n, blocId: null }))],
  ] as [MatchConfig['diplomacy'], Nation[]][]) {
    const s2 = new Simulation(config(8, mode, ns));
    const b2 = ns.map((n) => new AIController(s2, n.id, 'hard'));
    for (let t = 0; t < 1500; t++) {
      stepBots(s2, b2, [], (_b, c) => {
        if (DIPLOMACY_TYPES.has(c.type)) fail(`${mode ?? 'free-for-all'}: an AI sent ${c.type}`);
      });
    }
  }
}

// ---------------------------------------------------------------------------------------------
// 4. Ally assist and 5. power targeting.
// ---------------------------------------------------------------------------------------------

/** Places a completed structure of `p` on the first free spot on a ring `dist` tiles from `near`. */
function placeAt(sim: Simulation, p: PlayerState, id: string, near: Entity, minDist: number, maxDist: number): Entity {
  const def = p.techTree.structures[id] ?? fail(`${p.id} has no ${id}`);
  const x0 = Math.floor(near.x / S);
  const y0 = Math.floor(near.y / S);
  for (let r = minDist; r <= maxDist; r++)
    for (let dy = -r; dy <= r; dy++)
      for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r || dx * dx + dy * dy > maxDist * maxDist) continue;
        if (priv(sim).footprintError(p, x0 + dx, y0 + dy, def.footprint.w, def.footprint.h, -1) === null) {
          return priv(sim).placeStructure(p, def, x0 + dx, y0 + dy, true);
        }
      }
  return fail(`no room for ${p.id}'s ${id}`);
}

const ALLY_NATIONS: Nation[] = [
  { id: 'a', countryId: 'usa', blocId: 'atlantic_pacific' },
  { id: 'b', countryId: 'united_kingdom', blocId: 'atlantic_pacific' },
  { id: 'c', countryId: 'russia', blocId: 'eurasian' },
];

function centre(e: Entity): { x: number; y: number } {
  return { x: e.x + ((e.tileW * S) >> 1), y: e.y + ((e.tileH * S) >> 1) };
}

/** True when a's AI orders an attack on the intruders at b's forward yard (alliance or not). */
function assistRun(diplomacy: MatchConfig['diplomacy']): boolean {
  const sim = new Simulation(config(21, diplomacy, ALLY_NATIONS));
  const a = sim.getPlayer('a');
  const b = sim.getPlayer('b');
  const c = sim.getPlayer('c');
  const yardA = yardOf(sim, 'a');
  // b's forward yard: beyond a's base radius, within the assist radius.
  const fwd = placeAt(sim, b, 'construction_yard', yardA, AI_BASE_RADIUS_TILES + 3, AI_ALLY_ASSIST_RADIUS_TILES - 3);
  for (let k = 0; k < 6; k++) priv(sim).spawnUnitNear(a, a.techTree.units.light_tank, yardA);
  const ya = centre(yardA);
  const intruders: Entity[] = [];
  for (let k = 0; k < 8 && intruders.length < 2; k++) {
    const u = priv(sim).spawnUnitNear(c, c.techTree.units.rifleman, fwd);
    if ((u.x - ya.x) ** 2 + (u.y - ya.y) ** 2 > (AI_BASE_RADIUS_TILES * S) ** 2) intruders.push(u);
    else u.hp = 0;
  }
  if (intruders.length === 0) fail('assist: no intruder outside the own base radius');
  const ids = new Set(intruders.map((u) => u.id));
  const ai = new AIController(sim, 'a', 'normal');
  let assisted = false;
  for (let t = 0; t < 60; t++) {
    // Before the first attack wave: only base defence can send the army out.
    stepBots(sim, [ai], [], (_b, cmd) => {
      if (cmd.type === 'ATTACK' && ids.has(cmd.targetId)) assisted = true;
      // Defenders attack-move to the intruder's tile (SIM_VERSION 39).
      if (cmd.type === 'MOVE' && cmd.attackMove && intruders.some((u) => Math.floor(u.x / S) === cmd.target.x && Math.floor(u.y / S) === cmd.target.y)) assisted = true;
    });
  }
  return assisted;
}

function checkAllyAssist(): void {
  if (!assistRun('blocs')) fail('assist: the AI ignored enemies at an allied yard within the assist radius');
  if (assistRun(undefined)) fail('assist: the AI defended a non-allied yard');
}

/**
 * Playtest 7 (SIM_VERSION 43): a partner AI (allied with a human) sends its spare army, all but
 * AI_PARTNER_HOME_GUARD units, to its human ally's fight away from home; a non-partner does not.
 */
function partnerJoins(humans: ReadonlySet<string> | undefined): { sent: number; to: { x: number; y: number } | null; front: { x: number; y: number } } {
  const sim = new Simulation(config(31, 'blocs', ALLY_NATIONS));
  const a = sim.getPlayer('a'); // the partner AI
  const b = sim.getPlayer('b'); // the human ally
  const yardA = yardOf(sim, 'a');
  const tank = a.techTree.units.light_tank ?? fail('no light tank');
  for (let i = 0; i < 12; i++) priv(sim).spawnUnitNear(a, tank, yardA);
  // The human's unit fights far from its own spawn, at c's yard.
  const yardC = yardOf(sim, 'c');
  const fighter = priv(sim).spawnUnitNear(b, b.techTree.units.light_tank ?? fail('no tank for b'), yardC);
  const front = { x: Math.floor(fighter.x / S), y: Math.floor(fighter.y / S) };
  const bot = new AIController(sim, 'a', 'easy', humans);
  const armyIds = new Set(sim.state.entities.filter((e) => e.ownerId === 'a' && e.kind === 'unit').map((e) => e.id));
  let sent = 0;
  let to: { x: number; y: number } | null = null;
  for (let t = 0; t < 200 && !to; t++) {
    fighter.lastFireTick = sim.tick;
    fighter.lastFireTargetId = yardC.id;
    stepBots(sim, [bot], [], (_b, c) => {
      if (c.type !== 'MOVE' || !(c as { attackMove?: boolean }).attackMove) return;
      const ids = (c as { unitIds: number[] }).unitIds.filter((id) => armyIds.has(id));
      if (ids.length >= 3) {
        sent = ids.length;
        to = (c as unknown as { target: { x: number; y: number } }).target;
      }
    });
  }
  return { sent, to, front };
}

function checkPartnerJoinsFight(): void {
  const run = partnerJoins(new Set(['b']));
  if (!run.to) fail('partner: the partner AI never joined its human ally\'s fight');
  if (run.to.x !== run.front.x || run.to.y !== run.front.y) fail(`partner: sent to ${JSON.stringify(run.to)}, not the fight at ${JSON.stringify(run.front)}`);
  const army = 12 + sim0StartArmy();
  if (run.sent < army - AI_PARTNER_HOME_GUARD - 2 || run.sent > army - AI_PARTNER_HOME_GUARD) fail(`partner: sent ${run.sent} of about ${army}, guard ${AI_PARTNER_HOME_GUARD}`);
  if (partnerJoins(undefined).to) fail('partner: an AI with no human ally joined a fight');
}

/**
 * Playtest 8 (SIM_VERSION 49): a Recruit partner (allied with an idle human, against a Regular AI)
 * keeps its army within partnerMaxArmy (plus units already in production) and sends no attack waves
 * of its own; before, its surplus lifted every cap (72+ units) and it won matches on its own.
 */
function checkRecruitPartnerStaysSmall(): void {
  const sim = new Simulation(config(11, 'blocs', ALLY_NATIONS));
  const humans = new Set(['b']);
  const partner = new AIController(sim, 'a', 'easy', humans);
  const enemy = new AIController(sim, 'c', 'medium', humans);
  const cap = AI_DIFFICULTIES.easy.partnerMaxArmy;
  let most = 0;
  const army = () => sim.state.entities.filter((e) => e.ownerId === 'a' && e.kind === 'unit' && e.hp > 0 && e.cargoCapacity === 0 && e.typeId !== 'mcv' && !!sim.getUnitDef(e)?.weapon).length;
  // Only while the human ally stands (SIM_VERSION 54: the Medium enemy's larger waves can now defeat
  // the idle human before 9 minutes, after which 'a' is no longer a partner and may attack).
  for (let t = 0; t < 20 * 60 * 9 && !sim.getPlayer('a').defeated && !sim.getPlayer('b').defeated; t++) {
    stepBots(sim, [partner, enemy]);
    most = Math.max(most, army());
  }
  if (most < AI_DIFFICULTIES.easy.maxArmy) fail(`recruit partner: built only ${most} units (it should still spend its surplus)`);
  if (most > cap + 2) fail(`recruit partner: fielded ${most} combat units, cap ${cap}`);
  const waves = (partner as unknown as { wavesSent: number }).wavesSent;
  if (waves !== 0) fail(`recruit partner: sent ${waves} attack waves of its own`);
}

/** Combat units nation 'a' starts with (the starting army is part of the partner's spare units). */
function sim0StartArmy(): number {
  const sim = new Simulation(config(31, 'blocs', ALLY_NATIONS));
  return sim.state.entities.filter((e) => e.ownerId === 'a' && e.kind === 'unit' && e.cargoCapacity === 0 && e.typeId !== 'mcv' && !!sim.getUnitDef(e)?.weapon).length;
}

function checkPowerSkipsAllies(): void {
  for (const withAllies of [true, false]) {
    const sim = new Simulation(config(21, 'blocs', ALLY_NATIONS));
    const a = sim.getPlayer('a');
    const b = sim.getPlayer('b');
    const yardA = yardOf(sim, 'a');
    const yardC = yardOf(sim, 'c');
    placeAt(sim, a, a.techTree.superweapon.requiresStructure, yardA, 3, 10);
    a.superweaponCharge = a.superweaponChargeTicks - 1;
    a.credits = 0;
    // c's only structure is its yard (its starting units are removed, so nothing fights); b's units stand beside it.
    for (const e of sim.state.entities) if (e.ownerId === 'c' && e.kind === 'unit') e.hp = 0;
    if (withAllies) for (let k = 0; k < 3; k++) priv(sim).spawnUnitNear(b, b.techTree.units.rifleman, yardC);
    // Polish loop 66/67: AI powers aim only at structures it has seen; c's base counts as seen.
    const ai = new AIController(sim, 'a', 'hard');
    const vis = sim.getVisibility('a');
    vis.fill(2);
    (ai as unknown as { noteSeenStructures: (me: PlayerState) => void }).noteSeenStructures(a);
    let fired = false;
    for (let t = 0; t < 120; t++) {
      stepBots(sim, [ai], [], (_b, cmd) => {
        if (cmd.type === 'USE_POWER' && cmd.powerId === a.techTree.superweapon.id) fired = true;
      });
    }
    const damaging = a.techTree.superweapon.kind === 'strike' || a.techTree.superweapon.kind === 'damage_over_time';
    if (!damaging) fail('setup: the superweapon is not damaging');
    if (withAllies && fired) fail('powers: the AI fired its superweapon onto a cluster next to allied units');
    if (!withAllies && !fired) fail('powers: control run never fired');
  }
}

// ---------------------------------------------------------------------------------------------
// 6. Role mask re-read every think.
// ---------------------------------------------------------------------------------------------

function checkRoleMask(): void {
  const cfg = config(4, 'blocs', ALLY_NATIONS);
  cfg.seats = [
    { id: 'ai-a0', name: 'A0', nationId: 'a', roles: ROLE_PRESIDENT | ROLE_PREMIER | ROLE_MINING, order: 0, kind: 'ai' },
    { id: 'ai-a1', name: 'A1', nationId: 'a', roles: ROLE_MILITARY, order: 1, kind: 'ai' },
  ];
  const sim = new Simulation(cfg);
  const a = sim.getPlayer('a');
  const mil = new AIController(sim, 'ai-a1', 'hard');
  const civ = new AIController(sim, 'ai-a0', 'hard');
  const seen = { milStructure: false, milUnit: false, civMilUnit: false, civStructure: false };
  for (let t = 0; t < 2500; t++) {
    stepBots(sim, [civ, mil], [], (bot, c) => {
      const isMil = bot === mil;
      if (c.type === 'BUILD_STRUCTURE' || c.type === 'REPAIR' || c.type === 'USE_POWER' || DIPLOMACY_TYPES.has(c.type)) {
        if (isMil) seen.milStructure = true;
        else if (c.type === 'BUILD_STRUCTURE') seen.civStructure = true;
      }
      if (c.type === 'BUILD_UNIT') {
        const def = a.techTree.units[c.unitTypeId];
        const duty = def ? unitDuty(def) : 0;
        if (isMil && (duty & ROLE_MILITARY) === 0) fail(`roles: the MIL seat queued ${c.unitTypeId}`);
        if (!isMil && (duty & (ROLE_PREMIER | ROLE_MINING)) === 0) fail(`roles: the PRES/PREM/MINING seat queued ${c.unitTypeId}`);
        if (isMil) seen.milUnit = true;
      }
      if (!isMil && (c.type === 'ATTACK' || c.type === 'SET_RALLY')) seen.civMilUnit = true;
    });
  }
  if (seen.milStructure) fail('roles: the MIL seat sent a PREM/PRES command');
  if (seen.civMilUnit) fail('roles: the non-MIL seat commanded the army');
  if (!seen.milUnit || !seen.civStructure) fail('roles: a seat did not run its own subsystem');
  // Re-read on every think: hand the MIL seat every role; it now builds structures too.
  const seats = sim.state.seats as unknown as { id: string; roles: number }[];
  for (const s of seats) if (s.id === 'ai-a1') s.roles = ALL_ROLES;
  for (const s of seats) if (s.id === 'ai-a0') s.roles = 0;
  const y = yardOf(sim, 'a');
  y.hp = Math.floor(y.maxHp / 2);
  a.credits = 5000;
  let builds = false;
  for (let t = 0; t < 200; t++) {
    stepBots(sim, [civ, mil], [], (bot, c) => {
      if (bot === civ) fail(`roles: a seat with no roles sent ${c.type}`);
      if (c.type === 'BUILD_STRUCTURE' || c.type === 'REPAIR') builds = true;
    });
  }
  if (!builds) fail('roles: the role mask was not re-read (the MIL seat never took over PREM work)');
}

export function checkAIAlliance(): void {
  checkResponses();
  checkOpenAllyByThink3();
  checkOneProposalAtATime();
  checkProposalTarget();
  checkOfferNotJumped();
  checkReproposeGap();
  checkAllyAssist();
  checkPartnerJoinsFight();
  checkRecruitPartnerStaysSmall();
  checkPowerSkipsAllies();
  checkRoleMask();
  checkBlocs();
  console.log('aiAlliance: no ally damage in AI-vs-AI blocs, open bloc mates ally by think 3, one AI offer at a time (to the weakest), a lapsed offer is not repeated at once, answers, ally assist, partner joins its human ally in a fight, a Recruit partner stays small, power targeting, role mask OK');
}

if (process.argv[1]?.endsWith('aiAlliance.ts')) checkAIAlliance();
