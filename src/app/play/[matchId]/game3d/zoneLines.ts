/** The frontiers of a theatre as smooth lines, traced from its zones: for the ground and for the Earth seen from above. */

import { ZONE_NONE } from '@/config/theatre/zones';

export interface ZoneLine {
  /** Zone on the left and on the right of the line as it runs, x to the east and z to the south. */
  readonly left: string;
  readonly right: string;
  /** x, z, x, z… in tiles. */
  readonly points: readonly number[];
}

/** Dry ground without a zone is the line itself as the map draws it, a tile wide: it falls to the nearest zone. */
export function filled(rows: readonly string[], dry: (x: number, y: number) => boolean): string[][] {
  const out = rows.map((r) => [...r]);
  let edge: [number, number][] = [];
  out.forEach((r, y) => r.forEach((c, x) => c !== ZONE_NONE && edge.push([x, y])));
  while (edge.length) {
    const next: [number, number][] = [];
    for (const [x, y] of edge)
      for (const [i, j] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        if (out[y + j]?.[x + i] !== ZONE_NONE || !dry(x + i, y + j)) continue;
        out[y + j][x + i] = out[y][x];
        next.push([x + i, y + j]);
      }
    edge = next;
  }
  return out;
}

/** Corners cut twice: steps of whole tiles become a curve. The ends stay. */
function rounded(p: readonly number[]): number[] {
  let from = [...p];
  // First to the middles of the steps, which straightens a staircase.
  const mid = [from[0], from[1]];
  for (let i = 0; i + 3 < from.length; i += 2) mid.push((from[i] + from[i + 2]) / 2, (from[i + 1] + from[i + 3]) / 2);
  mid.push(from[from.length - 2], from[from.length - 1]);
  from = mid;
  for (let pass = 0; pass < 2; pass++) {
    const to = [from[0], from[1]];
    for (let i = 0; i + 3 < from.length; i += 2) {
      const [ax, az, bx, bz] = [from[i], from[i + 1], from[i + 2], from[i + 3]];
      to.push(ax * 0.75 + bx * 0.25, az * 0.75 + bz * 0.25, ax * 0.25 + bx * 0.75, az * 0.25 + bz * 0.75);
    }
    to.push(from[from.length - 2], from[from.length - 1]);
    from = to;
  }
  return from;
}

export function zoneLines(rows: readonly string[], dry: (x: number, y: number) => boolean): ZoneLine[] {
  const zones = filled(rows, dry);
  const wide = rows[0].length + 1;
  /** Steps from corner to corner of the tiles, by the corner they start at: [to, left zone, right zone]. */
  const steps = new Map<number, [number, string, string][]>();
  const add = (a: number, b: number, left: string, right: string) => {
    for (const [from, to, l, r] of [[a, b, left, right], [b, a, right, left]] as const) {
      const list = steps.get(from);
      if (list) list.push([to, l, r]);
      else steps.set(from, [[to, l, r]]);
    }
  };
  zones.forEach((row, y) =>
    row.forEach((c, x) => {
      if (c === ZONE_NONE) return;
      const [e, s] = [row[x + 1] ?? ZONE_NONE, zones[y + 1]?.[x] ?? ZONE_NONE];
      // Southwards along the east side: east lies on the left hand.
      if (e !== ZONE_NONE && e !== c) add(y * wide + x + 1, (y + 1) * wide + x + 1, e, c);
      // Eastwards along the south side: north lies on the left hand.
      if (s !== ZONE_NONE && s !== c) add((y + 1) * wide + x, (y + 1) * wide + x + 1, c, s);
    }),
  );
  const done = new Set<string>();
  const key = (a: number, b: number) => (a < b ? `${a}-${b}` : `${b}-${a}`);
  const lines: ZoneLine[] = [];
  const walk = (start: number, first: readonly [number, string, string]) => {
    if (done.has(key(start, first[0]))) return;
    const [, left, right] = first;
    const path = [start];
    let at = start;
    let next: readonly [number, string, string] | undefined = first;
    while (next && !done.has(key(at, next[0]))) {
      done.add(key(at, next[0]));
      at = next[0];
      path.push(at);
      const on: [number, string, string][] = steps.get(at)!;
      next = on.length === 2 ? on.find((s) => !done.has(key(at, s[0])) && s[1] === left && s[2] === right) : undefined;
    }
    if (path.length > 2) lines.push({ left, right, points: rounded(path.flatMap((p) => [p % wide, Math.floor(p / wide)])) });
  };
  for (const [from, list] of steps) if (list.length !== 2) for (const s of list) walk(from, s);
  for (const [from, list] of steps) for (const s of list) walk(from, s);
  return lines;
}

/** Whose friend a zone is: 0 or 1 = that side's home or its host, -1 = nobody's yet. */
export function leaning(zone: string, home: readonly [string, string], states: readonly { readonly mapChar: string }[], grants: readonly { readonly grant: readonly [number, number] }[]): -1 | 0 | 1 {
  if (zone === home[0]) return 0;
  if (zone === home[1]) return 1;
  const g = grants[states.findIndex((s) => s.mapChar === zone)]?.grant;
  return g && g[0] >= 2 ? 0 : g && g[1] >= 2 ? 1 : -1;
}
