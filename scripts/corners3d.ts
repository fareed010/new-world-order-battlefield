/**
 * The corners of a match that ordinary play seldom reaches, each on its own page of one real browser.
 *
 *   npm run test:corners           everything (needs Chrome; about two minutes)
 *     --only=flat,lost             some of the cases (their names are the keys of CASES)
 *     --shots=dir                  save pictures of the key moments
 *
 *   flat   no WebGL2: the battle is drawn, commanded and lost in 2D, and a gamepad skips the word before the report
 *   snow   a snowy night, low graphics, reduced motion: no flights, a readable picture; the player leaves from a unit
 *   night  the same sky on medium graphics, with the flight down
 *   still  a battle that is paused, has its menu open or is over: under a quarter of the draw calls of the running one, and at full pace again while a key moves the map
 *   again  the first battle flies down from orbit with a line that says how to land; the second is there in half the time, with its HUD up on the way
 *   lost   the graphics card is taken away on the way in, on a unit, and once more at once; 3D comes back when asked for
 *   small  phones and a small window, for either hand: no button of the battle covers another, is cut short or leaves the screen,
 *          and the arrow keys reach every row of the menu and of the sound settings in it, all of them on the screen
 *   mouse  a small window with a mouse, on a unit: the call for help names the unit as its nation does, and nothing in its column is cut or covered
 *   phone  a newcomer's first minute on a phone: the first order is there with the HUD, and the gestures are told one at a time, each until it is done;
 *          the opened orders keep clear of the view buttons, and the screen is kept on while the battle runs, and only then
 *   seat   the thumbs on a unit, phones and tablets: orders and build cards by finger, Deploy and Unload by thumb and by gamepad, Fire that aims, the menu, and no button on the fight, the unit's plate or the round map
 *   crisis a phone on its side in a World Crisis: every base, army and lane is seen beside the panels and a finger takes it, and while a place is chosen every button is on the screen and 60 % of the picture is free
 *   upright a phone held upright in a World Crisis: the sea the war is fought over is free of the HUD in three chairs, and the button of the views opens them
 *   cards  World Crisis, all eight chairs of both sides on a desktop and on phones: each weapon's card has the side's own name for it, what it does otherwise than theirs and what it counts stand on it, no word on a card or of a long order is cut
 *   panels a small desktop in a World Crisis: every list shows at least five rows under its heading, no name of the map is under a plate, and the map keeps clear of the deck and stands still while a weapon is chosen
 *   plates an ordinary battle with two enemy superweapons, an army followed and the build cards open: every plate over the battlefield is known to the words on the map
 *   kinds  nine kinds of units selected: each has its tile and a press on it keeps that kind; a mobile yard and a loaded transport, whose six buttons are read whole
 *   drones, dronesTouch, dronesPad, dronesFlat   FPV drones by mouse, by finger at night, by gamepad, and in 2D: the forecast stands at the target before the launch, one press sends a drone and it hits,
 *          the hunted is told in time, and the button covers nothing at any size
 *          Also: a press on the warning goes to the hunted, a jammed drone takes a second tap, and a team is trained from its card
 *   dronesOwn   drones of the nations' own, by day and by night: China's come in threes after one press, a thread leads back from Russia's to its crew, and the first enemy drone brings one
 *          Field order with what his nation has against it, never again in the next battle
 *   pilot, pilotTouch, pilotPad   a drone flown by hand with 200 ms on the line: by mouse by day, by thumb on a rainy night, by gamepad in snow with less motion. Three quick presses
 *          launch one drone, a scripted hand hits, every way to lose one is told for what it was, one key goes home when the base is hit, and no button covers another
 *     --flights=2                  flights by the scripted hand in each of them
 *     --delay=4                    ticks (50 ms) between a hand and its effect; 1 is the least, as no battle starts with none
 *   dronesCrisis   World Crisis from both sides: the Ground Forces' list sends a drone, the cursor says how it will fare, and one flown by hand hits
 *   report the word over the report of a battle won and lost keeps the same margin on both sides at every size; the panels open softly, and stand at once under reduced motion
 *   orders the line of Field orders after an attack lost everybody, on a desktop: its words stay wide enough to read
 *   words  every line of Field orders of every nation, with its buttons, on phones upright and on their side, beside the open build cards too: no word is cut, split or covered
 *   desk   the same in the bar of a desktop
 *   fall   a pause over the choice after a loss covers nothing; the nation falls while its player rides, with the fire and drive keys held, and the others fight on
 *
 * An error on the page fails the case. Not part of check:all. Takes one of the two browser slots of `npm run shot`.
 * An allied win online is part of test:online3d.
 */
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { chromium, type Browser, type Locator, type Page } from 'playwright-core';
import type { GameController } from '../src/app/play/[matchId]/game/controller';
import { driveBoxes } from '../src/app/play/[matchId]/game/driveHud';
import { DECK_W, HUD_GAP, MINIMAP_W } from '../src/app/play/[matchId]/hud/hudLayout';
import { DANGER, dangerPlace, lowHullPlace } from '../src/app/play/[matchId]/game/gunHud';
import { TOUCH_LESSON_TEXT } from '../src/app/play/[matchId]/game/touchLessons';
import type { PanelKind } from '../src/app/play/[matchId]/game/theatre/decks';
import type { Entity } from '../src/engine';
import { CHAIR_AIR, CHAIR_DEFENCE, CHAIR_FINANCE, CHAIR_GROUND, CHAIR_NAVY, CHAIR_ORDER, CHAIR_SHORT, CHAIR_SPECIAL } from '../src/config/theatre/chairs';
import { DRONE_ROWS } from '../src/config/arsenal';
import { THEATRE_ARMS } from '../src/config/theatre/arms';
import { withArticle } from '../src/lib/article';
import { Flights, dronesWithDelay, type Trouble } from './droneFlights';
import { GPU_ARGS, ORIGIN, ensureServer, ignoreHotUpdates, sleep } from './devServer';
import { orderLines } from './orderLines';
import { acquireLock } from './processLock';

const flag = (name: string) => process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
const ONLY = flag('only')?.split(',');
const SHOTS = flag('shots');
/** Flights by the scripted hand in each of the cases pilot, pilotTouch and pilotPad. */
/** Ticks between a hand and its effect there: 4 = 200 ms. */
const DELAY = Number(flag('delay') ?? 4);
const FLIGHTS = Number(flag('flights') ?? 2);

class Failure extends Error {}
function check(ok: unknown, what: string): asserts ok {
  if (!ok) throw new Failure(what);
}

interface Seen {
  tick: number;
  threeD: boolean;
  drawing: boolean;
  riding: number | null;
  mode: string | null;
  /** The view has begun its way in. */
  opened: boolean;
  opening: boolean;
  away: boolean;
  phase: string;
  defeated: boolean;
  locked: boolean;
}

/** Where the notices end on the right; 0 = there are none. Sent to the page as source. */
function noticeEnd(): number {
  return Math.max(0, ...[...document.querySelectorAll('[data-hud="notice"] > *')].map((e) => e.getBoundingClientRect().right));
}

/** Sent to the page as source: it may use nothing outside itself. */
function look(): Seen | null {
  const g = (window as { __game?: GameController }).__game;
  if (!g || g.isDisposed) return null;
  const { battle, pilot } = g.views;
  return {
    tick: g.sim.tick,
    threeD: battle !== null,
    drawing: (battle?.world as unknown as { stage?: string } | undefined)?.stage === 'drawing',
    riding: pilot?.unitId ?? null,
    mode: pilot?.mode ?? null,
    opened: (g.views as unknown as { opened: boolean }).opened,
    opening: g.views.opening,
    away: g.views.away,
    phase: g.sim.state.phase,
    defeated: g.sim.findPlayer(g.localNationId)?.defeated ?? false,
    locked: document.pointerLockElement !== null,
  };
}

/** Everything the player's nation has is destroyed at once, through the simulation's own damage. */
function fell(): void {
  const g = (window as { __game?: GameController }).__game;
  if (!g) return;
  const sim = g.sim as unknown as { damage(t: Entity, n: number, source: null, by: null, ignoreArmor: boolean): void };
  for (const e of [...g.sim.state.entities]) if (e.ownerId === g.localNationId && e.hp > 0) sim.damage(e, 1e7, null, null, true);
}

/** The ridden unit is destroyed. */
function loseRidden(): void {
  const g = (window as { __game?: GameController }).__game;
  const unit = g?.views.pilot?.unit;
  if (g && unit) (g.sim as unknown as { damage(t: Entity, n: number, source: null, by: null, ignoreArmor: boolean): void }).damage(unit, 1e7, null, null, true);
}

/** The player's nation gets a base with radar and an army, so that the HUD has everything to show. */
function arm(): void {
  const g = (window as { __game?: GameController }).__game;
  if (!g) return;
  type Def = { id: string; footprint: { w: number; h: number } };
  const sim = g.sim as unknown as {
    footprintError(p: unknown, x: number, y: number, w: number, h: number): string | null;
    placeStructure(p: unknown, d: Def, x: number, y: number, complete: boolean): Entity;
    spawnUnitNear(p: unknown, d: Def, near: Entity): Entity;
  };
  const me = g.sim.findPlayer(g.localNationId);
  const home = g.sim.state.entities.find((e) => e.kind === 'structure' && e.ownerId === g.localNationId);
  if (!me || !home) return;
  const all = (of: unknown) => (of instanceof Map ? [...of.values()] : Object.values(of as object)) as Def[];
  const [hx, hy] = [Math.floor(home.x / 256), Math.floor(home.y / 256)];
  const buildings = all(me.techTree.structures);
  // Three Power Plants: the radar goes off when power runs low.
  for (const d of ['power_plant', 'power_plant', 'power_plant', 'refinery', 'refinery', 'barracks', 'war_factory', 'radar', 'gun_turret'].flatMap((id) => buildings.find((b) => b.id === id) ?? []))
    place: for (let r = 4; r < 14; r++)
      for (let dy = -r; dy <= r; dy++)
        for (let dx = -r; dx <= r; dx++)
          if (sim.footprintError(me, hx + dx - 1, hy + dy - 1, d.footprint.w + 2, d.footprint.h + 2) === null) {
            sim.placeStructure(me, d, hx + dx, hy + dy, true);
            break place;
          }
  for (const d of all(me.techTree.units).filter((u) => ['light_tank', 'rifleman', 'rocket_trooper', 'artillery'].includes(u.id))) for (let i = 0; i < 3; i++) sim.spawnUnitNear(me, d, home);
}

/** A supply drop is announced now, beside the base: whether one falls while the screen is measured is luck otherwise. */
function announce(): void {
  const g = (window as { __game?: GameController }).__game;
  const home = g?.sim.state.entities.find((e) => e.kind === 'structure' && e.ownerId === g.localNationId);
  const audio = (g as unknown as { audio?: { alert(kind: string, x: number, y: number, nowMs: number, text: string): void } } | undefined)?.audio;
  if (!g || !home) return;
  // The word of an event that is over is not shown (loop 225), and this one never was.
  (g as unknown as { eventGone(): boolean }).eventGone = () => false;
  audio?.alert('event_prize', home.x, home.y, performance.now(), 'Supply drop soon: drive over the crates');
}

/** The longest word of danger there is, and nothing else. */
function warnLong(): void {
  const g = (window as { __game?: GameController }).__game;
  const home = g?.sim.state.entities.find((e) => e.kind === 'structure' && e.ownerId === g.localNationId);
  const audio = (g as unknown as { audio?: { alertLog: unknown[]; alert(kind: string, x: number, y: number, nowMs: number, text: string): void } } | undefined)?.audio;
  if (!audio || !home) return;
  audio.alertLog.length = 0;
  audio.alert('major_attack', home.x, home.y, performance.now(), 'United Kingdom: major attack from the north-east');
}

function hush(): void {
  const audio = ((window as { __game?: GameController }).__game as unknown as { audio?: { alertLog: unknown[] } } | undefined)?.audio;
  if (audio) audio.alertLog.length = 0;
}

/** An own unit of this kind calls for help until told otherwise (null). */
function callHelp(kind: string | null): void {
  const g = (window as { __game?: GameController }).__game;
  const me = g?.sim.findPlayer(g.localNationId);
  const unit = g?.views.pilot?.unit;
  if (!g || !me || !unit) return;
  const views = g.views as unknown as { trouble?: () => Entity | null };
  if (!kind) return void delete views.trouble;
  const e = (g.sim as unknown as { spawnUnitNear(p: unknown, d: unknown, near: Entity): Entity }).spawnUnitNear(me, me.techTree.units[kind], unit);
  views.trouble = () => e;
}

/** The words of the call for help that stands there, '' without one, and whether any of them are cut. */
function helpSaid(): { says: string; cut: boolean } {
  const label = document.querySelector<HTMLElement>('[data-hud="ride"] [data-hud="notice"] button span span');
  return { says: label?.textContent ?? '', cut: !!label && (label.scrollHeight > label.clientHeight + 10 || label.scrollWidth > label.clientWidth + 1) };
}

/**
 * What the left column of a ridden unit says, how many lines its order has, and how many pixels of it lie on a button or on the
 * compass's place. The longest orders are put into the plate of the one that stands there.
 */
function columnMisfits(): string[] {
  const column = document.querySelector('[data-hud="ride"]');
  if (!column) return ['there is no column'];
  const seen = (e: Element) => e.getBoundingClientRect().height > 1 && getComputedStyle(e).visibility !== 'hidden';
  const others = [...document.querySelectorAll('button')].filter((b) => seen(b) && !column.contains(b) && !b.closest('[inert]'));
  const out: string[] = [];
  const look = (what: string, e: Element) => {
    const r = e.getBoundingClientRect();
    if (r.top < 0 || r.left < 0) out.push(`${what} begins off the screen`);
    for (const b of others) {
      const q = b.getBoundingClientRect();
      const [across, down] = [Math.min(r.right, q.right) - Math.max(r.left, q.left), Math.min(r.bottom, q.bottom) - Math.max(r.top, q.top)];
      if (across > 1 && down > 1) out.push(`${what} lies ${down.toFixed(0)} px under "${(b.getAttribute('aria-label') ?? b.textContent ?? '').trim()}"`);
    }
  };
  const notice = column.querySelector('[data-hud="notice"] > *');
  if (notice) look(`the notice "${notice.textContent?.trim()}"`, notice);
  const plate = [...column.querySelectorAll('button, p')].filter((e) => seen(e) && !e.closest('[data-hud="notice"]')).at(-1);
  if (plate) {
    const words = plate.querySelector('span:last-child') ?? plate;
    const was = words.textContent;
    for (const s of ['Build a second Refinery near fresh ore', 'Superweapon Site, next ore: $12,400 / $15,000', 'Train 12 Mobile Rocket Artillery Vehicles', 'Attacking north-east: 24 of 28 units in']) {
      words.textContent = s;
      look(`the order "${s}"`, plate);
      const style = getComputedStyle(plate);
      const lines = Math.round((plate.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom)) / 18);
      if (lines > 2 && plate.clientHeight > 50) out.push(`the order "${s}" takes ${lines} lines`);
    }
    words.textContent = was;
  }
  if (!notice && !plate) out.push('the column says nothing');
  return out;
}

/** Buttons that cover each other, are cut short or stand off the screen; an open sheet may cover what is under it. */
function misfits(): string[] {
  const seen = (e: Element) => {
    const r = e.getBoundingClientRect();
    return r.width > 1 && r.height > 1 && !e.closest('[inert]') && getComputedStyle(e).visibility !== 'hidden';
  };
  const scrolls = (e: Element) => {
    for (let p = e.parentElement; p; p = p.parentElement) if (/auto|scroll/.test(getComputedStyle(p).overflowY)) return true;
    return false;
  };
  /** What is left of it where a line that is cut off hides the rest: no finger gets there. */
  const box = (e: Element) => {
    const r = e.getBoundingClientRect();
    const b = { left: r.left, top: r.top, right: r.right, bottom: r.bottom };
    for (let p = e.parentElement; p; p = p.parentElement) {
      if (getComputedStyle(p).overflowY !== 'hidden') continue;
      const q = p.getBoundingClientRect();
      b.top = Math.max(b.top, q.top);
      b.bottom = Math.min(b.bottom, q.bottom);
    }
    return b;
  };
  const name = (e: Element) => (e.getAttribute('aria-label') || e.textContent || '').trim().slice(0, 30);
  const out: string[] = [];
  const things = [...document.querySelectorAll('button, canvas[aria-label^="Map"], canvas[aria-label="Minimap"]')].filter((e) => seen(e) && !scrolls(e));
  things.forEach((a, i) => {
    const r = a.getBoundingClientRect();
    if (r.left < -1 || r.top < -1 || r.right > innerWidth + 1 || r.bottom > innerHeight + 1) out.push(`${name(a)} leaves the screen`);
    if (a.tagName === 'BUTTON' && a.scrollWidth > a.clientWidth + 2) out.push(`${name(a)} is cut short`);
    // Less than a pixel too long is enough for the dots, and scrollWidth is rounded: the words themselves are measured.
    const long = (w: HTMLElement) => {
      const words = document.createRange();
      words.selectNodeContents(w);
      return words.getBoundingClientRect().width > w.getBoundingClientRect().width + 0.1;
    };
    const cut = [...a.querySelectorAll<HTMLElement>('*')].find((w) => w.clientWidth > 1 && getComputedStyle(w).textOverflow === 'ellipsis' && long(w));
    if (cut) out.push(`"${cut.textContent}" on ${name(a)} is cut short`);
    for (const b of things.slice(i + 1)) {
      if (a.contains(b) || b.contains(a)) continue;
      const [r, q] = [box(a), box(b)];
      if (Math.min(r.right, q.right) - Math.max(r.left, q.left) > 2 && Math.min(r.bottom, q.bottom) - Math.max(r.top, q.top) > 2) out.push(`${name(a)} and ${name(b)} are on top of each other`);
    }
  });
  return out;
}

