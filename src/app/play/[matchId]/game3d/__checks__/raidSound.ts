/**
 * The sound of a raid: a siren wails for some seconds and then rests, though more and more is on its way to that place, and only
 * something heavier wakes it; missiles of one salvo scream one after the other; and
 * what comes down in one tick is heard blow by blow, with a rumble for the rest.
 */
import type { AudioEngine } from '@/app/audio/engine';
import type { FlightKind } from '@/config/theatre';
import { Mulberry32 } from '@/engine/prng';
import { TICK_RATE_HZ } from '@/shared/types';
import type { Frame } from '../contract';
import type { CrisisFlight } from '../crisis';
import { CrisisSound } from '../crisisSound';

// The sounds vary by chance: a fixed row of numbers, so that a failure comes again. `SEED=7` tries another.
const chance = new Mulberry32(Number(process.env.SEED ?? 1));
Math.random = () => chance.nextU32() / 2 ** 32;

const failures: string[] = [];
const check = (ok: boolean, what: string) => {
  if (!ok && !failures.includes(what)) failures.push(what);
};

/** Plays flights that arrive at the given seconds, all at one place, and tells when its siren wailed and what screamed when. */
function raid(arrivals: readonly { s: number; kind: FlightKind; count?: number; x?: number; side?: number }[], seconds: number, orbit: { x: number; z: number } | null = null) {
  const hushes: number[] = [];
  const wail: number[] = [];
  const screams: { s: number; x: number; rate: number }[] = [];
  const blows: { s: number; gain: number; rate: number }[] = [];
  const rumbles: number[] = [];
  let now = 0;
  const audio = {
    stepBack: () => void hushes.push(now),
    holdInWorld: (_: string, id: string) => void (id === 'siren' && wail.push(now)),
    playInWorld: (id: string, x: number, _z: number, _up: number, o: { rate?: number } = {}) => {
      if (id === 'missile_incoming') screams.push({ s: now, x, rate: o.rate ?? 1 });
      if (id === 'barrage_far') rumbles.push(now);
      return true;
    },
    blastInWorld: (_id: string, _x: number, _z: number, _up: number, _size: number, o: { gain: number; rate: number }) => (blows.push({ s: now, ...o }), true),
  } as unknown as AudioEngine;
  const sound = new CrisisSound(audio, () => {});
  const T = 256;
  for (let ms = 0; ms < seconds * 1000; ms += 25) {
    const tick = Math.floor((ms / 1000) * TICK_RATE_HZ) + 1;
    now = ms / 1000;
    const flights = arrivals
      .map((a, i) => ({ id: i + 1, side: a.side ?? 1, kind: a.kind, count: a.count ?? 1, target: { x: a.x ?? 50, y: 50 }, phase: 'out', legStart: a.s * TICK_RATE_HZ - 400, legEnd: a.s * TICK_RATE_HZ, x0: 0, y0: 50 * T, x1: ((a.x ?? 50) + 0.5) * T, y1: 50.5 * T }) as unknown as CrisisFlight)
      .filter((f) => tick < f.legEnd && tick > f.legStart);
    sound.update({ nowMs: ms, view: { orbit }, state: { tick }, theatre: { side: 0, flights, intercepts: [], news: [] } } as unknown as Frame, true, true, 50, 50);
  }
  return { wail, screams, blows, rumbles, hushes };
}
const share = (w: readonly number[], from: number, to: number) => (w.filter((s) => s >= from && s < to).length * 0.025) / (to - from);

