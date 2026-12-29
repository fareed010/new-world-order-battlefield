/**
 * What the online browser tests share: a relay of their own, a line to it with the delay of a far-away player that also
 * compares the state hashes both pages send, and the way through the lobby into a match.
 */
import { spawn, type ChildProcess } from 'node:child_process';
import net from 'node:net';
import path from 'node:path';
import type { Page, WebSocketRoute } from 'playwright-core';
import WebSocket from 'ws';
import type { ClientMessage, CountryId, RoomSettings, ServerMessage } from '../src/shared/types';
import { ORIGIN, ROOT, sleep } from './devServer';

export class Failure extends Error {}
export function check(ok: unknown, what: string): asserts ok {
  if (!ok) throw new Failure(what);
}
export async function until<T>(what: string, get: () => Promise<T | null | undefined | false> | T | null | undefined | false, ms = 15_000): Promise<T> {
  for (const end = Date.now() + ms; ; await sleep(60)) {
    const v = await get();
    if (v) return v;
    if (hashes.faults.length) throw new Failure(`the two pages simulate different matches (while waiting for: ${what})`);
    if (Date.now() > end) throw new Failure(`waited ${ms / 1000} s for: ${what}`);
  }
}

// ---------------------------------------------------------------------------
// The line
// ---------------------------------------------------------------------------

/** Every checksum either seat sent, by tick: the same tick must hash the same everywhere, replays included. */
export class Hashes {
  readonly bySeat = new Map<string, Map<number, number>>();
  readonly faults: string[] = [];

  note(who: string, tick: number, checksum: number): void {
    for (const [other, seen] of this.bySeat) {
      const theirs = seen.get(tick);
      if (theirs !== undefined && theirs !== checksum) this.faults.push(`tick ${tick}: ${who} ${checksum} against ${other} ${theirs}`);
    }
    let mine = this.bySeat.get(who);
    if (!mine) this.bySeat.set(who, (mine = new Map()));
    mine.set(tick, checksum);
  }

  /** Ticks hashed by at least two seats. */
  get compared(): number {
    const seats = [...this.bySeat.values()];
    return new Set(seats.flatMap((a, i) => [...a.keys()].filter((t) => seats.some((b, k) => k !== i && b.has(t))))).size;
  }
}

export const hashes = new Hashes();

const JOINS: ReadonlySet<ClientMessage['type']> = new Set(['CREATE_ROOM', 'JOIN_ROOM', 'QUICK_PLAY', 'REJOIN']);

/** A page's connection to the relay, with the delay of a far-away player: late, but in order, as TCP is. */
export class Line {
  /** A page has two: one for its seat, one for the live numbers of the menu. */
  private readonly open = new Map<WebSocketRoute, WebSocket>();
  /** The one that last asked for a seat. */
  private relay: WebSocket | null = null;
  private down = false;
  readonly errors: string[] = [];
  readonly sent = new Map<string, number>();
  connections = 0;
  room: string | null = null;
  nations = new Set<string | null>();

  constructor(
    private readonly name: string,
    private readonly port: number,
    public delayMs: number,
    private readonly jitterMs: number,
  ) {}

  async attach(page: Page): Promise<void> {
    await page.routeWebSocket(/^ws:\/\/localhost:8080/, (route) => this.connect(route));
  }

  /** One direction: whatever goes in comes out later, never overtaking. */
  private late(): (run: () => void) => void {
    const queue: { at: number; run: () => void }[] = [];
    const pump = () => {
      while (queue.length && queue[0].at <= performance.now()) queue.shift()?.run();
      if (queue.length) setTimeout(pump, Math.max(1, queue[0].at - performance.now()));
    };
    return (run) => {
      queue.push({ at: performance.now() + this.delayMs + Math.random() * this.jitterMs, run });
      if (queue.length === 1) setTimeout(pump, queue[0].at - performance.now());
    };
  }

