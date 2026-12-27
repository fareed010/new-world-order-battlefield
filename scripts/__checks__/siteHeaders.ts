/** What the site answers with, so that a change of next.config.ts or a new folder of files cannot drop it unseen. `npm run test:live` asks the real site. */
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import config from '../../next.config';
import { SAFE_HEADERS } from '../siteHeaders';

async function main() {
  const rules = (await config.headers?.()) ?? [];
  const everywhere = new Map(rules.filter((r) => r.source === '/:path*').flatMap((r) => r.headers.map((h) => [h.key.toLowerCase(), h.value] as const)));
  for (const [key, part] of SAFE_HEADERS) assert.ok(everywhere.get(key)?.includes(part), `next.config.ts: every page must answer with ${key}: ${part}`);
  const folders = readdirSync('public', { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name);
  for (const folder of folders) {
    const kept = rules.some((r) => r.source === `/${folder}/:file*` && r.headers.some((h) => h.key === 'Cache-Control' && /max-age=[1-9]/.test(h.value)));
    assert.ok(kept, `next.config.ts: public/${folder} has no Cache-Control, so every visit asks for each of its files again`);
  }
  console.log(`site headers: ok, ${SAFE_HEADERS.length} on every page, ${folders.length} folders kept by the browser`);
}
void main();
