/** The word "Reach" on the line round what an armed weapon reaches: at a free place of that line, or nowhere. */
import { Berths } from '../game3d/globe/berths';
import { clear } from '../game3d/globe/names';
import { CTA, PLATE, setFont } from './hudInk';

interface Point {
  readonly x: number;
  readonly y: number;
}
const TALL = 22;

export class ReachLabel {
  private readonly berths = new Berths();

  /** Its middle, `wide` px across: the free place nearest to the middle of the line; `boxes` are four numbers for each name, mark and panel. It stays while its place is free. */
  at(line: readonly Point[], wide: number, view: { w: number; h: number }, boxes: readonly number[], nowMs: number): Point | null {
    const middle = line.length >> 1;
    const spots = line.map((p, i) => ({ p, far: Math.abs(i - middle) })).sort((a, b) => a.far - b.far);
    const [w, h] = [wide / 2 + 2, TALL / 2 + 2];
    const place = this.berths.put('reach', ['Reach'], () => spots.length, (_, n) => [spots[n].p.x, spots[n].p.y], nowMs, (_, x, y) => x - w >= 0 && y - h >= 0 && x + w <= view.w && y + h <= view.h && clear(boxes, x - w, y - h, x + w, y + h));
    return place && { x: place[0], y: place[1] };
  }

  draw(ctx: CanvasRenderingContext2D, line: readonly Point[], view: { w: number; h: number }, boxes: readonly number[], nowMs: number): void {
    setFont(ctx, 'label', 16);
    const wide = ctx.measureText('Reach').width + 14;
    const at = this.at(line, wide, view, boxes, nowMs);
    if (!at) return;
    ctx.textAlign = 'center';
    ctx.fillStyle = PLATE;
    ctx.fillRect(at.x - wide / 2, at.y - TALL / 2, wide, TALL);
    ctx.fillStyle = CTA;
    ctx.fillText('Reach', at.x, at.y + 6);
  }
}
