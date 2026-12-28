/**
 * The kits that buildings are put together from are far bigger than the geometry made of them, and nothing may keep them once it
 * is made: 120 MB of them stayed in every menu and every battle. Only the roofs, towers and superweapons that nations share keep
 * their fullest kit, as a nation's height map is made when its first building is seen.
 */

import assert from 'node:assert/strict';
import { setFlagsFromString } from 'node:v8';
import { runInNewContext } from 'node:vm';
import type { ModuleContext } from '../../contract';
import { Kit } from '../kit';
import { LANDMARKS, ROOFS } from '../modelsNation';
import { MECHANISMS } from '../silo';

/** Kits that may stay. */
const SHARED = Object.keys(ROOFS).length + Object.keys(LANDMARKS).length + Object.keys(MECHANISMS).length;

// Compiled by check:all, this program has no pictures and needs none of this.
const loaders = require.extensions as NodeJS.RequireExtensions | undefined;
if (loaders) for (const kind of ['.webp', '.jpg']) loaders[kind] = (module, file) => void (module.exports = { src: file });
const drawing = new Proxy({}, { get: (_, name) => (name === 'getImageData' ? (_x: number, _y: number, w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }) : name === 'createRadialGradient' || name === 'createLinearGradient' ? () => ({ addColorStop() {} }) : () => undefined), set: () => true });
Object.assign(globalThis, {
  document: { createElement: () => ({ getContext: () => drawing }) },
  // The photographs are not what this is about: they never come.
  Worker: class {
    postMessage() {}
    terminate() {}
  },
});

/** The numbers of every kit that became geometry, and whether anything still holds them. */
const made: WeakRef<readonly number[]>[] = [];
const { geometry } = Kit;
Kit.geometry = (buffers) => {
  if (buffers.position.length) made.push(new WeakRef(buffers.position));
  return geometry(buffers);
};

async function main() {
  const { create } = await import('../index');
  const ctx = { quality: 'high', width: 32, height: 32, env: {}, terrain: {}, modules: {} } as unknown as ModuleContext;
  const structures = await create(ctx);
  setFlagsFromString('--expose-gc');
  const collect = runInNewContext('gc') as () => void;
  // What a WeakRef pointed to in this turn of the loop stays until the next.
  await new Promise((r) => setTimeout(r, 20));
  collect();
  const kept = made.filter((m) => m.deref());
  assert(made.length > SHARED * 3, `${made.length} kits became geometry: this proves nothing`);
  assert(kept.length <= SHARED, `${kept.length} of ${made.length} kits are kept after their geometry was made; ${SHARED} are needed later. A closure that outlives the constructor keeps all of its variables`);
  assert(structures.heightOf('refinery') > 0);
  console.log(`kits: ok, ${kept.length} of ${made.length} kept`);
  // The pauses of offthread.ts keep a line open.
  process.exit(0);
}
void main();
