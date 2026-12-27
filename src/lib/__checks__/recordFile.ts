/** The record as a file (lib/recordFile.ts): what is saved comes back whole, and a file that is no record, or a spoilt one, changes nothing. */
import assert from 'node:assert/strict';

const kept = new Map<string, string>();
const localStorage = { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v), removeItem: (k: string) => void kept.delete(k) };
Object.assign(globalThis, { window: { localStorage, addEventListener: () => {} }, localStorage });

async function main() {
  const { RECORD_MAX_BYTES, readRecord, recordSummary, recordText, replaceRecord } = await import('../recordFile');
  const { saveProfile } = await import('../profile');
  const { record } = await import('../history');
  const { pin } = await import('../contacts');
  const { campaignProgress, withWin } = await import('../campaign');
  const { CAMPAIGN } = await import('@/config/campaign');
  const { countBattle } = await import('../career');

  saveProfile({ callSign: 'EAGLE-11', favouriteNation: 'usa', prefs: { reducedMotion: 'on' } });
  const entry = { id: 'skirmish-1', at: 1_700_000_000_000, mode: 'skirmish', mapId: 'usa', countryId: 'usa', result: 'win', durationS: 600, opponents: [{ name: 'AI', countryId: 'chn', ai: true, difficulty: 'easy' }], squad: [] } as unknown as Parameters<typeof record>[0];
  assert.ok(record(entry) || record({ ...entry, opponents: [] }));
  countBattle(entry, { units: { tank: { name: 'Tank', category: 'vehicle', kills: 4, driven: 2 } }, tiles: 30, longShot: 2, upset: 0 }, { structuresBuilt: 1, structuresLost: 0 });
  pin('WOLF-22');
  campaignProgress.update((p) => withWin(p, CAMPAIGN[0].id, 500, 'medium'));

  const saved = recordText();
  const back = readRecord(saved);
  assert.ok(back, 'a saved record can be read');
  assert.equal(recordSummary(back), 'EAGLE-11: 1 battle, 2 medals, 1 campaign operation won');
  // Another browser: empty until the file is taken in.
  const whole = JSON.parse(saved) as Record<string, unknown>;
  replaceRecord({ ...back, history: [], contacts: { recent: [], pinned: [] }, campaign: {} });
  assert.notEqual(recordText(), saved);
  replaceRecord(back);
  assert.equal(recordText(), saved, 'and comes back whole');
  assert.equal(kept.get('rts.commanderName'), 'EAGLE-11');

  // Files of the version before: a part that was never used is null.
  assert.ok(readRecord(JSON.stringify({ ...whole, 'rts.contacts.v1': null, 'rts.campaign.v1': null })), 'an older backup');

  const spoilt = (key: string, value: unknown) => JSON.stringify({ ...whole, [key]: value });
  const without = (key: string) => JSON.stringify(Object.fromEntries(Object.entries(whole).filter(([k]) => k !== key)));
  const junk: unknown[] = ['x', 7, true, [], [[]], { v: 2 }];
  const refused = [
    '', 'null', '[]', '{}', '"text"', '{"rts.profile.v1":', '\u0000\u0001', '['.repeat(100_000), `{"a":"${'x'.repeat(RECORD_MAX_BYTES)}"}`,
    ...Object.keys(whole).map(without),
    ...Object.keys(whole).flatMap((k) => junk.filter((j) => !(k === 'rts.history.v1' && Array.isArray(j) && j.length === 0) && !(k !== 'rts.profile.v1' && k !== 'rts.history.v1' && !Array.isArray(j) && typeof j === 'object')).map((j) => spoilt(k, j))),
    spoilt('rts.profile.v1', null),
    spoilt('rts.history.v1', [{ id: 'a' }, 5, null]),
  ];
  for (const text of refused) assert.equal(readRecord(text), null, `not a record: ${text.slice(0, 80)}`);

  // Junk in single fields of a file that is a record: it is dropped or made harmless, and the pages can show the rest.
  const nasty: unknown[] = [null, -1, 1e300, 'x'.repeat(5000), '<img src=x onerror=alert(1)>', {}, [], { toString: 1 }, true];
  const fields = (v: unknown, path: (string | number)[] = []): (string | number)[][] =>
    typeof v === 'object' && v !== null ? Object.entries(v).flatMap(([k, x]) => [[...path, k], ...fields(x, [...path, k])]) : [];
  let tried = 0;
  for (const path of fields(whole))
    for (const bad of nasty) {
      const copy = structuredClone(whole);
      let at = copy as Record<string | number, unknown>;
      for (const k of path.slice(0, -1)) at = at[k] as typeof at;
      at[path.at(-1)!] = bad;
      const read = readRecord(JSON.stringify(copy));
      tried++;
      if (!read) continue;
      const again = JSON.stringify(read);
      assert.ok(!again.includes('x'.repeat(65)), `${path.join('.')}: a long text gets in`);
      assert.ok(!/1e\+?300|(?<!"seed"):-1\b/.test(again), `${path.join('.')} = ${JSON.stringify(bad)?.slice(0, 20)}: gets in`);
      recordSummary(read);
    }
  // The same battle or contact many times stands there once.
  const h = whole['rts.history.v1'] as unknown[];
  assert.equal(readRecord(spoilt('rts.history.v1', Array(400).fill(h[0])))?.history.length, 1);
  assert.equal(readRecord(spoilt('rts.contacts.v1', { recent: [], pinned: Array(400).fill({ name: 'WOLF-22', pinnedAt: 1 }) }))?.contacts.pinned.length, 1);
  assert.equal(recordText(), saved, 'reading a file changes nothing');
  console.log(`record file: ok, ${refused.length} files refused, ${tried} spoilt fields`);
}
void main().catch((e) => {
  console.error(e);
  process.exit(1);
});
