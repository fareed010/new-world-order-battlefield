/** A battle against bots is the same after a reload: its diary, through storage and back, leads to the same state, and goes on from there. */
import assert from 'node:assert/strict';
import { LockstepLoop, Simulation, SkirmishHost, type BattleDiary, type SkirmishBot } from '@/engine';
import { AIController } from '@/engine/ai/AIController';
import type { GameCommandInput, MatchConfig } from '@/shared/types';
import { CHAIR_AIR, CHAIR_NAVY } from '@/config/theatre/chairs';
import { crisisSession } from '../crisis';
import { HUMAN_PLAYER_ID, createSkirmish } from '../skirmish';

const store = new Map<string, string>();
Object.assign(globalThis, {
  sessionStorage: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) },
  window: new EventTarget(),
  document: new EventTarget(),
});

type Orders = (sim: Simulation, tick: number) => GameCommandInput[];

/** Plays until `ticks`, from a diary or from the start. After what the diary holds, `orders` go on. */
function play(config: MatchConfig, bots: readonly SkirmishBot[], ticks: number, before: BattleDiary | null, orders: Orders) {
  const sim = new Simulation(config);
  const host = new SkirmishHost(sim, HUMAN_PLAYER_ID, bots, before);
  const loop = new LockstepLoop(sim, host, HUMAN_PLAYER_ID);
  const hashes: number[] = [];
  while (sim.tick < ticks) {
    // The player's page orders nothing while the past is played again.
    if (sim.tick >= host.replayThrough) for (const c of orders(sim, sim.tick)) loop.issue(c);
    assert.equal(loop.stepAvailable(1), 1);
    if (sim.tick % 50 === 0) hashes.push(sim.checksum());
  }
  hashes.push(sim.checksum());
  return { host, hashes };
}

async function main() {
  const { clearDiary, diaryOutdated, keepDiary, loadDiary } = await import('../battleDiary');
  function survives(what: string, config: MatchConfig, bots: readonly SkirmishBot[], orders: () => Orders, least: number) {
    const whole = play(config, bots, 1400, null, orders());
    const first = play(config, bots, 1400, null, orders());
    assert.ok(first.host.diary.orders.length >= least, `${what}: the player ordered something`);
    const stop = keepDiary(config.matchId, first.host.diary, () => true);
    window.dispatchEvent(new Event('pagehide'));
    stop();
    const kept = loadDiary(config.matchId);
    assert.ok(kept, `${what}: the diary was kept`);
    const again = play(config, bots, 1400, kept, () => []);
    assert.deepEqual(again.hashes, whole.hashes, `${what}: the battle after a reload is another one`);
    assert.deepEqual(again.host.diary.orders, first.host.diary.orders, `${what}: the diary goes on, for the next reload`);
    clearDiary(config.matchId);
    assert.equal(loadDiary(config.matchId), null);
  }
  const battle = createSkirmish({ playerName: 'P', countryId: 'usa', mapId: 'irn', mode: 'ffa', opponents: [{ countryId: 'iran', difficulty: 'hard' }] });
  survives('battle', battle.config, battle.bots, () => {
    let general: AIController | null = null;
    return (sim) => (general ??= new AIController(sim, HUMAN_PLAYER_ID, 'hard')).update() as GameCommandInput[];
  }, 10);
  const war = crisisSession({ theatre: 'gulf', side: 0, chair: CHAIR_AIR }, 'P');
  survives('World Crisis', war.config, war.bots, () => (_, tick) => (tick === 300 ? [{ type: 'CLAIM_VACANT_ROLE', role: CHAIR_NAVY, seq: 0 } as GameCommandInput] : []), 1);

  // Rules that have changed since would lead to another battle.
  store.set('rts:orders:old', JSON.stringify({ rules: 'other', through: 5, orders: [] }));
  assert.equal(loadDiary('old'), null);
  assert.equal(diaryOutdated('old'), true, 'the player is not told why his battle starts again');
  assert.equal(diaryOutdated('none'), false);
  console.log('battle diary: ok');
}
void main();
