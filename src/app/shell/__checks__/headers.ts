/**
 * Header consistency (playtest 9), run by `npm run test:relay`: the lobby / invite header (TopBar)
 * sits outside the menus' layout, so it is checked against their conventions by source:
 * the call-sign chip outside a room, an accessible name that starts with the visible title, and
 * the menus' uplink look (square dot, no round glyph). The menu pages themselves share one in-game frame
 * (shell/Screen.tsx): none brings a title or a website's bar of links of its own.
 */
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

const read = (f: string) => readFileSync(path.join(__dirname, '../..', f), 'utf8');
const topBar = read('lobby/shell/TopBar.tsx');
const uplink = read('lobby/shell/UplinkStatus.tsx');
const chrome = read('menu/chrome.tsx');
const cases: [string, boolean][] = [
  ['TopBar shows the call-sign chip outside a room (/join, lobby landing)', /\{!room && <IdentityChip \/>\}/.test(topBar)],
  [
    'TopBar outside a room: call-sign chip, then the labelled sound chip, in DOM order (playtests 10, 12)',
    /\{!room && <IdentityChip \/>\}\s*\{!room && \(\s*<AudioSettingsButton\s+labelClassName="hidden[^"]*min-\[375px\]:inline"\s+mutedLabelClassName="hidden[^"]*min-\[375px\]:inline"\s*\/>\s*\)\}/.test(topBar),
  ],
  // Playtest 12: a CSS order class made Tab reach SOUND OFF before the call sign it sits after.
  ['headers never reorder items with CSS order (Tab must follow the visual order)', ![topBar, chrome].some((s) => /(^|[\s"'`:])order-/.test(s))],
  ['TopBar: its way back is named after what it shows, "Room"', /aria-label=\{room \? 'Room: back to the main menu[^']*' : 'Room: back to the main menu'\}/.test(topBar)],
  ['TopBar: Esc asks before it leaves a room', /if \(room\) setHq\(true\);\s*else router\.push\('\/'\);/.test(topBar)],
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
const hub = pages.filter((f) => f.includes(`${path.sep}(hub)${path.sep}`)).map((f) => ({ name: path.basename(path.dirname(f)), source: readFileSync(f, 'utf8') })).filter((p) => p.name !== '(hub)');
const unframed = hub.filter((p) => !/<Screen\s+title="/.test(p.source)).map((p) => p.name);
cases.push([`every menu page stands in the game's frame, <Screen title>: ${hub.length} pages${unframed.length ? `; without it: ${unframed.join(', ')}` : ''}`, hub.length >= 5 && unframed.length === 0]);
const ownTitle = ['profile/ProfileClient.tsx', 'settings/SettingsClient.tsx', 'matches/MatchesClient.tsx', 'playhub/PlayHub.tsx', '(hub)/skirmish/SkirmishClient.tsx'].filter((f) => /<h1/.test(read(f)));
cases.push([`no menu page draws a second h1${ownTitle.length ? `: ${ownTitle.join(', ')}` : ''}`, ownTitle.length === 0]);
cases.push(['no website navigation bar in the menus: the hub layout holds the scene and the page', !/<(nav|header|footer|AppNav|TabBar)\b/.test(read('(hub)/layout.tsx')) && /<Backdrop \/>/.test(read('(hub)/layout.tsx'))]);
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
