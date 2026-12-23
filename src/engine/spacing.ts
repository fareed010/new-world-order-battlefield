/**
 * One place per vehicle (MatchConfig.spacing, SIM_VERSION 90): after every unit has had its turn, ground units and
 * ships that stand or drive inside each other are moved apart, a little each tick, in whole subtiles.
 *
 * - Standing units part evenly. A unit that must stay put (driven by a player, digging, unloading) does not yield.
 * - On the march the one behind slows down, a faster one goes round, and two that meet both keep to one side. Standing
 *   units step out of a mover's way.
 * - Nothing ever blocks: a mover always keeps a quarter of its speed, so a ford or gate one tile wide cannot jam.
 * - Nobody is pushed onto a tile it could not walk to, or off the way to its next path tile. No path is searched.
 */

import { SUBTILES_PER_TILE as S } from '@/config/units';
import { PATH_BOX, SPACING_REST_STEP, SPACING_SLACK, STAND_ROOM } from './constants';
import { TRIG_ONE, headingCos, headingSin } from './drive';
import { isqrt } from './math';
import type { Entity } from './types';

interface Body {
  e: Entity;
  /** What it drove this tick. */
  vx: number;
  vy: number;
  speed: number;
  fixed: boolean;
  /** Push aside (standing: any way), and how much of its own step it gives up. */
  px: number;
  py: number;
  slow: number;
}

export interface SpacingRules {
  width: number;
  height: number;
  passable: (e: Entity, tile: number) => boolean;
  /** It must stay exactly where it is. */
  fixed: (e: Entity) => boolean;
  /** A standing unit may be moved to (x, y): it still hits what it is firing at from there. */
  mayStandAt: (e: Entity, x: number, y: number) => boolean;
}

export class Spacing {
  /** First body on a tile, and the next one on the same tile; -1 = none. */
  private readonly head: Int32Array;
  private next = new Int32Array(256);

  constructor(private readonly rules: SpacingRules) {
    this.head = new Int32Array(rules.width * rules.height).fill(-1);
  }

  update(entities: readonly Entity[]): void {
    const { width: W, height: H } = this.rules;
    const bodies: Body[] = [];
    for (const e of entities) {
      if (e.kind !== 'unit' || e.hp <= 0 || e.transportId !== null || e.layer === 'air' || !e.category) continue;
      const vx = e.x - e.prevX;
      const vy = e.y - e.prevY;
      bodies.push({ e, vx, vy, speed: isqrt(vx * vx + vy * vy), fixed: this.rules.fixed(e), px: 0, py: 0, slow: 0 });
    }
    if (this.next.length < bodies.length) this.next = new Int32Array(bodies.length * 2);
    const { head, next } = this;
    // Every pair once: each against those already in the grid, which come before it in id order.
    for (let k = 0; k < bodies.length; k++) {
      const { e } = bodies[k];
      const tx = Math.floor(e.x / S);
      const ty = Math.floor(e.y / S);
      for (let y = Math.max(0, ty - 1); y <= Math.min(H - 1, ty + 1); y++) {
        for (let x = Math.max(0, tx - 1); x <= Math.min(W - 1, tx + 1); x++) {
          for (let o = head[y * W + x]; o !== -1; o = next[o]) this.part(bodies[o], bodies[k]);
        }
      }
      next[k] = head[ty * W + tx];
      head[ty * W + tx] = k;
    }
    for (const { e } of bodies) head[Math.floor(e.y / S) * W + Math.floor(e.x / S)] = -1;
    for (const b of bodies) this.apply(b);
  }

