/**
 * Seat/nation identity split on the client side (backlog M3.1).
 *
 * - No source file outside the checks still uses `localPlayerId` (the client now keeps
 *   `localSeatId` for the lockstep transport and controller cache key, and `localNationId` for every
 *   ownership, fog, minimap, FogMemory and RenderInput check).
 * - nationOfSeat: explicit seats resolve to their nation, ids without a seat entry (skirmish, legacy
 *   rooms) resolve to themselves, so single-seat play keeps one id for both.
 * - SkirmishHost stamps the human's SEAT id on its commands and the LockstepLoop carries that seat id;
 *   the sim then applies them to the seat's nation (a MOVE moves that nation's units).
 */

import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { nationOfSeat, type GameCommandInput, type MatchConfig, type TickMsg } from '@/shared/types';
import { ALL_ROLES } from '@/shared/roles';
import { SUBTILES_PER_TILE } from '@/config/units';
import { Simulation } from '../Simulation';
import { LockstepLoop } from '../LockstepLoop';
import { SkirmishHost } from '../SkirmishHost';

function fail(msg: string): never {
  console.error(`FAIL: ${msg}`);
  process.exit(1);
}

const ROOT = join(__dirname, '..', '..', '..');
const SCAN = ['src', 'server'];

function sourceFiles(dir: string, out: string[]): string[] {
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules' || name === '__checks__') continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) sourceFiles(p, out);
    else if (/\.(ts|tsx)$/.test(name)) out.push(p);
  }
  return out;
}

function checkNoLegacyIdentity(): void {
  const hits: string[] = [];
  for (const top of SCAN) {
    for (const file of sourceFiles(join(ROOT, top), [])) {
      const lines = readFileSync(file, 'utf8').split('\n');
      lines.forEach((line, i) => {
        if (/\blocalPlayerId\b/.test(line)) hits.push(`${relative(ROOT, file)}:${i + 1}`);
      });
    }
  }
  if (hits.length) fail(`identity: 'localPlayerId' is still used (use localSeatId / localNationId): ${hits.join(', ')}`);
}

function checkNationOfSeat(): void {
  const cfg: Pick<MatchConfig, 'seats'> = {
    seats: [
      { id: 'seat-a', name: 'A', nationId: 'n-usa', roles: ALL_ROLES, order: 0, kind: 'human' },
      { id: 'seat-b', name: 'B', nationId: 'n-usa', roles: 0, order: 1, kind: 'human' },
    ],
  };
  if (nationOfSeat(cfg, 'seat-a') !== 'n-usa' || nationOfSeat(cfg, 'seat-b') !== 'n-usa') fail('identity: seat -> nation');
  if (nationOfSeat(cfg, 'n-usa') !== 'n-usa') fail('identity: an implicit seat id is its nation id');
  if (nationOfSeat({}, 'p-alpha') !== 'p-alpha') fail('identity: without seats a seat id is its nation id');
}

/**
 * `refuseFirst` (polish loop 64): the transport drops the first submission that carries commands
 * unsent (submit returns false, as the relay client does for a tick the relay already holds). Its
 * commands go back to the queue and reach the next submission instead of being lost.
 */
function checkSkirmishStamping(refuseFirst = false): void {
  const config: MatchConfig = {
    matchId: 'IDENTITY',
    matchSeed: 4242,
    tickRateHz: 20,
    inputDelayTicks: 3,
    mapId: 'random',
    players: [
      { id: 'human', name: 'Human', slot: 0, countryId: 'usa' },
      { id: 'cpu', name: 'CPU', slot: 1, countryId: 'germany' },
    ],
  };
  const sim = new Simulation(config);
  const host = new SkirmishHost(sim, 'human', [{ playerId: 'cpu', difficulty: 'normal' }]);
  const seen: TickMsg[] = [];
  const transport = {
    drainTicks: () => {
      const t = host.drainTicks();
      seen.push(...t);
      return t;
    },
    submit: (tick: number, commands: GameCommandInput[]): boolean => {
      if (refuseFirst && commands.length > 0) {
        refuseFirst = false;
        host.submit(tick, []);
        return false;
      }
      host.submit(tick, commands);
      return true;
    },
    ack: host.ack.bind(host),
  };
  const loop = new LockstepLoop(sim, transport, 'human');
  if (loop.localSeatId !== 'human') fail('identity: LockstepLoop.localSeatId');

  const unit = sim.state.entities.find((e) => e.kind === 'unit' && e.ownerId === nationOfSeat(config, loop.localSeatId));
  if (!unit) fail('identity: the human nation has no starting unit');
  const x0 = unit.x;
  const y0 = unit.y;
  const ok = loop.issue({ type: 'MOVE', unitIds: [unit.id], target: { x: Math.floor(unit.x / SUBTILES_PER_TILE) + 4, y: Math.floor(unit.y / SUBTILES_PER_TILE) + 4 } });
  if (!ok) fail('identity: issue refused');
  for (let i = 0; i < 80; i++) loop.stepAvailable();

  const humanCmds = seen.flatMap((t) => t.commands).filter((c) => c.type === 'MOVE' && c.unitIds.includes(unit.id));
  if (humanCmds.length !== 1) fail(`identity: expected 1 stamped MOVE, saw ${humanCmds.length}`);
  if (humanCmds[0].playerId !== 'human') fail(`identity: MOVE stamped with ${humanCmds[0].playerId}, not the seat id`);
  const after = sim.state.entities.find((e) => e.id === unit.id);
  if (!after || (after.x === x0 && after.y === y0)) fail('identity: the seat-stamped MOVE did not move the nation unit');
}

