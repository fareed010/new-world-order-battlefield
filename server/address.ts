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

/**
 * The coarser key next to addressKey for IPv6 (polish loop 36): its /48 ('2001:db8:1::/48'). A free
 * tunnel-broker /48 (or an ISP /56) holds 65536 (or 256) /64s, so the /64 limits alone multiplied by
 * that many. The connection limiter and the room-code miss bucket also spend from this key, with a
 * budget a few times the /64 one. KICK bans stay on the /64. Undefined for IPv4 (and unknown / junk),
 * which addressKey already keys on the whole address. Accepts a raw address or an addressKey.
 */
export function addressBlockKey(address: string | undefined): string | undefined {
  const key = addressKey(address);
  if (key === undefined || !key.endsWith('::/64')) return undefined;
  return `${key.slice(0, -5).split(':').slice(0, 3).join(':')}::/48`;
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
  /** Open sockets one IPv6 /48 (addressBlockKey) may hold at once. Defaults to 4x maxOpenPerAddress. */
  maxOpenPerBlock?: number;
  /** New connections one IPv6 /48 may open per `windowMs`. Defaults to 4x connectsPerWindow. */
  connectsPerBlockWindow?: number;
  /** Open sockets relay-wide (any address, unknown included). Defaults to MAX_OPEN_SOCKETS. */
  maxOpenTotal?: number;
}

/** Relay-wide socket cap (polish loop 36): many /64s must not exhaust file descriptors. */
export const MAX_OPEN_SOCKETS = 20_000;
/** An IPv6 /48 gets this many times the per-address budget. */
export const BLOCK_BUDGET_FACTOR = 4;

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
  const maxOpenPerBlock = limits.maxOpenPerBlock ?? limits.maxOpenPerAddress * BLOCK_BUDGET_FACTOR;
  const connectsPerBlock = limits.connectsPerBlockWindow ?? limits.connectsPerWindow * BLOCK_BUDGET_FACTOR;
  const maxOpenTotal = limits.maxOpenTotal ?? MAX_OPEN_SOCKETS;
  let openTotal = 0;
  // /64 keys and /48 keys never collide (their suffixes differ), so one pair of maps holds both.
  const capacityOf = (key: string) => (key.endsWith('::/48') ? connectsPerBlock : limits.connectsPerWindow);
  const refill = (key: string) => {
    const t = now();
    const cap = capacityOf(key);
    const b = buckets.get(key) ?? { tokens: cap, at: t };
    const gained = ((t - b.at) * cap) / limits.windowMs;
    b.tokens = Math.min(cap, b.tokens + gained);
    b.at = t;
    buckets.set(key, b);
    return b;
  };
  // One key per address (addressKey: IPv4-mapped IPv6 as plain IPv4, other IPv6 by its /64), plus
  // the IPv6 /48 (addressBlockKey) a request must also pass.
  const keysOf = (raw: string | undefined): string[] => {
    const address = addressKey(raw);
    if (address === undefined) return [];
    const block = addressBlockKey(address);
    return block === undefined ? [address] : [address, block];
  };
  const openCap = (key: string) => (key.endsWith('::/48') ? maxOpenPerBlock : limits.maxOpenPerAddress);
  const unopen = (key: string) => {
    const n = (open.get(key) ?? 0) - 1;
    if (n > 0) open.set(key, n);
    else open.delete(key);
    // Forget full buckets so the map stays bounded by active addresses.
    const b = buckets.get(key);
    if (n <= 0 && b && refill(key).tokens >= capacityOf(key)) buckets.delete(key);
  };
  return {
    /** True (and the socket is counted) when `address` may open another connection. */
    admit(raw: string | undefined): boolean {
      if (openTotal >= maxOpenTotal) return false;
      const keys = keysOf(raw);
      if (keys.some((k) => (open.get(k) ?? 0) >= openCap(k))) return false;
      const bs = keys.map(refill);
      if (bs.some((b) => b.tokens < 1)) return false;
      for (const b of bs) b.tokens -= 1;
      for (const k of keys) open.set(k, (open.get(k) ?? 0) + 1);
      openTotal++;
      return true;
    },
    /** An admitted socket closed. */
    release(raw: string | undefined): void {
      if (openTotal > 0) openTotal--;
      for (const k of keysOf(raw)) unopen(k);
    },
    /** Open sockets relay-wide (checks only). */
    openTotal(): number {
      return openTotal;
    },
    openCount(raw: string): number {
      return open.get(addressKey(raw) ?? '') ?? 0;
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