/** Where the keys are: the row of the menu, or else the button; and whether a player sees all of it. */
function focused(): { name: string; seen: boolean } {
  const e = document.activeElement as HTMLElement;
  const r = e.getBoundingClientRect();
  const m = document.querySelector('[role="group"][aria-label="Menu"]')?.getBoundingClientRect();
  const label = e.closest('[aria-labelledby]')?.getAttribute('aria-labelledby');
  const name = (label && document.getElementById(label)?.textContent) || (e as HTMLInputElement).labels?.[0]?.textContent || e.getAttribute('aria-label') || e.textContent || '';
  const seen = !!m && r.left >= m.left && r.right <= m.right && r.top >= m.top - 1 && r.bottom <= Math.min(m.bottom, innerHeight) + 1;
  return { name: name.trim().replace(/^Mute /, '').slice(0, 30), seen };
}

/** Lines of Field orders laid out `wide` pixels wide: what is cut, split, covered or outside, and the tallest line. */
function lineFaults([lines, wide]: [lines: string[], wide: number]): { wrong: string[]; tallest: number; said: string } {
  const sheet = document.createElement('div');
  sheet.style.cssText = `position:fixed;left:0;top:0;width:${wide}px;z-index:99;display:flex;flex-direction:column;align-items:flex-start;gap:4px;max-height:100vh;overflow:auto;scrollbar-width:none`;
  sheet.innerHTML = lines.map((l) => `<div class="hud-panel" style="max-width:100%;flex:none">${l}</div>`).join('');
  document.body.append(sheet);
  const wrong = new Set<string>();
  let [tallest, said] = [0, ''];
  for (const line of sheet.querySelectorAll<HTMLElement>('[aria-label="Field orders"]')) {
    const words = line.querySelector<HTMLElement>('button[aria-expanded] > span')!;
    const text = words.textContent ?? '';
    const box = line.getBoundingClientRect();
    if (box.height < 1) wrong.add(`"${text}" is not on the screen`);
    if (box.height > tallest) [tallest, said] = [box.height, text];
    const at = words.getBoundingClientRect();
    // Capitals of 17 px in lines of 18 reach 4 px out of the last one: a line that is missing is more.
    if (words.scrollHeight > words.clientHeight + 6 || words.scrollWidth > words.clientWidth + 1) wrong.add(`"${text}" is cut off (${words.scrollWidth}x${words.scrollHeight} px in ${words.clientWidth}x${words.clientHeight})`);
    const range = document.createRange();
    for (const node of words.childNodes) {
      if (node.nodeType !== Node.TEXT_NODE) continue;
      for (const m of (node.textContent ?? '').matchAll(/[^\s-]+-?/g)) {
        range.setStart(node, m.index);
        range.setEnd(node, m.index + m[0].length);
        if (new Set([...range.getClientRects()].map((r) => Math.round(r.top))).size > 1) wrong.add(`"${m[0]}" of "${text}" is split`);
      }
    }
    const buttons = [...line.querySelectorAll<HTMLElement>('button[data-tone]')];
    for (const [i, b] of buttons.entries()) {
      const r = b.getBoundingClientRect();
      if (b.scrollWidth > b.clientWidth + 1) wrong.add(`the button "${b.textContent}" is cut off`);
      if (r.left < box.left || r.right > Math.min(box.right, wide) + 1) wrong.add(`the button "${b.textContent}" beside "${text}" leaves the line`);
      for (const q of [at, ...buttons.slice(0, i).map((o) => o.getBoundingClientRect())]) if (Math.min(r.right, q.right) - Math.max(r.left, q.left) > 1 && Math.min(r.bottom, q.bottom) - Math.max(r.top, q.top) > 1) wrong.add(`the button "${b.textContent}" lies on "${text}" or on another button`);
    }
  }
  sheet.id = 'sheet-of-lines';
  return { wrong: [...wrong], tallest, said };
}

interface Spot {
  name: string;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}
/** Every button in sight and the stick, but for the round map, which is one by itself. */
function buttonSpots(): Spot[] {
  return [...document.querySelectorAll('button, [role="application"]')].flatMap((e) => {
    const r = e.getBoundingClientRect();
    const name = (e.getAttribute('aria-label') || e.textContent || '').trim();
    if (r.width < 2 || r.height < 2 || name === 'Whole map' || e.closest('[inert]') || getComputedStyle(e).visibility === 'hidden') return [];
    return [{ name, x0: r.left, y0: r.top, x1: r.right, y1: r.bottom }];
  });
}
/** Where the ridden unit looks, whether it fires, what it is, and how many buildings its nation has. */
function seat(): { yaw: number; trigger: boolean; id: number; mode: string; built: number } | null {
  const g = (window as { __game?: GameController }).__game;
  const p = g?.views.pilot;
  if (!g || !p) return null;
  return { yaw: p.lookYaw, trigger: p.trigger, id: p.unitId, mode: p.mode, built: g.sim.state.entities.filter((e) => e.kind === 'structure' && e.ownerId === g.localNationId).length };
}
/** Puts the player on an MCV with open ground round it, or on a transport by the shore with three soldiers aboard; its id, or null without a place. */
function crewRide(kind: string): number | null {
  const g = (window as { __game?: GameController }).__game;
  const me = g?.sim.findPlayer(g.localNationId);
  const home = g?.sim.state.entities.find((e) => e.kind === 'structure' && e.ownerId === g.localNationId);
  if (!g || !me || !home) return null;
  const sim = g.sim as unknown as { spawnUnitNear(p: unknown, d: unknown, near: Entity): Entity; footprintError(p: unknown, x: number, y: number, w: number, h: number): string | null };
  const { width, height, tiles } = g.sim.state;
  const [hx, hy] = [home.x / 256, home.y / 256];
  let best: { x: number; y: number } | null = null;
  let least = Infinity;
  for (let y = 6; y < height - 6; y++)
    for (let x = 6; x < width - 6; x++) {
      const far = Math.hypot(x - hx, y - hy);
      if (far >= least) continue;
      if (kind === 'mcv' ? sim.footprintError(me, x - 3, y - 3, 7, 7) !== null : tiles[y * width + x] !== 2 || !g.sim.canLandFrom({ x, y })) continue;
      [best, least] = [{ x, y }, far];
    }
  if (!best) return null;
  const unit = sim.spawnUnitNear(me, me.techTree.units[kind], home);
  unit.x = unit.prevX = best.x * 256 + 128;
  unit.y = unit.prevY = best.y * 256 + 128;
  if (kind !== 'mcv') for (let i = 0; i < 3; i++) sim.spawnUnitNear(me, me.techTree.units.rifleman, home).transportId = unit.id;
  g.views.enter(unit);
  return unit.id;
}

function crewDone(id: number): { yards: number; aboard: number } {
  const g = (window as { __game?: GameController }).__game!;
  return { yards: g.sim.state.entities.filter((e) => e.ownerId === g.localNationId && e.kind === 'structure' && e.hp > 0 && g.sim.getStructureDef(e)?.role === 'construction').length, aboard: g.sim.passengersOf(id).length };
}

/** The ridden unit has this share of its hull left, and holds still. */
function wound(share: number): void {
  const u = (window as { __game?: GameController }).__game?.views.pilot?.unit;
  if (u) u.hp = Math.ceil(u.maxHp * share);
}

/** Pixels of the sound settings that the menu cuts off at its sides. */
function soundCut(): number {
  const [menu, sound] = ['[role="group"][aria-label="Menu"]', '[role="dialog"][aria-label="Audio settings"]'].map((q) => document.querySelector(q)?.getBoundingClientRect());
  return menu && sound ? Math.max(0, menu.left - sound.left, sound.right - menu.right) : NaN;
}

/** The share of the screen on which the battlefield is seen, 0..1: what no part of the HUD covers. */
function freeShare(): number {
  const all = document.createElement('style');
  all.textContent = '* { pointer-events: auto !important }';
  document.head.append(all);
  const map = document.querySelector('canvas[aria-label="Battlefield"]');
  let free = 0;
  let of = 0;
  for (let y = 5; y < innerHeight; y += 10)
    for (let x = 5; x < innerWidth; x += 10) {
      of++;
      // The frames that hold the HUD are as large as the screen and draw nothing.
      const over = document.elementsFromPoint(x, y).find((e) => e === map || (e.clientWidth || 1) * (e.clientHeight || 1) < innerWidth * innerHeight * 0.6);
      if (!over || over === map) free++;
    }
  all.remove();
  return free / of;
}

/** A row of losses as long as they get (WORDS_MOST in theatre/toll.ts) comes up on the left. */
function tellLoss(): void {
  const desk = (window as unknown as { __game: { crisis: { report(r: object): void } } }).__game.crisis;
  desk.report({ text: 'Bahrain naval base lost, Transport Hovercraft lost and 13 more: our will -12%', tone: 'err', at: { x: 50, y: 50 }, loss: true, about: 'loss/test' });
}

/** Arms the first card of the chair that asks for a place and can be used; false = there is none. */
function armCard(): boolean {
  const desk = (window as { __game?: GameController }).__game?.crisis;
  for (const card of desk?.hud()?.cards ?? []) {
    if (card.off) continue;
    desk?.press(card.id);
    if (desk?.hud()?.armed) return true;
  }
  return false;
}
/** The first touch on a base of the other side. */
function aimCard(): void {
  const g = (window as { __game?: GameController }).__game;
  const base = g?.sim.state.entities.find((e) => e.kind === 'structure' && g.sim.isHostile(g.localNationId, e.ownerId));
  if (base) g?.crisis?.aimAt({ x: base.x >> 8, y: base.y >> 8 }, true);
}
/** The person takes these chairs from the bots. */
function takeChairs(...roles: number[]): void {
  const desk = (window as { __game?: GameController }).__game?.crisis;
  desk?.run({ do: 'command', cmds: roles.map((role) => ({ type: 'CLAIM_VACANT_ROLE' as const, role })) });
}
function openChair(chair: number): void {
  const desk = (window as { __game?: GameController }).__game?.crisis;
  desk?.setChair(chair);
  if (desk?.openPanel) desk.setPanel(null);
}
function openList(chair: number, kind: PanelKind): void {
  const desk = (window as { __game?: GameController }).__game?.crisis;
  desk?.setChair(chair);
  if (desk?.openPanel !== kind) desk?.setPanel(kind);
}
/** The cards of the chair and the map over them: pixels of the deck that the map does not keep clear of, and how the map stands. */
function deckAndMap(): { over: number; map: string } {
  const g = (window as { __game?: GameController }).__game;
  const title = g?.crisis?.hud()?.title;
  const deck = [...document.querySelectorAll('[data-hud="wide"] section')].find((s) => s.getAttribute('aria-label') === title)?.lastElementChild?.getBoundingClientRect();
  if (!g) return { over: NaN, map: '' };
  return { over: deck ? Math.round(innerHeight - deck.top - (g.cam.insets?.bottom ?? 0)) : NaN, map: [g.cam.zoom.toFixed(5), Math.round(g.cam.x), Math.round(g.cam.y)].join(' ') };
}
/** What of the war is not seen on its map: bases, armies and lanes under a plate or off the screen. And marks that a finger 21 px beside them, in no other's reach, does not take. */
function warHidden(): { marks: number; hidden: string[]; missed: number } {
  type Mark = { x: number; y: number; tileX: number; tileY: number };
  const g = (window as { __game?: GameController }).__game;
  const views = g?.views as unknown as { battle: { placeOnGlobe(x: number, y: number, reach?: number): { x: number; y: number } | null; world: { modules: { globe: { war: { marks: Mark[]; spot: { x: number; y: number } }; projector: { tile(x: number, y: number, up: number, out: { x: number; y: number }): void } } } } } } | undefined;
  if (!g || !views) return { marks: 0, hidden: ['the map'], missed: 0 };
  const plates = [...document.querySelectorAll('[data-keep]')].map((e) => e.getBoundingClientRect()).filter((r) => r.width > 0 && r.height > 0);
  const out = (x: number, y: number) => x < 4 || y < 4 || x > innerWidth - 4 || y > innerHeight - 4 || plates.some((r) => x > r.left && x < r.right && y > r.top && y < r.bottom);
  const { war, projector } = views.battle.world.modules.globe;
  const marks = war.marks.map((m) => ({ ...m }));
  const hidden = marks.filter((m) => out(m.x, m.y)).map((m) => `what stands at ${Math.round(m.tileX)}, ${Math.round(m.tileY)}`);
  for (const l of g.sim.config.theatre ? (g.sim.theatreView(g.localNationId)?.def.lanes ?? []) : []) {
    projector.tile(l.x + 0.5, l.y + 0.5, 0, war.spot);
    if (out(war.spot.x, war.spot.y)) hidden.push(l.name);
  }
  let missed = 0;
  for (const m of marks)
    for (const [dx, dy] of [[21, 0], [-21, 0], [0, 21], [0, -21]]) {
      const [x, y] = [m.x + dx, m.y + dy];
      if (marks.some((o) => o !== m && Math.hypot(o.x - x, o.y - y) < 40)) continue;
      const at = views.battle.placeOnGlobe(x, y, 22);
      if (!at || Math.hypot(at.x - m.tileX, at.y - m.tileY) > 1) missed++;
    }
  return { marks: marks.length, hidden, missed };
}
/** What of the sea is under a plate of the HUD: the lanes and every place where ships lie. */
function seaHidden(): string[] {
  const g = (window as { __game?: GameController }).__game;
  const globe = (g?.views as unknown as { battle?: { world: { modules: { globe: { projector: { tile(x: number, y: number, up: number, out: object): void }; war: { spot: { x: number; y: number } } } } } } } | undefined)?.battle?.world.modules.globe;
  const def = g?.sim.theatreView(g.localNationId)?.def;
  if (!def || !globe) return ['the map'];
  const plates = [...document.querySelectorAll('[data-keep]')].map((e) => e.getBoundingClientRect()).filter((r) => r.width > 0 && r.height > 0);
  const { spot } = globe.war;
  return [...def.lanes, ...def.sites.filter((s) => s.typeId === 'fleet_anchorage' || s.typeId === 'naval_base')].flatMap((p) => {
    globe.projector.tile(p.x + 0.5, p.y + 0.5, 0, spot);
    const off = spot.x < 4 || spot.x > innerWidth - 4 || plates.some((r) => spot.x > r.left - 8 && spot.x < r.right + 8 && spot.y > r.top - 8 && spot.y < r.bottom + 8);
    return off ? [`${p.name} at ${Math.round(spot.x)}, ${Math.round(spot.y)}`] : [];
  });
}
/** Plates of the HUD that the names of the map do not know of: they would be written under them. */
function unkept(): string[] {
  const out: string[] = [];
  const bare = (s: CSSStyleDeclaration) => /^(transparent|rgba\(.*, 0\))$/.test(s.backgroundColor);
  for (const el of document.querySelectorAll<HTMLElement>('[data-hud] *, [role="log"] *, section, section *, button')) {
    const r = el.getBoundingClientRect();
    const s = getComputedStyle(el);
    // A slanted strip has its plate behind it.
    if (r.width < 90 || r.height < 24 || r.width > innerWidth * 0.95 || s.visibility === 'hidden' || (bare(s) && bare(getComputedStyle(el, '::before')))) continue;
    if (!el.closest('[data-keep]') && !el.querySelector('[data-keep]')) out.push(`"${(el.textContent ?? '').trim().slice(0, 30)}" at ${Math.round(r.left)}, ${Math.round(r.top)}`);
  }
  return out;
}
/** Rows of the open list that are seen whole, and how many it has. */
function rowsSeen(): { seen: number; all: number } {
  const list = document.querySelector('section:has(> header) > ul');
  const box = list?.getBoundingClientRect();
  const rows = [...(list?.children ?? [])].map((r) => r.getBoundingClientRect());
  return { seen: box ? rows.filter((r) => r.top >= box.top - 1 && r.bottom <= box.bottom + 1).length : 0, all: rows.length };
}
/** The lit step says this, whatever the war needs; null = its own words again. */
function setStep(text: string | null, wait: boolean): void {
  const steady = (window as unknown as { __game: { crisis: { steady: { next?: unknown } } } }).__game.crisis.steady;
  if (text === null) delete steady.next;
  else steady.next = () => ({ text, wait, act: { do: 'panel', panel: 'aims' } });
}
/** The cards of the chair: how many have a name of their own, and what on them is cut or stands over their edge. */
function cardFaults(): { names: string[]; wrong: string[] } {
  const wrong: string[] = [];
  const names: string[] = [];
  const cards = (window as { __game?: GameController }).__game?.crisis?.hud()?.cards ?? [];
  document.querySelectorAll<HTMLElement>('[aria-label] .hud-card').forEach((card, i) => {
    const { label = '', name = null, trait = null, line = '' } = cards[i] ?? {};
    const all = [...card.querySelectorAll<HTMLElement>('*')].filter((e) => e.clientWidth > 1);
    const named = all.find((e) => !e.children.length && e.textContent === name);
    if (name && named) names.push(name);
    if (name && !named) wrong.push(`${label} does not say ${name}`);
    if (trait && card.dataset.poor === undefined && !card.textContent!.includes(trait)) wrong.push(`${label} does not say "${trait}"`);
    const edge = card.getBoundingClientRect();
    for (const e of all) {
      const clamped = getComputedStyle(e).webkitLineClamp !== 'none';
      if (clamped && [label, name, trait, line].includes(e.textContent) && (e.scrollHeight > e.clientHeight + 5 || e.scrollWidth > e.clientWidth + 1)) wrong.push(`"${e.textContent}" on ${label} is cut`);
      const r = e.getBoundingClientRect();
      if (clamped && (r.top < edge.top - 1 || r.bottom > edge.bottom + 1)) wrong.push(`"${e.textContent}" stands over the edge of ${label}`);
    }
  });
  return { names, wrong };
}
/** Sentences of several lines that lose their end, and where the buttons beside the step stand. */
function stepFits(): { cut: string[]; tops: string } {
  const cut = [...document.querySelectorAll<HTMLElement>('body *')].filter((e) => e.clientWidth > 1 && getComputedStyle(e).webkitLineClamp !== 'none' && e.scrollHeight > e.clientHeight + 5 && !e.closest('[inert]'));
  const beside = [...document.querySelectorAll('button')].filter((b) => /^(Map|Pause|Talk)$/.test((b.getAttribute('aria-label') ?? b.textContent ?? '').trim()) && b.getBoundingClientRect().top > innerHeight / 2);
  return { cut: cut.map((e) => e.textContent!.trim()), tops: beside.map((b) => Math.round(b.getBoundingClientRect().top)).join(' ') };
}
/** A base with a long name is attacked. */
function warn(): void {
  const g = (window as { __game?: GameController }).__game;
  const base = g?.sim.state.entities.find((e) => e.kind === 'structure' && e.ownerId === g.localNationId);
  const audio = (g as unknown as { audio?: { alert(kind: string, x: number, y: number, nowMs: number, text: string): void } } | undefined)?.audio;
  if (base) audio?.alert('structure_taken', base.x, base.y, performance.now(), 'Emirates naval base under attack');
}
/** Every enemy gets a superweapon site: its countdown is told to all. */
function threaten(): void {
  const g = (window as { __game?: GameController }).__game;
  if (!g) return;
  type Def = { id: string; role?: string; footprint: { w: number; h: number } };
  const sim = g.sim as unknown as { footprintError(p: unknown, x: number, y: number, w: number, h: number): string | null; placeStructure(p: unknown, d: Def, x: number, y: number, complete: boolean): Entity };
  for (const p of g.sim.state.players) {
    const d = p.techTree.superweapon && (Object.values(p.techTree.structures) as unknown as Def[]).find((s) => s.id === p.techTree.superweapon!.requiresStructure);
    if (!d || !g.sim.isHostile(g.localNationId, p.id)) continue;
    place: for (let r = 4; r < 20; r++)
      for (let dy = -r; dy <= r; dy++)
        for (let dx = -r; dx <= r; dx++)
          if (sim.footprintError(p, p.spawn.x + dx, p.spawn.y + dy, d.footprint.w, d.footprint.h) === null) {
            sim.placeStructure(p, d, p.spawn.x + dx, p.spawn.y + dy, true);
            break place;
          }
  }
}
/** Selects one unit of each of `n` kinds beside the base (made if need be), or the first of `type`; a transport gets a passenger. Says the kinds selected. */
function selectKinds({ n, type }: { n: number; type?: string }): string[] {
  const g = (window as { __game?: GameController }).__game;
  const me = g?.sim.findPlayer(g.localNationId);
  const home = g?.sim.state.entities.find((e) => e.kind === 'structure' && e.ownerId === g.localNationId);
  if (!g || !me || !home) return [];
  type Def = { id: string; role?: string; category: string; transportCapacity?: number };
  const sim = g.sim as unknown as { spawnUnitNear(p: unknown, d: Def, near: Entity): Entity };
  const own = (id: string) => g.sim.state.entities.find((e) => e.ownerId === me.id && e.typeId === id && e.hp > 0);
  const kinds = (Object.values(me.techTree.units) as unknown as Def[]).filter((u) => (type ? u.id === type : u.category !== 'naval' && u.category !== 'aircraft'));
  const inner = g as unknown as { selection: Set<number>; refreshHud(): void };
  inner.selection.clear();
  for (const d of kinds.slice(0, n)) {
    const e = own(d.id) ?? sim.spawnUnitNear(me, d, home);
    if (!e) continue;
    inner.selection.add(e.id);
    if (!type || !d.transportCapacity || g.sim.passengersOf(e.id).length) continue;
    const rider = sim.spawnUnitNear(me, (Object.values(me.techTree.units) as unknown as Def[]).find((u) => u.id === 'rifleman')!, home);
    rider.transportId = e.id;
  }
  inner.refreshHud();
  return kinds.slice(0, n).map((d) => d.id);
}
/** Every enemy falls: the battle is won. */
function winNow(): void {
  const g = (window as { __game?: GameController }).__game;
  if (!g?.localNationId) return;
  const sim = g.sim as unknown as { damage(t: Entity, n: number, source: null, by: null, ignoreArmor: boolean): void };
  for (const e of [...g.sim.state.entities]) if (e.hp > 0 && e.ownerId !== g.localNationId && g.sim.isHostile(g.localNationId, e.ownerId)) sim.damage(e, 1e7, null, null, true);
}
/** The word of the report, written as `text`: its margins to the left and to the right of its column. */
function wordMargins(text: string): { left: number; right: number } {
  const word = document.querySelector('.hud-results-word')!;
  word.textContent = text;
  const words = document.createRange();
  words.selectNodeContents(word);
  const [a, c] = [words.getBoundingClientRect(), word.closest('.hud-results-front')!.getBoundingClientRect()];
  return { left: Math.round(a.left - c.left), right: Math.round(c.right - a.right) };
}
/** How a panel comes in: the name of its movement. */
const entry = (panel: string) => getComputedStyle(document.querySelector(panel)!).animationName;
/** What a finger on the words "Go there" of the alert presses. */
function goThere(): string {
  const words = [...document.querySelectorAll('button .hud-label')].find((e) => e.textContent?.trim() === 'Go there');
  if (!words) return 'no alert';
  const r = words.getBoundingClientRect();
  const hit = document.elementFromPoint((r.left + r.right) / 2, (r.top + r.bottom) / 2)?.closest('button');
  return hit?.contains(words) ? 'the alert' : (hit?.getAttribute('aria-label') ?? hit?.textContent ?? 'nothing');
}
/** What the game says when an order cannot be given. */
function sayNo(): void {
  const g = (window as { __game?: unknown }).__game as { notice(text: string): void } | undefined;
  g?.notice('No combat units yet: build some at your Forward Base');
}
function disarmCard(): void {
  (window as { __game?: GameController }).__game?.crisis?.disarm();
}

