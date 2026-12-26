/**
 * The bot of one side in World Crisis (docs/theatre-design.md, section 16): one small program per chair, run only for the chairs
 * the bot's seat holds at that moment, so a chair changes hands by its role bit alone. The programs read TheatreView, never the
 * hidden state, and each command they return passes the same gate as a person's.
 */
import { BOT_INTERVAL_TICKS, CHAIR_FINANCE, chairIndex } from '@/config/theatre';
import type { PlayerId } from '@/shared/types';
import type { LocalCommand } from '../../LockstepLoop';
import type { Simulation } from '../../Simulation';
import { HASH_SEED, finalizeHash, hashInt, hashString } from '../../math';
import { Mulberry32 } from '../../prng';
import type { TheatreView } from '../../theatre/view';
import type { AIDifficulty } from '../AIController';
import { thinkFinance } from './finance';

/** What a chair's program works with. */
export interface ChairContext {
  readonly sim: Simulation;
  readonly view: TheatreView;
  readonly nationId: PlayerId;
  readonly rng: Mulberry32;
  issue(command: LocalCommand): void;
}

/** In chair order. A chair without a program does nothing. */
const PROGRAMS: readonly { chair: number; think: (ctx: ChairContext) => void }[] = [{ chair: CHAIR_FINANCE, think: thinkFinance }];

/** Ticks between the turns of two chairs, so that they do not all think at once. */
const STAGGER_TICKS = 5;

export class CabinetBot {
  private readonly rng: Mulberry32;
  private readonly interval: number;

  constructor(
    private readonly sim: Simulation,
    readonly playerId: PlayerId,
    difficulty: AIDifficulty,
  ) {
    this.rng = new Mulberry32((sim.config.matchSeed ^ hashString(HASH_SEED, playerId)) >>> 0);
    this.interval = BOT_INTERVAL_TICKS[difficulty];
  }

  update(): LocalCommand[] {
    const { sim } = this;
    const { tick, phase } = sim.state;
    const seat = sim.findSeat(this.playerId);
    const nation = sim.nationOfSeat(this.playerId);
    if (phase !== 'running' || !seat?.active || !nation) return [];
    const out: LocalCommand[] = [];
    for (const { chair, think } of PROGRAMS) {
      if ((seat.roles & chair) === 0 || (tick + chairIndex(chair) * STAGGER_TICKS) % this.interval !== 0) continue;
      const view = sim.theatreView(nation.id);
      if (view) think({ sim, view, nationId: nation.id, rng: this.rng, issue: (c) => out.push(c) });
    }
    return out;
  }

  stateDigest(): number {
    return finalizeHash(hashInt(HASH_SEED, this.rng.state));
  }
}
