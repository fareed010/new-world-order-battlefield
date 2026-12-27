/** What Google Analytics is told: the kind of screen, never a code; and nothing at all without an ID. */
import assert from 'node:assert/strict';
import { GA_ID, referrerOf, screenOf } from '../usageStats';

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
console.log('usage stats: ok');
