/** How long a loading battle waits: as long as anything arrives, and not for ever for what never comes. And what it says meanwhile. */
import assert from 'node:assert/strict';
import { Arrivals, loadingWords, whileArriving } from '../arrivals';

/** Frames of 16 ms for this long; `every`: something arrives that often. Returns the longest silence. */
function wait(a: Arrivals, fromMs: number, forMs: number, every = Infinity): number {
  let [most, next] = [0, fromMs + every];
  for (let t = fromMs; t <= fromMs + forMs; t += 16) {
    if (t >= next) {
      a.came(1 << 20);
      next += every;
    }
    a.watch(t);
    most = Math.max(most, a.quietMs);
  }
  return most;
}

const slow = new Arrivals();
assert.ok(wait(slow, 0, 120_000, 9000) < 9100, 'two minutes of loading are no silence while a file comes every nine seconds');
assert.ok(slow.waitedMs > 119_000, 'the whole wait is counted as well');
assert.ok(wait(slow, 120_000, 46_000) > 45_000, 'a file that never comes ends the wait');

const asleep = new Arrivals();
asleep.watch(0);
asleep.watch(3_600_000);
assert.ok(asleep.quietMs <= 1000, 'an hour in a hidden tab is not an hour without a file');

assert.equal(loadingWords({ bytes: 0, quietMs: 0 }, 3000), null, 'a quick start says nothing more');
assert.match(loadingWords({ bytes: 1.5 * 2 ** 20, quietMs: 0 }, 9000)!, /^Loading .*1\.5 MB/);
assert.match(loadingWords({ bytes: 0, quietMs: 12_000 }, 20_000)!, /^Waiting for your connection$/);
void (async () => {
  assert.equal(await whileArriving(Promise.resolve(7), 40), 7, 'what comes is handed on');
  await assert.rejects(whileArriving(new Promise(() => {}), 40), /stopped arriving/, 'code that never comes fails, so that the battle is drawn in 2D');
  console.log('arrivals: ok, the loading screen waits while anything arrives');
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
