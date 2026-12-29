/**
 * World Crisis: the bots use what their side has. Without this nobody meets the scout, the main tank or the American missile boat,
 * where the two sides differ (SIDE_NUMBERS); for two rounds no bot ever bought one.
 */
import { matchConfigFor, getTheatre } from '@/config/theatre';
import { Simulation } from '../Simulation';
import { LocalAIDriver } from '../ai/LocalAIDriver';

const TICKS = 18_000;
const SIDES = ['usa', 'iran'] as const;

function check(ok: unknown, what: string): asserts ok {
  if (ok) return;
  console.error(`FAIL: theatreArsenal: ${what}`);
  process.exit(1);
}

/** What each side got after the start, by type. */
function war(seed: number): Record<string, number>[] {
  const def = getTheatre('gulf');
  const sim = new Simulation(matchConfigFor({ def, matchId: 'ARSENAL', matchSeed: seed, tickRateHz: 20, inputDelayTicks: 4, people: [], vacantIds: [['a'], ['b']] }));
  const bots = LocalAIDriver.forSim(sim)!;
  const known = new Set(sim.state.entities.map((e) => e.id));
  const came: Record<string, number>[] = [{}, {}];
  while (sim.state.phase === 'running' && sim.state.tick < TICKS) {
    const tick = sim.state.tick + 1;
    sim.step(bots.merge(tick, []));
    bots.afterStep(tick);
    for (const e of sim.state.entities) {
      const side = sim.state.players.findIndex((p) => p.id === e.ownerId);
      if (side < 0 || known.has(e.id)) continue;
      known.add(e.id);
      came[side][e.typeId] = (came[side][e.typeId] ?? 0) + 1;
    }
  }
  return came;
}

const wars = [6_500_001, 6_500_002].map(war);
SIDES.forEach((nation, i) => {
  for (const id of ['heavy_tank', 'recon_buggy', 'missile_boat']) check(wars.some((w) => w[i][id]), `no bot of ${nation} ever got a ${id}`);
});
console.log('theatreArsenal: the bots of both sides use their scouts, main tanks and boats');