/** The army leaves with Attack and is destroyed on the way, with money in the bank: the most buttons the orders ever have. */
function sendArmy(): void {
  (window as { __game?: GameController }).__game?.attackWithArmy(true);
}
function loseArmy(): void {
  const g = (window as { __game?: GameController }).__game;
  if (!g) return;
  const sim = g.sim as unknown as { damage(t: Entity, n: number, source: null, by: null, ignoreArmor: boolean): void };
  g.sim.getPlayer(g.localNationId!).credits = 60_000;
  for (const id of (g as unknown as { attackGroup: number[] }).attackGroup) {
    const e = g.sim.getEntity(id);
    if (e && e.hp > 0) sim.damage(e, 1e7, null, null, true);
  }
}

/** Steps of a real war: the price of an order is at its end. */
const STEPS = [
  ['order', 'Set the war aim: build a coalition', false],
  ['fifty', 'Ask Saudi Arabia for its bases and buy goodwill now', false],
  ['send', 'Send 12 drones to Saudi air base: about 6 get through. Saudi Arabia: goodwill -4', false],
  ['long', 'Send 6 ballistic missiles to Turkmenistan air base: about 5 get through. Turkmenistan: goodwill -4', false],
  ['deal', 'Pay for the bases in Saudi Arabia: -$400 now, goodwill +6, -4 if you do not answer', false],
  ['wait', 'Open strait: bring more ships', true],
  ['wait-long', 'Loading a larger wave: Khorramabad garrison would stop most of 12 ballistic missiles', true],
] as const;

/** The sentence in the line of Field orders, in px. */
function orderSize(): { width: number; height: number } {
  const { width = 0, height = 0 } = document.querySelector('[aria-label="Field orders"] button[aria-expanded]')?.getBoundingClientRect() ?? {};
  return { width, height };
}

/** When the HUD and the first order can first be pressed, ms after the page began. */
function watchOrder(): void {
  const seen: Record<string, number> = {};
  (window as unknown as { __seen: Record<string, number> }).__seen = seen;
  const open = (e: Element | null | undefined) => {
    const r = e?.getBoundingClientRect();
    return !!r?.width && !!document.elementFromPoint((r.left + r.right) / 2, (r.top + r.bottom) / 2)?.closest('button')?.isSameNode(e!.closest('button'));
  };
  const look = () => {
    if (!seen.hud && [...document.querySelectorAll('button')].some((b) => b.textContent?.trim() === 'Build' && !b.closest('[aria-label="Field orders"]') && open(b))) seen.hud = performance.now();
    if (!seen.order && open(document.querySelector('[aria-label="Field orders"] button'))) seen.order = performance.now();
    if (!seen.hud || !seen.order) requestAnimationFrame(look);
  };
  requestAnimationFrame(look);
}
/** Counts how often the page asks to keep the screen on, and how often it still does. */
function countWakeLocks(): void {
  const wake = { asked: 0, held: 0 };
  (window as unknown as { __wake: typeof wake }).__wake = wake;
  const held = new Set<() => void>();
  // As the browser does it: a hidden page loses the lock.
  document.addEventListener('visibilitychange', () => document.visibilityState === 'hidden' && [...held].forEach((drop) => drop()), true);
  const request = async () => {
    wake.asked++;
    wake.held++;
    const lock = { released: false, release: async () => drop() };
    const drop = () => {
      if (lock.released) return;
      lock.released = true;
      wake.held--;
      held.delete(drop);
    };
    held.add(drop);
    return lock;
  };
  Object.defineProperty(navigator, 'wakeLock', { value: { request } });
}
function setHidden(hidden: boolean): void {
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => (hidden ? 'hidden' : 'visible') });
  document.dispatchEvent(new Event('visibilitychange'));
}
function pauseGame(): void {
  (window as { __game?: GameController }).__game?.togglePause();
}
/** The gesture that the phone's hint asks for now. */
function hintSaid(): string | null {
  return document.querySelector('[aria-label="Close hint"]')?.parentElement?.querySelector('[role="status"]')?.textContent ?? null;
}
/** A unit of the player that a finger can reach, and bare ground beside it, on the screen. */
function reachable(): { unit: { x: number; y: number }; ground: { x: number; y: number } } | null {
  const g = (window as { __game?: GameController }).__game;
  const battle = g?.views.battle;
  if (!g || !battle) return null;
  const free = (p: { x: number; y: number } | null) => !!p && document.elementFromPoint(p.x, p.y)?.tagName === 'CANVAS';
  const mine = g.sim.state.entities.filter((e) => e.ownerId === g.localNationId);
  for (const e of mine) {
    if (e.kind !== 'unit' || e.typeId === 'harvester') continue;
    const unit = battle.toScreen(e.x / 256, e.y / 256);
    if (!free(unit)) continue;
    for (const [dx, dy] of [[0, 4], [4, 0], [0, -4], [-4, 0], [5, 5], [-5, -5], [0, 9], [9, 0], [7, 7], [-7, 7], [10, 4], [4, 10]]) {
      const [x, y] = [e.x / 256 + dx, e.y / 256 + dy];
      const ground = battle.toScreen(x, y);
      // Under every unit: the word Drive hangs over one of them.
      if (free(ground) && mine.every((o) => o.kind !== 'unit' || (battle.toScreen(o.x / 256, o.y / 256)?.y ?? 0) < ground!.y - 20)) return { unit: unit!, ground: ground! };
    }
  }
  return null;
}

/** The battlefield has the focus, and whether it shows that. */
function ringed(): boolean | null {
  const map = document.activeElement;
  return map?.getAttribute('aria-label') === 'Battlefield' ? getComputedStyle(map).outlineStyle !== 'none' : null;
}

/** The live WebGL2 canvas of the battle loses its context, as when the driver restarts. */
function takeCard(): boolean {
  const g = (window as { __game?: GameController }).__game;
  const lose = g?.views.battle?.world.renderer.getContext().getExtension('WEBGL_lose_context');
  lose?.loseContext();
  return !!lose;
}

const t0 = performance.now();
const said = (text: string) => console.log(`${((performance.now() - t0) / 1000).toFixed(1).padStart(6)} s  ${text}`);

/** Sent to the page as source: counts what is given to the graphics card to draw. */
function countDraws(): void {
  const page = window as unknown as { __draws: number };
  page.__draws = 0;
  const gl = WebGL2RenderingContext.prototype as unknown as Record<string, (...a: unknown[]) => void>;
  for (const name of ['drawArrays', 'drawElements', 'drawArraysInstanced', 'drawElementsInstanced', 'drawRangeElements']) {
    const draw = gl[name];
    gl[name] = function (this: unknown, ...a: unknown[]) {
      page.__draws++;
      return draw.apply(this, a);
    };
  }
}
const drawsNow = (page: Page): Promise<{ draws: number; ms: number }> => page.evaluate('({ draws: window.__draws, ms: performance.now() })');

class Tab {
  readonly errors: string[] = [];
  constructor(
    readonly name: string,
    readonly page: Page,
  ) {
    page.on('pageerror', (e) => this.errors.push(`uncaught: ${e.message}`));
    page.on('console', (c) => (c.type() === 'error' || c.text().includes('GL_INVALID')) && this.errors.push(c.text().slice(0, 400)));
  }

  see = (): Promise<Seen | null> => this.page.evaluate(`(${look.toString()})()`) as Promise<Seen | null>;
  run = <A extends readonly unknown[] = []>(f: (...a: A) => unknown, ...args: A): Promise<unknown> => this.page.evaluate(`(${f.toString()})(${args.map((a) => JSON.stringify(a)).join()})`);

  async until(what: string, ok: (s: Seen) => unknown, ms = 10_000): Promise<Seen> {
    let s: Seen | null = null;
    for (const end = Date.now() + ms; Date.now() < end; await sleep(80)) {
      s = await this.see().catch(() => null);
      if (s && ok(s)) return s;
    }
    throw new Failure(`waited ${ms / 1000} s for ${what}: ${JSON.stringify(s)}`);
  }

  async start(query: Record<string, string>): Promise<void> {
    await this.page.goto(`${ORIGIN}/skirmish?${new URLSearchParams({ country: 'usa', mode: 'ffa', ...query })}`, { waitUntil: 'load' });
    await this.page.getByRole('button', { name: 'Start battle' }).click({ timeout: 20_000 });
  }

  /** Shift lands at once. The flight begins a frame after the world is drawn, and a press before that skips nothing. */
  async skipFlight(): Promise<void> {
    await this.until('the battlefield', (s) => s.drawing && s.opened, 40_000);
    await this.page.keyboard.press('Shift');
    await this.until('the base', (s) => !s.opening, 1500);
  }

  async ride(): Promise<Seen> {
    await this.page.keyboard.press('v');
    return this.until('a ride', (s) => s.riding !== null && s.mode === 'third', 5000);
  }

  /** Mean and spread of the brightness (0..255) of what the player sees in the middle of the screen. */
  async light(): Promise<{ mean: number; spread: number }> {
    const png = (await this.page.screenshot({ clip: { x: 340, y: 160, width: 600, height: 360 } })).toString('base64');
    return this.page.evaluate(`(async () => {
      const i = new Image(); i.src = 'data:image/png;base64,${png}'; await i.decode();
      const c = new OffscreenCanvas(150, 90).getContext('2d'); c.drawImage(i, 0, 0, 150, 90);
      const d = c.getImageData(0, 0, 150, 90).data; let s = 0, q = 0; const n = d.length / 4;
      for (let k = 0; k < d.length; k += 4) { const v = 0.2126 * d[k] + 0.7152 * d[k + 1] + 0.0722 * d[k + 2]; s += v; q += v * v; }
      return { mean: s / n, spread: Math.sqrt(Math.max(0, q / n - (s / n) ** 2)) };
    })()`);
  }

  /** Of a page that countDraws was sent to. */
  async drawsPerSecond(): Promise<number> {
    const a = await drawsNow(this.page);
    await sleep(2500);
    const b = await drawsNow(this.page);
    return ((b.draws - a.draws) * 1000) / (b.ms - a.ms);
  }

  async readable(what: string, least = 12): Promise<void> {
    const { mean, spread } = await this.light();
    said(`${this.name}: ${what}: brightness ${mean.toFixed(0)}, spread ${spread.toFixed(0)}`);
    check(mean > least && mean < 235 && spread > 4, `${what} cannot be read: brightness ${mean.toFixed(0)}, spread ${spread.toFixed(1)}`);
  }

  /** A button of a results card, which ignores presses for its first half second. */
  async choose(name: string): Promise<void> {
    const button = this.page.getByRole('button', { name }).first();
    await button.waitFor({ timeout: 10_000 });
    await sleep(700);
    await button.click({ timeout: 5000 });
  }

  async home(): Promise<void> {
    await this.choose('Main menu');
    await this.page.waitForURL((u) => !u.pathname.startsWith('/play/'), { timeout: 15_000 });
    await sleep(1500);
    check((await this.see()) === null, 'the match goes on after the player left it');
  }

  /** The Drones button at every size: at rest with its question beside it, while it aims, and with a team selected. */
  async dronesFit(sizes: readonly (readonly [number, number])[]): Promise<void> {
    for (const [width, height] of sizes) {
      await this.page.setViewportSize({ width, height });
      await sleep(700);
      for (const state of ['at rest', 'aiming', 'a team selected']) {
        if (state !== 'at rest') await this.run(droneButton, state === 'aiming');
        await sleep(400);
        const wrong = (await this.run(misfits)) as string[];
        await this.shot(`fit-${width}x${height}-${state.replaceAll(' ', '-')}`);
        check(!wrong.length, `drones, ${state}, ${width}x${height}: ${wrong.join('; ')}`);
      }
      await this.run(droneButton, null);
    }
  }

