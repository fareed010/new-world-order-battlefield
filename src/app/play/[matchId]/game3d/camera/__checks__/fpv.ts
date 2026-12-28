/** A drone's camera (camera/fpv.ts): never in a roof, no jolt on the way over one, the horizon in the upper third, never too wide. */
import assert from 'node:assert/strict';
import { MathUtils } from 'three';
import { BANK, LENS, SKIM, Skim, bankFor, lensFor, tiltFor } from '../fpv';

const FPS = 60;
const SPEED = { plain: (44 * 20) / 256, boost: (60 * 20) / 256 };

/** Houses in the way: x from, x to, height. */
type House = readonly [number, number, number];
function over(houses: readonly House[], speed: number, turnAt?: number): { inside: number; climb: number; jolt: number; end: number } {
  const top = (x: number, z: number) => houses.reduce((h, [a, b, t]) => (x >= a && x <= b && Math.abs(z) < 1.5 ? Math.max(h, t) : h), 0);
  const skim = new Skim();
  let [x, z, nose, was, rate] = [0, turnAt ? 4 : 0, 0, 0, 0];
  const out = { inside: 0, climb: 0, jolt: 0, end: 0 };
  for (let i = 0; i < FPS * 6; i++) {
    const look = turnAt && x > turnAt ? -1.2 : 0;
    nose += MathUtils.clamp(look - nose, -1.96 / FPS, 1.96 / FPS);
    x += (Math.cos(nose) * speed) / FPS;
    z += (Math.sin(nose) * speed) / FPS;
    const y = skim.update(1 / FPS, x, z, nose, look, speed, () => 0, top);
    if (i > 0) {
      const now = (y - was) * FPS;
      out.climb = Math.max(out.climb, Math.abs(now));
      if (i > 1) out.jolt = Math.max(out.jolt, Math.abs(now - rate));
      rate = now;
    }
    was = y;
    if (y < top(x, z) + 0.05) out.inside++;
  }
  out.end = was;
  return out;
}

for (const [name, speed] of Object.entries(SPEED)) {
  for (const high of [0.6, 1.2, 2]) {
    const r = over([[7, 9, high]], speed);
    assert.equal(r.inside, 0, `${name}: ${r.inside} pictures from inside a roof of ${high} tiles`);
    // The trial went up at 9 per second from standing: 16 tiles a second over a house of two tiles.
    assert.ok(r.climb < 2.4 * (high + SKIM.over), `${name}: climbs ${r.climb.toFixed(1)} tiles a second over a roof of ${high}`);
    assert.ok(r.jolt < 0.9, `${name}: a jolt of ${r.jolt.toFixed(2)} tiles a second within a picture, over a roof of ${high}`);
    assert.ok(Math.abs(r.end - SKIM.height) < 0.05, `${name}: does not come down again (${r.end.toFixed(2)})`);
  }
  // Round a corner onto a house, and out of a street onto the next.
  assert.equal(over([[7, 11, 1.5]], speed, 6).inside, 0, `${name}: round a corner into a house`);
  assert.equal(over([[5, 6, 1], [6.5, 8, 2], [9, 10, 0.5]], speed).inside, 0, `${name}: over a row of houses`);
}

for (const [w, h] of [[1440, 900], [844, 390], [390, 844], [768, 1024], [2560, 1080]]) {
  for (const boost of [0, LENS.boost]) {
    const fov = lensFor(w / h, boost);
    const across = MathUtils.radToDeg(2 * Math.atan(Math.tan(MathUtils.degToRad(fov) / 2) * (w / h)));
    assert.ok(fov <= 75 && across <= LENS.across + boost + 0.01, `${w}x${h}: ${across.toFixed()} by ${fov.toFixed()} degrees`);
    // Where the level line stands, as a share of the picture from its top.
    const at = 0.5 - Math.tan(-tiltFor(fov)) / Math.tan(MathUtils.degToRad(fov) / 2) / 2;
    assert.ok(Math.abs(at - 1 / 3) < 0.01, `${w}x${h}: the horizon at ${at.toFixed(2)}`);
  }
}
assert.ok(Math.abs(lensFor(1.6, 0) - 68.6) < 0.5);
assert.ok(bankFor(99) === BANK && bankFor(-99) === -BANK && bankFor(0) === 0);
console.log('camera/fpv: ok');
