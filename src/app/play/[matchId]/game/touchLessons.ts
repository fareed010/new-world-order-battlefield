/** What a finger can do on the battlefield, told one gesture at a time until the player has done it. */

import { isObject, localStore } from '@/lib/localStore';

export type Gesture = 'send' | 'drag' | 'pinch' | 'hold';
/** What is on the player's screen: a gesture still to learn, or, when those are done, what wins the battle. */
export type TouchLesson = 'pick' | Gesture | 'goal';

export const TOUCH_LESSON_TEXT: Readonly<Record<Exclude<TouchLesson, 'goal'>, string>> = {
  pick: 'Tap one of your units',
  send: 'Now tap the ground to send it there',
  drag: 'Drag with one finger to move the map',
  pinch: 'Pinch with two fingers to zoom',
  hold: 'Hold a finger on the ground to let go of your units',
};

const ORDER: readonly Gesture[] = ['send', 'drag', 'pinch', 'hold'];
/** A lesson that nobody follows makes room for the next after so many seconds of the battle. */
const STANDS_S = 40;
const GOAL_S = 10;

/** The gestures that this device's player has done. */
const learned = localStore<Partial<Record<Gesture, true>>>(
  'rts.touchLessons',
  () => ({}),
  (raw) => (isObject(raw) && Object.values(raw).every((v) => v === true) ? (raw as Partial<Record<Gesture, true>>) : null),
);

export class TouchLessons {
  private readonly over = new Set<Gesture | 'goal'>(ORDER.filter((g) => learned.get()[g]));
  private since: { of: Gesture | 'goal'; s: number } | null = null;

  did(gesture: Gesture): void {
    if (this.over.has(gesture) && learned.get()[gesture]) return;
    this.over.add(gesture);
    learned.set({ ...learned.get(), [gesture]: true });
  }

  /** The player closed the line: nothing more is told in this battle. */
  close(): void {
    for (const g of [...ORDER, 'goal'] as const) this.over.add(g);
  }

  /** The lesson at second `s` of the battle. Letting go is told only while there is something to let go. */
  now(s: number, unitsHeld: number): TouchLesson | null {
    const next = ([...ORDER, 'goal'] as const).find((g) => !this.over.has(g) && (g !== 'hold' || unitsHeld > 0));
    if (!next) return null;
    if (this.since?.of !== next) this.since = { of: next, s };
    if (s - this.since.s >= (next === 'goal' ? GOAL_S : STANDS_S)) {
      this.over.add(next);
      return this.now(s, unitsHeld);
    }
    return next === 'send' && unitsHeld === 0 ? 'pick' : next;
  }
}
