/**
 * Base defence and superweapon payoff (polish loop 46, SIM_VERSION 57), run by test:determinism:
 * - A unit already chasing its attacker gets a fresh retaliation window each time that attacker fires
 *   again: light tanks answering artillery that shells a Superweapon Site from 9 tiles out reach and
 *   kill it instead of going idle halfway (before, they dropped at RETALIATE_TICKS, ~8 tiles short).
 * - A shelled Superweapon Site placed by the one-click hint (structureSpot, lean 'away') alerts units
 *   standing at the Barracks / War Factory exits (they were 8.7-8.9 tiles out, past BASE_ALERT_TILES 8).
 * - A unit leaving its factory for a rally point walks as attack-move: it fires back on the way.
 * - Every damaging superweapon destroys a full-hp Construction Yard with a centred hit (armour 30 cut
 *   the best one to ~60% of a yard before). Polish loop 66: a strike takes at most
 *   SUPERWEAPON_STRUCTURE_MAX_PCT of a structure's max hp, so a full-hp yard survives a strike.
 */

import type { GameCommand, MatchConfig, PlayerId } from '@/shared/types';
import { COUNTRY_IDS, COUNTRIES, applyPct } from '@/config/countries';
import { Simulation } from '../Simulation';
import { SUPERWEAPON_STRUCTURE_MAX_PCT } from '../constants';
import { structureSpot } from '../placementHint';
import { SUBTILES_PER_TILE as S, Terrain, type Entity, type PlayerState } from '../types';

function fail(msg: string): never {
  console.error(`FAIL: baseDefence: ${msg}`);
  process.exit(1);
}

type SimPriv = {
  placeStructure: (p: PlayerState, def: unknown, x: number, y: number, complete: boolean) => Entity;
  spawnUnitNear: (p: PlayerState, def: unknown, near: unknown) => Entity;
  updateTerritory: () => void;
};

function makeSim(seed: number, countries: string[]): Simulation {
  const config: MatchConfig = {
    matchId: 'BASEDEF',
    matchSeed: seed,
    tickRateHz: 20,
    inputDelayTicks: 1,
    mapId: 'random',
    players: countries.map((countryId, i) => ({ id: `n-${i}`, name: `N${i}`, slot: i, countryId })),
  };
  return new Simulation(config);
}

function stepper(sim: Simulation) {
  let seq = 0;
  return (cmds: Record<string, unknown>[] = []) =>
    sim.step(cmds.map((c) => ({ seq: seq++, tick: sim.tick + 1, ...c }) as unknown as GameCommand));
}

/** An open grass spot for a footprint with `margin` clear tiles around it, at least rMin from spawn. */
function openSpot(sim: Simulation, p: PlayerState, w: number, h: number, margin: number, rMin: number, west = 0, east = 0): { x: number; y: number } {
  const st = sim.state;
  const W = st.width;
  for (let r = rMin; r < 40; r++)
    for (let dy = -r; dy <= r; dy++)
      for (let dx = -r; dx <= r; dx++) {
        const x = p.spawn.x + dx;
        const y = p.spawn.y + dy;
        let ok = x - west >= 0 && x + w + east < W;
        for (let ty = y - margin; ty < y + h + margin && ok; ty++)
          for (let tx = x - Math.max(margin, west); tx < x + w + margin && ok; tx++)
            ok = tx >= 0 && ty >= 0 && tx < W && ty < st.height && st.tiles[ty * W + tx] === Terrain.Grass && st.structureGrid[ty * W + tx] === 0;
        if (ok) return { x, y };
      }
  fail('no open spot');
}

/** Artillery 9 tiles east of a Superweapon Site shells it; light tanks 7 tiles west must reach and kill it. */
function checkChaseRefreshed(): void {
  const sim = makeSim(3, ['usa', 'usa']);
  const p = sim.getPlayer('n-0');
  const q = sim.getPlayer('n-1');
  const pr = sim as unknown as SimPriv;
  const def = p.techTree.structures['superweapon_site'];
  if (!def) fail('no superweapon_site blueprint');
  const spot = openSpot(sim, p, def.footprint.w, def.footprint.h, 5, 6, 8, 10);
  const site = pr.placeStructure(p, def, spot.x, spot.y, true);
  const defenders: Entity[] = [];
  for (let k = 0; k < 4; k++) {
    const u = pr.spawnUnitNear(p, p.techTree.units['light_tank'], site);
    u.x = u.prevX = (spot.x - 7) * S + S / 2;
    u.y = u.prevY = (spot.y + k) * S + S / 2;
    defenders.push(u);
  }
  const art = pr.spawnUnitNear(q, q.techTree.units['artillery'], site);
  art.x = art.prevX = (spot.x + def.footprint.w + 9) * S + S / 2;
  art.y = art.prevY = (spot.y + 1) * S + S / 2;
  const step = stepper(sim);
  step([{ playerId: 'n-1', type: 'ATTACK', unitIds: [art.id], targetId: site.id }]);
  const chasing = new Set<Entity>();
  for (let t = 0; t < 600 && art.hp > 0; t++) {
    step();
    for (const d of defenders) {
      if (d.hp > 0 && d.order === 'attack' && d.targetId === art.id) chasing.add(d);
      else if (chasing.has(d) && d.hp > 0 && art.hp > 0 && d.order === 'idle') {
        fail(`defender ${d.id} gave up the chase at tick ${sim.tick} (${(d.x / S).toFixed(1)}, ${(d.y / S).toFixed(1)}) while the artillery kept shelling the site`);
      }
    }
  }
  const answered = chasing.size > 0;
  if (!answered) fail('no defender answered the shelled superweapon site');
  if (art.hp > 0) fail(`the artillery survived 600 ticks of defence (hp ${art.hp})`);
}

