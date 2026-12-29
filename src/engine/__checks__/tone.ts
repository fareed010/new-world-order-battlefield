/**
 * Backlog M4.3 acceptance checks: tone rewording (design (e), "Rewording (same numbers)").
 * - Stat diffs are zero: every country definition and every resolved tech tree, with the
 *   player-facing text fields (name, description, tagline and the derived passiveName) removed, still hashes to the value
 *   recorded before the rewording. Only words changed, never numbers.
 * - The renamed passives carry their new names (China: Manufacturing Scale, Standardised Kit;
 *   Japan: Seismic Engineering).
 * - Grep: the retired names and phrasings are gone from src/, server/ and docs/. The design and
 *   backlog docs are exempt because they record the rename itself.
 * - Every player-facing config string (countries, superweapons, exclusive units, partner grants,
 *   support powers) avoids inflammatory wording; those of World Crisis (src/config/theatre, the ready phrases, src/lib/crisis.ts) more words still.
 */

import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { BIG_COUNTRIES, COUNTRIES, COUNTRY_IDS, EARLIER_COUNTRIES, OLD_MATCH_RULES, PARTNER_GRANTS, getCountryTechTree } from '@/config/countries';
import { SUPPORT_POWERS } from '@/config/supportPowers';
import * as theatre from '@/config/theatre';
import { QUICK_TEXT } from '@/shared/talk';
import * as crisis from '@/lib/crisis';
import * as crisisWords from '@/app/play/[matchId]/game/theatre/words';
import { DOMESTIC_GRANT } from '@/config/blocs';
import { canonicalJson, fnv1a32 } from '@/shared/contentHash';

/**
 * Fingerprint of the numeric/structural country content, recorded before M4.3. Re-recorded in
 * backlog F1 (SIM_VERSION 20): every tree gained the two base defences; no existing stat moved
 * (partners.ts pins the trees the same way). Re-recorded in playtest 4 (SIM_VERSION 24): every
 * damage-over-time superweapon's damagePerTick about doubled, plus a render-only fieldStyle.
 * Re-recorded in playtest 4 batch 3 (SIM_VERSION 26): the MCV is light-armoured (armour 15).
 * Re-recorded in playtest 5 batch 2 (SIM_VERSION 32): display colour only (UK, Russia, Iran).
 * Re-recorded in polish loop 46 (SIM_VERSION 57): superweapons ignore armour and every damaging one
 * was retuned so a centred hit destroys a Construction Yard; no unit or structure stat moved.
 * Re-recorded in polish loop 56 (SIM_VERSION 64): repairsUnitsTiles 6 on the Construction Yard and War
 * Factory (home repair of idle units); no other stat moved.
 * Re-recorded in globe loop 61 (SIM_VERSION 85): the balance pass on the five playable nations.
 */
const STATS_FINGERPRINT = '96e6dfb7';
/** The same for matches with MatchConfig.bigFights (SIM_VERSION 93), whose nations and trees have numbers of their own.
 * Re-recorded in globe loop 111 (SIM_VERSION 94): bonuses of all five nations. */
const BIG_STATS_FINGERPRINT = '0cbfdf75';
/** The same for matches with MatchConfig.finalRules (SIM_VERSION 96).
 * Re-recorded in globe loop 113, review 1 (SIM_VERSION 96, not yet released): British damage 113, Iranian vehicles 91, American buildings 88. */
const FINAL_STATS_FINGERPRINT = 'b3a9c7c5';

const TEXT_FIELDS = new Set(['name', 'description', 'tagline', 'passiveName']);

/** Retired names and phrasings that must not come back (lower case). */
const RETIRED = [
  'mass mobilization',
  'mass mobilisation',
  'hardened conscripts',
  'disciplined defence',
  'disciplined defense',
  'tsar bombardment',
  'overwhelm the enemy with numbers',
];

/** Words player-facing config text never uses (lower case substrings). */
const INFLAMMATORY = [
  'annihilat', 'conscript', 'exterminat', 'genocide', 'guerrilla', 'human wave', 'massacre',
  'nuclear', 'nuke', 'obliterat', 'shred', 'slaughter', 'wipe out', 'tsar',
];

/** World Crisis plays in a region where people live: its words also name no such weapon, nobody's death, and no operation of our days. */
const CRISIS_WORDS = [
  'atomic', 'chemical', 'biological', 'civilian', 'casualt', 'kill', 'epic fury', 'midnight hammer', 'rising lion', 'true promise', 'prosperity guardian',
  'aspides', 'poseidon archer', 'rough rider', 'inherent resolve', 'iraqi freedom', 'desert storm', 'praying mantis',
];

/** Docs that describe the rename itself and so must name the old terms. */
const GREP_EXEMPT = new Set(['docs/superpowers-design.md', 'docs/superpowers-backlog.md']);
const GREP_ROOTS = ['src', 'server', 'docs'];
const GREP_EXTS = new Set(['.ts', '.tsx', '.md', '.json', '.mjs', '.js', '.css']);

function fail(msg: string): never {
  console.error(`FAIL: tone: ${msg}`);
  process.exit(1);
}

