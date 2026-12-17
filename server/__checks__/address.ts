/**
 * KICK address trust checks (docs/player-flows.md 4.2, cases K1-K6; K7, the end-to-end KICK case,
 * lives in relay.ts). Part of `npm run test:relay`.
 */
import { isAllowedOrigin, originOf } from '../origin';
import { DEFAULT_CONNECTION_LIMITS, addressBlockKey, addressKey, clientAddress, createConnectionLimiter, type AddressRequest } from '../address';

let failures = 0;
let passed = 0;

function check(name: string, actual: unknown, expected: unknown) {
  if (actual === expected) {
    passed++;
    console.log(`  ok   ${name}`);
  } else {
    failures++;
    console.error(`  FAIL ${name}: expected ${String(expected)}, got ${String(actual)}`);
  }
}

const req = (headers: AddressRequest['headers'], remoteAddress = '10.9.9.9'): AddressRequest => ({ headers, socket: { remoteAddress } });
const spoof = { 'fly-client-ip': '198.51.100.7', 'x-forwarded-for': '203.0.113.1, 203.0.113.2' };

check('K1: a spoofed fly-client-ip without FLY_APP_NAME -> socket address', clientAddress(req({ 'fly-client-ip': '198.51.100.7' }), {}), '10.9.9.9');
check('K1b: FLY_APP_NAME blank counts as unset', clientAddress(req({ 'fly-client-ip': '198.51.100.7' }), { FLY_APP_NAME: ' ' }), '10.9.9.9');
check('K2: with FLY_APP_NAME -> fly-client-ip (trimmed, last of repeats)', clientAddress(req({ 'fly-client-ip': ['1.1.1.1', ' 198.51.100.7 '] }), { FLY_APP_NAME: 'relay' }), '198.51.100.7');
check('K3: X-Forwarded-For without TRUST_PROXY -> socket address', clientAddress(req({ 'x-forwarded-for': '203.0.113.1' }), {}), '10.9.9.9');
check('K4: TRUST_PROXY=1 -> the last X-Forwarded-For hop', clientAddress(req({ 'x-forwarded-for': '203.0.113.1, 203.0.113.2 ' }), { TRUST_PROXY: '1' }), '203.0.113.2');
check("K5: TRUST_PROXY=true (not '1') -> socket address", clientAddress(req({ 'x-forwarded-for': '203.0.113.1' }), { TRUST_PROXY: 'true' }), '10.9.9.9');
check('K6: both env vars set -> the fly header wins', clientAddress(req(spoof), { FLY_APP_NAME: 'relay', TRUST_PROXY: '1' }), '198.51.100.7');
check('K6b: Fly without the header falls through to a trusted XFF', clientAddress(req({ 'x-forwarded-for': '203.0.113.5' }), { FLY_APP_NAME: 'relay', TRUST_PROXY: '1' }), '203.0.113.5');
check('K6c: trusted but empty headers -> socket address', clientAddress(req({ 'fly-client-ip': ' ', 'x-forwarded-for': '' }), { FLY_APP_NAME: 'relay', TRUST_PROXY: '1' }), '10.9.9.9');

// Per-address connection limiter (polish 5): a reconnect loop cannot reset per-client limits.
{
  let t = 0;
  const lim = createConnectionLimiter({ maxOpenPerAddress: 3, connectsPerWindow: 5, windowMs: 60_000 }, () => t);
  const a = '203.0.113.9';
  const admitted = [1, 2, 3, 4].map(() => lim.admit(a));
  check('C1: at most maxOpenPerAddress open sockets per address', admitted.join(','), 'true,true,true,false');
  check('C1b: IPv4-mapped IPv6 counts as the same address', lim.admit('::ffff:' + a), false);
  check('C2: another address is not affected', lim.admit('198.51.100.1'), true);
  lim.release(a);
  check('C3: a closed socket frees a slot', lim.admit(a), true);
  lim.release(a);
  lim.admit(a); // the fifth new connection in this window
  lim.release(a);
  check('C4: the new-connection bucket runs dry (5 per window)', lim.admit(a), false);
  t += 12_000; // one token back
  check('C5: the bucket refills over time', lim.admit(a), true);
  check('C6: an unknown address is not limited', [1, 2, 3, 4, 5, 6].every(() => lim.admit(undefined)), true);
}

