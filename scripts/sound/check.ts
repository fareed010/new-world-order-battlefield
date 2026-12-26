/**
 * The mix of a scripted battle, rendered without a sound card and measured.
 *
 *   npm run test:sound                      measure, and exit 1 when a limit is broken
 *   npm run test:sound -- --out=<file.wav>  also keep the mix, for a person to listen to
 *   npm run test:sound -- --loud           every volume at 100 %
 *   npm run test:sound -- --battle='map=irn&t=420&seed=7'   another battle (parameters of /dev3d)
 *
 * It needs Chrome and no server. Numbers find a mix that clips or buries its alerts; whether it sounds good only
 * a person can tell.
 */
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { build } from 'esbuild';
import { chromium } from 'playwright-core';
import { ROOT } from '../devServer';
import { acquireLock } from '../processLock';
import { integrated, levelsOf } from './loudness';
import type { CueReport, Report } from './page';

const HOST = 'http://localhost:9';
const flag = (name: string) => process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
const BATTLE = flag('battle') ?? 'map=irn&seed=7&t=420&nations=4';
const LOUD = process.argv.includes('--loud');
const RATE = 48_000;

async function render(): Promise<{ report: Report; pcm: string }> {
  const bundle = await build({ entryPoints: [path.join(ROOT, 'scripts/sound/page.ts')], bundle: true, write: false, format: 'iife', platform: 'browser', tsconfig: path.join(ROOT, 'tsconfig.json'), define: { 'process.env.NODE_ENV': '"production"' }, logLevel: 'error' });
  const release = await acquireLock('shot', (pids) => console.log(`two browsers are at work (pids ${pids.join(', ')}); waiting`));
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  try {
    const page = await browser.newPage();
    page.on('pageerror', (e) => console.error(`page: ${e.message}`));
    await page.route(`${HOST}/**`, async (route) => {
      const { pathname } = new URL(route.request().url());
      if (pathname === '/') return route.fulfill({ contentType: 'text/html', body: '<!doctype html><script src="/page.js"></script>' });
      if (pathname === '/page.js') return route.fulfill({ contentType: 'text/javascript', body: bundle.outputFiles[0].text });
      if (pathname.startsWith('/audio/')) return route.fulfill({ body: await readFile(path.join(ROOT, 'public', path.normalize(pathname))) });
      return route.fulfill({ status: 404 });
    });
    await page.goto(`${HOST}/`);
    return await page.evaluate(([battle, loud]) => (window as unknown as { renderBattle(s: string, loud: boolean): Promise<{ report: Report; pcm: string }> }).renderBattle(battle, loud), [BATTLE, LOUD] as const);
  } finally {
    await browser.close();
    await release();
  }
}

/** A full-scale 997 Hz tone in one channel is -3.01 LUFS by definition: the meter is right before it judges anything. */
function calibrate(): void {
  const tone = Float32Array.from({ length: RATE * 3 }, (_, i) => Math.sin((2 * Math.PI * 997 * i) / RATE));
  const read = integrated(levelsOf([tone], RATE).k);
  if (Math.abs(read + 3.01) > 0.05) throw new Error(`the loudness meter reads ${read.toFixed(2)} LUFS for a tone of -3.01`);
}

function wavFile(pcm: Buffer): Buffer {
  const head = Buffer.alloc(44);
  head.write('RIFF', 0);
  head.writeUInt32LE(36 + pcm.length, 4);
  head.write('WAVEfmt ', 8);
  head.writeUInt32LE(16, 16);
  head.writeUInt16LE(1, 20);
  head.writeUInt16LE(2, 22);
  head.writeUInt32LE(RATE, 24);
  head.writeUInt32LE(RATE * 4, 28);
  head.writeUInt16LE(4, 32);
  head.writeUInt16LE(16, 34);
  head.write('data', 36);
  head.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([head, pcm]);
}

const n1 = (v: number) => v.toFixed(1).padStart(6);
const table = (name: string, list: readonly CueReport[], digits: number) => {
  console.log(`\n${name}`);
  for (const c of [...list].sort((a, b) => a.clear - b.clear)) console.log(`  ${c.clear.toFixed(digits).padStart(6)}  ${n1(c.over)} LU  ${c.at.toFixed(1).padStart(5)} s  ${c.scene.padEnd(13)} ${c.id}`);
};

