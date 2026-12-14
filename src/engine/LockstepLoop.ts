/**
 * Fixed-timestep lockstep driver for a Simulation. Pure TypeScript.
 *
 * Wall-clock time (nowMs, passed in by the caller, e.g. from requestAnimationFrame)
 * is used ONLY for pacing here; it never enters simulation state.
 *
 * Lockstep contract (src/shared/types.ts):
 * - Tick N is simulated only after TICK N has been received.
 * - Right after simulating tick N exactly one submission for N + inputDelayTicks is sent
 *   (empty allowed). Local commands issued since the previous submission go into it.
 * - At most MAX_COMMANDS_PER_TICK commands go into one submission; the rest stay pending
 *   for the following ticks (the server rejects larger submissions).
 * - A TICK_ACK {tick, checksum, parts} is sent every STATE_HASH_INTERVAL_TICKS ticks (hash recorded by the sim).
 *
 * - Online AI nations (MatchConfig.seats with kind 'ai', backlog M2.5): a LocalAIDriver runs the AI
 *   seats on every client. Their commands for tick N are planned right after tick N - inputDelayTicks
 *   is simulated and merged into TICK N locally (compareCommands order) before it is simulated.
 *
 * Pacing: update(nowMs) steps on a fixed timestep (rAF). While the page is hidden, the
 * caller should instead call stepAvailable() whenever TICKs arrive, so this client's
 * submissions are never held back by throttled timers (every peer waits on them).
 */

import {
  MAX_COMMANDS_PER_TICK,
  STATE_HASH_INTERVAL_TICKS,
  type DistributiveOmit, type GameCommand, type GameCommandInput, type PlayerId, type TickMsg } from '@/shared/types';
import type { Simulation } from './Simulation';
import { LocalAIDriver } from './ai/LocalAIDriver';

export interface LockstepTransport {
  /** Remove and return all TICK messages received since the last call. */
  drainTicks(): TickMsg[];
  submit(tick: number, commands: GameCommandInput[]): void;
  ack(tick: number, checksum: number, parts: number[]): void;
}

/** Command intent without seq; the loop assigns seq. */
export type LocalCommand = DistributiveOmit<GameCommandInput, 'seq'>;

/** Ticks between TICK_ACK state hashes (the simulation records one on each boundary). */
export const ACK_INTERVAL_TICKS = STATE_HASH_INTERVAL_TICKS;
/** Buffered ticks above which the loop catches up regardless of the accumulator. */
const CATCH_UP_THRESHOLD = 3;
const MAX_STEPS_PER_UPDATE = 10;
/** Clamp for a single frame delta (tab switch etc.). */
const MAX_FRAME_MS = 250;
/** Cap on locally queued, not yet submitted commands (extra input during a long stall is dropped). */
export const MAX_PENDING_COMMANDS = MAX_COMMANDS_PER_TICK * 4;

export class LockstepLoop {
  private readonly buffer: TickMsg[] = [];
  private pending: GameCommandInput[] = [];
  private seq = 0;
  private accumulator = 0;
  private lastNow: number | null = null;
  private _stalled = false;
  private readonly stepMs: number;
  /** Runs the match's AI seats locally (null without AI seats: skirmish, human-only rooms). */
  readonly ai: LocalAIDriver | null;
  /**
   * Presentation hook (HUD toasts, spend log): called right after each tick is simulated with the
   * commands that tick ran. Read-only by contract: it must never mutate the sim or the commands.
   */
  onStepped: ((tick: number, commands: readonly GameCommand[]) => void) | null = null;

  constructor(
    readonly sim: Simulation,
    private readonly transport: LockstepTransport,
    /**
     * This client's seat. The relay (or SkirmishHost) stamps it on every submitted command as
     * playerId; it is never the nation id unless the nation has a single implicit seat.
     */
    readonly localSeatId: PlayerId,
  ) {
    const hz = sim.config.tickRateHz > 0 ? sim.config.tickRateHz : 20;
    this.stepMs = 1000 / hz;
    this.ai = LocalAIDriver.forSim(sim);
  }

