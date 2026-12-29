/**
 * Numbers in `src/config` that decide whether a battle is fair and comes to an end:
 * - two Recruits finish one another. Both used to sit behind a full army cap with $10,000 banked;
 * - an event on the world map lies as evenly between two nations as enough tries can find: few places there are even.
 */
import assert from 'node:assert/strict';
import { aiProfiles, type AIDifficulty } from '@/config/ai';
import { NEW_BATTLE, type PlayableCountryId } from '@/config/countries';
import { WORLD_MAP_ID, type CountryMapId } from '@/config/maps';
import { AIController, Simulation } from '@/engine';
import type { MapEvents } from '@/engine/mapEvents';
import { TICK_RATE_HZ, compareCommands } from '@/shared/types';

const MINUTE = TICK_RATE_HZ * 60;

function battle(mapId: CountryMapId, matchSeed: number, nations: readonly PlayableCountryId[]): Simulation {
  const players = nations.map((countryId, i) => ({ id: `n-${i}`, name: `N${i}`, slot: i, countryId, control: 'ai' as const }));
  return new Simulation({ matchId: 'EVEN', matchSeed, tickRateHz: TICK_RATE_HZ, inputDelayTicks: 1, mapId, ...NEW_BATTLE, mapEvents: true, players });
}

function play(sim: Simulation, level: AIDifficulty, minutes: number): Simulation {
  const ais = sim.state.players.map((p) => new AIController(sim, p.id, level, new Set()));
  while (sim.state.phase !== 'finished' && sim.tick < minutes * MINUTE)
    sim.step(ais.flatMap((ai) => ai.update().map((c, seq) => ({ ...c, playerId: ai.playerId, tick: sim.tick + 1, seq }))).sort(compareCommands));
  return sim;
}

const PAIRS: readonly [PlayableCountryId, PlayableCountryId][] = [['usa', 'russia'], ['china', 'iran'], ['united_kingdom', 'usa'], ['russia', 'china'], ['iran', 'united_kingdom']];
const recruits = PAIRS.map((pair, i) => play(battle(i % 2 ? 'usa' : 'deu', 510 + i, pair), 'easy', 25));
const decided = recruits.filter((s) => s.state.phase === 'finished').length;
assert.ok(decided >= 4, `Only ${decided} of ${recruits.length} battles between two Recruits were over after 25 minutes: look at AMONG_AI_DIFFICULTIES.easy (src/config/ai.ts)`);

// With one person among them Recruit stays gentle: an all-in attack beats a slow beginner.
const withPerson = aiProfiles({ ...NEW_BATTLE, players: [{}, { control: 'ai' }] }).easy;
assert.ok(!withPerson.finishes && !withPerson.pressPct, 'Recruit goes all in against a person: keep finishes and pressPct in AMONG_AI_DIFFICULTIES (src/config/ai.ts)');

const HOMES: readonly PlayableCountryId[] = ['usa', 'china', 'united_kingdom', 'russia', 'iran'];
const gaps = HOMES.flatMap((a, i) => HOMES.slice(i + 1).flatMap((b) => Array.from({ length: 10 }, (_, k) => {
  const sim = battle(WORLD_MAP_ID, k + 1, [a, b]);
  const events = (sim as unknown as { mapEvents: MapEvents }).mapEvents;
  const event = events.announce('supply');
  assert.ok(event, `no place for a supply drop between ${a} and ${b}, seed ${k + 1}`);
  const [one, other] = (events as unknown as { walks: Int32Array[] }).walks.map((w) => w[event.y * sim.state.width + event.x]);
  return Math.abs(one - other);
})));
const gap = gaps.reduce((n, g) => n + g, 0) / gaps.length;
assert.ok(gap <= 31, `A supply drop on the world map lies ${gap.toFixed(1)} tiles nearer to one of two nations: raise MAP_EVENT_SITES.tries (src/config/mapEvents.ts)`);

console.log(`evenBattles: ${decided} of ${recruits.length} battles between Recruits over by minute 25; a supply drop on the world map lies ${gap.toFixed(1)} tiles nearer to one of two nations`);