function stripText(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(stripText);
  if (v && typeof v === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, x] of Object.entries(v)) if (!TEXT_FIELDS.has(k)) out[k] = stripText(x);
    return out;
  }
  return v;
}

/** Every string value under a text field, with a path for error messages. */
function collectText(v: unknown, at: string, out: Array<[string, string]>): void {
  if (Array.isArray(v)) {
    v.forEach((x, i) => collectText(x, `${at}[${i}]`, out));
    return;
  }
  if (v && typeof v === 'object') {
    for (const [k, x] of Object.entries(v)) {
      if ((TEXT_FIELDS.has(k) || k === 'label') && typeof x === 'string') out.push([`${at}.${k}`, x]);
      else collectText(x, `${at}.${k}`, out);
    }
  }
}

function walk(dir: string, out: string[]): void {
  for (const name of readdirSync(dir).sort()) {
    if (name === 'node_modules' || name.startsWith('.')) continue;
    const p = path.join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (GREP_EXTS.has(path.extname(name))) out.push(p);
  }
}

function checkStatsUnchanged(): void {
  for (const [rules, bigFights, finalRules, countries, want] of [
    ['before', false, false, { ...COUNTRIES, ...BIG_COUNTRIES, ...EARLIER_COUNTRIES }, STATS_FINGERPRINT],
    ['bigFights', true, false, { ...COUNTRIES, ...BIG_COUNTRIES }, BIG_STATS_FINGERPRINT],
    ['finalRules', true, true, COUNTRIES, FINAL_STATS_FINGERPRINT],
  ] as const) {
    const trees = Object.fromEntries([...COUNTRY_IDS].sort().map((id) => [id, getCountryTechTree(id, null, { ...OLD_MATCH_RULES, bigFights, finalRules })]));
    const got = fnv1a32(canonicalJson(stripText({ countries, trees })));
    if (got !== want) fail(`country stats changed (${rules}: fingerprint ${got}, expected ${want}); M4.3 rewords text only`);
  }
}

function checkNewNames(): void {
  const names = (id: keyof typeof COUNTRIES) => JSON.stringify(COUNTRIES[id].passives.map((p) => p.name));
  if (names('china') !== JSON.stringify(['Manufacturing Scale', 'Standardised Kit'])) fail(`china passives: ${names('china')}`);
  if (names('japan') !== JSON.stringify(['Precision Robotics', 'Seismic Engineering'])) fail(`japan passives: ${names('japan')}`);
}

function checkConfigWording(): void {
  const text: Array<[string, string]> = [];
  collectText(COUNTRIES, 'COUNTRIES', text);
  collectText(PARTNER_GRANTS, 'PARTNER_GRANTS', text);
  collectText(DOMESTIC_GRANT, 'DOMESTIC_GRANT', text);
  collectText(SUPPORT_POWERS, 'SUPPORT_POWERS', text);
  if (text.length < 50) fail(`too few config strings scanned (${text.length})`);
  for (const [where, s] of text) {
    const lower = s.toLowerCase();
    for (const bad of [...RETIRED, ...INFLAMMATORY]) {
      if (lower.includes(bad)) fail(`${where} uses "${bad}": ${s}`);
    }
  }
}

function strings(v: unknown, at: string, out: Array<[string, string]>): void {
  if (typeof v === 'string') out.push([at, v]);
  else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) strings(x, `${at}.${k}`, out);
}

function checkCrisisWording(): void {
  const text: Array<[string, string]> = [];
  strings({ ...theatre }, 'theatre', text);
  strings(QUICK_TEXT, 'QUICK_TEXT', text);
  strings({ ...crisis }, 'src/lib/crisis.ts', text);
  strings({ ...crisisWords }, 'game/theatre/words.ts', text);
  if (text.length < 200) fail(`too few World Crisis strings scanned (${text.length})`);
  for (const [where, s] of text) {
    const lower = s.toLowerCase();
    for (const bad of [...RETIRED, ...INFLAMMATORY, ...CRISIS_WORDS]) if (lower.includes(bad)) fail(`${where} uses "${bad}": ${s}`);
  }
}

function checkGrep(): void {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const root = path.resolve(here, '../../..');
  const self = path.relative(root, fileURLToPath(import.meta.url));
  const files: string[] = [];
  for (const r of GREP_ROOTS) walk(path.join(root, r), files);
  if (files.length < 20) fail(`too few files scanned (${files.length})`);
  for (const f of files) {
    const rel = path.relative(root, f).split(path.sep).join('/');
    if (rel === self.split(path.sep).join('/') || GREP_EXEMPT.has(rel)) continue;
    const lower = readFileSync(f, 'utf8').toLowerCase();
    for (const old of RETIRED) if (lower.includes(old)) fail(`${rel} still mentions "${old}"`);
  }
}

export function checkTone(): void {
  checkStatsUnchanged();
  checkNewNames();
  checkConfigWording();
  checkCrisisWording();
  checkGrep();
  console.log('tone: stat diffs zero, retired names gone, config wording neutral');
}
