/**
 * Online AI nations (design (g), backlog M2.5). Pure TypeScript, deterministic.
 *
 * Every client runs the same AI seats (MatchConfig.seats with kind 'ai') from tick 0 inside its
 * lockstep loop, at the point SkirmishHost uses: right after simulating tick T - inputDelayTicks,
 * each AIController thinks on that state and its commands are scheduled for tick T. When TICK T
 * arrives from the relay, those commands are merged into it locally in compareCommands order, so
 * every client applies the identical command list without the AI ever crossing the network (the
 * relay only relays human intent and treats AI seats as static).
 *
 * The controllers' private state (rng, wave size, thinks, attackers) lives outside the sim, so it is
 * hashed as the trailing 'ai' state hash part: one digest per AI seat in seat id order.
 */

import { compareCommands, isAIDifficultyId, type GameCommand, type PlayerId, type Tick } from '@/shared/types';
import { HASH_SEED, finalizeHash, hashInt } from '../math';
import type { Simulation } from '../Simulation';
import type { LocalCommand } from '../LockstepLoop';
import { AIController, type AIDifficulty } from './AIController';
import { CabinetBot } from './cabinet';

/** What drives a seat of kind 'ai': one nation's opponent, or a side's cabinet in World Crisis. */
export interface SeatBot {
  readonly playerId: PlayerId;
  update(): LocalCommand[];
  /** Everything it remembers, for the 'ai' hash part. */
  stateDigest(): number;
}

export interface LocalAISeat {
  seatId: PlayerId;
  difficulty: AIDifficulty;
}

export class LocalAIDriver {
  /** Controllers in seat id order (the order they think in and are hashed in). */
  private readonly bots: SeatBot[];
  /** Next seq per controller (same index as bots). */
  private readonly seqs: number[];
  /** Planned commands by the tick they execute on (removed when merged). */
  private readonly planned = new Map<Tick, GameCommand[]>();

  /**
   * The AI seats the sim validated from MatchConfig.seats (kind 'ai'), each with its nation's
   * `aiDifficulty` from the config (default 'normal'). Empty for skirmish and human-only matches.
   */
  static seatsOf(sim: Simulation): LocalAISeat[] {
    const out: LocalAISeat[] = [];
    for (const seat of sim.state.seats) {
      if (seat.kind !== 'ai' || seat.implicit) continue;
      const nation = sim.state.players[seat.nationIndex];
      const entry = sim.config.players.find((p) => p.id === nation.id);
      const difficulty = isAIDifficultyId(entry?.aiDifficulty) ? entry.aiDifficulty : 'normal';
      out.push({ seatId: seat.id, difficulty });
    }
    return out;
  }

  /** A driver for the config's AI seats (registered as the sim's 'ai' hash source), or null if none. */
  static forSim(sim: Simulation): LocalAIDriver | null {
    const seats = LocalAIDriver.seatsOf(sim);
    return seats.length ? new LocalAIDriver(sim, seats) : null;
  }

  constructor(
    private readonly sim: Simulation,
    seats: readonly LocalAISeat[],
  ) {
    const sorted = [...seats].sort((a, b) => (a.seatId < b.seatId ? -1 : a.seatId > b.seatId ? 1 : 0));
    // Nations with a human seat (an AI allied with one spends its surplus credits, see AIController).
    const humans = new Set(sim.state.seats.filter((s) => s.kind === 'human').map((s) => sim.state.players[s.nationIndex].id));
    this.bots = sorted.map((s) => (sim.config.theatre ? new CabinetBot(sim, s.seatId, s.difficulty) : new AIController(sim, s.seatId, s.difficulty, humans)));
    this.seqs = this.bots.map(() => 0);
    sim.setAiHashSource(() => this.hashPart());
  }

  /** Seat ids driven locally, in id order. */
  get seatIds(): PlayerId[] {
    return this.bots.map((b) => b.playerId);
  }

  /**
   * The relay's TICK `tick` commands plus the AI commands planned for that tick, in canonical
   * order. Seat ids are unique and seqs are per seat, so the result does not depend on how the
   * two lists were gathered.
   */
  merge(tick: Tick, relayed: readonly GameCommand[]): GameCommand[] {
    const mine = this.planned.get(tick);
    if (!mine) return [...relayed];
    this.planned.delete(tick);
    return [...relayed, ...mine].sort(compareCommands);
  }

  /** Call right after the sim stepped `tick`: every AI thinks and schedules for tick + inputDelayTicks. */
  afterStep(tick: Tick): void {
    const at = tick + this.sim.config.inputDelayTicks;
    const out: GameCommand[] = [];
    this.bots.forEach((bot, i) => {
      for (const c of bot.update()) out.push({ ...c, seq: this.seqs[i]++, playerId: bot.playerId, tick: at } as GameCommand);
    });
    if (out.length) this.planned.set(at, out);
  }

  /** The 'ai' hash part: one digest per AI seat in seat id order. */
  hashPart(): number {
    let h = HASH_SEED;
    h = hashInt(h, this.bots.length);
    for (const bot of this.bots) h = hashInt(h, bot.stateDigest());
    return finalizeHash(h);
  }
}
