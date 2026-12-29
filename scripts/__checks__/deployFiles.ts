/**
 * `vercel deploy` sends this folder without what .vercelignore names, and the build there typechecks all that it gets. A file that imports
 * from a folder left out passes every check here and on GitHub, and fails there: on 2026-12-29 the site stayed old beside a new relay.
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

/** The folders at the root that stay behind. */
const leftOut = (ignore: string): string[] => ignore.split('\n').filter((l) => /^\/[\w.-]+$/.test(l.trim())).map((l) => l.trim().slice(1));

/** What `file` imports by a relative path from one of these folders. */
function missing(file: string, source: string, folders: readonly string[]): string[] {
  return [...source.matchAll(/(?:from|import)\s*\(?\s*['"](\.{1,2}\/[^'"]+)['"]/g)]
    .map((m) => path.posix.join(path.posix.dirname(file), m[1]))
    .filter((to) => folders.includes(to.split('/')[0]));
}

assert.deepEqual(leftOut('# words\n/tools\n.env*\n/docs\n'), ['tools', 'docs']);
assert.deepEqual(missing('src/a/b.ts', "import x from '../../tools/rules.mjs';\nimport y from './c';", ['tools']), ['tools/rules.mjs']);

const folders = leftOut(readFileSync(path.join(ROOT, '.vercelignore'), 'utf8'));
assert.ok(folders.includes('node_modules'), '.vercelignore no longer names folders as /name: correct leftOut');
const files = execFileSync('git', ['ls-files', '*.ts', '*.tsx', '*.mts'], { cwd: ROOT, encoding: 'utf8' }).split('\n').filter((f) => f && !folders.includes(f.split('/')[0]));
const wrong = files.flatMap((f) => missing(f, readFileSync(path.join(ROOT, f), 'utf8'), folders).map((to) => `${f} imports ${to}`));
assert.deepEqual(wrong, [], 'the build on Vercel lacks these files: take their folder out of .vercelignore');
console.log(`deployFiles: ok, ${files.length} files import nothing that .vercelignore leaves out`);
