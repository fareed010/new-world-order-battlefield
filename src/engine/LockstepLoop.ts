/**
 * Fixed-timestep lockstep driver for a Simulation. Pure TypeScript.
 *
 * Wall-clock time (nowMs, passed in by the caller, e.g. from requestAnimationFrame)
 * is used ONLY for pacing here; it never enters simulation state.
 *
 * Lockstep contract (src/shared/types.ts):
 * - Tick N is simulated only after TICK N has been received.
 * - Right after simulating tick N every tick up to N + inputDelay not submitted yet is (empty allowed):
 *   one as a rule, several when TICK.delay has just grown, none while it shrinks. Local commands issued
 *   since go into the first of them.
 * - At most MAX_COMMANDS_PER_TICK commands, MAX_COMMAND_IDS_PER_TICK ids and
 *   MAX_COMMAND_BYTES_PER_TICK serialized bytes go into one submission; the rest stay pending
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
  MAX_COMMAND_BYTES_PER_TICK,
  MAX_COMMAND_IDS_PER_TICK,
  MAX_COMMANDS_PER_TICK,
  commandIdCount,
  keepLatestHeld,
  STATE_HASH_INTERVAL_TICKS,
  type DistributiveOmit, type GameCommand, type GameCommandInput, type PlayerId, type TickMsg } from '@/shared/types';
import type { Simulation } from './Simulation';
import { LocalAIDriver } from './ai/LocalAIDriver';
import { SkirmishHost } from './SkirmishHost';

export interface LockstepTransport {
  /** Remove and return all TICK messages received since the last call. */
  drainTicks(): TickMsg[];
  /**
   * Send this client's submission for `tick`. False = the transport dropped it unsent (the relay
   * already holds that tick, or it is long broadcast): its commands go back to the front of the queue.
   */
  submit(tick: number, commands: GameCommandInput[]): boolean | void;
  ack(tick: number, checksum: number, parts: number[]): void;
}

/** Command intent without seq; the loop assigns seq. */
export type LocalCommand = DistributiveOmit<GameCommandInput, 'seq'>;

/** Ticks between TICK_ACK state hashes (the simulation records one on each boundary). */
export const ACK_INTERVAL_TICKS = STATE_HASH_INTERVAL_TICKS;
/** Buffered ticks above which the loop catches up regardless of the accumulator. */
const CATCH_UP_THRESHOLD = 3;
const MAX_STEPS_PER_UPDATE = 10;
/** The relay names a slow seat every two seconds of slow play; the name stands a little longer. */
const SLOW_SHOWN_TICKS = 50;
/** Clamp for a single frame delta (tab switch etc.). */
const MAX_FRAME_MS = 250;
/** Game speeds a single-player skirmish may run at (percent of real time; polish loop 31). */
export const SKIRMISH_SPEEDS_PCT = [75, 100, 150, 200] as const;
/** Cap on locally queued, not yet submitted commands (extra input during a long stall is dropped). */
export const MAX_PENDING_COMMANDS = MAX_COMMANDS_PER_TICK * 4;

