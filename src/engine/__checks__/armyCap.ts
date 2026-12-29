/**
 * How many units a computer opponent keeps (DifficultyProfile.maxArmy): with nativeArms the cap counts their price, so that a nation of
 * cheap weapons fills it with more of them and a nation of dear ones with fewer. By heads the dear army was the stronger at the same
 * cap: at Recruit China and the UK won 80% of their matches, Iran 14%. Without nativeArms the cap counts heads, as it always has.
 */
import assert from 'node:assert/strict';
import { AI_ARMY_UNIT_PRICE, aiProfiles } from '@/config/ai';
import { NEW_MATCH_RULES, type PlayableCountryId } from '@/config/countries';
import { AIController } from '../ai/AIController';
import { Simulation } from '../Simulation';
import type { Entity, PlayerState } from '../types';

interface Priv {
  st: { tick: number };
  spawnUnitNear(p: PlayerState, def: unknown, near: Entity): Entity;
  placeStructure(p: PlayerState, def: unknown, x: number, y: number, complete: boolean): Entity;
}

/** Whether a Regular with a refinery, a barracks, money and `count` of this unit orders another fighting unit. */
function ordersMore(nation: PlayableCountryId, typeId: string, count: number, nativeArms: boolean): boolean {
  const players = [nation, 'japan'].map((countryId, slot) => ({ id: `n-${slot}`, name: countryId, slot, countryId: countryId as PlayableCountryId }));
  const sim = new Simulation({ matchId: 'CAP', matchSeed: 5, tickRateHz: 20, inputDelayTicks: 1, mapId: 'gbr', ...NEW_MATCH_RULES, nativeArms, players });
  const priv = sim as unknown as Priv;
  const me = sim.getPlayer('n-0');
  const yard = sim.state.entities.find((e) => e.ownerId === me.id)!;
  // Those it starts with would count as well.
  for (const e of sim.state.entities) if (e.ownerId === me.id && e.kind === 'unit' && sim.getUnitDef(e)?.weapon) e.typeId = 'engineer';
  for (const [i, id] of ['power_plant', 'refinery', 'barracks'].entries()) priv.placeStructure(me, me.techTree.structures[id], me.spawn.x - 6 + i * 5, me.spawn.y + 5, true);
  // Enough harvesters: it orders those first.
  for (let i = 0; i < 6; i++) priv.spawnUnitNear(me, me.techTree.units.harvester, yard);
  for (let i = 0; i < count; i++) priv.spawnUnitNear(me, me.techTree.units[typeId], yard);
  const profile = aiProfiles(sim.config).medium;
  const ai = new AIController(sim, me.id, 'medium', new Set());
  for (let think = 1; think <= 10; think++) {
    me.credits = 50_000;
    // Seat 0 thinks on the multiples of its interval.
    priv.st.tick = profile.thinkIntervalTicks * think;
    if (ai.update().some((c) => c.type === 'BUILD_UNIT' && me.techTree.units[c.unitTypeId].weapon)) return true;
  }
  return false;
}

const cap = aiProfiles(NEW_MATCH_RULES).medium.maxArmy;
assert.ok(cap > 0, 'setup: a Regular has a cap');
const CASES: readonly [nation: PlayableCountryId, typeId: string, count: number, nativeArms: boolean, more: boolean][] = [
  ['iran', 'recon_buggy', cap, true, true],
  ['iran', 'recon_buggy', cap, false, false],
  ['united_kingdom', 'light_tank', cap - 2, true, false],
  ['united_kingdom', 'light_tank', cap - 2, false, true],
];
for (const [nation, typeId, count, nativeArms, more] of CASES)
  assert.equal(ordersMore(nation, typeId, count, nativeArms), more, `${nation} with ${count} ${typeId}, ${nativeArms ? 'own' : 'common'} weapons: a Regular should ${more ? 'go on' : 'stop'} ordering at a cap of ${cap}`);

console.log(`armyCap: with nations' own weapons a cap of ${cap} is worth $${cap * AI_ARMY_UNIT_PRICE}: Iran's jeeps go beyond ${cap}, the UK's Warriors stop before it; without, ${cap} heads`);
