/**
 * Whom an AI attacks in a war of three sides or more (AIController.worthAttacking). Every wave went to the nearest rival and every last
 * blow to the weakest: on the world map Iran was out by minute 6 and Russia by minute 8, and the USA and the UK won every war of five.
 */
import assert from 'node:assert/strict';
import { AI_FINISH_WEAK_TICK, AI_SIEGE_UNITS, AI_TURN_TICKS } from '@/config/ai';
import { NEW_BATTLE, PLAYABLE_COUNTRY_IDS } from '@/config/countries';
import { WORLD_MAP_ID } from '@/config/maps';
import { TICK_RATE_HZ, compareCommands, type PlayerId } from '@/shared/types';
import type { LocalCommand } from '../LockstepLoop';
import { AIController } from '../ai/AIController';
import { Simulation } from '../Simulation';
import type { Entity, PlayerState } from '../types';

const MINUTE = TICK_RATE_HZ * 60;
const S = 256;

interface SimPriv {
  st: { tick: number };
  spawnUnitNear(p: PlayerState, def: unknown, near: Entity): Entity;
}
interface AiPriv {
  attackers: Set<number>;
  worthAttacking(me: PlayerState, own: readonly Entity[], enemies: readonly Entity[]): { next: PlayerId | null; finish: ReadonlySet<PlayerId>; weak: readonly PlayerState[] } | null;
  formUp(wave: Entity[], target: { x: number; y: number }, out: LocalCommand[]): boolean;
  sendFormed(army: Entity[], launched: Set<number>, out: LocalCommand[]): void;
  breakOff(me: PlayerState, army: Entity[], worth: { weak: readonly PlayerState[] } | null, out: LocalCommand[]): void;
}

function war(nations: number, seed = 5, humans: readonly PlayerId[] = []) {
  const players = PLAYABLE_COUNTRY_IDS.slice(0, nations).map((countryId, slot) => ({ id: `n-${slot}`, name: countryId, slot, countryId, control: 'ai' as const }));
  const sim = new Simulation({ matchId: 'SIDES', matchSeed: seed, tickRateHz: TICK_RATE_HZ, inputDelayTicks: 1, mapId: WORLD_MAP_ID, ...NEW_BATTLE, mapEvents: true, players });
  const priv = sim as unknown as SimPriv;
  const ais = sim.state.players.map((p) => new AIController(sim, p.id, 'medium', new Set(humans)));
  const { players: all, entities } = sim.state;
  /** Riflemen for so many hundred dollars for a nation, at somebody's start. */
  const arm = (i: number, hundreds: number, at = i): Entity[] => {
    const yard = entities.find((e) => e.ownerId === all[at].id)!;
    const { rifleman } = all[i].techTree.units;
    return Array.from({ length: Math.ceil((hundreds * 100) / rifleman.cost) }, () => priv.spawnUnitNear(all[i], rifleman, yard));
  };
  const worth = (i: number) => (ais[i] as unknown as AiPriv).worthAttacking(all[i], entities.filter((e) => e.ownerId === all[i].id), entities.filter((e) => e.ownerId !== all[i].id && sim.isHostile(all[i].id, e.ownerId)));
  return { sim, ais, all, arm, worth, at: (tick: number) => void (priv.st.tick = tick) };
}

