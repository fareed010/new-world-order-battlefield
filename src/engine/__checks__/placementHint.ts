/**
 * Refinery placement aid (polish loop 43, src/engine/placementHint.ts). A newcomer's refinery placed on
 * the free ring next to the yard (the map-edge side) cut early income to about a third. On random maps
 * the suggested refinery spot is valid, its harvester trip to the nearest ore is short, never longer
 * than that of any spot hugging the yard, and computing it leaves the simulation untouched.
 */

import type { MatchConfig } from '@/shared/types';
import { Simulation } from '../Simulation';
import { MEDIUM_ORE_TRIP_TILES, nearestOreTrip, refinerySpot } from '../placementHint';
import { SUBTILES_PER_TILE as S } from '../types';

function fail(msg: string): never {
  console.error(`FAIL: placementHint: ${msg}`);
  process.exit(1);
}

export function checkPlacementHint(): void {
  const trips: string[] = [];
  for (const seed of [7, 11, 23, 99, 123]) {
    const cfg: MatchConfig = {
      matchId: 'ORE',
      matchSeed: seed,
      tickRateHz: 20,
      inputDelayTicks: 1,
      mapId: 'random',
      players: [
        { id: 'a', name: 'A', slot: 0, countryId: 'usa' },
        { id: 'b', name: 'B', slot: 1, countryId: 'russia' },
      ],
    };
    const sim = new Simulation(cfg);
    for (let i = 0; i < 5; i++) sim.step([]);
    const me = sim.getPlayer('a');
    const def = me.techTree.structures['refinery'];
    if (!def) fail('no refinery blueprint');
    me.credits = Math.max(me.credits, def.cost);
    // The opening order: a Power Plant (the refinery's prerequisite) beside the yard first.
    const yard = sim.state.entities.find((e) => e.kind === 'structure' && e.ownerId === 'a')!;
    const x0 = Math.floor(yard.x / S);
    const y0 = Math.floor(yard.y / S);
    const pp = me.techTree.structures['power_plant'];
    const ppAt = (() => {
      for (let r = 3; r <= 8; r++)
        for (let dy = -r; dy <= r; dy++)
          for (let dx = -r; dx <= r; dx++)
            if (Math.max(Math.abs(dx), Math.abs(dy)) === r && sim.canPlaceStructure('a', 'power_plant', { x: x0 + dx, y: y0 + dy })) return { x: x0 + dx, y: y0 + dy };
      return null;
    })();
    if (!ppAt) fail(`seed ${seed}: no room for a Power Plant`);
    (sim as unknown as { placeStructure: (p: unknown, d: unknown, x: number, y: number, complete: boolean) => void }).placeStructure(me, pp, ppAt.x, ppAt.y, true);
    sim.step([]);
    const before = sim.stateHashParts().join('.');
    const spot = refinerySpot(sim, 'a', 'refinery');
    if (sim.stateHashParts().join('.') !== before) fail(`seed ${seed}: refinerySpot changed the simulation state`);
    if (!spot) fail(`seed ${seed}: no refinery spot suggested`);
    if (!sim.canPlaceStructure('a', 'refinery', spot)) fail(`seed ${seed}: the suggested spot ${JSON.stringify(spot)} is not valid`);
    const { w, h } = def.footprint;
    const trip = nearestOreTrip(sim.state, spot.x, spot.y, w, h);
    if (!trip || trip.steps > MEDIUM_ORE_TRIP_TILES) fail(`seed ${seed}: the suggested spot's ore trip is ${trip?.steps ?? 'none'} tiles`);
    // Every valid spot hugging the yard (the free ring a newcomer clicks first) is no better.
    let worstRing = -1;
    for (let y = y0 - h - 1; y <= y0 + yard.tileH + 1; y++)
      for (let x = x0 - w - 1; x <= x0 + yard.tileW + 1; x++) {
        if (!sim.canPlaceStructure('a', 'refinery', { x, y })) continue;
        const t = nearestOreTrip(sim.state, x, y, w, h);
        const steps = t ? t.steps : 999;
        if (steps < trip.steps) fail(`seed ${seed}: a spot beside the yard (${x},${y}) has a shorter trip (${steps}) than the suggestion (${trip.steps})`);
        worstRing = Math.max(worstRing, steps);
      }
    trips.push(`seed ${seed}: ${trip.steps} (yard ring up to ${worstRing})`);
  }
  console.log(`placementHint: suggested refinery spots are valid, read-only and ore-ward; trips ${trips.join(', ')}`);
}
