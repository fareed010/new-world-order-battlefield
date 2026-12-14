/**
 * Backlog M1.5 acceptance checks: the 'derived' state hash part (design (j)).
 * - 'derived' is in STATE_HASH_PARTS (last of the SIM_HASH_PART_COUNT parts; only the optional 'ai' part follows), stateHashParts() and the recorded TICK_ACK hashes
 *   carry it, and checksum() covers it;
 * - flipping ONE visibility tile (visible <-> not visible) of one nation changes 'derived' and no
 *   other part; the same flip in another nation gives a different value; restoring it restores the
 *   hash; explored-but-fogged (0 <-> 1) is not hashed;
 * - flipping ONE territory tile changes 'derived' and no other part;
 * - a blocs match (shared vision) driven by AIs gives the same 'derived' sequence (and full parts)
 *   across repeated runs with a shuffled players array and shuffled per-tick submission order
 *   (re-canonicalised with compareCommands, as the relay does).
 */

import { SIM_HASH_PART_COUNT, STATE_HASH_INTERVAL_TICKS, STATE_HASH_PARTS, compareCommands, type GameCommand, type MatchConfig } from '@/shared/types';
import { Simulation } from '../Simulation';
import { AIController } from '../ai/AIController';

function fail(msg: string): never {
  console.error(`FAIL: ${msg}`);
  process.exit(1);
}

const DI = STATE_HASH_PARTS.indexOf('derived');

function makeConfig(seed: number): MatchConfig {
  const countries = ['usa', 'china', 'united_kingdom', 'russia'];
  const blocs = ['atlantic', 'eurasian', 'atlantic', 'eurasian'];
  return {
    matchId: 'DERIVED',
    matchSeed: seed,
    tickRateHz: 20,
    inputDelayTicks: 3,
    mapId: 'random',
    diplomacy: 'blocs',
    players: countries.map((countryId, i) => ({ id: `n-${i}`, name: `N${i}`, slot: i, countryId, blocId: blocs[i] })),
  };
}

/** Asserts `after` differs from `before` in 'derived' only. */
function expectOnlyDerived(label: string, before: number[], after: number[]): void {
  STATE_HASH_PARTS.forEach((name, i) => {
    if (i !== DI && before[i] !== after[i]) fail(`derived: ${label}: part '${name}' changed`);
  });
  if (before[DI] === after[DI]) fail(`derived: ${label}: 'derived' did not change`);
}

/** Small seeded LCG (no Math.random anywhere near the engine). */
function lcg(seed: number): () => number {
  let s = seed >>> 0;
  return () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0);
}

function shuffle<T>(xs: T[], next: () => number): T[] {
  for (let i = xs.length - 1; i > 0; i--) {
    const j = next() % (i + 1);
    [xs[i], xs[j]] = [xs[j], xs[i]];
  }
  return xs;
}

/**
 * AI-driven run; returns the full parts at every hash tick. With `shuffleSeed`, the bots think in a
 * different order every tick and the gathered commands are shuffled before the canonical sort.
 */
function runAI(cfg: MatchConfig, ticks: number, shuffleSeed: number | null): string[] {
  const sim = new Simulation(cfg);
  const bots = [...cfg.players].sort((a, b) => a.slot - b.slot).map((p) => new AIController(sim, p.id, 'hard'));
  const seq = new Map<string, number>(bots.map((b) => [b.playerId, 0]));
  const next = shuffleSeed === null ? null : lcg(shuffleSeed);
  const out: string[] = [];
  let pending: GameCommand[] = [];
  for (let t = 0; t <= ticks; t++) {
    sim.step(pending);
    if (t % STATE_HASH_INTERVAL_TICKS === 0) {
      const parts = sim.stateHashParts();
      const rec = sim.getStateHash(t);
      if (!rec || rec.parts.join('.') !== parts.join('.')) fail(`derived: recorded hash at tick ${t} does not match stateHashParts()`);
      out.push(parts.join('.'));
    }
    pending = [];
    const order = next ? shuffle([...bots], next) : bots;
    for (const bot of order) {
      for (const c of bot.update()) {
        const n = seq.get(bot.playerId)!;
        seq.set(bot.playerId, n + 1);
        pending.push({ ...c, seq: n, playerId: bot.playerId, tick: t + 1 } as GameCommand);
      }
    }
    if (next) shuffle(pending, next);
    pending.sort(compareCommands);
  }
  return out;
}

