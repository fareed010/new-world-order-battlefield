/** What the documents promise somebody who has just cloned the repository: the Node.js version, the commands, and what a pull request is asked for. */
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const read = (file: string) => readFileSync(path.join(ROOT, file), 'utf8');

// One Node.js version, wherever it is written.
const { engines, scripts } = JSON.parse(read('package.json')) as { engines?: { node?: string }; scripts: Record<string, string> };
const node = /^>=(\d+)$/.exec(engines?.node ?? '')?.[1];
assert.ok(node, 'package.json: "engines" must say which Node.js is needed, as ">=22"');
const said: readonly [string, RegExp][] = [
  ['.nvmrc', /^(\d+)\s*$/],
  ['README.md', /\[Node\.js\]\(https:\/\/nodejs\.org\) (\d+) or later/],
  ['CONTRIBUTING.md', /Node\.js (\d+) or later/],
  ['docs/release-checklist.md', /Node (\d+) or newer/],
  ['Dockerfile', /^FROM node:(\d+)/m],
];
for (const [file, version] of said) assert.equal(version.exec(read(file))?.[1], node, `${file} and "engines" in package.json name different versions of Node.js`);
const workflow = read('.github/workflows/check.yml');
assert.ok(!/node-version:/.test(workflow) && workflow.split('setup-node@').length === workflow.split('node-version-file: .nvmrc').length, 'check.yml: every job takes its Node.js from .nvmrc');

// `tsc` needs what Next.js generates, and GitHub tries it before anything has made it.
assert.ok(scripts.typecheck.startsWith('tsx scripts/routeTypes.ts && '), 'npm run typecheck must make the generated types first: a fresh clone has none');
assert.ok(/npm ci\n(?:\s*#.*\n)?\s*- run: npm run typecheck\n/.test(workflow), 'check.yml: one job runs `npm run typecheck` right after `npm ci`');

// The sound tests say in one sentence that they cannot run without the files that are not in the repository.
assert.ok(/public repository/.test(read('scripts/sound/generated.ts')) && /hasGeneratedSounds\(ROOT\)/.test(read('scripts/sound/browser.ts')), 'the sound tests must look for the missing sounds before they start');

// Forms.
const form = read('.github/pull_request_template.md');
for (const asked of ['What changes for the player', 'How you proved it', 'check:all', 'SIM_VERSION', "maintainer's approval"]) assert.ok(form.includes(asked), `pull_request_template.md does not say "${asked}"`);
assert.ok(/graphics card/.test(read('.github/ISSUE_TEMPLATE/bug.yml')) && /security\/advisories/.test(read('.github/ISSUE_TEMPLATE/config.yml')), 'the forms ask for the graphics card and lead security problems elsewhere');

// The commit hook: done at once for a document, and still no commit that does not compile by itself.
const dir = mkdtempSync(path.join(os.tmpdir(), 'fresh-clone-'));
try {
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith('GIT_'))) as NodeJS.ProcessEnv;
  const git = (...args: string[]) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'core.hooksPath=/dev/null', ...args], { cwd: dir, env, encoding: 'utf8' });
  const put = (file: string, text: string) => {
    mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    writeFileSync(path.join(dir, file), text);
  };
  const hook = () => {
    const { status, stdout, stderr } = spawnSync(process.execPath, ['--import', path.join(ROOT, 'node_modules/tsx/dist/loader.mjs'), path.join(ROOT, 'scripts/checkCommit.ts')], { cwd: dir, env, encoding: 'utf8' });
    return { status, typechecked: !stdout.includes('nothing to typecheck'), said: stdout + stderr };
  };
  git('init', '-q');
  symlinkSync(path.join(ROOT, 'node_modules'), path.join(dir, 'node_modules'));
  const options = { strict: true, types: [], module: 'esnext', moduleResolution: 'bundler', target: 'es2022', lib: ['es2022'] };
  put('tsconfig.json', JSON.stringify({ compilerOptions: options, include: ['src'] }));
  put('server/tsconfig.json', JSON.stringify({ compilerOptions: options, include: ['.'] }));
  put('server/index.ts', 'export {};\n');
  put('src/a.ts', 'export const a = 1;\n');
  put('src/b.ts', "import { a } from './a';\nexport const b: number = a;\n");
  put('README.md', 'one\n');
  put('.gitignore', 'node_modules\nnext-env.d.ts\n.next\n');
  // As if Next.js had been here.
  put('next-env.d.ts', '');
  put('.next/types/routes.d.ts', '');
  git('add', '-A');
  const first = hook();
  assert.deepEqual([first.status, first.typechecked], [0, true], first.said);
  git('commit', '-qm', 'first');

  put('README.md', 'two\n');
  put('src/a.ts', 'export const a = "unfinished";\n');
  git('add', 'README.md');
  assert.deepEqual([hook().status, hook().typechecked], [0, false], 'a commit of a document waits for a typecheck');
  git('add', 'src/a.ts');
  assert.equal(hook().status, 1, 'a document hides code that does not compile');
  git('reset', '-q', '--hard');
  git('rm', '-q', 'src/a.ts');
  assert.equal(hook().status, 1, 'a file that others need can be deleted');
} finally {
  rmSync(dir, { recursive: true, force: true });
}
console.log('fresh clone: ok');
