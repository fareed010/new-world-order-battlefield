/**
 * What a battle sounds like at the moment it happens: a real Simulation and MatchAudio on the real AudioEngine, with a fake
 * sound card (src/app/audio/__checks__/fakeContext.ts).
 */
import { settle, sources } from '@/app/audio/__checks__/fakeContext';
import { getAudio } from '@/app/audio/engine';
import { updateBus } from '@/app/audio/settings';
import { Simulation } from '@/engine';
import type { MatchConfig } from '@/shared/types';
import { MatchAudio } from '../matchAudio';

let failures = 0;
let passed = 0;
function check(ok: boolean, what: string) {
  if (ok) passed++;
  else {
    failures++;
    console.error(`  FAIL ${what}`);
  }
}

const config: MatchConfig = {
  matchId: 'CUES',
  matchSeed: 4242,
  tickRateHz: 20,
  inputDelayTicks: 3,
  mapId: 'random',
  players: [
    { id: 'n-a', name: 'Alpha', slot: 0, countryId: 'usa' },
    { id: 'n-b', name: 'Bravo', slot: 1, countryId: 'germany' },
    { id: 'n-c', name: 'Charlie', slot: 2, countryId: 'iran' },
  ],
};
let ms = 1_000_000;
performance.now = () => ms;

/** A battle that has begun. `turn` plays one tick, or with `still` only its time. */
function begin() {
  const sim = new Simulation(config);
  const audio = new MatchAudio(sim, 'n-a', 'n-a', () => ({ x: 0, y: 0, viewW: 1, viewH: 1 }));
  const turn = async (change: () => void = () => undefined, still = false) => {
    if (!still) sim.step([]);
    change();
    audio.update();
    ms += 50;
    await settle();
  };
  return { sim, audio, turn };
}

async function main() {
  const engine = getAudio();
  updateBus('master', { muted: false });
  engine.unlock();

  // A pause: the workshop stops with everything else, and goes on with it.
  {
    const { sim, audio, turn } = begin();
    await turn();
    const yard = sim.state.entities.find((e) => e.ownerId === 'n-a' && e.kind === 'structure')!;
    const repair = () => (yard.repairing = true);
    const running = () => sources.filter((s) => s.buffer?.file.includes('repair') && s.until > 1).length;
    for (let i = 0; i < 4; i++) await turn(repair);
    check(running() === 1, `${running()} workshops are heard while a building is repaired`);
    for (let i = 0; i < 12; i++) await turn(undefined, true);
    check(running() === 0, 'the workshop goes on through a pause');
    await turn(repair);
    check(running() === 1, 'the workshop is silent after the pause');
    audio.dispose();
  }
}

void main().then(() => {
  console.log(`cues: ${passed} passed, ${failures} failed`);
  process.exit(failures ? 1 : 0);
});
