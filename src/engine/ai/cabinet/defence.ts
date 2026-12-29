/** The Defence Minister's program: magazines first, then bases that are down, then batteries where the last strikes got through. */
import { ALERT, BATTERIES, CHAIR_AIR, CHAIR_DEFENCE, CHAIR_GROUND, CHAIR_NAVY, FLIGHTS, OPS, chairIndex, type AimId, type FirePolicy } from '@/config/theatre';
import type { StructureTypeId, TilePos } from '@/shared/types';
import type { Entity } from '../../types';
import { may } from './court';
import { asked, distSq, isUp, near, own, tileOf } from './field';
import { dronesComing } from './drones';
import type { ChairContext } from './index';

/** Kept when a battery is bought. */
const RESERVE = 300;
/** While the line for upkeep holds this much, what is only damaged is mended too. */
const MEND_FROM = 400;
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
  const big = armed.filter((b) => !BATTERIES[b.id].spends);
  const loaded = Math.floor((big.reduce((n, b) => n + b.rounds, 0) * 100) / Math.max(1, big.reduce((n, b) => n + b.full, 0)));
  const alarm = threatened(ctx, mine);
  if (alarm) issue({ type: 'RUN_OP', op: 'alert', target: alarm });
  // The engineers go where they bring most back.
  const hurt = mine.filter((e) => e.kind === 'structure' && may(ctx, { type: 'RUN_OP', op: 'engineers', targetId: e.id })).sort((a, b) => worthMending(ctx, b) - worthMending(ctx, a) || a.id - b.id)[0];
  if (hurt) issue({ type: 'RUN_OP', op: 'engineers', targetId: hurt.id });
  const policy: FirePolicy = loaded < 34 ? 'hold' : loaded > 60 ? 'save' : view.policy;
  if (policy !== view.policy) issue({ type: 'SET_FIRE_POLICY', policy });
  const first = plan.aim ? FIRST[plan.aim] : 0;
  if (first !== view.priority) issue({ type: 'SET_PRIORITY', chair: first });

  const broken = mine.filter((e) => e.kind === 'structure' && e.complete && !e.repairing && e.hp * 100 < e.maxHp * 85);
  const down = broken.filter((e) => !isUp(e));
  const mend = down.length ? down : view.upkeep > MEND_FROM ? broken : [];
  if (mend.length) issue({ type: 'REPAIR', structureIds: mend.slice(0, 3).map((e) => e.id), enabled: true });
  if (down.length === 0) buildUp(ctx, mine, purse);
}

/** What is missing of a base, by its price; what is down counts twice. */
const worthMending = ({ sim }: ChairContext, e: Entity): number => Math.floor(((sim.getStructureDef(e)?.cost ?? 0) * (e.maxHp - e.hp + 1)) / e.maxHp) * (isUp(e) ? 1 : 2);

/** An alert takes its batteries this long to be of use. */
const LEAD_TICKS = 60;
/** The place where what flies in would do most harm and batteries can still stop some of it; null when the alert is there already or none pays. */
export function threatened(ctx: ChairContext, mine: readonly Entity[]): TilePos | null {
  const { view, sim } = ctx;
  if (view.purses[chairIndex(CHAIR_DEFENCE)] < OPS.alert.cost) return null;
  const guns = mine.filter((e) => e.battery && e.battery.rounds > 0 && isUp(e)).map(tileOf);
  const waves = new Map<string, { at: TilePos; harm: number }>();
  for (const f of view.flights) {
    if (f.own || f.phase !== 'out' || FLIGHTS[f.kind].damage === 0 || f.arriveAt - view.tick < LEAD_TICKS) continue;
    const key = `${f.target.x}/${f.target.y}`;
    const wave = waves.get(key) ?? { at: { x: f.target.x, y: f.target.y }, harm: 0 };
    wave.harm += f.count * FLIGHTS[f.kind].damage;
    waves.set(key, wave);
  }
  let best: TilePos | null = null;
  let most = view.alert ? 2 * (waves.get(`${view.alert.x}/${view.alert.y}`)?.harm ?? 0) : 0;
  for (const { at, harm } of waves.values()) {
    if (view.alert && near(view.alert, at, 4)) continue;
    if (!guns.some((g) => near(g, at, ALERT.withinTiles))) continue;
    const own = mine.find((e) => near(tileOf(e), at, 3));
    const cost = own ? ((own.kind === 'structure' ? sim.getStructureDef(own) : sim.getUnitDef(own))?.cost ?? 0) : 0;
    const worth = Math.floor((harm * (1_000 + cost)) / 1_000);
    if (own && worth > most) [best, most] = [at, worth];
  }
  return best && may(ctx, { type: 'RUN_OP', op: 'alert', target: best }) ? best : null;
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
  const drones = purse >= structures.sam_point.cost + RESERVE ? dronesComing(ctx, mine) : null;
  if (drones && place(ctx, 'sam_point', drones)) return;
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
