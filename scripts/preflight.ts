/**
 * Release preflight (backlog M5.6): every check from docs/release-checklist.md that a script can do,
 * in one command. It deploys nothing and touches no network.
 *
 *   npm run preflight                      static release rules, then every npm check
 *   npm run preflight -- --static          static release rules only (seconds)
 *   npm run preflight -- --skip-build      everything but `npm run build`
 *   npm run preflight -- --bail            stop at the first failing npm check
 *   npm run preflight -- --production      the environment must be the production one: set
 *                                          NEXT_PUBLIC_RELAY_URL (and the relay's MIN_PLAYERS, if
 *                                          any) to the values the deploy will use
 *
 * Exit code 0 when nothing failed; 1 otherwise. Warnings (for example a protocol bump that needs the
 * relay and Vercel deployed together) do not fail the run.
 */
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DEFAULT_SETTINGS } from '@/app/audio/settings';
import { REAL_CRISIS_AS_OF, REAL_CRISIS_FRESH_DAYS } from '@/lib/realCrisis';
import { SIM_CONTENT_HASH } from '@/shared/contentHash';
import { FEED_SCHEMA_VERSION, PROTOCOL_VERSION, SIM_VERSION } from '@/shared/types';
import { PREFLIGHT_CHECKS, releaseFindings, type Finding } from './releaseChecks';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel: string) => readFileSync(path.join(ROOT, rel), 'utf8');

const KNOWN_FLAGS = new Set(['--static', '--skip-build', '--bail', '--production']);
const args = process.argv.slice(2);
for (const a of args) {
  if (!KNOWN_FLAGS.has(a)) {
    console.error(`preflight: unknown option ${a} (known: ${[...KNOWN_FLAGS].join(', ')})`);
    process.exit(2);
  }
}
const staticOnly = args.includes('--static');
const skipBuild = args.includes('--skip-build');
const bail = args.includes('--bail');
const production = args.includes('--production');

const current = {
  protocolVersion: PROTOCOL_VERSION,
  simVersion: SIM_VERSION,
  contentHash: SIM_CONTENT_HASH,
  feedSchemaVersion: FEED_SCHEMA_VERSION,
};
console.log('New World Order Battlefield release preflight');
console.log(
  `  PROTOCOL_VERSION ${current.protocolVersion}, SIM_VERSION ${current.simVersion}, ` +
    `SIM_CONTENT_HASH ${current.contentHash}, FEED_SCHEMA_VERSION ${current.feedSchemaVersion}`,
);
console.log(`  environment: ${production ? 'production (--production)' : 'local (warnings only)'}\n`);

const findings: Finding[] = releaseFindings({
  current,
  masterMutedByDefault: DEFAULT_SETTINGS.master.muted,
  typesSource: read('src/shared/types.ts'),
  scripts: (JSON.parse(read('package.json')) as { scripts: Record<string, string> }).scripts,
  checklist: read('docs/release-checklist.md'),
  realCrisis: { asOf: REAL_CRISIS_AS_OF, freshDays: REAL_CRISIS_FRESH_DAYS, today: new Date().toISOString().slice(0, 10) },
  env: process.env,
  production,
});
const TAG = { fail: 'FAIL', warn: 'WARN', info: 'info' } as const;
console.log('Release rules');
for (const f of findings) console.log(`  [${TAG[f.level]}] ${f.id}: ${f.message}`);
const staticFailed = findings.some((f) => f.level === 'fail');
if (!staticFailed) console.log('  [ ok ] release rules pass');

interface Result {
  check: string;
  code: number | null;
  seconds: number;
}
const results: Result[] = [];
if (!staticOnly) {
  const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
  for (const check of PREFLIGHT_CHECKS) {
    if (check === 'build' && skipBuild) continue;
    console.log(`\n=== npm run ${check} ===`);
    const t0 = Date.now();
    const r = spawnSync(npm, ['run', check], { cwd: ROOT, stdio: 'inherit' });
    const code = r.error ? 1 : r.status;
    results.push({ check, code, seconds: Math.round((Date.now() - t0) / 100) / 10 });
    if (code !== 0 && bail) break;
  }
}

console.log('\nSummary');
console.log(`  release rules            ${staticFailed ? 'FAIL' : 'ok'}`);
for (const r of results) {
  console.log(`  npm run ${r.check.padEnd(17)}${r.code === 0 ? 'ok  ' : `FAIL (exit ${r.code ?? 'signal'})`} ${r.seconds}s`);
}
if (staticOnly) console.log('  npm checks               skipped (--static)');
else if (skipBuild) console.log('  npm run build            skipped (--skip-build)');
const warnings = findings.filter((f) => f.level === 'warn').length;
if (warnings > 0) console.log(`  ${warnings} warning(s) above: read them before deploying.`);
console.log('  Manual steps (smoke tests, content review, deploy order): docs/release-checklist.md');

const failed = staticFailed || results.some((r) => r.code !== 0);
process.exit(failed ? 1 : 0);
