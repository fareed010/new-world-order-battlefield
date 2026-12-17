/**
 * Reduced motion (polish loop 49), run by `npm run test:relay`:
 * - globals.css redefines motion-safe / motion-reduce so Settings > Reduced motion (html[data-motion])
 *   wins over the OS setting (Tailwind's built-ins read only the OS);
 * - no match-page class animates without a motion-safe: guard (the reconnect bar pulsed unguarded).
 *   `animate-none` is always allowed.
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';

const app = path.join(__dirname, '../..');
const css = readFileSync(path.join(app, 'globals.css'), 'utf8');

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const f = path.join(dir, n);
    if (statSync(f).isDirectory()) return n === '__checks__' ? [] : files(f);
    return /\.(tsx|ts)$/.test(n) ? [f] : [];
  });
}

/** Source without comments, so a remark like "not animate-pulse" never counts as a class. */
const stripComments = (src: string) => src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/.*$/gm, '$1');

const bare: string[] = [];
for (const f of files(path.join(app, 'play'))) {
  const src = stripComments(readFileSync(f, 'utf8'));
  for (const m of src.matchAll(/(?<=^|[\s'"`{])((?:[\w-]+:)*)animate-(\[[^\]\s]*\]|[\w-]+)/gm)) {
    if (m[2] === 'none' || m[1].split(':').includes('motion-safe')) continue;
    bare.push(`${path.relative(app, f)}: ${m[0]}`);
  }
}

const cases: [string, boolean, string?][] = [
  ['globals.css: motion-safe honours html[data-motion]', /@custom-variant motion-safe\s*\{[\s\S]*?data-motion='reduce'[\s\S]*?data-motion='full'/.test(css)],
  ['globals.css: motion-reduce honours html[data-motion]', /@custom-variant motion-reduce\s*\{[\s\S]*?data-motion='full'[\s\S]*?data-motion='reduce'/.test(css)],
  ['every animate-* class in src/app/play has a motion-safe: guard', bare.length === 0, bare.join('; ')],
];
let failures = 0;
for (const [name, ok, detail] of cases) {
  if (ok) console.log(`  ok   ${name}`);
  else {
    failures++;
    console.error(`  FAIL ${name}${detail ? `: ${detail}` : ''}`);
  }
}
if (failures) process.exit(1);
console.log('motion: PASS');
