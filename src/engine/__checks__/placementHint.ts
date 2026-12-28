/**
 * Refinery placement aid (polish loop 43, src/engine/placementHint.ts). A newcomer's refinery placed on
 * the free ring next to the yard (the map-edge side) cut early income to about a third. On random maps
 * the suggested refinery spot is valid, its harvester trip to the nearest ore is short, never longer
 * than that of any spot hugging the yard, and computing it leaves the simulation untouched.
 */

import type { MatchConfig } from '@/shared/types';
import { Simulation } from '../Simulation';
import { MEDIUM_ORE_TRIP_TILES, YARD_CRANE_ROWS, mcvDeploySpot, nearestOreTrip, nearestValidSpot, refinerySpot, structureSpot } from '../placementHint';
import { AI_PLACEMENT_RADIUS_TILES } from '@/config/ai';
import { SUBTILES_PER_TILE as S, Terrain, isTerrainPassable } from '../types';

function fail(msg: string): never {
  console.error(`FAIL: placementHint: ${msg}`);
  process.exit(1);
}

/** The quick question whether there is room at all has the answer of the full search. */
function checkAny(sim: Simulation, seed: number): void {
  for (const opts of [{}, { freshFrom: 12 }]) {
    const [best, any] = [refinerySpot(sim, 'a', 'refinery', undefined, opts), refinerySpot(sim, 'a', 'refinery', undefined, { ...opts, any: true })];
    if (!best !== !any) fail(`seed ${seed}: is there room for a refinery: ${!!any}, but the full search says ${!!best}`);
    if (any && !sim.canPlaceStructure('a', 'refinery', any)) fail(`seed ${seed}: the first refinery spot ${JSON.stringify(any)} is not valid`);
  }
}