  async shot(name: string): Promise<void> {
    if (SHOTS) await this.page.screenshot({ path: path.join(SHOTS, `${this.name}-${name}.png`) });
  }
}

/** Battles of this page have FPV drones, before new battles do (MatchConfig.drones). */
/** A gamepad that a case presses: `__pad.buttons[0]`. */
const TEST_PAD = `window.__pad = { connected: true, mapping: 'standard', id: 'test', index: 0, axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })) };
  Object.defineProperty(navigator, 'getGamepads', { value: () => [window.__pad] });`;

const WITH_DRONES = `{ const set = Storage.prototype.setItem;
  Storage.prototype.setItem = function (k, v) {
    try { const s = JSON.parse(v); if (s && s.config && s.bots) { s.config.drones = true; v = JSON.stringify(s); } } catch {}
    return set.call(this, k, v);
  }; }`;

/** Two Drone Teams at the base; an enemy tank in their reach and one of ours that sees it; and an enemy team at a harvester of ours. */
function stageDrones(): { target: number; harvester: number; hunter: number } | null {
  const g = (window as { __game?: GameController }).__game;
  const me = g?.sim.findPlayer(g.localNationId);
  const foe = g?.sim.state.players.find((p) => p.id !== g.localNationId);
  const home = g?.sim.state.entities.find((e) => e.kind === 'structure' && e.ownerId === g.localNationId);
  if (!g || !me || !foe || !home) return null;
  const { width, height } = g.sim.state;
  const sim = g.sim as unknown as { spawnUnitNear(p: unknown, d: unknown, near: { x: number; y: number; tileW: number; tileH: number }): Entity };
  const [dx, dy] = [width / 2 - home.x / 256, height / 2 - home.y / 256].map((v, _i, a) => v / Math.hypot(a[0], a[1]));
  const put = (p: typeof me, id: string, far: number, aside: number): Entity => {
    const e = sim.spawnUnitNear(p, p.techTree.units[id], { x: home.x + (dx * far - dy * aside) * 256, y: home.y + (dy * far + dx * aside) * 256, tileW: 1, tileH: 1 });
    return Object.assign(e, { holdPosition: true, maxHp: 1e6, hp: 1e6, order: 'idle' });
  };
  // The bot would drive what is staged away.
  (g as unknown as { host: { bots: unknown[] } }).host.bots.length = 0;
  me.credits = foe.credits = 50_000;
  put(me, 'drone_team', 5, -2);
  put(me, 'drone_team', 5, 2);
  const target = put(foe, 'light_tank', 15, 0);
  put(me, 'engineer', 12, 2);
  const harvester = put(me, 'harvester', 7, 9);
  const hunter = put(foe, 'drone_team', 26, 9);
  put(foe, 'engineer', 11, 11);
  g.centerOnTile(target.x / 256, target.y / 256);
  return { target: target.id, harvester: harvester.id, hunter: hunter.id };
}

/** Where this unit is on the screen, what stands at it before a press, how many drones of ours are in the air, how many of theirs we see, and what we have been told. */
/** The enemy in sight nearest to the middle of the picture. */
function foeInView(): number {
  const g = (window as { __game?: GameController }).__game as unknown as { sim: GameController['sim']; localNationId: string; cam: GameController['cam']; unitScreenPos(e: Entity): { x: number; y: number } };
  const vis = g.sim.getVisibility(g.localNationId);
  const far = (e: Entity) => { const p = g.unitScreenPos(e); return Math.hypot(p.x - g.cam.viewW / 2, p.y - g.cam.viewH / 2); };
  const foes = g.sim.state.entities.filter((e) => e.kind === 'unit' && e.hp > 0 && !e.flight && e.ownerId !== g.localNationId && g.sim.findPlayer(e.ownerId) && vis[(e.y >> 8) * g.sim.state.width + (e.x >> 8)] === 2);
  return foes.sort((a, b) => far(a) - far(b))[0]?.id ?? -1;
}
function droneState(id: number): { x: number; y: number; says: string | null; aloft: number; coming: number; told: string[] } {
  const g = (window as { __game?: GameController }).__game as unknown as {
    sim: GameController['sim'];
    localNationId: string;
    unitScreenPos(e: Entity): { x: number; y: number };
    orderHover(): { says?: { text: string } } | null;
    audio: { alerts: { text: string }[] };
  };
  const e = g.sim.getEntity(id);
  const at = e ? g.unitScreenPos(e) : { x: -1, y: -1 };
  const flying = g.sim.state.entities.filter((o) => o.flight && !o.flight.end);
  const ours = flying.filter((o) => o.ownerId === g.localNationId).length;
  return { ...at, says: g.orderHover()?.says?.text ?? null, aloft: ours, coming: flying.filter((o) => o.ownerId !== g.localNationId && g.sim.getVisibility(g.localNationId)[(o.y >> 8) * g.sim.state.width + (o.x >> 8)] === 2).length, told: g.audio.alerts.map((a) => a.text) };
}

function jamTarget(id: number): void {
  const g = (window as { __game?: GameController }).__game;
  const e = g?.sim.getEntity(id);
  const foe = g?.sim.state.players.find((p) => p.id === e?.ownerId);
  if (!g || !e || !foe) return;
  const sim = g.sim as unknown as { spawnUnitNear(p: unknown, d: unknown, near: object): Entity };
  Object.assign(sim.spawnUnitNear(foe, foe.techTree.units.air_guard, { x: e.x, y: e.y, tileW: 1, tileH: 1 }), { holdPosition: true, maxHp: 1e6, hp: 1e6 });
}

function huntHarvester(hunter: number, harvester: number): void {
  const e = (window as { __game?: GameController }).__game?.sim.getEntity(hunter);
  if (e) Object.assign(e, { order: 'attack', targetId: harvester, cooldown: 0, launches: undefined });
}

/** The Drones button aims, or a team is selected instead; null = neither. */
function droneButton(aims: boolean | null): void {
  const g = (window as { __game?: GameController }).__game;
  if (!g) return;
  g.aimDrones(aims === true);
  g.clearSelection();
  if (aims === false) (g as unknown as { selection: Set<number> }).selection.add(g.sim.state.entities.find((e) => e.typeId === 'drone_team' && e.ownerId === g.localNationId)!.id);
  g.refreshHud();
}

function lookAtUnit(id: number): void {
  const g = (window as { __game?: GameController }).__game;
  const e = g?.sim.getEntity(id);
  if (g && e) g.centerOnTile(e.x / 256, e.y / 256);
}

/** To the side of the map that is far from the base. */
function lookAway(): void {
  const g = (window as { __game?: GameController }).__game;
  const home = g?.sim.state.entities.find((e) => e.kind === 'structure' && e.ownerId === g.localNationId);
  if (g && home) g.centerOnTile(g.sim.state.width - home.x / 256, g.sim.state.height - home.y / 256);
}

function inMiddle(id: number): boolean {
  const g = (window as { __game?: GameController }).__game as unknown as { sim: GameController['sim']; unitScreenPos(e: Entity): { x: number; y: number }; cam: { viewW: number; viewH: number } };
  const { x, y } = g.unitScreenPos(g.sim.getEntity(id)!);
  return Math.abs(x / g.cam.viewW - 0.5) < 0.3 && Math.abs(y / g.cam.viewH - 0.5) < 0.3;
}

/** The teams are ready again, or gone. */
function setTeams(ready: boolean): void {
  const g = (window as { __game?: GameController }).__game;
  for (const e of g?.sim.state.entities ?? []) if (e.typeId === 'drone_team' && e.ownerId === g!.localNationId) Object.assign(e, ready ? { cooldown: 0 } : { hp: 0 });
}

/** The card reads "Drone team: " and the nation's own name for it. */
const TEAM_CARD = /^Drone team:/;
const teamsOwned = `window.__game.sim.state.entities.filter((e) => e.typeId === 'drone_team' && e.hp > 0 && e.ownerId === window.__game.localNationId).length`;

/** As far out as a gamepad takes the command view (PAD_FARTHEST_ZOOM); the globe comes after it. */
function zoomOut(): void {
  const g = (window as { __game?: GameController }).__game as unknown as { cam: { viewW: number; viewH: number }; zoomAround(x: number, y: number, zoom: number): void } | undefined;
  g?.zoomAround(g.cam.viewW / 2, g.cam.viewH / 2, 0.35);
}

/** One drone from the button to the hit, then one that comes at us. */
async function playDrones(t: Tab, how: 'mouse' | 'touch' | 'flat' | 'pad'): Promise<() => Promise<void>> {
  const staged = (await t.run(stageDrones)) as ReturnType<typeof stageDrones>;
  check(staged, 'no battle to stage drones in');
  const state = () => t.run(droneState, staged.target) as Promise<ReturnType<typeof droneState>>;
  const wait = async (what: string, ok: (s: ReturnType<typeof droneState>) => boolean, ms = 15_000) => {
    for (const end = Date.now() + ms; Date.now() < end; await sleep(60)) {
      const s = await state();
      if (ok(s)) return s;
    }
    throw new Failure(`waited ${ms / 1000} s for ${what}: ${JSON.stringify(await state())}`);
  };
  const button = t.page.locator('[data-drones]').first();
  const padPress = async (n: number) => {
    await t.page.evaluate(`__pad.buttons[${n}] = { pressed: true, value: 1 }`);
    await sleep(150);
    await t.page.evaluate(`__pad.buttons[${n}] = { pressed: false, value: 0 }`);
    await sleep(150);
  };
  const press = (x: number, y: number) => (how === 'pad' ? padPress(0) : how === 'touch' ? t.page.touchscreen.tap(x, y) : t.page.mouse.click(x, y));
  await button.waitFor({ timeout: 5000 });
  check(/2\/2/.test((await button.textContent()) ?? ''), `the button reads "${await button.textContent()}"`);
  await sleep(700);
  await t.shot('1-ready');
  if (how === 'touch') await button.tap();
  // RB goes through what is ready: the powers, then the drones.
  else if (how === 'pad') for (let n = 0; n < 6 && !/Pick an enemy/.test((await button.textContent()) ?? ''); n++) await padPress(5);
  else await button.click();
  await sleep(300);
  const { x, y } = await state();
  if (how !== 'touch') {
    if (how !== 'pad') await t.page.mouse.move(x, y);
    await sleep(200);
    const now = await state();
    check(now.says === 'Gets through', `at the target stands "${now.says}"; the pointer is at ${x.toFixed()}, ${y.toFixed()} and the target at ${now.x.toFixed()}, ${now.y.toFixed()}`);
  }
  await t.shot('2-aimed');
  await press(x, y);
  await wait('a drone in the air after one press', (s) => s.aloft > 0, 3000);
  await sleep(900);
  await t.shot('3-flies');
  await wait('the word of the hit', (s) => s.told.some((w) => /^Drone (hit|destroyed) /.test(w)));
  await sleep(150);
  await t.shot('4-hit');
  const hunt = () => t.run(huntHarvester, staged.hunter, staged.harvester) as Promise<void>;
  if (how === 'pad') {
    // A jammer beside the target: the words turn, its circle is on the map, and the card says how many teams there may be.
    await t.run(jamTarget, staged.target);
    for (let n = 0; n < 6 && !/Pick an enemy/.test((await button.textContent()) ?? ''); n++) await padPress(5);
    await wait('the forecast beside a jammer', (s) => s.says === 'Will be jammed', 5000);
    await sleep(300);
    await t.shot('5-jammed');
    await padPress(1);
    await t.page.keyboard.press('z');
    await t.page.getByRole('tab', { name: /^Infantry/ }).first().click({ timeout: 5000 });
    const card = t.page.getByRole('button', { name: TEAM_CARD }).first();
    await card.waitFor({ timeout: 5000 });
    await sleep(400);
    await t.shot('6-card');
    check(/2 of \d/.test((await card.textContent()) ?? ''), `the card of the Drone Team reads "${await card.textContent()}"`);
    return hunt;
  }
  // Told while he looks elsewhere: a press on the warning goes there.
  await t.run(lookAway);
  await hunt();
  await wait('the warning', (s) => s.told.some((w) => /^Drone at Harvester/.test(w)), 20_000);
  const warning = t.page.getByRole('button', { name: /^Drone at Harvester/ }).first();
  if (how === 'touch') await warning.tap({ timeout: 3000 });
  else await warning.click({ timeout: 3000 });
  for (const end = Date.now() + 3000; !(await t.run(inMiddle, staged.harvester)); await sleep(60)) check(Date.now() < end, 'a press on the warning does not go to the harvester');
  await sleep(600);
  await t.shot('5-hunted');
  await t.page.getByRole('button', { name: /^3 sent\. Again\?/ }).waitFor({ timeout: 60_000 });
  if (how === 'touch') {
    // A finger is told that it would be jammed, and only a second tap sends it.
    await t.run(jamTarget, staged.target);
    await t.run(lookAtUnit, staged.target);
    await t.run(setTeams, true);
    await sleep(1200);
    const before = (await state()).aloft;
    await button.tap();
    await sleep(300);
    const at = await state();
    await press(at.x, at.y);
    await t.page.getByText(/tap again to send it all the same/).first().waitFor({ timeout: 3000 });
    await sleep(500);
    await t.shot('6-tap-again');
    check((await state()).aloft === before, 'one tap sends a drone that will be jammed');
    const again = await state();
    await press(again.x, again.y);
    await wait('a drone after the second tap', (s) => s.aloft === before + 1, 3000);
  }
  return hunt;
}

/** The same from as high as the view goes: what is in the air is still found. */
async function dronesFromAbove(t: Tab, hunt: () => Promise<void>, sizes: readonly (readonly [number, number])[]): Promise<void> {
  for (const [width, height] of sizes) {
    await t.page.setViewportSize({ width, height });
    await sleep(700);
    await t.run(zoomOut);
    await hunt();
    // It is seen as it leaves, then flies through the fog.
    await sleep(1800);
    for (const end = Date.now() + 25_000; !((await t.run(droneState, 0)) as ReturnType<typeof droneState>).coming; await sleep(60)) check(Date.now() < end, `${width}x${height}: no more drones come`);
    await sleep(150);
    await t.shot(`above-${width}x${height}`);
  }
}

/** What each kind of trouble may end a flight with. A target in smoke is lost, and the drone circles until something else ends it. */
const ENDED: Readonly<Record<Trouble, readonly string[]>> = { none: ['hit'], jam: ['jammed'], guns: ['shot'], smoke: ['battery', 'far', 'slipped'], far: ['far'], miss: ['slipped'], crew: ['crew'], battery: ['battery'], stopped: ['stopped'] };

/** A drone flown by hand: one press is one drone whatever the finger does, it hits, and each way to lose it is told for what it was. */
async function playPilot(t: Tab, hand: 'mouse' | 'thumb' | 'pad', spoiled: readonly Trouble[], sizes: readonly (readonly [number, number])[]): Promise<void> {
  const f = new Flights(t, hand);
  await f.stage();
  await f.wait('the team to be ready', (s) => s.word === 'LAUNCH', 5000);
  await sleep(1600);
  await t.shot('1-team');
  await f.launch(3);
  await sleep(700);
  const up = await f.look();
  check(up.aloft === 1, `${up.aloft} drones after three quick presses`);
  await t.shot('2-off');
  await f.robot();
  await f.wait('the box to lock', (s) => s.to < 1.9 || s.phase !== 'flight', 25_000);
  await t.shot('3-near');
  await f.wait('the press to count', (s) => s.committed || s.phase !== 'flight', 10_000);
  await t.shot('4-committed');
  const hit = await f.wait('the view from above', (s) => s.phase === 'above', 10_000);
  await sleep(250);
  await t.shot('5-above');
  check(hit.why === 'hit' && /^Drone hit /.test(hit.line), `the first flight ended with ${hit.why}: "${hit.line}"`);
  const flights = await f.fly(FLIGHTS, 7);
  said(`${t.name}: ${flights.filter((w) => w.startsWith('hit')).length} of ${flights.length} hit (${flights.join(', ')})`);
  check(flights.filter((w) => w.startsWith('hit')).length >= FLIGHTS * 0.7, `of ${flights.length} flights: ${flights.join(', ')}`);
  for (const how of spoiled) {
    await f.wait('the team', (s) => s.phase === 'team', 10_000);
    await f.stage(how === 'far' ? 24 : 15, 'light_tank');
    await f.wait('a team that is ready', (s) => s.phase === 'team' && s.word === 'LAUNCH', 6000);
    await f.launch();
    await f.robot(5, 'straight', how === 'far');
    await f.set('__strike', how === 'miss');
    if (how === 'miss') await f.wait('the strike', (s) => s.committed, 25_000);
    else await sleep(1200);
    if (how !== 'none' && how !== 'far') await f.spoil(how);
    await f.wait('something to be wrong', (s) => s.noise > 1 || s.phase !== 'flight' || s.committed || how === 'smoke', 30_000);
    await sleep(how === 'smoke' ? 700 : 0);
    await t.shot(`6-${how}-a`);
    const end = await f.wait('the end', (s) => s.phase === 'above', 30_000);
    await sleep(250);
    await t.shot(`6-${how}-b`);
    said(`${t.name}: ${how}: ${end.why}, "${end.line}"`);
    check(end.why && ENDED[how].includes(end.why) && end.line, `${how}: it ended with ${end.why}, "${end.line}"`);
  }
  // News from home, and the one key that goes there. The drone flies on by itself.
  await f.wait('the team', (s) => s.phase === 'team', 10_000);
  await f.stage(24);
  await f.wait('a team that is ready', (s) => s.phase === 'team' && s.word === 'LAUNCH', 6000);
  await f.launch();
  await f.alarm();
  await sleep(300);
  await t.shot('7-alarm');
  if (hand === 'mouse') await t.page.keyboard.press('g');
  else if (hand === 'thumb') await t.page.getByRole('button', { name: 'Base under attack' }).tap();
  else {
    await t.page.evaluate('__pad.buttons[4] = { pressed: true, value: 1 }');
    await sleep(150);
    await t.page.evaluate('__pad.buttons[4] = { pressed: false, value: 0 }');
  }
  await f.wait('the view of the base', (s) => !s.riding && s.fromHome < 0.4, 5000);
  // The order to let go takes as long as any other.
  await f.wait('the drone to be let go', (s) => s.driven === null, 1000);
  await sleep(700);
  const home = await f.look();
  check(home.aloft === 1 && home.driven === null, `after going home ${home.aloft} drones fly and ${home.driven} is driven`);
  await t.shot('8-home');
  for (const [width, height] of sizes) {
    await t.page.setViewportSize({ width, height });
    await f.stage(20);
    await f.wait('a team that is ready', (s) => s.phase === 'team' && s.word === 'LAUNCH', 6000);
    await sleep(600);
    const wrong = [...((await t.run(misfits)) as string[])];
    await t.shot(`fit-${width}x${height}-team`);
    await f.launch();
    await f.robot();
    await f.alarm();
    await sleep(700);
    wrong.push(...((await t.run(misfits)) as string[]));
    await t.shot(`fit-${width}x${height}-flight`);
    await f.wait('the view from above', (s) => s.phase === 'above', 30_000);
    await sleep(250);
    wrong.push(...((await t.run(misfits)) as string[]));
    await t.shot(`fit-${width}x${height}-above`);
    check(!wrong.length, `flying, ${width}x${height}: ${wrong.join('; ')}`);
  }
  // The report counts them.
  await t.run(winNow);
  await sleep(2500);
  await t.page.keyboard.press('Enter');
  const line = t.page.getByText(/^Your FPV drones: \d+ launched, \d+ hit, \d+ shot down\.$/).first();
  await line.waitFor({ timeout: 20_000 });
  await line.scrollIntoViewIfNeeded();
  await sleep(500);
  await t.shot('9-report');
  said(`${t.name}: ${await line.textContent()}`);
}

