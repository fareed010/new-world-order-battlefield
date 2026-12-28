/** What stands on the plate of a ridden unit, and how large, so that no word meets another: its name over its hull in figures, and beside those what is happening to it. */

import type { Face } from './hudInk';

/** From the edges of the plate to its words, which keep off its slanted ends. */
export const PLATE_LEFT = 24;
export const PLATE_RIGHT = 16;
const GAP = 8;
const NAME_PX = { most: 19, least: 14 } as const;

/** Width of a word in this face at so many pixels. */
export type Measure = (s: string, px: number, face: Face) => number;

export interface PlatePlan {
  name: { text: string; px: number };
  figurePx: number;
  /** The whole hull after what is left of it, where there is room: the bar under it says the same. */
  max: { text: string; px: number; x: number } | null;
  note: { text: string; px: number } | null;
}

/** `names`: the name, then shorter ones; `notes`: one thing in several wordings, the best first. */
export function platePlan(width: number, hull: { hp: number; maxHp: number }, names: readonly string[], notes: readonly string[], measure: Measure): PlatePlan {
  const small = width < 240;
  const room = width - PLATE_LEFT - PLATE_RIGHT;
  const fitting = (s: string) => Math.min(NAME_PX.most, Math.floor((NAME_PX.most * room) / measure(s, NAME_PX.most, 'label')));
  const text = names.find((s) => fitting(s) >= NAME_PX.least) ?? names[names.length - 1];
  const figurePx = small ? 28 : 31;
  const shown = measure(`${hull.hp}`, figurePx, 'figure');
  const max = { text: `/ ${hull.maxHp}`, px: small ? 15 : 17, x: PLATE_LEFT + shown + 6 };
  const maxW = 6 + measure(max.text, max.px, 'fact');
  const px = small ? 14 : 16;
  const fits = (s: string, more: number) => shown + more + GAP + measure(s, px, 'label') <= room;
  const beside = notes.find((s) => fits(s, maxW));
  const alone = beside ?? notes.find((s) => fits(s, 0));
  return { name: { text, px: fitting(text) }, figurePx, max: alone !== undefined && beside === undefined ? null : max, note: alone === undefined ? null : { text: alone, px } };
}
