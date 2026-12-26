/**
 * Builds the recorded sounds of the battlefield from the recordings listed in recordings.ts.
 *
 *   npx tsx scripts/sound/build.ts --from=<folder>            every bank and loop, into public/audio/field/
 *   npx tsx scripts/sound/build.ts --from=<folder> --only=weapon_rifle,siren
 *   npx tsx scripts/sound/build.ts --from=<folder> --wav=<folder>   also as WAV with one take after another, to look at
 *
 * <folder> holds one file per recording, named as in recordings.ts (any format ffmpeg reads; where they come from is
 * written there and in docs/loops/credits.md). Nothing is downloaded. Each bank is one mp3 with all its takes in a row;
 * where each take lies is written to src/app/audio/recorded.json. Needs ffmpeg.
 */
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { ROOT } from '../devServer';
import { BANKS, LOOPS, RECORDINGS, type Bank, type Layer, type LoopTake, type RecordingId, type Take } from './recordings';
import { RATE, away, closed, driven, faded, filtered, garbled, levelled, loudestRms, onset, peakOf, quietened, stretched, toDb, toGain, type Mono } from './dsp';

const flag = (name: string) => process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
const from = flag('from');
if (!from) throw new Error('--from=<folder with the recordings> is missing');
const only = flag('only')?.split(',');
const wavs = flag('wav');
const OUT = path.join(ROOT, 'public/audio/field');
const TABLE = path.join(ROOT, 'src/app/audio/recorded.json');

/** Silence round each take: mp3 smears a little to both sides, and browsers differ in how much they cut at the start. */
const GAP_S = 0.09;
const LEAD_S = 0.004;
/** Loops carry this much of themselves before and after, for the same reason. */
const LOOP_MARGIN_S = 0.15;
const LOOP_BLEND_S = 0.35;

function ffmpeg(args: string[], input?: Buffer): Buffer {
  const r = spawnSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', ...args], { input, maxBuffer: 2 ** 30 });
  if (r.status !== 0) throw new Error(`ffmpeg ${args.join(' ')}: ${r.stderr.toString()}`);
  return r.stdout;
}
const files = readdirSync(from);
const cache = new Map<RecordingId, Mono>();
function recording(id: RecordingId): Mono {
  let x = cache.get(id);
  if (x) return x;
  const file = files.find((f) => f.replace(/\.[^.]+$/, '') === id);
  if (!file) throw new Error(`${from} has no ${id} (${RECORDINGS[id].title})`);
  const raw = ffmpeg(['-i', path.join(from!, file), '-vn', '-af', RECORDINGS[id].left ? 'pan=mono|c0=c0' : 'anull', '-ac', '1', '-ar', String(RATE), '-f', 'f32le', '-']);
  x = new Float32Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.length));
  cache.set(id, x);
  return x;
}

function layer(l: Layer): Mono {
  const x = recording(l.src);
  const rate = l.rate ?? 1;
  const n = Math.round(l.len * RATE);
  const at = l.free ? Math.round(l.at * RATE) : onset(x, l.at * RATE) - Math.round(LEAD_S * RATE * rate);
  let y = stretched(x, at, n, rate);
  if (l.hp) y = filtered(filtered(y, 'high', l.hp), 'high', l.hp);
  if (l.lp) y = filtered(filtered(y, 'low', l.lp), 'low', l.lp);
  if (l.even) y = levelled(y);
  if (l.clean) y = quietened(y, l.clean);
  if (l.garble) y = garbled(y, l.garble);
  y = faded(y, l.in ?? (l.free ? 0.01 : 0.001), l.out ?? l.len * 0.6);
  if (l.away) y = away(y, l.away);
  const top = peakOf(y) || 1;
  const g = toGain(l.db ?? 0) / top;
  return y.map((v) => v * g);
}

function mixed(take: Take, bank: Bank): Mono {
  const layers = take.map((l) => ({ y: layer(l), at: Math.round((l.after ?? 0) * RATE) }));
  const out = new Float32Array(Math.max(...layers.map((l) => l.at + l.y.length)));
  for (const { y, at } of layers) y.forEach((v, i) => (out[at + i] += v));
  let y = filtered(out, 'high', 26);
  if (bank.weight) y = filtered(y, 'peak', bank.weight.hz, 0.8, bank.weight.db);
  y = driven(y, bank.drive ?? 1.2);
  y = faded(y, 0.001, Math.min(0.25, y.length / RATE / 4));
  // Takes of a bank are equally loud where they are loudest, as far as their peaks allow.
  return y.map(((g) => (v: number) => v * g)(Math.min(toGain(bank.level) / loudestRms(y, 0.12), toGain(-1.6) / peakOf(y))));
}

