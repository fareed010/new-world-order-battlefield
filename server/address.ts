/**
 * The client address the relay keys KICK bans (and the public listing's one-entry-per-host cap) on.
 *
 * Pure (no network, no server start) so server/__checks__/address.ts can drive it directly.
 * docs/player-flows.md section 4.2 (decision 2 of the player-flows brief):
 *  1. `fly-client-ip` is trusted only when the relay runs on Fly.io (FLY_APP_NAME is set). Fly's
 *     proxy overwrites that header, so a client cannot forge it there; anywhere else it can.
 *  2. `X-Forwarded-For` is trusted only behind an operator-declared proxy (TRUST_PROXY === '1'); its
 *     last hop is the one the nearest (trusted) proxy appended.
 *  3. Otherwise the socket's peer address. Untrusted headers are ignored entirely.
 */

export interface AddressRequest {
  headers: Record<string, string | string[] | undefined>;
  socket: { remoteAddress?: string };
}

export interface AddressEnv {
  FLY_APP_NAME?: string;
  TRUST_PROXY?: string;
}

/** A header's value (the last one when repeated), trimmed; undefined when absent or blank. */
function header(req: AddressRequest, name: string): string | undefined {
  const v = req.headers[name];
  const last = Array.isArray(v) ? v.at(-1) : v;
  const trimmed = typeof last === 'string' ? last.trim() : '';
  return trimmed || undefined;
}

export function clientAddress(req: AddressRequest, env: AddressEnv = process.env): string | undefined {
  if (typeof env.FLY_APP_NAME === 'string' && env.FLY_APP_NAME.trim() !== '') {
    const fly = header(req, 'fly-client-ip');
    if (fly) return fly;
  }
  if (env.TRUST_PROXY === '1') {
    const hop = header(req, 'x-forwarded-for')?.split(',').at(-1)?.trim();
    if (hop) return hop;
  }
  return req.socket.remoteAddress;
}

/** Per-address connection limits (index.ts refuses the socket past either). */
export interface ConnectionLimits {
  /** Open sockets one address may hold at once. */
  maxOpenPerAddress: number;
  /** New connections one address may open per `windowMs` (token bucket). */
  connectsPerWindow: number;
  windowMs: number;
}

export const DEFAULT_CONNECTION_LIMITS: ConnectionLimits = { maxOpenPerAddress: 12, connectsPerWindow: 30, windowMs: 60_000 };

/**
 * Per-address socket cap plus a token bucket on new connections. Every per-client limit in the
 * relay (lobby / listing tokens, chat and ping windows, one feed snapshot) lives on the connection,
 * so without this a host could reset them all by reconnecting, or open many sockets at once.
 * An unknown address (undefined) is not limited. Pure: the clock is injected.
 */
export function createConnectionLimiter(limits: ConnectionLimits = DEFAULT_CONNECTION_LIMITS, now: () => number = Date.now) {
  const open = new Map<string, number>();
  const buckets = new Map<string, { tokens: number; at: number }>();
  const refill = (address: string) => {
    const t = now();
    const b = buckets.get(address) ?? { tokens: limits.connectsPerWindow, at: t };
    const gained = ((t - b.at) * limits.connectsPerWindow) / limits.windowMs;
    b.tokens = Math.min(limits.connectsPerWindow, b.tokens + gained);
    b.at = t;
    buckets.set(address, b);
    return b;
  };
  // One key per address (IPv4-mapped IPv6 as plain IPv4, as the relay normalizes it).
  const keyOf = (a: string | undefined) => (a === undefined ? undefined : a.trim().toLowerCase().replace(/^::ffff:/, ''));
  return {
    /** True (and the socket is counted) when `address` may open another connection. */
    admit(raw: string | undefined): boolean {
      const address = keyOf(raw);
      if (address === undefined) return true;
      if ((open.get(address) ?? 0) >= limits.maxOpenPerAddress) return false;
      const b = refill(address);
      if (b.tokens < 1) return false;
      b.tokens -= 1;
      open.set(address, (open.get(address) ?? 0) + 1);
      return true;
    },
    /** An admitted socket closed. */
    release(raw: string | undefined): void {
      const address = keyOf(raw);
      if (address === undefined) return;
      const n = (open.get(address) ?? 0) - 1;
      if (n > 0) open.set(address, n);
      else open.delete(address);
      // Forget full buckets so the map stays bounded by active addresses.
      const b = buckets.get(address);
      if (n <= 0 && b && refill(address).tokens >= limits.connectsPerWindow) buckets.delete(address);
    },
    openCount(raw: string): number {
      return open.get(keyOf(raw) ?? '') ?? 0;
    },
  };
}
