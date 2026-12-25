/** The support power Field orders offer an attack: what it is for, where it lands and when it is not offered. Run by test:relay. */
import assert from 'node:assert/strict';
import { SUBTILES_PER_TILE as S, Simulation, type Entity } from '@/engine';
import { TICK_RATE_HZ } from '@/shared/types';
import { COUNTRIES } from '@/config/countries';
import { attackPower } from '../attackPower';
import { isEntityVisibleTo } from '../renderer';

/** Tanks of `countryId` beside a hostile base's defences, with every support power ready. */
function field(countryId: string) {
  const sim = new Simulation({
    matchId: 'POWER', matchSeed: 4, tickRateHz: TICK_RATE_HZ, inputDelayTicks: 1, mapId: 'usa',
    players: [{ id: 'me', name: 'Me', slot: 0, countryId }, { id: 'other', name: 'Other', slot: 1, countryId: 'russia' }],
    steadyWar: true, longGuns: true, spacing: true, bigFights: true, finalRules: true,
  });
  const me = sim.getPlayer('me');
  const other = sim.getPlayer('other');
  const make = sim as unknown as { spawnUnitNear(p: typeof me, def: unknown, near: Entity): Entity };
  const base = sim.state.entities.find((e) => e.ownerId === 'other' && e.kind === 'structure')!;
  const army = Array.from({ length: 8 }, () => make.spawnUnitNear(me, me.techTree.units.light_tank, base));
  const foes = Array.from({ length: 4 }, () => make.spawnUnitNear(other, other.techTree.units.heavy_tank, base));
  const put = (e: Entity, x: number, y: number) => {
    e.x = e.prevX = Math.round((base.x / S + x) * S);
    e.y = e.prevY = Math.round((base.y / S + y) * S);
  };
  sim.step([]);
  const ready = (on: boolean) => {
    (sim as unknown as { isPowerReady(): boolean }).isPowerReady = () => on;
  };
  ready(true);
  const ask = (units = army) => attackPower(sim, 'me', units, (e) => isEntityVisibleTo(sim, sim.getVisibility('me'), 'me', e), sim.getVisibility('me'));
  return { sim, me, army, foes, put, ready, ask };
}

{
  const { sim, army, foes, put, ready, ask } = field('usa');
  army.forEach((u, i) => put(u, -8 + (i % 2), i));
  foes.forEach((u, i) => put(u, -1 + (i % 2), 6 + (i >> 1)));
  sim.step([]);
  const bombs = ask();
  assert.equal(bombs?.id, 'airstrike', `against tanks in front it offers ${bombs?.id}`);
  assert(foes.some((e) => Math.hypot(e.x / S - bombs!.target.x - 0.5, e.y / S - bombs!.target.y - 0.5) < 2), 'the bombs miss the tanks');
  assert(!army.some((e) => Math.hypot(e.x / S - bombs!.target.x - 0.5, e.y / S - bombs!.target.y - 0.5) < 3), 'the bombs hit the army');
  assert.equal(ask([]), null, 'it is offered without an attack');
  ready(false);
  assert.equal(ask(), null, 'it is offered before it is ready');
  ready(true);
  // In the middle of them there is no place for bombs.
  army.forEach((u, i) => put(u, -1 + (i % 2), 5 + (i >> 1)));
  assert.notEqual(ask()?.id, 'airstrike', 'bombs are offered on top of the own army');
  // What nobody sees is not told.
  assert.equal(attackPower(sim, 'me', army, () => false, sim.getVisibility('me')), null, 'it gives away what the fog hides');
}

{
  const nation = Object.values(COUNTRIES).find((c) => c.supportPowers.includes('paratrooper_drop') && c.supportPowers.includes('emergency_repair'))!;
  const { sim, me, army, foes, put, ask } = field(nation.id);
  army.forEach((u, i) => put(u, -8 + (i % 2), i));
  foes.forEach((u, i) => put(u, -1 + (i % 2), 6 + (i >> 1)));
  sim.step([]);
  for (const u of army) u.order = 'idle';
  assert.equal(ask(), null, 'whole tanks that do not fight are offered something');
  for (const u of army) u.hp = Math.floor(u.maxHp / 3);
  assert.equal(ask()?.id, 'emergency_repair', 'a badly hit army is not mended');
  for (const u of army) {
    u.hp = u.maxHp;
    u.order = 'attack';
  }
  const drop = ask();
  assert.equal(drop?.id, 'paratrooper_drop', `a fight at the front is offered ${drop?.id}`);
  const before = sim.state.entities.filter((e) => e.ownerId === 'me' && e.kind === 'unit').length;
  delete (sim as unknown as { isPowerReady?: unknown }).isPowerReady;
  (sim as unknown as { applyPowerEffect(...a: unknown[]): boolean }).applyPowerEffect(me, me.techTree.supportPowers.find((p) => p.id === drop!.id), drop!.target, false);
  assert(sim.state.entities.filter((e) => e.ownerId === 'me' && e.kind === 'unit').length > before, 'the squad cannot land where it is offered');
}
console.log('attack power: bombs clear of the own army, a repair for the badly hit, a squad beside the front, nothing through the fog');
