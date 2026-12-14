/**
 * `npm run test:relay` (tail): the typed audio catalog matches public/audio/manifest.json and every
 * file exists. Client-only cosmetic data; nothing here touches the simulation.
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { AUDIO_ASSETS } from '../catalog';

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
  if (!existsSync(join(root, 'public', e.file))) failures.push(`${e.id}: file ${e.file} missing`);
}
for (const id of Object.keys(table)) {
  if (!manifest.entries.some((e) => e.id === id)) failures.push(`${id}: in catalog.ts, missing from manifest`);
}

if (failures.length) {
  console.error(`audio catalog check FAILED:\n  ${failures.join('\n  ')}`);
  process.exit(1);
}
console.log(`audio catalog OK (${manifest.entries.length} assets)`);
