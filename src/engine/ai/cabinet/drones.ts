/**
 * The Ground Forces' drone teams (MatchConfig.drones) and what a side does against the other's. A team is no part of the army: it waits
 * among its own troops nearest to the enemy, sends drones at what is worth them, and gets away once somebody shoots at it.
 * Every answer follows from what the side sees now, so there is nothing to remember.
 */
import { THEATRE_DRONES, chairIndex, CHAIR_GROUND } from '@/config/theatre';
import type { TilePos } from '@/shared/types';
import type { Entity } from '../../types';
import { isDroneTeam, shareArriving } from '../DroneForce';
import { build, distSq, idle, isUp, near, nearest, seenEnemies, tileOf } from './field';
import type { ChairContext } from './index';

/** Troops before the first team, and before each further one. */
const ARMY_FOR_TEAM = 8;
/** A team walks so far for a target, and no further from its place without one. */
const WALK_TILES = 5;
const STRAY_TILES = 3;
/** A place with an enemy this near is one where drones have work. */
const WORK_TILES = 26;
/** Out of reach of a warship's gun, which its own drones outfly. */
const SAFE_TILES = 9;
const FOUND_TICKS = 100;
/** So many of a hundred drones have to arrive, by the guns in sight. */
const LEAST_PCT = 45;
/** What a launch leaves in the purse. */
const KEPT = 150;

export const isTeam = ({ sim }: ChairContext, e: Entity): boolean => isDroneTeam(sim.getUnitDef(e));
const costOf = ({ sim }: ChairContext, e: Entity): number => (e.kind === 'unit' ? sim.getUnitDef(e) : sim.getStructureDef(e))?.cost ?? 0;