interface Case {
  graphics: string;
  still?: boolean;
  noWebGL?: boolean;
  touch?: boolean;
  play(t: Tab): Promise<void>;
}

const CASES: Record<string, Case> = {
  flat: {
    graphics: 'auto',
    noWebGL: true,
    async play(t) {
      await t.page.addInitScript(TEST_PAD);
      await t.start({ map: 'deu', ai: 'russia:easy' });
      await t.until('the 2D battle to run', (s) => !s.threeD && s.tick > 40, 40_000);
      await t.readable('the 2D battlefield');
      await t.shot('1-battle');
      for (const key of ['v', 'o']) await t.page.keyboard.press(key);
      await t.page.evaluate('__pad.buttons[0] = { pressed: true, value: 1 }');
      check((await t.see())?.riding === null, 'a unit is ridden without a 3D view');
      await t.shot('2-asked-for-3d');
      await t.run(fell);
      await t.until('the defeat', (s) => s.phase === 'finished');
      // The word before the report, which stays for 2.5 s, is skipped with a gamepad, but not by a button still held from the battle.
      const report = t.page.getByRole('heading', { name: /defeat/i }).first();
      await sleep(1000);
      check(!(await report.isVisible()), 'the report does not wait for the word before it');
      await t.page.evaluate('__pad.buttons[0] = { pressed: false, value: 0 }');
      await sleep(100);
      await t.page.evaluate('__pad.buttons[0] = { pressed: true, value: 1 }');
      await report.waitFor({ timeout: 700 });
      await t.shot('3-defeat');
      await t.home();
    },
  },
  snow: {
    graphics: 'low',
    still: true,
    async play(t) {
      await t.start({ map: 'rus', ai: 'china:easy', weather: 'snow', time: 'night' });
      await t.until('the battlefield', (s) => s.drawing, 40_000);
      const landed = await t.until('the base', (s) => s.tick > 20);
      check(!landed.opening && !landed.away, 'the view flies down from orbit although motion is reduced');
      await t.readable('a snowy night from above');
      await t.shot('1-command');
      await t.ride();
      await sleep(1500);
      await t.readable('a snowy night in third person');
      await t.shot('2-third');
      await t.page.keyboard.press('v');
      await t.until('first person', (s) => s.mode === 'first', 3000);
      await sleep(700);
      await t.readable('a snowy night in first person');
      await t.shot('3-first');
      // Away with the browser's Back, a key still down.
      await t.page.keyboard.down('w');
      await sleep(400);
      await t.page.evaluate('history.back()');
      const leave = t.page.getByRole('alertdialog').getByRole('button', { name: 'Leave battle' });
      await leave.waitFor({ timeout: 5000 });
      await t.until('the mouse to be free under the question', (s) => !s.locked, 2000);
      await t.shot('4-leaving');
      await leave.click();
      await t.page.keyboard.up('w');
      await t.home();
      check(!(await t.page.evaluate('!!document.pointerLockElement')), 'the mouse is still captured after leaving');
    },
  },
  night: {
    graphics: 'medium',
    async play(t) {
      await t.start({ map: 'rus', ai: 'china:easy', weather: 'snow', time: 'night' });
      await t.skipFlight();
      await t.until('the base', (s) => !s.opening);
      await sleep(800);
      await t.readable('the base');
      await t.shot('1-command');
      await t.ride();
      await sleep(1500);
      await t.readable('third person');
      await t.shot('2-third');
    },
  },
  still: {
    graphics: 'medium',
    async play(t) {
      await t.page.addInitScript(countDraws);
      await t.start({ map: 'deu', ai: 'russia:easy' });
      await t.skipFlight();
      await sleep(2000);
      const running = await t.drawsPerSecond();
      const least = (what: string, n: number) => {
        said(`still: ${what}: ${n.toFixed(0)} draw calls a second, running ${running.toFixed(0)}`);
        check(n > 0 && n < running / 4, `${what}: ${n.toFixed(0)} draw calls a second of ${running.toFixed(0)} in the running battle`);
      };
      await t.page.keyboard.press('p');
      await sleep(2000);
      const held = await t.see();
      least('paused', await t.drawsPerSecond());
      await t.shot('1-paused');
      await t.page.keyboard.down('ArrowRight');
      const moved = await t.drawsPerSecond();
      await t.page.keyboard.up('ArrowRight');
      check(moved > running / 2, `the paused map moves at ${moved.toFixed(0)} draw calls a second of ${running.toFixed(0)}`);
      check((await t.see())?.tick === held?.tick, 'the battle went on while it was paused');
      await t.page.keyboard.press('p');
      await t.until('the battle to go on', (s) => s.tick > (held?.tick ?? 0) + 5, 2000);
      await t.page.keyboard.press('Escape');
      await sleep(2000);
      least('the menu open', await t.drawsPerSecond());
      await t.page.keyboard.press('Escape');
      await sleep(500);
      await t.run(fell);
      await t.page.getByRole('heading', { name: /defeat/i }).first().waitFor({ timeout: 20_000 });
      await sleep(3000);
      least('the results', await t.drawsPerSecond());
    },
  },
  again: {
    graphics: 'medium',
    async play(t) {
      const line = t.page.getByText('Press any key to land');
      const map = t.page.getByRole('button', { name: 'Build', exact: true }).first();
      const flight = async (which: string) => {
        await t.start({ map: 'deu', ai: 'russia:easy' });
        await t.until(`the ${which} flight`, (s) => s.drawing && s.opening, 40_000);
        const from = performance.now();
        await sleep(300);
        const seen = { line: await line.isVisible(), hud: await map.isVisible() };
        await t.shot(which);
        await t.until(`the ${which} landing`, (s) => !s.opening, 6000);
        return { ...seen, ms: performance.now() - from };
      };
      const [first, second] = [await flight('first'), await flight('second')];
      said(`again: the flights took ${first.ms.toFixed(0)} and ${second.ms.toFixed(0)} ms`);
      check(first.line && !first.hud, 'the first flight does not say how to land, or has the HUD over it');
      check(!second.line && second.hud, 'the second flight has no HUD, or still explains itself');
      check(second.ms < 1800 && first.ms - second.ms > 1200, `the second flight is not short: ${second.ms.toFixed(0)} ms after ${first.ms.toFixed(0)}`);
    },
  },
  lost: {
    graphics: 'medium',
    async play(t) {
      await t.start({ map: 'deu', ai: 'russia:easy' });
      // On the way in, before the first picture.
      await t.until('the 3D view to be built', (s) => s.threeD, 40_000);
      check(!(await t.see())?.drawing, 'too late to lose the card while loading');
      await t.run(takeCard);
      await t.until('the battlefield after a loss on the way in', (s) => s.drawing && s.tick > 5, 40_000);
      said('lost: 3D is back after a loss while loading');
      await t.page.keyboard.press('Shift');
      await t.until('the base', (s) => !s.opening);
      // The second loss within a minute of the first: 2D, until the player asks.
      await t.ride();
      await sleep(1200);
      await t.run(takeCard);
      const flat = await t.until('2D after a second loss', (s) => !s.threeD, 5000);
      await t.until('the battle to go on in 2D', (s) => s.tick > flat.tick + 20);
      check((await t.see())?.locked === false, 'the mouse is still captured in 2D');
      await t.readable('the 2D battlefield after the loss');
      await t.shot('1-flat');
      await t.page.getByRole('button', { name: 'Try 3D again' }).click({ timeout: 5000 });
      await t.until('3D when asked for', (s) => s.drawing, 40_000);
      const ride = await t.ride();
      await t.page.keyboard.press('v');
      await t.until('first person', (s) => s.mode === 'first', 3000);
      said('lost: 2D after the second, 3D again when asked for');
      // More than a minute later a loss is a first one again.
      await t.page.evaluate('{ const now = performance.now.bind(performance); performance.now = () => now() + 61_000; }');
      await sleep(500);
      await t.run(takeCard);
      const back = await t.until('the ride after a loss', (s) => s.drawing && s.riding !== null, 40_000);
      check(back.riding === ride.riding && back.mode === 'first', `the player was in first person on ${ride.riding} and is in ${back.mode} on ${back.riding}`);
      await sleep(800);
      await t.readable('first person after the loss');
      await t.shot('2-back');
    },
  },
  small: {
    graphics: 'low',
    touch: true,
    async play(t) {
      const fits = async (what: string) => {
        await sleep(600);
        const wrong = (await t.run(misfits)) as string[];
        check(!wrong.length, `${what}: ${wrong.join('; ')}`);
      };
      const press = (name: string | RegExp) => t.page.getByRole('button', { name, exact: true }).last().click({ timeout: 5000 });
      const sizes = [[844, 390], [667, 375], [640, 360], [390, 844], [360, 740], [1024, 768]] as const;
      await t.page.setViewportSize({ width: 844, height: 390 });
      await t.start({ map: 'deu', ai: 'russia:easy' });
      await t.until('the battlefield', (s) => s.drawing && s.tick > 5 && !s.opening && !s.away, 60_000);
      await t.run(arm);
      const walk = async (what: string, key: string, names: string[]) => {
        for (const name of names) {
          await t.page.keyboard.press(key);
          const at = (await t.run(focused)) as { name: string; seen: boolean };
          check(at.name.startsWith(name) && at.seen, `${what}: ${key} leads to "${at.name}"${at.seen ? '' : ', which is not all on the screen'}, not to "${name}"`);
        }
      };
      for (const [width, height] of [[360, 560], [375, 553], [360, 640], [375, 667], [667, 375], [844, 390], [1280, 560], [1280, 720]] as const) {
        const at = `the menu, ${width}x${height}`;
        await t.page.setViewportSize({ width, height });
        await sleep(300);
        await press('Menu');
        // The sound has a button of its own on a large screen.
        const sound = width < 1000 || height < 600;
        await walk(at, 'ArrowDown', [...(sound ? ['Sound is off'] : []), 'All controls', 'Game speed', 'Graphics', 'Full screen', 'Look speed', 'Damage numbers', 'Fire with the', 'Leave battle']);
        if (sound) {
          await walk(at, 'ArrowUp', ['Fire with the', 'Damage numbers', 'Look speed', 'Full screen', 'Graphics', 'Game speed', 'All controls', 'Sound is off']);
          await t.page.keyboard.press('Enter');
          await t.page.keyboard.press('Enter');
          await sleep(200);
          const cut = (await t.run(soundCut)) as number;
          check(cut === 0, `${at}: ${cut} px of the sound settings are cut off`);
          await walk(`${at}, with the sound settings`, 'ArrowDown', ['Music', 'Effects', 'Voice', 'Interface', 'Play in background']);
          await walk(`${at}, with the sound settings`, 'ArrowUp', ['Interface', 'Voice', 'Effects', 'Music', 'Master', 'Reset', 'Turn sound off']);
          await t.shot(`menu-${width}x${height}`);
          await t.page.keyboard.press('Enter');
        }
        await press('Leave battle');
        await t.page.getByRole('alertdialog').waitFor({ timeout: 3000 });
        await t.page.keyboard.press('Escape');
        await t.page.getByRole('alertdialog').waitFor({ state: 'detached', timeout: 3000 });
      }
      for (const hand of ['', ' left-handed']) {
        await t.page.setViewportSize({ width: 844, height: 390 });
        await press('Menu');
        await press(`Fire with the ${hand ? 'left' : 'right'} thumb`);
        await press('Menu');
        for (const [width, height] of sizes) {
          const at = `${width}x${height}${hand}`;
          await t.page.setViewportSize({ width, height });
          await fits(`command, ${at}`);
          if (width < 1000) {
            await press(/^Army/);
            await fits(`an army selected, ${at}`);
            await press('Map');
            await t.run(announce);
            await fits(`the map open, ${at}`);
            await t.shot(`map-${at.replace(' ', '-')}`);
            await press('Map');
            await press('Build');
            await fits(`the build cards open, ${at}`);
            await press('Close the build cards');
          }
          await t.page.keyboard.press('v');
          await t.until('a ride', (s) => s.riding !== null && s.mode === 'third', 5000);
          await fits(`riding, ${at}`);
          if (height < 500) {
            const end = (await t.run(noticeEnd)) as number;
            check(end <= 204, `riding, ${at}: a notice reaches ${end.toFixed(0)} px, over the danger warning`);
            await t.run(warnLong);
            await t.page.getByRole('button', { name: /^United Kingdom: major attack/ }).first().waitFor({ timeout: 3000 });
            await sleep(500);
            const told = (await t.run(columnMisfits)) as string[];
            await t.shot(`notice-${at.replace(' ', '-')}`);
            await t.run(hush);
            await t.page.getByRole('button', { name: /^United Kingdom: major attack/ }).first().waitFor({ state: 'detached', timeout: 3000 });
            await sleep(500);
            const ordered = (await t.run(columnMisfits)) as string[];
            check(!told.length && !ordered.length, `riding, ${at}: ${[...told, ...ordered].join('; ')}`);
          }
          if (width < 1000) {
            await press('Whole map');
            await t.run(announce);
            await t.page.getByRole('button', { name: /^Supply drop soon/ }).first().waitFor({ timeout: 3000 });
            await fits(`the whole map while riding, ${at}`);
            await t.shot(`ride-map-${at.replace(' ', '-')}`);
            await press('Close');
          }
          await t.page.keyboard.press('Escape');
          await t.until('the command view', (s) => s.riding === null && !s.away, 8000);
        }
      }
    },
  },
  mouse: {
    graphics: 'low',
    async play(t) {
      await t.page.setViewportSize({ width: 720, height: 450 });
      await t.start({ map: 'deu', ai: 'russia:easy' });
      await t.until('the battlefield', (s) => s.drawing && s.tick > 5 && !s.opening && !s.away, 60_000);
      await t.run(arm);
      await t.ride();
      const wrong: string[] = [];
      for (const [width, height] of [[720, 450], [640, 360], [800, 560]] as const) {
        await t.page.setViewportSize({ width, height });
        for (const [kind, name] of [['artillery', 'M142 HIMARS'], ['rocket_trooper', 'Missile troops'], ['hover_transport', 'Transport Hovercraft']] as const) {
          await t.run(callHelp, kind);
          await sleep(700);
          const { says, cut } = (await t.run(helpSaid)) as ReturnType<typeof helpSaid>;
          const at = `${width}x${height}, ${kind}`;
          if (says !== `Help ${name}` || cut) wrong.push(`${at}: the call for help says "${says}"${cut ? ', cut short' : ''}`);
          // With its key in the plate a long order takes a third line, and there is room for it.
          wrong.push(...((await t.run(columnMisfits)) as string[]).filter((w) => !/ takes 3 lines$/.test(w)).map((w) => `${at}: ${w}`), ...((await t.run(misfits)) as string[]).map((w) => `${at}: ${w}`));
          await t.shot(`${width}-${kind}`);
        }
        await t.run(callHelp, null);
      }
      check(!wrong.length, wrong.join('\n  '));
    },
  },
  phone: {
    graphics: 'low',
    touch: true,
    async play(t) {
      const cdp = await t.page.context().newCDPSession(t.page);
      const fingers = (type: 'touchStart' | 'touchMove' | 'touchEnd', ...touchPoints: { x: number; y: number }[]) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints });
      const tap = async ({ x, y }: { x: number; y: number }, ms = 60) => {
        await fingers('touchStart', { x, y });
        await sleep(ms);
        await fingers('touchEnd');
      };
      const middle = async (e: Locator) => {
        const b = (await e.boundingBox())!;
        return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
      };
      await t.page.addInitScript(`(${watchOrder.toString()})(); (${countWakeLocks.toString()})()`);
      const wrong: string[] = [];
      for (const [width, height] of [[390, 844], [844, 390]] as const) {
        const at = `${width}x${height}`;
        const hint = async (what: string, want: string | null) => {
          let says: unknown;
          for (const end = Date.now() + 3000; Date.now() < end; await sleep(100)) if ((says = await t.run(hintSaid)) === want) return;
          wrong.push(`${at}: ${what}, the hint says "${String(says)}" and not "${String(want)}"`);
        };
        await t.page.setViewportSize({ width, height });
        await t.start({ map: 'deu', ai: 'russia:easy,iran:easy,china:easy' });
        await t.until('the battlefield', (s) => s.drawing && s.tick > 5 && !s.opening && !s.away, 60_000);
        await t.page.waitForFunction('__seen.hud && __seen.order', undefined, { timeout: 30_000 });
        const { hud, order } = (await t.page.evaluate('__seen')) as { hud: number; order: number };
        said(`phone: ${at}: the HUD after ${(hud / 1000).toFixed(1)} s, the first order after ${(order / 1000).toFixed(1)} s`);
        if (order - hud > 1000) wrong.push(`${at}: the first order comes ${((order - hud) / 1000).toFixed(1)} s after the HUD`);
        await hint('at the start', TOUCH_LESSON_TEXT.pick);
        await t.shot(`${width}-1-start`);
        // Held sideways the first units stand behind the buttons: the player takes them with Army, which goes there.
        const army = height < 500;
        if (army) await tap(await middle(t.page.getByRole('button', { name: /^army/i }).first()));
        await sleep(800);
        const place = (await t.run(reachable)) as ReturnType<typeof reachable>;
        check(place, `${at}: no unit is in reach of a finger`);
        if (!army) await tap(place.unit);
        await hint('a unit tapped', TOUCH_LESSON_TEXT.send);
        await t.shot(`${width}-2-unit`);
        // The panel of the selection has come up: the ground that is bare now.
        const bare = (await t.run(reachable)) as ReturnType<typeof reachable>;
        check(bare, `${at}: no ground is free beside the unit`);
        await tap(bare.ground);
        await hint('the unit sent', TOUCH_LESSON_TEXT.drag);
        const { x, y } = bare.ground;
        await fingers('touchStart', { x, y });
        for (let i = 1; i <= 6; i++) await fingers('touchMove', { x: x - 5 * i, y });
        await fingers('touchEnd');
        await hint('the map dragged', TOUCH_LESSON_TEXT.pinch);
        const [mx, my] = [width / 2, height * 0.42];
        await fingers('touchStart', { x: mx - 30, y: my }, { x: mx + 30, y: my });
        for (let i = 1; i <= 6; i++) await fingers('touchMove', { x: mx - 30 - 3 * i, y: my }, { x: mx + 30 + 3 * i, y: my });
        await fingers('touchEnd');
        await hint('zoomed', TOUCH_LESSON_TEXT.hold);
        await tap({ x, y }, 600);
        await sleep(300);
        const says = String(await t.run(hintSaid));
        if (!says.startsWith('Destroy every enemy building')) wrong.push(`${at}: all gestures done, the hint says "${says}"`);
        await t.shot(`${width}-3-goal`);
        await t.page.waitForTimeout(11_000);
        await hint('ten seconds later', null);
        await t.shot(`${width}-4-later`);
        // The next phone is a newcomer's again.
        await t.page.evaluate(`localStorage.removeItem('rts.touchLessons')`);
      }
      // Three countdowns and the orders opened, with all their buttons, reach far down an upright phone.
      await t.page.setViewportSize({ width: 390, height: 844 });
      await t.run(arm);
      await t.run(threaten);
      await sleep(600);
      await t.run(sendArmy);
      await sleep(900);
      const more = t.page.locator('[aria-label="Field orders"] button[aria-expanded="false"]').first();
      if (await more.isVisible()) await tap(await middle(more));
      await sleep(500);
      await t.shot('orders-open');
      // The name of a weapon is there for a screen reader alone.
      wrong.push(...((await t.run(misfits)) as string[]).filter((w) => !/ is cut short$/.test(w)).map((w) => `390x844, the orders opened: ${w}`));
      // The dev server mounts every part of a page twice, so the battle may have asked twice by now.
      const first = Number(await t.page.evaluate('__wake.asked'));
      const wake = async (what: string, again: number, held: number) => {
        const asked = first + again;
        await sleep(600);
        const is = (await t.page.evaluate('__wake')) as { asked: number; held: number };
        if (is.asked !== asked || is.held !== held) wrong.push(`the screen, ${what}: asked for ${is.asked} times and held ${is.held}, not ${asked} and ${held}`);
      };
      await wake('the battle runs', 0, 1);
      await t.run(pauseGame);
      await wake('paused', 0, 0);
      await t.run(pauseGame);
      await wake('going on', 1, 1);
      await t.run(setHidden, true);
      await wake('the page hidden', 1, 0);
      await t.run(setHidden, false);
      await wake('the page back', 2, 1);
      await t.run(winNow);
      await t.until('the victory', (s) => s.phase === 'finished');
      await wake('at the report', 2, 0);
      check(!wrong.length, wrong.join('\n  '));
    },
  },
  seat: {
    graphics: 'low',
    touch: true,
    async play(t) {
      const wrong: string[] = [];
      const part = async (what: string, play: () => Promise<void>) => {
        try {
          await play();
          said(`seat: ${what}: fine`);
        } catch (e) {
          wrong.push(`${what}: ${(e as Error).message.split('\n')[0]}`);
          said(`seat: ${wrong.at(-1)}`);
        }
      };
      const press = (name: string | RegExp) => t.page.getByRole('button', { name, exact: true }).last().click({ timeout: 3000 });
      const size = async (width: number, height: number) => {
        await t.page.setViewportSize({ width, height });
        await sleep(700);
      };
      const at = async () => (await t.run(seat)) as NonNullable<ReturnType<typeof seat>>;
      const stick = t.page.getByRole('application', { name: 'Drive' });
      const ride = async () => {
        await t.page.keyboard.press('Escape');
        await sleep(300);
        if ((await t.see())?.riding === null) await t.ride();
        await stick.waitFor({ timeout: 3000 });
      };
      const cdp = await t.page.context().newCDPSession(t.page);
      const finger = (type: 'touchStart' | 'touchMove' | 'touchEnd', x = 0, y = 0) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
      await t.page.setViewportSize({ width: 1024, height: 768 });
      await t.start({ map: 'deu', ai: 'russia:easy' });
      await t.until('the battlefield', (s) => s.drawing && s.tick > 5 && !s.opening && !s.away, 60_000);
      await t.run(arm);
      await sleep(1500);
      await t.ride();
      for (const [width, height] of [[1024, 768], [1180, 820], [390, 844], [844, 390]] as const)
        await part(`the build cards, ${width}x${height}`, async () => {
          await size(width, height);
          await ride();
          for (const how of ['Close', 'a tap on the picture']) {
            await press('Build');
            await t.page.getByRole('region', { name: 'Build', exact: true }).waitFor({ timeout: 3000 });
            await t.shot(`cards-${width}`);
            if (how === 'Close') {
              const close = t.page.getByRole('button', { name: 'Close the build cards' });
              const box = await close.boundingBox({ timeout: 2000 });
              check(box && Math.round(box.height) >= 44, `Close is ${box?.height} px high`);
              await close.click({ timeout: 2000 });
            } else {
              await finger('touchStart', width * 0.3, height * 0.4);
              await finger('touchEnd');
            }
            await stick.waitFor({ timeout: 2000 }).catch(() => check(false, `after ${how} the stick is not back`));
          }
        });
      await part('an order that a finger carries out, 390x844', async () => {
        await size(390, 844);
        await ride();
        const { built } = await at();
        const order = t.page.locator('[data-hud="ride"] button').filter({ hasText: /^Build / }).first();
        await order.waitFor({ timeout: 4000 });
        const box = (await order.boundingBox())!;
        await t.shot('order');
        check(Math.round(box.height) >= 44, `the order is ${box.height} px high`);
        await order.tap();
        await sleep(1200);
        await t.shot('order-done');
        check((await at()).built === built + 1, `a tap on the order leaves ${(await at()).built} buildings of ${built}`);
      });
      for (const [width, height] of [[390, 844], [844, 390]] as const)
        await part(`the thumb on Fire aims, ${width}x${height}`, async () => {
          await size(width, height);
          await ride();
          const fire = (await t.page.getByRole('button', { name: 'Fire', exact: true }).boundingBox())!;
          const turned = async (x: number, y: number, dx: number) => {
            const from = (await at()).yaw;
            await finger('touchStart', x, y);
            for (let i = 1; i <= 12; i++) await finger('touchMove', x + (dx * i) / 12, y);
            await sleep(120);
            const now = await at();
            await finger('touchEnd');
            await sleep(120);
            return { by: now.yaw - from, trigger: now.trigger, after: (await at()).trigger };
          };
          const [x, y] = [fire.x + fire.width / 2, fire.y + fire.height / 2];
          const picture = await turned(width / 2 + 40, height * 0.42, -96);
          const thumb = await turned(x, y, -96);
          const tap = await turned(x, y, -2);
          said(`seat: 96 px turn the view by ${picture.by.toFixed(3)} on the picture, by ${thumb.by.toFixed(3)} from Fire, a tap by ${tap.by.toFixed(3)}`);
          check(Math.abs(picture.by) > 0.3, 'setup: a drag on the picture does not turn the view');
          check(Math.abs(thumb.by / picture.by - 1) <= 0.05, `a drag from Fire turns the view by ${thumb.by.toFixed(3)}, on the picture by ${picture.by.toFixed(3)}`);
          check(thumb.trigger && !thumb.after, 'Fire lets go while the thumb moves, or stays on after it');
          check(tap.trigger && Math.abs(tap.by) < 0.005, `a tap on Fire turns the view by ${tap.by.toFixed(3)}`);
        });
      for (const [width, height] of [[390, 844], [360, 640], [844, 390], [667, 375], [1024, 768], [1180, 820]] as const)
        await part(`the menu from the seat, ${width}x${height}`, async () => {
          await size(width, height);
          await ride();
          const [, plate, map] = driveBoxes(width, height, true);
          const over = ((await t.run(buttonSpots)) as Spot[]).filter((b) => [plate, map].some((o) => b.x0 < o.x1 - 4 && o.x0 < b.x1 - 4 && b.y0 < o.y1 - 4 && o.y0 < b.y1 - 4));
          await t.shot(`menu-seat-${width}x${height}`);
          // The corners of a slanted button and of the round map are empty.
          check(!over.length, `on the unit's plate or the round map: ${over.map((b) => b.name).join(', ')}`);
          const was = await at();
          await press('Menu');
          await t.page.getByRole('button', { name: 'Leave battle' }).waitFor({ timeout: 2000 });
          await t.page.getByRole('button', { name: /^Sound is/ }).first().waitFor({ timeout: 2000 });
          await sleep(200);
          const tick = (await t.see())!.tick;
          await sleep(700);
          check((await t.see())!.tick === tick, 'the battle goes on behind the menu');
          await t.shot(`menu-open-${width}x${height}`);
          await press(/^Back to the battle/);
          await t.until('the battle to go on', (s) => s.tick > tick, 3000);
          const now = await at();
          check(now?.id === was.id && now.mode === was.mode, 'the menu takes the player out of his unit');
        });
      for (const hand of ['', ' left-handed'])
        for (const [width, height] of [[360, 640], [375, 667], [360, 740], [390, 844], [844, 390], [667, 375]] as const)
          await part(`the fight is free, ${width}x${height}${hand}`, async () => {
            await size(width, height);
            await ride();
            if (hand && width === 360 && height === 640) {
              await press('Menu');
              await press('Fire with the left thumb');
              await press(/^Back to the battle/);
              await sleep(300);
            }
            await t.run(wound, 0.2);
            await sleep(500);
            await t.shot(`fight-${width}x${height}${hand.trim()}`);
            const upright = height > width;
            const measure = (s: string, px: number) => s.length * px * 0.42;
            const { y, adviceY } = lowHullPlace(width, height, true);
            const [x0, x1] = upright ? [8, width - 8] : [width / 2 - 130, width / 2 + 130];
            const fight = [
              { name: 'the danger words', ...dangerPlace(width, height, true, DANGER.bare(12), measure).box },
              { name: 'the crosshair and its range', ...driveBoxes(width, height, true)[3], ...(upright ? {} : { x0: width / 2 - 65, x1: width / 2 + 92 }) },
              { name: 'HULL CRITICAL', x0, x1, y0: y - 15, y1: adviceY + 10 },
              ...(upright ? [{ name: 'the ridden unit', x0: width * 0.22, x1: width * 0.62, y0: height / 2 + 31, y1: height * 0.675 }] : []),
            ];
            const spots = (await t.run(buttonSpots)) as Spot[];
            const on = fight.flatMap((f) => spots.filter((b) => b.x0 < f.x1 - 2 && f.x0 < b.x1 - 2 && b.y0 < f.y1 - 2 && f.y0 < b.y1 - 2).map((b) => `${b.name} on ${f.name}`));
            const crowd = (await t.run(misfits)) as string[];
            check(!on.length && !crowd.length, [...on, ...crowd].join('; '));
            if (upright && height < 800) {
              await press(/^Squad of/);
              await sleep(300);
              await t.shot(`squad-${width}x${height}${hand.trim()}`);
              const open = (await t.run(misfits)) as string[];
              check(!open.length, `the squad's orders: ${open.join('; ')}`);
              await press('Squad: Hold here');
              await sleep(300);
              check(await t.page.getByRole('button', { name: 'Next unit' }).isVisible(), 'after an order to the squad the row is not back');
            }
          });
      for (const how of ['a thumb', 'a gamepad'] as const)
        for (const [kind, name] of [['mcv', 'Deploy'], ['hover_transport', 'Unload 3']] as const)
          await part(`${name} by ${how}`, async () => {
            await size(how === 'a thumb' ? 390 : 844, how === 'a thumb' ? 844 : 390);
            const id = (await t.run(crewRide, kind)) as number | null;
            check(id !== null, `setup: no place for a ${kind}`);
            const button = t.page.getByRole('button', { name, exact: true });
            await button.waitFor({ timeout: 3000 });
            await sleep(1200);
            const before = (await t.run(crewDone, id)) as ReturnType<typeof crewDone>;
            check(before.aboard === (kind === 'mcv' ? 0 : 3), `setup: ${before.aboard} aboard`);
            await t.shot(`${name.split(' ')[0].toLowerCase()}-${how.split(' ')[1]}`);
            if (how === 'a thumb') await button.tap();
            else {
              await t.page.evaluate(`(() => { const b = Array.from({ length: 17 }, (_, i) => ({ pressed: i === 10, value: i === 10 ? 1 : 0 }));
                const pad = { connected: true, mapping: 'standard', id: 'test', index: 0, axes: [0, 0, 0, 0], buttons: b };
                Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: () => [pad] });
                setTimeout(() => { b[10] = { pressed: false, value: 0 }; }, 250);
                setTimeout(() => Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: () => [] }), 600); })()`);
            }
            await sleep(1500);
            const after = (await t.run(crewDone, id)) as ReturnType<typeof crewDone>;
            await t.shot(`${name.split(' ')[0].toLowerCase()}-${how.split(' ')[1]}-done`);
            check(kind === 'mcv' ? after.yards === before.yards + 1 : after.aboard === 0, `${after.yards} Construction Yards after ${before.yards}, ${after.aboard} still aboard`);
          });
      check(!wrong.length, wrong.join('\n  '));
    },
  },
  crisis: {
    graphics: 'low',
    touch: true,
    async play(t) {
      await t.page.addInitScript(`{ const chair = new URLSearchParams(location.search).get('chair'); if (chair) localStorage.setItem('rts.crisis', JSON.stringify({ theatre: 'gulf', side: 0, chair: Number(chair) })); }`);
      for (const [name, chair] of [['air', CHAIR_AIR], ['special', CHAIR_SPECIAL]] as const) {
        await t.page.setViewportSize({ width: 844, height: 390 });
        await t.page.goto(`${ORIGIN}/?chair=${chair}#crisis`, { waitUntil: 'domcontentloaded' });
        const play = t.page.getByRole('button', { name: 'Play', exact: true });
        await play.waitFor({ timeout: 60_000 });
        await sleep(800);
        await play.click();
        await t.until('the war', (s) => s.drawing && s.tick > 20 && !s.opening, 90_000);
        for (const [width, height] of [[844, 390], [740, 360], [667, 375]] as const) {
          await t.page.setViewportSize({ width, height });
          await sleep(1500);
          const war = (await t.run(warHidden)) as ReturnType<typeof warHidden>;
          const rest = `${name} chair, ${width}x${height}`;
          said(`crisis: ${rest}: ${war.marks} marks on the map, ${war.hidden.length} of the war hidden`);
          check(war.marks > 20 && !war.hidden.length, `${rest}: under a panel or off the screen: ${war.hidden.join('; ')}`);
          check(!war.missed, `${rest}: a finger misses ${war.missed} marks`);
          const crowd = (await t.run(misfits)) as string[];
          check(!crowd.length, `${rest}: ${crowd.join('; ')}`);
          const under = (await t.run(unkept)) as string[];
          check(!under.length, `${rest}: names of the map are written under ${under.join('; ')}`);
          await t.shot(`${name}-rest-${width}`);
          const talk = async () => (await t.page.getByRole('button', { name: 'Talk', exact: true }).boundingBox())?.x;
          const at = await talk();
          await t.page.getByRole('button', { name: 'Talk', exact: true }).click();
          await sleep(400);
          check((await talk()) === at, `${rest}: the Talk button moves away from the thumb`);
          await t.page.getByRole('button', { name: 'Talk', exact: true }).click();
          await sleep(400);
          await t.run(sayNo);
          await sleep(400);
          const told = (await t.run(misfits)) as string[];
          check(!told.length, `${rest}, with a notice: ${told.join('; ')}`);
          await t.shot(`${name}-notice-${width}`);
          const { map: stood } = (await t.run(deckAndMap)) as ReturnType<typeof deckAndMap>;
          check(await t.run(armCard), `no card of the ${name} chair asks for a place`);
          for (const step of ['choosing', 'chosen']) {
            if (step === 'chosen') await t.run(aimCard);
            await sleep(900);
            const at = `${name} chair, ${step}, ${width}x${height}`;
            const wrong = (await t.run(misfits)) as string[];
            check(!wrong.length, `${at}: ${wrong.join('; ')}`);
            check(((await t.run(deckAndMap)) as ReturnType<typeof deckAndMap>).map === stood, `${at}: the map moves under the finger`);
            const free = (await t.run(freeShare)) as number;
            said(`crisis: ${at}: ${(free * 100).toFixed(0)} % of the picture is free`);
            check(free >= 0.6, `${at}: only ${(free * 100).toFixed(0)} % of the picture is free`);
            await t.shot(`${name}-${step}-${width}`);
          }
          await t.run(disarmCard);
          await sleep(500);
          check(await t.page.evaluate('[...document.querySelectorAll("*")].every((e) => !e.scrollTop || /auto|scroll/.test(getComputedStyle(e).overflowY))'), `${name} chair, ${width}x${height}: the page has scrolled`);
        }
        if (name === 'air') {
          const wrong: string[] = [];
          for (const [width, height] of [[844, 390], [740, 360], [667, 375]] as const) {
            await t.page.setViewportSize({ width, height });
            await sleep(700);
            const stood = ((await t.run(stepFits)) as ReturnType<typeof stepFits>).tops;
            await t.run(tellLoss);
            for (const [what, text, wait] of STEPS) {
              await t.run(setStep, text, wait);
              await sleep(700);
              const at = `the step ${what}, ${width}x${height}`;
              const { cut, tops } = (await t.run(stepFits)) as ReturnType<typeof stepFits>;
              said(`crisis: ${at}: the buttons beside it stand at ${tops}`);
              await t.shot(`step-${what}-${width}`);
              if (cut.length) wrong.push(`${at}: the end is cut off: ${cut.join('; ')}`);
              if (tops !== stood) wrong.push(`${at}: the buttons beside it move from ${stood} to ${tops}`);
            }
            await t.run(setStep, null, false);
          }
          await t.page.setViewportSize({ width: 360, height: 640 });
          await sleep(1200);
          await t.run(warn);
          await sleep(500);
          const hit = (await t.run(goThere)) as string;
          await t.shot('alert-360');
          if (hit !== 'the alert') wrong.push(`"Go there" of an alert at 360x640 presses ${hit}`);
          check(!wrong.length, wrong.join('\n  '));
        }
        // The tabs of several chairs stand over the same cards.
        await t.run(takeChairs, CHAIR_NAVY, CHAIR_FINANCE);
        for (const [width, height] of [[667, 375], [740, 360], [844, 390]] as const) {
          await t.page.setViewportSize({ width, height });
          await sleep(1500);
          const wrong = (await t.run(misfits)) as string[];
          check(!wrong.length, `three chairs, ${width}x${height}: ${wrong.join('; ')}`);
          const { hidden } = (await t.run(warHidden)) as ReturnType<typeof warHidden>;
          check(!hidden.length, `three chairs, ${width}x${height}: under a panel or off the screen: ${hidden.join('; ')}`);
          await t.shot(`${name}-tabs-${width}`);
        }
      }
    },
  },
  cards: {
    graphics: 'low',
    touch: true,
    async play(t) {
      await t.page.addInitScript(`{ const side = new URLSearchParams(location.search).get('side'); if (side) localStorage.setItem('rts.crisis', JSON.stringify({ theatre: 'gulf', side: Number(side), chair: ${CHAIR_AIR} })); }`);
      const wrong: string[] = [];
      for (const [side, own, foe] of [[0, 'usa', 'iran'], [1, 'iran', 'usa']] as const) {
        await t.page.setViewportSize({ width: 1440, height: 900 });
        await t.page.goto(`${ORIGIN}/?side=${side}#crisis`, { waitUntil: 'domcontentloaded' });
        const play = t.page.getByRole('button', { name: /^Play(?! with)/ }).first();
        await play.waitFor({ timeout: 60_000 });
        await sleep(800);
        await play.click();
        await t.until('the war', (s) => s.drawing && s.tick > 20 && !s.opening, 90_000);
        await t.run(takeChairs, ...CHAIR_ORDER);
        await sleep(2000);
        const shorts = (nation: 'usa' | 'iran') => [THEATRE_ARMS[nation]!.units, THEATRE_ARMS[nation]!.structures, THEATRE_ARMS[nation]!.flights].flatMap((of) => Object.values(of).flatMap((n) => n?.short ?? []));
        for (const [width, height] of [[1440, 900], [844, 390], [390, 844], [360, 740]] as const) {
          await t.page.setViewportSize({ width, height });
          const names: string[] = [];
          for (const chair of CHAIR_ORDER) {
            await t.run(openChair, chair);
            await t.run(setStep, `Repairs of 3 ships ($1,900), then ${withArticle(THEATRE_ARMS[own]!.units.destroyer!.name)}: $1,200 of $1,600, 140 s`, true);
            await sleep(700);
            const at = `${own}, ${CHAIR_SHORT[chair]}, ${width}x${height}`;
            const cards = (await t.run(cardFaults)) as ReturnType<typeof cardFaults>;
            names.push(...cards.names);
            const { cut } = (await t.run(stepFits)) as ReturnType<typeof stepFits>;
            wrong.push(...[...cards.wrong, ...cut.filter((c) => c.startsWith('Repairs')).map((c) => `the end is cut off: ${c}`), ...((await t.run(misfits)) as string[])].map((w) => `${at}: ${w}`));
            await t.shot(`${own}-${CHAIR_SHORT[chair]}-${width}`);
            await t.run(setStep, null, false);
          }
          said(`cards: ${own}, ${width}x${height}: ${names.join(', ')}`);
          // Four orders of ground and sea, three batteries, three weapons that fly.
          check(names.length >= 10, `${own}, ${width}x${height}: only ${names.length} cards have a name of their own`);
          const strange = names.filter((n) => !shorts(own).includes(n) || shorts(foe).includes(n));
          check(!strange.length, `${own}, ${width}x${height}: the enemy's names on own cards: ${strange.join(', ')}`);
        }
      }
      check(!wrong.length, [...new Set(wrong)].join('\n  '));
    },
  },
  upright: {
    graphics: 'low',
    touch: true,
    async play(t) {
      await t.page.addInitScript(`{ const chair = new URLSearchParams(location.search).get('chair'); if (chair) localStorage.setItem('rts.crisis', JSON.stringify({ theatre: 'gulf', side: 0, chair: Number(chair) })); }`);
      for (const [name, chair] of [['air', CHAIR_AIR], ['navy', CHAIR_NAVY], ['finance', CHAIR_FINANCE]] as const) {
        await t.page.setViewportSize({ width: 390, height: 844 });
        await t.page.goto(`${ORIGIN}/?chair=${chair}#crisis`, { waitUntil: 'domcontentloaded' });
        const play = t.page.getByRole('button', { name: /^Play(?! with)/ });
        await play.waitFor({ timeout: 60_000 });
        await sleep(800);
        await play.click();
        await t.until('the war', (s) => s.drawing && s.tick > 20 && !s.opening, 90_000);
        for (const [width, height] of [[390, 844], [360, 740]] as const) {
          await t.page.setViewportSize({ width, height });
          await sleep(1500);
          const at = `${name} chair, ${width}x${height}`;
          for (const [what, text, wait] of [['start', null, false], ...STEPS.filter(([what]) => what === 'long' || what === 'wait')] as const) {
            await t.run(setStep, text, wait);
            await sleep(700);
            const hidden = (await t.run(seaHidden)) as string[];
            said(`upright: ${at}, ${what}: ${hidden.length} places of the sea are under the HUD`);
            await t.shot(`${name}-${what}-${width}`);
            check(!hidden.length, `${at}, ${what}: under the HUD: ${hidden.join('; ')}`);
            const wrong = (await t.run(misfits)) as string[];
            check(!wrong.length, `${at}, ${what}: ${wrong.join('; ')}`);
          }
          await t.run(setStep, null, false);
          const view = t.page.getByRole('button', { name: 'View', exact: true });
          await view.click();
          await sleep(300);
          const open = (await t.run(misfits)) as string[];
          check(!open.length, `${at}, the views open: ${open.join('; ')}`);
          await t.shot(`${name}-views-${width}`);
          await t.page.getByRole('button', { name: 'Command', exact: true }).click();
          await sleep(300);
          check(await t.page.getByRole('button', { name: 'Command', exact: true }).isHidden(), `${at}: the views stay open after the choice`);
          // The camera is on its way down.
          await sleep(3000);
          await view.click();
          await t.page.getByRole('group', { name: 'View' }).getByRole('button', { name: 'Map', exact: true }).click();
          await sleep(3000);
        }
      }
    },
  },
  panels: {
    graphics: 'low',
    async play(t) {
      await t.page.addInitScript(`localStorage.setItem('rts.crisis', JSON.stringify({ theatre: 'gulf', side: 1, chair: ${CHAIR_NAVY} }))`);
      await t.page.setViewportSize({ width: 1280, height: 720 });
      await t.page.goto(`${ORIGIN}/#crisis`, { waitUntil: 'domcontentloaded' });
      const play = t.page.getByRole('button', { name: /^Play\b/ }).first();
      await play.waitFor({ timeout: 60_000 });
      await sleep(800);
      await play.click();
      await t.until('the war', (s) => s.drawing && s.tick > 100 && !s.opening, 90_000);
      const stand = async (what: string): Promise<string> => {
        const { over, map } = (await t.run(deckAndMap)) as ReturnType<typeof deckAndMap>;
        said(`panels: ${what}: the deck reaches ${over} px over the room kept for it, the map stands at ${map}`);
        if (!what.includes('chosen')) check(over <= 0, `${what}: ${over} px of the deck lie on the map of the theatre`);
        return map;
      };
      await sleep(4000);
      await stand('one chair');
      await t.run(takeChairs, CHAIR_AIR, CHAIR_SPECIAL, CHAIR_DEFENCE, CHAIR_FINANCE);
      await sleep(3000);
      await t.run(openList, CHAIR_AIR, 'targets');
      await sleep(600);
      const rest = await stand('five chairs');
      check((await t.run(armCard)) === true, 'the air chair has a weapon to choose');
      await sleep(1500);
      check((await stand('a weapon chosen')) === rest, 'the map moves when a weapon is chosen');
      await t.shot('chosen');
      await t.run(disarmCard);
      await sleep(1500);
      check((await stand('put away')) === rest, 'the map moves when the weapon is put away');
      for (const list of [[CHAIR_AIR, 'targets'], [CHAIR_SPECIAL, 'raids'], [CHAIR_DEFENCE, 'bases'], [CHAIR_FINANCE, 'money'], [CHAIR_NAVY, 'lanes'], [CHAIR_AIR, 'stores']] as const) {
        await t.run(openList, ...list);
        await sleep(900);
        const { seen, all } = (await t.run(rowsSeen)) as ReturnType<typeof rowsSeen>;
        said(`panels: ${list[1]}: ${seen} of ${all} rows are seen`);
        check(seen >= Math.min(5, all), `the list ${list[1]} shows ${seen} of its ${all} rows at 1280x720`);
        const wrong = (await t.run(misfits)) as string[];
        check(!wrong.length, `the list ${list[1]}: ${wrong.join('; ')}`);
        const under = (await t.run(unkept)) as string[];
        check(!under.length, `names of the map are written under ${under.join('; ')}`);
        await t.shot(list[1]);
      }
    },
  },
  drones: {
    graphics: 'high',
    async play(t) {
      await t.page.addInitScript(WITH_DRONES);
      await t.page.setViewportSize({ width: 1440, height: 900 });
      await t.start({ map: 'deu', ai: 'russia:easy', time: 'day', weather: 'clear' });
      await t.until('the battlefield', (s) => s.drawing && s.tick > 5 && !s.opening && !s.away, 60_000);
      await t.run(arm);
      const hunt = await playDrones(t, 'mouse');
      await t.dronesFit([[1440, 900], [1280, 720], [1024, 768]]);
      await dronesFromAbove(t, hunt, [[1440, 900]]);
      // A team from its card.
      await t.run(setTeams, false);
      await sleep(400);
      await t.page.keyboard.press('z');
      await t.page.getByRole('tab', { name: /^Infantry/ }).first().click({ timeout: 5000 });
      await t.page.getByRole('button', { name: TEAM_CARD }).first().click({ timeout: 5000 });
      await sleep(700);
      await t.shot('7-training');
      for (const end = Date.now() + 40_000; !(await t.page.evaluate(teamsOwned)); await sleep(200)) check(Date.now() < end, 'a press on the card trains no Drone Team');
    },
  },
  dronesTouch: {
    graphics: 'medium',
    touch: true,
    async play(t) {
      await t.page.addInitScript(WITH_DRONES);
      await t.page.setViewportSize({ width: 390, height: 844 });
      await t.start({ map: 'deu', ai: 'russia:easy', time: 'night' });
      await t.until('the battlefield', (s) => s.drawing && s.tick > 5 && !s.opening && !s.away, 60_000);
      await t.run(arm);
      const hunt = await playDrones(t, 'touch');
      await t.dronesFit([[390, 844], [360, 740], [844, 390], [667, 375], [640, 360], [1024, 768]]);
      await dronesFromAbove(t, hunt, [[390, 844], [844, 390]]);
    },
  },
  dronesOwn: {
    graphics: 'high',
    async play(t) {
      await t.page.addInitScript(WITH_DRONES);
      await t.page.setViewportSize({ width: 1440, height: 900 });
      const lesson = t.page.getByText('Drones: keep a PGZ-09 and riflemen beside your tanks').filter({ visible: true }).first();
      for (const [country, time, aloft] of [['china', 'day', 3], ['china', 'night', 3], ['russia', 'day', 1], ['russia', 'night', 1]] as const) {
        const met = country === 'china' && time === 'night';
        await t.start({ country, map: 'deu', ai: 'usa:easy', time, weather: 'clear' });
        await t.until('the battlefield', (s) => s.drawing && s.tick > 5 && !s.opening && !s.away, 60_000);
        await t.run(arm);
        const staged = (await t.run(stageDrones)) as NonNullable<ReturnType<typeof stageDrones>>;
        const state = () => t.run(droneState, staged.target) as Promise<ReturnType<typeof droneState>>;
        await t.page.locator('[data-drones]').first().click();
        await sleep(300);
        const { x, y } = await state();
        await t.page.mouse.click(x, y);
        // Over the last of them, so that all of the flight is on the way.
        for (const end = Date.now() + 4000; (await state()).aloft < aloft; await sleep(50)) check(Date.now() < end, `${country}: ${(await state()).aloft} drones after one press, not ${aloft}`);
        await sleep(1300);
        await t.shot(`${country}-${time}`);
        if (country !== 'china') continue;
        await t.run(huntHarvester, staged.hunter, staged.harvester);
        if (met) {
          for (const end = Date.now() + 20_000; !(await state()).told.some((w) => /^Drone at Harvester/.test(w)); await sleep(60)) check(Date.now() < end, 'the second battle: no enemy drone comes');
          await sleep(1500);
          check(!(await lesson.isVisible()), 'told of drones a second time');
        } else {
          await lesson.waitFor({ timeout: 25_000 });
          await t.shot('lesson');
          // Told is what has stood there for a while: the fight for the harvester takes its place first.
          for (const end = Date.now() + 40_000; !/true/.test(String(await t.page.evaluate("localStorage.getItem('rts.droneLesson')"))); await sleep(200)) check(Date.now() < end, 'the order about drones is never taken as read');
        }
      }
    },
  },
  dronesPad: {
    graphics: 'low',
    async play(t) {
      await t.page.addInitScript(TEST_PAD);
      await t.page.addInitScript(WITH_DRONES);
      await t.start({ map: 'deu', ai: 'russia:easy' });
      await t.until('the battlefield', (s) => s.drawing && s.tick > 5 && !s.opening && !s.away, 60_000);
      await t.run(arm);
      await playDrones(t, 'pad');
    },
  },
  pilot: {
    graphics: 'high',
    async play(t) {
      await t.page.addInitScript(dronesWithDelay(DELAY));
      await t.page.setViewportSize({ width: 1440, height: 900 });
      await t.start({ map: 'deu', ai: 'russia:easy', time: 'day', weather: 'clear' });
      await t.until('the battlefield', (s) => s.drawing && s.tick > 5 && !s.opening && !s.away, 60_000);
      await playPilot(t, 'mouse', ['jam', 'guns', 'smoke', 'far', 'miss', 'crew', 'battery', 'stopped'], [[1280, 720], [1024, 768]]);
    },
  },
  dronesCrisis: {
    graphics: 'high',
    async play(t) {
      await t.page.addInitScript(dronesWithDelay(DELAY));
      await t.page.addInitScript(`{ const side = new URLSearchParams(location.search).get('side'); if (side) localStorage.setItem('rts.crisis', JSON.stringify({ theatre: 'gulf', side: Number(side), chair: ${CHAIR_GROUND} })); }`);
      for (const [side, own, kind] of [[0, 'usa', 'heavy_tank'], [1, 'iran', 'light_tank']] as const) {
        await t.page.setViewportSize({ width: 1440, height: 900 });
        await t.page.goto(`${ORIGIN}/?side=${side}#crisis`, { waitUntil: 'domcontentloaded' });
        const play = t.page.getByRole('button', { name: /^Play(?! with)/ }).first();
        await play.waitFor({ timeout: 60_000 });
        await sleep(800);
        await play.click();
        await t.until('the war', (s) => s.drawing && s.tick > 20 && !s.opening, 90_000);
        const f = new Flights(t, 'mouse');
        await f.stageCrisis(8, kind);
        await sleep(800);
        // The list of the Ground Forces has both: another team, and the drone.
        await t.run(openList, CHAIR_GROUND, 'units');
        const row = t.page.getByText(new RegExp(`^Drones: ${DRONE_ROWS[own]!.team.name}$`)).first();
        await row.waitFor({ timeout: 5000 });
        await t.shot(`${own}-1-list`);
        // On a narrow screen both buttons stay on it.
        await t.page.setViewportSize({ width: 390, height: 844 });
        await sleep(600);
        await t.run(openList, CHAIR_GROUND, 'units');
        for (const label of [/^Send, /, /^Order, /]) {
          const box = await t.page.getByRole('button', { name: label }).first().boundingBox();
          check(box && box.x >= 0 && box.x + box.width <= 390, `${own}: ${label} is off a phone's screen: ${JSON.stringify(box)}`);
        }
        await t.shot(`${own}-1-phone`);
        await t.page.setViewportSize({ width: 1440, height: 900 });
        await sleep(600);
        // From the map of the war it leads down to where the team has something to hit.
        await t.page.keyboard.press('KeyO');
        await sleep(2500);
        await t.run(openList, CHAIR_GROUND, 'units');
        await sleep(300);
        await t.page.getByRole('button', { name: /^Send, / }).first().click();
        await t.until('the ground where the team has something to hit', (s) => !s.away, 5000);
        await sleep(1500);
        const target = (await t.run(foeInView)) as number;
        const at = (await t.run(droneState, target)) as ReturnType<typeof droneState>;
        await t.page.mouse.move(at.x, at.y, { steps: 4 });
        await sleep(250);
        const aimed = (await t.run(droneState, target)) as ReturnType<typeof droneState>;
        check(aimed.says?.includes('Gets through'), `${own}: before the launch the cursor says "${aimed.says}"`);
        await t.shot(`${own}-2-forecast`);
        await t.page.mouse.click(at.x, at.y);
        for (const end = Date.now() + 6000; !((await t.run(droneState, target)) as ReturnType<typeof droneState>).aloft; await sleep(80)) check(Date.now() < end, `${own}: no drone flies after the click`);
        await sleep(900);
        await t.shot(`${own}-3-aloft`);
        await f.stageCrisis(8, kind);
        await f.ride();
        await f.wait('the team to be ready', (s) => s.word === 'LAUNCH', 5000);
        await sleep(1200);
        await t.shot(`${own}-4-team`);
        await f.launch();
        await f.robot();
        await f.wait('the box to lock', (s) => s.to < 1.9 || s.phase !== 'flight', 25_000);
        await t.shot(`${own}-5-near`);
        const end = await f.wait('the end of the flight', (s) => s.phase === 'above', 20_000);
        await sleep(250);
        await t.shot(`${own}-6-above`);
        check(end.why === 'hit', `${own}: the flight by hand ended with ${end.why}: "${end.line}"`);
        said(`${t.name}: ${own}: "${aimed.says}", then by hand: "${end.line}"`);
      }
    },
  },
  pilotTouch: {
    graphics: 'medium',
    touch: true,
    async play(t) {
      await t.page.addInitScript(dronesWithDelay(DELAY));
      await t.page.setViewportSize({ width: 390, height: 844 });
      await t.start({ map: 'deu', ai: 'russia:easy', time: 'night', weather: 'rain' });
      await t.until('the battlefield', (s) => s.drawing && s.tick > 5 && !s.opening && !s.away, 60_000);
      await playPilot(t, 'thumb', ['jam'], [[844, 390], [360, 740], [667, 375], [1024, 768]]);
    },
  },
  pilotPad: {
    graphics: 'low',
    still: true,
    async play(t) {
      await t.page.addInitScript(TEST_PAD);
      await t.page.addInitScript(dronesWithDelay(DELAY));
      await t.start({ map: 'rus', ai: 'russia:easy', time: 'day', weather: 'snow' });
      await t.until('the battlefield', (s) => s.drawing && s.tick > 5 && !s.opening && !s.away, 60_000);
      await playPilot(t, 'pad', ['jam'], []);
    },
  },
  dronesFlat: {
    graphics: 'auto',
    noWebGL: true,
    async play(t) {
      await t.page.addInitScript(WITH_DRONES);
      await t.start({ map: 'deu', ai: 'russia:easy' });
      await t.until('the 2D battle to run', (s) => !s.threeD && s.tick > 40, 40_000);
      await t.run(arm);
      await playDrones(t, 'flat');
    },
  },
  plates: {
    graphics: 'low',
    async play(t) {
      await t.page.setViewportSize({ width: 1440, height: 900 });
      await t.start({ map: 'deu', ai: 'russia:easy,iran:easy' });
      await t.until('the battlefield', (s) => s.drawing && s.tick > 5 && !s.opening && !s.away, 60_000);
      await t.run(arm);
      await t.run(threaten);
      await sleep(600);
      await t.page.locator('[data-hud="superweapons"] button').nth(1).waitFor({ timeout: 5000 });
      await t.run(sendArmy);
      await t.page.getByRole('button', { name: /army$/ }).first().waitFor({ timeout: 5000 });
      for (const [width, height] of [[1440, 900], [1280, 720], [844, 390], [390, 844]] as const) {
        const at = `${width}x${height}`;
        await t.page.setViewportSize({ width, height });
        await sleep(900);
        await t.run(announce);
        await sleep(500);
        const phone = width < 1024;
        for (const cards of [false, true]) {
          if (cards) {
            if (phone) await t.page.getByRole('button', { name: 'Build', exact: true }).last().click({ timeout: 5000 });
            else await t.page.keyboard.press('z');
            await sleep(400);
          }
          const under = (await t.run(unkept)) as string[];
          await t.shot(`${cards ? 'cards' : 'battle'}-${at}`);
          check(!under.length, `${at}${cards ? ', the build cards open' : ''}: words on the map are written under ${under.join('; ')}`);
        }
        if (phone) await t.page.getByRole('button', { name: 'Close the build cards' }).click({ timeout: 5000 });
        else await t.page.getByRole('button', { name: 'Build', exact: true }).first().click({ timeout: 5000 });
      }
    },
  },
  kinds: {
    graphics: 'low',
    async play(t) {
      await t.page.setViewportSize({ width: 1440, height: 900 });
      await t.start({ map: 'deu', ai: 'russia:easy' });
      await t.until('the battlefield', (s) => s.drawing && s.tick > 5 && !s.opening && !s.away, 60_000);
      await t.run(arm);
      const tiles = t.page.locator('[aria-label^="Selected:"] button');
      for (const [width, height] of [[1440, 900], [1280, 720], [2560, 1440], [844, 390], [390, 844]] as const) {
        const at = `${width}x${height}`;
        await t.page.setViewportSize({ width, height });
        await sleep(700);
        const kinds = (await t.run(selectKinds, { n: 9 })) as string[];
        await sleep(500);
        await t.shot(`nine-${at}`);
        check((await tiles.count()) === kinds.length && kinds.length === 9, `${at}: ${kinds.length} kinds are selected and ${await tiles.count()} have a tile`);
        await tiles.last().click({ timeout: 5000 });
        await sleep(400);
        check((await tiles.count()) === 0, `${at}: a press on the last tile does not keep its kind alone`);
        for (const type of ['mcv', 'hover_transport']) {
          const [got] = (await t.run(selectKinds, { n: 1, type })) as string[];
          await sleep(400);
          await t.page.getByRole('button', { name: type === 'mcv' ? 'Deploy' : 'Unload' }).first().waitFor({ timeout: 5000 });
          await t.shot(`${type}-${at}`);
          // What lies on what on a phone is the matter of other cases.
          const wrong = ((await t.run(misfits)) as string[]).filter((w) => width >= 1024 || w.includes('cut short'));
          check(got === type && !wrong.length, `${at}, ${type}: ${wrong.join('; ')}`);
        }
      }
    },
  },
  report: {
    graphics: 'low',
    async play(t) {
      await t.page.setViewportSize({ width: 1440, height: 900 });
      await t.start({ map: 'deu', ai: 'russia:easy' });
      await t.until('the battlefield', (s) => s.drawing && s.tick > 5 && !s.opening && !s.away, 60_000);
      await t.page.keyboard.press('z');
      const cards = '[role="tabpanel"]';
      await t.page.locator(cards).waitFor({ timeout: 5000 });
      const soft = await t.run(entry, cards);
      await t.page.emulateMedia({ reducedMotion: 'reduce' });
      const still = await t.run(entry, cards);
      await t.page.emulateMedia({ reducedMotion: 'no-preference' });
      check(soft !== 'none' && still === 'none', `the build cards come in by ${String(soft)}, and by ${String(still)} under reduced motion`);
      await t.page.keyboard.press('z');
      await t.run(winNow);
      await sleep(2500);
      await t.page.keyboard.press('Enter');
      await t.page.locator('.hud-results-word').waitFor({ timeout: 20_000 });
      for (const [width, height] of [[1280, 720], [1440, 900], [1920, 1080], [2560, 1440], [844, 390], [390, 844]] as const) {
        await t.page.setViewportSize({ width, height });
        await sleep(700);
        for (const text of ['Defeat', 'Victory']) {
          const { left, right } = (await t.run(wordMargins, text)) as { left: number; right: number };
          said(`report: ${text}, ${width}x${height}: ${left} px to the left, ${right} px to the right`);
          check(right >= left - 1, `${width}x${height}: "${text}" has ${left} px on its left and only ${right} px on its right`);
        }
        await t.shot(`word-${width}`);
      }
    },
  },
  orders: {
    graphics: 'low',
    async play(t) {
      await t.page.setViewportSize({ width: 1440, height: 810 });
      await t.start({ map: 'deu', ai: 'russia:easy' });
      await t.until('the battlefield', (s) => s.drawing && s.tick > 5 && !s.opening && !s.away, 60_000);
      await t.run(arm);
      await sleep(600);
      const words = async (what: string) => {
        for (const [width, height] of [[1440, 810], [1280, 720], [1024, 768]] as const) {
          await t.page.setViewportSize({ width, height });
          await sleep(700);
          const { width: wide, height: high } = (await t.run(orderSize)) as { width: number; height: number };
          said(`orders: ${what}, ${width}x${height}: ${wide.toFixed(0)} px of words`);
          check(wide >= 200, `${what}, ${width}x${height}: the order has ${wide.toFixed(0)} px for its words`);
          check(high >= 24, `${what}, ${width}x${height}: the order is a button of only ${high.toFixed(0)} px in height`);
          const wrong = (await t.run(misfits)) as string[];
          check(!wrong.length, `${what}, ${width}x${height}: ${wrong.join('; ')}`);
          await t.shot(`${what.replaceAll(' ', '-')}-${width}`);
        }
      };
      await words('an army ready');
      await t.page.mouse.click(500, 300);
      await t.page.keyboard.press('h');
      check((await t.run(ringed)) === false, 'the battlefield has no focus, or wears a ring, after a click');
      await t.page.keyboard.press('Tab');
      await t.page.keyboard.press('Shift+Tab');
      check((await t.run(ringed)) === true, 'the battlefield shows no ring to a player who comes to it with Tab');
      await t.run(sendArmy);
      await sleep(1500);
      await t.run(loseArmy);
      await sleep(1000);
      await words('the army lost');
    },
  },
  words: { graphics: 'low', touch: true, play: (t) => everyOrder(t, false, [[390, 844, 374], [360, 740, 344], [844, 390, 748], [844, 390, 406]]) },
  desk: { graphics: 'low', play: (t) => everyOrder(t, true, [[1280, 720, Math.min(480, 1280 - 2 * HUD_GAP - 8 - DECK_W - MINIMAP_W - 8)], [1024, 768, 1024 - 2 * HUD_GAP - 8 - DECK_W]]) },
  fall: {
    graphics: 'medium',
    async play(t) {
      await t.start({ map: 'deu', ai: 'russia:easy,china:easy' });
      await t.skipFlight();
      await t.until('the base', (s) => !s.opening);
      await t.run(arm);
      await t.ride();
      await t.run(loseRidden);
      const choice = t.page.getByRole('region', { name: 'Choose where to go next' });
      await choice.waitFor({ timeout: 5000 });
      await t.page.keyboard.press('p');
      const bar = t.page.getByRole('button', { name: /^Paused/ });
      await bar.waitFor({ timeout: 3000 });
      for (const [width, height] of [[1280, 720], [1024, 768], [844, 390], [390, 844]] as const) {
        await t.page.setViewportSize({ width, height });
        await sleep(400);
        const [a, b] = [await bar.boundingBox(), await choice.boundingBox()];
        check(a && b && a.y >= 0 && a.y + a.height <= b.y, `${width}x${height}: "Paused" lies on the title of the unit that was lost`);
        await t.shot(`0-paused-${width}`);
      }
      await t.page.setViewportSize({ width: 1280, height: 720 });
      await t.page.keyboard.press('p');
      await bar.waitFor({ state: 'detached', timeout: 3000 });
      await t.page.keyboard.press('Escape');
      await t.until('the command view', (s) => s.riding === null, 3000);
      await sleep(1600);
      await t.ride();
      await t.page.keyboard.down('w');
      await t.page.keyboard.down('Space');
      await sleep(600);
      await t.run(fell);
      const down = await t.until('the defeat', (s) => s.defeated);
      check(down.phase === 'running', 'the match ended although two nations are left');
      await t.page.getByRole('heading', { name: /defeat/i }).first().waitFor({ timeout: 10_000 });
      await t.until('the mouse to be free', (s) => !s.locked, 3000);
      await t.shot('1-defeat');
      await t.page.keyboard.up('w');
      await t.page.keyboard.up('Space');
      await t.choose('Keep watching');
      await t.page.getByRole('heading', { name: /defeat/i }).first().waitFor({ state: 'detached', timeout: 3000 });
      await t.until('the command view', (s) => s.riding === null, 6000);
      await sleep(1500);
      await t.readable('the battlefield after the defeat');
      await t.shot('2-watching');
      await t.page.keyboard.press('v');
      await sleep(400);
      check((await t.see())?.riding === null, 'a fallen nation rides a unit');
      const at = (await t.see())?.tick ?? 0;
      await t.until('the others to fight on', (s) => s.tick > at + 20);
    },
  },
};

