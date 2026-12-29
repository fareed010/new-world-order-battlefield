/**
 * Deterministic A* on the tile grid.
 *
 * - 8-directional, integer costs: 10 straight, 14 diagonal. No corner cutting
 *   (a diagonal step needs both orthogonal neighbours passable).
 * - Octile heuristic, binary heap ordered by (f, h, tile index) so ties always
 *   resolve identically on every peer.
 * - Node expansion cap; if the goal is not reached (blocked / unreachable / cap hit)
 *   the path to the expanded node closest to the goal (h, then g, then index) is returned.
 * - A blocked goal is first retargeted to the nearest passable tile (ring search).
 * - Structures and impassable terrain block (via the passable callback); units don't.
 */

export type PassableFn = (tileIndex: number) => boolean;

/**
 * Static connectivity components (8-connected, same no-corner-cutting rule as A*) of the tiles
 * where `passable` holds. Tiles that fail it get -1. Labels are assigned in row-major scan order.
 */
export function computeComponents(width: number, height: number, passable: PassableFn): Int32Array {
  const n = width * height;
  const comp = new Int32Array(n).fill(-1);
  const queue = new Int32Array(n);
  let label = 0;
  for (let s = 0; s < n; s++) {
    if (comp[s] !== -1 || !passable(s)) continue;
    let head = 0;
    let tail = 0;
    queue[tail++] = s;
    comp[s] = label;
    while (head < tail) {
      const cur = queue[head++];
      const cx = cur % width;
      const cy = (cur - cx) / width;
      for (let d = 0; d < 8; d++) {
        const [dx, dy] = DIRS[d];
        const nx = cx + dx;
        const ny = cy + dy;
        if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
        const ni = ny * width + nx;
        if (comp[ni] !== -1 || !passable(ni)) continue;
        if (dx !== 0 && dy !== 0 && (!passable(cy * width + nx) || !passable(ny * width + cx))) continue;
        comp[ni] = label;
        queue[tail++] = ni;
      }
    }
    label++;
  }
  return comp;
}

const DIRS: ReadonlyArray<readonly [number, number, number]> = [
  [1, 0, 10],
  [0, 1, 10],
  [-1, 0, 10],
  [0, -1, 10],
  [1, 1, 14],
  [-1, 1, 14],
  [-1, -1, 14],
  [1, -1, 14],
];

function octile(ax: number, ay: number, bx: number, by: number): number {
  const dx = Math.abs(ax - bx);
  const dy = Math.abs(ay - by);
  return dx > dy ? 10 * dx + 4 * dy : 10 * dy + 4 * dx;
}

export class Pathfinder {
  private readonly g: Int32Array;
  private readonly parent: Int32Array;
  private readonly seen: Uint32Array;
  private readonly closed: Uint32Array;
  private stamp = 0;
  /** How many tiles the last findPath looked at. */
  expanded = 0;
  // heap entries (parallel arrays)
  private hf: number[] = [];
  private hh: number[] = [];
  private hi: number[] = [];

  constructor(
    readonly width: number,
    readonly height: number,
  ) {
    const n = width * height;
    this.g = new Int32Array(n);
    this.parent = new Int32Array(n);
    this.seen = new Uint32Array(n);
    this.closed = new Uint32Array(n);
  }

  /** Nearest passable tile to idx by Chebyshev rings (deterministic scan order), or -1. */
  nearestPassable(idx: number, passable: PassableFn, maxRadius = 10): number {
    if (passable(idx)) return idx;
    const x0 = idx % this.width;
    const y0 = Math.floor(idx / this.width);
    for (let d = 1; d <= maxRadius; d++) {
      let best = -1;
      let bestD = 0;
      for (let y = y0 - d; y <= y0 + d; y++) {
        if (y < 0 || y >= this.height) continue;
        // Only the ring's perimeter, still in row-major order (same result as a full-square scan).
        const edgeRow = y === y0 - d || y === y0 + d;
        for (let x = x0 - d; x <= x0 + d; x += edgeRow ? 1 : 2 * d) {
          if (x < 0 || x >= this.width) continue;
          const i = y * this.width + x;
          if (!passable(i)) continue;
          const dd = (x - x0) * (x - x0) + (y - y0) * (y - y0);
          if (best === -1 || dd < bestD) {
            best = i;
            bestD = dd;
          }
        }
      }
      if (best !== -1) return best;
    }
    return -1;
  }

