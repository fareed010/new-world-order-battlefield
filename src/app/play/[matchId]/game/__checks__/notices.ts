/** However much happens at once, the command view of a wide window shows one notice: the most urgent. */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { GameController, HudSnapshot } from '../controller';
import { NOTICE_ORDER, topNotice, type NoticeKind } from '../notices';
import NoticeSlot from '../../hud/NoticeSlot';

let passed = 0;
let failures = 0;
function check(ok: unknown, what: string): void {
  if (ok) passed++;
  else {
    failures++;
    console.error(`FAIL: ${what}`);
  }
}

check(topNotice([]) === null, 'nothing to say: no notice');
for (const [i, kind] of NOTICE_ORDER.entries()) {
  const rest = NOTICE_ORDER.slice(i).map((k) => ({ kind: k }));
  check(topNotice([...rest].reverse())?.kind === kind, `${kind} comes before everything less urgent, in whatever order they arrive`);
}
const twins = [{ kind: 'warn' as const, n: 1 }, { kind: 'warn' as const, n: 2 }];
check(topNotice(twins)?.n === 1, 'of two equal notices the first given stands');

const TEXT: Record<NoticeKind, string> = {
  answer: 'Airstrike is not ready yet',
  last_stand: 'Your base is gone',
  danger: 'Base under attack',
  break: 'Iran is leaving your alliance',
  aim: 'Sell mode',
  warn: 'Units under attack',
  nation: 'Russia: base destroyed',
  lesson: 'Click a unit',
  info: '4 units ready',
  offer: 'Drive the Light Tank yourself',
};
/** The slot with everything from `from` on happening at once. */
const slot = (from: number): string => {
  const on = (k: NoticeKind) => NOTICE_ORDER.indexOf(k) >= from;
  const player = { name: '', relation: 'enemy', abandonedInS: null, leavingInS: null, defeated: false };
  const alert = (id: number, k: 'danger' | 'warn' | 'info') => (on(k) ? [{ id, text: TEXT[k], tone: k, placed: k !== 'info' }] : []);
  const hud = {
    roleHint: on('answer') ? TEXT.answer : null,
    cursorMode: on('aim') ? 'sell' : 'normal',
    powers: [],
    diplomacy: null,
    alerts: [...alert(3, 'info'), ...alert(2, 'warn'), ...alert(1, 'danger')],
    players: [
      { ...player, id: 'r', countryName: 'Russia' },
      { ...player, id: 'i', countryName: 'Iran', ...(on('break') ? { relation: 'leaving', leavingInS: 12 } : {}) },
    ],
    remnants: [...(on('nation') ? [{ id: 'r', self: false, units: 3, surrenderInS: 41, hasMcv: false }] : []), ...(on('last_stand') ? [{ id: 'me', self: true, units: 3, surrenderInS: 41, hasMcv: false }] : [])],
  } as unknown as HudSnapshot;
  return renderToStaticMarkup(
    createElement(NoticeSlot, { hud, ctrl: {} as GameController, touch: false, aimWarning: null, lesson: on('lesson') ? TEXT.lesson : null, offer: on('offer') ? TEXT.offer.slice(10, -9) : null, place: '', onDone: () => undefined }),
  );
};
for (const [i, kind] of NOTICE_ORDER.entries()) {
  const html = slot(i);
  const shown = NOTICE_ORDER.filter((k) => html.includes(TEXT[k]));
  check(shown.length === 1 && shown[0] === kind, `with ${NOTICE_ORDER.length - i} things to say the slot says only ${kind} (it says ${shown.join(', ') || 'nothing'})`);
}

const wide = readFileSync(path.join(process.cwd(), 'src/app/play/[matchId]/hud/WideHud.tsx'), 'utf8');
check(!/import .*(AlertSlot|FirstRide)/.test(wide), 'WideHud shows no notice of its own: give it to hud/NoticeSlot.tsx, with a place in NOTICE_ORDER');

console.log(`notices: ${passed} passed, ${failures} failed`);
if (failures > 0) process.exit(1);
