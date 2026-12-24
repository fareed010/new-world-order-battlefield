/** Finds what hangs in the air: closed pieces of a model that touch nothing which, piece by piece, leads to what carries it. */

export interface Piece {
  readonly lo: readonly [number, number, number];
  readonly hi: readonly [number, number, number];
  /** One of its vertices. */
  readonly vertex: number;
}

/**
 * Triangles joined at their corners make a piece, and two pieces touch when the boxes round them come within `gap`.
 * `carries`: the pieces that need no holding up. Returns the rest that nothing holds, each with its box.
 */
export function adrift(position: ArrayLike<number>, index: ArrayLike<number> | null, gap: number, carries: (p: Piece) => boolean): Piece[] {
  const count = index ? index.length : position.length / 3;
  const corner = new Map<string, number>();
  const up: number[] = [];
  const top = (i: number): number => {
    while (up[i] !== i) i = up[i] = up[up[i]];
    return i;
  };
  const ids: number[] = [];
  for (let i = 0; i < count; i++) {
    const v = (index ? index[i] : i) * 3;
    const key = [0, 1, 2].map((a) => Math.round(position[v + a] * 5000)).join();
    let id = corner.get(key);
    if (id === undefined) {
      corner.set(key, (id = up.length));
      up.push(id);
    }
    ids.push(id);
    if (i % 3) up[top(id)] = top(ids[i - 1]);
  }
  const boxes = new Map<number, { lo: [number, number, number]; hi: [number, number, number]; vertex: number }>();
  for (let i = 0; i < count; i++) {
    const v = (index ? index[i] : i) * 3;
    const root = top(ids[i]);
    let b = boxes.get(root);
    if (!b) boxes.set(root, (b = { lo: [Infinity, Infinity, Infinity], hi: [-Infinity, -Infinity, -Infinity], vertex: v / 3 }));
    for (let a = 0; a < 3; a++) {
      b.lo[a] = Math.min(b.lo[a], position[v + a]);
      b.hi[a] = Math.max(b.hi[a], position[v + a]);
    }
  }
  const held: Piece[] = [];
  let loose: Piece[] = [];
  for (const b of boxes.values()) (carries(b) ? held : loose).push(b);
  for (const h of held) {
    const rest: Piece[] = [];
    for (const l of loose) (l.lo.every((v, a) => v - gap <= h.hi[a] && l.hi[a] + gap >= h.lo[a]) ? held : rest).push(l);
    loose = rest;
  }
  return loose;
}

export const describe = ({ lo, hi }: Omit<Piece, 'vertex'>): string => `${hi.map((v, a) => (v - lo[a]).toFixed(2)).join(' x ')} at ${hi.map((v, a) => ((v + lo[a]) / 2).toFixed(2)).join(', ')}`;