// Drones that keep coming for a minute and a half.
const drones = raid(Array.from({ length: 30 }, (_, i) => ({ s: 16 + i * 3, kind: 'drone' as const })), 90);
const first = drones.wail[0];
const total = drones.wail.length * 0.025;
check(share(drones.wail, first, first + 6) > 0.98, 'the siren does not wail for six seconds');
check(share(drones.wail, first + 8, first + 36) === 0, 'the siren does not rest after its wail');
check(total < 25, `the siren wails for ${total.toFixed(0)} of 90 seconds`);
// A ballistic missile in the middle of the silence.
const heavy = raid([{ s: 16, kind: 'drone' }, { s: 20, kind: 'drone' }, { s: 32, kind: 'ballistic' }], 60);
check(share(heavy.wail, 18.2, 24) > 0.95, 'a heavier strike does not wake the siren');
// Raids on ten places, near and far: one siren in the theatre at a time, and most of the time none.
const everywhere = raid(Array.from({ length: 60 }, (_, i) => ({ s: 16 + i * 1.5, kind: (['drone', 'cruise', 'ballistic'] as const)[i % 3], x: 50 + ((i * 7) % 10) * 9 })), 120);
check(everywhere.wail.every((s, i, all) => !i || s > all[i - 1]), 'two sirens wail at once');
check(everywhere.wail.length * 0.025 < 120 * 0.36, `sirens wail for ${(everywhere.wail.length * 0.025).toFixed(0)} of 120 seconds of raids everywhere`);
// Drones on a far coast wake no siren here.
check(raid([{ s: 16, kind: 'drone', x: 180 }], 30).wail.length === 0, 'a siren wails where nobody hears it');
// A strike of one's own that is watched: the field holds its breath once, just before the blow, and for no other strike.
const own = [21, 21.05].map((s) => ({ s, kind: 'cruise' as const, side: 0 }));
const watchedStrike = raid(own, 30, { x: 50.5, z: 50.5 });
check(watchedStrike.hushes.length === 1 && watchedStrike.hushes[0] > 19.5 && watchedStrike.hushes[0] < 20.4, `the field steps back at ${watchedStrike.hushes.map((s) => s.toFixed(1)).join(', ') || 'no time'} for a blow at 21 s`);
check(raid(own, 30).hushes.length === 0 && raid(own, 30, { x: 90, z: 50.5 }).hushes.length === 0, 'the field steps back for a strike nobody watches');
// Six missiles at once.
const salvo = raid([1, 2, 3].map(() => ({ s: 21, kind: 'ballistic' as const, count: 2 })), 30).screams;
check(salvo.length === 3, `${salvo.length} missiles scream in one salvo`);
for (let i = 1; i < salvo.length; i++) {
  const gap = salvo[i].s - salvo[i - 1].s;
  check(gap >= 0.12 && gap <= 0.45, `two screams are ${gap.toFixed(2)} s apart`);
  check(salvo[i].rate !== salvo[i - 1].rate && salvo[i].x !== salvo[i - 1].x, 'two screams are the same');
}

// Twelve drones in one tick, each a flight of its own; the engine lets no two of a kind through within 120 ms.
const THROTTLE_S = 0.12;
const apart = (b: readonly { s: number }[]) => b.every((v, i) => !i || v.s - b[i - 1].s >= THROTTLE_S);
const swarm = raid(Array.from({ length: 12 }, () => ({ s: 21, kind: 'drone' as const })), 30);
check(swarm.blows.length >= 4 && swarm.blows.length <= 6, `${swarm.blows.length} blows of twelve drones`);
check(apart(swarm.blows), 'two blows fall together');
check(swarm.blows.every((b, i) => !i || (b.gain < swarm.blows[i - 1].gain && b.rate !== swarm.blows[i - 1].rate)), 'the blows of a wave are all the same');
check(swarm.rumbles.length === 1 && swarm.rumbles[0] > swarm.blows.at(-1)!.s, `${swarm.rumbles.length} rumbles after a wave`);
// Two places at once share the ear.
const both = raid([50, 90].flatMap((x) => [1, 2, 3, 4].map(() => ({ s: 21, kind: 'cruise' as const, x }))), 30);
// Eight blows can take longer than the ear is given: then a rumble stands for the last of them.
check((both.blows.length === 8 || (both.blows.length >= 6 && both.rumbles.length >= 1)) && apart(both.blows), `${both.blows.length} blows and ${both.rumbles.length} rumbles at two places, or two blows together`);
check(raid([{ s: 21, kind: 'ballistic' }], 30).rumbles.length === 0, 'a single missile rumbles');

if (failures.length) {
  for (const f of failures) console.error(`FAIL ${f}`);
  process.exit(1);
}
console.log(`raid sound: siren ${total.toFixed(1)} of 90 s, ${salvo.length} screams over ${(salvo[2].s - salvo[0].s).toFixed(2)} s, ${swarm.blows.length} blows of twelve drones over ${(swarm.blows.at(-1)!.s - swarm.blows[0].s).toFixed(2)} s`);