export function checkPlacementHint(): void {
  const trips: string[] = [];
  let expansions = 0;
  let leans = 0;
  // SIM_VERSION 75: seeds 5, 42, 64, 3 added (the balanced home fields set up fewer enemy-lean cases).
  for (const seed of [7, 11, 23, 99, 123, 5, 42, 64, 3]) {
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
    checkAny(sim, seed);
    if (!sim.canPlaceStructure('a', 'refinery', spot)) fail(`seed ${seed}: the suggested spot ${JSON.stringify(spot)} is not valid`);
    // Polish loop 52: a short purse is not "no room". At 0 credits (or 1 short) the hint gives the
    // same spot; it returned null and Field orders told a broke player to buy an MCV.
    const purse = me.credits;
    for (const c of [0, def.cost - 1]) {
      me.credits = c;
      const broke = refinerySpot(sim, 'a', 'refinery');
      if (!broke || broke.x !== spot.x || broke.y !== spot.y) fail(`seed ${seed}: refinerySpot at ${c} credits is ${JSON.stringify(broke)}, not ${JSON.stringify(spot)}`);
      if (!structureSpot(sim, 'a', 'barracks')) fail(`seed ${seed}: structureSpot found no barracks spot at ${c} credits`);
    }
    me.credits = purse;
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
    // Playtest 9: every other structure gets a valid one-click spot too (a War Factory took 7 refused
    // clicks), read-only; a defence leans toward the enemy, the superweapon site away from it.
    const enemyYard = sim.state.entities.find((e) => e.kind === 'structure' && e.ownerId === 'b')!;
    const enemy = { x: Math.floor(enemyYard.x / S), y: Math.floor(enemyYard.y / S) };
    const dist = (p: { x: number; y: number }) => Math.hypot(p.x - enemy.x, p.y - enemy.y);
    // Playtest 13: the first Power Plant's outline sat in the rows behind the yard, under its tower crane.
    {
      const pp = structureSpot(sim, 'a', 'power_plant');
      const fp = me.techTree.structures['power_plant'].footprint;
      if (pp && pp.x <= x0 + yard.tileW && pp.x + fp.w > x0 && pp.y <= y0 - 1 && pp.y + fp.h > y0 - YARD_CRANE_ROWS)
        fail(`seed ${seed}: the first Power Plant spot ${JSON.stringify(pp)} is under the yard's crane (yard at ${x0},${y0})`);
    }
    me.credits = 100_000;
    const put = (id: string, at: { x: number; y: number }) =>
      (sim as unknown as { placeStructure: (p: unknown, d: unknown, x: number, y: number, complete: boolean) => void }).placeStructure(me, me.techTree.structures[id], at.x, at.y, true);
    put('refinery', spot);
    const bAt = structureSpot(sim, 'a', 'barracks');
    if (!bAt || !sim.canPlaceStructure('a', 'barracks', bAt)) fail(`seed ${seed}: no valid barracks spot suggested`);
    put('barracks', bAt);
    sim.step([]);
    const before2 = sim.stateHashParts().join('.');
    for (const id of ['war_factory', 'power_plant', 'gun_turret', 'superweapon_site']) {
      if (!me.techTree.structures[id]) continue;
      const lean = id === 'gun_turret' ? 'toward' : id === 'superweapon_site' ? 'away' : 'none';
      const at = structureSpot(sim, 'a', id, { enemy, lean });
      if (sim.stateHashParts().join('.') !== before2) fail(`seed ${seed}: structureSpot changed the simulation state`);
      if (!at) {
        // The superweapon site needs a Tech Center first: no valid spot is fine, a wrong one is not.
        if (id === 'superweapon_site') continue;
        fail(`seed ${seed}: no ${id} spot suggested`);
      }
      if (!sim.canPlaceStructure('a', id, at)) fail(`seed ${seed}: the suggested ${id} spot ${JSON.stringify(at)} is not valid`);
      // Playtest 11: never on the ore the refinery mines (a Gun Turret sat on the harvester's field).
      const fp = me.techTree.structures[id].footprint;
      for (let ty = at.y; ty < at.y + fp.h; ty++)
        for (let tx = at.x; tx < at.x + fp.w; tx++)
          if (sim.state.ore[ty * sim.state.width + tx] > 0) fail(`seed ${seed}: the suggested ${id} spot ${JSON.stringify(at)} is on ore (${tx},${ty})`);
    }
    // Playtest 12: a War Factory outline covered 4 riflemen by the yard. Stand own units on the first
    // suggestion: the next one avoids them (they would be nudged away, but it reads as blocked).
    {
      const fp = me.techTree.structures['war_factory'].footprint;
      const first = structureSpot(sim, 'a', 'war_factory')!;
      const mine = sim.state.entities.filter((u) => u.kind === 'unit' && u.ownerId === 'a' && u.hp > 0 && u.layer !== 'air' && u.transportId === null);
      if (mine.length === 0) fail(`seed ${seed}: setup: no own ground units`);
      const saved = mine.map((u) => ({ u, x: u.x, y: u.y }));
      mine.forEach((u, i) => {
        u.x = (first.x + (i % fp.w)) * S + (S >> 1);
        u.y = (first.y + (Math.floor(i / fp.w) % fp.h)) * S + (S >> 1);
      });
      const at = structureSpot(sim, 'a', 'war_factory');
      if (!at) fail(`seed ${seed}: no war_factory spot with units by the yard`);
      for (const u of mine) {
        const tx = Math.floor(u.x / S);
        const ty = Math.floor(u.y / S);
        if (tx >= at.x && ty >= at.y && tx < at.x + fp.w && ty < at.y + fp.h) fail(`seed ${seed}: the suggested war_factory spot ${JSON.stringify(at)} covers own unit ${u.typeId} at (${tx},${ty})`);
      }
      for (const { u, x, y } of saved) {
        u.x = x;
        u.y = y;
      }
    }
    const toward = structureSpot(sim, 'a', 'power_plant', { enemy, lean: 'toward' });
    const away = structureSpot(sim, 'a', 'power_plant', { enemy, lean: 'away' });
    if (!toward || !away || dist(toward) >= dist(away)) fail(`seed ${seed}: leaning toward / away from the enemy did not order the spots (${JSON.stringify({ toward, away })})`);
    // The ghost snaps from an invalid spot (on the yard itself) to the nearest valid one.
    const onYard = { x: x0, y: y0 };
    if (sim.canPlaceStructure('a', 'power_plant', onYard)) fail(`seed ${seed}: setup: the yard tile is placeable`);
    const snap = nearestValidSpot(sim, 'a', 'power_plant', onYard, 4);
    if (!snap || !sim.canPlaceStructure('a', 'power_plant', snap)) fail(`seed ${seed}: no valid snap spot near the yard`);
    // Playtest 9 re-run: with the ore by the yard gone and a fresh field only within reach of another
    // structure, the "Expand: build a second Refinery" BUILD still gets a valid spot (it got none).
    const st = sim.state;
    const R = AI_PLACEMENT_RADIUS_TILES;
    const ycx = x0 + Math.floor(yard.tileW / 2);
    const ycy = y0 + Math.floor(yard.tileH / 2);
    for (let i = 0; i < st.ore.length; i++) if (st.ore[i] > 0) { st.ore[i] = 0; st.tiles[i] = Terrain.Grass; }
    // Polish loop 52: the base field running dry (a little ore left beside the refinery) and no other
    // field: the expand BUILD (freshFrom) gives no spot, never one by the dry field; plain does.
    const dry: number[] = [];
    for (let dy = -1; dy <= def.footprint.h; dy++)
      for (let dx = -1; dx <= def.footprint.w; dx++) {
        const tx = spot.x + dx;
        const ty = spot.y + dy;
        const i = ty * st.width + tx;
        if (dx >= 0 && dy >= 0 && dx < def.footprint.w && dy < def.footprint.h) continue;
        if (st.structureGrid[i] !== 0 || !isTerrainPassable(st.tiles[i])) continue;
        st.tiles[i] = Terrain.Ore;
        st.ore[i] = 50;
        dry.push(i);
      }
    if (!dry.length) fail(`seed ${seed}: setup: no tile beside the refinery for the dry field`);
    if (!refinerySpot(sim, 'a', 'refinery')) fail(`seed ${seed}: setup: no plain refinery spot by the dry field`);
    const byDry = refinerySpot(sim, 'a', 'refinery', undefined, { freshFrom: 12 });
    checkAny(sim, seed);
    if (byDry) fail(`seed ${seed}: the expand refinery spot ${JSON.stringify(byDry)} is by the field already mined`);
    // Playtest 11: a spare MCV by the dry field only gets the open-ground fallback, and says so
    // (fresh: false); the notice read 'by fresh ore'.
    const mcvAt = mcvDeploySpot(sim, 'a', 'construction_yard', { x: ycx, y: ycy }, -1);
    if (mcvAt?.fresh) fail(`seed ${seed}: the MCV deploy spot ${JSON.stringify(mcvAt)} claims fresh ore with only the mined field left`);
    for (const i of dry) { st.ore[i] = 0; st.tiles[i] = Terrain.Grass; }
    // Playtest 11: the expand refinery went out on the route to the enemy and died at once. With a
    // fresh field on the enemy side and one beside the base, the enemy lean picks the side one; with
    // only the enemy-side field the spot comes back contested.
    {
      // The enemy straight along x (bases sit in corners, so 'beside' is the other axis, into the map).
      const ux = ycx < st.width / 2 ? 1 : -1;
      const uy = ycy < st.height / 2 ? 1 : -1;
      const foe = { x: ycx + ux * 40, y: ycy };
      const paint = (c: { x: number; y: number }, on: boolean) => {
        let n = 0;
        for (let dy = -1; dy <= 1; dy++)
          for (let dx = -1; dx <= 1; dx++) {
            const i = (c.y + dy) * st.width + c.x + dx;
            if (!on) { if (st.tiles[i] === Terrain.Ore) { st.tiles[i] = Terrain.Grass; st.ore[i] = 0; } continue; }
            if (!isTerrainPassable(st.tiles[i]) || st.structureGrid[i] !== 0) continue;
            st.tiles[i] = Terrain.Ore;
            st.ore[i] = 500;
            n++;
          }
        return n;
      };
      const towardF = { x: ycx + ux * 15, y: ycy };
      const side: { x: number; y: number } | null = { x: ycx, y: ycy + uy * 15 };
      const minesSide = (r: { x: number; y: number } | null) => {
        const t = r && nearestOreTrip(st, r.x, r.y, def.footprint.w, def.footprint.h);
        return !!t && Math.hypot(t.ore.x - side.x, t.ore.y - side.y) <= 2;
      };
      // Only where the side field alone takes an expansion (no water or cliff in the way).
      const sideOk = paint(side, true) >= 5 && minesSide(refinerySpot(sim, 'a', 'refinery', undefined, { freshFrom: 12 }));
      if (sideOk && paint(towardF, true) >= 5) {
        const lean = refinerySpot(sim, 'a', 'refinery', undefined, { freshFrom: 12, enemy: foe });
        const leanTrip = lean && nearestOreTrip(st, lean.x, lean.y, def.footprint.w, def.footprint.h);
        const dSide = leanTrip ? Math.hypot(leanTrip.ore.x - side.x, leanTrip.ore.y - side.y) : 99;
        if (!lean || dSide > 2) fail(`seed ${seed}: with an enemy-side and a side field the expand spot ${JSON.stringify(lean)} mines ${JSON.stringify(leanTrip?.ore)}, not the side field ${JSON.stringify(side)}`);
        if (lean.contested) fail(`seed ${seed}: the side expansion ${JSON.stringify(lean)} is flagged contested`);
        paint(side, false);
        const out = refinerySpot(sim, 'a', 'refinery', undefined, { freshFrom: 12, enemy: foe });
        if (out && !out.contested) fail(`seed ${seed}: an expansion only toward the enemy ${JSON.stringify(out)} is not flagged contested`);
        leans++;
      }
      paint(towardF, false);
      if (side) paint(side, false);
    }
    // A fresh field toward the map centre, out of the yard's reach, and an outpost structure at the
    // base edge nearest it (the build zone reaches past the yard).
    const sx = ycx < st.width / 2 ? 1 : -1;
    const sy = ycy < st.height / 2 ? 1 : -1;
    const f0 = { x: ycx + sx * (R + 8), y: ycy + sy * (R + 8) };
    const outpost = nearestValidSpot(sim, 'a', 'power_plant', f0, 30);
    let field: { x: number; y: number } | null = null;
    if (outpost && Math.max(Math.abs(outpost.x - f0.x), Math.abs(outpost.y - f0.y)) <= R + 4) {
      put('power_plant', outpost);
      sim.step([]);
      field = f0;
    }
    if (field) {
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) {
          const i = (field.y + dy) * st.width + field.x + dx;
          if (!isTerrainPassable(st.tiles[i])) continue;
          st.tiles[i] = Terrain.Ore;
          st.ore[i] = 500;
        }
      const before3 = sim.stateHashParts().join('.');
      const exp = refinerySpot(sim, 'a', 'refinery');
      if (sim.stateHashParts().join('.') !== before3) fail(`seed ${seed}: refinerySpot (expansion) changed the simulation state`);
      if (!exp || !sim.canPlaceStructure('a', 'refinery', exp)) fail(`seed ${seed}: no valid expansion refinery spot once the yard's ore ran out (field at ${JSON.stringify(field)}): ${JSON.stringify(exp)}`);
      const fresh = refinerySpot(sim, 'a', 'refinery', undefined, { freshFrom: 12 });
      if (!fresh || !sim.canPlaceStructure('a', 'refinery', fresh)) fail(`seed ${seed}: no expand (fresh ore) refinery spot by the new field at ${JSON.stringify(field)}`);
      expansions++;
    }
  }
  if (expansions < 3) fail(`only ${expansions} seeds set up the expansion case`);
  if (leans < 3) fail(`only ${leans} seeds set up the enemy-lean expansion case`);
  const mcvSpots = checkMcvDeployRegion();
  console.log(`placementHint: MCV deploy spots on the MCV's own bank (gbr, ${mcvSpots} sampled); expansion refinery spot found on ${expansions} seeds (leaning away from the enemy on ${leans}); suggested refinery spots are valid, read-only and ore-ward; other structures get a valid spot (defences toward the enemy, the back away from it) and the ghost snaps to a valid one; trips ${trips.join(', ')}`);
}

