/** Which keys of a ridden unit the player knows by now: a hint fades for good once its key has been used a few times. */

import { isObject, localStore } from '@/lib/localStore';

export type Lesson = 'drive' | 'fire' | 'sight' | 'ability' | 'view' | 'course' | 'next' | 'command' | 'deploy' | 'unload' | 'map';

/** What it takes to know each: seconds at the wheel, else times used. */
const NEEDED: Readonly<Record<Lesson, number>> = { drive: 8, fire: 4, sight: 2, ability: 2, view: 2, course: 2, next: 2, command: 2, deploy: 1, unload: 1, map: 2 };
const FADE_MS = 1500;

/** How far each is learned; a gamepad's buttons are learned apart from the keys. */
const learned = localStore<Record<string, number>>(
  'rts.keyLessons',
  () => ({}),
  (raw) => (isObject(raw) && Object.values(raw).every((v) => typeof v === 'number') ? (raw as Record<string, number>) : null),
);

export class KeyLessons {
  private readonly done: Record<string, number> = { ...learned.get() };
  private readonly fadeFrom: Record<string, number> = {};

  /** `amount`: seconds or times. Kept on the device once a whole use has been added. */
  used(lesson: Lesson, pad: boolean, nowMs: number, amount = 1): void {
    const id = pad ? `pad.${lesson}` : lesson;
    const had = this.done[id] ?? 0;
    const need = NEEDED[lesson];
    if (had >= need) return;
    this.done[id] = had + amount;
    if (this.done[id] >= need) this.fadeFrom[id] = nowMs;
    if (Math.floor(had) !== Math.floor(this.done[id])) learned.set({ ...this.done });
  }

  /** How much of the hint is still to be seen: 1 until it is learned, 0 from the end of its fade on. */
  shown(lesson: Lesson, pad: boolean, nowMs: number): number {
    const id = pad ? `pad.${lesson}` : lesson;
    if ((this.done[id] ?? 0) < NEEDED[lesson]) return 1;
    const from = this.fadeFrom[id];
    return from === undefined ? 0 : Math.max(0, 1 - (nowMs - from) / FADE_MS);
  }
}
