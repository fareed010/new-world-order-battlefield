/**
 * Home repair under fire (polish loop 66, SIM_VERSION 73), run by test:determinism: an idle unit next
 * to its Construction Yard is not repaired while it is being hit (an attacker's damage was paid back
 * from the bank until the unit died: an idle base bled thousands of credits), and is repaired again
 * once REPAIR_UNDER_FIRE_TICKS pass without a hit.
 */

import type { MatchConfig } from '@/shared/types';
import { Simulation } from '../Simulation';
import { REPAIR_UNDER_FIRE_TICKS } from '../constants';
import type { Entity, PlayerState } from '../types';

function fail(msg: string): never {
  console.error(`FAIL: homeRepair: ${msg}`);
  process.exit(1);
}

type SimPriv = {
  spawnUnitNear: (p: PlayerState, def: unknown, near: Entity) => Entity;
  damage: (t: Entity, dmg: number, source: Entity | null) => void;
};

export function checkHomeRepair(): void {
  const config: MatchConfig = {
    matchId: 'REPAIR',
    matchSeed: 3,
    tickRateHz: 20,
    inputDelayTicks: 1,
    mapId: 'random',
    players: ['usa', 'russia'].map((countryId, i) => ({ id: `n-${i}`, name: `N${i}`, slot: i, countryId })),
  };
  const sim = new Simulation(config);
  const sp = sim as unknown as SimPriv;
  const a = sim.getPlayer('n-0');
  const b = sim.getPlayer('n-1');
  a.credits = 50000;
  const yard = sim.state.entities.find((e) => e.ownerId === a.id && e.kind === 'structure' && a.techTree.structures[e.typeId]?.role === 'construction');
  const foeYard = sim.state.entities.find((e) => e.ownerId === b.id && e.kind === 'structure');
  if (!yard || !foeYard) fail('setup: no construction yards');
  const tank = sp.spawnUnitNear(a, a.techTree.units['light_tank'], yard);
  const gun = sp.spawnUnitNear(b, b.techTree.units['light_tank'], foeYard);
  tank.hp = tank.maxHp >> 1;
  sim.step([]);
  // Hit once a second for 20 s, 1 damage per hit (no repair may land in between).
  const start = tank.hp;
  let hits = 0;
  for (let t = 0; t < 400; t++) {
    if (t % 20 === 0) {
      sp.damage(tank, 1, gun);
      hits++;
      tank.order = 'idle'; // the shooter is far away: keep it parked for repair
      tank.targetId = null;
    }
    sim.step([]);
  }
  const armour = tank.hp; // damage is armour-reduced but at least 1 per hit
  if (armour > start - hits) fail(`a unit under fire was repaired (hp ${start} -> ${tank.hp} after ${hits} hits)`);
  if (tank.repairing) fail('a unit under fire shows the repair badge');
  const spent = a.credits;
  for (let t = 0; t < REPAIR_UNDER_FIRE_TICKS + 40; t++) sim.step([]);
  if (tank.hp <= armour || a.credits >= spent) fail(`home repair did not resume after the fire stopped (hp ${armour} -> ${tank.hp}, credits ${spent} -> ${a.credits})`);
  console.log(`homeRepair: no repair while hit (${start} -> ${armour} over ${hits} hits), resumes after ${REPAIR_UNDER_FIRE_TICKS} ticks (-> ${tank.hp}) ok`);
}