/** The one-click layout: shelling the hinted Superweapon Site turns units at the factory exits to 'attack'. */
function checkHintedSiteAlerts(): void {
  for (const seed of [3, 11, 19]) {
    const sim = makeSim(seed, ['usa', 'usa']);
    const p = sim.getPlayer('n-0');
    const q = sim.getPlayer('n-1');
    p.credits = 1e6;
    const pr = sim as unknown as SimPriv;
    const placed: Record<string, Entity> = {};
    for (const id of ['power_plant', 'barracks', 'refinery', 'war_factory', 'radar', 'power_plant', 'tech_center', 'power_plant', 'superweapon_site']) {
      const def = p.techTree.structures[id];
      if (!def) fail(`no ${id} blueprint`);
      const lean = def.role === 'superweapon' || def.role === 'support' ? 'away' : 'none';
      const s = structureSpot(sim, 'n-0' as PlayerId, id, { enemy: q.spawn, lean });
      if (!s) fail(`seed ${seed}: no hinted spot for ${id}`);
      placed[id] = pr.placeStructure(p, def, s.x, s.y, true);
      pr.updateTerritory();
    }
    const site = placed['superweapon_site'];
    const guards = ['barracks', 'war_factory'].map((id) => pr.spawnUnitNear(p, p.techTree.units['light_tank'], placed[id]));
    // An enemy gun on open grass 9 tiles from the site's centre, as far from the yard as possible.
    const gun = pr.spawnUnitNear(q, q.techTree.units['artillery'], site);
    const st = sim.state;
    const ctx = Math.floor(site.x / S) + (site.tileW >> 1);
    const cty = Math.floor(site.y / S) + (site.tileH >> 1);
    let best: { x: number; y: number } | null = null;
    let bestD = -1;
    for (let ty = cty - 9; ty <= cty + 9; ty++)
      for (let tx = ctx - 9; tx <= ctx + 9; tx++) {
        const r2 = (tx - ctx) ** 2 + (ty - cty) ** 2;
        if (r2 < 64 || r2 > 81 || tx < 0 || ty < 0 || tx >= st.width || ty >= st.height) continue;
        const i = ty * st.width + tx;
        if (st.tiles[i] !== Terrain.Grass || st.structureGrid[i] !== 0) continue;
        const d = (tx - p.spawn.x) ** 2 + (ty - p.spawn.y) ** 2;
        if (d > bestD) {
          bestD = d;
          best = { x: tx, y: ty };
        }
      }
    if (!best) fail(`seed ${seed}: no open tile for the enemy gun`);
    gun.x = gun.prevX = best.x * S + S / 2;
    gun.y = gun.prevY = best.y * S + S / 2;
    const step = stepper(sim);
    step([{ playerId: 'n-1', type: 'ATTACK', unitIds: [gun.id], targetId: site.id }]);
    for (let t = 0; t < 200 && site.hp === site.maxHp; t++) step();
    if (site.hp === site.maxHp) fail(`seed ${seed}: the site was never hit`);
    for (const g of guards) {
      if (g.order !== 'attack' || g.targetId !== gun.id) fail(`seed ${seed}: unit ${g.id} at a factory exit did not answer the shelled site (order ${g.order})`);
    }
  }
}

