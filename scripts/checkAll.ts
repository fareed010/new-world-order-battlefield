/**
 * The full check suite as parallel processes: `npm run check:all`.
 *
 * Runs exactly what typecheck, lint, test:determinism and test:relay run, split into parts that do not
 * depend on each other. Relay parts come from the test:relay script itself and determinism parts from
 * `determinism.ts --parts`, so a check added to either is picked up here.
 *
 *   npm run check:all                 everything
 *   npm run check:all -- --jobs=4     at most 4 processes at once (default: 6)
 *   npm run check:all -- --only=det   only parts whose name contains 'det'
 *   npm run check:all -- --times      also print every part's duration
 *
 * One run at a time per machine: a second one queues until the first ends (processLock.ts).
 */
import { execFileSync, spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { acquireLock } from './processLock';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BIN = path.join(ROOT, 'node_modules', '.bin');
const flag = (name: string) => process.argv.find((a) => a.startsWith(`--${name}=`))?.split('=')[1];
const jobs = Math.max(1, Number(flag('jobs')) || Math.min(6, Math.max(1, os.cpus().length - 4)));
const only = flag('only') ?? '';

interface Part {
  name: string;
  bin: string;
  args: string[];
}
const DET = 'src/engine/__checks__/determinism.ts';
const scripts = (JSON.parse(readFileSync(path.join(ROOT, 'package.json'), 'utf8')) as { scripts: Record<string, string> }).scripts;
const relayFiles = scripts['test:relay'].split('&&').map((s) => s.trim().replace(/^tsx /, '').replace(/^'|'$/g, ''));
const detParts = execFileSync(path.join(BIN, 'tsx'), [DET, '--parts'], { cwd: ROOT, encoding: 'utf8' }).trim().split('\n');

// Longest first, so a slow part never starts last.
const SLOW = ['det:aIRules', 'det:aILadderRegular', 'det:aILadderRuthless', 'relay:server/__checks__/relay.ts', 'det:aIAlliance', 'lint', 'det:golden', 'relay:src/lib/__checks__/relayClient.ts', 'det:maps', 'det:iran', 'det:skirmishModes'];
const rank = (p: Part) => (SLOW.includes(p.name) ? SLOW.indexOf(p.name) : SLOW.length);
const parts: Part[] = [
  ...detParts.map((p) => ({ name: `det:${p}`, bin: 'tsx', args: [DET, `--part=${p}`] })),
  { name: 'typecheck:app', bin: 'tsc', args: ['--noEmit'] },
  { name: 'typecheck:server', bin: 'tsc', args: ['--noEmit', '-p', 'server/tsconfig.json'] },
  { name: 'lint', bin: 'eslint', args: [] },
  ...relayFiles.map((f) => ({ name: `relay:${f}`, bin: 'tsx', args: [f] })),
]
  .filter((p) => p.name.includes(only))
  .sort((a, b) => rank(a) - rank(b));

const done: { name: string; ok: boolean; s: number }[] = [];
const run = (p: Part) =>
  new Promise<void>((resolve) => {
    const t0 = performance.now();
    let out = '';
    const child = spawn(path.join(BIN, p.bin), p.args, { cwd: ROOT });
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (out += d));
    const end = (ok: boolean) => {
      const s = (performance.now() - t0) / 1000;
      done.push({ name: p.name, ok, s });
      if (!ok) console.log(`FAIL ${p.name} (${s.toFixed(1)}s)\n${out.split('\n').slice(-40).join('\n')}`);
      resolve();
    };
    child.on('error', (e) => {
      out += String(e);
      end(false);
    });
    child.on('close', (code) => end(code === 0));
  });

async function main(): Promise<void> {
  await acquireLock('check', ([pid]) => console.log(`waiting for another check:all (pid ${pid}) to finish`));
  const t0 = performance.now();
  const queue = [...parts];
  await Promise.all(Array.from({ length: jobs }, async () => {
    for (let p = queue.shift(); p; p = queue.shift()) await run(p);
  }));
  const failed = done.filter((d) => !d.ok);
  const listed = [...done].sort((a, b) => b.s - a.s).slice(0, process.argv.includes('--times') ? done.length : 5);
  console.log(`slowest: ${listed.map((d) => `${d.name} ${d.s.toFixed(1)}s`).join(', ')}`);
  console.log(`${failed.length ? 'FAIL' : 'PASS'}: ${done.length - failed.length}/${parts.length} parts in ${((performance.now() - t0) / 1000).toFixed(1)}s (${jobs} jobs)`);
  if (parts.length === 0) console.log(`no part matches --only=${only}`);
  process.exit(failed.length || parts.length === 0 ? 1 : 0);
}
void main();
