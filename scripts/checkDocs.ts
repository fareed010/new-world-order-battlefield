/**
 * Docs check (backlog M5.5): the player and developer docs stay accurate to the code, and every doc
 * keeps the neutral tone rules (docs/country-facts.md "Tone rules").
 *
 * Run with `npm run docs:check`; also part of `npm run test:relay`. Reads data only (config tables,
 * constants, the controls card rows, audio defaults); starts nothing and touches no network.
 *
 * - docs/player-guide.md names every playable nation with its traits, unique unit, superweapon and
 *   support powers, every partner grant, bloc, skirmish mode (label and hint), AI difficulty, map
 *   (size and spawns), role title, controls-card key and mouse row, the audio defaults, and states
 *   each diplomacy / surrender timing as the constants give it.
 * - docs/country-facts.md has a section and a table row for every defined country, names every
 *   current trait, unique unit and superweapon, shows a null GDP as "N/A", and quotes each bloc
 *   rationale exactly as the game shows it.
 * - docs/developer-guide.md names every state-hash part, AI difficulty id and skirmish mode id, and
 *   the remnant surrender constants with their values.
 * - docs/feed-schema.md lists the current FEED_SCHEMA_VERSION and exactly the FeedEventKind union.
 * - README.md lists every npm script; docs/README.md lists every file in docs/; every relative
 *   Markdown link in README.md and docs/ resolves.
 * - Tone: docs and player-facing config text name no real politicians, no religion or ethnicity, and
 *   use no villain framing. Lines that state the tone rule itself are exempt.
 */

import { aiDifficultyLabel } from '@/config/aiLabels';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { COUNTRIES, PARTNER_GRANTS, PLAYABLE_COUNTRY_IDS, playedTree, type CountryDefinition } from '@/config/countries';
import { nationWords } from '@/config/leadUnits';
import { BLOCS, DOMESTIC_GRANT, NONALIGNED_RATIONALE } from '@/config/blocs';
import { COUNTRY_FACTS, formatGdp } from '@/config/countryFacts';
import { MAP_CATALOG } from '@/config/maps/catalog';
import { AI_DIFFICULTIES } from '@/config/ai';
import { SUPPORT_POWERS } from '@/config/supportPowers';
import * as theatre from '@/config/theatre';
import { QUICK_TEXT } from '@/shared/talk';
import * as crisis from '@/lib/crisis';
import * as realCrisis from '@/lib/realCrisis';
import * as crisisWords from '@/app/play/[matchId]/game/theatre/words';
import { SKIRMISH_MODES, SKIRMISH_MODE_IDS } from '@/lib/skirmish';
import { ROLE_TITLES, VACANT_ROLE_IDLE } from '@/shared/roles';
import { FEED_SCHEMA_VERSION, STATE_HASH_PARTS, TICK_RATE_HZ } from '@/shared/types';
import {
  ABANDON_GRACE,
  CANCEL_COOLDOWN,
  DECLINE_COOLDOWN,
  LEAVE_NOTICE,
  MAX_OUTGOING,
  MCV_SURRENDER_TICKS,
  MIN_MEMBERSHIP,
  PROPOSAL_TTL,
  REJOIN_COOLDOWN,
  REMNANT_SURRENDER_TICKS,
} from '@/engine/constants';
import { DEFAULT_SETTINGS, BUS_IDS } from '@/app/audio/settings';
import { CRISIS_KEYS, KEYS, MOUSE, SIMPLE_MOUSE } from '@/app/play/[matchId]/ControlsCard';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const problems: string[] = [];

function problem(msg: string): void {
  problems.push(msg);
}

function read(rel: string): string {
  const p = path.join(ROOT, rel);
  if (!existsSync(p)) {
    problem(`${rel} is missing`);
    return '';
  }
  return readFileSync(p, 'utf8');
}

/** Whitespace collapsed to single spaces, so wrapped Markdown lines still match a phrase. */
function flat(s: string): string {
  return s.replace(/\s+/g, ' ');
}

function need(doc: string, text: string, phrase: string, why: string): void {
  if (!flat(text).includes(flat(phrase))) problem(`${doc}: missing "${phrase}" (${why})`);
}

/** Table rows (lines starting with '|') whose first cell equals `first`. */
function rows(text: string, first: string): string[] {
  return text.split('\n').filter((l) => {
    if (!l.startsWith('|')) return false;
    const cell = l.split('|')[1]?.trim() ?? '';
    return cell === first;
  });
}