export class LockstepLoop {
  /**
   * Received, not yet simulated ticks in tick order: `buffer[head..]` (a head index instead of
   * shift(), so replaying a long tick history after a page-reload REJOIN stays linear).
   */
  private buffer: TickMsg[] = [];
  private head = 0;
  private pending: GameCommandInput[] = [];
  private seq = 0;
  private accumulator = 0;
  private lastNow: number | null = null;
  private _stalled = false;
  private readonly stepMs: number;
  /**
   * Real-time pacing in percent (100 = TICK_RATE_HZ). Only a local SkirmishHost match may change
   * it: online peers all run at the relay's pace. Presentation pacing only: the ticks, their
   * commands and so the state hashes are the same at any speed.
   */
  private _speedPct = 100;
  /** Runs the match's AI seats locally (null without AI seats: skirmish, human-only rooms). */
  readonly ai: LocalAIDriver | null;
  /**
   * Presentation hook (HUD toasts, spend log): called right after each tick is simulated with the
   * commands that tick ran, after the tick's submission and ack went out. Read-only by contract: it
   * must never mutate the sim or the commands. An exception it throws is logged once and ignored.
   */
  onStepped: ((tick: number, commands: readonly GameCommand[]) => void) | null = null;
  /** The hook threw once already (logged once, then ignored). */
  private hookFailed = false;
  /** Ticks ahead this client submits: the match's own, until a TICK says otherwise. */
  private delay: number;
  private submittedThrough: number;
  /** The seat the relay last named as holding the match back, and at which tick. */
  private slowed: { seat: PlayerId; tick: number } | null = null;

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
    this.delay = sim.config.inputDelayTicks;
    this.submittedThrough = sim.tick + this.delay;
  }

  /** Ticks from now until a command issued now runs. */
  get lag(): number {
    return Math.max(1, this.submittedThrough + 1 - this.sim.tick);
  }

  /** The seat whose line slows the match down now, or null. */
  get slowSeat(): PlayerId | null {
    return this.slowed && this.sim.tick - this.slowed.tick < SLOW_SHOWN_TICKS ? this.slowed.seat : null;
  }

  /** Queue a local command; it is sent with the next submission (executes `lag` ticks later). */
  issue(cmd: LocalCommand): boolean {
    // Steering and aiming come once per frame: a newer one replaces the one still waiting.
    const next = keepLatestHeld([...this.pending, { ...cmd, seq: this.seq } as GameCommandInput]);
    if (next.length > MAX_PENDING_COMMANDS) return false;
    this.seq++;
    this.pending = next;
    return true;
  }

  private drain(): void {
    const sim = this.sim;
    let unsorted = false;
    for (const msg of this.transport.drainTicks()) {
      if (!msg || typeof msg.tick !== 'number' || msg.tick <= sim.tick) continue;
      const last = this.buffer.length > this.head ? this.buffer[this.buffer.length - 1].tick : -Infinity;
      if (msg.tick > last) {
        // The usual case (ticks arrive in order): append without a scan.
        this.buffer.push(msg);
        continue;
      }
      if (this.buffer.some((b, i) => i >= this.head && b.tick === msg.tick)) continue;
      this.buffer.push(msg);
      unsorted = true;
    }
    if (unsorted) {
      this.buffer = this.buffer.slice(this.head).sort((a, b) => a.tick - b.tick);
      this.head = 0;
    }
  }

  /** The first buffered tick that is still ahead of the sim (stale ones are skipped), or undefined. */
  private peek(): TickMsg | undefined {
    const tick = this.sim.tick;
    while (this.head < this.buffer.length && this.buffer[this.head].tick <= tick) this.head++;
    if (this.head >= this.buffer.length) {
      if (this.buffer.length) this.buffer = [];
      this.head = 0;
      return undefined;
    }
    return this.buffer[this.head];
  }

  /**
   * peek(), and after a step this call (`stepped`) drain the transport again when the next tick is not
   * buffered yet: a local host (SkirmishHost, input delay 1) answers each submission synchronously, so
   * the tick a step just produced is pulled in at once. Without this a slow frame took one tick only
   * (an 8 fps skirmish ran at 8 ticks/s instead of 20 and showed "Waiting for server").
   */
  private nextTick(stepped: boolean): TickMsg | undefined {
    const next = this.peek();
    if (!stepped || (next && next.tick === this.sim.tick + 1)) return next;
    this.drain();
    return this.peek();
  }

  /** Drop the tick peek() returned (compacting the array now and then). */
  private take(): void {
    this.head++;
    if (this.head >= 1024 && this.head * 2 >= this.buffer.length) {
      this.buffer = this.buffer.slice(this.head);
      this.head = 0;
    }
  }

  /** Simulate buffered tick `next` and send the submission (+ ack) that must follow it. */
  private stepOne(next: TickMsg): void {
    const sim = this.sim;
    const relayed = Array.isArray(next.commands) ? next.commands : [];
    const ran = this.ai ? this.ai.merge(next.tick, relayed) : relayed;
    sim.step(ran);
    this.ai?.afterStep(next.tick);
    // The lockstep contract first (every peer waits on this submission), presentation last: a
    // throwing HUD hook must never cost a tick's submission (polish loop 43).
    if (next.delay !== undefined) this.delay = next.delay;
    if (next.slow !== undefined) this.slowed = { seat: next.slow, tick: next.tick };
    while (this.submittedThrough < next.tick + this.delay) {
      const commands = this.pending.splice(0, this.submissionSize());
      if (this.transport.submit(++this.submittedThrough, commands) === false && commands.length > 0) this.pending.unshift(...commands);
    }
    const rec = sim.getStateHash(next.tick);
    if (rec) this.transport.ack(rec.tick, rec.hash, rec.parts);
    if (!this.onStepped) return;
    try {
      this.onStepped(next.tick, ran);
    } catch (err) {
      if (!this.hookFailed) console.error('LockstepLoop: onStepped hook threw (ignored)', err);
      this.hookFailed = true;
    }
  }

  /**
   * How many pending commands fit one submission: at most MAX_COMMANDS_PER_TICK, and within the
   * relay's per-tick id and byte budget (always at least one, so the queue cannot jam).
   */
  private submissionSize(): number {
    const max = Math.min(this.pending.length, MAX_COMMANDS_PER_TICK);
    let ids = 0;
    let bytes = 2; // the enclosing []
    for (let i = 0; i < max; i++) {
      const c = this.pending[i];
      ids += commandIdCount(c);
      bytes += JSON.stringify(c).length + (i > 0 ? 1 : 0);
      if (i > 0 && (ids > MAX_COMMAND_IDS_PER_TICK || bytes > MAX_COMMAND_BYTES_PER_TICK)) return i;
    }
    return max;
  }

  /**
   * Immediately simulate every contiguous buffered tick (at most `maxSteps`), ignoring the frame
   * accumulator. For hidden tabs: call on each TICK arrival so submissions go out without timer delay.
   * Also used in bounded slices to replay a long received history (rejoin after a page reload).
   * Returns the number of ticks stepped.
   */
  stepAvailable(maxSteps = Number.POSITIVE_INFINITY): number {
    const sim = this.sim;
    this.drain();
    let steps = 0;
    while (steps < maxSteps) {
      // No re-drain here: with a synchronous local host that would never run out of ticks.
      const next = this.peek();
      if (!next || next.tick !== sim.tick + 1) break;
      this.take();
      this.stepOne(next);
      steps++;
    }
    // Resume rAF pacing cleanly afterwards (no banked time from the hidden period).
    this.accumulator = 0;
    this.lastNow = null;
    this._stalled = false;
    return steps;
  }

  /**
   * Forget the frame clock (and banked time): the next update() starts a fresh frame delta. For a
   * client that stopped calling update() on purpose (a paused skirmish). Pacing only: the steps
   * taken, and so the simulation, are unchanged.
   */
  resetPacing(): void {
    this.accumulator = 0;
    this.lastNow = null;
  }

  get speedPct(): number {
    return this._speedPct;
  }

  /** Set the skirmish game speed (one of SKIRMISH_SPEEDS_PCT); ignored online. Returns the speed in effect. */
  setSpeedPct(pct: number): number {
    if (this.transport instanceof SkirmishHost && (SKIRMISH_SPEEDS_PCT as readonly number[]).includes(pct)) this._speedPct = pct;
    return this._speedPct;
  }

  /** Call once per animation frame. */
  update(nowMs: number): void {
    const sim = this.sim;
    this.drain();

    if (this.lastNow === null) this.lastNow = nowMs;
    const dt = Math.min(Math.max(nowMs - this.lastNow, 0), MAX_FRAME_MS);
    this.lastNow = nowMs;
    this.accumulator += (dt * this._speedPct) / 100;

    let steps = 0;
    while (steps < MAX_STEPS_PER_UPDATE) {
      const next = this.nextTick(steps > 0);
      if (!next || next.tick !== sim.tick + 1) {
        // Waiting on the server. Don't bank more than one step of time while stalled.
        this._stalled = this.accumulator >= this.stepMs;
        if (this.accumulator > this.stepMs) this.accumulator = this.stepMs;
        return;
      }
      const catchingUp = this.bufferedTicks > CATCH_UP_THRESHOLD;
      if (this.accumulator < this.stepMs && !catchingUp) break;
      this.accumulator = Math.max(0, this.accumulator - this.stepMs);
      this.take();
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
    return this.buffer.length - this.head;
  }
}
