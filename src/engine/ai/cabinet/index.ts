/**
 * The bot of one side in World Crisis (docs/theatre-design.md, section 16): one small program per chair, run only for the chairs
 * the bot's seat holds at that moment, so a chair changes hands by its role bit alone. The programs read TheatreView, never the
 * hidden state, and each command they return passes the same gate as a person's.
 */
import { BOT_ATTACK_PCT, BOT_INTERVAL_TICKS, getTheatre, CHAIR_AIR, CHAIR_DEFENCE, CHAIR_FINANCE, CHAIR_GROUND, CHAIR_INTEL, CHAIR_NAVY, CHAIR_PRESIDENT, CHAIR_SPECIAL, chairIndex } from '@/config/theatre';
import type { PlayerId } from '@/shared/types';
import type { LocalCommand } from '../../LockstepLoop';
import type { Simulation } from '../../Simulation';
import { HASH_SEED, finalizeHash, hashInt, hashString } from '../../math';
import { Mulberry32 } from '../../prng';
import type { TheatreView } from '../../theatre/view';
import type { AIDifficulty } from '../AIController';
import { thinkAir } from './air';
import { thinkDefence } from './defence';
import { thinkFinance } from './finance';
import { thinkGround } from './ground';
import { thinkIntel } from './intel';
import { thinkNavy } from './navy';
import { hashPlan, plannedBy, type CabinetPlan } from './plan';
import { thinkPresident } from './president';
import { thinkSpecial } from './special';

/** What a chair's program works with. */
export interface ChairContext {
  readonly sim: Simulation;
  readonly view: TheatreView;
  readonly nationId: PlayerId;
  /** The bot's own seat. */
  readonly seatId: PlayerId;
  readonly rng: Mulberry32;
  /** Shared by the side's programs. */
  readonly plan: CabinetPlan;
  /** The largest part of what is loaded that one attack may use. */
  readonly sharePct: number;
  issue(command: LocalCommand): void;
}

/** In chair order. */
const PROGRAMS: readonly { chair: number; think: (ctx: ChairContext) => void }[] = [
  { chair: CHAIR_PRESIDENT, think: thinkPresident },
  { chair: CHAIR_DEFENCE, think: thinkDefence },
  { chair: CHAIR_FINANCE, think: thinkFinance },
  { chair: CHAIR_GROUND, think: thinkGround },
  { chair: CHAIR_NAVY, think: thinkNavy },
  { chair: CHAIR_AIR, think: thinkAir },
  { chair: CHAIR_SPECIAL, think: thinkSpecial },
  { chair: CHAIR_INTEL, think: thinkIntel },
];

/** Ticks between the turns of two chairs, so that they do not all think at once. */
const STAGGER_TICKS = 5;

const theatreOf = (sim: Simulation) => getTheatre(sim.config.theatre!);

export class CabinetBot {
  private readonly rng: Mulberry32;
  private readonly interval: number;
  private readonly sharePct: number;
  private readonly plan: CabinetPlan;

  constructor(
    private readonly sim: Simulation,
    readonly playerId: PlayerId,
    difficulty: AIDifficulty,
  ) {
    this.rng = new Mulberry32((sim.config.matchSeed ^ hashString(HASH_SEED, playerId)) >>> 0);
    this.plan = plannedBy(this.rng, theatreOf(sim));
    this.interval = BOT_INTERVAL_TICKS[difficulty];
    this.sharePct = BOT_ATTACK_PCT[difficulty];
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
      if (!view) continue;
      // Whoever is President: the aim is his.
      this.plan.aim = view.aim?.id ?? null;
      think({ sim, view, nationId: nation.id, seatId: this.playerId, rng: this.rng, plan: this.plan, sharePct: this.sharePct, issue: (c) => out.push(c) });
    }
    return out;
  }

  stateDigest(): number {
    return finalizeHash(hashPlan(hashInt(HASH_SEED, this.rng.state), this.plan));
  }
}
