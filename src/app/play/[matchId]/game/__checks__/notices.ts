/** However much happens at once, the command view of a wide window and a ridden unit show one notice: the most urgent. */
import type { Box } from '../../game3d/hudBoxes';
import { mapWord, meets, roomFor, signAt } from '../keepOut';
import type { Camera } from '../iso';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { GameController, HudSnapshot } from '../controller';
import { compassPlace, markAt, placeNames, yields } from '../compassNames';
import { driveBoxes } from '../driveHud';
import { DIM, HOSTILE, INK, PLATE, READY, WARN } from '../hudInk';
import { RELATION_MARKS } from '../relations';
import { paper, widthOf } from './lettering';
import { KeyLessons } from '../keyLessons';
import type { CompassMark } from '../viewControl';
import { NOTICE_ORDER, topNotice, type NoticeKind } from '../notices';
import NoticeSlot from '../../hud/NoticeSlot';
import AlertSlot from '../../hud/AlertSlot';
import { UnitMarks, type MarkEyes } from '../unitMarks';
import { Simulation } from '@/engine';
import type { MatchConfig } from '@/shared/types';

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
  last_stand: 'Your base is lost',
  help: 'Light Tank under fire: take over',
  danger: 'Base under attack',
  break: 'Iran is leaving your alliance',
  // On a unit only a building that waits has a word: a press there fires.
  aim: 'Your building waits',
  warn: 'Units under attack',
  nation: 'Russia: base destroyed',
  lesson: 'Click a unit',
  info: '4 units ready',
  offer: 'Drive the Light Tank',
};
/** The slot with everything from `from` on happening at once. */
const slot = (from: number): string => {
  const on = (k: NoticeKind) => NOTICE_ORDER.indexOf(k) >= from;
  const player = { name: '', relation: 'enemy', abandonedInS: null, leavingInS: null, defeated: false };
  const alert = (id: number, k: 'danger' | 'warn' | 'info') => (on(k) ? [{ id, text: TEXT[k], tone: k, placed: k !== 'info' }] : []);
  const hud = {
    view: { kind: 'third', pad: false, ownAlert: 9, trouble: on('help') ? { name: 'Light Tank', short: 'Light Tank', hull: 0.5, tiles: 7 } : null },
    roleHint: on('answer') ? TEXT.answer : null,
    placing: on('aim'),
    cursorMode: 'sell',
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
    createElement(NoticeSlot, { hud, ctrl: {} as GameController, touch: false, aimWarning: null, lesson: on('lesson') ? TEXT.lesson : null, offer: on('offer') ? TEXT.offer : null, place: '', onDone: () => undefined }),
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

// Names under the compass of a ridden unit: all round, in a wide window and on a phone, none touches another, each stands
// under its own mark, and no mark of another place is left over it.
const names: CompassMark[] = [['BASE', null, 1], ['ENEMY', 41, 3], ['ENEMY HQ', 58, 4], ['UNDER ATTACK', 112, 5], ['SUPPLY DROP', 33, 2]].map(([label, tiles, weight]) => ({ label: label as string, tiles: tiles as number | null, weight: weight as number, bearing: 0, color: '' }));
const measure = (s: string) => widthOf(s, '700 17px');
let clash = '';
let lost = '';
let astray = '';
for (const width of [420, 180, 144, 360, 390])
  for (let spread = 0; spread < 180; spread += 7)
    for (let heading = 0; heading < 360; heading += 5) {
      const marks = names.map((m, i) => ({ ...m, bearing: (350 + i * spread) % 360 }));
      const placed = placeNames(marks, heading, 8, width, measure);
      const at = `at ${heading}, ${spread} apart, ${width} px`;
      for (const a of placed) {
        if (a.left < 8 || a.right > 8 + width + 0.01) clash ||= `${a.text} leaves the strip at ${heading}`;
        for (const b of placed) if (a !== b && a.left < b.right + 8 && b.left < a.right + 8) clash ||= `${a.text} touches ${b.text} ${at}`;
        const own = markAt(a.mark.bearing, heading, 8, width);
        if (!a.side && (own === null || own < a.left - 0.01 || own > a.right + 0.01)) astray ||= `${a.text} does not stand under its mark ${at}`;
        for (const m of marks) {
          const x = markAt(m.bearing, heading, 8, width);
          if (m !== a.mark && x !== null && x > a.left && x < a.right && !yields(m, x, placed)) astray ||= `${a.text} stands under the mark of ${m.label} ${at}`;
        }
      }
      if (placed[0]?.mark.label !== 'UNDER ATTACK') lost ||= `heading ${heading}, ${width} px`;
    }
check(!clash, `compass names: ${clash}`);
check(!astray, `compass names: ${astray}`);
check(!lost, `the compass leaves out the attack at ${lost}`);

// On an upright phone the compass has its middle over the crosshair, in a row of its own under the view buttons (8 to 52 px).
for (const [w, h] of [[390, 844], [375, 667], [360, 640], [768, 1024]] as const) {
  const { x0, width, y } = compassPlace(w, h, true, false);
  const [strip, plate, map] = driveBoxes(w, h, true);
  check(x0 + width / 2 === w / 2 && width > w * 0.9, `${w}x${h}: the compass runs from ${x0} to ${x0 + width}, its middle at ${x0 + width / 2}`);
  check(y >= 52 && strip.y1 <= plate.y0 && strip.y1 <= map.y0 && strip.y1 <= 112, `${w}x${h}: the compass (${y} to ${strip.y1}) meets a button or a plate`);
}
// Its names are written on a plate that hides even snow.
{
  const light = (c: number) => (c / 255 <= 0.03928 ? c / 255 / 12.92 : ((c / 255 + 0.055) / 1.055) ** 2.4);
  const of = ([r, g, b]: number[]) => 0.2126 * light(r) + 0.7152 * light(g) + 0.0722 * light(b);
  const [r, g, b, a] = PLATE.match(/[\d.]+/g)!.map(Number);
  const ground = of([r, g, b].map((c) => c * a + 255 * (1 - a)));
  for (const color of [HOSTILE, WARN, READY, RELATION_MARKS.self, INK, DIM]) {
    const contrast = (of([1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16))) + 0.05) / (ground + 0.05);
    check(contrast >= 4.5, `a name in ${color} on the compass has a contrast of ${contrast.toFixed(1)} over snow`);
  }
}

// A fight that was won is told in the green of good news, and a loss in red.
{
  const told = (tone: 'good' | 'danger') => renderToStaticMarkup(createElement(AlertSlot, { alerts: [{ id: 1, kind: 'x', text: '8 buildings down, 1 unit lost', count: 1, tone, target: null }] as unknown as HudSnapshot['alerts'], breaks: [], onGo: () => {} }));
  check(told('good').includes('data-tone="ok"') && !told('good').includes('var(--cta)'), 'a won fight is not told in green');
  check(told('danger').includes('data-tone="err"'), 'a loss is not told in red');
}

// An enemy marked where the notices of a rider stand is known, for a moment longer than it is there.
{
  const sim = new Simulation({ matchId: 'm', matchSeed: 3, tickRateHz: 20, fogOfWar: false, players: [{ id: 'a', name: 'a', countryId: 'usa' }, { id: 'b', name: 'b', countryId: 'russia' }] } as unknown as MatchConfig);
  const [mine, foe] = ['a', 'b'].map((id) => sim.state.entities.find((e) => e.kind === 'unit' && e.ownerId === id)!);
  const place = { x: 0, y: 0 };
  const eyes = { eye: { x: foe.x / 256, y: 9, z: foe.y / 256 }, unitSize: () => null, heightAt: () => 0, roofOf: () => 1, groundToward: () => null, markAt: (_x: number, _z: number, _up: number, out: { x: number; y: number }) => !!Object.assign(out, place) };
  const seen = (x: number, y: number) => {
    Object.assign(place, { x, y });
    const marks = new UnitMarks(eyes as unknown as MarkEyes);
    for (const nowMs of [1000, 1100, 1200]) marks.draw({ ctx: paper().ctx, w: 1440, h: 900, sim, nationId: 'a', riddenId: mine.id, aiming: new Set([foe.id]), alpha: 1, nowMs, scale: 1, sees: () => true });
    return marks;
  };
  check(seen(700, 110).behindNotices(2500) && !seen(700, 110).behindNotices(4000), 'an enemy high in the middle is not known to be behind the notices');
  check(!seen(700, 400).behindNotices(1200) && !seen(200, 110).behindNotices(1200), 'an enemy elsewhere takes the notice away');
}

// Words on the battlefield find the nearest free place, or are not written.
{
  const screen = { x0: 0, y0: 0, x1: 400, y1: 300 };
  const want = { x0: 100, y0: 100, x1: 200, y1: 130 };
  const same = (a: Box | null, b: Box) => !!a && a.x0 === b.x0 && a.y0 === b.y0;
  check(same(roomFor(want, [], screen, 150), want), 'a free place is not taken as it is');
  const panel = { x0: 0, y0: 90, x1: 250, y1: 140 };
  const moved = roomFor(want, [panel], screen, 150);
  check(!!moved && !meets(moved, panel) && moved.y1 <= panel.y0, 'words do not move off the panel, up being nearest');
  const second = { x0: 0, y0: 40, x1: 250, y1: 89 };
  const past = roomFor(want, [panel, second], screen, 150);
  check(!!past && !meets(past, panel) && !meets(past, second), 'words land on the next panel');
  check(roomFor(want, [screen], screen, 150) === null, 'words are written although nothing is free');
  const edge = roomFor({ x0: -40, y0: 280, x1: 60, y1: 310 }, [], screen, 150);
  check(!!edge && edge.x0 >= 0 && edge.y1 <= 300, 'words leave the screen');
}

// Every word drawn on the map ('ENEMY HQ', a ping, an event) keeps off the panels and off the words before it.
{
  const written: { text: string; x: number; y: number }[] = [];
  const ctx = { measureText: (s: string) => ({ width: s.length * 8 }), fillRect: () => undefined, fillText: (text: string, x: number, y: number) => written.push({ text, x, y }) } as unknown as CanvasRenderingContext2D;
  const cam = { viewW: 400, viewH: 300, zoom: 1, x: 0, y: 0 } as Camera;
  const timers = { x0: 12, y0: 72, x1: 300, y1: 120 };
  const taken: Box[] = [timers];
  const tip = signAt(cam, 30, 90, 14, taken);
  check(!meets({ x0: tip.x - 14, y0: tip.y - 14, x1: tip.x + 14, y1: tip.y + 14 }, timers), 'the arrow to the enemy HQ stands under the timers');
  mapWord(ctx, cam, 'ENEMY HQ', 60, 100, '', taken);
  mapWord(ctx, cam, 'Ally', 60, 100, '', taken);
  check(written.length === 2 && taken.length === 4 && taken.every((a, i) => taken.every((b, j) => i === j || !meets(a, b))), `words on the map are written on a panel or on each other (${JSON.stringify(taken)})`);
  mapWord(ctx, cam, 'Nowhere', 60, 100, '', [{ x0: 0, y0: 0, x1: 400, y1: 300 }]);
  check(written.length === 2, 'a word is written although nothing is free');
}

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
