#!/usr/bin/env node
/**
 * Merge public/sprites/manifest/<folder>__<stem>.json files into public/sprites/manifest.json,
 * keyed "<folder>/<stem>" -> { w, h, ax, ay }. Run via `npm run sprites:manifest` (also prebuild).
 */
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const dir = join(root, 'public', 'sprites', 'manifest');
const out = join(root, 'public', 'sprites', 'manifest.json');

const merged = {};
let skipped = 0;
if (existsSync(dir)) {
  for (const file of readdirSync(dir).sort()) {
    if (!file.endsWith('.json')) continue;
    const base = file.slice(0, -5);
    const sep = base.indexOf('__');
    if (sep <= 0) {
      skipped++;
      continue;
    }
    const key = `${base.slice(0, sep)}/${base.slice(sep + 2)}`;
    try {
      const j = JSON.parse(readFileSync(join(dir, file), 'utf8'));
      const vals = [j.w, j.h, j.ax, j.ay].map(Number);
      if (vals.some((v) => !Number.isFinite(v)) || vals[0] <= 0 || vals[1] <= 0) throw new Error('bad fields');
      merged[key] = { w: vals[0], h: vals[1], ax: vals[2], ay: vals[3] };
    } catch (err) {
      skipped++;
      console.warn(`sprites:manifest: skipping ${file}: ${err instanceof Error ? err.message : err}`);
    }
  }
}
writeFileSync(out, JSON.stringify(merged, null, 0) + '\n');
console.log(`sprites:manifest: ${Object.keys(merged).length} entries -> public/sprites/manifest.json${skipped ? ` (${skipped} skipped)` : ''}`);