function needRow(doc: string, text: string, first: string, cells: readonly string[], why: string): void {
  const found = rows(text, first);
  if (found.length === 0) {
    problem(`${doc}: no table row for "${first}" (${why})`);
    return;
  }
  for (const c of cells) {
    if (!found.some((r) => r.includes(c))) problem(`${doc}: row "${first}" lacks "${c}" (${why})`);
  }
}

/** The percentages of a passive as the guides write them: tuning a nation moves them. */
function bonusNumbers(p: CountryDefinition['passives'][number]): string[] {
  const all = [...Object.entries(p.economy ?? {}).flatMap(([k, v]) => (k.endsWith('Pct') ? [v as number] : [])), ...(p.unitModifiers ?? []).flatMap((m) => (m.pct === undefined ? [] : [m.pct]))];
  return all.map((n) => `${Math.abs(n - 100)}%`);
}

/** Ticks as players read them: whole minutes as "N min", otherwise "N s". */
function duration(ticks: number): string {
  const s = ticks / TICK_RATE_HZ;
  if (!Number.isInteger(s)) throw new Error(`duration: ${ticks} ticks is not whole seconds`);
  return s >= 60 && s % 60 === 0 ? `${s / 60} min` : `${s} s`;
}

const allCountries = Object.values(COUNTRIES) as CountryDefinition[];

/** A nation's unique units and its superweapon, by the names a player reads in a new battle. */
function ownNames(c: CountryDefinition): string[] {
  const tree = playedTree(c.id);
  return [...Object.values(tree.units).filter((u) => u.exclusive).map((u) => u.name), tree.superweapon.name];
}

