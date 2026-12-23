/**
 * The battle's look, run by `npm run test:relay`: whatever is drawn over the battle takes its colours from the tokens in
 * globals.css and its parts from hud/ui.tsx (how: the top of hud/hud.css), so the web-page look cannot come back.
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { BONE, CTA, DARK, DIM, HOSTILE, INFO, INK, PLATE, READY, SHADOW, WARN, WASH } from '../../game/hudInk';

/** Not converted yet. A file leaves this list with its conversion (the check asks for it), and none may join. */
const NOT_CONVERTED: readonly string[] = [
];
/** The one place where a canvas, which knows no CSS variables, finds its colours. */
const CANVAS_INK = 'game/hudInk.ts';

const PLAY = path.join(process.cwd(), 'src/app/play/[matchId]');
const PALETTE = '(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\\d{2,3}|black\\b|white\\b';
const RULES: readonly [name: string, find: RegExp, instead: string][] = [
  ['teal', /\bteal-\d|#2dd4bf|#7ef0c1/i, 'the choice is amber: --cta, or `on`, `chosen` and `tone` of a kit button'],
  ['the old accent', /--(?:on-)?accent\b/, '--cta for the choice, --ok for ready, --info for time running'],
  ['a rounded corner', /\brounded(?!-full)(?:-[a-z0-9[]+)?\b/, 'a slant: HudButton, HudTab or STRIP (rounded-full is for true circles)'],
  ['a colour of its own', /#(?:[0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3,4})\b|(?<![a-z])rgba?\(/i, 'a token of globals.css, as text-[var(--err)]; on a canvas, game/hudInk.ts'],
  ['a Tailwind colour', new RegExp(`\\b(?:bg|text|border(?:-[lrtbxy])?|ring|from|via|to|fill|stroke|decoration|outline|shadow|divide)-(?:${PALETTE})`), 'a token of globals.css, or PANEL, STRIP and HudNote for a plate'],
  ['typewriter letters', /\bfont-mono\b/, 'Figure or HudFact: their digits keep their width'],
  ['text under 12 px', /\btext-\[(?:\d|1[01])(?:\.\d+)?px\]/, 'at least text-[12px], or HudFact'],
  ['a blur', /\bbackdrop-(?:blur|filter)\b/, 'a plate: a blur over the live picture costs frames'],
];

const strip = (src: string) => src.replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, ' ')).replace(/(^|[^:'"`])\/\/.*$/gm, '$1');
function faults(src: string): { line: number; what: string; instead: string }[] {
  return strip(src)
    .split('\n')
    .flatMap((text, i) => RULES.filter(([, find]) => find.test(text)).map(([what, , instead]) => ({ line: i + 1, what, instead })));
}

let failures = 0;
const fail = (why: string) => {
  failures++;
  console.error(`  FAIL ${why}`);
};

// The rules know the look that was here, and leave the new one alone.
const OLD: readonly [string, string][] = [
  ["on ? 'border-[var(--accent)]' : ''", 'the old accent'],
  ["'rounded-sm border border-[#2dd4bf]/60'", 'teal'],
  ["'rounded-sm border'", 'a rounded corner'],
  ["'rounded border'", 'a rounded corner'],
  ["'text-teal-300/70'", 'teal'],
  ["'bg-black/80 text-amber-200'", 'a Tailwind colour'],
  ["'shadow-[0_6px_24px_rgba(0,0,0,0.5)]'", 'a colour of its own'],
  ["'text-[#f2b544]'", 'a colour of its own'],
  ["'font-mono text-[14px]'", 'typewriter letters'],
  ["'text-[11px] leading-snug'", 'text under 12 px'],
  ["'bg-black/70 backdrop-blur-[2px]'", 'a blur'],
];
for (const [src, want] of OLD) if (!faults(src).some((f) => f.what === want)) fail(`the check no longer sees ${want} in ${src}`);
for (const src of ["'hud-btn whitespace-nowrap text-[12px] text-[var(--err)] rounded-full'", '`#${room}` // teal, #2dd4bf', "'bg-[color-mix(in_srgb,var(--cta)_14%,transparent)] font-[number]'"])
  for (const f of faults(src)) fail(`the check takes ${src} for ${f.what}`);

const listed = (dir: string, ext: RegExp) => readdirSync(path.join(PLAY, dir), { recursive: true, encoding: 'utf8' }).map((f) => path.join(dir, f)).filter((f) => ext.test(f) && !f.includes('__checks__') && !f.startsWith('game3d'));
/** Everything drawn over the battle: all of React, the HUD's own modules, and what paints the HUD on a canvas. */
const files = [...new Set([...listed('', /\.tsx$/), ...listed('hud', /\.(ts|css)$/), ...listed('loading', /\.css$/), 'game/driveHud.ts', 'game/gunHud.ts', 'game/tacMap.ts'])].sort();
if (files.length < 30) fail(`only ${files.length} files found: the check looks in the wrong place`);
for (const f of files) {
  const found = faults(readFileSync(path.join(PLAY, f), 'utf8'));
  if (NOT_CONVERTED.includes(f)) {
    if (!found.length) fail(`${f} is converted: take it off NOT_CONVERTED in hud/__checks__/look.ts`);
  } else for (const x of found) fail(`${f}:${x.line} has ${x.what}. Use ${x.instead}`);
}
for (const f of NOT_CONVERTED) if (!files.includes(f)) fail(`${f} is on NOT_CONVERTED but gone: take it off`);
if (!existsSync(path.join(PLAY, CANVAS_INK))) fail(`${CANVAS_INK} is gone: name the canvas colours' new home here`);

// The canvas has the page's colours: a token changed in one place only would part the two.
const css = readFileSync(path.join(process.cwd(), 'src/app/globals.css'), 'utf8');
const TOKENS = { '--text-strong': INK, '--steel': DIM, '--bone': BONE, '--ink': DARK, '--cta': CTA, '--ok': READY, '--warn': WARN, '--err': HOSTILE, '--info': INFO, '--plate': PLATE, '--shade': SHADOW, '--wash-hover': WASH };
for (const [token, ink] of Object.entries(TOKENS)) {
  const want = new RegExp(`${token}: ([^;]+);`).exec(css)?.[1];
  if (want !== ink) fail(`${CANVAS_INK} has ${ink} for ${token}, globals.css has ${want}`);
}
// The battlefield's own words are in the menu's letters too, not in the browser's.
const BROWSER_LETTERS = /\.font = .*(?:monospace|system-ui|sans-serif|px \w)/;
if (!BROWSER_LETTERS.test("ctx.font = 'bold 12px ui-monospace, monospace';")) fail('the check no longer sees a canvas set in typewriter letters');
for (const f of listed('game', /\.ts$/))
  strip(readFileSync(path.join(PLAY, f), 'utf8'))
    .split('\n')
    .forEach((text, i) => {
      if (BROWSER_LETTERS.test(text)) fail(`${f}:${i + 1} sets the browser's letters on a canvas. Use setFont of ${CANVAS_INK}`);
    });

if (failures) process.exit(1);
console.log(`look: PASS (${files.length} files, ${NOT_CONVERTED.length} not converted yet)`);
