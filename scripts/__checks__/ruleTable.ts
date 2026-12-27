/** The rule table in CLAUDE.md names files that exist, and an exception to one of its ESLint rules carries a reason, a date to come and a name. */
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const EXCEPTION = /-- \S.*; until (\d{4}-\d\d-\d\d), approved by \S/;

/** What is wrong with this line, or null. */
function wrongException(line: string, today: string): string | null {
  if (!/eslint-disable/.test(line) || !/frontline\/|no-restricted-/.test(line)) return null;
  const until = EXCEPTION.exec(line)?.[1];
  if (until === undefined) return 'an exception needs "-- reason; until YYYY-MM-DD, approved by NAME"';
  return until < today ? `the exception ended on ${until}: fix the line, or ask a person for more time` : null;
}
const OFF = '// eslint-disable-next-line';
assert.equal(wrongException(`${OFF} react-hooks/exhaustive-deps -- stable`, '2027-01-01'), null);
assert.ok(wrongException(`${OFF} frontline/known-entities`, '2027-01-01'));
assert.ok(wrongException(`${OFF} no-restricted-syntax -- why; until 2026-12-31, approved by A`, '2027-01-01'));
assert.equal(wrongException(`${OFF} no-restricted-syntax -- why; until 2027-01-31, approved by A`, '2027-01-01'), null);

const wrong: string[] = [];
const table = readFileSync(path.join(ROOT, 'CLAUDE.md'), 'utf8').split('# Rules and what enforces them')[1] ?? '';
const named = [...table.matchAll(/`((?:src|server|scripts|tools|\.github|\.githooks)\/[^`]*\.\w+|eslint[\w.-]+\.(?:json|mjs))`/g)].map((m) => m[1]);
if (named.length < 8) wrong.push('CLAUDE.md: the rule table is gone');
for (const file of named) if (!existsSync(path.join(ROOT, file))) wrong.push(`CLAUDE.md names ${file}, which does not exist`);

const today = new Date().toISOString().slice(0, 10);
for (const dir of ['src', 'server', 'scripts'])
  for (const f of readdirSync(path.join(ROOT, dir), { recursive: true, encoding: 'utf8' })) {
    if (!/\.tsx?$/.test(f) || f.endsWith('ruleTable.ts')) continue;
    readFileSync(path.join(ROOT, dir, f), 'utf8').split('\n').forEach((line, i) => {
      const why = wrongException(line, today);
      if (why) wrong.push(`${dir}/${f}:${i + 1}: ${why}`);
    });
  }
for (const w of wrong) console.error(`FAIL: ${w}`);
if (wrong.length > 0) process.exit(1);
console.log(`rule table: ok, ${named.length} files named`);
