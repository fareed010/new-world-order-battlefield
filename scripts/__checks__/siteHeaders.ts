/** What every page of the site answers with, so that a change of next.config.ts cannot drop it unseen. `npm run test:live` asks the real site. */
import assert from 'node:assert/strict';
import config from '../../next.config';
import { SAFE_HEADERS } from '../siteHeaders';

async function main() {
  const rules = (await config.headers?.()) ?? [];
  const everywhere = new Map(rules.filter((r) => r.source === '/:path*').flatMap((r) => r.headers.map((h) => [h.key.toLowerCase(), h.value] as const)));
  for (const [key, part] of SAFE_HEADERS) assert.ok(everywhere.get(key)?.includes(part), `next.config.ts: every page must answer with ${key}: ${part}`);
  console.log(`site headers: ok, ${SAFE_HEADERS.length} on every page`);
}
void main();
