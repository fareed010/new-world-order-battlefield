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
  [key: string]: string | undefined;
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

/**
 * The one key every per-address limit uses (connection cap, new-connection bucket, KICK bans, the
 * listing's one-entry-per-host cap). IPv4 and IPv4-mapped IPv6 stay as the plain IPv4 address. Any
 * other IPv6 address collapses to its /64 ('2001:db8:1:2::/64'): one host (one ISP or cloud
 * allocation) owns a whole /64, so keying on the full address let it dodge every limit by rotating
 * the low 64 bits. Undefined when unknown or junk.
 */
export function addressKey(address: string | undefined): string | undefined {
  if (typeof address !== 'string') return undefined;
  let a = address.trim().toLowerCase();
  if (a.length === 0 || a.length > 64) return undefined;
  if (a.startsWith('[') && a.endsWith(']')) a = a.slice(1, -1);
  const zone = a.indexOf('%');
  if (zone >= 0) a = a.slice(0, zone);
  if (a.startsWith('::ffff:') && /^\d{1,3}(\.\d{1,3}){3}$/.test(a.slice(7))) return a.slice(7);
  if (!a.includes(':')) return a;
  const hextets = expandIPv6(a);
  if (!hextets) return a;
  // IPv4-mapped written in hex (::ffff:c000:280) -> dotted IPv4.
  if (hextets.slice(0, 5).every((h) => h === 0) && hextets[5] === 0xffff) {
    return `${hextets[6] >> 8}.${hextets[6] & 255}.${hextets[7] >> 8}.${hextets[7] & 255}`;
  }
  return `${hextets.slice(0, 4).map((h) => h.toString(16)).join(':')}::/64`;
}

/** Eight 16-bit groups of an IPv6 address (an embedded dotted IPv4 tail allowed); null when malformed. */
function expandIPv6(a: string): number[] | null {
  let s = a;
  const tail: number[] = [];
  const v4 = /(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(s);
  if (v4) {
    const b = v4.slice(1, 5).map(Number);
    if (b.some((x) => x > 255)) return null;
    tail.push((b[0] << 8) | b[1], (b[2] << 8) | b[3]);
    s = s.slice(0, v4.index);
    if (s.endsWith('::')) s = s + '';
    else if (s.endsWith(':')) s = s.slice(0, -1);
    else return null;
  }
  const parts = s.split('::');
  if (parts.length > 2) return null;
  const parse = (x: string) => (x === '' ? [] : x.split(':'));
  const head = parse(parts[0]);
  const rest = parts.length === 2 ? parse(parts[1]) : [];
  const groups = [...head, ...rest];
  if (groups.some((g) => !/^[0-9a-f]{1,4}$/.test(g))) return null;
  const total = groups.length + tail.length;
  if (parts.length === 1 ? total !== 8 : total > 7) return null;
  const fill = new Array<number>(8 - total).fill(0);
  const hex = (g: string[]) => g.map((x) => parseInt(x, 16));
  return [...hex(head), ...(parts.length === 2 ? fill : []), ...hex(rest), ...tail];
}

/** Per-address connection limits (index.ts refuses the socket past either). */
export interface ConnectionLimits {
  /** Open sockets one address may hold at once. */
  maxOpenPerAddress: number;
  /** New connections one address may open per `windowMs` (token bucket). */
  connectsPerWindow: number;
  windowMs: number;
}

/**
 * Headroom (polish loop 27): a homepage tab holds 2 sockets (lobby uplink + live feed) and a match tab
 * one more, so 12 shut out a household, LAN party or carrier-NAT address from its 7th player. 64 open
 * sockets fit about 20 players on one address with a match tab each; the 30 connects/min bucket and
 * the per-connection lobby, listing, chat and replay limits still bound abuse.
 */
export const DEFAULT_CONNECTION_LIMITS: ConnectionLimits = { maxOpenPerAddress: 64, connectsPerWindow: 30, windowMs: 60_000 };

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
  // One key per address (addressKey: IPv4-mapped IPv6 as plain IPv4, other IPv6 by its /64).
  const keyOf = addressKey;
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
    /**
     * Forget buckets of addresses with no open socket that would have refilled by now. release()
     * only drops a bucket that is already full, so a socket that closes within a window would
     * otherwise leave its entry forever. index.ts calls this from the heartbeat.
     */
    sweep(): void {
      const t = now();
      for (const [address, b] of buckets) {
        if (!open.has(address) && t - b.at >= limits.windowMs) buckets.delete(address);
      }
    },
    /** Tracked new-connection buckets (checks only). */
    bucketCount(): number {
      return buckets.size;
    },
  };
}