{
  const w = war(2);
  assert.equal(w.worth(0), null, 'a war of two sides is not touched');
}
{
  const w = war(5);
  for (let i = 0; i < 5; i++) w.arm(i, 60);
  for (let turn = 0; turn < 4; turn++) {
    w.at(turn * AI_TURN_TICKS);
    const next = w.all.map((_, i) => w.worth(i)!.next);
    assert.equal(new Set(next).size, 5, `turn ${turn}: five equal nations go for ${next.join(', ')}, some of them for the same one`);
    assert.ok(next.every((id, i) => id !== w.all[i].id && id !== null), `turn ${turn}: somebody has no rival`);
  }
  assert.equal(new Set(Array.from({ length: 4 }, (_, turn) => (w.at(turn * AI_TURN_TICKS), w.worth(0)!.next))).size, 4, 'in four turns a nation meets each of its four rivals');
}
{
  // The second is beaten: nobody's next, and whoever is at its base goes home. The strongest may finish it later on.
  const w = war(5);
  for (const i of [0, 2, 3, 4]) w.arm(i, i === 4 ? 63 : 60);
  for (let turn = 0; turn < 4; turn++) {
    w.at(turn * AI_TURN_TICKS);
    for (const i of [0, 2, 3, 4]) assert.notEqual(w.worth(i)!.next, 'n-1', `turn ${turn}: ${w.all[i].id} goes for the beaten nation`);
  }
  assert.equal(w.worth(0)!.finish.size, 0, 'nobody finishes the weak early');
  const party = w.arm(0, 6, 1);
  const ai = w.ais[0] as unknown as AiPriv;
  for (const u of party) ai.attackers.add(u.id);
  const out: LocalCommand[] = [];
  ai.breakOff(w.all[0], party, w.worth(0), out);
  const [order] = out;
  assert.ok(order?.type === 'MOVE' && !order.attackMove && order.unitIds.length === party.length, `a party at a beaten nation's base stays: ${JSON.stringify(out)}`);
  assert.equal(ai.attackers.size, 0);
  w.at(AI_FINISH_WEAK_TICK);
  assert.ok(w.worth(0)!.finish.has('n-1') && w.worth(2)!.finish.size === 0, 'late in the war only the strongest finishes the weak');
}
{
  const w = war(5, 5, ['n-1']);
  for (let i = 0; i < 5; i++) w.arm(i, i === 1 ? 30 : 60);
  w.at(0);
  assert.equal(w.worth(0)!.next, 'n-1', 'a person with a small army is left alone');
}
{
  // The leader comes first, for two at once and no more.
  const w = war(5);
  for (let i = 0; i < 5; i++) w.arm(i, i === 2 ? 110 : 60);
  for (const i of [0, 1, 3, 4]) assert.equal(w.worth(i)!.next, 'n-2', `${w.all[i].id} does not go for the leader`);
  for (const i of [0, 1]) for (const u of w.arm(i, AI_SIEGE_UNITS * 2, 2)) assert.ok(Math.abs(u.x - w.all[2].spawn.x * S) < 12 * S, 'setup: the party stands at the base');
  for (const i of [3, 4]) assert.notEqual(w.worth(i)!.next, 'n-2', `${w.all[i].id} is the third at one base`);
}

{
  // A wave marches past the nations on its road. Attack-moving, it fought each of them, and China, in the middle, won 2% of 60 wars at Ruthless.
  const orders = (nations: number): LocalCommand[] => {
    const w = war(nations);
    const wave = w.arm(0, 60);
    const plane = wave.pop()!;
    plane.layer = 'air';
    const ai = w.ais[0] as unknown as AiPriv;
    for (const u of [...wave, plane]) ai.attackers.add(u.id);
    const out: LocalCommand[] = [];
    assert.ok(ai.formUp([...wave, plane], w.all[1].spawn, out), 'setup: the wave forms up');
    const launched = out.splice(0);
    w.at(100_000);
    ai.sendFormed([...wave, plane], new Set(), out);
    const sent = out.find((c) => c.type === 'MOVE' && c.unitIds.includes(plane.id));
    assert.ok(sent?.type === 'MOVE' && launched.length > 0);
    assert.equal(sent.attackMove === true, nations === 2, `aircraft in a war of ${nations}`);
    return launched;
  };
  assert.ok(orders(3).every((c) => c.type === 'MOVE' && !c.attackMove), 'among many a wave stops to fight whoever lives on its road');
  assert.ok(orders(2).every((c) => c.type === 'MOVE' && c.attackMove), 'in a duel it fights its way');
}

const alive = [1, 2].map((seed) => {
  const { sim, ais } = war(5, seed);
  while (sim.tick < 9 * MINUTE) sim.step(ais.flatMap((ai) => ai.update().map((c, seq) => ({ ...c, playerId: ai.playerId, tick: sim.tick + 1, seq }))).sort(compareCommands));
  return sim.state.players.filter((p) => !p.defeated).length;
});
assert.deepEqual(alive, [5, 5], `after nine minutes of a war of five ${alive.join(' and ')} nations are left: some fall before the war has begun`);

console.log('manySides: five equal nations each have a rival of their own; the beaten recover, the leader has two against him, a person is never spared; after nine minutes all five are in the war');
