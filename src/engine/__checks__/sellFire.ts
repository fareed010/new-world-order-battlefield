/**
 * Sell-and-fire (polish loop 26, SIM_VERSION 35), run by test:determinism: a charged superweapon
 * whose site is sold earlier in the same tick's command list does not fire (isPowerReady re-checks
 * the site, as it does for support powers). Before, the player got the sell refund and the strike.
 */

import type { GameCommand, MatchConfig } from '@/shared/types';
import { Simulation } from '../Simulation';
import { SUBTILES_PER_TILE as S, Terrain, type Entity, type PlayerState } from '../types';

function fail(msg: string): never {
  console.error(`FAIL: sellFire: ${msg}`);
  process.exit(1);
}

type SimPriv = { placeStructure: (p: PlayerState, def: unknown, x: number, y: number, complete: boolean) => Entity };

export function checkSellFire(): void {
  const config: MatchConfig = {
    matchId: 'SELLFIRE',
    matchSeed: 3,
    tickRateHz: 20,
    inputDelayTicks: 1,
    mapId: 'random',
    players: ['usa', 'russia'].map((countryId, i) => ({ id: `n-${i}`, name: `N${i}`, slot: i, countryId })),
  };
  const sim = new Simulation(config);
  const st = sim.state;
  const W = st.width;
  const p = sim.getPlayer('n-0');
  const sw = p.techTree.superweapon;
  const def = p.techTree.structures[sw.requiresStructure];
  if (!def) fail('no superweapon site blueprint');
  let spot: { x: number; y: number } | null = null;
  for (let r = 4; r < 20 && !spot; r++)
    for (let dy = -r; dy <= r && !spot; dy++)
      for (let dx = -r; dx <= r && !spot; dx++) {
        const x = p.spawn.x + dx;
        const y = p.spawn.y + dy;
        let ok = true;
        for (let ty = y; ty < y + def.footprint.h && ok; ty++)
          for (let tx = x; tx < x + def.footprint.w && ok; tx++)
            ok = tx >= 0 && ty >= 0 && tx < W && ty < st.height && st.tiles[ty * W + tx] === Terrain.Grass && st.structureGrid[ty * W + tx] === 0;
        if (ok) spot = { x, y };
      }
  if (!spot) fail('no room for the site');
  const site = (sim as unknown as SimPriv).placeStructure(p, def, spot.x, spot.y, true);
  p.superweaponCharge = p.superweaponChargeTicks - 1;
  let seq = 0;
  const step = (cmds: Record<string, unknown>[] = []) =>
    sim.step(cmds.map((c) => ({ playerId: 'n-0', seq: seq++, tick: sim.tick + 1, ...c }) as unknown as GameCommand));
  step();
  step();
  if (!sim.isPowerReady('n-0', sw.id)) fail('the superweapon did not charge');
  const foe = st.entities.find((e) => e.ownerId === 'n-1' && e.kind === 'structure');
  if (!foe) fail('no enemy structure');
  const enemyHp = () => st.entities.filter((e) => e.ownerId === 'n-1').reduce((a, e) => a + e.hp, 0);
  const before = enemyHp();
  const target = { x: Math.floor(foe.x / S) + 1, y: Math.floor(foe.y / S) + 1 };
  step([{ type: 'SELL', structureId: site.id }, { type: 'USE_POWER', powerId: sw.id, target }]);
  for (let k = 0; k < 5; k++) step();
  if (sim.getEntity(site.id)) fail('the site was not sold');
  if (sim.getPowerEvents(0).some((e) => e.powerId === sw.id)) fail('the superweapon fired in the tick its site was sold');
  if (enemyHp() !== before) fail(`the enemy lost ${before - enemyHp()} hp to a superweapon whose site was sold`);
  console.log('sellFire: a superweapon cannot fire in the tick its site is sold ok');
}
