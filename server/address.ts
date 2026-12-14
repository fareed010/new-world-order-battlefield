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
