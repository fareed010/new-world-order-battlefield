/** The menu has the battle's page ready, and with it whatever that page preloads: 100 KB for lettering no menu shows. */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const source = readFileSync(new URL('../font.ts', import.meta.url), 'utf8');
assert.match(source, /preload: false/, 'the menu loads the lettering of the battle: give the font preload: false');
console.log('figure font: ok');
