/**
 * `npm run test:relay` (tail): the typed audio catalog matches public/audio/manifest.json and the table of recorded takes,
 * every file exists and none is left over, and every recording is credited. Client-only cosmetic data; nothing here touches
 * the simulation.
 */
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { BANKS, LOOPS, RECORDINGS, type Bank } from '../../../../scripts/sound/recordings';
import { AUDIO_ASSETS, isGenerated, takesOf, type AudioId } from '../catalog';
import { CRISIS_PRELOAD, MATCH_PRELOAD } from '../engine';
import recorded from '../recorded.json';

interface ManifestEntry {
  id: string;
  kind: string;
  file: string;
  durationMs: number;
  priority: number;
  loop?: boolean;
}

const root = process.cwd();
const manifest = JSON.parse(readFileSync(join(root, 'public/audio/manifest.json'), 'utf8')) as { entries: ManifestEntry[] };
const ignored = readFileSync(join(root, '.gitignore'), 'utf8').split('\n').filter((line) => line.startsWith('/public/audio/'));
const failures: string[] = [];
const table = AUDIO_ASSETS as Record<string, { kind: string; file: string; durationMs: number; priority: number; loop?: boolean }>;

for (const e of manifest.entries) {
  const a = table[e.id];
  if (!a) {
    failures.push(`${e.id}: in manifest, missing from catalog.ts`);
    continue;
  }
  if (a.kind !== e.kind || a.file !== e.file || a.priority !== e.priority || !!a.loop !== !!e.loop) {
    failures.push(`${e.id}: catalog.ts differs from manifest`);
  }
  if (!existsSync(join(root, 'public', e.file)) && !isGenerated(e.id as AudioId)) failures.push(`${e.id}: file ${e.file} missing`);
  if (isGenerated(e.id as AudioId) && !ignored.some((line) => e.file.startsWith(line.replace(/^\/public/, '')))) failures.push(`${e.id}: made with ElevenLabs, so it may not be shared: add /public${e.file} to .gitignore`);
}
for (const id of Object.keys(table)) {
  if (!Object.hasOwn(recorded, id) && !manifest.entries.some((e) => e.id === id)) failures.push(`${id}: in catalog.ts, missing from manifest`);
}

// The recorded battlefield: what recordings.ts describes is what was built, and each take lies inside its file.
const BUILD = 'build it with scripts/sound/build.ts';
const banks: Record<string, Bank> = BANKS;
for (const id of new Set([...Object.keys(recorded), ...Object.keys(banks), ...Object.keys(LOOPS)])) {
  if (!Object.hasOwn(recorded, id) || !table[id]) {
    failures.push(`${id}: not in ${table[id] ? 'recorded.json' : 'catalog.ts'}; ${BUILD}`);
    continue;
  }
  if (!existsSync(join(root, 'public', table[id].file))) failures.push(`${id}: ${table[id].file} missing; ${BUILD}`);
  for (const range of ['near', 'far'] as const) {
    const takes = takesOf(id as AudioId, range) ?? [];
    const planned = banks[id]?.[range]?.length ?? (LOOPS[id]?.[range] ? 1 : 0);
    if (takes.length !== planned) failures.push(`${id}: ${takes.length} takes from ${range}, ${planned} in recordings.ts; ${BUILD}`);
    if (banks[id] && range === 'near' && takes.length < 2) failures.push(`${id}: one take repeats audibly, give it at least two`);
    if (takes.some(([at, length]) => at < 0 || length < 0.05 || (at + length) * 1000 > table[id].durationMs)) failures.push(`${id}: a take from ${range} lies outside the file`);
  }
}
const credits = readFileSync(join(root, 'docs/loops/credits.md'), 'utf8');
for (const [id, r] of Object.entries(RECORDINGS)) if (!credits.includes(r.page.replaceAll('(', '%28').replaceAll(')', '%29'))) failures.push(`${id}: ${r.page} is not credited in docs/loops/credits.md`);

// Nothing is served that nothing plays.
const played = new Set(Object.values(table).map((a) => a.file));
for (const dir of ['sfx', 'voice', 'music', 'field'])
  for (const f of existsSync(join(root, 'public/audio', dir)) ? readdirSync(join(root, 'public/audio', dir)) : []) if (!played.has(`/audio/${dir}/${f}`)) failures.push(`public/audio/${dir}/${f}: nothing plays it`);

// What a match fetches, with sound on.
const kB = (ids: readonly AudioId[]) => Math.round(ids.reduce((n, id) => n + (statSync(join(root, 'public', AUDIO_ASSETS[id].file), { throwIfNoEntry: false })?.size ?? 0), 0) / 1000);
const MOST = { match: 5000, crisis: 1700 } as const;
const [match, crisis] = [kB(MATCH_PRELOAD), kB(CRISIS_PRELOAD)];
if (match > MOST.match) failures.push(`a match fetches ${match} kB of sound (at most ${MOST.match})`);
if (crisis > MOST.crisis) failures.push(`World Crisis fetches another ${crisis} kB of sound (at most ${MOST.crisis})`);

if (failures.length) {
  console.error(`audio catalog check FAILED:\n  ${failures.join('\n  ')}`);
  process.exit(1);
}
console.log(`audio catalog OK (${Object.keys(table).length} assets, ${match} kB for a match, ${crisis} kB more for World Crisis)`);
