/**
 * Design tokens, run by `npm run test:relay`: one token set (globals.css :root), readable on every
 * surface, every var() resolves, and nation accents stay apart from each other and complete.
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { PLAYABLE_COUNTRY_IDS } from '@/config/countries';
import { hasOwnMark } from '@/app/components/NationEmblem';
import { NATION_ACCENTS } from '../nations';

const app = path.join(__dirname, '../..');
const stripCss = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, '');
const globals = stripCss(readFileSync(path.join(app, 'globals.css'), 'utf8'));
const briefing = stripCss(readFileSync(path.join(app, 'lobby/briefing.css'), 'utf8'));
const root = /:root\s*\{([^}]*)\}/.exec(globals)?.[1] ?? '';
const tokens = new Map([...root.matchAll(/(--[\w-]+):\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()]));

function hex(name: string): string {
  const v = tokens.get(name) ?? '';
  const ref = /^var\((--[\w-]+)\)$/.exec(v);
  return ref ? hex(ref[1]) : v;
}
const rgb = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
function luminance(h: string): number {
  const [r, g, b] = rgb(h).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}
function hue(h: string): number {
  const [r, g, b] = rgb(h);
  const max = Math.max(r, g, b);
  const d = max - Math.min(r, g, b);
  const x = d === 0 ? 0 : max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return (x * 60 + 360) % 360;
}

const failures: string[] = [];
const need = (ok: boolean, why: string) => void (ok || failures.push(why));

const SURFACES = ['--bg', '--panel-solid', '--panel-raised'];
const atLeast = (fg: string, name: string, min: number, on = SURFACES) => {
  for (const s of on) {
    const c = /^#[0-9a-f]{6}$/i.test(fg) && /^#[0-9a-f]{6}$/i.test(hex(s)) ? contrast(fg, hex(s)) : 0;
    need(c >= min, `${name} on ${s} is ${c.toFixed(2)}:1, needs ${min}:1`);
  }
};
for (const t of ['--text', '--text-strong', '--text-muted', '--text-dim', '--accent', '--cta', '--ok', '--warn', '--err', '--info', '--ai', '--closed']) atLeast(hex(t), t, 4.5);
atLeast(hex('--line-strong'), '--line-strong (clickable borders)', 3);
atLeast(hex('--line-control'), '--line-control (clickable borders)', 3);
atLeast(hex('--on-cta'), '--on-cta', 4.5, ['--cta', '--cta-hover']);
atLeast(hex('--on-accent'), '--on-accent', 4.5, ['--accent']);
atLeast(hex('--ink'), '--ink', 4.5, ['--cta', '--cta-hover', '--bone', '--steel', '--ok']);
atLeast(hex('--text-strong'), '--text-strong', 4.5, ['--lit']);
/** An rgba() token laid over an opaque colour. */
function over(name: string, base: string): string {
  const [r, g, b, a] = (tokens.get(name) ?? '').match(/[\d.]+/g)?.map(Number) ?? [];
  return `#${[r, g, b].map((c, i) => Math.round(c * a + parseInt(base.slice(1 + 2 * i, 3 + 2 * i), 16) * (1 - a)).toString(16).padStart(2, '0')).join('')}`;
}
// The battle's plates let a little of the world through: at worst sunlit snow, with a button on the plate.
const plate = over('--plate', '#ffffff');
const button = over('--wash', plate);
for (const [where, on, names] of [
  ['the plate over snow', plate, ['--text', '--text-strong', '--text-muted', '--text-dim', '--cta', '--ok', '--warn', '--err', '--info']],
  ['a button over snow', button, ['--text', '--text-strong', '--text-muted', '--cta', '--ok', '--warn', '--err']],
] as const)
  for (const t of names) need(contrast(hex(t), on) >= 4.5, `${t} on ${where} (${on}) is ${contrast(hex(t), on).toFixed(2)}:1, needs 4.5:1`);
for (const s of ['warn', 'err', 'info']) atLeast(hex(`--${s}`), `--${s}`, 4.5, [`--${s}-bg`]);

// In high contrast a sign takes the system's text colour. Over the page's own dark ground a black one is not seen.
const contrastRules = [...globals.slice(globals.indexOf('@media (forced-colors: active)')).matchAll(/([^{}]+)\{([^{}]*)\}/g)];
for (const what of ["[role='radio']", '.menu-option', '.menu-back'])
  need(contrastRules.some(([, names, rules]) => names.split(',').some((n) => n.trim() === what) && /background(-color)?: Canvas\b/.test(rules)), `${what} has no ground of the system's colour (Canvas) in the forced-colors block of globals.css`);

for (const m of briefing.matchAll(/(--[\w-]+):/g)) need(!tokens.has(m[1]), `briefing.css redefines ${m[1]}: change it in globals.css :root`);

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const f = path.join(dir, n);
    if (statSync(f).isDirectory()) return n === '__checks__' ? [] : files(f);
    return /\.(tsx?|css)$/.test(n) ? [f] : [];
  });
}
const sources = files(app).map((f) => [path.relative(app, f), readFileSync(f, 'utf8')] as const);
const defined = new Set(sources.flatMap(([, s]) => [...s.matchAll(/(--[\w-]+)['"]?\]?(?:\s+as\s+\w+\])?\s*:/g)].map((m) => m[1])));
for (const [f, s] of sources) {
  // A fallback, var(--x, y), is allowed to be undefined. Font variables come from next/font.
  for (const m of s.matchAll(/var\((--[\w-]+)\)/g)) {
    if (!m[1].startsWith('--font-')) need(defined.has(m[1]), `${f}: ${m[1]} is not defined in globals.css`);
  }
}

const ids = [...PLAYABLE_COUNTRY_IDS];
const apart = (a: number, b: number) => Math.min(Math.abs(a - b), 360 - Math.abs(a - b));
for (const id of ids) {
  const c = NATION_ACCENTS[id];
  need(!!c, `${id} has no accent in theme/nations.ts`);
  need(hasOwnMark(id), `${id} has no emblem in components/NationEmblem.tsx`);
  if (!c) continue;
  atLeast(c, `${id} accent`, 4.5);
  // A choice is a lit plate and a nation is its emblem, so they need no hue between them; the same colour would still mislead.
  for (const t of ['--cta', '--err', '--ok', '--warn', '--info']) need(c.toLowerCase() !== hex(t).toLowerCase(), `${id} accent is the ${t} colour, which has a meaning of its own`);
  for (const other of ids) {
    if (other > id && NATION_ACCENTS[other]) need(apart(hue(c), hue(NATION_ACCENTS[other])) >= 30, `${id} and ${other} accents are too alike`);
  }
}

if (failures.length) {
  for (const f of failures) console.error(`  FAIL ${f}`);
  process.exit(1);
}
console.log(`tokens: PASS (${tokens.size} tokens, ${ids.length} nation accents)`);