/** Orders for the teams, and a new one. Returns what the army has to leave in the purse. */
export function thinkDrones(ctx: ChairContext, mine: readonly Entity[], troops: readonly Entity[]): number {
  const { sim, view, nationId } = ctx;
  const team = sim.getPlayer(nationId).techTree.units.drone_team;
  if (!team?.weapon?.sends) return 0;
  const { cost } = team.weapon.sends;
  const purse = view.purses[chairIndex(CHAIR_GROUND)];
  const seen = seenEnemies(ctx).filter((e) => !e.flight);
  const known: TilePos[] = [...seen.map(tileOf), ...view.contacts.map(({ x, y }) => ({ x, y }))];
  const places = mine.filter((e) => (e.kind === 'structure' ? isUp(e) : troops.includes(e))).map(tileOf);
  /** Of the places a team can walk to, the one nearest to the enemy that his guns do not reach. */
  const post = (from: TilePos | null): TilePos | null => {
    let best: TilePos | null = null;
    let least = WORK_TILES ** 2;
    for (const p of places) {
      if (from && !sim.sameGroundRegion(from, p) && !near(from, p, 2)) continue;
      const foe = nearest(p, known);
      if (foe && distSq(p, foe) < least && !near(p, foe, SAFE_TILES)) [best, least] = [p, distSq(p, foe)];
    }
    return best;
  };
  const guns = seen.flatMap((e) => {
    const gun = (e.kind === 'unit' ? sim.getUnitDef(e) : sim.getStructureDef(e))?.droneGun;
    return gun ? [{ at: tileOf(e), gun }] : [];
  });
  const drone = sim.getPlayer(nationId).techTree.units[team.weapon.sends.unit];
  const hunted = new Map<number, number>();
  for (const e of mine) if (e.targetId !== null && ((e.flight && !e.flight.end) || (e.order === 'attack' && isTeam(ctx, e)))) hunted.set(e.targetId, (hunted.get(e.targetId) ?? 0) + 1);

  let kept = 0;
  const teams = mine.filter((e) => e.kind === 'unit' && isTeam(ctx, e));
  /** Crews that can launch now: together they wear out guns that stop one drone. */
  const ready = teams.filter((e) => !e.drive && e.order !== 'attack' && e.cooldown === 0).length;
  for (const e of teams) {
    if (e.drive) continue;
    const at = tileOf(e);
    const armed = nearest(at, seen.filter((o) => o.typeId !== team.id && (o.kind === 'unit' ? sim.getUnitDef(o) : sim.getStructureDef(o))?.weapon).map(tileOf));
    if ((armed && near(at, armed, SAFE_TILES)) || (e.lastHitTick > 0 && sim.tick - e.lastHitTick <= FOUND_TICKS)) {
      const foe = armed ?? nearest(at, seen.map(tileOf));
      const away = foe && places.filter((p) => sim.sameGroundRegion(at, p) && !near(p, foe, SAFE_TILES) && distSq(p, foe) > distSq(at, foe)).sort((a, b) => distSq(at, a) - distSq(at, b))[0];
      if (away) {
        ctx.issue({ type: 'MOVE', unitIds: [e.id], target: away });
        continue;
      }
    }
    if (e.order === 'attack') {
      kept += cost;
      continue;
    }
    const prey = seen
      .map((t) => {
        const f = sim.droneForecast(e.id, t.id);
        if (!f || f.jammed || f.tiles > WALK_TILES) return { t, worth: 0 };
        const share = shareArriving(drone, Math.max(1, ready), guns.filter((g) => near(g.at, tileOf(t), g.gun.reachTiles + 1)).map((g) => g.gun));
        const need = Math.max(1, Math.ceil(t.hp / THEATRE_DRONES.damage)) - (hunted.get(t.id) ?? 0);
        // Not worth more drones than it costs itself.
        return { t, worth: share < LEAST_PCT || need <= 0 || need * cost > costOf(ctx, t) * 2 ? 0 : Math.floor((costOf(ctx, t) * share) / need) };
      })
      .filter((o) => o.worth > 0)
      .sort((a, b) => b.worth - a.worth || a.t.id - b.t.id)[0];
    if (prey) {
      kept += cost;
      if (e.cooldown === 0 && purse >= cost + KEPT) {
        ctx.issue({ type: 'ATTACK', unitIds: [e.id], targetId: prey.t.id });
        hunted.set(prey.t.id, (hunted.get(prey.t.id) ?? 0) + 1);
      }
      continue;
    }
    const to = post(at);
    if (to && idle(e) && !near(at, to, STRAY_TILES)) ctx.issue({ type: 'MOVE', unitIds: [e.id], target: to });
  }
  const limit = sim.unitLimit(nationId, team.id);
  if (limit && limit.have < limit.most && troops.length >= (limit.have + 1) * ARMY_FOR_TEAM && purse >= team.cost + kept) {
    const at = post(null);
    if (at) build(ctx, team.id, at);
  }
  return kept ? kept + KEPT : 0;
}

/** Where a hostile drone in sight is going, unless a point defence there jams it already. */
export function dronesComing(ctx: ChairContext, mine: readonly Entity[]): TilePos | null {
  for (const d of seenEnemies(ctx)) {
    if (!d.flight || d.flight.end) continue;
    const at = tileOf(d);
    if (!mine.some((e) => e.kind === 'structure' && ctx.sim.getStructureDef(e)?.jamsTiles && near(tileOf(e), at, THEATRE_DRONES.jamTiles))) return at;
  }
  return null;
}

/** The hostile crew in sight nearest to these troops: whoever is idle goes for it. */
export function huntCrews(ctx: ChairContext, troops: readonly Entity[]): void {
  for (const crew of seenEnemies(ctx).filter((e) => e.kind === 'unit' && isTeam(ctx, e))) {
    const at = tileOf(crew);
    const go = troops.filter((e) => idle(e) && near(tileOf(e), at, 14) && ctx.sim.sameGroundRegion(tileOf(e), at)).slice(0, 4);
    if (go.length) ctx.issue({ type: 'ATTACK', unitIds: go.map((e) => e.id), targetId: crew.id });
  }
}
