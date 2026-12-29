/** The quiet gold ring of the lit next step on the map, with the name of the place and the way of what is sent there. */
import type { Box } from '../game3d/hudBoxes';
import { strokeDashed } from './dashedRoute';
import { CTA, PLATE, setFont } from './hudInk';
import { gridToScreen, type Camera } from './iso';
import type { StepPlace } from './theatre/stepPlace';

const RING = 15;
const NAME = { px: 15, tall: 20, away: RING + 4 } as const;
const DARK_EDGE = 'rgba(0,0,0,0.55)';

/** Where the plate stands: under the ring, over it, or beside it, clear of the HUD and whole on the screen; null = no room. */
export function plateAt(x: number, y: number, wide: number, view: { w: number; h: number }, hud: readonly Box[], tall: number = NAME.tall): Box | null {
  const { away } = NAME;
  const spots = [[x - wide / 2, y + away], [x - wide / 2, y - away - tall], [x + away, y - tall / 2], [x - away - wide, y - tall / 2]];
  for (const [x0, y0] of spots) {
    const b = { x0, y0, x1: x0 + wide, y1: y0 + tall };
    if (b.x0 >= 2 && b.y0 >= 2 && b.x1 <= view.w - 2 && b.y1 <= view.h - 2 && !hud.some((o) => b.x0 < o.x1 && b.x1 > o.x0 && b.y0 < o.y1 && b.y1 > o.y0)) return b;
  }
  return null;
}

export function drawStepMark(ctx: CanvasRenderingContext2D, dpr: number, cam: Camera, { at, name, from }: StepPlace, hud: readonly Box[], /** Another plate is up: this one keeps quiet. */ bare = false, /** Names and marks, four numbers each: its own name keeps clear of them where it can. */ written: readonly number[] = []): Box | null {
  const p = gridToScreen(cam, at.x + 0.5, at.y + 0.5);
  ctx.save();
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  for (const [width, color] of [[3.5, DARK_EDGE], [1.5, CTA]] as const) {
    ctx.lineWidth = width;
    ctx.strokeStyle = color;
    const ways = from.flatMap((f) => {
      const a = gridToScreen(cam, f.x + 0.5, f.y + 0.5);
      const far = Math.hypot(p.x - a.x, p.y - a.y);
      // It ends at the ring.
      return far > RING * 2 ? [[a, { x: p.x - ((p.x - a.x) * RING) / far, y: p.y - ((p.y - a.y) * RING) / far }] as const] : [];
    });
    if (ways.length) strokeDashed(ctx, cam, ways, [4, 6]);
    ctx.lineWidth = width + 0.5;
    ctx.beginPath();
    ctx.arc(p.x, p.y, RING, 0, Math.PI * 2);
    ctx.stroke();
  }
  setFont(ctx, 'label', NAME.px);
  const wide = ctx.measureText(name).width + 12;
  const view = { w: cam.viewW, h: cam.viewH };
  const names = Array.from({ length: written.length / 4 }, (_, i): Box => ({ x0: written[i * 4], y0: written[i * 4 + 1], x1: written[i * 4 + 2], y1: written[i * 4 + 3] }));
  const seen = p.x > -RING && p.y > -RING && p.x < cam.viewW + RING && p.y < cam.viewH + RING;
  const b = bare || !seen ? null : (plateAt(p.x, p.y, wide, view, [...hud, ...names]) ?? plateAt(p.x, p.y, wide, view, hud));
  if (b) {
    ctx.fillStyle = PLATE;
    ctx.fillRect(b.x0, b.y0, b.x1 - b.x0, NAME.tall);
    ctx.fillStyle = CTA;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(name, b.x0 + 6, b.y0 + NAME.tall / 2 + 0.5);
  }
  ctx.restore();
  return b;
}