/** `wide`: the room of the line, on the screen or beside the build cards. */
async function everyOrder(t: Tab, dock: boolean, screens: readonly (readonly [width: number, height: number, wide: number])[]): Promise<void> {
  const lines = orderLines(dock);
  check(lines.length > 500, `only ${lines.length} orders are looked at`);
  // Any page with the lettering of the battle.
  await t.page.goto(`${ORIGIN}/dev3d?cards=1`, { waitUntil: 'load' });
  await t.page.waitForFunction('window.__ready', undefined, { timeout: 60_000 });
  const wrong: string[] = [];
  for (const [width, height, wide] of screens) {
    await t.page.setViewportSize({ width, height });
    const r = (await t.run(lineFaults, [lines, wide])) as ReturnType<typeof lineFaults>;
    said(`${lines.length} orders, ${width}x${height}, ${wide} px wide: ${r.wrong.length} faults, the tallest ${r.tallest.toFixed(0)} px ("${r.said}")`);
    wrong.push(...r.wrong.map((w) => `${width}x${height}, ${wide} px wide: ${w}`));
    await t.shot(`${dock ? 'dock' : 'line'}-${width}-${wide}`);
    await t.page.evaluate(`document.getElementById('sheet-of-lines').remove()`);
  }
  check(!wrong.length, `${wrong.length} faults:\n    ${wrong.slice(0, 12).join('\n    ')}`);
}

