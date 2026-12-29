/**
 * How a World Crisis sounds from the war map, above a place about to be hit, and while a strike is watched: the same minute of the same
 * match, effects alone, rendered without a sound card. Five matches, as one minute can be quiet everywhere: how much quieter the war map is is judged by the median of the five.
 *
 *   npm run test:war-sound                    measure, and exit 1 when a limit is broken
 *   npm run test:war-sound -- --side=1 --t=420 --seed=5 --seconds=60   one match alone
 */
import { inSoundPage } from './browser';
import type { From, Listening } from './theatrePage';

const flag = (name: string, fallback: number) => Number(process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback);
const SECONDS = flag('seconds', 60);
const ONE = flag('seed', 0);
const SEEDS = ONE ? [ONE] : [1, 2, 3, 4, 5];
/** Quieter from orbit than at the target (dB), and the share of the time a siren may be heard. */
const LIMITS = { orbitUnder: 8, siren: 0.4 } as const;

const median = (list: readonly number[]) => [...list].sort((a, b) => a - b)[list.length >> 1] ?? NaN;
const mean = (list: readonly number[]) => 10 * Math.log10(list.reduce((a, b) => a + 10 ** (b / 10), 0) / Math.max(1, list.length));
/** Footsteps, casings and the like are no part of the war's noise. */
const REPORT = /^(weapon_|explosion_|impact_|launch_|interceptor_|intercept_|barrage_|mine_|jet_|missile_|building_)/;

/** One match: what it breaks goes to `faults`; returned is how much quieter the war map is than the target (dB). */
async function measure(seed: number, faults: string[]): Promise<number> {
  const MATCH = `theatre=gulf&war=1&side=${flag('side', 0)}&seed=${seed}&t=${flag('t', 420)}`;
  const from: readonly From[] = ['orbit', 'target', 'watch'];
  const heard = await inSoundPage<Listening>('theatrePage.ts', from.map((f) => (page) => page.evaluate(([m, f, s]) => (window as unknown as { listen(m: string, f: string, s: number): Promise<Listening> }).listen(m, f, s), [MATCH, f, SECONDS] as const)));
  const [orbit, target, watch] = heard;
  console.log(`${MATCH}, ${SECONDS} s\n          median    mean  loudest second   reports/s  longest pause   siren`);
  heard.forEach((h, i) => {
    const at = h.starts.filter((s) => REPORT.test(s.id)).map((s) => s.at);
    const pause = [0, ...at].reduce((most, t, k, all) => Math.max(most, (all[k + 1] ?? SECONDS) - t), 0);
    console.log(`${from[i].padEnd(8)} ${median(h.levels).toFixed(1).padStart(7)} ${mean(h.levels).toFixed(1).padStart(7)}  ${Math.max(...h.levels).toFixed(1).padStart(14)}  ${(at.length / SECONDS).toFixed(1).padStart(10)}  ${pause.toFixed(1).padStart(11)} s  ${(h.siren * 100).toFixed(0).padStart(4)} %`);
    const times = new Map<string, number>();
    for (const s of h.starts) times.set(s.id, (times.get(s.id) ?? 0) + 1);
    console.log(`         ${[...times].sort((a, b) => b[1] - a[1]).slice(0, 9).map(([id, n]) => `${id} ${n}`).join(', ')}`);
  });
  const under = median(target.levels) - median(orbit.levels);
  console.log(`the war map is ${under.toFixed(1)} dB quieter than the target`);
  for (const [i, h] of heard.entries()) if (h.siren > LIMITS.siren) faults.push(`seed ${seed}: a siren wails for ${(h.siren * 100).toFixed(0)} % of the time from "${from[i]}" (at most ${LIMITS.siren * 100})`);
  const slice = (h: Listening, a: number, b: number) => mean(h.tenths.slice(Math.max(0, Math.round(a * 10)), Math.round(b * 10)));
  for (const b of watch.blows.filter((t) => t > 5 && t < SECONDS - 2)) console.log(`watched blow at ${b.toFixed(1)} s: ${slice(watch, b - 5, b - 2).toFixed(1)} dB before, ${slice(watch, b - 0.7, b - 0.1).toFixed(1)} dB in the last moment, ${slice(watch, b, b + 1.2).toFixed(1)} dB as it falls`);
  return under;
}

async function main(): Promise<void> {
  const faults: string[] = [];
  const under: number[] = [];
  for (const seed of SEEDS) under.push(await measure(seed, faults));
  const typical = median(under);
  if (!(typical >= LIMITS.orbitUnder)) faults.push(`the war is ${typical.toFixed(1)} dB quieter from the war map than at the target (at least ${LIMITS.orbitUnder})`);
  console.log(faults.length ? `\nFAIL\n${faults.map((f) => `  ${f}`).join('\n')}` : '\nPASS');
  process.exitCode = faults.length ? 1 : 0;
}
void main();
