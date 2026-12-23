/**
 * Feed schema checks (backlog M5.2, docs/feed-schema.md), run by `npm run test:relay`.
 * Pure: the homepage renders battles and events from a schema 1 relay (before M5.2) and a schema 2
 * relay; malformed items are dropped one by one; a newer schema's extra fields are ignored; a
 * schema 2 message down-converted for a schema 1 subscriber is exactly the original shape.
 */
import {
  encodeFeedMessage,
  feedMessageProblem,
  negotiateFeedSchema,
  parseFeedMessage,
  type FeedServerMsg,
} from '@/shared/feedSchema';
import { FEED_SCHEMA_VERSION, type FeedBattle, type FeedEvent } from '@/shared/types';
import { battleLine, describe, theatreName, who } from '../feedFormat';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

let failures = 0;
let passed = 0;
function check(name: string, body: () => void): void {
  try {
    body();
    passed++;
    console.log(`  ok   ${name}`);
  } catch (err) {
    failures++;
    console.error(`  FAIL ${name}\n       ${err instanceof Error ? err.message : String(err)}`);
  }
}
function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(msg);
}
function eq<T>(actual: T, expected: T, msg: string): void {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a !== e) throw new Error(`${msg}: expected ${e}, got ${a}`);
}

check('polish 58: maps named after a nation read as a theatre on every live surface', () => {
  eq(theatreName('chn'), 'China theatre', 'China map');
  eq(theatreName('usa'), 'United States theatre', 'United States map');
  eq(theatreName('random'), 'Procedural Theatre', 'a name already ending in theatre is kept');
  for (const f of ['HomeLive.tsx', 'Globe.tsx', 'ContinueCard.tsx']) {
    const src = readFileSync(join(__dirname, '..', f), 'utf8');
    assert(!/getMapCatalogEntry\([^)]*\)\.name/.test(src), `${f} shows a bare catalog map name (use theatreName)`);
  }
});

const STATS = { battlesInProgress: 1, openLobbies: 0, commandersInBattle: 3, commandersOnline: 4, structuresRazedToday: 2 };

/** What a relay from before M5.2 sent (schema 1: no stamp, no commanders, no winners). */
const V1_SNAPSHOT = {
  type: 'FEED_SNAPSHOT',
  serverTime: 1_000_000,
  stats: STATS,
  battles: [
    {
      id: 'b1',
      mapId: 'random',
      phase: 'finished',
      players: [
        { name: 'Ava', countryId: 'usa' },
        { name: 'Ben', countryId: 'russia' },
      ],
      maxPlayers: 2,
      startedAt: 900_000,
      finishedAt: 990_000,
      winner: { name: 'Ava', countryId: 'usa' },
    },
  ],
  events: [
    {
      id: 7,
      at: 990_000,
      battleId: 'b1',
      mapId: 'random',
      kind: 'match_won',
      actor: { name: 'Ava', countryId: 'usa' },
      target: null,
    },
  ],
};

/** The same kind of data from a schema 2 relay: nations with commanders, an alliance victory. */
const V2_SNAPSHOT: FeedServerMsg = {
  type: 'FEED_SNAPSHOT',
  schema: 2,
  serverTime: 1_000_000,
  stats: { ...STATS, nations: [{ countryId: 'usa', battlesToday: 1, winsToday: 1, activeCommanders: 2 }] },
  battles: [
    {
      id: 'b2',
      mapId: 'random',
      phase: 'in_game',
      players: [
        { name: 'Ava & Cy', countryId: 'usa', commanders: ['Ava', 'Cy'] },
        { name: 'Easy AI', countryId: 'china', commanders: [] },
      ],
      maxPlayers: 4,
      startedAt: 940_000,
      finishedAt: null,
      winner: null,
      winners: [],
    },
    {
      id: 'b3',
      mapId: 'random',
      phase: 'finished',
      players: [
        { name: 'Dee', countryId: 'united_kingdom', commanders: ['Dee'] },
        { name: 'Ava & Cy', countryId: 'usa', commanders: ['Ava', 'Cy'] },
        { name: 'Ben', countryId: 'russia', commanders: ['Ben'] },
      ],
      maxPlayers: 4,
      startedAt: 900_000,
      finishedAt: 990_000,
      winner: { name: 'Dee', countryId: 'united_kingdom', commanders: ['Dee'] },
      winners: [
        { name: 'Dee', countryId: 'united_kingdom', commanders: ['Dee'] },
        { name: 'Ava & Cy', countryId: 'usa', commanders: ['Ava', 'Cy'] },
      ],
    },
  ],
  events: [
    {
      id: 8,
      at: 990_000,
      battleId: 'b3',
      mapId: 'random',
      kind: 'match_won',
      actor: { name: 'Dee', countryId: 'united_kingdom', commanders: ['Dee'] },
      target: null,
      winners: [
        { name: 'Dee', countryId: 'united_kingdom', commanders: ['Dee'] },
        { name: 'Ava & Cy', countryId: 'usa', commanders: ['Ava', 'Cy'] },
      ],
    },
  ],
};

