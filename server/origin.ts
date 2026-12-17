/**
 * Which browser origins may open a relay WebSocket (polish loop 49).
 *
 * Every abuse limit is keyed by client address, so a hostile page on any site could otherwise drive
 * its visitors' browsers against the relay (room-code guessing spread over thousands of addresses,
 * quick-play seats from real residential IPs). Browsers always send Origin on a WebSocket upgrade and
 * a page cannot forge it; non-browser clients can, and the address limits keep handling those.
 *
 * Pure (no network, no server start) so server/__checks__/address.ts can drive it directly.
 *  - ALLOWED_ORIGINS: comma-separated origins (`https://play.example.com`). A `*` matches within one
 *    host label (`https://frontline-*-team.vercel.app` for Vercel previews), never across a dot.
 *  - ALLOWED_ORIGINS unset (local development): any http://localhost or http://127.0.0.1 port, and
 *    a missing Origin (CLI and test clients).
 *  - ALLOWED_ORIGINS set: a missing Origin is refused unless ALLOW_NO_ORIGIN=1.
 */

export interface OriginEnv {
  ALLOWED_ORIGINS?: string;
  ALLOW_NO_ORIGIN?: string;
  [key: string]: string | undefined;
}

const DEV_ORIGIN = /^http:\/\/(localhost|127\.0\.0\.1)(:\d{1,5})?$/;

function patternOf(entry: string): RegExp {
  const esc = entry.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '[a-z0-9-]*');
  return new RegExp(`^${esc}$`);
}

/** The Origin header's value: the last one when repeated, trimmed, lower-cased; undefined when absent or blank. */
export function originOf(headers: Record<string, string | string[] | undefined>): string | undefined {
  const v = headers.origin;
  const last = Array.isArray(v) ? v.at(-1) : v;
  const o = typeof last === 'string' ? last.trim().toLowerCase() : '';
  return o || undefined;
}

export function isAllowedOrigin(origin: string | undefined, env: OriginEnv = process.env): boolean {
  const list = (env.ALLOWED_ORIGINS ?? '')
    .split(',')
    .map((s) => s.trim().toLowerCase().replace(/\/+$/, ''))
    .filter(Boolean);
  if (!origin || origin === 'null') return list.length === 0 ? origin === undefined : env.ALLOW_NO_ORIGIN === '1' && origin === undefined;
  if (list.length === 0) return DEV_ORIGIN.test(origin);
  return list.some((e) => patternOf(e).test(origin));
}
