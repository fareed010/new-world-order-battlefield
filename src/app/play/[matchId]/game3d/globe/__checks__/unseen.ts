/** The sharp pictures of the globe take 80 MB on the graphics card: a battle that nobody watches from space keeps the small ones. */

import assert from 'node:assert/strict';
import type { Frame, ModuleContext, Quality } from '../../contract';
import { create } from '../index';

const g = globalThis as unknown as Record<string, unknown>;
let asked: string[] = [];
g.document = { createElement: () => ({ style: {}, dataset: {}, setAttribute: () => {}, getContext: () => null }) };
g.fetch = (url: string) => {
  asked.push(url);
  return new Promise(() => {});
};
g.location = { href: 'http://localhost/play' };
/** The sharp ones are unpacked away from the page: each would hold it for 40 ms. */
let away: string[] = [];
g.Worker = class {
  postMessage(all: readonly { url: string }[]): void {
    away.push(...all.map(({ url }) => new URL(url).pathname));
  }
  terminate(): void {}
};
/** Which pictures of the Earth were asked for since last time. */
function pictures(): 'none' | 'small' | 'sharp' | 'both' {
  const here = asked.map((url) => new URL(url, 'http://localhost').pathname).filter((url) => url.startsWith('/geo/earth/'));
  assert.ok(here.every((url) => url.endsWith('-1k.webp')), 'sharp pictures are unpacked on the page: the first climb stops for them');
  const earth = [...here, ...away];
  asked = [];
  away = [];
  const small = earth.filter((url) => url.endsWith('-1k.webp')).length;
  return earth.length === 0 ? 'none' : small === earth.length ? 'small' : small === 0 ? 'sharp' : 'both';
}

function globe(mapId: string, quality: Quality) {
  const terrain = { heightAt: () => 0, waterLevel: 0 };
  const ctx = { mapId, quality, width: 128, height: 128, terrain, modules: { terrain }, renderer: { domElement: { parentElement: null } } };
  const made = create(ctx as unknown as ModuleContext) as ReturnType<typeof create> & { update(frame: Frame): void };
  /** The frame ends where the globe itself is drawn: what it loads is asked for by then. */
  const look = (globeBlend: number, dt = 0.02) => {
    try {
      made.update({ view: { globeBlend }, dt } as unknown as Frame);
    } catch (e) {
      if (!(e instanceof TypeError)) throw e;
    }
  };
  return look;
}

for (const quality of ['medium', 'high'] as const) {
  const look = globe('gbr', quality);
  assert.equal(pictures(), 'small', `${quality}: before anybody climbs`);
  for (const blend of [0, 0, 1, 1, 0.8, 0.4, 0, 0]) look(blend);
  assert.equal(pictures(), 'none', `${quality}: on the fall to the ground`);
  look(0.01);
  look(0.02);
  assert.equal(pictures(), 'sharp', `${quality}: on the first climb`);
  look(0);
  look(0.5);
  assert.equal(pictures(), 'none', `${quality}: on the second climb`);
}
const above = globe('gbr', 'medium');
above(1);
assert.equal(pictures(), 'small', 'the first moment over the Earth');
for (let t = 0; t < 2.1; t += 0.1) above(1, 0.1);
assert.equal(pictures(), 'sharp', 'a player who stays over the Earth');
const war = globe('gulf', 'medium');
assert.equal(pictures(), 'small', 'World Crisis opens on the globe, but no battle waits for 2.2 MB of sharp pictures');
war(0);
assert.equal(pictures(), 'sharp', 'World Crisis, once all that it waits for is here');
const phone = globe('gbr', 'low');
assert.equal(pictures(), 'small', 'a phone');
phone(1);
assert.equal(pictures(), 'none', 'a phone that climbs');
console.log('unseen: ok');
