/** In a battle a bot goes by its nation and a person by his own name; two who would be called the same stay apart. */
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { MapEvent, MapEventNews } from '@/engine';
import { MAP_EVENTS, type MapEventKind } from '@/config/mapEvents';
import { aiDisplayName } from '@/shared/aiNames';
import type { HudSnapshot } from '../controller';
import { superweaponDoes } from '../hudText';
import { mapEventLabel, mapEventLine } from '../mapEventText';
import { nationCalled, whoIs } from '../whoIs';
import SuperweaponTimers from '../../hud/SuperweaponTimers';

let passed = 0;
let failures = 0;
function check(ok: unknown, what: string): void {
  if (ok) passed++;
  else {
    failures++;
    console.error(`FAIL: ${what}`);
  }
}

const players = [
  { id: 'me', name: 'FROSTBITE', countryName: 'United States' },
  { id: 'iran', name: aiDisplayName(1, 'easy'), countryName: 'Iran' },
  { id: 'china1', name: aiDisplayName(2, 'hard'), countryName: 'China' },
  { id: 'china2', name: aiDisplayName(3, 'hard'), countryName: 'China' },
  { id: 'ann', name: 'Ann', countryName: 'Japan' },
  { id: 'max1', name: 'Max', countryName: 'Brazil' },
  { id: 'max2', name: 'Max', countryName: 'Germany' },
];
const is = (id: string, want: string) => check(whoIs(players, id) === want, `${id} is called ${want} (${whoIs(players, id)})`);
is('iran', 'Iran');
is('china1', 'China (Ironside)');
is('china2', 'China (Rampart)');
is('ann', 'Ann');
is('max1', 'Max (Brazil)');
is('max2', 'Max (Germany)');
check(new Set(players.map((p) => whoIs(players, p.id))).size === players.length, 'nobody is called like somebody else');
check(nationCalled(players, 'ann') === 'Japan', 'the nation of a person, where a line is about the nation');

// Every piece of map event news, with a bot and with a person.
const said = (id: string) => whoIs(players, id);
for (const kind of Object.keys(MAP_EVENTS) as MapEventKind[])
  for (const [id, name] of [['iran', 'Iran'], ['ann', 'Ann']]) {
    for (const what of ['taken', 'held', 'over'] as const) {
      const text = mapEventLine({ tick: 0, eventId: 1, kind, what, playerId: id, credits: 0, inPerson: false, x: 0, y: 0 } satisfies MapEventNews, 'me', said)?.text ?? '';
      check(!/\bAI\b|Bastion/.test(text), `${kind} ${what}: no call sign (${text})`);
      if (what !== 'over' || kind === 'satellite') check(text.startsWith(`${name} `), `${kind} ${what}: says ${name} (${text})`);
    }
    // The label on the map counts down; a number in the notice would stand still beside it.
    const call = mapEventLine({ tick: 0, eventId: 1, kind, what: 'announced', playerId: null, credits: 0, inPerson: false, x: 0, y: 0 }, 'me', said)?.text ?? '';
    check(call.startsWith(`${MAP_EVENTS[kind].name} soon`) && !/\d/.test(call), `${kind}: the call to it holds a number that does not count (${call})`);
    const e: MapEvent = { id: 1, kind, x: 0, y: 0, announcedTick: 0, startTick: 0, endTick: 900, overTick: -1, crates: [], route: [], truckIds: [], trucksSent: 0, holderId: id, contested: false, progress: 0 };
    const { detail } = mapEventLabel(e, 10, 'me', said);
    check(!/\bAI\b|Bastion/.test(detail), `${kind}: the label has no call sign (${detail})`);
    if (kind === 'zone') check(detail.startsWith(`pays ${name}`), `the corridor's label says who is paid (${detail})`);
  }

// The timers name the nation, and in the last minute what comes.
const timers = (secondsLeft: number, narrow = false) => {
  const hud = { enemySuperweapons: [{ key: 'a', siteId: 4, name: 'Rally Call', country: 'China', does: superweaponDoes({ kind: 'spawn', radiusTiles: 2 }), secondsLeft, ready: false, holdUntilSeconds: null }] } as unknown as HudSnapshot;
  return renderToStaticMarkup(createElement(SuperweaponTimers, { hud, ctrl: {} as never, touch: false, narrow }));
};
/** What is seen of it: without what only a screen reader says. */
const seen = (html: string) => html.replace(/<span class="sr-only">.*?<\/span>/g, '').replace(/<[^>]*>/g, '');
check(seen(timers(181)).includes('China: Rally Call') && !timers(181).includes('Enemy'), 'a timer says whose it is');
check(!timers(181).includes('>Lands infantry') && timers(50).includes('Lands infantry') && timers(50).includes('Destroy its site'), 'in the last minute it says what comes and what to do');
check(seen(timers(181, true)) === 'China3:01' && timers(181, true).includes(': Rally Call'), `on a phone a timer far off is whose and when, and the weapon for a screen reader (${seen(timers(181, true))})`);
check(seen(timers(50, true)).includes('China: Rally Call') && timers(50, true).includes('Lands infantry'), 'on a phone too the last minute says what comes');

// A battle line that takes the raw name brings the call sign back.
const RAW = /findPlayer\([^)]*\)\?\.name\b/;
check(RAW.test('sim.findPlayer(id)?.name ?? id'), 'the search knows the old way');
const dir = path.join(__dirname, '..');
for (const f of readdirSync(dir).filter((x) => x.endsWith('.ts') && x !== 'whoIs.ts'))
  check(!RAW.test(readFileSync(path.join(dir, f), 'utf8')), `${f} names a player by findPlayer().name: use whoIs() from whoIs.ts`);

console.log(`whoIs: ${passed} passed, ${failures} failed`);
if (failures > 0) process.exit(1);
