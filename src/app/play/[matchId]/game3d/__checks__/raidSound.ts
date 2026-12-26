/**
 * The sound of a raid: a siren wails for some seconds and then rests, though more and more is on its way to that place, and only
 * something heavier wakes it; missiles of one salvo scream one after the other.
 */
import type { AudioEngine } from '@/app/audio/engine';
import type { FlightKind } from '@/config/theatre';
import { TICK_RATE_HZ } from '@/shared/types';
import type { Frame } from '../contract';
import type { CrisisFlight } from '../crisis';
import { CrisisSound } from '../crisisSound';

const failures: string[] = [];
const check = (ok: boolean, what: string) => {
  if (!ok && !failures.includes(what)) failures.push(what);
};

/** Plays flights that arrive at the given seconds, all at one place, and tells when its siren wailed and what screamed when. */
function raid(arrivals: readonly { s: number; kind: FlightKind; count?: number }[], seconds: number) {
  const wail: number[] = [];
  const screams: { s: number; x: number; rate: number }[] = [];
  let now = 0;
  const audio = {
    holdInWorld: (_: string, id: string) => void (id === 'siren' && wail.push(now)),
    playInWorld: (id: string, x: number, _z: number, _up: number, o: { rate?: number } = {}) => (id === 'missile_incoming' && screams.push({ s: now, x, rate: o.rate ?? 1 }), true),
    blastInWorld: () => true,
  } as unknown as AudioEngine;
  const sound = new CrisisSound(audio, () => {});
  const T = 256;
  for (let ms = 0; ms < seconds * 1000; ms += 25) {
    const tick = Math.floor((ms / 1000) * TICK_RATE_HZ) + 1;
    now = ms / 1000;
    const flights = arrivals
      .map((a, i) => ({ id: i + 1, side: 1, kind: a.kind, count: a.count ?? 1, target: { x: 50, y: 50 }, phase: 'out', legStart: a.s * TICK_RATE_HZ - 400, legEnd: a.s * TICK_RATE_HZ, x0: 0, y0: 50 * T, x1: 50.5 * T, y1: 50.5 * T }) as unknown as CrisisFlight)
      .filter((f) => tick < f.legEnd && tick > f.legStart);
    sound.update({ nowMs: ms, state: { tick }, theatre: { side: 0, flights, intercepts: [], news: [] } } as unknown as Frame, true, true, 50, 50);
  }
  return { wail, screams };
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
// Six missiles at once.
const salvo = raid([1, 2, 3].map(() => ({ s: 21, kind: 'ballistic' as const, count: 2 })), 30).screams;
check(salvo.length === 3, `${salvo.length} missiles scream in one salvo`);
for (let i = 1; i < salvo.length; i++) {
  const gap = salvo[i].s - salvo[i - 1].s;
  check(gap >= 0.12 && gap <= 0.45, `two screams are ${gap.toFixed(2)} s apart`);
  check(salvo[i].rate !== salvo[i - 1].rate && salvo[i].x !== salvo[i - 1].x, 'two screams are the same');
}

if (failures.length) {
  for (const f of failures) console.error(`FAIL ${f}`);
  process.exit(1);
}
console.log(`raid sound: siren ${total.toFixed(1)} of 90 s, ${salvo.length} screams over ${(salvo[2].s - salvo[0].s).toFixed(2)} s`);
