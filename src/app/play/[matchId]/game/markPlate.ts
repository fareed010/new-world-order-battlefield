/** The small plate at a mark of the war map: under the pointer at once, on a touch screen after a tap; the next tap on the same mark goes there. */
import type { GlobeMark } from '../game3d/contract';
import type { Box } from '../game3d/hudBoxes';
import { HOSTILE, INK, PLATE, READY, WARN, setFont } from './hudInk';
import { gridToScreen, type Camera } from './iso';
import { plateAt } from './stepMark';
import { markWords, type MarkWords } from './theatre/markWords';
import type { Crisis } from './theatre/view';

/** A tapped plate goes by itself. */
const TAPPED_MS = 8_000;
const COLOR = { ok: READY, warn: WARN, err: HOSTILE } as const;
const TALL = 40;
export const AGAIN = 'Tap it again to go there';

export class MarkPlate {
  private tapped: { mark: GlobeMark; atMs: number } | null = null;

  /** A finger on the map: true when it only asks what is there. */
  tap(c: Crisis | null, mark: GlobeMark | null, nowMs: number): boolean {
    const was = this.tapped && nowMs - this.tapped.atMs < TAPPED_MS ? this.tapped.mark : null;
    this.tapped = null;
    if (!c || !mark || (was && was.ids.some((id) => mark.ids.includes(id))) || !markWords(c, mark.ids)) return false;
    this.tapped = { mark, atMs: nowMs };
    return true;
  }

  /** `hovered`: the mark under a mouse. True when a plate is drawn. */
  draw(ctx: CanvasRenderingContext2D, dpr: number, cam: Camera, c: Crisis, hovered: GlobeMark | null, hud: readonly Box[], nowMs: number): boolean {
    if (this.tapped && nowMs - this.tapped.atMs >= TAPPED_MS) this.tapped = null;
    const mark = hovered ?? this.tapped?.mark;
    const words = mark && markWords(c, mark.ids);
    if (!mark || !words) return false;
    const at = gridToScreen(cam, mark.x + 0.5, mark.y + 0.5);
    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.plate(ctx, cam, at, words, !hovered, hud);
    ctx.restore();
    return true;
  }

  private plate(ctx: CanvasRenderingContext2D, cam: Camera, at: { x: number; y: number }, { title, line, tone }: MarkWords, touch: boolean, hud: readonly Box[]): void {
    const rows = [
      { text: title, face: 'label', px: 17, color: INK },
      { text: line, face: 'fact', px: 14, color: COLOR[tone] },
      ...(touch ? [{ text: AGAIN, face: 'fact', px: 14, color: INK } as const] : []),
    ] as const;
    let wide = 0;
    for (const r of rows) {
      setFont(ctx, r.face, r.px);
      wide = Math.max(wide, ctx.measureText(r.text).width);
    }
    const tall = TALL + (touch ? 18 : 0);
    const b = plateAt(at.x, at.y, wide + 16, { w: cam.viewW, h: cam.viewH }, hud, tall) ?? plateAt(Math.min(cam.viewW - wide / 2 - 12, Math.max(wide / 2 + 12, at.x)), at.y, wide + 16, { w: cam.viewW, h: cam.viewH }, [], tall);
    if (!b) return;
    ctx.fillStyle = PLATE;
    ctx.fillRect(b.x0, b.y0, b.x1 - b.x0, tall);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    rows.forEach((r, i) => {
      setFont(ctx, r.face, r.px);
      ctx.fillStyle = r.color;
      ctx.fillText(r.text, b.x0 + 8, b.y0 + 12 + i * 18);
    });
  }
}
