/**
 * Skirmish modes (backlog M4.5, design (g) "Skirmish"), on the pure planner in src/lib/skirmish.ts:
 * - 'ffa' (and a setup without a mode) builds the legacy config byte for byte: no diplomacy, no
 *   blocId keys, the legacy 'random' draw; partner nations are ignored;
 * - 'random' AI rows fill the side with fewer nations (ties: the side facing the player), so four
 *   random AIs make the five superpowers 2 vs 3;
 * - a partner AI nation joins the side with fewer nations (ties: the player's side);
 * - 'blocs' / 'locked' are greyed out with 5 nations on a 4-spawn map (and play as 'balanced');
 * - 'balanced' levels the sides by dropping the highest-slot excess members to solo;
 * - the planner's start preview ('ally' / not) equals the Simulation's starting alliances in every mode;
 * - determinism scenario: a balanced-blocs skirmish (player seat driven by an AI too) run through
 *   SkirmishHost twice ends on identical state hashes (sampled every 100 ticks), and no nation ever
 *   damages an ally.
 */

import type { GameCommand, MatchConfig, PlayerId } from '@/shared/types';
import { aiDisplayName } from '@/shared/aiNames';
import { PLAYABLE_COUNTRY_IDS } from '@/config/countries';
import { blocOf } from '@/config/blocs';
import {
  HUMAN_PLAYER_ID,
  SKIRMISH_PARTNER_IDS,
  effectiveSkirmishMode,
  fitSkirmishRoster,
  pinSkirmishCountries,
  planSkirmish,
  skirmishModeBlockedReason,
  skirmishOpponentNationId,
  skirmishPlayers,
  startingAllies,
  stepDifficulty,
  type SkirmishMode,
  type SkirmishSetup,
} from '@/lib/skirmish';
import { Simulation } from '../Simulation';
import { SkirmishHost } from '../SkirmishHost';
import type { Entity } from '../types';

function fail(msg: string): never {
  console.error(`FAIL: skirmishModes: ${msg}`);
  process.exit(1);
}

/** A seeded uint32 source (LCG): the planner's draws are reproducible here. */
function lcg(seed: number): () => number {
  let s = seed >>> 0;
  return () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0);
}

const AP = 'atlantic_pacific';
const EU = 'eurasian';

function setup(countryId: string, opponents: string[], extra: Partial<SkirmishSetup> = {}): SkirmishSetup {
  return {
    playerName: 'Tester',
    countryId,
    mapId: 'random',
    opponents: opponents.map((c) => ({ countryId: c, difficulty: 'normal' })),
    ...extra,
  };
}

function configOf(s: SkirmishSetup, seed: number): MatchConfig {
  const plan = planSkirmish(s, lcg(seed));
  const { players } = skirmishPlayers(s, plan);
  return {
    matchId: 'SKIRMODE',
    matchSeed: seed,
    tickRateHz: 20,
    inputDelayTicks: 1,
    mapId: s.mapId,
    players,
    ...(plan.diplomacy ? { diplomacy: plan.diplomacy } : {}),
  };
}