// ---------------------------------------------------------------------------
// docs/player-guide.md
// ---------------------------------------------------------------------------
function checkPlayerGuide(): void {
  const doc = 'docs/player-guide.md';
  const t = read(doc);
  for (const id of PLAYABLE_COUNTRY_IDS) {
    const c = COUNTRIES[id] as CountryDefinition;
    needRow(
      doc,
      t,
      c.name,
      [
        ...c.passives.map((p) => p.name),
        ...ownNames(c),
        ...c.supportPowers.map((p) => SUPPORT_POWERS[p].name),
      ],
      'nations table',
    );
    const lead = nationWords(id);
    if (lead && !rows(t, c.name).some((r) => [lead.strong, lead.weak, lead.first, lead.plan].every((words) => r.includes(words)))) problem(`${doc}: "How to play each nation" must say of ${c.name} what src/config/leadUnits.ts says`);
    for (const u of Object.values(playedTree(id).units)) if (u.native?.trait && !u.exclusive) need(doc, t, `${u.name} (${u.native.trait.toLowerCase()})`, `${id}: table of its own weapons (src/config/arsenal)`);
    need(doc, t, playedTree(id).structures.missile_emplacement.name, `${id}: its missile battery`);
  }
  for (const g of [...Object.values(PARTNER_GRANTS), DOMESTIC_GRANT]) if (g) need(doc, t, g.name, 'partner grant');
  for (const p of Object.values(SUPPORT_POWERS)) need(doc, t, p.name, 'support power');
  for (const b of BLOCS) need(doc, t, b.name, 'starting bloc');
  for (const m of SKIRMISH_MODES) needRow(doc, t, m.label, [m.hint], 'alliance modes table (label and hint as in the skirmish setup)');
  for (const id of Object.keys(AI_DIFFICULTIES)) needRow(doc, t, aiDifficultyLabel(id), [], 'AI difficulties table (labels as in the game)');
  for (const m of MAP_CATALOG) {
    const first = m.id === 'random' ? `${m.name} (random)` : m.name;
    needRow(doc, t, first, [`${m.width}×${m.height}`, `| ${m.maxPlayers} |`], 'maps table');
  }
  for (const title of Object.values(ROLE_TITLES)) needRow(doc, t, title, [], 'roles table');
  for (const [k, v] of KEYS) needRow(doc, t, k, [v], 'keys table (ControlsCard KEYS)');
  for (const [k, v] of CRISIS_KEYS) needRow(doc, t, k, [v], 'World Crisis keys table (ControlsCard CRISIS_KEYS)');
  for (const [k, v] of MOUSE) needRow(doc, t, k, [v], 'mouse table (ControlsCard MOUSE)');
  for (const [k, v] of SIMPLE_MOUSE) needRow(doc, t, k, [v], 'Simple controls table (ControlsCard SIMPLE_MOUSE)');
  // Playtest 6: a Simple-controls ground click is an attack-move, and "Shift + click unit" read as a
  // unit on the map. The in-game card, /settings and this guide all read from these rows.
  if (!SIMPLE_MOUSE.some(([k, v]) => k === 'Click ground' && /attack-move/i.test(v))) problem('ControlsCard SIMPLE_MOUSE: "Click ground" must say attack-move');
  if (MOUSE.some(([k]) => /^shift \+ click unit/i.test(k))) problem('ControlsCard MOUSE: say "build button", not "click unit" (it reads as a unit on the map)');

  // Timings, as the constants give them.
  need(doc, t, `it surrenders ${duration(REMNANT_SURRENDER_TICKS)} later`, 'REMNANT_SURRENDER_TICKS');
  need(doc, t, `it has ${duration(MCV_SURRENDER_TICKS)} to deploy it`, 'MCV_SURRENDER_TICKS');
  need(doc, t, `it stays open for ${duration(PROPOSAL_TTL)}`, 'PROPOSAL_TTL');
  need(doc, t, `at most ${MAX_OUTGOING} offers out`, 'MAX_OUTGOING');
  need(doc, t, `(${duration(CANCEL_COOLDOWN)} cooldown`, 'CANCEL_COOLDOWN');
  need(doc, t, `blocks the pair for ${duration(DECLINE_COOLDOWN)}`, 'DECLINE_COOLDOWN');
  need(doc, t, `after at least ${duration(MIN_MEMBERSHIP)} in it`, 'MIN_MEMBERSHIP');
  need(doc, t, `after a ${duration(LEAVE_NOTICE)} notice`, 'LEAVE_NOTICE');
  need(doc, t, `cannot ally with those former partners again for ${duration(REJOIN_COOLDOWN)}`, 'REJOIN_COOLDOWN');
  need(doc, t, `has given no order for ${duration(VACANT_ROLE_IDLE)}`, 'VACANT_ROLE_IDLE');
  need(doc, t, `is defeated ${duration(ABANDON_GRACE)} later`, 'ABANDON_GRACE');
  // Superweapon charge: the common time, plus every playable nation's exception by name.
  const playable = PLAYABLE_COUNTRY_IDS.map((id) => COUNTRIES[id] as CountryDefinition);
  for (const c of playable)
    for (const p of c.passives) needRow(doc, t, c.name, bonusNumbers(p), `nations table (the numbers of ${p.name}, src/config/countries.ts)`);
  const counts = new Map<number, number>();
  for (const c of playable) counts.set(c.superweapon.chargeTicks, (counts.get(c.superweapon.chargeTicks) ?? 0) + 1);
  const common = [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0][0];
  need(doc, t, `charge for ${duration(common)}`, 'superweapon chargeTicks');
  for (const c of playable) {
    if (c.superweapon.chargeTicks === common) continue;
    const s = c.superweapon.chargeTicks / TICK_RATE_HZ;
    need(doc, t, `${playedTree(c.id).superweapon.name}: ${Math.floor(s / 60)} min ${s % 60} s`, `${c.id} superweapon chargeTicks`);
  }

  // Audio defaults (src/app/audio/settings.ts).
  need(doc, t, DEFAULT_SETTINGS.master.muted ? 'Sound starts **muted**' : 'Sound starts on', 'DEFAULT_SETTINGS.master.muted');
  const names: Record<string, string> = { master: 'master', music: 'music', sfx: 'effects', voice: 'voice', ui: 'interface' };
  for (const id of BUS_IDS) need(doc, t, `${names[id]} ${Math.round(DEFAULT_SETTINGS[id].volume * 100)}%`, `default ${id} volume`);
}

// ---------------------------------------------------------------------------
// docs/country-facts.md
// ---------------------------------------------------------------------------
function checkCountryFacts(): void {
  const doc = 'docs/country-facts.md';
  const t = read(doc);
  for (const c of allCountries) {
    if (!new RegExp(`^#{2,3} ${c.name} \\(\`${c.id}\`\\)$`, 'm').test(t)) problem(`${doc}: no section "${c.name} (\`${c.id}\`)"`);
    for (const p of c.passives) {
      need(doc, t, p.name, `${c.id} passive`);
      const row = t.split('\n').find((l) => l.startsWith(`| ${p.name} (`));
      for (const n of row ? bonusNumbers(p) : []) if (!row!.includes(n)) problem(`${doc}: row "${p.name}" lacks "${n}" (src/config/countries.ts)`);
    }
    for (const name of ownNames(c)) need(doc, t, name, `${c.id}: unique unit or superweapon`);
    const facts = COUNTRY_FACTS[c.id as keyof typeof COUNTRY_FACTS];
    needRow(doc, t, c.name, [facts.capital, formatGdp(facts.gdp)], 'facts table (capital, GDP or "N/A")');
  }
  for (const b of BLOCS) needRow(doc, t, b.name, [b.rationale], 'bloc rationale exactly as src/config/blocs.ts');
  needRow(doc, t, 'Non-aligned', [NONALIGNED_RATIONALE], 'non-aligned rationale exactly as src/config/blocs.ts');
  for (const g of [...Object.values(PARTNER_GRANTS), DOMESTIC_GRANT]) if (g) need(doc, t, g.name, 'partner grant');
}

