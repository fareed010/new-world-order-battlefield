/**
 * In-match text contrast (polish loop 63), run by `npm run test:relay`:
 * - no match-page text uses text-slate-500 / 600 / 700 (about 3.8:1, 2.4:1 and lower on the HUD's
 *   slate-900 panels, under WCAG AA's 4.5:1 at the HUD's 9-11 px). Use text-slate-400 (about 6.9:1)
 *   for secondary text. A disabled control (a line with cursor-not-allowed) is exempt;
 * - the sidebar, field orders and support powers use no text under 10 px, except aria-hidden glyphs;
 * - hub pages (everything outside src/app/play) use no text-[Npx] under 10 px either (playtest 13:
 *   the phone TabBar PLAY, the Daily operation captions and a skirmish badge were 9 px).
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';

const app = path.join(__dirname, '../..');

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const f = path.join(dir, n);
    if (statSync(f).isDirectory()) return n === '__checks__' ? [] : files(f);
    return /\.(tsx|ts)$/.test(n) ? [f] : [];
  });
}

/** Source without comments, so a remark naming a class never counts as one. */
const stripComments = (src: string) => src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/.*$/gm, '$1');

const dim: string[] = [];
const tiny: string[] = [];
const SMALL_TEXT_FILES = new Set(['Sidebar.tsx', 'FieldOrders.tsx', 'SupportPowers.tsx']);
for (const f of files(path.join(app, 'play'))) {
  const lines = stripComments(readFileSync(f, 'utf8')).split('\n');
  lines.forEach((line, i) => {
    const where = `${path.relative(app, f)}:${i + 1}`;
    if (/\btext-slate-(500|600|700)\b/.test(line) && !line.includes('cursor-not-allowed')) dim.push(`${where} (use text-slate-400)`);
    if (SMALL_TEXT_FILES.has(path.basename(f)) && /\btext-\[(\d|[0-9]\.\d+)px\]/.test(line)) {
      // An aria-hidden glyph (a 12 px checkbox tick) may be smaller; the class may sit on the line after.
      const ctx = `${lines[i - 1] ?? ''}${line}`;
      if (!ctx.includes('aria-hidden') && !/\bh-3 w-3\b/.test(line)) tiny.push(`${where} (at least text-[10px])`);
    }
  });
}

const hubTiny: string[] = [];
for (const dir of readdirSync(app)) {
  const d = path.join(app, dir);
  if (dir === 'play' || !statSync(d).isDirectory()) continue;
  for (const f of files(d)) {
    stripComments(readFileSync(f, 'utf8'))
      .split('\n')
      .forEach((line, i) => {
        if (/\btext-\[(\d|[0-9]\.\d+)px\]/.test(line)) hubTiny.push(`${path.relative(app, f)}:${i + 1} (at least text-[10px])`);
      });
  }
}

const cases: [string, boolean, string?][] = [
  ['no text under 10 px on hub pages', hubTiny.length === 0, hubTiny.join('; ')],
  ['no text-slate-500/600/700 in src/app/play outside disabled controls', dim.length === 0, dim.join('; ')],
  ['no text under 10 px in the sidebar, field orders and support powers', tiny.length === 0, tiny.join('; ')],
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
console.log('contrast: PASS');