// 1. Free-for-all: the legacy config.
function checkFfaLegacy(): void {
  for (const mode of [undefined, 'ffa'] as const) {
    const s = setup('usa', ['random', 'china', 'random'], { mode, partners: [{ countryId: 'germany', difficulty: 'hard' }] });
    const rand = lcg(42);
    // The legacy createSkirmish loop, verbatim in behaviour.
    const legacy: MatchConfig['players'] = [{ id: 'human', name: 'Tester', slot: 0, countryId: 'usa' }];
    s.opponents.forEach((o, i) => {
      const taken = new Set(legacy.map((p) => p.countryId));
      const free = PLAYABLE_COUNTRY_IDS.filter((c) => !taken.has(c));
      const pool = free.length ? free : PLAYABLE_COUNTRY_IDS;
      const countryId = o.countryId === 'random' ? pool[rand() % pool.length] : o.countryId;
      // Names are display only (never hashed): playtest 4 batch 3 gave AIs call signs.
      legacy.push({ id: `ai-${i + 1}`, name: aiDisplayName(i + 1, o.difficulty), slot: i + 1, countryId });
    });
    const plan = planSkirmish(s, lcg(42));
    if (plan.mode !== 'ffa' || plan.diplomacy !== null) fail(`ffa (${mode}): mode ${plan.mode}, diplomacy ${plan.diplomacy}`);
    const { players, bots } = skirmishPlayers(s, plan);
    if (JSON.stringify(players) !== JSON.stringify(legacy)) fail(`ffa (${mode}): players differ from the legacy config\n${JSON.stringify(players)}\n${JSON.stringify(legacy)}`);
    if (bots.length !== 3 || bots.some((b, i) => b.playerId !== `ai-${i + 1}`)) fail('ffa: bots are not ai-1..ai-3 (the partner nation must be ignored)');
  }
}

// 2. Random rows fill the smaller side: four randoms make the five superpowers 2 vs 3.
function checkRandomSides(): void {
  for (const mode of ['open', 'balanced', 'blocs', 'locked'] as SkirmishMode[]) {
    for (const seed of [1, 2, 3, 4, 5]) {
      const s = setup('usa', ['random', 'random', 'random', 'random'], { mode });
      const preview = planSkirmish(s);
      const plan = planSkirmish(s, lcg(seed));
      const sides = plan.nations.map((n) => n.side);
      if (JSON.stringify(sides) !== JSON.stringify(preview.nations.map((n) => n.side))) fail(`${mode}: the drawn sides differ from the preview`);
      const countries = plan.nations.map((n) => n.countryId);
      if (new Set(countries).size !== 5 || PLAYABLE_COUNTRY_IDS.some((c) => !countries.includes(c))) fail(`${mode} seed ${seed}: not the five superpowers: ${countries}`);
      if (plan.nations.some((n) => n.countryId !== 'random' && blocOf(n.countryId) !== n.side)) fail(`${mode}: a random country is not on its drawn side`);
      if (sides.filter((b) => b === AP).length !== 2 || sides.filter((b) => b === EU).length !== 3) fail(`${mode}: sides are not 2 vs 3: ${sides}`);
    }
  }
  // 1 random AI faces the player.
  const one = planSkirmish(setup('russia', ['random'], { mode: 'balanced' }), lcg(9));
  if (one.nations[1].side !== AP) fail('a lone random AI does not face the player');
}

// 3. Partner nations join the side with fewer nations (ties: the player's side).
function checkPartners(): void {
  const tie = planSkirmish(setup('usa', ['random'], { mode: 'balanced', partners: [{ countryId: 'random', difficulty: 'easy' }] }), lcg(3));
  const p = tie.nations[2];
  if (p.kind !== 'partner' || p.side !== AP || p.start !== 'ally') fail(`tie: the partner did not join the player's side (${p.side}, ${p.start})`);
  if (!SKIRMISH_PARTNER_IDS.includes(p.countryId as string)) fail(`partner country ${p.countryId} is not a partner`);
  const tieRu = planSkirmish(setup('russia', ['random'], { mode: 'blocs', partners: [{ countryId: 'japan', difficulty: 'easy' }] }));
  if (tieRu.nations[2].side !== EU || tieRu.nations[2].blocId !== EU) fail('tie (russia): a partner of the other bloc did not join the player\'s side');
  const smaller = planSkirmish(setup('usa', ['russia', 'china'], { mode: 'blocs', partners: [{ countryId: 'brazil', difficulty: 'normal' }] }));
  if (smaller.nations[3].side !== AP || smaller.nations[3].start !== 'ally') fail('the partner did not join the smaller side');
  const enemy = planSkirmish(setup('usa', ['united_kingdom', 'russia'], { mode: 'locked', partners: [{ countryId: 'germany', difficulty: 'normal' }] }));
  if (enemy.nations[3].side !== EU || enemy.nations[3].start !== 'enemy') fail('the partner did not join the smaller (opposing) side');
  if (planSkirmish(setup('usa', ['random'], { mode: 'ffa', partners: [{ countryId: 'germany', difficulty: 'normal' }] })).nations.length !== 2) fail('ffa kept a partner nation');
  // Partners share the AI spawns: on a 4-spawn map 3 AIs leave no room for a partner.
  const full = planSkirmish(setup('usa', ['random', 'random', 'random'], { mode: 'balanced', mapId: 'deu', partners: [{ countryId: 'germany', difficulty: 'normal' }] }));
  if (full.nations.length !== 4 || full.nations.some((n) => n.kind === 'partner')) fail('a partner nation took a spawn the map does not have');
}

