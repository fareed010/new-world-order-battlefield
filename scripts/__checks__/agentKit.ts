/**
 * The skills and agents in .claude/ keep up with the code: every page, browser test and report has its place in them, and
 * every command, file and pstack text they name exists. Fails with what to add or correct.
 */
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { NEEDS, needsOf } from '../checksFor';
import { pstackFolder, pstackTexts } from '../pstack';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const read = (file: string) => readFileSync(path.join(ROOT, file), 'utf8');
const under = (dir: string) => readdirSync(path.join(ROOT, dir), { recursive: true, encoding: 'utf8' }).map((f) => `${dir}/${f.split(path.sep).join('/')}`);
const wrong: string[] = [];
const scripts = new Set(Object.keys((JSON.parse(read('package.json')) as { scripts: Record<string, string> }).scripts));
const code = [...['src', 'server', 'scripts'].flatMap(under), ...readdirSync(ROOT, { withFileTypes: true }).filter((f) => f.isFile()).map((f) => f.name)];

// The table of scripts/checksFor.ts.
for (const n of NEEDS) {
  if (!scripts.has(n.run.split(' ')[0])) wrong.push(`checksFor.ts: there is no "npm run ${n.run.split(' ')[0]}"`);
  for (const one of alternatives(n.files)) if (!code.some((f) => one.test(f))) wrong.push(`checksFor.ts, ${n.run}: no file matches ${one.source}; was it moved?`);
}
/** Each path of `^(?:a|b)` by itself, so that one that was moved is seen although the others still match. */
function alternatives(files: RegExp): RegExp[] {
  const parts: string[] = [''];
  let depth = 0;
  for (const c of files.source.slice('^(?:'.length, -1)) {
    if (c === '(') depth++;
    if (c === ')') depth--;
    if (c === '|' && depth === 0) parts.push('');
    else parts[parts.length - 1] += c;
  }
  // A list of names inside one path: each name by itself as well.
  return parts.flatMap((p) => {
    const list = /^(.*?)\((?!\?)([^()]*)\)(.*)$/.exec(p);
    return list ? list[2].split('|').map((name) => new RegExp(`^${list[1]}${name}${list[3]}`)) : [new RegExp(`^${p}`)];
  });
}
/** Run by check:all, so they need no row. */
const IN_CHECK_ALL = new Set(['test:determinism', 'test:relay']);
for (const s of scripts) if (s.startsWith('test:') && !IN_CHECK_ALL.has(s) && !NEEDS.some((n) => n.run === s)) wrong.push(`npm run ${s} has no row in scripts/checksFor.ts: say which files need it`);
assert.deepEqual(needsOf(['server/relay.ts']).map((n) => n.run), ['test:online3d', 'test:crisis']);
assert.deepEqual(needsOf(['server/__checks__/relay.ts', 'docs/README.md']), []);

// The skills and agents.
const texts = under('.claude/skills').concat(under('.claude/agents'), under('.claude/pstack')).filter((f) => f.endsWith('.md'));
const folder = pstackFolder();
const pstack = folder === null ? null : pstackTexts(folder);
const agents = under('.claude/agents').map((f) => path.basename(f, '.md'));
for (const file of texts) {
  const text = read(file);
  const say = (what: string) => wrong.push(`${file}: ${what}`);
  const owner = /^\.claude\/skills\/([^/]+)\/SKILL\.md$/.exec(file)?.[1] ?? /^\.claude\/agents\/([^/]+)\.md$/.exec(file)?.[1];
  if (owner !== undefined) {
    const head = /^---\n([\s\S]*?)\n---\n/.exec(text)?.[1] ?? '';
    if (/^name: (.+)$/m.exec(head)?.[1] !== owner) say(`the name must be "${owner}"`);
    const about = /^description: (.+)$/m.exec(head)?.[1] ?? '';
    if (about.length < 60 || about.length > 600) say('the description decides when it is used: 60 to 600 letters');
    if (about.startsWith('"') !== about.endsWith('"') || (!about.startsWith('"') && about.includes(': '))) say('the description is not valid YAML: put it in quotes');
  }
  for (const [, name] of text.matchAll(/npm run (?:-s )?([a-z][\w:-]*)/g)) if (!scripts.has(name)) say(`there is no "npm run ${name}"`);
  for (const [, name] of text.matchAll(/`((?:src|server|scripts|docs|tools|\.claude)\/[^`\s]*)`/g)) if (!existsSync(path.join(ROOT, name))) say(`${name} does not exist`);
  for (const [, link] of text.matchAll(/\]\(([^)#:]+)\)/g)) if (!existsSync(path.join(ROOT, path.dirname(file), link))) say(`the link to ${link} leads nowhere`);
  for (const [, name] of text.matchAll(/(?:agent|send three) `([\w-]+)`/gi)) if (!agents.includes(name)) say(`there is no agent "${name}"`);
  if (pstack) {
    const named = [...text.matchAll(/npm run -s pstack -- ([a-z][a-z -]*[a-z])/g)].flatMap((m) => m[1].split(' '));
    if (file === '.claude/skills/work/SKILL.md') for (const row of text.matchAll(/^\|[^|]+\| (`.+`) \|$/gm)) named.push(...[...row[1].matchAll(/`([\w-]+)`/g)].map((m) => m[1]));
    for (const name of named) if (!pstack.has(name)) say(`pstack has no text "${name}"`);
  }
}

// Whoever works in a worktree learns how to test his own code.
if (!/`DEV_PORT=\d+ npm run [\w:-]+`/.test(read('.claude/skills/verify/SKILL.md'))) wrong.push('.claude/skills/verify/SKILL.md: say how a worktree tests its own code, as in `DEV_PORT=3417 npm run test:corners` (scripts/devServer.ts)');

// Other tools read AGENTS.md, which `next dev` writes its own blocks into: the way to the rules has to stand there as well.
if (!/\]\(CLAUDE\.md\)/.test(read('AGENTS.md').split('<!-- BEGIN:')[0])) wrong.push('AGENTS.md: link CLAUDE.md above the blocks of Next.js');

// Every page has a recipe.
const map = read('.claude/skills/verify/features/README.md');
for (const file of under('src/app').filter((f) => f.endsWith('/page.tsx'))) {
  const page = file.slice('src/app'.length, -'/page.tsx'.length).replace(/\/\([^)]+\)/g, '') || '/';
  if (!map.includes(`\`${page}\``)) wrong.push(`${page} has no recipe: add it to .claude/skills/verify/features/`);
}
for (const file of under('.claude/skills/verify/features')) {
  const name = path.basename(file);
  if (name !== 'README.md' && !map.includes(`(${name})`)) wrong.push(`${file} is not in the list in features/README.md`);
}

for (const w of wrong) console.error(`FAIL: ${w}`);
if (wrong.length > 0) process.exit(1);
console.log(`agent kit: ok, ${texts.length} texts, ${NEEDS.length} rows${pstack ? '' : ' (pstack is not installed: its names were not looked at)'}`);
