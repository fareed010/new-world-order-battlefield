/**
 * Does the commit itself compile? The files of the index (or of a commit) are laid out in a directory of their own and
 * typechecked there: files that were left out, and lines of somebody's unfinished work that were picked up, show here, while a
 * check of the working tree passes. Several agents work in one tree, and twice the branch did not compile (repaired in 9993262
 * and b853cf0). Runs before every commit (.githooks/pre-commit).
 *
 *   npm run check:commit              what `git commit` would record now; done at once when no code is staged
 *   npm run check:commit -- HEAD~3    an earlier commit
 */
import { execFileSync, spawn } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ensureRouteTypes } from './routeTypes';

const ROOT = execFileSync('git', ['rev-parse', '--show-toplevel'], { encoding: 'utf8' }).trim();
const PARTS = ['src', 'server', 'scripts', '*.ts', '*.json', '*.mjs'];
const ref = process.argv[2];

async function main(): Promise<number> {
  // The last commit compiles; one that leaves all of this as it was compiles too.
  if (!ref && execFileSync('git', ['diff', '--cached', '--name-only', '--', ...PARTS], { cwd: ROOT, encoding: 'utf8' }) === '') {
    console.log('check:commit: no code is staged, nothing to typecheck');
    return 0;
  }
  ensureRouteTypes(ROOT);
  const dir = mkdtempSync(path.join(os.tmpdir(), 'commit-'));
  process.on('exit', () => rmSync(dir, { recursive: true, force: true }));
  const git = (args: string[], input?: Buffer) => execFileSync('git', args, { cwd: ROOT, input, maxBuffer: 1 << 30 });
  const index = path.join(dir, '.index');
  const env = { ...process.env, ...(ref ? { GIT_INDEX_FILE: index } : {}) };
  if (ref) execFileSync('git', ['read-tree', ref], { cwd: ROOT, env });
  const files = execFileSync('git', ['ls-files', '-z', '--', ...PARTS], { cwd: ROOT, env, maxBuffer: 1 << 28 });
  execFileSync('git', ['checkout-index', '-z', '--stdin', `--prefix=${dir}/`], { cwd: ROOT, env, input: files });
  symlinkSync(path.join(ROOT, 'node_modules'), path.join(dir, 'node_modules'));
  // What Next.js generates and git ignores; the types of the routes name no source file.
  for (const file of ['next-env.d.ts', '.next/types/routes.d.ts', '.next/types/root-params.d.ts']) {
    if (!existsSync(path.join(ROOT, file))) continue;
    mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    copyFileSync(path.join(ROOT, file), path.join(dir, file));
  }
  const tsc = path.join(ROOT, 'node_modules', '.bin', 'tsc');
  const run = (args: string[]) =>
    new Promise<string>((resolve, reject) => {
      let out = '';
      const child = spawn(tsc, ['--noEmit', '--incremental', 'false', ...args], { cwd: dir });
      child.stdout.on('data', (d) => (out += d));
      child.stderr.on('data', (d) => (out += d));
      child.on('error', reject);
      child.on('close', (code) => resolve(code === 0 ? '' : out || `tsc ended with ${code}`));
    });
  const errors = (await Promise.all([run([]), run(['-p', 'server/tsconfig.json'])])).join('');
  if (errors === '') return 0;
  const what = ref ? `the commit ${git(['rev-parse', '--short', ref]).toString().trim()}` : 'what you are about to commit';
  console.error(`${errors.split('\n').slice(0, 20).join('\n')}\nFAIL: ${what} does not compile, even if your working tree does. Look at \`git diff --cached\` and \`git status\`: a file is missing, or lines of unfinished work are staged. Stage exactly your own change.`);
  return 1;
}

void main().then((code) => process.exit(code));