// ---------------------------------------------------------------------------
// docs/developer-guide.md, docs/feed-schema.md, docs/audio.md
// ---------------------------------------------------------------------------
function checkDeveloperDocs(): void {
  const doc = 'docs/developer-guide.md';
  const t = read(doc);
  need(doc, t, STATE_HASH_PARTS.slice(0, -1).join(', ') + `,\nand ${STATE_HASH_PARTS.at(-1)}`, 'STATE_HASH_PARTS in order');
  for (const id of Object.keys(AI_DIFFICULTIES)) need(doc, t, `\`${id}\``, 'AI difficulty id');
  for (const id of SKIRMISH_MODE_IDS) need(doc, t, `\`${id}\``, 'skirmish mode id');
  need(doc, t, `(${REMNANT_SURRENDER_TICKS} ticks, ${duration(REMNANT_SURRENDER_TICKS)})`, 'REMNANT_SURRENDER_TICKS');
  need(doc, t, `(${MCV_SURRENDER_TICKS}, ${duration(MCV_SURRENDER_TICKS)})`, 'MCV_SURRENDER_TICKS');

  const feed = 'docs/feed-schema.md';
  const f = read(feed);
  needRow(feed, f, String(FEED_SCHEMA_VERSION), [], 'versions table has the current FEED_SCHEMA_VERSION');
  const union = read('src/shared/types.ts').match(/export type FeedEventKind =([^;]+);/);
  const kinds = union ? [...union[1].matchAll(/'([a-z_]+)'/g)].map((m) => m[1]).sort() : [];
  if (kinds.length === 0) problem('src/shared/types.ts: FeedEventKind union not found');
  const kindRow = rows(f, '`kind`')[0] ?? '';
  const documented = [...kindRow.matchAll(/`([a-z_]+)`/g)].map((m) => m[1]).filter((k) => k !== 'kind').sort();
  if (JSON.stringify(documented) !== JSON.stringify(kinds)) {
    problem(`${feed}: event kinds ${JSON.stringify(documented)} differ from FeedEventKind ${JSON.stringify(kinds)}`);
  }

  const audio = 'docs/audio.md';
  const a = read(audio);
  need(audio, a, DEFAULT_SETTINGS.master.muted ? 'Sound starts **muted**' : 'Sound starts on', 'DEFAULT_SETTINGS.master.muted');
}

// ---------------------------------------------------------------------------
// README.md, docs/README.md, links
// ---------------------------------------------------------------------------
function checkIndexAndLinks(): void {
  const readme = read('README.md');
  const pkg = JSON.parse(read('package.json')) as { scripts: Record<string, string> };
  for (const name of Object.keys(pkg.scripts)) need('README.md', readme, `npm run ${name}`, 'every npm script is listed');

  const index = read('docs/README.md');
  const docsDir = path.join(ROOT, 'docs');
  for (const name of readdirSync(docsDir).sort()) {
    if (name === 'README.md' || statSync(path.join(docsDir, name)).isDirectory()) continue;
    need('docs/README.md', index, `](${name})`, 'every file in docs/ is indexed');
  }
  need('README.md', readme, '](docs/README.md)', 'README links the docs index');

  const files = ['README.md', ...readdirSync(docsDir).filter((n) => n.endsWith('.md')).map((n) => `docs/${n}`)];
  for (const rel of files) {
    const text = read(rel);
    for (const m of text.matchAll(/\]\(([^)\s]+)\)/g)) {
      const target = m[1];
      if (/^[a-z]+:/i.test(target) || target.startsWith('#')) continue;
      const file = target.split('#')[0];
      if (!existsSync(path.resolve(path.dirname(path.join(ROOT, rel)), file))) problem(`${rel}: broken link ${target}`);
    }
  }
}