console.log('feed schema checks');

check('negotiation: absent / junk = 1, newer = ours', () => {
  eq([undefined, null, 'x', 0, -1, 1.5, 1, 2, 7].map(negotiateFeedSchema), [1, 1, 1, 1, 1, 1, 1, 2, FEED_SCHEMA_VERSION], 'versions');
});

check('old battles: a schema 1 snapshot parses and renders (winners = [winner])', () => {
  const msg = parseFeedMessage(V1_SNAPSHOT);
  assert(msg && msg.type === 'FEED_SNAPSHOT', 'parsed');
  eq(msg.schema, undefined, 'schema 1 (no stamp)');
  const b = msg.battles[0];
  eq(b.winners, [{ name: 'Ava', countryId: 'usa' }], 'winners from winner');
  eq(battleLine(b, 1_000_000).detail, 'United States vs Russia · United States won', 'battle line');
  const d = describe(msg.events[0]);
  eq([d.lead, d.rest], ['Ava (United States)', 'won the battle'], 'event line');
  eq(msg.events[0].winners, [{ name: 'Ava', countryId: 'usa' }], 'match_won winners from actor');
});

check('new battles: a schema 2 snapshot renders commanders, AI nations and alliance victories', () => {
  const msg = parseFeedMessage(JSON.parse(JSON.stringify(V2_SNAPSHOT)));
  assert(msg && msg.type === 'FEED_SNAPSHOT', 'parsed');
  eq(msg.schema, 2, 'stamped');
  eq(feedMessageProblem(V2_SNAPSHOT), null, 'strictly valid');
  const [live, done] = msg.battles;
  eq(battleLine(live, 1_000_000), { detail: 'United States vs China · 1:00', badge: 'live', tone: '#F0727A' }, 'live battle');
  eq(battleLine(done, 1_000_000).detail, 'United Kingdom vs United States vs Russia · United Kingdom & United States won', 'alliance win');
  eq(who(live.players[0]), 'Ava & Cy (United States)', 'commanders named');
  eq(who(live.players[1]), 'Easy AI (China)', 'AI nation keeps its name');
  eq(who({ name: 'A & B & C', countryId: 'usa', commanders: ['A', 'B', 'C'] }), 'A, B +1 (United States)', 'long lists shortened');
  const d = describe(msg.events[0]);
  eq([d.lead, d.rest], ['United Kingdom & United States', 'won the battle as allies'], 'alliance event line');
});

check('validation: bad items are dropped one by one, a bad envelope refuses the message', () => {
  const raw = JSON.parse(JSON.stringify(V2_SNAPSHOT));
  raw.battles.push({ id: 'x', mapId: 'random', phase: 'exploded', players: [], maxPlayers: 2, startedAt: null, finishedAt: null, winner: null });
  raw.battles.push({ ...raw.battles[0], players: [{ name: '', countryId: 'usa' }] });
  raw.battles.push({ ...raw.battles[0], players: [{ name: 'x', countryId: 'usa', commanders: 'x' }] });
  raw.events.push({ ...raw.events[0], kind: 'nuked_the_relay' });
  raw.events.push({ ...raw.events[0], id: -1 });
  raw.stats.nations.push({ countryId: 'usa', battlesToday: -3, winsToday: 0, activeCommanders: 0 });
  const msg = parseFeedMessage(raw);
  assert(msg && msg.type === 'FEED_SNAPSHOT', 'still parsed');
  eq([msg.battles.length, msg.events.length, msg.stats.nations?.length], [2, 1, 1], 'only the good items kept');
  assert(feedMessageProblem(raw as FeedServerMsg) !== null, 'the strict check names a problem');
  eq(parseFeedMessage({ ...raw, stats: { ...raw.stats, openLobbies: 'many' } }), null, 'bad stats: refused');
  eq(parseFeedMessage({ ...raw, serverTime: 'now' }), null, 'bad serverTime: refused');
  eq(parseFeedMessage({ type: 'TICK', tick: 1 }), null, 'not a feed message');
  eq(parseFeedMessage('FEED_SNAPSHOT'), null, 'not an object');
});

