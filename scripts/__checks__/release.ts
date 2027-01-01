/**
 * Release preflight check (backlog M5.6), part of `npm run test:relay`.
 *
 * The repo as it stands passes every static release rule; docs/release-checklist.md covers every
 * preflight command and holds a parseable release record that is not ahead of the code; and each rule
 * fires on a broken input (audio not muted, missing SIM history line, watch-mode relay start, a
 * protocol bump, versions going back, production environment mistakes). Starts nothing, no network.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DEFAULT_SETTINGS } from '@/app/audio/settings';
import { SIM_CONTENT_HASH } from '@/shared/contentHash';
import { FEED_SCHEMA_VERSION, PROTOCOL_VERSION, SIM_VERSION } from '@/shared/types';
import {
  PREFLIGHT_CHECKS,
  envFindings,
  parseReleaseRecord,
  releaseFindings,
  type Finding,
  type ReleaseInputs,
} from '../releaseChecks';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (rel: string) => readFileSync(path.join(ROOT, rel), 'utf8');

const current = {
  protocolVersion: PROTOCOL_VERSION,
  simVersion: SIM_VERSION,
  contentHash: SIM_CONTENT_HASH,
  feedSchemaVersion: FEED_SCHEMA_VERSION,
};
const checklist = read('docs/release-checklist.md');
const pkg = JSON.parse(read('package.json')) as { scripts: Record<string, string> };
const base: ReleaseInputs = {
  current,
  masterMutedByDefault: DEFAULT_SETTINGS.master.muted,
  typesSource: read('src/shared/types.ts'),
  scripts: pkg.scripts,
  checklist,
  realCrisis: { asOf: '2027-01-01', freshDays: 30, today: '2027-01-31' },
  env: {},
  production: false,
};
const fails = (fs: Finding[]) => fs.filter((f) => f.level === 'fail');
const ids = (fs: Finding[], level: Finding['level']) => fs.filter((f) => f.level === level).map((f) => f.id);
let passed = 0;
function check(name: string, fn: () => void): void {
  fn();
  passed++;
  console.log(`  ok  ${name}`);
}

console.log('release preflight');

check('the repo passes every static release rule (local environment)', () => {
  assert.deepEqual(fails(releaseFindings(base)), []);
});

check('the checklist lists every preflight npm check and preflight itself', () => {
  for (const c of [...PREFLIGHT_CHECKS, 'preflight']) assert.ok(checklist.includes(`npm run ${c}`), c);
  for (const c of PREFLIGHT_CHECKS) assert.ok(pkg.scripts[c], `package.json script ${c}`);
  assert.ok(pkg.scripts.preflight?.includes('scripts/preflight.ts'));
});

check('the release record parses and is not ahead of the code', () => {
  const r = parseReleaseRecord(checklist);
  assert.ok(r, 'record parses');
  assert.ok(r.protocolVersion <= PROTOCOL_VERSION);
  assert.ok(r.simVersion <= SIM_VERSION);
  assert.ok(r.feedSchemaVersion <= FEED_SCHEMA_VERSION);
  assert.match(r.contentHash, /^[0-9a-f]{8}$/);
});

check('audio that does not start muted fails', () => {
  assert.deepEqual(ids(releaseFindings({ ...base, masterMutedByDefault: false }), 'fail'), ['audio-muted']);
});

check('an old card about the real conflict warns', () => {
  const warned = (today: string) => ids(releaseFindings({ ...base, realCrisis: { ...base.realCrisis, today } }), 'warn').includes('real-crisis-age');
  assert.ok(!warned('2027-01-31'), 'after 30 days it still stands');
  assert.ok(warned('2027-02-01'), 'after 31 it does not');
  assert.ok(warned('2026-12-30'), 'nor with a date still to come');
});

check('a SIM_VERSION without a history line fails', () => {
  const bumped = { ...current, simVersion: SIM_VERSION + 1 };
  assert.ok(ids(releaseFindings({ ...base, current: bumped }), 'fail').includes('sim-history'));
});

check('a missing or watch-mode relay:start fails', () => {
  const { 'relay:start': _omit, ...rest } = pkg.scripts;
  void _omit;
  assert.deepEqual(ids(releaseFindings({ ...base, scripts: rest }), 'fail'), ['relay-start']);
  const watch = { ...pkg.scripts, 'relay:start': 'tsx watch server/index.ts' };
  assert.deepEqual(ids(releaseFindings({ ...base, scripts: watch }), 'fail'), ['relay-start']);
});

check('a checklist without a check command or a record fails', () => {
  const noLint = checklist.split('npm run lint').join('npm run l1nt');
  assert.deepEqual(ids(releaseFindings({ ...base, checklist: noLint }), 'fail'), ['checklist-commands']);
  const noRecord = checklist.replace(/Last release record/g, 'Something else');
  assert.deepEqual(ids(releaseFindings({ ...base, checklist: noRecord }), 'fail'), ['release-record']);
});

check('a protocol or content-hash change asks for a coupled deploy', () => {
  const record = parseReleaseRecord(checklist)!;
  const proto = { ...record, protocolVersion: record.protocolVersion + 1 };
  const fs = releaseFindings({ ...base, current: proto, typesSource: base.typesSource });
  assert.deepEqual(fails(fs).map((f) => f.id), []);
  assert.ok(ids(fs, 'warn').includes('coupled-deploy'));
  const hash = { ...record, contentHash: record.contentHash === '00000000' ? '00000001' : '00000000' };
  assert.ok(ids(releaseFindings({ ...base, current: hash }), 'warn').includes('coupled-deploy'));
  const same = releaseFindings({ ...base, current: record });
  assert.ok(ids(same, 'info').includes('coupled-deploy'));
  assert.ok(!ids(same, 'warn').includes('coupled-deploy'));
});

check('versions lower than the last release fail', () => {
  const record = parseReleaseRecord(checklist)!;
  const older = { ...record, protocolVersion: record.protocolVersion - 1 };
  assert.ok(ids(releaseFindings({ ...base, current: older }), 'fail').includes('release-record'));
});

check('production environment rules', () => {
  const good = { NEXT_PUBLIC_RELAY_URL: 'wss://relay.example.com', NEXT_PUBLIC_SITE_URL: 'https://play.example.com' };
  assert.deepEqual(fails(envFindings(good, true)), []);
  assert.deepEqual(ids(envFindings({}, true), 'fail'), ['env-relay-url']);
  assert.deepEqual(ids(envFindings({}, false), 'fail'), []);
  assert.deepEqual(ids(envFindings({}, false), 'warn'), ['env-relay-url']);
  for (const bad of ['ws://relay.example.com', 'wss://localhost:8080', 'wss://127.0.0.1', 'not a url']) {
    assert.deepEqual(ids(envFindings({ ...good, NEXT_PUBLIC_RELAY_URL: bad }, true), 'fail'), ['env-relay-url'], bad);
  }
  assert.deepEqual(ids(envFindings({ ...good, NEXT_PUBLIC_SITE_URL: 'http://play.example.com' }, true), 'fail'), [
    'env-site-url',
  ]);
  assert.deepEqual(ids(envFindings({ ...good, MIN_PLAYERS: '1' }, true), 'fail'), ['env-min-players']);
  assert.deepEqual(ids(envFindings({ ...good, MIN_PLAYERS: '2' }, true), 'fail'), []);
  assert.deepEqual(ids(envFindings({ ...good, FLY_APP_NAME: 'relay', TRUST_PROXY: '1' }, true), 'warn'), [
    'env-trust-proxy',
  ]);
  const full = releaseFindings({ ...base, env: good, production: true });
  assert.deepEqual(fails(full), []);
});

console.log(`release preflight: ${passed} checks passed`);