// ---------------------------------------------------------------------------
// Tone (backlog M5.5 acceptance: no politician names, no religion or ethnicity, no villain framing)
// ---------------------------------------------------------------------------

/** Real politicians, past and present, of the nine countries and beyond (whole words, case-sensitive). */
const POLITICIANS = [
  'Trump', 'Biden', 'Obama', 'Reagan', 'Putin', 'Medvedev', 'Lavrov', 'Mishustin', 'Stalin', 'Lenin',
  'Xi Jinping', 'Li Qiang', 'Mao Zedong', 'Deng Xiaoping', 'Khamenei', 'Khomeini', 'Pezeshkian', 'Raisi',
  'Rouhani', 'Ahmadinejad', 'Starmer', 'Sunak', 'Boris Johnson', 'Thatcher', 'Churchill', 'Scholz', 'Merkel',
  'Merz', 'Hitler', 'Kishida', 'Ishiba', 'Takaichi', 'Shinzo Abe', 'Lula', 'Bolsonaro', 'Albanese',
  'Morrison', 'Zelensky', 'Netanyahu', 'Modi', 'Macron', 'Vance', 'Hegseth', 'Rubio', 'Araghchi', 'Baghaei', 'Shehbaz Sharif',
];
/** Religion and ethnicity terms (lower case, word starts). */
const IDENTITY = [
  'islam', 'muslim', 'christian', 'catholic', 'protestant', 'jewish', 'judaism', 'buddhis', 'hindu', 'shia',
  'shiite', 'sunni', 'atheis', 'ethnic', 'racial', 'race ', 'tribe', 'tribal',
];
/** Villain framing (lower case, word starts). */
const VILLAIN = [
  'evil', 'villain', 'regime', 'rogue state', 'axis of', 'dictator', 'tyrann', 'terroris', 'aggressor',
  'enemy of', 'bad guys', 'good guys', 'warmonger', 'empire of',
];
/** Lines that state the rules themselves name the categories; they are exempt. */
const META = ['villain framing', 'religion or ethnicity', 'religion, ethnicity', 'no religion', 'ethnicity or stereotype'];

function scanTone(where: string, text: string): void {
  text.split('\n').forEach((line, i) => {
    const lower = line.toLowerCase();
    if (META.some((m) => lower.includes(m))) return;
    const at = `${where}:${i + 1}`;
    for (const name of POLITICIANS) {
      if (new RegExp(`\\b${name}\\b`).test(line)) problem(`${at}: names a real politician ("${name}")`);
    }
    for (const w of IDENTITY) if (new RegExp(`\\b${w}`).test(lower)) problem(`${at}: religion or ethnicity term ("${w.trim()}")`);
    for (const w of VILLAIN) if (new RegExp(`\\b${w}`).test(lower)) problem(`${at}: villain framing ("${w}")`);
  });
}

function collectStrings(v: unknown, out: string[]): void {
  if (typeof v === 'string') out.push(v);
  else if (Array.isArray(v)) v.forEach((x) => collectStrings(x, out));
  else if (v && typeof v === 'object') Object.values(v).forEach((x) => collectStrings(x, out));
}

function checkTone(): void {
  const docsDir = path.join(ROOT, 'docs');
  const files = ['README.md', ...readdirSync(docsDir).filter((n) => n.endsWith('.md')).map((n) => `docs/${n}`)];
  for (const rel of files) scanTone(rel, read(rel));
  const config: string[] = [];
  collectStrings({ COUNTRIES, PARTNER_GRANTS, DOMESTIC_GRANT, BLOCS, NONALIGNED_RATIONALE, COUNTRY_FACTS, SKIRMISH_MODES, SUPPORT_POWERS, QUICK_TEXT, theatre: { ...theatre }, crisis: { ...crisis }, realCrisis: [realCrisis.REAL_CRISIS_TITLE, realCrisis.REAL_CRISIS_NOTE, ...realCrisis.REAL_CRISIS.map((l) => `${l.text} ${l.source}`)], crisisWords: { ...crisisWords } }, config);
  if (config.length < 100) problem(`too few config strings scanned (${config.length})`);
  scanTone('config', config.join('\n'));
}

checkPlayerGuide();
checkCountryFacts();
checkDeveloperDocs();
checkIndexAndLinks();
checkTone();

if (problems.length > 0) {
  for (const p of problems) console.error(`FAIL: docs: ${p}`);
  process.exit(1);
}
console.log('docs: player guide, fact sheet, developer guide, feed schema and index match the code; links resolve; tone neutral');
