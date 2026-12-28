/** A gamepad as the driver's seat reads it (standard mapping): sticks past their dead zone, and what was just pressed. */

import type { CursorMove } from './buildDeck';

const DEAD = 0.16;
const TRIGGER = 0.3;

/** Standard-mapping button of each action, and its name on the pad. */
export const PAD = {
  ability: { button: 0, name: 'A' },
  command: { button: 1, name: 'B' },
  next: { button: 2, name: 'X' },
  view: { button: 3, name: 'Y' },
  alert: { button: 4, name: 'LB' },
  course: { button: 5, name: 'RB' },
  sight: { button: 6, name: 'LT' },
  fire: { button: 7, name: 'RT' },
  map: { button: 8, name: 'Back' },
  menu: { button: 9, name: 'Start' },
  airlift: { button: 11, name: 'R3' },
  follow: { button: 12, name: 'D-pad up' },
  attack: { button: 15, name: 'D-pad right' },
  hold: { button: 13, name: 'D-pad down' },
  build: { button: 14, name: 'D-pad left' },
  deploy: { button: 10, name: 'L3' },
} as const;
export type PadAction = keyof typeof PAD;

/** The keys of the command view that a gamepad has a button for. The caps in its HUD show that one (D: the D-pad), and none where there is none. */
export const COMMAND_PAD: Readonly<Record<string, string>> = {
  Esc: PAD.menu.name,
  V: PAD.view.name,
  Q: PAD.next.name,
  Space: PAD.alert.name,
  T: PAD.course.name,
  O: PAD.map.name,
  H: 'D↑',
  X: 'D↓',
  E: 'D→',
  Z: 'D←',
  F: PAD.deploy.name,
};

/** What the pad's buttons do while the build cards are up; the sticks and triggers keep driving and shooting. */
export type DeckPadAct = CursorMove | 'tabBack' | 'tabOn' | 'pick' | 'cancel' | 'repeat';
export const DECK_PAD: readonly (readonly [PadAction, DeckPadAct])[] = [
  ['follow', 'up'],
  ['hold', 'down'],
  ['build', 'left'],
  ['attack', 'right'],
  ['alert', 'tabBack'],
  ['course', 'tabOn'],
  ['ability', 'pick'],
  ['next', 'cancel'],
  ['view', 'repeat'],
];

const ACTIONS = Object.keys(PAD) as PadAction[];

export interface PadLike {
  readonly connected: boolean;
  readonly axes: readonly number[];
  readonly buttons: readonly { readonly pressed: boolean; readonly value: number }[];
}

/** A stick with its dead zone cut out of the middle, its length still running from 0 to 1. */
export function stickOf(x: number, y: number): { x: number; y: number } {
  const d = Math.hypot(x, y);
  if (!(d > DEAD)) return { x: 0, y: 0 };
  const k = Math.min(1, (d - DEAD) / (1 - DEAD)) / d;
  return { x: x * k, y: y * k };
}

export function padNow(): Gamepad | null {
  if (typeof navigator === 'undefined' || !navigator.getGamepads || !document.hasFocus()) return null;
  for (const p of navigator.getGamepads()) if (p?.connected && p.mapping === 'standard') return p;
  return null;
}

/** Somebody's hand is on it. */
export function padHeld(pad: PadLike | null): boolean {
  if (!pad?.connected) return false;
  const pushed = (i: number) => Math.hypot(pad.axes[i] ?? 0, pad.axes[i + 1] ?? 0) > DEAD;
  return pushed(0) || pushed(2) || pad.buttons.some((b) => b.pressed || b.value > TRIGGER);
}

export class PadReader {
  drive = { x: 0, y: 0 };
  look = { x: 0, y: 0 };
  /** Touched since the last read. */
  active = false;
  private readonly down = new Set<PadAction>();
  private readonly changed = new Map<PadAction, boolean>();

  /** Read the pad. False when there is none. */
  read(pad: PadLike | null): boolean {
    this.changed.clear();
    if (!pad?.connected) {
      for (const a of this.down) this.changed.set(a, false);
      this.down.clear();
      this.drive = this.look = { x: 0, y: 0 };
      this.active = false;
      return false;
    }
    this.drive = stickOf(pad.axes[0] ?? 0, pad.axes[1] ?? 0);
    this.look = stickOf(pad.axes[2] ?? 0, pad.axes[3] ?? 0);
    for (const a of ACTIONS) {
      const b = pad.buttons[PAD[a].button];
      const on = !!b && (b.pressed || b.value > TRIGGER);
      if (on === this.down.has(a)) continue;
      if (on) this.down.add(a);
      else this.down.delete(a);
      this.changed.set(a, on);
    }
    this.active = this.changed.size > 0 || this.drive.x !== 0 || this.drive.y !== 0 || this.look.x !== 0 || this.look.y !== 0;
    return true;
  }

  get anyPressed(): boolean {
    return [...this.changed.values()].includes(true);
  }

  pressed(a: PadAction): boolean {
    return this.changed.get(a) === true;
  }

  /** Pressed or let go just now (null = neither). */
  turned(a: PadAction): boolean | null {
    return this.changed.get(a) ?? null;
  }
}

/** Calls `fn` for every press of a button, until the returned function is called. One already held is no press. */
export function onPadPress(fn: () => void): () => void {
  const pad = new PadReader();
  pad.read(padNow());
  let frame = requestAnimationFrame(function poll() {
    frame = requestAnimationFrame(poll);
    if (pad.read(padNow()) && pad.anyPressed) fn();
  });
  return () => cancelAnimationFrame(frame);
}

/** Fine near the middle, quick at the rim. */
export const curve = (v: number): number => v * (0.35 + 0.65 * v * v);
