/** No check is forgotten: a new file in a `__checks__` folder runs, a helper and a long measurement do not run by themselves. */
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { checkFiles } from '../checkList';

const root = mkdtempSync(path.join(os.tmpdir(), 'check-list-'));
try {
  const put = (file: string, text: string) => {
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    writeFileSync(path.join(root, file), text);
  };
  put('package.json', JSON.stringify({ scripts: { 'check:all': 'tsx scripts/checkAll.ts', balance: 'tsx src/engine/__checks__/balance.ts' } }));
  put('server/__checks__/relay.ts', "import { World } from './world';\nimport '@/lib/__checks__/shared';\n");
  put('server/__checks__/world.ts', '');
  put('src/lib/__checks__/shared.ts', '');
  put('scripts/checkAll.ts', '');
  put('src/engine/__checks__/balance.ts', '');
  put('src/app/play/[matchId]/game/__checks__/nobodyListedMe.ts', '');
  assert.deepEqual(checkFiles(root), ['server/__checks__/relay.ts', 'src/app/play/[matchId]/game/__checks__/nobodyListedMe.ts', 'scripts/checkDocs.ts']);
} finally {
  rmSync(root, { recursive: true, force: true });
}
console.log('check list: ok');