/**
 * Playtest 3: a skirmish (SkirmishHost, input delay 1) keeps 20 ticks/s on a slow frame rate. The
 * host answers each submission synchronously, so one update() over 4 frames' worth of time must take
 * several steps, not one (an 8 fps skirmish used to run at 8 ticks/s and show "Waiting for server").
 */
function checkSkirmishSlowFrames(): void {
  const config: MatchConfig = {
    matchId: 'PACING',
    matchSeed: 99,
    tickRateHz: 20,
    inputDelayTicks: 1,
    mapId: 'random',
    players: [
      { id: 'human', name: 'Human', slot: 0, countryId: 'usa' },
      { id: 'cpu', name: 'CPU', slot: 1, countryId: 'germany' },
    ],
  };
  const sim = new Simulation(config);
  const host = new SkirmishHost(sim, 'human', [{ playerId: 'cpu', difficulty: 'easy' }]);
  const loop = new LockstepLoop(sim, host, 'human');
  let now = 1000;
  loop.update(now);
  // 8 fps for 2 simulated seconds: 125 ms frames should give 2.5 steps each, 40 in total.
  for (let f = 0; f < 16; f++) {
    now += 125;
    loop.update(now);
    if (loop.stalled) fail(`pacing: skirmish loop stalled at frame ${f} (tick ${sim.tick})`);
  }
  if (sim.tick < 38) fail(`pacing: 2 s at 8 fps reached tick ${sim.tick}, expected about 40`);
  // A burst of frame time never steps more than MAX_STEPS_PER_UPDATE (10) at once.
  const ticks = sim.tick;
  loop.update(now + 250);
  if (sim.tick - ticks > 10) fail(`pacing: one update stepped ${sim.tick - ticks} ticks (cap 10)`);
}

/**
 * Polish loop 31: skirmish game speed. 200% steps twice the ticks over the same wall time (pacing
 * only: the ticks come from the same SkirmishHost), and an online transport ignores the speed.
 */
function checkSkirmishSpeed(): void {
  const config: MatchConfig = {
    matchId: 'SPEED',
    matchSeed: 7,
    tickRateHz: 20,
    inputDelayTicks: 1,
    mapId: 'random',
    players: [
      { id: 'human', name: 'Human', slot: 0, countryId: 'usa' },
      { id: 'cpu', name: 'CPU', slot: 1, countryId: 'germany' },
    ],
  };
  const run = (pct: number, ms: number) => {
    const sim = new Simulation(config);
    const loop = new LockstepLoop(sim, new SkirmishHost(sim, 'human', [{ playerId: 'cpu', difficulty: 'easy' }]), 'human');
    if (loop.setSpeedPct(pct) !== pct) fail(`speed: a skirmish refused ${pct}%`);
    let now = 1000;
    loop.update(now);
    for (let t = 0; t < ms; t += 16) loop.update((now += 16));
    return sim;
  };
  const normal = run(100, 2000);
  const fast = run(200, 2000);
  if (Math.abs(normal.tick - 40) > 2) fail(`speed: 100% ran ${normal.tick} ticks in 2 s`);
  if (Math.abs(fast.tick - 80) > 3) fail(`speed: 200% ran ${fast.tick} ticks in 2 s`);
  // Online: the speed stays 100.
  const sim = new Simulation(config);
  const online = new LockstepLoop(sim, { drainTicks: () => [], submit: () => {}, ack: () => {} }, 'human');
  if (online.setSpeedPct(200) !== 100) fail('speed: an online loop accepted a speed change');
  if (new LockstepLoop(sim, new SkirmishHost(sim, 'human', []), 'human').setSpeedPct(120) !== 100) fail('speed: an off-list speed was accepted');
}

export function checkIdentity(): void {
  checkNoLegacyIdentity();
  checkNationOfSeat();
  checkSkirmishStamping();
  checkSkirmishStamping(true);
  checkSkirmishSlowFrames();
  checkSkirmishSpeed();
  console.log('identity: localSeatId/localNationId split, seat stamping in skirmish, refused submissions requeued');
}