// 4. Blocs / Locked greyed out with 5 nations on 4-spawn maps.
function checkBlocsGreyed(): void {
  const five = setup('usa', ['random', 'random', 'random', 'random'], { mapId: 'deu' });
  for (const mode of ['blocs', 'locked'] as SkirmishMode[]) {
    if (!skirmishModeBlockedReason(mode, five)) fail(`${mode} is not greyed out with 5 nations on a 4-spawn map`);
    if (effectiveSkirmishMode({ ...five, mode }) !== 'balanced') fail(`${mode} on a 4-spawn map with 5 nations does not play as balanced`);
    const partner = setup('usa', ['random', 'random', 'random'], { mapId: 'deu', partners: [{ countryId: 'random', difficulty: 'normal' }] });
    if (!skirmishModeBlockedReason(mode, partner)) fail(`${mode}: a partner nation does not count toward the 5 nations`);
    if (skirmishModeBlockedReason(mode, setup('usa', ['random', 'random', 'random'], { mapId: 'deu' }))) fail(`${mode} greyed out with 4 nations on a 4-spawn map`);
    if (skirmishModeBlockedReason(mode, { ...five, mapId: 'random' })) fail(`${mode} greyed out on the 8-spawn map`);
  }
  for (const mode of ['ffa', 'open', 'balanced'] as SkirmishMode[]) if (skirmishModeBlockedReason(mode, five)) fail(`${mode} greyed out`);
  // Polish loop 20: rows a smaller map hides (4 AIs + 2 partners set on the 8-spawn map, then a
  // 4-spawn map) are trimmed, and the visible roster fits, so Blocs / Locked stay available.
  const ai = (n: number) => Array.from({ length: n }, () => ({ countryId: 'random', difficulty: 'normal' as const }));
  const fit = fitSkirmishRoster('deu', ai(4), ai(2));
  if (fit.opponents.length !== 3 || fit.partners.length !== 0) fail(`fitSkirmishRoster on a 4-spawn map kept ${fit.opponents.length} AIs + ${fit.partners.length} partners`);
  for (const mode of ['blocs', 'locked'] as SkirmishMode[]) {
    if (skirmishModeBlockedReason(mode, { mapId: 'deu', ...fit })) fail(`${mode} greyed out by AI rows the smaller map hides`);
    if (effectiveSkirmishMode({ mapId: 'deu', ...fit, mode }) !== mode) fail(`${mode} silently swapped for balanced by hidden AI rows`);
  }
  const fit2 = fitSkirmishRoster('deu', ai(1), ai(4));
  if (fit2.opponents.length !== 1 || fit2.partners.length !== 2) fail('fitSkirmishRoster: partners fill the spawns left after the opponents');
  if (fitSkirmishRoster('deu', ai(1), ai(2), true).partners.length !== 0) fail('fitSkirmishRoster kept partners in ffa');
}

