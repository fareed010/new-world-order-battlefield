/**
 * isChunkError (playtest 5), run by `npm run test:relay`: webpack and Turbopack chunk failures and
 * failed dynamic imports count as chunk errors (Reload copy, no useless Try again); render errors do not.
 */
import { isChunkError } from '../chunkError';

const named = (name: string, message: string) => Object.assign(new Error(message), { name });
const cases: [unknown, boolean][] = [
  [named('ChunkLoadError', 'Loading chunk 42 failed.'), true],
  [new Error('Loading chunk 7 failed. (error: https://x/_next/static/chunks/7.js)'), true],
  [new Error('Loading CSS chunk 3 failed.'), true],
  [new Error('Failed to load chunk /_next/static/chunks/src_app_abc123._.js from module 1234'), true],
  [new TypeError('Failed to fetch dynamically imported module: https://x/_next/static/chunks/a.js'), true],
  [new TypeError('Importing a module script failed.'), true],
  [new TypeError("Cannot read properties of undefined (reading 'map')"), false],
  [new Error('Something went wrong'), false],
  ['Loading chunk 1 failed', false],
  [null, false],
];
let failures = 0;
for (const [err, want] of cases) {
  if (isChunkError(err) !== want) {
    failures++;
    console.error(`  FAIL isChunkError(${err instanceof Error ? `${err.name}: ${err.message}` : String(err)}) !== ${want}`);
  }
}
console.log(`chunkError: ${cases.length - failures} passed, ${failures} failed`);
if (failures > 0) process.exit(1);
