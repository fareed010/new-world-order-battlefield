/** The Defence Minister's program: magazines first, then bases that are down, then batteries where the last strikes got through. */
import { BATTERIES, CHAIR_AIR, CHAIR_DEFENCE, CHAIR_GROUND, CHAIR_NAVY, chairIndex, type AimId, type FirePolicy } from '@/config/theatre';
import type { StructureTypeId, TilePos } from '@/shared/types';
import type { Entity } from '../../types';
import { asked, distSq, isUp, near, own, tileOf } from './field';
import type { ChairContext } from './index';

/** Kept for interceptors before anything else is paid. */
const RESERVE = 500;
const BATTERIES_WANTED = 10;
const NEAR_TILES = 7;
const FIRST: Readonly<Record<AimId, number>> = { strait: CHAIR_NAVY, blockade: CHAIR_NAVY, disarm: CHAIR_AIR, expel: CHAIR_AIR, coalition: 0, foothold: CHAIR_GROUND };

export function thinkDefence(ctx: ChairContext): void {
  const { view, plan, issue } = ctx;
  const mine = own(ctx);
  const purse = view.purses[chairIndex(CHAIR_DEFENCE)];
  const armed = mine.flatMap((e) => {
    const id = ctx.sim.getStructureDef(e)?.airDefence ?? ctx.sim.getUnitDef(e)?.airDefence;
    return id && e.battery ? [{ id, rounds: e.battery.rounds, full: BATTERIES[id].magazine }] : [];
  });
  const big = armed.filter((b) => b.id !== 'point');
  const loaded = Math.floor((big.reduce((n, b) => n + b.rounds, 0) * 100) / Math.max(1, big.reduce((n, b) => n + b.full, 0)));
  const policy: FirePolicy = loaded < 34 ? 'hold' : loaded > 60 ? 'save' : view.policy;
  if (policy !== view.policy) issue({ type: 'SET_FIRE_POLICY', policy });
  const first = plan.aim ? FIRST[plan.aim] : 0;
  if (first !== view.priority) issue({ type: 'SET_PRIORITY', chair: first });

  const broken = mine.filter((e) => e.kind === 'structure' && e.complete && !e.repairing && e.hp * 100 < e.maxHp * 85);
  const down = broken.filter((e) => !isUp(e));
  const mend = down.length ? down : purse > RESERVE ? broken : [];
  if (mend.length) issue({ type: 'REPAIR', structureIds: mend.slice(0, 3).map((e) => e.id), enabled: true });
  if (down.length === 0) buildUp(ctx, mine, purse);
}

function buildUp(ctx: ChairContext, mine: readonly Entity[], purse: number): void {
  const { view, sim, nationId } = ctx;
  const { structures } = sim.getPlayer(nationId).techTree;
  const makesLaunchers = mine.some((e) => e.typeId === 'missile_garrison' || e.typeId === 'forward_base');
  if (!makesLaunchers && purse >= structures.forward_base.cost + RESERVE) {
    const lane = view.def.lanes[0];
    const bases = mine.filter((e) => e.kind === 'structure').sort((a, b) => distSq(tileOf(a), lane) - distSq(tileOf(b), lane) || a.id - b.id);
    for (const e of bases) if (place(ctx, 'forward_base', tileOf(e))) return;
  }
  const guards = mine.filter((e) => e.kind === 'structure' && e.battery);
  if (guards.length >= BATTERIES_WANTED + view.def.sides[view.side].exports.length) return;
  const hits = view.news.filter((n) => n.kind === 'leaked' && n.x !== undefined);
  const last = hits.at(-1);
  const at = asked(view, CHAIR_DEFENCE, 'cover') ?? (last ? { x: last.x!, y: last.y! } : null);
  if (!at) return;
  const type: StructureTypeId = last?.id === 'ballistic' || last?.id === 'strike_jet' ? 'sam_long' : 'sam_medium';
  const pick = purse >= structures[type].cost + RESERVE ? type : purse >= structures.sam_point.cost + RESERVE ? 'sam_point' : null;
  if (!pick || guards.filter((e) => near(tileOf(e), at, NEAR_TILES)).length >= 3) return;
  place(ctx, pick, at);
}

/** On the first free ground in growing squares round a place. */
function place(ctx: ChairContext, structureTypeId: StructureTypeId, at: Readonly<TilePos>): boolean {
  for (let r = 2; r <= NEAR_TILES; r++) {
    for (let y = -r; y <= r; y++) {
      for (let x = -r; x <= r; x += Math.abs(y) === r ? 1 : 2 * r) {
        const position = { x: at.x + x, y: at.y + y };
        if (!ctx.sim.canPlaceStructure(ctx.nationId, structureTypeId, position)) continue;
        ctx.issue({ type: 'BUILD_STRUCTURE', structureTypeId, position });
        return true;
      }
    }
  }
  return false;
}
