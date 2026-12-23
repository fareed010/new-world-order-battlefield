/** What is written over the menus' Earth: names, the battlefield, and who marches on it. Laid out after every frame. */
import type { EarthView } from '@/app/play/[matchId]/game3d/globe/EarthView';

type LonLat = readonly [number, number];

const D = Math.PI / 180;
/** Free space kept between two names, px. */
const GAP = 14;
const STEPS = 28;

const point = { x: 0, y: 0 };

/**
 * Puts every `[data-lon]` child of `layer` at its place on the globe and hides those behind it. Where names would
 * overlap, the earlier one in the document stays. A name that would cross `edge` stands left of its place.
 */
export function layOutNames(view: EarthView, layer: HTMLElement, edge = Infinity): void {
  const taken: { x0: number; x1: number; y0: number; y1: number }[] = [];
  for (const el of layer.children as HTMLCollectionOf<HTMLElement>) {
    const { lon, lat } = el.dataset;
    if (lon === undefined) continue;
    let shown = view.screenOf([Number(lon), Number(lat)], point);
    if (shown) {
      const [w, h] = [el.offsetWidth, el.offsetHeight];
      // Neither side has room on a narrow phone: the side that cuts off less.
      const left = point.x + w > edge && point.x + 9 - w > edge - point.x - w;
      const x0 = left ? point.x + 9 - w : point.x - 9;
      const box = { x0, x1: x0 + w + GAP, y0: point.y - h / 2, y1: point.y + h / 2 + GAP };
      shown = !taken.some((t) => box.x0 < t.x1 && box.x1 > t.x0 && box.y0 < t.y1 && box.y1 > t.y0);
      if (shown) {
        taken.push(box);
        el.style.flexDirection = left ? 'row-reverse' : '';
        el.style.transform = `translate(${(left ? point.x + 8 - w : point.x).toFixed(1)}px, ${point.y.toFixed(1)}px) translateY(-50%)`;
      }
    }
    el.style.visibility = shown ? 'visible' : 'hidden';
  }
}

const unit = ([lon, lat]: LonLat): [number, number, number] => [Math.cos(lat * D) * Math.cos(lon * D), Math.cos(lat * D) * Math.sin(lon * D), Math.sin(lat * D)];

/** The path over the ground from one place to another as SVG path data, without the part behind the Earth. */
export function routePath(view: EarthView, from: LonLat, to: LonLat): string {
  const [a, b] = [unit(from), unit(to)];
  const angle = Math.acos(Math.min(1, Math.max(-1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2])));
  // A nation at home marches nowhere.
  if (angle < 0.09) return '';
  let path = '';
  let on = false;
  for (let i = 0; i <= STEPS; i++) {
    const f = i / STEPS;
    const [p, q] = [Math.sin((1 - f) * angle) / Math.sin(angle), Math.sin(f * angle) / Math.sin(angle)];
    const [x, y, z] = [a[0] * p + b[0] * q, a[1] * p + b[1] * q, a[2] * p + b[2] * q];
    const seen = view.screenOf([Math.atan2(y, x) / D, Math.asin(Math.min(1, Math.max(-1, z))) / D], point, 1 + 0.07 * angle * Math.sin(f * Math.PI));
    if (seen) path += `${on ? 'L' : 'M'}${point.x.toFixed(1)} ${point.y.toFixed(1)}`;
    on = seen;
  }
  return path;
}
