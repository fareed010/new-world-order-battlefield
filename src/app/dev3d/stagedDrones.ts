/**
 * FPV drones for the workbench (`/dev3d?drones=1&staged=1`). The bots do not train Drone Teams, so without this no drone ever
 * flies there. Every nation gets three teams near the local base and three targets on the far side of it, which do not die; the
 * teams are sent again whenever they are done. With eight nations that is 24 drones in the air, the most of a full battle.
 */
import { DRONE_JAMMERS, DRONE_TEAM } from '@/config/arsenal';
import type { ResolvedUnit } from '@/config/countries';
import { SUBTILES_PER_TILE as S, isTilePassable, type Entity, type PlayerState, type Simulation } from '@/engine';
import type { EntityId, GameCommand } from '@/shared/types';

const TEAMS = 3;
/** Tiles from the middle to the teams, and to the targets on the other side. */
const NEAR = 5;
const FAR = 13;
const STURDY = 1_000_000;

interface Inside {
  spawnUnitNear(p: PlayerState, def: ResolvedUnit, near: Pick<Entity, 'x' | 'y' | 'tileW' | 'tileH'>): Entity;
}

/** Returns the orders of a tick. */
export function stageDrones(sim: Simulation, localId: string): (tick: number) => GameCommand[] {
  const { state } = sim;
  const me = state.players.find((p) => p.id === localId)!;
  const rivals = state.players.filter((p) => p.id !== localId);
  const taken = new Set<number>();
  /** The free tile nearest to this one. */
  const free = (x: number, y: number): [number, number] => {
    for (let r = 0; r < 12; r++)
      for (let dy = -r; dy <= r; dy++)
        for (let dx = -r; dx <= r; dx++) {
          const [tx, ty] = [Math.round(x) + dx, Math.round(y) + dy];
          const key = ty * state.width + tx;
          if (Math.max(Math.abs(dx), Math.abs(dy)) !== r || taken.has(key) || !isTilePassable(state, tx, ty)) continue;
          taken.add(key);
          return [tx, ty];
        }
    throw new Error('staged drones: no free ground at the base');
  };
  const put = (p: PlayerState, typeId: string, x: number, y: number): Entity => {
    const [tx, ty] = free(x, y);
    const at = { x: tx * S + S / 2, y: ty * S + S / 2 };
    const e = (sim as unknown as Inside).spawnUnitNear(p, p.techTree.units[typeId], { ...at, tileW: 1, tileH: 1 });
    Object.assign(e, { ...at, prevX: at.x, prevY: at.y, maxHp: STURDY, hp: STURDY, holdPosition: true });
    return e;
  };
  const sent: { p: PlayerState; team: Entity; targetId: EntityId }[] = [];
  state.players.forEach((p, i) => {
    const victim = p === me ? rivals[0] : me;
    const turn = (i / state.players.length) * Math.PI * 2 + Math.PI;
    const [cx, cy] = [Math.cos(turn), Math.sin(turn)];
    p.credits = STURDY;
    for (let n = 0; n < TEAMS; n++) {
      const off = (n - 1) * 2.4;
      const team = put(p, DRONE_TEAM.id, me.spawn.x + cx * NEAR - cy * off, me.spawn.y + cy * NEAR + cx * off);
      const target = put(victim, n === 1 ? 'harvester' : 'light_tank', me.spawn.x - cx * FAR - cy * off, me.spawn.y - cy * FAR + cx * off);
      target.order = 'idle';
      put(p, 'engineer', target.x / S - cx * 3, target.y / S - cy * 3);
      sent.push({ p, team, targetId: target.id });
    }
  });
  const jams = Object.keys(DRONE_JAMMERS).find((id) => rivals[0].techTree.units[id]);
  if (jams) put(rivals[0], jams, me.spawn.x + 14, me.spawn.y + 9);
  let seq = 0;
  return (tick) =>
    sent
      .filter(({ team }) => team.hp > 0 && team.order !== 'attack' && !state.entities.some((e) => e.flight?.teamId === team.id))
      .map(({ p, team, targetId }) => ({ type: 'ATTACK', unitIds: [team.id], targetId, playerId: p.id, tick, seq: 1_000_000 + seq++ }));
}
