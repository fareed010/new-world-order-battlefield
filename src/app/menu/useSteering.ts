'use client';

import { useEffect, useEffectEvent, useState, type RefObject } from 'react';
import { getAudio } from '@/app/audio/engine';
import { letterKey } from '@/app/audio/muteKey';
import { isTextEntry } from '@/app/audio/textEntry';
import { getProfileSnapshot } from '@/lib/profile';
import { adjust, nearest, placeOf, readPad, type Direction } from './steer';

const ARROWS: Readonly<Record<string, Direction>> = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right' };
/** Not the skip links: they are for Tab, and unseen until it reaches them. */
const REACHABLE = 'button:not(:disabled), a[href]:not([href^="#"]), input:not(:disabled), select:not(:disabled), summary';
/** A held stick repeats after the first of these, then every second one, ms. */
const REPEAT_MS = [380, 130] as const;

const shown = (el: HTMLElement) => el.getClientRects().length > 0 && !el.closest('[inert]') && getComputedStyle(el).visibility === 'visible';

/** A dialog over the page takes the keys and the gamepad while it is open. */
const dialogOver = () => [...document.querySelectorAll<HTMLDialogElement>('dialog[open]')].filter((d) => d.getClientRects().length > 0).at(-1) ?? null;

/** The messages at the edge (toasts/ToastHost.tsx) lie outside every screen; the keys reach those that are shown. */
const messages = () => document.querySelector<HTMLElement>('[data-toasts]');

/** How far an arrow key moves the page when there is nothing to go to that way, px. */
const SCROLL = 140;
function scroll(root: HTMLElement, dir: Direction): boolean {
  const box = [...root.querySelectorAll<HTMLElement>('[data-scroller]')].find(shown);
  if (!box || (dir !== 'up' && dir !== 'down')) return false;
  const before = box.scrollTop;
  box.scrollTop += dir === 'down' ? SCROLL : -SCROLL;
  return box.scrollTop !== before;
}

/** The item that glows although the focus is nowhere. */
const lit = (root: HTMLElement) => [...root.querySelectorAll<HTMLElement>('[data-lit="true"]')].find(shown) ?? null;

/** What a panel is there for: its large button, unless the keys are on something else. */
const mainOf = (root: HTMLElement) => [...root.querySelectorAll<HTMLElement>('[data-main]:not(:disabled)')].find(shown) ?? null;

/** What a button has opened over the page. The controls under it are still there: the arrows leave it by that button alone. */
const popoverIn = (root: HTMLElement) => [...root.querySelectorAll<HTMLElement>('[role="dialog"]')].find(shown) ?? null;

/** A group of radios is entered at the one that is chosen. */
const chosenOf = (el?: HTMLElement) => (el?.role === 'radio' ? el.closest('[role="radiogroup"]')?.querySelector<HTMLElement>('[aria-checked="true"]') : null) ?? null;

/** Moves the focus over what is on the screen. In a group of radios it chooses as it goes. False when nothing lies there. */
function steer(root: HTMLElement, dir: Direction): boolean {
  // Behind a dialog nothing else can be reached.
  const beside = root instanceof HTMLDialogElement ? null : messages();
  const all = [root, beside].flatMap((r) => [...(r?.querySelectorAll<HTMLElement>(REACHABLE) ?? [])]).filter(shown);
  const active = document.activeElement as HTMLElement | null;
  const from = active && active !== root && (root.contains(active) || beside?.contains(active)) ? active : lit(root);
  if (!from) {
    // The first press starts with what the page is about, not with the way out of it.
    const first = all.find((el) => !el.closest('[data-back]')) ?? all[0];
    (chosenOf(first) ?? first)?.focus();
    return all.length > 0;
  }
  const popover = popoverIn(root);
  const opener = popover?.parentElement?.querySelector<HTMLElement>('[aria-haspopup="dialog"][aria-expanded="true"]');
  const within = popover?.contains(from) ?? false;
  const upright = dir === 'up' || dir === 'down';
  const column = upright && !within ? from.closest('[data-column]') : null;
  const others = all.filter((el) => el !== from && (!column || column.contains(el)));
  const nearestOf = (some: HTMLElement[]): HTMLElement | undefined => some[nearest(placeOf(from, dir), some.map((el) => placeOf(el, dir)), dir)];
  let to = within || from === opener ? nearestOf(others.filter((el) => el === opener || popover?.contains(el))) : undefined;
  if (!to && !within) to = nearestOf(others);
  // The main menu goes round.
  if (!to && column) to = dir === 'down' ? others[0] : others.at(-1);
  if (!to) return scroll(root, dir);
  const chooses = to.role === 'radio' && to.closest('[role="radiogroup"]')?.contains(from);
  if (chooses) to.click();
  else to = chosenOf(to) ?? to;
  to.focus({ preventScroll: true });
  to.scrollIntoView({ block: 'nearest' });
  // A choice is heard already, as the click it is.
  if (!chooses) getAudio().playUi('ui_hover');
  return true;
}