function round(l: LoopTake): Mono {
  const x = recording(l.src);
  const rate = l.rate ?? 1;
  let y = stretched(x, l.at * RATE, Math.round((l.len + LOOP_BLEND_S) * RATE), rate);
  y = filtered(y, 'high', l.hp ?? 30);
  if (l.lp) y = filtered(filtered(y, 'low', l.lp), 'low', l.lp);
  if (l.peak) y = filtered(y, 'peak', l.peak.hz, l.peak.q ?? 0.8, l.peak.db);
  if (l.even) y = levelled(y, l.even);
  y = closed(y, l.len, LOOP_BLEND_S);
  y = driven(y, l.drive ?? 1);
  const rms = Math.sqrt(y.reduce((a, v) => a + v * v, 0) / y.length);
  const g = Math.min(toGain(l.level ?? -17) / rms, toGain(-1.6) / peakOf(y));
  return y.map((v) => v * g);
}

const inARow = (parts: readonly Mono[]) => {
  const gap = Math.round(GAP_S * RATE);
  const all = new Float32Array(parts.reduce((n, p) => n + p.length + gap, gap));
  let at = gap;
  const where: [number, number][] = [];
  for (const p of parts) {
    all.set(p, at);
    where.push([ms(at), ms(p.length)]);
    at += p.length + gap;
  }
  return { all, where };
};
const ms = (samples: number) => Math.round((samples / RATE) * 1000);

function write(id: string, x: Mono, kbps: number, rate = 44_100): number {
  const file = path.join(OUT, `${id}.mp3`);
  const raw = Buffer.from(x.buffer, x.byteOffset, x.byteLength);
  ffmpeg(['-y', '-f', 'f32le', '-ar', String(RATE), '-ac', '1', '-i', '-', '-ar', String(rate), '-c:a', 'libmp3lame', '-b:a', `${kbps}k`, '-map_metadata', '-1', '-fflags', '+bitexact', file], raw);
  if (wavs) {
    mkdirSync(wavs, { recursive: true });
    ffmpeg(['-y', '-f', 'f32le', '-ar', String(RATE), '-ac', '1', '-i', '-', path.join(wavs, `${id}.wav`)], raw);
  }
  return statSync(file).size;
}

interface Entry {
  ms: number;
  near: [number, number][];
  far?: [number, number][];
}
const table: Record<string, Entry> = only ? (JSON.parse(readFileSync(TABLE, 'utf8')) as Record<string, Entry>) : {};
mkdirSync(OUT, { recursive: true });
let total = 0;
const wanted = (id: string) => !only || only.includes(id);

for (const [id, bank] of Object.entries(BANKS) as [string, Bank][]) {
  if (!wanted(id)) continue;
  const near = bank.near.map((t) => mixed(t, bank));
  const far = (bank.far ?? []).map((t) => mixed(t, { ...bank, weight: undefined, drive: 1, level: bank.farLevel ?? bank.level }));
  const { all, where } = inARow([...near, ...far]);
  const bytes = write(id, all, bank.kbps ?? 80);
  total += bytes;
  table[id] = { ms: ms(all.length), near: where.slice(0, near.length), ...(far.length ? { far: where.slice(near.length) } : {}) };
  const crest = (x: Mono) => (toDb(peakOf(x)) - toDb(loudestRms(x, 0.4))).toFixed(0);
  console.log(`${id.padEnd(20)} ${near.length}+${far.length} takes ${(all.length / RATE).toFixed(1).padStart(5)} s ${(bytes / 1000).toFixed(0).padStart(4)} kB  crest near ${near.map(crest).join(' ')}${far.length ? ` far ${far.map(crest).join(' ')}` : ''}`);
}
for (const [id, { near, far, kbps }] of Object.entries(LOOPS)) {
  if (!wanted(id)) continue;
  const margin = Math.round(LOOP_MARGIN_S * RATE);
  const parts = [near, ...(far ? [far] : [])].map((l) => {
    const y = round(l);
    const long = new Float32Array(y.length + margin * 2);
    for (let i = 0; i < long.length; i++) long[i] = y[(i - margin + y.length) % y.length];
    return long;
  });
  const { all, where } = inARow(parts);
  const inner = where.map(([at], i): [number, number] => [at + LOOP_MARGIN_S * 1000, ms(parts[i].length - margin * 2)]);
  const bytes = write(id, all, kbps ?? 64);
  total += bytes;
  table[id] = { ms: ms(all.length), near: [inner[0]], ...(inner[1] ? { far: [inner[1]] } : {}) };
  console.log(`${id.padEnd(20)} loop ${(all.length / RATE).toFixed(1).padStart(5)} s ${(bytes / 1000).toFixed(0).padStart(4)} kB`);
}
const lines = Object.keys(table).sort().map((id) => `  ${JSON.stringify(id)}: ${JSON.stringify(table[id])}`);
writeFileSync(TABLE, `{\n${lines.join(',\n')}\n}\n`);
console.log(`${(total / 1000).toFixed(0)} kB`);
