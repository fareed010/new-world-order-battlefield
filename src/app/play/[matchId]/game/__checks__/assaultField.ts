/** An army of a given size sent by Field orders' Attack against the base that a real AI has built by then: how it arrives and what becomes of it. */
import type { AIDifficulty } from '@/config/ai';
import { AIController, SUBTILES_PER_TILE as S, Simulation, type Entity, type LocalCommand } from '@/engine';
import { TICK_RATE_HZ, compareCommands, type CountryId, type EntityId, type GameCommand, type TilePos } from '@/shared/types';
import { Assault, type AssaultHost, type AssaultNews } from '../assault';
import { unitStrength } from '../hudText';

/** What a dozen of an army trained by Field orders are, in order. */
export const MIXED = ['light_tank', 'rocket_trooper', 'rifleman', 'light_tank', 'artillery', 'rifleman', 'light_tank', 'rocket_trooper', 'recon_buggy', 'light_tank', 'rifleman', 'heavy_tank'] as const;

export interface March {
  begin(): boolean;
  step(): AssaultNews | null;
  readonly gathering: boolean;
}
export type StartMarch = (host: AssaultHost, ids: readonly EntityId[], target: TilePos) => March;

export interface Sent {
  seed: number;
  mapId: string;
  level: AIDifficulty;
  size: number;
  /** Minutes the AI has had to build. */
  after: number;
  kinds?: readonly string[];
  march?: StartMarch;
  /** Leaves the enemies near the own base where they are: the army sets off out of a fight. */
  besieged?: boolean;
  nation?: CountryId;
}

export interface Arrival {
  /** Seconds from the order until it went in; the share of its units that stood together then. */
  waited: number;
  together: number;
  /** Seconds between the first and the last tenth of the units that got to within reach of the base. */
  gap: number;
  arrived: number;
  /** Units left after `LASTS_S`, and what they destroyed: units and buildings, in strength. */
  left: number;
  destroyed: number;
  lost: number;
  razed: number;
}

const LASTS_S = 240;
/** The army is at the base this near (tiles) to one of its buildings. */
const AT_BASE = 10;

export function sendArmy({ seed, mapId, level, size, after, kinds = MIXED, march, besieged = false, nation = 'usa' }: Sent): Arrival {
  const nations: CountryId[] = [nation, 'russia'];
  const sim = new Simulation({
    matchId: 'ASSAULT', matchSeed: seed, tickRateHz: TICK_RATE_HZ, inputDelayTicks: 1, mapId,
    players: nations.map((countryId, i) => ({ id: `n-${i}`, name: `N${i}`, slot: i, countryId })),
    steadyWar: true, longGuns: true, spacing: true, lastingOre: true, bigFights: true, finalRules: true,
  });
  const [me, foe] = [sim.getPlayer('n-0'), sim.getPlayer('n-1')];
  const ai = new AIController(sim, foe.id, level, new Set([me.id]));
  let out: LocalCommand[] = [];
  const step = () => {
    const all = [...out.map((c, seq) => ({ ...c, playerId: me.id, tick: sim.tick + 1, seq })), ...ai.update().map((c, seq) => ({ ...c, playerId: foe.id, tick: sim.tick + 1, seq }))] as GameCommand[];
    out = [];
    sim.step(all.sort(compareCommands));
  };
  const home = sim.state.entities.find((e) => e.ownerId === me.id)!;
  while (sim.tick < after * 60 * TICK_RATE_HZ) {
    step();
    // Only the attack is looked at: whoever comes to the empty base before it leaves again.
    for (const e of sim.state.entities) if (e.ownerId === me.id) e.hp = e.maxHp;
  }
  // Nor is the enemy's own attack that stands there by now.
  if (!besieged) for (const e of sim.state.entities) if (e.ownerId === foe.id && e.kind === 'unit' && Math.hypot(e.x - home.x, e.y - home.y) <= 24 * S) e.hp = 0;
  const make = sim as unknown as { spawnUnitNear(p: typeof me, def: unknown, near: Entity): Entity };
  const army = Array.from({ length: size }, (_, k) => make.spawnUnitNear(me, me.techTree.units[kinds[k % kinds.length]], home));
  for (let i = 0; i < 40; i++) step();
  const weigh = (e: Entity) => {
    const def = e.kind === 'unit' ? sim.getUnitDef(e) : sim.getStructureDef(e);
    return def ? unitStrength(def.cost, e.category === 'infantry') : 0;
  };
  const yard = () => sim.state.entities.find((e) => e.ownerId === foe.id && e.kind === 'structure' && e.hp > 0);
  const mid = (e: Entity): TilePos => ({ x: Math.floor((e.x + (e.tileW * S) / 2) / S), y: Math.floor((e.y + (e.tileH * S) / 2) / S) });
  const target = mid(sim.state.entities.find((e) => e.ownerId === foe.id && sim.getStructureDef(e)?.role === 'construction' && e.kind === 'structure') ?? yard()!);
  const host: AssaultHost = {
    sim, nationId: me.id, strength: weigh, order: (c) => (out.push(c), true),
  };
  const run = (march ?? ((h, ids, t) => new Assault(h, ids, t)))(host, army.map((e) => e.id), target);
  const from = sim.tick;
  run.begin();
  const at = new Map<EntityId, number>();
  const foes = new Map<EntityId, number>();
  let waited = -1;
  let together = 0;
  while (sim.tick < from + LASTS_S * TICK_RATE_HZ && sim.state.phase !== 'finished') {
    step();
    const live = army.filter((e) => e.hp > 0);
    if (!live.length) break;
    const news = run.step();
    if (news) [waited, together] = [(sim.tick - from) / TICK_RATE_HZ, news.together / news.of];
    if (sim.tick % 10) continue;
    const theirs = sim.state.entities.filter((e) => e.ownerId === foe.id && e.hp > 0);
    for (const e of theirs) if (!foes.has(e.id)) foes.set(e.id, weigh(e));
    const base = theirs.filter((e) => e.kind === 'structure');
    // Who forms a line on the way beside a building of his is not at the base yet.
    if (!run.gathering) for (const e of live) if (!at.has(e.id) && base.some((b) => Math.hypot(b.x - e.x, b.y - e.y) <= AT_BASE * S)) at.set(e.id, sim.tick);
    // Whoever has nothing to do looks for the next building, as the controller has him do.
    const idle = live.filter((e) => e.order === 'idle');
    if (!run.gathering && sim.tick % 80 === 0 && idle.length && base.length) {
      const near = base.reduce((a, b) => (Math.hypot(b.x - idle[0].x, b.y - idle[0].y) < Math.hypot(a.x - idle[0].x, a.y - idle[0].y) ? b : a));
      out.push({ type: 'MOVE', unitIds: idle.map((e) => e.id), target: mid(near), attackMove: true });
    }
  }
  const when = [...at.values()].sort((a, b) => a - b);
  let [destroyed, razed] = [0, 0];
  for (const [id, w] of foes) {
    if ((sim.getEntity(id)?.hp ?? 0) > 0) continue;
    destroyed += w;
  }
  razed = foe.structuresLost;
  return {
    waited, together, gap: when.length ? (when[Math.floor(when.length * 0.9)] - when[Math.floor(when.length * 0.1)]) / TICK_RATE_HZ : -1, arrived: when.length,
    left: army.filter((e) => e.hp > 0).length, destroyed, lost: army.filter((e) => e.hp <= 0).reduce((n, e) => n + weigh(e), 0), razed,
  };
}