  /**
   * Path from start to goal as tile indices, excluding start, including the reached tile.
   * Returns [] when start === goal or nothing better than start is reachable.
   */
  findPath(start: number, goal: number, passable: PassableFn, maxExpansions: number): number[] {
    const W = this.width;
    const H = this.height;
    const n = W * H;
    if (start < 0 || start >= n || goal < 0 || goal >= n) return [];
    if (!passable(goal)) {
      const alt = this.nearestPassable(goal, passable);
      if (alt !== -1) goal = alt;
    }
    this.expanded = 0;
    if (start === goal) return [];

    this.stamp = (this.stamp + 1) >>> 0;
    if (this.stamp === 0) {
      this.seen.fill(0);
      this.closed.fill(0);
      this.stamp = 1;
    }
    const stamp = this.stamp;
    const gx = goal % W;
    const gy = Math.floor(goal / W);
    this.hf.length = 0;
    this.hh.length = 0;
    this.hi.length = 0;

    const sx = start % W;
    const sy = Math.floor(start / W);
    this.seen[start] = stamp;
    this.g[start] = 0;
    this.parent[start] = -1;
    const h0 = octile(sx, sy, gx, gy);
    this.push(h0, h0, start);

    let best = start;
    let bestH = h0;
    let bestG = 0;
    let expansions = 0;
    let reached = false;

    while (this.hi.length > 0) {
      const cur = this.hi[0];
      this.pop();
      if (this.closed[cur] === stamp) continue;
      this.closed[cur] = stamp;
      const cx = cur % W;
      const cy = Math.floor(cur / W);
      const cg = this.g[cur];
      const ch = octile(cx, cy, gx, gy);
      if (ch < bestH || (ch === bestH && (cg < bestG || (cg === bestG && cur < best)))) {
        best = cur;
        bestH = ch;
        bestG = cg;
      }
      if (cur === goal) {
        reached = true;
        break;
      }
      if (++expansions > maxExpansions) break;

      for (let d = 0; d < 8; d++) {
        const [dx, dy, cost] = DIRS[d];
        const nx = cx + dx;
        const ny = cy + dy;
        if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
        const ni = ny * W + nx;
        if (this.closed[ni] === stamp) continue;
        if (!passable(ni)) continue;
        if (dx !== 0 && dy !== 0) {
          if (!passable(cy * W + nx) || !passable(ny * W + cx)) continue;
        }
        const ng = cg + cost;
        if (this.seen[ni] === stamp && this.g[ni] <= ng) continue;
        this.seen[ni] = stamp;
        this.g[ni] = ng;
        this.parent[ni] = cur;
        const nh = octile(nx, ny, gx, gy);
        this.push(ng + nh, nh, ni);
      }
    }

    this.expanded = expansions;
    const end = reached ? goal : best;
    if (end === start) return [];
    const out: number[] = [];
    for (let c = end; c !== start && c !== -1; c = this.parent[c]) out.push(c);
    out.reverse();
    return out;
  }

  // --- binary heap ordered by (f, h, idx) --------------------------------

  private less(a: number, b: number): boolean {
    const { hf, hh, hi } = this;
    if (hf[a] !== hf[b]) return hf[a] < hf[b];
    if (hh[a] !== hh[b]) return hh[a] < hh[b];
    return hi[a] < hi[b];
  }

  private swap(a: number, b: number): void {
    const { hf, hh, hi } = this;
    let t = hf[a];
    hf[a] = hf[b];
    hf[b] = t;
    t = hh[a];
    hh[a] = hh[b];
    hh[b] = t;
    t = hi[a];
    hi[a] = hi[b];
    hi[b] = t;
  }

  private push(f: number, h: number, idx: number): void {
    this.hf.push(f);
    this.hh.push(h);
    this.hi.push(idx);
    let i = this.hi.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (!this.less(i, p)) break;
      this.swap(i, p);
      i = p;
    }
  }

  private pop(): void {
    const last = this.hi.length - 1;
    if (last > 0) this.swap(0, last);
    this.hf.pop();
    this.hh.pop();
    this.hi.pop();
    const n = this.hi.length;
    let i = 0;
    for (;;) {
      const l = 2 * i + 1;
      const r = l + 1;
      let m = i;
      if (l < n && this.less(l, m)) m = l;
      if (r < n && this.less(r, m)) m = r;
      if (m === i) break;
      this.swap(i, m);
      i = m;
    }
  }
}
