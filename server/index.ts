/**
 * Standalone lockstep relay process: wires the transport-independent relay (./relay.ts)
 * to a `ws` WebSocketServer and runs the heartbeat.
 *
 * The server never simulates the game; it only orders and relays player intent.
 */
import { WebSocketServer } from 'ws';
import { PROTOCOL_VERSION, TICK_RATE_HZ } from '../src/shared/types';
import { createRelay } from './relay';
import { clientAddress, createConnectionLimiter } from './address';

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
/** Max inbound frame size (SUBMIT_COMMANDS with 64 commands is a few KiB). */
const MAX_PAYLOAD_BYTES = 64 * 1024;

const relay = createRelay({ minPlayers: MIN_PLAYERS });
/** Per-address socket cap and new-connection rate (server/address.ts). */
const limiter = createConnectionLimiter();
const wss = new WebSocketServer({ port: PORT, maxPayload: MAX_PAYLOAD_BYTES });

wss.on('error', (err) => {
  console.error('[relay] server error', err);
});

wss.on('connection', (ws, req) => {
  // KICK bans key on this address. Proxy headers are trusted only where the deployment says so
  // (server/address.ts: fly-client-ip with FLY_APP_NAME, X-Forwarded-For with TRUST_PROXY=1).
  const address = clientAddress(req);
  if (!limiter.admit(address)) {
    // Too many sockets (or new connections) from one address: refuse before the relay sees it.
    ws.on('error', () => undefined);
    ws.close(1008, 'Too many connections');
    return;
  }
  ws.on('close', () => limiter.release(address));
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
});

const heartbeat = setInterval(() => {
  relay.heartbeat();
  limiter.sweep();
}, HEARTBEAT_MS);
// Grace and stall deadlines are checked every second (the heartbeat alone let them run up to 5 s late:
// "dropped in 0s" then several seconds of "Dropping them…").
const seatSweep = setInterval(() => relay.sweep(), SEAT_SWEEP_MS);
wss.on('close', () => {
  clearInterval(heartbeat);
  clearInterval(seatSweep);
  relay.dispose();
});

console.log(`[relay] listening on ws://localhost:${PORT} (protocol v${PROTOCOL_VERSION}, ${TICK_RATE_HZ} Hz)`);
