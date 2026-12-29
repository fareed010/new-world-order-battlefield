/** How long a toast stays (toastStore.ts): while the pointer or the focus is on it, it does not go. Time is counted by hand. */
import assert from 'node:assert/strict';
import { mock } from 'node:test';
import { TOAST_MS, dismissAllToasts, dismissToast, holdToast, showToast, toastStore } from '../toastStore';

mock.timers.enable({ apis: ['setTimeout'] });
Object.assign(globalThis, { window: globalThis });
const shown = () => toastStore.getSnapshot().map((t) => t.title);
const actions = [{ label: 'Undo', onClick: () => {} }];

showToast({ title: 'plain', tone: 'info' });
mock.timers.tick(TOAST_MS);
assert.deepEqual(shown(), [], 'a toast nobody touches goes by itself');

const id = showToast({ title: 'removed', tone: 'info', actions });
mock.timers.tick(7000);
holdToast(id, true);
mock.timers.tick(60_000);
assert.deepEqual(shown(), ['removed'], 'it does not go from under the focus');
holdToast(id, false);
mock.timers.tick(7000);
assert.deepEqual(shown(), ['removed'], 'afterwards it has its whole time again');
mock.timers.tick(1000);
assert.deepEqual(shown(), [], 'and then goes');

const offer = showToast({ title: 'offer', tone: 'info', actions, durationMs: 5000, endsAt: 5000 });
holdToast(offer, true);
mock.timers.tick(5000);
assert.deepEqual(shown(), [], 'an offer goes at its deadline, held or not');

const asked = showToast({ title: 'question', tone: 'info', actions, durationMs: 0 });
holdToast(asked, true);
holdToast(asked, false);
mock.timers.tick(600_000);
assert.deepEqual(shown(), ['question'], 'a question waits for its answer');
dismissToast(asked);
holdToast(asked, false);
dismissAllToasts();
console.log('toasts: ok');
