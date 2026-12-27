/**
 * Standalone lockstep relay process: wires the transport-independent relay (./relay.ts)
 * to a `ws` WebSocketServer and runs the heartbeat.
 *
 * The server never simulates the game; it only orders and relays player intent.
 */
import { createServer } from 'node:http';
import { WebSocketServer, type WebSocket } from 'ws';
import { PROTOCOL_VERSION, TICK_RATE_HZ } from '../src/shared/types';
import { createRelay, guard } from './relay';
import { clientAddress, createConnectionLimiter } from './address';
import { isAllowedOrigin, originOf } from './origin';

const PORT = Number(process.env.PORT ?? 8080);
/**
 * Minimum players before a match may start. Defaults to 2; set MIN_PLAYERS=1 explicitly
 * for solo testing. Invalid values fall back to the default.
 */
const MIN_PLAYERS = (() => {
  const raw = process.env.MIN_PLAYERS;
  const n = raw === undefined || raw.trim() === '' ? 2 : Number(raw);
  if (!Number.isInteger(n) || n < 1) {
    console.warn(`[relay] ignoring invalid MIN_PLAYERS=${String(raw)}; using 2`);
    return 2;
  }
  return Math.min(n, 8);
})();
/** Heartbeat: ping every interval; a socket that has not ponged since the last ping is terminated. */
const HEARTBEAT_MS = 5000;
/** Disconnect-grace and stall deadlines: checked this often. */
const SEAT_SWEEP_MS = 1000;
/**
 * Max inbound frame size: ws closes larger frames (1009) before any parse. The largest legitimate
 * frame is a SUBMIT_COMMANDS at its MAX_COMMAND_BYTES_PER_TICK budget plus the envelope (about 8 KiB).
 */
const MAX_PAYLOAD_BYTES = 16 * 1024;

/** The limits below count a connection once it asks for the upgrade. One that has not asked by then is closed. */
const ASK_WITHIN_MS = 5000;
/** For the goodbye to reach everybody before the process ends. The host kills it after 5 s (fly.toml). */
const GOODBYE_MS = 1000;

const relay = createRelay({ minPlayers: MIN_PLAYERS });
/** Per-address socket cap and new-connection rate (server/address.ts). */
const limiter = createConnectionLimiter();
const wss = new WebSocketServer({ noServer: true, maxPayload: MAX_PAYLOAD_BYTES });
/** Plain HTTP gets 426 (as ws's own server did); WebSocket upgrades are admitted below. */
const server = createServer({ headersTimeout: ASK_WITHIN_MS, requestTimeout: ASK_WITHIN_MS, connectionsCheckingInterval: 1000 }, (_req, res) => {
  res.writeHead(426, { 'Content-Type': 'text/plain' });
  res.end('Upgrade Required');
});

server.on('error', (err) => {
  console.error('[relay] server error', err);
});
wss.on('error', (err) => {
  console.error('[relay] server error', err);
});

server.on('upgrade', (req, socket, head) => {
  socket.on('error', () => undefined);
  // Only our own pages (ALLOWED_ORIGINS, server/origin.ts): a third-party page must not spend its
  // visitors' per-address budgets. Checked before the limiter, so a refusal costs no slot.
  if (!isAllowedOrigin(originOf(req.headers))) {
    socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\nContent-Length: 0\r\n\r\n');
    socket.destroy();
    return;
  }
  // KICK bans key on this address. Proxy headers are trusted only where the deployment says so
  // (server/address.ts: fly-client-ip with FLY_APP_NAME, X-Forwarded-For with TRUST_PROXY=1).
  const address = clientAddress(req);
  if (!limiter.admit(address)) {
    // Too many sockets (or new connections) from one address: refuse before the upgrade, so a
    // refused connection never lingers as a WebSocket waiting out a close handshake (uncounted).
    socket.end('HTTP/1.1 429 Too Many Requests\r\nConnection: close\r\nContent-Length: 0\r\n\r\n');
    socket.destroy();
    return;
  }
  // Released when the TCP socket closes, also when the handshake itself fails (no 'connection').
  socket.once('close', () => limiter.release(address));
  wss.handleUpgrade(req, socket, head, (ws) => onConnection(ws, address));
});

function onConnection(ws: WebSocket, address: string | undefined) {
  // Guarded: a throw here would come out of the upgrade callback as an uncaught exception.
  guard('connect', () => wire(ws, address));
}

function wire(ws: WebSocket, address: string | undefined) {
  const conn = relay.connect(ws, address);

  // Malformed frames (bad RSV bits, invalid UTF-8, oversized payload, ...) emit 'error' on the
  // socket; without a listener Node would crash the whole relay. ws closes the socket
  // afterwards, which runs the 'close' handler below (dropRoom: a seat in a running match is held for
  // the disconnect grace, otherwise it leaves).
  ws.on('error', (err) => {
    console.warn('[relay] socket error', err.message);
  });
  ws.on('pong', () => conn.pong());
  ws.on('message', (data) => conn.message(data.toString()));
  ws.on('close', () => conn.close());
}

// Timer callbacks are guarded: an uncaught throw here would end the process and every match on it.
const heartbeat = setInterval(() => {
  guard('heartbeat', () => relay.heartbeat());
  guard('limiter sweep', () => limiter.sweep());
}, HEARTBEAT_MS);
// Grace and stall deadlines are checked every second (the heartbeat alone let them run up to 5 s late:
// "dropped in 0s" then several seconds of "Dropping them…").
const seatSweep = setInterval(() => guard('sweep', () => relay.sweep()), SEAT_SWEEP_MS);
server.on('close', () => {
  clearInterval(heartbeat);
  clearInterval(seatSweep);
  relay.dispose();
});
server.listen(PORT);

/** A deploy or a restart: every page hears why its line ends, and takes its seat back or says that the battle is over. */
let stopping = false;
function stop(signal: string): void {
  if (stopping) return;
  stopping = true;
  console.log(`[relay] ${signal}: closing ${wss.clients.size} connections`);
  server.close();
  for (const ws of wss.clients) ws.close(1012, 'service restart');
  setTimeout(() => process.exit(0), GOODBYE_MS);
}
process.on('SIGTERM', stop);
process.on('SIGINT', stop);

console.log(`[relay] listening on ws://localhost:${PORT} (protocol v${PROTOCOL_VERSION}, ${TICK_RATE_HZ} Hz)`);
