/**
 * The ready support power that helps an attack under way, and where: Field orders offer it as one press. Bombs go on what
 * holds the army up and never on own or allied units, a repair on its worst hurt, a squad beside those who fight. Only
 * what the nation sees counts. Pure TypeScript.
 */

import { SUBTILES_PER_TILE as S, isTilePassable, type Entity, type Simulation } from '@/engine';
import type { PlayerId, TilePos } from '@/shared/types';
import { unitStrength } from './hudText';
import { structureName } from './theatre/view';

export interface AttackPower {
  id: string;
  name: string;
  target: TilePos;
  why: string;
}

/** Enemies this near (tiles) to a unit of the attack are what it fights. */
const REACH = 12;
/** Bombs are for this much strength at least: a defence, or a group of tanks. */
const WORTH = 2;
/** Own units stay this far (tiles) out of the blast. */
const CLEAR = 1;
/** A repair is for so many units with less than this share of their hull. */
const HURT = { units: 4, hull: 0.6 } as const;
/** A squad lands this near (tiles) to those who fight. */
const LANDING = 4;

const middle = (e: Readonly<Entity>) => (e.kind === 'structure' ? { x: e.x + (e.tileW * S) / 2, y: e.y + (e.tileH * S) / 2 } : e);
const tileOf = (e: Readonly<Entity>): TilePos => ({ x: Math.floor(middle(e).x / S), y: Math.floor(middle(e).y / S) });
const apart = (e: Readonly<Entity>, t: TilePos) => Math.hypot(middle(e).x / S - t.x - 0.5, middle(e).y / S - t.y - 0.5);

export function attackPower(sim: Simulation, nationId: PlayerId, army: readonly Entity[], sees: (e: Entity) => boolean, visible: Uint8Array): AttackPower | null {
  const ready = sim.findPlayer(nationId)?.techTree.supportPowers.filter((p) => sim.isPowerReady(nationId, p.id)) ?? [];
  if (!ready.length || !army.length) return null;
  const { entities, width, height } = sim.state;
  const weigh = (e: Entity) => {
    const def = e.kind === 'structure' ? sim.getStructureDef(e) : sim.getUnitDef(e);
    return def?.weapon ? unitStrength(def.cost, e.kind === 'unit' && e.category === 'infantry') : 0;
  };
  const near = (e: Entity) => army.some((u) => Math.abs(u.x - middle(e).x) <= REACH * S && Math.abs(u.y - middle(e).y) <= REACH * S);
  const foes = entities.filter((e) => e.hp > 0 && e.transportId === null && sim.isHostile(nationId, e.ownerId) && weigh(e) > 0 && near(e) && sees(e));
  if (!foes.length) return null;
  for (const p of ready) {
    if (p.kind === 'strike' || p.kind === 'damage_over_time') {
      const friends = entities.filter((e) => e.hp > 0 && e.transportId === null && !sim.isHostile(nationId, e.ownerId));
      const spots = foes
        .map((at) => ({ at, worth: foes.filter((e) => apart(e, tileOf(at)) <= p.radiusTiles).reduce((n, e) => n + weigh(e), 0) }))
        .filter(({ at, worth }) => worth >= WORTH && !friends.some((e) => apart(e, tileOf(at)) <= p.radiusTiles + CLEAR + (e.kind === 'structure' ? e.tileW / 2 : 0)))
        .sort((a, b) => b.worth - a.worth || a.at.id - b.at.id);
      if (!spots.length) continue;
      const { at } = spots[0];
      const name = (at.kind === 'structure' ? structureName(sim, at) : sim.getUnitDef(at)?.name) ?? 'enemy';
      return { id: p.id, name: p.name, target: tileOf(at), why: `Hits the ${name} in your army's way` };
    }
    if (p.kind === 'repair') {
      const hurt = army.filter((e) => e.hp < e.maxHp * HURT.hull);
      const around = (at: Entity) => hurt.filter((e) => apart(e, tileOf(at)) <= p.radiusTiles).length;
      const at = hurt.map((e) => ({ e, n: around(e) })).sort((a, b) => b.n - a.n || a.e.id - b.e.id)[0];
      if (at && at.n >= HURT.units) return { id: p.id, name: p.name, target: tileOf(at.e), why: `Mends ${at.n} badly hit units of the attack` };
    }
    if (p.kind === 'spawn') {
      const front = army.find((e) => e.layer !== 'air' && !e.naval && e.order === 'attack');
      if (!front) continue;
      const { x, y } = tileOf(front);
      for (let r = 1; r <= LANDING; r++)
        for (let ty = y - r; ty <= y + r; ty++)
          for (let tx = x - r; tx <= x + r; tx++) {
            if (Math.max(Math.abs(tx - x), Math.abs(ty - y)) !== r || tx < 0 || ty < 0 || tx >= width || ty >= height) continue;
            if (visible[ty * width + tx] === 2 && isTilePassable(sim.state, tx, ty) && sim.sameGroundRegion({ x, y }, { x: tx, y: ty })) return { id: p.id, name: p.name, target: { x: tx, y: ty }, why: 'Lands a squad beside those who fight' };
          }
    }
  }
  return null;
}