check('winners inconsistent with winner fall back to [winner] (winner is authoritative)', () => {
  const b: FeedBattle = JSON.parse(JSON.stringify(V2_SNAPSHOT.type === 'FEED_SNAPSHOT' ? V2_SNAPSHOT.battles[1] : null));
  const swapped = { ...b, winners: [b.winners![1], b.winners![0]] };
  const msg = parseFeedMessage({ type: 'FEED_BATTLES', schema: 2, serverTime: 1, stats: STATS, battles: [swapped, { ...b, winner: null }] });
  assert(msg && msg.type === 'FEED_BATTLES', 'parsed');
  eq(msg.battles[0].winners?.map((w) => w.countryId), ['united_kingdom'], 'winners[0] must be winner');
  eq(msg.battles[1].winners, [], 'a draw has no winners');
});

check('a newer schema is still read: unknown fields ignored', () => {
  const ev: FeedEvent & { mood: string } = {
    id: 1,
    at: 5,
    battleId: 'b',
    mapId: 'random',
    kind: 'structure_destroyed',
    actor: { name: 'Ava', countryId: 'usa', commanders: ['Ava'] },
    target: { name: 'Ben', countryId: 'russia', commanders: ['Ben'] },
    structureType: 'power_plant',
    mood: 'grim',
  };
  const msg = parseFeedMessage({ type: 'FEED_EVENT', schema: 9, event: ev, stats: { ...STATS, futureStat: 3 } });
  assert(msg && msg.type === 'FEED_EVENT', 'parsed');
  eq(msg.schema, 9, 'the stamp is kept');
  assert(!('mood' in msg.event) && !('futureStat' in msg.stats), 'unknown fields dropped');
  eq(describe(msg.event).rest, "destroyed Ben (Russia)'s Power Plant", 'renders');
  eq(describe({ ...msg.event, kind: 'structure_captured', structureType: 'refinery' }).rest, 'captured an Ore Refinery', 'article before a vowel');
  eq(describe({ ...msg.event, actor: null }).rest, 'lost a Power Plant', 'article before a consonant');
  eq(describe({ ...msg.event, kind: 'structure_captured', structureType: undefined }).rest, 'captured a structure', 'unknown building');
});

check('down-conversion: a schema 1 subscriber gets exactly the original shape', () => {
  const v1 = encodeFeedMessage(V2_SNAPSHOT, 1);
  assert(v1.type === 'FEED_SNAPSHOT', 'snapshot');
  assert(!('schema' in v1), 'no stamp');
  const json = JSON.stringify(v1);
  assert(!json.includes('"commanders"') && !json.includes('"winners"'), 'no schema 2 fields');
  eq(Object.keys(v1.battles[0]), ['id', 'mapId', 'phase', 'players', 'maxPlayers', 'startedAt', 'finishedAt', 'winner'], 'battle keys');
  eq(v1.battles[1].winner, { name: 'Dee', countryId: 'united_kingdom' }, 'winner kept');
  eq(encodeFeedMessage(V2_SNAPSHOT, 2).schema, 2, 'schema 2 stamped');
  eq(encodeFeedMessage(V2_SNAPSHOT, 99).schema, FEED_SCHEMA_VERSION, 'never above ours');
  // Read back by a current client, the down-converted message still renders.
  const back = parseFeedMessage(JSON.parse(json));
  assert(back && back.type === 'FEED_SNAPSHOT', 'parses');
  eq(battleLine(back.battles[1], 1_000_000).detail, 'United Kingdom vs United States vs Russia · United Kingdom won', 'v1 view of an alliance win');
});

console.log(`feed schema checks: ${passed} passed, ${failures} failed`);
if (failures > 0) process.exit(1);
