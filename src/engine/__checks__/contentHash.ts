/**
 * Backlog M1.1 acceptance checks for SIM_CONTENT_HASH:
 * - stable across two module loads (a fresh process computes the same value),
 * - changing any unit stat changes it,
 * - (golden unchanged is proven by checkGolden in determinism.ts).
 */

import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import {
  SIM_CONTENT_HASH,
  canonicalJson,
  computeContentHash,
  currentContentTables,
  fnv1a32,
} from '@/shared/contentHash';
import { EARTH_MAP_IDS, MAP_CONTENT_DIGESTS, getMapDefinition } from '@/config/maps';
import * as AI_CONFIG from '@/config/ai';

function fail(msg: string): never {
  console.error(`FAIL: ${msg}`);
  process.exit(1);
}

function clone<T>(v: T): T {
  return JSON.parse(JSON.stringify(v)) as T;
}

export function checkContentHash(): void {
  // FNV-1a reference vectors.
  if (fnv1a32('') !== '811c9dc5') fail('fnv1a32("") is not the FNV-1a offset basis');
  if (fnv1a32('a') !== 'e40c292c') fail('fnv1a32("a") does not match the reference vector');
  if (!/^[0-9a-f]{8}$/.test(SIM_CONTENT_HASH)) fail(`SIM_CONTENT_HASH has a bad shape: ${SIM_CONTENT_HASH}`);

  // Same tables in this process -> same hash; key order never matters.
  if (computeContentHash(currentContentTables()) !== SIM_CONTENT_HASH) fail('recomputing the content hash gave a different value');
  if (canonicalJson({ b: 1, a: [2, { d: 3, c: 4 }] }) !== canonicalJson({ a: [2, { c: 4, d: 3 }], b: 1 })) {
    fail('canonicalJson depends on key insertion order');
  }

  // Stable across two module loads: a fresh process must compute the identical hash.
  const here = path.dirname(fileURLToPath(import.meta.url));
  const root = path.resolve(here, '../../..');
  const tsx = path.join(root, 'node_modules', 'tsx', 'dist', 'cli.mjs');
  const printer = path.join(root, 'scripts/printContentHash.ts');
  const other = execFileSync(process.execPath, [tsx, printer], { cwd: root, encoding: 'utf8' }).trim();
  if (other !== SIM_CONTENT_HASH) fail(`content hash differs between module loads: ${SIM_CONTENT_HASH} vs ${other}`);

  // Changing any numeric unit stat (including weapon stats) changes the hash.
  const base = currentContentTables();
  const units = base.baseUnits as Record<string, Record<string, unknown>>;
  let mutations = 0;
  for (const unitId of Object.keys(units).sort()) {
    const unit = units[unitId];
    const statPaths: string[][] = [];
    for (const k of Object.keys(unit).sort()) {
      if (typeof unit[k] === 'number') statPaths.push([k]);
    }
    const weapon = unit.weapon as Record<string, unknown> | null | undefined;
    if (weapon) for (const k of Object.keys(weapon).sort()) if (typeof weapon[k] === 'number') statPaths.push(['weapon', k]);
    for (const p of statPaths) {
      const tables = { ...base, baseUnits: clone(base.baseUnits) };
      let obj = (tables.baseUnits as Record<string, Record<string, unknown>>)[unitId];
      for (let i = 0; i < p.length - 1; i++) obj = obj[p[i]] as Record<string, unknown>;
      obj[p[p.length - 1]] = (obj[p[p.length - 1]] as number) + 1;
      if (computeContentHash(tables) === SIM_CONTENT_HASH) fail(`changing ${unitId}.${p.join('.')} did not change the content hash`);
      mutations++;
    }
  }
  if (mutations < 10) fail(`too few unit stats were mutated (${mutations})`);

  // Other tables and SIM_VERSION are covered too.
  const bumped = [
    { ...base, simVersion: base.simVersion + 1 },
    { ...base, countries: { ...(base.countries as object), extra: 1 } },
    { ...base, baseStructures: { ...(base.baseStructures as object), extra: 1 } },
    { ...base, unitLimits: { ...(base.unitLimits as object), maxArmor: 81 } },
    { ...base, roleTables: { ...(base.roleTables as object), maxSeatsPerNation: 5 } },
    { ...base, arsenal: { ...(base.arsenal as object), ARSENALS: { usa: { units: { heavy_tank: { cost: 1 } } } } } },
    { ...base, blocs: { ...(base.blocs as object), nonalignedPartners: [] } },
    { ...base, aiTables: { ...(base.aiTables as object), AI_BASE_RADIUS_TILES: 99 } },
    // Polish loop 43: left out of the hash, so builds differing in it shared a room and desynced.
    { ...base, aiTables: { ...(base.aiTables as object), AI_ALLY_SURPLUS_CREDITS: 3001 } },
    {
      ...base,
      aiTables: {
        ...(base.aiTables as object),
        AI_DIFFICULTIES: { ...((base.aiTables as { AI_DIFFICULTIES: object }).AI_DIFFICULTIES), easy: { firstWave: 99 } },
      },
    },
  ];
  for (const t of bumped) if (computeContentHash(t) === SIM_CONTENT_HASH) fail('a table change did not change the content hash');

  // Map data: each stored digest matches the live JSON (a regenerated map without its digest fails
  // here), and changing one tile changes the digest and so the content hash.
  for (const id of EARTH_MAP_IDS) {
    const live = fnv1a32(canonicalJson(getMapDefinition(id)));
    if (live !== MAP_CONTENT_DIGESTS[id]) fail(`MAP_CONTENT_DIGESTS.${id} is stale: '${MAP_CONTENT_DIGESTS[id]}', map data is '${live}'`);
  }
  const gbr = clone(getMapDefinition('gbr'));
  const row = gbr.rows[1];
  gbr.rows[1] = (row[0] === 'W' ? 'L' : 'W') + row.slice(1);
  const tileDigest = fnv1a32(canonicalJson(gbr));
  if (tileDigest === MAP_CONTENT_DIGESTS.gbr) fail('changing one map tile did not change the map digest');
  if (computeContentHash({ ...base, mapDigests: { ...MAP_CONTENT_DIGESTS, gbr: tileDigest } }) === SIM_CONTENT_HASH) {
    fail('changing one map tile did not change the content hash');
  }
  // Every export of src/config/ai.ts is hashed, not a hand-picked list.
  const ai = base.aiTables as Record<string, unknown>;
  for (const [name, value] of Object.entries(AI_CONFIG)) if (ai[name] !== value) fail(`aiTables leaves out src/config/ai.ts export ${name}`);
  const constants = base.engineConstants as Record<string, unknown>;
  if (typeof constants.HARVESTER_CAPACITY !== 'number') fail('engine constants are not in the content tables');
  if (computeContentHash({ ...base, engineConstants: { ...constants, HARVESTER_CAPACITY: (constants.HARVESTER_CAPACITY as number) + 1 } }) === SIM_CONTENT_HASH) {
    fail('changing an engine constant did not change the content hash');
  }

  console.log(`contentHash: ${SIM_CONTENT_HASH} stable across loads; ${mutations} unit-stat mutations all change it`);
}