// IPv6 keys by /64 (polish 7): rotating the low 64 bits must not dodge the per-address limits.
{
  check('A1: IPv6 keys by its /64', addressKey('2001:DB8:1:2::abcd'), '2001:db8:1:2::/64');
  check('A2: two addresses in one /64 share a key', addressKey('2001:db8:1:2:ffff:1:2:3'), addressKey('2001:0db8:0001:0002::9'));
  check('A3: a different /64 is a different key', addressKey('2001:db8:1:3::1') === addressKey('2001:db8:1:2::1'), false);
  check('A4: IPv4 kept as is', addressKey(' 203.0.113.9 '), '203.0.113.9');
  check('A5: IPv4-mapped IPv6 -> IPv4', addressKey('::ffff:203.0.113.9'), '203.0.113.9');
  check('A5b: IPv4-mapped in hex -> IPv4', addressKey('::ffff:cb00:7109'), '203.0.113.9');
  check('A6: ::1 keys by its /64', addressKey('::1'), '0:0:0:0::/64');
  check('A7: junk -> undefined', addressKey(''), undefined);
  const t = 0;
  const lim = createConnectionLimiter({ maxOpenPerAddress: 12, connectsPerWindow: 1000, windowMs: 60_000 }, () => t);
  let admitted = 0;
  for (let i = 0; i < 1000; i++) if (lim.admit(`2001:db8:1:2:${(i % 65536).toString(16)}:${i.toString(16)}::1`)) admitted++;
  check('A8: one /64 shares the open-socket cap', admitted, 12);
  check('A8b: open count keyed by the /64', lim.openCount('2001:db8:1:2::77'), 12);
}

// Bucket map stays bounded (polish 7): addresses that connect and close quickly are swept.
{
  let t = 0;
  const lim = createConnectionLimiter({ maxOpenPerAddress: 12, connectsPerWindow: 30, windowMs: 60_000 }, () => t);
  for (let i = 0; i < 1000; i++) {
    const a = `198.18.${i >> 8}.${i & 255}`;
    lim.admit(a);
    lim.release(a);
  }
  check('B1: quick closes leave buckets before the sweep', lim.bucketCount(), 1000);
  lim.sweep();
  check('B2: a sweep inside the window keeps them', lim.bucketCount(), 1000);
  lim.admit('198.18.0.1');
  t += 60_000;
  lim.sweep();
  check('B3: after windowMs the sweep forgets closed addresses', lim.bucketCount(), 1);
  check('B3b: an address with an open socket keeps its bucket', lim.openCount('198.18.0.1'), 1);
  lim.release('198.18.0.1');
  lim.sweep();
  check('B4: everything closed -> no buckets, no open sockets', lim.bucketCount() + lim.openCount('198.18.0.1'), 0);
}

// Household headroom (polish loop 27): 20 players behind one address, each with a homepage tab (uplink
// + feed sockets) and a match tab, all connect within the default limits once the bucket refills.
{
  let t = 0;
  const lim = createConnectionLimiter(DEFAULT_CONNECTION_LIMITS, () => t);
  let admitted = 0;
  for (let i = 0; i < 20 * 3; i++) {
    if (lim.admit('203.0.113.50')) admitted++;
    t += 2_000; // players arrive over two minutes
  }
  check('H1: 20 players x 3 sockets on one address are all admitted', admitted, 60);
  check('H2: the open cap still bounds one address', DEFAULT_CONNECTION_LIMITS.maxOpenPerAddress <= 64, true);
}

