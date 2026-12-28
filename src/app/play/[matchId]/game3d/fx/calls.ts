/** The nations' own special weapons and calls for support, as the table in src/app/arsenal/calls.ts describes them. */

import { fallsOf, waveFalls, waveSpot, type Blows, type CallLook } from '../arms';
import { explode, fountain, shockwave } from './blasts';
import { TARGET } from './marks';
import { airdrop, ruin } from './powers';
import { between, rand, spread } from './random';
import type { Stage } from './stage';

const TAU = Math.PI * 2;
/** Where the aircraft of a strike pass, over the ground. */
const LOW_PASS = 6.5;
/** A bomb is let go so long before it hits. */
const DROP_S = 0.55;

/** One blow; the first shakes the picture. */
function blow(st: Stage, x: number, z: number, size: number, first: boolean): void {
  const y = st.ground(x, z);
  explode(st, x, y, z, first ? size * 1.15 : size, { debris: 8, scorch: 28, smoke: 1.1, earth: true });
  shockwave(st, x, z, size * 2.6, 0.5, 0.5);
  if (size > 1.4) fountain(st, x, y, z, size * 0.8);
  if (first) st.flash(0.28, 0.2);
}

/** Run every blow of a call at its time: `send` puts what brings it on its way, so many seconds before, and is told how many. */
function bring(st: Stage, blows: Blows, longest: number, at: (i: number) => readonly [number, number], send: (i: number, x: number, z: number, seconds: number, hit: () => void) => void): void {
  fallsOf(blows).forEach((falls, i) => {
    const [x, z] = at(i);
    const hit = () => blow(st, x, z, blows.size * (i === 0 ? 1 : between(0.85, 1.05)), i === 0);
    if (st.calm) return hit();
    const seconds = Math.min(longest, falls);
    st.later(falls - seconds, () => send(i, x, z, seconds, hit));
  });
}

export function playCall(st: Stage, look: Exclude<CallLook, { kind: 'wave' }>, x: number, z: number, radius: number): void {
  const a = rand() * TAU;
  const [cx, cz] = [Math.cos(a), Math.sin(a)];
  const y = st.ground(x, z);
  if (look.kind === 'drop') {
    airdrop(look.chutes, false)(st, x, z, radius);
    if (st.calm) return;
    for (let i = 0; i < look.planes; i++) {
      const [back, aside] = [7 + i * 5.5, (i % 2 ? 1 : i === 0 ? 0 : -1) * 2.4];
      const [px, pz] = [x - cz * aside, z + cx * aside];
      st.bodies.launch(look.craft, st.now, 6, look.size, px - cx * back, y + 8.5 + i * 0.4, pz - cz * back, px + cx * (40 - back), y + 11, pz + cz * (40 - back));
    }
    return;
  }

  const { blows } = look;
  const n = blows.count;
  if (!st.calm) st.marks.add(TARGET, st.now, x, z, radius * 1.2, blows.first + 0.3, 3.2, 0.6, 0.3, 1);
  const last = fallsOf(blows)[n - 1];
  st.later(st.calm ? 0 : last + 0.2, () => ruin(st, x, z, radius, 3 + Math.round(radius), 15));

  switch (look.kind) {
    case 'stick': {
      // The bombs walk along its path as fast as it flies there.
      if (!st.calm) {
        const reach = 30;
        st.bodies.launch(look.craft, st.now, look.seconds, look.size, x - cx * 9, y + look.up, z - cz * 9, x + cx * reach, y + look.up + 1.5, z + cz * reach);
      }
      const spot = (i: number) => {
        const off = ((i + 0.5) / n - 0.5) * 2 * radius * 0.92;
        const aside = (i % 2 ? 0.3 : -0.3) * Math.min(1, radius / 3);
        return [x + cx * off - cz * aside, z + cz * off + cx * aside] as const;
      };
      return bring(st, blows, DROP_S, spot, (_i, px, pz, s, hit) => {
        const b = st.bodies.launch('bomb', st.now, s, 1.3, px - cx * 2.2, y + look.up * 0.8, pz - cz * 2.2, px, st.ground(px, pz), pz);
        b.onEnd = hit;
      });
    }
    case 'missiles': {
      const spot = (i: number) => {
        const r = radius * Math.sqrt(i / n) * 0.92;
        return [x + Math.cos(i * 2.4) * r, z + Math.sin(i * 2.4) * r] as const;
      };
      return bring(st, blows, 1.1, spot, (_i, px, pz, s, hit) => {
        const far = (look.speed * s) / Math.hypot(1, look.slant);
        const aside = spread() * 1.2;
        const py = st.ground(px, pz);
        const b = st.bodies.launch(look.craft, st.now, s, look.size, px - cx * far - cz * aside, py + 0.5 + far * look.slant, pz - cz * far + cx * aside, px, py, pz);
        b.trail = look.trail;
        b.onEnd = hit;
      });
    }
    case 'pair': {
      const { standOff } = look;
      if (!st.calm)
        for (const side of [-1, 1]) {
          const [px, pz] = [x - cz * side * 1.1, z + cx * side * 1.1];
          const jet = standOff
            ? st.bodies.launch(look.craft, st.now, 2, look.size, px - cx * 12, y + LOW_PASS, pz - cz * 12, px - cx * 3 - cz * side * 26, y + LOW_PASS + 6, pz - cz * 3 + cx * side * 26)
            : st.bodies.launch(look.craft, st.now, 1.7, look.size, px - cx * (9 + side), y + LOW_PASS, pz - cz * (9 + side), px + cx * 26, y + LOW_PASS + 5, pz + cz * 26);
          if (standOff) {
            jet.lead.set(px - cx * 4, y + LOW_PASS, pz - cz * 4);
            jet.bends = true;
          }
          jet.trail = 'contrail';
        }
      const spot = (i: number) => {
        const off = ((Math.floor(i / 2) + 0.5) / Math.ceil(n / 2) - 0.5) * 2 * radius * 0.7;
        const aside = (i % 2 ? 1 : -1) * radius * 0.4;
        return [x + cx * off - cz * aside, z + cz * off + cx * aside] as const;
      };
      return bring(st, blows, standOff ? 1 : DROP_S, spot, (_i, px, pz, s, hit) => {
        const far = standOff ? 10 * s : 4.2;
        const b = st.bodies.launch(look.bomb, st.now, s, standOff ? 1.7 : 1.1, px - cx * far, y + (standOff ? 1 + 4.5 * s : LOW_PASS * 0.75), pz - cz * far, px, st.ground(px, pz), pz);
        if (!standOff) b.arc = 0.6;
        b.onEnd = hit;
      });
    }
  }
}