export function checkDerived(): void {
  // Layout.
  // 'derived' is the last part every match hashes; only the optional 'ai' part (M2.5) follows it.
  if (DI !== SIM_HASH_PART_COUNT - 1) fail("derived: 'derived' is not the last sim hash part");
  const sim = new Simulation(makeConfig(31337));
  while (sim.state.tick < STATE_HASH_INTERVAL_TICKS) sim.step([]);
  const base = sim.stateHashParts();
  if (base.length !== SIM_HASH_PART_COUNT) fail('derived: stateHashParts length does not match SIM_HASH_PART_COUNT');
  const rec = sim.getStateHash(sim.state.tick);
  if (!rec || rec.parts.length !== SIM_HASH_PART_COUNT || rec.parts[DI] !== base[DI]) fail('derived: the recorded hash does not carry the derived part');
  const baseSum = sim.checksum();

  // One visibility tile flipped.
  const [a, b] = sim.state.players.map((p) => p.id);
  const visA = sim.getVisibility(a);
  const visB = sim.getVisibility(b);
  const lit = visA.indexOf(2);
  if (lit < 0) fail('derived: nation 0 sees nothing after 100 ticks');
  let dark = -1;
  for (let i = 0; i < visA.length; i++) if (visA[i] !== 2 && visB[i] !== 2) { dark = i; break; }
  if (dark < 0) fail('derived: no tile is unseen by both nations');

  visA[lit] = 1;
  const offA = sim.stateHashParts();
  expectOnlyDerived('visible tile fogged', base, offA);
  if (sim.checksum() === baseSum) fail('derived: checksum() does not cover the derived part');
  visA[lit] = 2;
  if (sim.stateHashParts().join('.') !== base.join('.')) fail('derived: restoring the tile did not restore the hash');

  const prevA = visA[dark];
  visA[dark] = 2;
  const onA = sim.stateHashParts();
  expectOnlyDerived('unseen tile lit (nation 0)', base, onA);
  visA[dark] = prevA;
  const prevB = visB[dark];
  visB[dark] = 2;
  const onB = sim.stateHashParts();
  expectOnlyDerived('unseen tile lit (nation 1)', base, onB);
  if (onA[DI] === onB[DI]) fail('derived: the same tile lit for different nations hashes the same');
  visB[dark] = prevB;

  // Explored-but-fogged is not hashed (only vis === 2 is).
  visA[dark] = prevA === 0 ? 1 : 0;
  if (sim.stateHashParts().join('.') !== base.join('.')) fail('derived: an explored (vis 0 <-> 1) flip changed the hash');
  visA[dark] = prevA;

  // One territory tile flipped.
  const terr = sim.getTerritory().owners;
  const nPlayers = sim.state.players.length;
  const ti = terr.findIndex((v) => v !== 0);
  const tIdx = ti >= 0 ? ti : 0;
  const prevT = terr[tIdx];
  terr[tIdx] = prevT === 0 ? 1 : (prevT % nPlayers) + 1;
  expectOnlyDerived('territory tile flipped', base, sim.stateHashParts());
  terr[tIdx] = prevT;
  if (sim.stateHashParts().join('.') !== base.join('.')) fail('derived: restoring the territory tile did not restore the hash');

  // Determinism across shuffled runs (blocs: shared vision feeds the fog of allies).
  const cfg = makeConfig(9090);
  const ticks = 1500;
  const r1 = runAI(cfg, ticks, null);
  const shuffledCfg = { ...cfg, players: [cfg.players[2], cfg.players[0], cfg.players[3], cfg.players[1]] };
  const r2 = runAI(shuffledCfg, ticks, 1);
  const r3 = runAI(JSON.parse(JSON.stringify(cfg)) as MatchConfig, ticks, 0xdecaf);
  for (let i = 0; i < r1.length; i++) {
    if (r1[i] !== r2[i] || r1[i] !== r3[i]) {
      const which = [r2[i], r3[i]].some((x) => x.split('.')[DI] !== r1[i].split('.')[DI]) ? "'derived'" : 'another part';
      fail(`derived: shuffled runs diverged at tick ${i * STATE_HASH_INTERVAL_TICKS} (${which})`);
    }
  }
  if (new Set(r1.map((x) => x.split('.')[DI])).size < 3) fail("derived: the 'derived' part barely changes over a match");

  console.log("derived: hash part present, one-tile vis/territory flips detected, shuffled runs agree");
}
