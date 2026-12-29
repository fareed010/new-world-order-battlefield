/** Parts of silhouettes (Arms.icon) that every machine has, as SVG path data. Ground at y 29. */

/** Wheels with their hubs open, by the x of their axles: `fillRule="evenodd"`. */
export function wheels(axles: readonly number[], r: number, hub: number, y = 29 - r): string {
  const ring = (x: number, size: number) => `M${x} ${y - size}a${size} ${size} 0 1 0 0 ${2 * size} ${size} ${size} 0 0 0 0-${2 * size}Z`;
  return axles.map((x) => ring(x, r) + ring(x, hub)).join('');
}

/** A track from `from` to `to`, `high` tall, with so many road wheels: `fillRule="evenodd"`, `opacity="0.6"`. */
export function track(from: number, to: number, high: number, count: number): string {
  const top = 29 - high;
  const gap = (to - from - 2 * high) / (count - 1);
  return `M${from} ${top}H${to}l1.4 1.5L${to - 4} 29H${from + 4}l-5.4-${high - 1.5}Z${Array.from({ length: count }, (_, i) => {
    const r = high * 0.32;
    return `M${from + high + i * gap} ${29 - high / 2 - r}a${r} ${r} 0 1 0 0 ${2 * r} ${r} ${r} 0 0 0 0-${2 * r}Z`;
  }).join('')}`;
}
