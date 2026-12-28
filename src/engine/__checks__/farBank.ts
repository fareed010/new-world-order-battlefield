/**
 * An enemy on the other bank (loop 166, SIM_VERSION 111). A Recon Buggy sees farther than it shoots: it took an enemy across
 * a river for its target, set off for a ford far away, let go at its leash, came back, saw him again, and so for ever, about
 * 290 tiles in 90 seconds. On an attack-move it never arrived. Held here, at places of six maps where the walk round is long:
 * - an idle buggy stays at its post;
 * - an attack-move past such an enemy arrives, or stops to shoot at him;
 * - an enemy it can get to is still chased, and an explicit ATTACK still goes the long way round;
 * - an enemy on the other element (a ship, for a buggy; a soldier ashore, for a gunboat) is shot from the nearest tile that
 *   serves (SIM_VERSION 112). They made for the shore nearest to him, out of range, and so paced as well.
 */
import { TICK_RATE_HZ, type GameCommand, type MatchConfig } from '@/shared/types';
import { Simulation } from '../Simulation';
import { SUBTILES_PER_TILE as S, isTerrainPassable, type Entity, type PlayerState } from '../types';
import { spotted } from './spotted';

function assert(cond: unknown, msg: string): asserts cond {
  if (cond) return;
  console.error(`FAIL: farBank: ${msg}`);
  process.exit(1);
}

interface Priv {
  spawnUnitNear(p: PlayerState, def: unknown, near: { x: number; y: number; tileW: number; tileH: number }): Entity;
}
type At = readonly [number, number];

function field(mapId: string) {
  const config: MatchConfig = {
    matchId: 'BANK',
    matchSeed: 3,
    tickRateHz: TICK_RATE_HZ,
    inputDelayTicks: 1,
    mapId,
    players: ['usa', 'russia'].map((countryId, i) => ({ id: `n-${i}`, name: `N${i}`, slot: i, countryId })),
    longGuns: true,
    spacing: true,
    bigFights: true,
    finalRules: true,
  };
  const sim = new Simulation(config);
  let seq = 0;
  const step = (c?: Record<string, unknown>) => sim.step(c ? [{ playerId: 'n-0', ...c, tick: sim.tick + 1, seq: seq++ } as unknown as GameCommand] : []);
  step();
  const put = (owner: string, type: string, [x, y]: At): Entity => {
    const p = sim.getPlayer(owner);
    const e = (sim as unknown as Priv).spawnUnitNear(p, p.techTree.units[type], { x: x * S, y: y * S, tileW: 1, tileH: 1 });
    e.x = e.prevX = x * S + (S >> 1);
    e.y = e.prevY = y * S + (S >> 1);
    if (type === 'harvester') e.order = 'idle';
    return e;
  };
  return { sim, step, put };
}

/** Steps on foot from `from` (8-dir, no corner cutting; -1: not reached). */
function walk(sim: Simulation, [sx, sy]: At): Int32Array {
  const { width: W, height: H, tiles, structureGrid } = sim.state;
  const ok = (x: number, y: number) => x >= 0 && y >= 0 && x < W && y < H && isTerrainPassable(tiles[y * W + x]) && structureGrid[y * W + x] === 0;
  const dist = new Int32Array(W * H).fill(-1);
  const q = [sy * W + sx];
  dist[q[0]] = 0;
  for (const cur of q) {
    const cx = cur % W;
    const cy = Math.floor(cur / W);
    for (let dy = -1; dy <= 1; dy++)
      for (let dx = -1; dx <= 1; dx++) {
        const i = (cy + dy) * W + cx + dx;
        if (!ok(cx + dx, cy + dy) || dist[i] >= 0 || (dx !== 0 && dy !== 0 && (!ok(cx + dx, cy) || !ok(cx, cy + dy)))) continue;
        dist[i] = dist[cur] + 1;
        q.push(i);
      }
  }
  return dist;
}

/** Buggy and enemy `gap` tiles apart with at least 25 steps between them, away from both bases. */
function banks(mapId: string, gap: number, most: number): { buggy: At; foe: At; dist: Int32Array }[] {
  const { sim } = field(mapId);
  const { width: W, height: H, entities } = sim.state;
  const out: { buggy: At; foe: At; dist: Int32Array }[] = [];
  for (let y = 4; y < H - 12 && out.length < most; y += 3)
    for (let x = 4; x < W - 12 && out.length < most; x += 3) {
      if (entities.some((e) => e.ownerId !== '' && Math.hypot(e.x / S - x, e.y / S - y) < 20)) continue;
      const dist = walk(sim, [x, y]);
      for (const foe of [[x + gap, y], [x, y + gap]] as const) {
        const d = dist[foe[1] * W + foe[0]];
        if (d < 25 || out.some((o) => Math.hypot(o.buggy[0] - x, o.buggy[1] - y) < 6)) continue;
        out.push({ buggy: [x, y], foe, dist });
        break;
      }
    }
  return out;
}

const SECONDS = TICK_RATE_HZ;