  private connect(route: WebSocketRoute): void {
    if (this.down) {
      void route.close({ code: 1013 });
      return;
    }
    this.connections++;
    const relay = new WebSocket(`ws://127.0.0.1:${this.port}`, { origin: ORIGIN });
    this.open.set(route, relay);
    const up = this.late();
    const back = this.late();
    const ready = new Promise<void>((resolve) => relay.once('open', resolve));
    relay.on('error', (e) => this.errors.push(`socket: ${e.message}`));
    route.onMessage((data) => {
      const text = String(data);
      const m = JSON.parse(text) as ClientMessage;
      if (JOINS.has(m.type)) this.relay = relay;
      if (m.type === 'TICK_ACK') hashes.note(this.name, m.tick, m.checksum);
      if (m.type === 'SUBMIT_COMMANDS') for (const c of m.commands) this.sent.set(c.type, (this.sent.get(c.type) ?? 0) + 1);
      void ready.then(() => up(() => relay.readyState === WebSocket.OPEN && relay.send(text)));
    });
    route.onClose(() => void ready.then(() => up(() => relay.close())));
    relay.on('message', (data) => {
      const text = data.toString();
      const m = JSON.parse(text) as ServerMessage;
      if (m.type === 'LOBBY_STATE') {
        this.room = m.lobby.matchId;
        this.nations = new Set(m.lobby.players.map((p) => p.countryId));
      }
      if (m.type === 'DESYNC') this.errors.push(`DESYNC at tick ${m.tick}: ${m.divergedParts.join(', ')}`);
      if (m.type === 'ERROR') this.errors.push(`relay refused: ${m.code} ${m.message}`);
      back(() => {
        if (this.open.has(route)) route.send(text);
      });
    });
    relay.on('close', () => back(() => this.open.delete(route) && void route.close()));
  }

  /** A page that closes with its browser context does not end its line: the relay would keep the seat. */
  hangUp(): void {
    this.relay?.close();
  }

  /** What the lobby's settings sheet and nation board send. */
  say(m: ClientMessage): void {
    this.relay?.send(JSON.stringify(m));
  }

  /** The line goes dead for a while, then lets new connections through. */
  async cut(ms: number): Promise<void> {
    this.down = true;
    const lines = [...this.open];
    this.open.clear();
    for (const [route, relay] of lines) {
      relay.terminate();
      await route.close({ code: 1001 });
    }
    await sleep(ms);
    this.down = false;
  }
}

export async function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const s = net.createServer();
    s.once('error', reject);
    s.listen(0, '127.0.0.1', () => {
      const { port } = s.address() as net.AddressInfo;
      s.close(() => resolve(port));
    });
  });
}

export async function startRelay(port: number): Promise<{ child: ChildProcess; log: string[] }> {
  const log: string[] = [];
  const child = spawn(path.join(ROOT, 'node_modules', '.bin', 'tsx'), ['server/index.ts'], { cwd: ROOT, env: { ...process.env, PORT: String(port), MIN_PLAYERS: '2', ALLOWED_ORIGINS: '' } });
  const take = (d: Buffer) => log.push(...d.toString().split('\n').filter(Boolean));
  child.stdout?.on('data', take);
  child.stderr?.on('data', take);
  await until('the relay to listen', () => log.some((l) => l.includes('listening')) || (child.exitCode !== null && Promise.reject(new Failure(`the relay ended:\n${log.join('\n')}`))));
  return { child, log };
}

export interface Guest {
  readonly page: Page;
  readonly line: Line;
  readonly nation: CountryId;
}

/** Both ready in one room, made by the first and joined by invite; the room's code. `beforeReady` runs once both are seated. */
export async function brief(a: Guest, b: Guest, settings: Partial<RoomSettings>, beforeReady?: () => Promise<void>): Promise<string> {
  await Promise.all([a.page.goto(`${ORIGIN}/play`, { waitUntil: 'domcontentloaded' }), b.page.goto(`${ORIGIN}/play`, { waitUntil: 'domcontentloaded' })]);
  const create = a.page.locator('#entry-create');
  // A click before the page has woken up does nothing.
  await create.waitFor({ timeout: 10_000 });
  await until('the lobby', async () => a.page.url().includes('/lobby') || void (await create.click({ timeout: 1000 }).catch(() => undefined)));
  const code = await until('a room code', () => a.line.room);
  await b.page.goto(`${ORIGIN}/join/${code}`, { waitUntil: 'domcontentloaded' });
  await b.page.waitForURL('**/lobby**');
  for (const p of [a, b]) await p.page.locator('#ready').waitFor({ timeout: 10_000 });
  for (const p of [a, b]) p.line.say({ type: 'SELECT_COUNTRY', countryId: p.nation });
  await until('both nations', () => a.line.nations.has(a.nation) && a.line.nations.has(b.nation), 5000);
  a.line.say({ type: 'UPDATE_SETTINGS', settings });
  // The relay picks the match's input delay from the pings the pages report.
  await sleep(2500);
  await beforeReady?.();
  for (const p of [a, b]) await p.page.locator('#ready').click({ timeout: 10_000 });
  return code;
}