async function open(browser: Browser, name: string, c: Case): Promise<Tab> {
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 }, reducedMotion: c.still ? 'reduce' : 'no-preference', hasTouch: c.touch, isMobile: c.touch });
  const page = await context.newPage();
  await ignoreHotUpdates(page);
  // No relay: a skirmish needs none, and a refused connection is not a fault of the page.
  await page.routeWebSocket(/^ws:\/\/localhost:8080/, () => undefined);
  // Functions passed to the page carry esbuild's name helper.
  await page.addInitScript('globalThis.__name = (f) => f');
  await page.addInitScript(`localStorage.setItem('rts.graphics', JSON.stringify(${JSON.stringify(c.graphics)}))`);
  if (c.noWebGL)
    await page.addInitScript(`{ const get = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function (kind, ...a) { return kind.startsWith('webgl') ? null : get.call(this, kind, ...a); }; }`);
  return new Tab(name, page);
}

async function main(): Promise<void> {
  if (SHOTS) mkdirSync(SHOTS, { recursive: true });
  const unknown = ONLY?.filter((n) => !(n in CASES));
  if (unknown?.length) throw new Error(`no case ${unknown.join(', ')}; there are ${Object.keys(CASES).join(', ')}`);
  const release = await acquireLock('shot', (pids) => console.log(`two browsers are running (pids ${pids.join(', ')}); waiting`));
  const faults: string[] = [];
  let browser: Browser | null = null;
  try {
    await ensureServer();
    browser = await chromium.launch({ channel: 'chrome', headless: true, args: GPU_ARGS });
    for (const [name, c] of Object.entries(CASES)) {
      if (ONLY && !ONLY.includes(name)) continue;
      const t = await open(browser, name, c);
      try {
        await c.play(t);
        said(`${name}: done`);
      } catch (e) {
        faults.push(`${name}: ${e instanceof Failure ? e.message : String(e instanceof Error ? e.stack : e)}`);
        await t.shot('failed').catch(() => undefined);
      }
      faults.push(...t.errors.map((e) => `${name}, on the page: ${e}`));
      await t.page.context().close();
    }
  } finally {
    await browser?.close();
    await release();
  }
  if (faults.length) console.error(`FAIL\n${[...new Set(faults)].map((f) => `  ${f}`).join('\n')}`);
  else console.log(`PASS in ${((performance.now() - t0) / 1000).toFixed(0)} s`);
  process.exit(faults.length ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