async function main(): Promise<void> {
  calibrate();
  const { report: r, pcm } = await render();
  const out = flag('out');
  if (out) await writeFile(path.resolve(out), wavFile(Buffer.from(pcm, 'base64')));
  console.log(`battle ${BATTLE}: ${r.shots} shots`);
  console.log(`mix ${n1(r.loudness)} LUFS, loudest second ${n1(r.loudestSecond)} LUFS, loudest three ${n1(r.loudestThree)} LUFS, true peak ${n1(r.truePeakDb)} dBTP, ${r.clipped} clipped samples`);
  console.log(`limiter: peak in ${n1(r.limiterInDb)} dBFS, takes off up to ${n1(r.limiterTook)} dB`);
  console.log('\nLUFS             mix   music   world  alerts   voice      ui   world while nobody speaks');
  for (const s of r.scenes) console.log(`${s.name.padEnd(13)} ${n1(s.out)}  ${n1(s.stems.music!)}  ${n1(s.stems.sfx!)}  ${n1(s.stems.alert!)}  ${n1(s.stems.voice!)}  ${n1(s.stems.ui!)}  ${n1(s.field)}`);
  table('spoken lines: how much is understood (0..1), and level over the rest', r.lines, 2);
  table('alerts and interface: dB over the rest in their best band, and level over the rest', r.cues, 1);
  console.log(`\nsiren over the guns, second by second: ${r.siren.map((v) => v.toFixed(0)).join(' ')} dB in its best band`);
  console.log('\nrecorded         takes  centre Hz    crest dB  takes apart dB       LUFS   (near / far)');
  const two = (b: Report['banks'][number], of: (t: Report['banks'][number]['near']) => number, digits: number) => `${of(b.near).toFixed(digits).padStart(5)} /${(b.far ? of(b.far).toFixed(digits) : '-').padStart(5)}`;
  for (const b of r.banks) console.log(`${b.id.padEnd(19)}${b.near.takes}+${b.far?.takes ?? 0} ${two(b, (t) => t.centre, 0)} ${two(b, (t) => t.crest, 1)}   ${two(b, (t) => (Number.isFinite(t.apart) ? t.apart : 0), 1)} ${two(b, (t) => t.loudness, 1)}`);
  console.log(`\nplayed: ${r.played.map((p) => `${p.id} ${p.times}`).join(', ')}`);
  const faults = broken(r);
  console.log(faults.length ? `\nFAIL\n${faults.map((f) => `  ${f}`).join('\n')}` : '\nPASS');
  process.exitCode = faults.length ? 1 : 0;
}
/** What the mix has to hold. The lines are few, fixed and written on screen as well, so a little under the usual 0.45
 * will do; with every volume at 100 % the player has turned effects and music up against the voice himself. */
const LIMITS = { truePeakDb: LOUD ? 0 : -1, loudest: -8, quietest: -22, understood: LOUD ? 0.35 : 0.4, standsOut: 0, musicUnderWorld: 16, threeSeconds: LOUD ? -8 : -10, sirenHeard: 0.8, farCentre: 0.6, apart: 1.5 } as const;
/** Cues that tell of something: they have to come through. The others are detail and may drown. */
const TELLS = /^(alarm|ui_(error|notify|power_ready|deploy|unready|alliance_broken)|power_down|radar_online|construction_complete|superweapon_launch|unit_ack)$/;

function broken(r: Report): string[] {
  const out: string[] = [];
  if (r.shots < 100) out.push(`only ${r.shots} shots: this is no battle, choose another with --battle`);
  if (r.truePeakDb > LIMITS.truePeakDb || r.clipped) out.push(`true peak ${r.truePeakDb.toFixed(1)} dBTP, ${r.clipped} clipped samples (at most ${LIMITS.truePeakDb}, none)`);
  if (r.loudness > LIMITS.loudest || r.loudness < LIMITS.quietest) out.push(`${r.loudness.toFixed(1)} LUFS (${LIMITS.quietest} to ${LIMITS.loudest})`);
  if (r.loudestThree > LIMITS.threeSeconds) out.push(`three seconds at ${r.loudestThree.toFixed(1)} LUFS hurt (at most ${LIMITS.threeSeconds}): the guard has to hold them down`);
  const heard = r.siren.filter((v) => v >= LIMITS.standsOut).length / r.siren.length;
  if (heard < LIMITS.sirenHeard) out.push(`the siren is heard in ${Math.round(heard * 100)} % of its seconds (at least ${LIMITS.sirenHeard * 100})`);
  for (const b of r.banks) {
    if (b.far && b.far.centre > b.near.centre * LIMITS.farCentre) out.push(`${b.id} from far is no duller than from near: ${b.far.centre.toFixed(0)} Hz against ${b.near.centre.toFixed(0)}`);
    if (!b.loop && b.near.apart < LIMITS.apart) out.push(`two takes of ${b.id} are ${b.near.apart.toFixed(1)} dB apart, which sounds like the same one again (at least ${LIMITS.apart})`);
  }
  for (const c of r.lines) if (c.clear < LIMITS.understood) out.push(`"${c.id}" at ${c.at.toFixed(1)} s is drowned: ${c.clear.toFixed(2)} understood (at least ${LIMITS.understood})`);
  for (const c of r.cues) if (TELLS.test(c.id) && c.clear < LIMITS.standsOut) out.push(`${c.id} at ${c.at.toFixed(1)} s is drowned: ${c.clear.toFixed(1)} dB in its best band (at least ${LIMITS.standsOut})`);
  for (const s of r.scenes) if (s.stems.sfx! - s.stems.music! > LIMITS.musicUnderWorld) out.push(`music in "${s.name}" is ${(s.stems.sfx! - s.stems.music!).toFixed(1)} LU under the battle (at most ${LIMITS.musicUnderWorld})`);
  return out;
}
void main();
