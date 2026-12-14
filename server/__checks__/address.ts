/**
 * KICK address trust checks (docs/player-flows.md 4.2, cases K1-K6; K7, the end-to-end KICK case,
 * lives in relay.ts). Part of `npm run test:relay`.
 */
import { clientAddress, type AddressRequest } from '../address';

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

console.log(`address checks: ${passed} passed, ${failures} failed`);
if (failures > 0) process.exit(1);
