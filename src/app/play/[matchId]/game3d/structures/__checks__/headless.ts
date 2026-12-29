/** What the structures module asks of a browser, for checks that make the whole of it: it draws nothing, and the photographs never come. */

// Compiled by check:all, a program has no pictures and needs none of this.
const loaders = require.extensions as NodeJS.RequireExtensions | undefined;
if (loaders) for (const kind of ['.webp', '.jpg']) loaders[kind] = (module, file) => void (module.exports = { src: file });
const drawing = new Proxy({}, { get: (_, name) => (name === 'getImageData' ? (_x: number, _y: number, w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }) : name === 'createRadialGradient' || name === 'createLinearGradient' ? () => ({ addColorStop() {} }) : () => undefined), set: () => true });
Object.assign(globalThis, {
  document: { createElement: () => ({ getContext: () => drawing }) },
  Worker: class {
    postMessage() {}
    terminate() {}
  },
});

export {};