// 5. Balanced levelling.
function checkBalanced(): void {
  const s = setup('russia', ['china', 'iran', 'usa', 'russia'], { mode: 'balanced' });
  const plan = planSkirmish(s);
  const got = plan.nations.map((n) => n.blocId);
  const want = [EU, EU, null, AP, null];
  if (JSON.stringify(got) !== JSON.stringify(want)) fail(`balanced: blocIds ${JSON.stringify(got)}, want ${JSON.stringify(want)}`);
  if (plan.nations[2].start !== 'solo' || plan.nations[4].start !== 'solo' || plan.nations[1].start !== 'ally') fail('balanced: start preview wrong');
  // Plain blocs keeps the roster's blocs (the sim cap of 3 drops only the 4th Eurasian nation).
  const blocs = planSkirmish({ ...s, mode: 'blocs' });
  if (JSON.stringify(blocs.nations.map((n) => n.blocId)) !== JSON.stringify([EU, EU, EU, AP, EU])) fail('blocs: blocIds changed');
  if (blocs.nations[2].start !== 'ally' || blocs.nations[4].start !== 'solo') fail('blocs: cap preview wrong');
}

// 6. The preview's starting alliances equal the Simulation's, in every mode.
function checkPreviewMatchesSim(): void {
  const rosters: Array<[string, string[], string[]]> = [
    ['usa', ['random', 'random', 'random', 'random'], []],
    ['russia', ['china', 'iran', 'usa', 'russia'], ['random']],
    ['united_kingdom', ['usa', 'random'], ['random', 'random']],
    ['iran', ['random'], ['germany']],
    ['china', ['russia', 'iran', 'china', 'random', 'random', 'usa'], []],
  ];
  for (const mode of ['ffa', 'open', 'balanced', 'blocs', 'locked'] as SkirmishMode[]) {
    rosters.forEach(([me, ai, partners], r) => {
      const s = setup(me, ai, { mode, partners: partners.map((c) => ({ countryId: c, difficulty: 'normal' })) });
      const plan = planSkirmish(s, lcg(100 + r));
      const sim = new Simulation(configOf(s, 100 + r));
      if (sim.state.diplomacy !== (plan.diplomacy ?? 'open')) fail(`${mode} roster ${r}: sim diplomacy ${sim.state.diplomacy}`);
      if (mode === 'ffa' && sim.config.diplomacy !== undefined) fail('ffa: the config carries a diplomacy mode');
      for (const n of plan.nations) {
        if (n.kind === 'human') continue;
        if (sim.isAllied(HUMAN_PLAYER_ID, n.id) !== (n.start === 'ally')) fail(`${mode} roster ${r}: ${n.id} preview ${n.start}, sim allied ${sim.isAllied(HUMAN_PLAYER_ID, n.id)}`);
        // Polish loop 21: the results screen's ally test (rematch easier / next challenge) agrees.
        if (startingAllies(sim.config, HUMAN_PLAYER_ID).has(n.id) !== (n.start === 'ally')) fail(`${mode} roster ${r}: startingAllies disagrees on ${n.id}`);
        if (n.kind === 'ai' && n.id !== skirmishOpponentNationId(n.row)) fail(`${mode} roster ${r}: opponent row ${n.row} plays as ${n.id}`);
      }
    });
  }
  const ladder = ['easy', 'medium', 'normal', 'hard'] as const;
  ladder.forEach((d, i) => {
    if (stepDifficulty(d, 1) !== ladder[Math.min(3, i + 1)] || stepDifficulty(d, -1) !== ladder[Math.max(0, i - 1)]) fail(`difficulty ladder step from ${d}`);
  });
}

