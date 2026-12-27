/**
 * Offline lockstep host for single-player skirmish: plays the relay server's role in-process.
 *
 * It implements LockstepTransport for the human's LockstepLoop. Like the server it pre-fills ticks
 * 0..inputDelay-1 empty, and turns each human submission for tick N into one TICK N bundle. When the
 * human submits for tick N (right after the sim stepped tick N - inputDelay), every AIController is
 * asked for its commands on the same state, which are scheduled for the same tick N. Everything is
 * stamped (playerId, tick, per-player seq) and sorted with compareCommands, exactly like
 * server/index.ts, so AI orders go through the very same command queue and validation as a human's.
 */

import { compareCommands, type GameCommand, type GameCommandInput, type PlayerId, type TickMsg } from '@/shared/types';
import { AIController, type AIDifficulty } from './ai/AIController';
import type { LockstepTransport } from './LockstepLoop';
import type { Simulation } from './Simulation';

export interface SkirmishBot {
  playerId: PlayerId;
  difficulty: AIDifficulty;
}

/**
 * What the player ordered so far: with the match's config all that is needed to play it again up to the same moment, as the game is
 * deterministic. The page keeps it over a reload (src/lib/battleDiary.ts).
 */
export interface BattleDiary {
  /** The last tick the player's page had handed in. */
  through: number;
  /** Tick, and what was ordered for it; in order, without the empty ones. */
  orders: [tick: number, commands: GameCommandInput[]][];
}

export class SkirmishHost implements LockstepTransport {
  private readonly ready: TickMsg[] = [];
  private readonly bots: AIController[];
  private readonly botSeq = new Map<PlayerId, number>();
  readonly diary: BattleDiary;
  /** Up to this tick the match is one that was played before: the orders come from the diary. */
  readonly replayThrough: number;
  private readonly kept: ReadonlyMap<number, GameCommandInput[]>;

  constructor(
    private readonly sim: Simulation,
    /** The human's seat id (skirmish has implicit seats, so it equals the human's nation id). */
    private readonly humanSeatId: PlayerId,
    bots: readonly SkirmishBot[],
    before: BattleDiary | null = null,
  ) {
    this.diary = before ?? { through: -1, orders: [] };
    this.replayThrough = this.diary.through;
    this.kept = new Map(this.diary.orders);
    // Every nation no bot drives is the human's (partner AIs allied with it spend their surplus).
    const botIds = new Set(bots.map((b) => b.playerId));
    const humans = new Set(sim.state.players.map((p) => p.id).filter((id) => !botIds.has(id)));
    this.bots = bots.map((b) => new AIController(sim, b.playerId, b.difficulty, humans));
    for (let t = 0; t < sim.config.inputDelayTicks; t++) this.ready.push({ type: 'TICK', tick: t, commands: [] });
  }

  drainTicks(): TickMsg[] {
    return this.ready.splice(0);
  }

  submit(tick: number, given: GameCommandInput[]): void {
    const again = tick <= this.replayThrough;
    const commands = again ? (this.kept.get(tick) ?? []) : given;
    if (!again) {
      this.diary.through = tick;
      if (commands.length) this.diary.orders.push([tick, commands]);
    }
    const all: GameCommand[] = commands.map((c) => ({ ...c, playerId: this.humanSeatId, tick }) as GameCommand);
    for (const bot of this.bots) {
      for (const c of bot.update()) {
        const seq = this.botSeq.get(bot.playerId) ?? 0;
        this.botSeq.set(bot.playerId, seq + 1);
        all.push({ ...c, seq, playerId: bot.playerId, tick } as GameCommand);
      }
    }
    all.sort(compareCommands);
    this.ready.push({ type: 'TICK', tick, commands: all });
  }

  /** Single local simulation: nothing to compare state hashes against. */
  ack(): void {}
}