  /** Queue a local command; it is sent with the next submission (executes inputDelayTicks later). */
  issue(cmd: LocalCommand): boolean {
    if (this.pending.length >= MAX_PENDING_COMMANDS) return false;
    this.pending.push({ ...cmd, seq: this.seq++ } as GameCommandInput);
    return true;
  }

  private drain(): void {
    const sim = this.sim;
    for (const msg of this.transport.drainTicks()) {
      if (!msg || typeof msg.tick !== 'number' || msg.tick <= sim.tick) continue;
      if (this.buffer.some((b) => b.tick === msg.tick)) continue;
      this.buffer.push(msg);
    }
    this.buffer.sort((a, b) => a.tick - b.tick);
  }

  /** Simulate buffered tick `next` and send the submission (+ ack) that must follow it. */
  private stepOne(next: TickMsg): void {
    const sim = this.sim;
    const relayed = Array.isArray(next.commands) ? next.commands : [];
    const ran = this.ai ? this.ai.merge(next.tick, relayed) : relayed;
    sim.step(ran);
    this.ai?.afterStep(next.tick);
    this.onStepped?.(next.tick, ran);
    const commands = this.pending.splice(0, MAX_COMMANDS_PER_TICK);
    this.transport.submit(next.tick + sim.config.inputDelayTicks, commands);
    const rec = sim.getStateHash(next.tick);
    if (rec) this.transport.ack(rec.tick, rec.hash, rec.parts);
  }

  /**
   * Immediately simulate every contiguous buffered tick, ignoring the frame accumulator.
   * For hidden tabs: call on each TICK arrival so submissions go out without timer delay.
   * Returns the number of ticks stepped.
   */
  stepAvailable(): number {
    const sim = this.sim;
    this.drain();
    let steps = 0;
    for (;;) {
      while (this.buffer.length && this.buffer[0].tick <= sim.tick) this.buffer.shift();
      const next = this.buffer[0];
      if (!next || next.tick !== sim.tick + 1) break;
      this.buffer.shift();
      this.stepOne(next);
      steps++;
    }
    // Resume rAF pacing cleanly afterwards (no banked time from the hidden period).
    this.accumulator = 0;
    this.lastNow = null;
    this._stalled = false;
    return steps;
  }

  /** Call once per animation frame. */
  update(nowMs: number): void {
    const sim = this.sim;
    this.drain();

    if (this.lastNow === null) this.lastNow = nowMs;
    const dt = Math.min(Math.max(nowMs - this.lastNow, 0), MAX_FRAME_MS);
    this.lastNow = nowMs;
    this.accumulator += dt;

    let steps = 0;
    while (steps < MAX_STEPS_PER_UPDATE) {
      while (this.buffer.length && this.buffer[0].tick <= sim.tick) this.buffer.shift();
      const next = this.buffer[0];
      if (!next || next.tick !== sim.tick + 1) {
        // Waiting on the server. Don't bank more than one step of time while stalled.
        this._stalled = this.accumulator >= this.stepMs;
        if (this.accumulator > this.stepMs) this.accumulator = this.stepMs;
        return;
      }
      const catchingUp = this.buffer.length > CATCH_UP_THRESHOLD;
      if (this.accumulator < this.stepMs && !catchingUp) break;
      this.accumulator = Math.max(0, this.accumulator - this.stepMs);
      this.buffer.shift();
      this.stepOne(next);
      steps++;
    }
    this._stalled = false;
  }

  /** 0..1 fraction toward the next tick (render interpolation only). */
  get renderAlpha(): number {
    if (this._stalled) return 1;
    const a = this.accumulator / this.stepMs;
    return a < 0 ? 0 : a > 1 ? 1 : a;
  }

  /** true while waiting on the server for the next tick. */
  get stalled(): boolean {
    return this._stalled;
  }

  /** Number of received-but-not-yet-simulated ticks. */
  get bufferedTicks(): number {
    return this.buffer.length;
  }
}
