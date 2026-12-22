/** Where the fighting is, and how fierce: a coarse map that blasts and shots warm and that cools by itself. */

/** Tiles along one side of a cell. */
export const CELL = 4;
/** Seconds in which an abandoned battlefield cools to about a third. */
const COOL_S = 13;
/** Below this a cell is cold. */
const COLD = 0.02;

export class BattleHeat {
  /** Cells that are warm now, in no order. */
  readonly hot: number[] = [];
  readonly across: number;
  private readonly down: number;
  private readonly heat: Float32Array;

  constructor(width: number, height: number) {
    this.across = Math.ceil(width / CELL);
    this.down = Math.ceil(height / CELL);
    this.heat = new Float32Array(this.across * this.down);
  }

  /** `amount` 0..1: how much of the way to a full-blown battle this takes the place. */
  add(x: number, z: number, amount: number): void {
    const cx = Math.floor(x / CELL);
    const cz = Math.floor(z / CELL);
    if (cx < 0 || cz < 0 || cx >= this.across || cz >= this.down) return;
    const i = cz * this.across + cx;
    if (this.heat[i] === 0) this.hot.push(i);
    this.heat[i] += (1 - this.heat[i]) * Math.min(1, amount);
  }

  /** 0 = quiet, 1 = as fierce as it gets. */
  of(cell: number): number {
    return this.heat[cell];
  }

  cool(dt: number): void {
    const keep = Math.exp(-dt / COOL_S);
    let n = 0;
    for (let i = 0; i < this.hot.length; i++) {
      const cell = this.hot[i];
      this.heat[cell] *= keep;
      if (this.heat[cell] < COLD) this.heat[cell] = 0;
      else this.hot[n++] = cell;
    }
    this.hot.length = n;
  }
}
