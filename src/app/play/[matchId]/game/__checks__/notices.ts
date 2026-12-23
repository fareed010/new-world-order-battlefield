/** However much happens at once, the command view of a wide window and a ridden unit show one notice: the most urgent. */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { GameController, HudSnapshot } from '../controller';
import { placeNames } from '../compassNames';
import { KeyLessons } from '../keyLessons';
import type { CompassMark } from '../viewControl';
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
  help: 'Take over the Light Tank: under fire',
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
    view: { kind: 'third', pad: false, ownAlert: 9, trouble: on('help') ? { name: 'Light Tank', hull: 0.5, tiles: 7 } : null },
    roleHint: on('answer') ? TEXT.answer : null,
    cursorMode: on('aim') ? 'sell' : 'normal',
    powers: [],
    diplomacy: null,
    alerts: [{ id: 9, text: 'The ridden unit is under attack', tone: 'danger', placed: true }, ...alert(3, 'info'), ...alert(2, 'warn'), ...alert(1, 'danger')],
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

const ride = readFileSync(path.join(process.cwd(), 'src/app/play/[matchId]/hud/RideHud.tsx'), 'utf8');
check(!/AlertSlot|FirstRide|TroubleCall|roleHint/.test(ride), 'RideHud shows no notice of its own: give it to hud/NoticeSlot.tsx, with a place in NOTICE_ORDER');

// Names under the compass of a ridden unit: all round, in a wide window and on a phone, none touches another.
const names: CompassMark[] = [['BASE', null, 1], ['ENEMY', 41, 3], ['ENEMY HQ', 58, 4], ['UNDER ATTACK', 112, 5], ['SUPPLY DROP', 33, 2]].map(([label, tiles, weight]) => ({ label: label as string, tiles: tiles as number | null, weight: weight as number, bearing: 0, color: '' }));
const measure = (s: string) => s.length * 6.7;
let clash = '';
let lost = '';
for (const [width, rows] of [[420, 2], [147, 1]])
  for (let spread = 0; spread < 180; spread += 7)
    for (let heading = 0; heading < 360; heading += 5) {
      const placed = placeNames(names.map((m, i) => ({ ...m, bearing: (350 + i * spread) % 360 })), heading, 8, width, rows, measure);
      for (const a of placed) {
        if (a.left < 8 || a.right > 8 + width + 0.01) clash ||= `${a.text} leaves the strip at ${heading}`;
        for (const b of placed) if (a !== b && a.row === b.row && a.left < b.right + 8 && b.left < a.right + 8) clash ||= `${a.text} touches ${b.text} at ${heading}, ${spread} apart`;
      }
      if (placed[0]?.mark.label !== 'UNDER ATTACK') lost ||= `heading ${heading}, ${width} px`;
    }
check(!clash, `compass names: ${clash}`);
check(!lost, `the compass leaves out the attack at ${lost}`);

// Key hints of a ridden unit: gone for good once used, on a gamepad apart from the keys.
const lessons = new KeyLessons();
check(lessons.shown('view', false, 0) === 1, 'a key never used is named');
lessons.used('view', false, 1000);
check(lessons.shown('view', false, 1000) === 1, 'one use is not knowing it');
lessons.used('view', false, 2000);
check(lessons.shown('view', false, 2500) > 0 && lessons.shown('view', false, 2500) < 1 && lessons.shown('view', false, 9000) === 0, 'a learned key does not fade away');
check(lessons.shown('view', true, 9000) === 1, "a gamepad's button counts as learned with the key");

console.log(`notices: ${passed} passed, ${failures} failed`);
if (failures > 0) process.exit(1);
