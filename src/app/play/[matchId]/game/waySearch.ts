/**
 * The search for a way over the tiles, a part at a time: a map as large as a World Crisis takes longer to search than a picture
 * may wait. It takes the same way as the engine's Pathfinder (src/engine/pathfinding.ts), which has to answer at once.
 * Pure TypeScript.
 */

const STEPS = [[1, 0, 10], [0, 1, 10], [-1, 0, 10], [0, -1, 10], [1, 1, 14], [-1, 1, 14], [-1, -1, 14], [1, -1, 14]] as const;
/** How far around a goal that nobody can stand on the nearest open tile is looked for. */
const NEAR_GOAL = 10;
/** An entry of the heap is one number: estimated length, what is left of it, tile. The smallest comes first. */
const TILES = 2 ** 18;
const LEFT = 2 ** 14;

export class WaySearch {
  /** The tiles of the way without its first, once it is found; to the nearest tile that can be reached when `reached` is false. */
  way: number[] | null = null;
  reached = false;
  private readonly open: Uint8Array;
  private readonly goal: number;
  private readonly length: Int32Array;
  private readonly parent: Int32Array;
  private readonly closed: Uint8Array;
  private readonly heap: number[] = [];
  private best: { tile: number; left: number; length: number };

  /** `open`: 1 for every tile that can be crossed, as it is now. */
  constructor(
    private readonly width: number,
    private readonly height: number,
    private readonly start: number,
    goal: number,
    open: Uint8Array,
  ) {
    this.open = open;
    this.goal = open[goal] ? goal : this.nearest(goal);
    this.length = new Int32Array(open.length).fill(-1);
    this.parent = new Int32Array(open.length).fill(-1);
    this.closed = new Uint8Array(open.length);
    const left = this.left(start);
    this.best = { tile: start, left, length: 0 };
    this.length[start] = 0;
    this.push(left, left, start);
  }

  /** Look at up to `most` more tiles. True once the way is there. */
  go(most: number): boolean {
    if (this.way) return true;
    const { width, height, open, length, parent, closed, heap } = this;
    for (let n = 0; n < most && heap.length; ) {
      const tile = this.pop() % TILES;
      if (closed[tile]) continue;
      closed[tile] = 1;
      n++;
      const left = this.left(tile);
      const far = length[tile];
      const { best } = this;
      if (left < best.left || (left === best.left && (far < best.length || (far === best.length && tile < best.tile)))) this.best = { tile, left, length: far };
      if (tile === this.goal) {
        this.reached = true;
        break;
      }
      const x = tile % width;
      const y = (tile - x) / width;
      for (const [dx, dy, cost] of STEPS) {
        const [nx, ny] = [x + dx, y + dy];
        if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
        const next = ny * width + nx;
        if (closed[next] || !open[next] || (dx && dy && (!open[y * width + nx] || !open[ny * width + x]))) continue;
        if (length[next] >= 0 && length[next] <= far + cost) continue;
        length[next] = far + cost;
        parent[next] = tile;
        const rest = this.left(next);
        this.push(far + cost + rest, rest, next);
      }
    }
    if (!this.reached && heap.length) return false;
    this.way = [];
    for (let t = this.reached ? this.goal : this.best.tile; t !== this.start; t = parent[t]) this.way.push(t);
    this.way.reverse();
    return true;
  }

  private nearest(goal: number): number {
    const { width, height, open } = this;
    const [x0, y0] = [goal % width, Math.floor(goal / width)];
    for (let r = 1; r <= NEAR_GOAL; r++) {
      let [found, least] = [-1, Infinity];
      for (let y = Math.max(0, y0 - r); y <= Math.min(height - 1, y0 + r); y++)
        for (let x = Math.max(0, x0 - r); x <= Math.min(width - 1, x0 + r); x++) {
          if (Math.max(Math.abs(x - x0), Math.abs(y - y0)) !== r || !open[y * width + x]) continue;
          const far = (x - x0) ** 2 + (y - y0) ** 2;
          if (far < least) [found, least] = [y * width + x, far];
        }
      if (found >= 0) return found;
    }
    return goal;
  }

  private left(tile: number): number {
    const { width, goal } = this;
    const dx = Math.abs((tile % width) - (goal % width));
    const dy = Math.abs(Math.floor(tile / width) - Math.floor(goal / width));
    return 10 * Math.max(dx, dy) + 4 * Math.min(dx, dy);
  }

  private push(total: number, left: number, tile: number): void {
    const { heap } = this;
    const entry = (total * LEFT + left) * TILES + tile;
    let i = heap.push(entry) - 1;
    while (i > 0) {
      const up = (i - 1) >> 1;
      if (heap[up] <= entry) break;
      heap[i] = heap[up];
      i = up;
    }
    heap[i] = entry;
  }

  private pop(): number {
    const { heap } = this;
    const first = heap[0];
    const last = heap.pop()!;
    const n = heap.length;
    if (!n) return first;
    let i = 0;
    for (let c = 1; c < n; c = 2 * i + 1) {
      if (c + 1 < n && heap[c + 1] < heap[c]) c++;
      if (heap[c] >= last) break;
      heap[i] = heap[c];
      i = c;
    }
    heap[i] = last;
    return first;
  }
}