/** Drones that fall one after another for as long as a zone does damage: each is sent off in time to hit on its tick. */
export class Wave {
  private next = 0;
  private readonly falls: readonly number[];
  private readonly from = rand() * TAU;

  constructor(
    private readonly look: Extract<CallLook, { kind: 'wave' }>,
    private readonly x: number,
    private readonly z: number,
    private readonly radius: number,
    private readonly lastsTicks: number,
  ) {
    this.falls = waveFalls(look, lastsTicks);
  }

  /** `leftTicks`: until the zone ends. */
  update(st: Stage, leftTicks: number): void {
    const { look, radius } = this;
    const age = this.lastsTicks - leftTicks;
    for (; this.next < this.falls.length; this.next++) {
      const wait = (this.falls[this.next] - age) / 20;
      if (wait > APPROACH_S) return;
      // Whoever comes later sees only what still falls.
      if (wait < 0) continue;
      const [ox, oz] = waveSpot(this.next);
      const [px, pz] = [this.x + ox * radius, this.z + oz * radius];
      const first = this.next === 0;
      if (st.calm) {
        st.later(wait, () => blow(st, px, pz, look.blow, first));
        continue;
      }
      const a = this.from + spread() * 0.7;
      const far = DRONE_SPEED * wait;
      const y = st.ground(px, pz);
      const b = st.bodies.launch(look.craft, st.now, wait, look.size, px - Math.cos(a) * far, y + 0.4 + far * 0.55, pz - Math.sin(a) * far, px, y, pz);
      b.sway = spread() * 0.8;
      b.onEnd = () => blow(st, px, pz, look.blow, first);
    }
    if (!this.over && leftTicks < 10) {
      this.over = true;
      ruin(st, this.x, this.z, radius, 8, 16);
    }
  }
  private over = false;
}
/** So long each drone is seen coming (s), and how fast (tiles a second): slow enough to follow with the eye. */
const APPROACH_S = 2.6;
const DRONE_SPEED = 3.6;
