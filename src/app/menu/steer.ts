/** Arrow keys and the gamepad's stick over a screen of buttons: which one lies in a direction. Pure; checked by __checks__/menu.ts. */

export type Direction = 'up' | 'down' | 'left' | 'right';

export interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** What lies aside counts this many times what lies ahead, so a row or a column is followed before it is left. */
const ASIDE = 2.5;
/** Edges that overlap by less than this still count as one behind the other, px. */
const SLACK = 6;

/** The box as if the direction were down. */
const turned = (b: Box, dir: Direction): Box =>
  dir === 'down' ? b : dir === 'up' ? { left: b.left, right: b.right, top: -b.bottom, bottom: -b.top } : dir === 'right' ? { left: b.top, right: b.bottom, top: b.left, bottom: b.right } : { left: b.top, right: b.bottom, top: -b.right, bottom: -b.left };

/** Index of the nearest of `boxes` in that direction from `from`, or -1. */
export function nearest(from: Box, boxes: readonly Box[], dir: Direction): number {
  const f = turned(from, dir);
  let best = -1;
  let least = Infinity;
  boxes.forEach((box, i) => {
    const b = turned(box, dir);
    const ahead = b.top - f.bottom;
    if (ahead < -SLACK) return;
    const aside = Math.max(0, b.left - f.right, f.left - b.right);
    // Among those straight ahead the one whose near edges line up best.
    const cost = Math.max(0, ahead) + aside * ASIDE + Math.abs(b.left - f.left) * 0.05;
    if (cost < least) {
      least = cost;
      best = i;
    }
  });
  return best;
}

/**
 * The place of a control on the screen. A row's slider stands for the whole row. The buttons at the right end of a `data-row`
 * do so for up and down alone, as left and right go from one of them to the next.
 */
export function placeOf(el: Pick<Element, 'closest' | 'getBoundingClientRect'>, dir: Direction): Box {
  const row = dir === 'up' || dir === 'down' ? '.menu-option, [data-row]' : '.menu-option';
  return (el.closest(row) ?? el).getBoundingClientRect();
}

/** Steps a slider or a list to the left or right, as its own arrow keys do. False for anything else. */
export function adjust(el: Element | null, dir: Direction): boolean {
  if (dir !== 'left' && dir !== 'right') return false;
  if (el instanceof HTMLInputElement && el.type === 'range') {
    if (dir === 'right') el.stepUp();
    else el.stepDown();
  } else if (el instanceof HTMLSelectElement) {
    el.selectedIndex = Math.min(el.length - 1, Math.max(0, el.selectedIndex + (dir === 'right' ? 1 : -1)));
  } else return false;
  for (const type of ['input', 'change']) el.dispatchEvent(new Event(type, { bubbles: true }));
  return true;
}

/** One reading of a standard gamepad. */
export interface PadState {
  direction: Direction | null;
  confirm: boolean;
  back: boolean;
}
const STICK = 0.55;

/** `start`: whether Start confirms too. Not where it opens and shuts the menu itself. */
export function readPad(pad: Pick<Gamepad, 'axes'> & { buttons: readonly { pressed: boolean }[] }, start = true): PadState {
  const down = (i: number) => pad.buttons[i]?.pressed ?? false;
  const [x = 0, y = 0] = pad.axes;
  const upright = Math.abs(y) >= Math.abs(x);
  const direction: Direction | null =
    down(12) || (upright && y < -STICK) ? 'up' : down(13) || (upright && y > STICK) ? 'down' : down(14) || x < -STICK ? 'left' : down(15) || x > STICK ? 'right' : null;
  return { direction, confirm: down(0) || (start && down(9)), back: down(1) };
}
