/**
 * A refinery is no cheap harvester (loop 170, SIM_VERSION 111). It brings a free one and sold for half its price, so building
 * and selling refineries gave harvesters for $880 to $1,000 in place of $1,274 to $1,400, without a War Factory.
 * - While its harvester lives a refinery sells for half its price less the harvester's, never below 0.
 * - A foundation still cancels in full, and a refinery whose harvester was lost sells for half its price.
 * - A broke AI nation without a harvester sells its spare refinery and buys one, as before.
 */
import { TICK_RATE_HZ, type GameCommand, type MatchConfig } from '@/shared/types';
import { PLAYABLE_COUNTRY_IDS } from '@/config/countries';
import { AIController } from '../ai/AIController';
import { Simulation } from '../Simulation';
import { structureSpot } from '../placementHint';
import type { Entity } from '../types';

function assert(cond: unknown, msg: string): asserts cond {
  if (cond) return;
  console.error(`FAIL: refinerySale: ${msg}`);
  process.exit(1);
}

function start(countryId: string) {
  const config: MatchConfig = {
    matchId: 'SALE',
    matchSeed: 5,
    tickRateHz: TICK_RATE_HZ,
    inputDelayTicks: 1,
    mapId: 'usa',
    players: [countryId, 'usa'].map((c, i) => ({ id: `n-${i}`, name: `N${i}`, slot: i, countryId: c })),
    lastingOre: true,
    bigFights: true,
    finalRules: true,
  };
  const sim = new Simulation(config);
  let seq = 0;
  const step = (...cmds: Record<string, unknown>[]) => sim.step(cmds.map((c) => ({ playerId: 'n-0', ...c, tick: sim.tick + 1, seq: seq++ }) as unknown as GameCommand));
  step();
  const p = sim.getPlayer('n-0');
  p.credits = 100_000;
  /** Orders the building and waits until it stands. */
  const build = (typeId: string): Entity => {
    const position = structureSpot(sim, p.id, typeId);
    assert(position, `${countryId}: no place for ${typeId}`);
    const before = new Set(sim.state.entities.map((e) => e.id));
    step({ type: 'BUILD_STRUCTURE', structureTypeId: typeId, position });
    const e = sim.state.entities.find((x) => x.typeId === typeId && !before.has(x.id));
    assert(e, `${countryId}: ${typeId} was not begun`);
    if (typeId === 'refinery') assert(sim.sellValue(e) > (p.techTree.structures.refinery.cost * 9) / 10, 'a foundation no longer cancels for its price');
    while (!e.complete) step();
    return e;
  };
  return { sim, step, p, build };
}

export function checkRefinerySale(): void {
  for (const country of PLAYABLE_COUNTRY_IDS) {
    const { sim, step, p, build } = start(country);
    const harvesters = () => sim.state.entities.filter((e) => e.ownerId === p.id && e.typeId === 'harvester' && e.hp > 0);
    const price = p.techTree.units.harvester.cost;
    const half = Math.floor(p.techTree.structures.refinery.cost / 2);
    build('power_plant');
    const spent = () => 100_000 + p.creditsHarvested - p.credits;
    const before = spent();
    for (let k = 1; k <= 2; k++) {
      const ref = build('refinery');
      assert(harvesters().length === k, `${country}: a refinery brought ${harvesters().length - k + 1} harvesters`);
      const value = sim.sellValue(ref);
      assert(value === Math.max(0, half - price), `${country}: with its harvester alive a refinery sells for $${value}`);
      const purse = p.credits;
      const dug = p.creditsHarvested;
      step({ type: 'SELL', structureId: ref.id });
      assert(p.credits - purse - (p.creditsHarvested - dug) === value, `${country}: the sale paid something else than the Sell tool says`);
    }
    const each = (spent() - before) / 2;
    assert(each >= price, `${country}: refineries built and sold give a harvester for $${each}; the War Factory asks $${price}`);
    // Its harvester is lost: half the price again.
    const last = build('refinery');
    for (const h of harvesters()) h.hp = 0;
    step();
    assert(Math.abs(sim.sellValue(last) - half) <= 1, `${country}: with its harvester lost a refinery sells for $${sim.sellValue(last)} in place of $${half}`);
  }

  // Broke, no harvester, and nothing to spare but the second refinery.
  const { sim, p, build } = start('usa');
  for (const id of ['power_plant', 'refinery', 'refinery', 'barracks', 'war_factory']) build(id);
  for (const e of sim.state.entities) if (e.ownerId === p.id && (e.kind === 'unit' || e.typeId === 'barracks')) e.hp = 0;
  p.credits = 800;
  const ai = new AIController(sim, p.id, 'normal', new Set());
  let seq = 1000;
  const back = () => sim.state.entities.some((e) => e.ownerId === p.id && e.typeId === 'harvester' && e.hp > 0);
  for (let t = 0; t < TICK_RATE_HZ * 60 && !(t > 5 && back()); t++) sim.step(ai.update().map((c) => ({ ...c, playerId: p.id, tick: sim.tick + 1, seq: seq++ }) as GameCommand));
  assert(back(), 'a broke AI nation no longer sells its spare refinery for a harvester');
  console.log('refinerySale: no discount on harvesters, and a broke AI nation still finds its way back');
}