// 7. Determinism scenario: a balanced-blocs skirmish through SkirmishHost.
function runBalanced(): number[] {
  const s = setup('usa', ['random', 'random'], { mode: 'balanced', partners: [{ countryId: 'random', difficulty: 'hard' }] });
  s.opponents.forEach((o) => (o.difficulty = 'hard'));
  const plan = planSkirmish(s, lcg(77));
  const { bots } = skirmishPlayers(s, plan);
  const sim = new Simulation(configOf(s, 77));
  if (sim.state.diplomacy !== 'blocs') fail('scenario: not a blocs match');
  const partner = plan.nations[3];
  if (!sim.isAllied(HUMAN_PLAYER_ID, partner.id) || !sim.isAllied('ai-1', 'ai-2') || sim.isAllied(HUMAN_PLAYER_ID, 'ai-1')) fail('scenario: starting sides are not 2 vs 2');
  const p = sim as unknown as { damage: (t: Entity, dmg: number, source?: Entity | null, byPlayer?: PlayerId | null) => void };
  const original = p.damage.bind(sim);
  let hostileHits = 0;
  p.damage = (t, dmg, source = null, byPlayer = source?.ownerId ?? null) => {
    if (byPlayer !== null && byPlayer !== t.ownerId && t.ownerId !== '' && dmg > 0) {
      if (!sim.isHostile(byPlayer, t.ownerId)) fail(`scenario: ${byPlayer} damaged its ally ${t.ownerId} at tick ${sim.tick}`);
      hostileHits++;
    }
    original(t, dmg, source, byPlayer);
  };
  // The player's seat is driven by an AI as well, so every nation plays.
  const host = new SkirmishHost(sim, HUMAN_PLAYER_ID, [...bots, { playerId: HUMAN_PLAYER_ID, difficulty: 'hard' }]);
  const hashes: number[] = [];
  const queue: { tick: number; commands: GameCommand[] }[] = [];
  for (let t = 0; t < 6000 && sim.state.phase === 'running'; t++) {
    if (!queue.length) queue.push(...host.drainTicks());
    const msg = queue.shift() ?? fail('scenario: the host produced no tick');
    if (msg.tick !== sim.tick + 1) fail(`scenario: tick ${msg.tick} after ${sim.tick}`);
    sim.step(msg.commands);
    host.submit(msg.tick + sim.config.inputDelayTicks, []);
    if (sim.tick % 100 === 0) hashes.push(sim.checksum());
  }
  hashes.push(sim.checksum());
  if (hostileHits === 0) fail('scenario: the sides never fought');
  return hashes;
}

/** Playtest 6: Rematch pins every 'random' row to the country it drew, so the same nations play again. */
function checkRematchPins(): void {
  let seed = 12345;
  const rand = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0);
  const setup: SkirmishSetup = {
    playerName: 'P',
    countryId: 'iran',
    mapId: 'irn',
    mode: 'balanced',
    opponents: [{ countryId: 'random', difficulty: 'normal' }],
    partners: [{ countryId: 'random', difficulty: 'easy' }],
  };
  const drawn = planSkirmish(setup, rand);
  const { players } = skirmishPlayers(setup, drawn);
  const pinned = pinSkirmishCountries(setup, { players });
  const again = planSkirmish(pinned);
  for (const n of drawn.nations) {
    const m = again.nations.find((q) => q.id === n.id);
    if (!m || m.countryId !== n.countryId || m.start !== n.start) fail(`rematch pin: ${n.id} drew ${n.countryId}, the rematch plans ${m?.countryId}`);
  }
  if (pinned.opponents[0].difficulty !== 'normal' || pinned.partners?.[0].difficulty !== 'easy') fail('rematch pin: difficulties kept');
  if (setup.opponents[0].countryId !== 'random') fail('rematch pin: the original setup is untouched');
}

export function checkSkirmishModes(): void {
  checkRematchPins();
  checkFfaLegacy();
  checkRandomSides();
  checkPartners();
  checkBlocsGreyed();
  checkBalanced();
  checkPreviewMatchesSim();
  const a = runBalanced();
  const b = runBalanced();
  if (a.length !== b.length || a.some((h, i) => h !== b[i])) fail('scenario: two balanced-blocs runs diverged');
  console.log(`skirmish modes: ffa legacy, sides, partners, greying, levelling, preview == sim == results ally test, difficulty ladder; balanced blocs ${a.length} hashes in sync`);
}