export function checkFarBank(): void {
  let posts = 0;
  let marches = 0;
  for (const mapId of ['deu', 'usa', 'chn', 'rus', 'gbr', 'irn'])
    for (const gap of [6, 7])
      for (const { buggy, foe, dist } of banks(mapId, gap, 4)) {
        const where = `${mapId}, buggy at ${buggy}, enemy at ${foe}`;
        const idle = field(mapId);
        const unit = idle.put('n-0', 'recon_buggy', buggy);
        idle.put('n-1', 'harvester', foe);
        let walked = 0;
        for (let t = 0; t < 60 * SECONDS; t++) {
          idle.step();
          walked += Math.hypot(unit.x - unit.prevX, unit.y - unit.prevY) / S;
        }
        assert(walked < 25, `${where}: idle, it drove ${walked.toFixed(0)} tiles in a minute`);
        posts++;

        // Past him along its own bank: from a tile 9 steps off to one 9 steps off on the other side.
        const W = idle.sim.state.width;
        const ends: At[] = [];
        dist.forEach((d, i) => {
          if (d === 9) ends.push([i % W, Math.floor(i / W)]);
        });
        const far = ends.flatMap((a) => ends.map((b) => ({ a, b, d: Math.hypot(a[0] - b[0], a[1] - b[1]) }))).sort((p, q) => q.d - p.d)[0];
        if (!far || far.d < 12) continue;
        const march = field(mapId);
        const mover = march.put('n-0', 'recon_buggy', far.a);
        march.put('n-1', 'harvester', foe);
        march.step({ type: 'MOVE', unitIds: [mover.id], target: { x: far.b[0], y: far.b[1] }, attackMove: true });
        for (let t = 0; t < 60 * SECONDS && mover.order !== 'idle' && mover.lastFireTick <= 0; t++) march.step();
        assert(mover.order === 'idle' || mover.lastFireTick > 0, `${where}: an attack-move from ${far.a} to ${far.b} neither arrives nor shoots in a minute`);
        marches++;
      }
  assert(posts >= 25 && marches >= 15, `only ${posts} posts and ${marches} marches found`);

  // The long way round when somebody orders it, and a chase over open ground.
  const [place] = banks('gbr', 7, 1);
  const told = field('gbr');
  const tank = told.put('n-0', 'recon_buggy', place.buggy);
  const target = told.put('n-1', 'harvester', place.foe);
  told.step({ type: 'ATTACK', unitIds: [tank.id], targetId: spotted(told.sim, 'n-0', target.id) });
  for (let t = 0; t < 60 * SECONDS && tank.lastFireTick <= 0; t++) told.step();
  assert(tank.lastFireTick > 0, 'an explicit ATTACK across the river never got there');
  const open = field('deu');
  const { spawn } = open.sim.getPlayer('n-0');
  const near = walk(open.sim, [spawn.x + 4, spawn.y + 4]);
  const W = open.sim.state.width;
  const spot = near.findIndex((d, i) => d === 7 && Math.hypot((i % W) - spawn.x - 4, Math.floor(i / W) - spawn.y - 4) >= 7);
  const hunter = open.put('n-0', 'recon_buggy', [spawn.x + 4, spawn.y + 4]);
  const prey = open.put('n-1', 'harvester', [spot % W, Math.floor(spot / W)]);
  for (let t = 0; t < 20 * SECONDS && hunter.lastFireTick <= 0; t++) open.step();
  assert(spot >= 0 && hunter.lastFireTick > 0 && prey.hp < prey.maxHp, 'an idle buggy no longer goes for an enemy on open ground');

  for (const [mapId, type, at, foeType, foe] of [
    ['aus', 'recon_buggy', [101, 117], 'hover_transport', [94, 116]],
    ['gbr', 'gunboat', [40, 117], 'engineer', [47, 117]],
  ] as const) {
    const shore = field(mapId);
    const unit = shore.put('n-0', type, at);
    shore.put('n-1', foeType, foe);
    let walked = 0;
    for (let t = 0; t < 60 * SECONDS; t++) {
      shore.step();
      walked += Math.hypot(unit.x - unit.prevX, unit.y - unit.prevY) / S;
    }
    assert(unit.lastFireTick > 0 && walked < 25, `${mapId}: an idle ${type} at ${at} drove ${walked.toFixed(0)} tiles in a minute before a ${foeType} at ${foe} and ${unit.lastFireTick > 0 ? 'fired' : 'never fired'}`);
  }
  const coast = field('usa');
  const patrol = coast.put('n-0', 'gunboat', [127, 48]);
  coast.put('n-1', 'engineer', [116, 45]);
  coast.step({ type: 'MOVE', unitIds: [patrol.id], target: { x: 118, y: 49 }, attackMove: true });
  for (let t = 0; t < 60 * SECONDS && patrol.order !== 'idle'; t++) coast.step();
  assert(patrol.order === 'idle', 'a gunboat on an attack-move past a soldier ashore does not arrive in a minute');
  const sent = field('jpn');
  const raider = sent.put('n-0', 'gunboat', [126, 22]);
  const ashore = sent.put('n-1', 'engineer', [112, 39]);
  sent.step({ type: 'ATTACK', unitIds: [raider.id], targetId: spotted(sent.sim, 'n-0', ashore.id) });
  for (let t = 0; t < 60 * SECONDS && raider.lastFireTick <= 0; t++) sent.step();
  assert(raider.lastFireTick > 0, 'a gunboat told to attack a soldier ashore never fires at him');
  console.log(`farBank: ${posts} posts kept and ${marches} attack-moves past an enemy on the other bank`);
}