  private part(a: Body, b: Body): void {
    if (a.e.naval !== b.e.naval || (a.fixed && b.fixed)) return;
    const gap = (STAND_ROOM[a.e.category!] + STAND_ROOM[b.e.category!]) >> 1;
    let dx = b.e.x - a.e.x;
    let dy = b.e.y - a.e.y;
    if (dx >= gap || dx <= -gap || dy >= gap || dy <= -gap) return;
    let d = isqrt(dx * dx + dy * dy);
    const need = gap - d;
    if (need <= SPACING_SLACK) return;
    if (d === 0) {
      // In one spot: apart along a line of their own.
      const h = (a.e.id * 97 + b.e.id * 57) & 255;
      dx = headingCos(h);
      dy = headingSin(h);
      d = TRIG_ONE;
    }
    if (a.speed === 0 && b.speed === 0) {
      const share = a.fixed || b.fixed ? need : (need + 1) >> 1;
      push(a, -dx, -dy, d, share);
      push(b, dx, dy, d, share);
      return;
    }
    if (a.speed > 0 && b.speed > 0 && a.vx * b.vx + a.vy * b.vy > 0) {
      const [back, lead, rx, ry] = dx * a.vx + dy * a.vy > 0 ? [a, b, dx, dy] : [b, a, -dx, -dy];
      const along = rx * back.vx + ry * back.vy;
      const inLine = 2 * along * along > d * d * back.speed * back.speed;
      if (inLine && !back.fixed) {
        if (back.speed * 4 > lead.speed * 5) this.sidestep(back, lead, rx, ry, need);
        else back.slow = Math.max(back.slow, need);
        return;
      }
    }
    this.sidestep(a, b, dx, dy, need);
    this.sidestep(b, a, -dx, -dy, need);
  }

  /** `b`, with `o` at (dx, dy) from it, leaves the line of whichever of the two is moving. */
  private sidestep(b: Body, o: Body, dx: number, dy: number, need: number): void {
    // A unit told to hold its ground lets the mover go round.
    if (b.speed === 0 && b.e.holdPosition) return;
    const mover = b.speed > 0 ? b : o;
    const side = mover.vx * dy - mover.vy * dx;
    // Clearly to one side already: away from it. Dead ahead: a mover keeps right, a standing unit goes left.
    const clear = Math.abs(side) * 8 > need * mover.speed;
    const right = clear ? side < 0 : b.speed > 0;
    const [nx, ny] = right ? [-mover.vy, mover.vx] : [mover.vy, -mover.vx];
    push(b, nx, ny, mover.speed, (need + 1) >> 1);
  }

  private apply(b: Body): void {
    const { e } = b;
    if (b.fixed) return;
    const limit = b.speed > 0 ? (b.speed * 3) >> 2 : SPACING_REST_STEP;
    if (b.slow > 0) {
      // Back along what it just drove, so always on ground it may stand on.
      const slow = Math.min(b.slow, limit);
      e.x -= Math.trunc((b.vx * slow) / b.speed);
      e.y -= Math.trunc((b.vy * slow) / b.speed);
    }
    const len = isqrt(b.px * b.px + b.py * b.py);
    if (len === 0) return;
    const step = Math.min(len, limit);
    const px = Math.trunc((b.px * step) / len);
    const py = Math.trunc((b.py * step) / len);
    for (const [mx, my] of [[px, py], [px, 0], [0, py]]) {
      if ((mx === 0 && my === 0) || !this.fits(b, e.x + mx, e.y + my)) continue;
      e.x += mx;
      e.y += my;
      return;
    }
  }

  private fits({ e, speed }: Body, x: number, y: number): boolean {
    const { width: W, height: H, passable } = this.rules;
    for (let c = 0; c < 4; c++) {
      const cx = Math.floor((x + (c & 1 ? PATH_BOX : -PATH_BOX)) / S);
      const cy = Math.floor((y + (c & 2 ? PATH_BOX : -PATH_BOX)) / S);
      if (cx < 0 || cy < 0 || cx >= W || cy >= H || !passable(e, cy * W + cx)) return false;
    }
    // Straight on to the next tile of its path without crossing a blocked one (paths never cut corners).
    if (e.pathIndex < e.path.length) {
      const tx = Math.floor(x / S);
      const ty = Math.floor(y / S);
      const gx = e.path[e.pathIndex] % W;
      const gy = Math.floor(e.path[e.pathIndex] / W);
      if (Math.abs(gx - tx) > 1 || Math.abs(gy - ty) > 1) return false;
      if (gx !== tx && gy !== ty && (!passable(e, ty * W + gx) || !passable(e, gy * W + tx))) return false;
    }
    return speed > 0 || this.rules.mayStandAt(e, x, y);
  }
}

function push(b: Body, dx: number, dy: number, length: number, by: number): void {
  b.px += Math.trunc((dx * by) / length);
  b.py += Math.trunc((dy * by) / length);
}
