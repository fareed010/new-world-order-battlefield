/**
 * Header consistency (playtest 9), run by `npm run test:relay`: the lobby / invite header (TopBar)
 * sits outside the hub shell, so it is checked against the hub nav's conventions by source:
 * the call-sign chip outside a room, an accessible name that starts with the visible wordmark, and
 * the hub's uplink look (square dot, no round glyph).
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';

const read = (f: string) => readFileSync(path.join(__dirname, '../..', f), 'utf8');
const topBar = read('lobby/shell/TopBar.tsx');
const uplink = read('lobby/shell/UplinkStatus.tsx');
const cases: [string, boolean][] = [
  ['TopBar shows the call-sign chip outside a room (/join, lobby landing)', /\{!room && <IdentityChip \/>\}/.test(topBar)],
  [
    'TopBar outside a room: labelled sound chip before the call-sign chip, as in the hub header (playtest 10)',
    /\{!room && \(\s*<div className="flex md:order-1">\s*<AudioSettingsButton\s+labelClassName="hidden[^"]*min-\[375px\]:inline"\s+mutedLabelClassName="hidden[^"]*min-\[375px\]:inline"\s*\/>\s*<\/div>\s*\)\}\s*\{!room && <IdentityChip \/>\}/.test(topBar),
  ],
  ['TopBar wordmark link is named "Frontline Command", not just "HQ"', /aria-label=\{room \? 'Frontline Command[^']*' : 'Frontline Command'\}/.test(topBar)],
  ['lobby uplink uses the hub square dot, not the round glyph', !/[●◌⊘]/.test(uplink) && /h-2 w-2 shrink-0/.test(uplink)],
  ['lobby uplink never dials the relay itself', !/getRelay|keepUplink|connect\(/.test(uplink)],
];
let failures = 0;
for (const [name, ok] of cases) {
  if (ok) console.log(`  ok   ${name}`);
  else {
    failures++;
    console.error(`  FAIL ${name}`);
  }
}
console.log(`headers: ${cases.length - failures} passed, ${failures} failed`);
if (failures > 0) process.exit(1);