// IPv6 /48 (polish loop 36): rotating the /64 inside one /48 must not multiply the limits by 65536.
{
  check('P1: the /48 key of an IPv6 address', addressBlockKey('2001:DB8:1:2::abcd'), '2001:db8:1::/48');
  check('P1b: the /48 key of a /64 key', addressBlockKey(addressKey('2001:db8:1:2::abcd')), '2001:db8:1::/48');
  check('P1c: IPv4 has no /48 key', addressBlockKey('203.0.113.9'), undefined);
  check('P1d: IPv4-mapped IPv6 has no /48 key', addressBlockKey('::ffff:203.0.113.9'), undefined);
  let t = 0;
  const lim = createConnectionLimiter({ maxOpenPerAddress: 4, connectsPerWindow: 1000, windowMs: 60_000, maxOpenPerBlock: 16, connectsPerBlockWindow: 1000 }, () => t);
  let admitted = 0;
  for (let i = 0; i < 4096; i++) if (lim.admit(`2001:db8:1:${i.toString(16)}::1`)) admitted++;
  check('P2: one /48 shares a capped number of open sockets across its /64s', admitted, 16);
  check('P2b: another /48 is not affected', lim.admit('2001:db8:2:1::1'), true);
  const rate = createConnectionLimiter({ maxOpenPerAddress: 64, connectsPerWindow: 30, windowMs: 60_000 }, () => t);
  let connects = 0;
  for (let i = 0; i < 4096; i++) {
    const a = `2001:db8:9:${i.toString(16)}::1`;
    if (rate.admit(a)) {
      connects++;
      rate.release(a);
    }
  }
  check('P3: new connections per /48 are bounded (4x the /64 bucket by default)', connects, 120);
  const total = createConnectionLimiter({ maxOpenPerAddress: 64, connectsPerWindow: 1000, windowMs: 60_000, maxOpenTotal: 10 }, () => t);
  let n = 0;
  for (let i = 0; i < 50; i++) if (total.admit(`198.18.1.${i}`)) n++;
  check('P4: a relay-wide cap bounds open sockets from many addresses', n, 10);
  check('P4b: unknown addresses count toward the relay-wide cap', total.admit(undefined), false);
  total.release('198.18.1.0');
  check('P4c: a closed socket frees a relay-wide slot', total.admit('198.18.1.0'), true);
  t += 1;
}

// Upgrade Origin allowlist (polish loop 49): a third-party page cannot drive visitors' browsers at the relay.
{
  const prod = { ALLOWED_ORIGINS: 'https://play.example.com, https://frontline-*-team.vercel.app/' };
  check('O1: a listed origin is admitted', isAllowedOrigin('https://play.example.com', prod), true);
  check('O2: another site is refused', isAllowedOrigin('https://evil.example.net', prod), false);
  check('O2b: a lookalike suffix is refused', isAllowedOrigin('https://play.example.com.evil.net', prod), false);
  check('O2c: http instead of https is refused', isAllowedOrigin('http://play.example.com', prod), false);
  check('O3: a preview origin matches the * label', isAllowedOrigin('https://frontline-git-fix-team.vercel.app', prod), true);
  check('O3b: * never crosses a dot', isAllowedOrigin('https://frontline-x.evil.com-team.vercel.app', prod), false);
  check('O3c: another vercel.app project is refused', isAllowedOrigin('https://attacker.vercel.app', prod), false);
  check('O4: a missing Origin is refused in production', isAllowedOrigin(undefined, prod), false);
  check('O4b: ALLOW_NO_ORIGIN=1 admits a missing Origin', isAllowedOrigin(undefined, { ...prod, ALLOW_NO_ORIGIN: '1' }), true);
  check("O4c: an opaque 'null' origin is refused even with ALLOW_NO_ORIGIN", isAllowedOrigin('null', { ...prod, ALLOW_NO_ORIGIN: '1' }), false);
  check('O5: dev (unset): localhost on any port', isAllowedOrigin('http://localhost:3600', {}), true);
  check('O5b: dev (unset): 127.0.0.1:3000', isAllowedOrigin('http://127.0.0.1:3000', {}), true);
  check('O5c: dev (unset): another site is refused', isAllowedOrigin('https://evil.example.net', {}), false);
  check('O5d: dev (unset): a missing Origin (CLI) is admitted', isAllowedOrigin(undefined, {}), true);
  check('O6: the header is read trimmed, lower-cased, last of repeats', originOf({ origin: ['https://a.example', ' HTTPS://Play.Example.com '] }), 'https://play.example.com');
  check('O6b: a blank header counts as missing', originOf({ origin: ' ' }), undefined);
}

console.log(`address checks: ${passed} passed, ${failures} failed`);
if (failures > 0) process.exit(1);
