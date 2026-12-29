/**
 * Emergency Repair costs nothing where nothing is damaged (loop 169, SIM_VERSION 111): a click beside the hurt units spent
 * all of its 150 seconds. Over damage it mends as before and starts its wait.
 */
import type { GameCommand, MatchConfig } from '@/shared/types';
import type { ResolvedStructure } from '@/config/countries';
import { Simulation } from '../Simulation';
import { structureSpot } from '../placementHint';
import { SUBTILES_PER_TILE as S, type Entity, type PlayerState } from '../types';

function fail(msg: string): never {
  console.error(`FAIL: repairPower: ${msg}`);
  process.exit(1);
}

export function checkRepairPower(): void {
  const config: MatchConfig = {
    matchId: 'MEND',
    matchSeed: 1,
    tickRateHz: 20,
    inputDelayTicks: 1,
    mapId: 'irn',
    players: ['iran', 'usa'].map((countryId, i) => ({ id: `n-${i}`, name: `N${i}`, slot: i, countryId })),
  };
  const sim = new Simulation(config);
  let seq = 0;
  const fire = (target: { x: number; y: number }) => sim.step([{ type: 'USE_POWER', playerId: 'n-0', powerId: power.id, target, tick: sim.tick + 1, seq: seq++ } as unknown as GameCommand]);
  const p = sim.getPlayer('n-0');
  const i = p.techTree.supportPowers.findIndex((s) => s.kind === 'repair');
  const power = p.techTree.supportPowers[i] ?? fail('Iran has no repair power');
  sim.step([]);
  const place = (sim as unknown as { placeStructure(p: PlayerState, def: ResolvedStructure, x: number, y: number, complete: boolean): Entity }).placeStructure.bind(sim);
  const at = structureSpot(sim, p.id, 'power_plant') ?? fail('no place for a Power Plant');
  place(p, p.techTree.structures.power_plant, at.x, at.y, true);
  if (power.requiresStructure && power.requiresStructure !== 'power_plant') {
    const spot = [...Array(sim.state.width * sim.state.height).keys()].map((k) => ({ x: k % sim.state.width, y: Math.floor(k / sim.state.width) })).find((t) => Math.hypot(t.x - p.spawn.x, t.y - p.spawn.y) < 14 && sim.canPlaceStructureIgnoringFunds(p.id, 'power_plant', t) && sim.canPlaceStructureIgnoringFunds(p.id, 'power_plant', { x: t.x + 1, y: t.y + 1 }));
    if (!spot) fail('no place for what the power needs');
    place(p, p.techTree.structures[power.requiresStructure], spot.x, spot.y, true);
  }
  sim.step([]);
  p.powerCooldowns[i] = 0;
  if (!sim.isPowerReady(p.id, power.id)) fail('setup: the power is not ready');
  const yard = sim.state.entities.find((e) => e.ownerId === 'n-0' && e.kind === 'structure')!;
  const home = { x: Math.floor(yard.x / S) + 1, y: Math.floor(yard.y / S) + 1 };
  fire(home);
  if (p.powerCooldowns[i] !== 0) fail(`with nothing damaged it is spent all the same (${p.powerCooldowns[i] / 20} s to wait)`);
  yard.hp = Math.floor(yard.maxHp / 2);
  fire({ x: home.x < 64 ? home.x + 40 : home.x - 40, y: home.y });
  if (p.powerCooldowns[i] !== 0) fail('aimed far from the damage it is spent all the same');
  const before = yard.hp;
  fire(home);
  if (yard.hp <= before || p.powerCooldowns[i] === 0) fail('over a damaged building it mends nothing, or costs no wait');
  console.log('repairPower: spent only where something is damaged');
}
