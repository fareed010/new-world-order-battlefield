/** Which place the open talk board marks first: one that is seen on the screen and lies under no panel, the board itself included. */
import { HudBoxes, type Box } from '../game3d/hudBoxes';
import type { TilePos } from '@/shared/types';
import { gridToScreen, type Camera } from './iso';

/** With so much room, px, all of its ring is clear; with less than TIGHT it is hidden. */
const ROOM = 22;
const TIGHT = 6;
/** A place whose ring is cut off comes after every clear one, and a hidden one after those: no press is so far off. */
const CUT = 10_000;
const HIDDEN = 20_000;
/** A press this near means the place itself, px; further off it means the ground there. */
export const TALK_TAP_PX = 60;

/** How far a place is from `from` on the screen, px, and more where it is not seen well. */
export function talkFar(cam: Camera, from: TilePos, hud: readonly Box[] = new HudBoxes().at(0)): (p: TilePos) => number {
  const a = gridToScreen(cam, from.x + 0.5, from.y + 0.5);
  return (p) => {
    const b = gridToScreen(cam, p.x + 0.5, p.y + 0.5);
    const clear = (room: number) => b.x >= room && b.y >= room && b.x <= cam.viewW - room && b.y <= cam.viewH - room && !hud.some((o) => b.x > o.x0 - room && b.x < o.x1 + room && b.y > o.y0 - room && b.y < o.y1 + room);
    return Math.hypot(a.x - b.x, a.y - b.y) + (clear(ROOM) ? 0 : clear(TIGHT) ? CUT : HIDDEN);
  };
}