/** A produced unit heading for its producer's rally point fires back at an attacker on the way. */
function checkRallyAttackMove(): void {
  const sim = makeSim(3, ['usa', 'usa']);
  const p = sim.getPlayer('n-0');
  const q = sim.getPlayer('n-1');
  p.credits = 100000;
  const pr = sim as unknown as SimPriv;
  const def = p.techTree.structures['war_factory'];
  if (!def) fail('no war_factory blueprint');
  const spot = openSpot(sim, p, def.footprint.w, def.footprint.h, 6, 4);
  const wf = pr.placeStructure(p, def, spot.x, spot.y, true);
  const step = stepper(sim);
  const rally = { x: Math.max(0, spot.x - 20), y: spot.y };
  step([
    { playerId: 'n-0', type: 'SET_RALLY', structureIds: [wf.id], target: rally },
    { playerId: 'n-0', type: 'BUILD_UNIT', producerId: wf.id, unitTypeId: 'light_tank', count: 1 },
  ]);
  const before = new Set(sim.state.entities.map((e) => e.id));
  let unit: Entity | undefined;
  for (let t = 0; t < 2000 && !unit; t++) {
    step();
    unit = sim.state.entities.find((e) => !before.has(e.id) && e.ownerId === 'n-0' && e.kind === 'unit' && e.typeId === 'light_tank');
  }
  if (!unit) fail('the war factory produced no light tank');
  if (unit.order !== 'move' || !unit.attackMove) fail(`a unit leaving for its rally walks as order ${unit.order} attackMove ${unit.attackMove}`);
  const foe = pr.spawnUnitNear(q, q.techTree.units['light_tank'], wf);
  foe.x = foe.prevX = unit.x + 3 * S;
  foe.y = foe.prevY = unit.y + 2 * S;
  step([{ playerId: 'n-1', type: 'ATTACK', unitIds: [foe.id], targetId: unit.id }]);
  for (let t = 0; t < 120; t++) step();
  if (unit.lastFireTick < 0) fail(`a rally-bound unit under fire never fired back (hp ${unit.hp}, order ${unit.order})`);
}

/**
 * A damaging superweapon fired at a Construction Yard's centre. Strikes (polish loop 66, SIM_VERSION 73)
 * and damage fields (polish loop 67, SIM_VERSION 74) deal at most SUPERWEAPON_STRUCTURE_MAX_PCT of a
 * structure's max hp: a full-hp yard survives on the rest (one hit wiped whole bases, yard included), one
 * already down to that share falls to a strike.
 */
function checkSuperweaponKillsYard(): void {
  for (const id of COUNTRY_IDS) {
    const sw = COUNTRIES[id].superweapon;
    if (sw.kind === 'spawn' || !COUNTRIES[id].playable) continue;
    for (const damaged of sw.kind === 'strike' ? [false, true] : [false]) {
      const sim = makeSim(5, [id, 'usa']);
      const p = sim.getPlayer('n-0');
      const q = sim.getPlayer('n-1');
      const pr = sim as unknown as SimPriv;
      let yard = sim.state.entities.find((e) => e.ownerId === q.id && e.kind === 'structure' && q.techTree.structures[e.typeId]?.role === 'construction');
      if (!yard) {
        const yd = q.techTree.structures['construction_yard'];
        const s = openSpot(sim, q, yd.footprint.w, yd.footprint.h, 0, 0);
        yard = pr.placeStructure(q, yd, s.x, s.y, true);
      }
      const cap = applyPct(yard.maxHp, SUPERWEAPON_STRUCTURE_MAX_PCT);
      yard.hp = damaged ? cap : yard.maxHp;
      const siteDef = p.techTree.structures[sw.requiresStructure];
      const s = openSpot(sim, p, siteDef.footprint.w, siteDef.footprint.h, 0, 4);
      pr.placeStructure(p, siteDef, s.x, s.y, true);
      p.superweaponCharge = p.superweaponChargeTicks - 1;
      const step = stepper(sim);
      step();
      step();
      if (!sim.isPowerReady(p.id, sw.id)) fail(`${id}: superweapon did not charge`);
      const target = { x: Math.floor(yard.x / S) + (yard.tileW >> 1), y: Math.floor(yard.y / S) + (yard.tileH >> 1) };
      step([{ playerId: p.id, type: 'USE_POWER', powerId: sw.id, target }]);
      const span = sw.kind === 'damage_over_time' ? sw.durationTicks + 2 : 2;
      for (let t = 0; t < span && yard.hp > 0; t++) step();
      // Polish loop 67 (SIM_VERSION 74): a full-hp yard survives every damaging superweapon, damage
      // fields included (Iran's field removed it); a strike takes exactly the cap.
      if (!damaged) {
        if (yard.hp <= 0 || yard.hp < yard.maxHp - cap) fail(`${id}: ${sw.name} took a full-hp Construction Yard to ${yard.hp}/${yard.maxHp} (at most ${cap} damage allowed)`);
        if (sw.kind === 'strike' && yard.hp !== yard.maxHp - cap) fail(`${id}: ${sw.name} left a full-hp Construction Yard on ${yard.hp}/${yard.maxHp} (expected ${yard.maxHp - cap})`);
        if (sw.kind === 'damage_over_time' && yard.hp === yard.maxHp) fail(`${id}: ${sw.name} did not damage the Construction Yard at all`);
      } else if (yard.hp > 0) {
        fail(`${id}: ${sw.name} left a ${damaged ? `${SUPERWEAPON_STRUCTURE_MAX_PCT}%` : 'full'}-hp Construction Yard on ${yard.hp}/${yard.maxHp}`);
      }
    }
  }
}

export function checkBaseDefence(): void {
  checkChaseRefreshed();
  checkHintedSiteAlerts();
  checkRallyAttackMove();
  checkSuperweaponKillsYard();
  console.log('baseDefence: PASS (chase refreshed while the attacker fires, hinted site alerts factory exits, rally attack-move, superweapon strikes and fields are capped per structure)');
}
