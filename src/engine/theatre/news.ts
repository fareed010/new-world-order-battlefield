/** What happened in a World Crisis, for screens, sound and the bots' lines. Never hashed, never read by the simulation. */
import type { NewsKind } from '@/config/theatre';
import type { Tick } from '@/shared/types';

export interface TheatreNews {
  readonly tick: Tick;
  /** Who may know it: a side's index, or -1 for both. */
  readonly side: number;
  /** The chair it concerns, or 0. */
  readonly chair: number;
  readonly kind: NewsKind;
  readonly x?: number;
  readonly y?: number;
  readonly n?: number;
  readonly id?: string;
}

const KEPT = 128;

export class NewsLog {
  private list: TheatreNews[] = [];

  add(entry: TheatreNews): void {
    this.list.push(entry);
    if (this.list.length > KEPT) this.list.shift();
  }

  since(tick: Tick): TheatreNews[] {
    return this.list.filter((n) => n.tick > tick);
  }
}