export type Device = 'keys' | 'pad';

export interface Steering {
  /** Whatever starts the menu: the title moment takes every key. */
  anyKey: (() => void) | null;
  /** Without it the page answers Esc itself, and a gamepad's B is pressed as Esc. */
  back?: () => void;
  /** False where Start of a gamepad has another meaning than A. */
  start?: boolean;
  /** The P key, where there is a battle to start. */
  play?: () => void;
}

/** Keyboard and gamepad for everything under `root`. Returns which of the two was used last. */
export function useSteering(root: RefObject<HTMLElement | null>, { anyKey, back, play, start: startConfirms = true }: Steering): Device {
  const [device, setDevice] = useState<Device>('keys');

  const press = () => {
    if (anyKey) return anyKey();
    const active = document.activeElement;
    const scope = dialogOver() ?? root.current;
    if (!scope) return;
    if (active instanceof HTMLElement && (scope.contains(active) || messages()?.contains(active)) && active.matches(REACHABLE)) active.click();
    else (lit(scope) ?? mainOf(scope))?.click();
  };
  const onKey = useEffectEvent((e: KeyboardEvent) => {
    if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || !root.current) return;
    const at = e.target as HTMLElement;
    const over = dialogOver();
    // A click beside everything, or the skip link, leaves the focus on what the menu stands in.
    const nowhere = at.contains(root.current) && at !== root.current;
    if (!nowhere && !root.current.contains(at) && !over?.contains(at) && !messages()?.contains(at)) return;
    setDevice('keys');
    if (anyKey) {
      if (e.repeat || e.key === 'Shift' || e.key === 'Tab') return;
      e.preventDefault();
      return anyKey();
    }
    const dir = ARROWS[e.key];
    if (dir) {
      if ((dir === 'left' || dir === 'right') && (isTextEntry(at) || at.matches('select, input[type="range"]'))) return;
      if (steer(over ?? root.current, dir)) {
        e.preventDefault();
        // A radio's own arrow keys would move the choice a second time.
        e.stopPropagation();
      }
    } else if (e.key === 'Escape') {
      // A dialog closes itself; what is being typed is let go of first.
      if (over || !back) return;
      if (isTextEntry(at)) return at.blur();
      e.preventDefault();
      back();
    } else if (over) {
      return;
    } else if ((e.key === 'Enter' || e.key === ' ') && (nowhere || at.id === 'panel-title') && !e.repeat) {
      e.preventDefault();
      press();
    } else if (play && letterKey(e) === 'p' && !e.repeat && !isTextEntry(at) && getProfileSnapshot().prefs.letterShortcuts) {
      e.preventDefault();
      play();
    }
  });

  const onPad = useEffectEvent((what: Direction | 'confirm' | 'back') => {
    setDevice('pad');
    if (!root.current) return;
    if (anyKey) return anyKey();
    const over = dialogOver();
    if (what === 'confirm') press();
    else if (what !== 'back') {
      if (!adjust(document.activeElement, what)) steer(over ?? root.current, what);
    }
    else if (over) over.dispatchEvent(new Event('cancel', { cancelable: true }));
    else if (back) back();
    else document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
  });

  useEffect(() => {
    const listen = (e: KeyboardEvent) => onKey(e);
    window.addEventListener('keydown', listen, true);
    return () => window.removeEventListener('keydown', listen, true);
  }, []);

  const read = useEffectEvent((pad: Gamepad) => readPad(pad, startConfirms));
  useEffect(() => {
    let frame = 0;
    let held: Direction | null = null;
    let again = 0;
    // A button still held from the screen before is not a press.
    let [confirm, back] = [true, true];
    const poll = (now: number) => {
      const pad = navigator.getGamepads().find((p) => p?.connected);
      frame = pad ? requestAnimationFrame(poll) : 0;
      if (!pad || !document.hasFocus()) return;
      const s = read(pad);
      if (s.direction && (s.direction !== held || now >= again)) {
        again = now + REPEAT_MS[s.direction === held ? 1 : 0];
        onPad(s.direction);
      }
      held = s.direction;
      if (s.confirm && !confirm) onPad('confirm');
      if (s.back && !back) onPad('back');
      [confirm, back] = [s.confirm, s.back];
    };
    const start = () => {
      if (!frame) frame = requestAnimationFrame(poll);
    };
    window.addEventListener('gamepadconnected', start);
    if (navigator.getGamepads?.().some(Boolean)) start();
    return () => {
      window.removeEventListener('gamepadconnected', start);
      cancelAnimationFrame(frame);
    };
  }, []);

  return device;
}
