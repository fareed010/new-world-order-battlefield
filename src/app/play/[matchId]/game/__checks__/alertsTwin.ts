/**
 * The on-screen twins of the voice cues (polish loop 12), run by `npm run test:relay`. A real
 * Simulation and MatchAudio (sound muted / absent: the alerts must not depend on it):
 * - an own structure finishing gives "<Name> online" and a completion ring for the renderer;
 * - a produced unit gives "<Name> ready"; several at once merge into "<n> units ready";
 * - production waiting for funds gives a warning line;
 * - a lost unit / structure gives a danger line with a tile (Space jumps there).
 */
import { Simulation } from '@/engine';
import type { MatchConfig } from '@/shared/types';
import { MatchAudio } from '../matchAudio';

let failures = 0;
let passed = 0;
function check(cond: unknown, msg: string) {
  if (cond) passed++;
  else {
    failures++;
    console.error(`  FAIL ${msg}`);
  }
}

const config: MatchConfig = {
  matchId: 'ALERTS',
  matchSeed: 4242,
  tickRateHz: 20,
  inputDelayTicks: 3,
  mapId: 'random',
  players: [
    { id: 'n-a', name: 'Alpha', slot: 0, countryId: 'usa' },
    { id: 'n-b', name: 'Bravo', slot: 1, countryId: 'germany' },
  ],
};

const sim = new Simulation(config);
const completed: Array<[number, number]> = [];
const audio = new MatchAudio(sim, 'n-a', 'n-a', () => ({ x: 0, y: 0, viewW: 1, viewH: 1 }), {
  destroyed: () => undefined,
  hit: () => undefined,
  completed: (x, y) => void completed.push([x, y]),
});
const step = (n = 1) => {
  for (let i = 0; i < n; i++) {
    sim.step([]);
    audio.update();
  }
};
step(3);
const me = sim.state.players.find((p) => p.id === 'n-a')!;
const texts = () => audio.alerts.map((a) => a.text);

// An own structure completes.
const yard = sim.state.entities.find((e) => e.ownerId === 'n-a' && e.kind === 'structure');
check(yard, 'the nation starts with a structure');
if (yard) {
  // Seen under construction for one tick (the sim itself completes it again on its next step).
  sim.step([]);
  yard.complete = false;
  audio.update();
  step();
  const name = sim.getStructureDef(yard)?.name ?? '';
  check(texts().includes(`${name} online`), `structure online line (${texts().join(' | ')})`);
  check(completed.length === 1, 'completion ring handed to the renderer');
}

// Units produced: one, then two more at once (merged).
me.unitsProduced += 1;
step();
check(audio.alerts.some((a) => a.kind === 'unit_ready'), 'unit ready line');
me.unitsProduced += 2;
step();
check(texts().includes('3 units ready'), `merged into one line (${texts().join(' | ')})`);

// A unit is lost: danger, with a tile.
const unit = sim.state.entities.find((e) => e.ownerId === 'n-a' && e.kind === 'unit');
check(unit, 'the nation starts with a unit');
if (unit) {
  unit.hp = 0;
  me.unitsLost += 1;
  step();
  const lost = audio.alerts.find((a) => a.kind === 'unit_lost');
  check(lost && lost.tone === 'danger' && lost.tileX !== null, 'unit lost line with a tile');
}

console.log(`alertsTwin: ${passed} passed, ${failures} failed`);
if (failures > 0) process.exit(1);
