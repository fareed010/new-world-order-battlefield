/** What Google Analytics is told: the kind of screen, never a code; and nothing at all without an ID. */
import assert from 'node:assert/strict';
import { GA_ID, referrerOf, screenOf, sendScreen } from '../usageStats';

assert.equal(GA_ID, null, 'no ID, no analytics: a copy of this repository sends nothing');
assert.equal(screenOf('/'), '/');
assert.equal(screenOf('/settings'), '/settings');
assert.equal(screenOf('/join/ABCD'), '/join');
assert.equal(screenOf('/play/ABCD'), '/play/online');
assert.equal(screenOf('/play/skirmish-3k26ie'), '/play/skirmish');
assert.equal(screenOf('/play'), '/play');
assert.equal(screenOf('/ABCD'), '/other');
const HOME = 'https://game.example';
assert.equal(referrerOf('https://forum.example/thread/12?user=me', HOME), 'https://forum.example');
assert.equal(referrerOf(`${HOME}/join/ABCD`, HOME), '');
assert.equal(referrerOf('', HOME), '');

// Google's script reads the real address unless it was told another one before `js` (seen with the real script, 28 December 2026).
const page = { location: { origin: HOME, pathname: '/join/ABCD' } } as Record<string, unknown> & { dataLayer?: ArrayLike<unknown>[] };
Object.assign(globalThis, { window: page, document: { referrer: `${HOME}/join/ABCD`, title: 'Room ABCD', createElement: () => ({}), head: { append: () => {} } } });
sendScreen('/join/ABCD', 'G-TEST');
const first = page.dataLayer!.map((a) => Array.from(a));
const order = first.map(([name]) => name);
assert.ok(order.indexOf('set') >= 0 && order.indexOf('set') < order.indexOf('js'), `"set" must come before "js": ${order.join(', ')}`);
assert.ok(!order.includes('event'), 'the script counts the first screen itself');
sendScreen('/play/ABCD', 'G-TEST');
const sent = page.dataLayer!.map((a) => Array.from(a));
assert.deepEqual(sent.slice(first.length).map(([name]) => name), ['set', 'event']);
assert.ok(!JSON.stringify(sent).includes('ABCD'), 'no code in anything Google gets');
console.log('usage stats: ok');