/**
 * Polish loop 53: mcvDeploySpot suggested open ground across a river or strait (gbr from 29,10 -> 41,26),
 * which the MCV cannot drive to. Every suggested spot's MOVE goal (the footprint centre) is in the
 * MCV's ground region and seals no pocket. Returns how many non-null spots were checked.
 */
function checkMcvDeployRegion(): number {
  const sim = new Simulation({
    matchId: 'MCVBANK',
    matchSeed: 3,
    tickRateHz: 20,
    inputDelayTicks: 1,
    mapId: 'gbr',
    players: [
      { id: 'a', name: 'A', slot: 0, countryId: 'usa' },
      { id: 'b', name: 'B', slot: 1, countryId: 'russia' },
    ],
  } as MatchConfig);
  const st = sim.state;
  const W = st.width;
  const gc = (sim as unknown as { groundComp: Int32Array }).groundComp;
  const mcv = st.entities.find((e) => e.ownerId === 'a' && e.typeId === 'mcv');
  if (!mcv) fail('gbr: no MCV for player a');
  const def = sim.getPlayer('a').techTree.structures['construction_yard'];
  const { w, h } = def.footprint;
  const froms = [{ x: 29, y: 10 }];
  for (let i = 0; i < W * st.height && froms.length < 120; i += 11) if (isTerrainPassable(st.tiles[i]) && st.structureGrid[i] === 0) froms.push({ x: i % W, y: Math.floor(i / W) });
  const before = sim.stateHashParts().join('.');
  let found = 0;
  for (const from of froms) {
    const spot = mcvDeploySpot(sim, 'a', 'construction_yard', from, mcv.id);
    if (!spot) continue;
    found++;
    const dest = { x: spot.x + ((w - 1) >> 1), y: spot.y + ((h - 1) >> 1) };
    if (gc[dest.y * W + dest.x] !== gc[from.y * W + from.x]) fail(`gbr: MCV deploy spot from ${from.x},${from.y} is across water (${dest.x},${dest.y})`);
    if (sim.wouldSealPocket('a', spot.x, spot.y, w, h)) fail(`gbr: MCV deploy spot from ${from.x},${from.y} seals a pocket (${spot.x},${spot.y})`);
  }
  if (sim.stateHashParts().join('.') !== before) fail('mcvDeploySpot changed the simulation state');
  if (found < 50) fail(`gbr: only ${found} of ${froms.length} sampled tiles got an MCV deploy spot`);
  return found;
}
