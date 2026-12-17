/**
 * Header consistency (playtest 9), run by `npm run test:relay`: the lobby / invite header (TopBar)
 * sits outside the hub shell, so it is checked against the hub nav's conventions by source:
 * the call-sign chip outside a room, an accessible name that starts with the visible wordmark, and
 * the hub's uplink look (square dot, no round glyph).
 */
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

const read = (f: string) => readFileSync(path.join(__dirname, '../..', f), 'utf8');
const topBar = read('lobby/shell/TopBar.tsx');
const uplink = read('lobby/shell/UplinkStatus.tsx');
const appNav = read('shell/AppNav.tsx');
const cases: [string, boolean][] = [
  ['TopBar shows the call-sign chip outside a room (/join, lobby landing)', /\{!room && <IdentityChip \/>\}/.test(topBar)],
  [
    'TopBar outside a room: call-sign chip, then the labelled sound chip, in DOM order (playtests 10, 12)',
    /\{!room && <IdentityChip \/>\}\s*\{!room && \(\s*<AudioSettingsButton\s+labelClassName="hidden[^"]*min-\[375px\]:inline"\s+mutedLabelClassName="hidden[^"]*min-\[375px\]:inline"\s*\/>\s*\)\}/.test(topBar),
  ],
  // Playtest 12: a CSS order class made Tab reach SOUND OFF before the call sign it sits after.
  ['headers never reorder items with CSS order (Tab must follow the visual order)', ![topBar, appNav].some((s) => /(^|[\s"'`:])order-/.test(s))],
  [
    'hub header: identity before sound on both the desktop bar and the phone strip (playtest 12)',
    (() => {
      const [desk, phone] = appNav.split('md:hidden');
      const before = (s: string, a: string, b: string) => s.includes(a) && s.includes(b) && s.indexOf(a) < s.indexOf(b);
      return phone !== undefined && before(desk, '<IdentityChip', '<AudioSettingsButton') && before(phone, 'href="/profile"', '<AudioSettingsButton');
    })(),
  ],
  ['TopBar wordmark link is named "Frontline Command", not just "HQ"', /aria-label=\{room \? 'Frontline Command[^']*' : 'Frontline Command'\}/.test(topBar)],
  ['lobby uplink uses the hub square dot, not the round glyph', !/[●◌⊘]/.test(uplink) && /h-2 w-2 shrink-0/.test(uplink)],
  ['lobby uplink never dials the relay itself', !/getRelay|keepUplink|connect\(/.test(uplink)],
];
// Polish loop 53: a page with its own title inherited the homepage og:title / og:description, so
// invite links unfurled as the generic site. Every page.tsx with metadata goes through pageMetadata.
const pages: string[] = [];
const walk = (dir: string) => {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const f = path.join(dir, e.name);
    if (e.isDirectory()) walk(f);
    else if (e.name === 'page.tsx') pages.push(f);
  }
};
walk(path.join(__dirname, '../..'));
const own = pages.filter((f) => /export const metadata\b|generateMetadata/.test(readFileSync(f, 'utf8')));
const raw = own.filter((f) => !/export const metadata: Metadata = pageMetadata\(/.test(readFileSync(f, 'utf8')));
cases.push([`pages with their own metadata use pageMetadata (og tags match): ${own.length} pages${raw.length ? `; raw: ${raw.map((f) => path.relative(path.join(__dirname, '../..'), f)).join(', ')}` : ''}`, own.length >= 8 && raw.length === 0]);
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
