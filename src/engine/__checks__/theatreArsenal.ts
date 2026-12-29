/**
 * World Crisis: the bots use what their side has. Without this nobody meets the scout, the main tank or the American missile boat,
 * where the two sides differ (SIDE_NUMBERS); for two rounds no bot ever bought one. And with FPV drones (MatchConfig.drones) both
 * sides train teams, send drones by the rules of this war, and put up point defence against those that come.
 */
import { CHAIR_GROUND, THEATRE_DRONES, matchConfigFor, getTheatre } from '@/config/theatre';
import { theatreTechTree } from '@/config/theatre/forces';
import { unitDuty } from '@/config/roles';
import { Simulation } from '../Simulation';
import { LocalAIDriver } from '../ai/LocalAIDriver';

const TICKS = 18_000;
const SIDES = ['usa', 'iran'] as const;

function check(ok: unknown, what: string): asserts ok {
  if (ok) return;
  console.error(`FAIL: theatreArsenal: ${what}`);
  process.exit(1);
}

interface Seen {
  came: Record<string, number>[];
  ends: Record<string, number>[];
  spared: string[];
  teams: number[];
}

function war(seed: number, drones: boolean): Seen {
  const def = getTheatre('gulf');
  const sim = new Simulation(matchConfigFor({ def, matchId: 'ARSENAL', matchSeed: seed, tickRateHz: 20, inputDelayTicks: 4, people: [], vacantIds: [['a'], ['b']], drones }));
  const bots = LocalAIDriver.forSim(sim)!;
  const known = new Set(sim.state.entities.map((e) => e.id));
  const seen: Seen = { came: [{}, {}], ends: [{}, {}], spared: [], teams: [0, 0] };
  while (sim.state.phase === 'running' && sim.state.tick < TICKS) {
    const tick = sim.state.tick + 1;
    sim.step(bots.merge(tick, []));
    bots.afterStep(tick);
    const now = [0, 0];
    for (const e of sim.state.entities) {
      const side = sim.state.players.findIndex((p) => p.id === e.ownerId);
      if (side < 0) continue;
      if (e.typeId === 'drone_team' && e.hp > 0) now[side]++;
      if (!known.has(e.id)) {
        known.add(e.id);
        seen.came[side][e.typeId] = (seen.came[side][e.typeId] ?? 0) + 1;
        const at = e.flight && e.targetId !== null ? sim.getEntity(e.targetId) : undefined;
        if (at && (at.typeId === 'command_centre' || at.typeId === 'oil_terminal' || sim.state.players.every((p) => p.id !== at.ownerId))) seen.spared.push(at.typeId);
      }
      if (e.flight?.end?.tick === sim.state.tick) seen.ends[side][e.flight.end.why] = (seen.ends[side][e.flight.end.why] ?? 0) + 1;
    }
    seen.teams = seen.teams.map((n, i) => Math.max(n, now[i]));
  }
  return seen;
}

const total = (wars: readonly Seen[], side: number, id: string): number => wars.reduce((n, w) => n + (w.came[side][id] ?? 0), 0);

{
  const wars = [6_500_001, 6_500_002].map((seed) => war(seed, false));
  SIDES.forEach((nation, i) => {
    for (const id of ['heavy_tank', 'recon_buggy', 'missile_boat']) check(total(wars, i, id) > 0, `no bot of ${nation} ever got a ${id}`);
    check(total(wars, i, 'drone_team') === 0, `${nation} has a drone team in a war without drones`);
  });
}
{
  const [usa, iran] = SIDES.map((nation) => theatreTechTree(nation, true).units);
  for (const id of ['drone_team', 'fpv_drone']) {
    const numbers = (u: (typeof usa)[string]) => JSON.stringify({ ...u, name: '', native: undefined });
    check(numbers(usa[id]) === numbers(iran[id]) && usa[id].name !== iran[id].name, `${id}: both sides have the same numbers under names of their own`);
    check(unitDuty(usa[id]) === CHAIR_GROUND, `${id} is not the Ground Forces'`);
  }
  const wars = [6_500_001, 6_500_002].map((seed) => war(seed, true));
  SIDES.forEach((nation, i) => {
    const hits = wars.reduce((n, w) => n + (w.ends[i].hit ?? 0), 0);
    check(total(wars, i, 'drone_team') > 0 && hits > 0, `the bots of ${nation} hit nothing with drones`);
    check(wars.every((w) => w.teams[i] <= THEATRE_DRONES.most), `${nation} has more teams than ${THEATRE_DRONES.most}`);
    // It asks before it launches: what is jammed was not known to be.
    check(wars.reduce((n, w) => n + (w.ends[i].jammed ?? 0), 0) * 5 <= hits, `the bots of ${nation} feed their drones to a jammer`);
  });
  check(wars.every((w) => w.spared.length === 0), `a drone flew at ${wars.flatMap((w) => w.spared).join(', ')}`);
}
console.log('theatreArsenal: both sides use their scouts, main tanks and boats, and their drones by the rules');
