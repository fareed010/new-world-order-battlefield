/** The browser tests use the dev server of their own folder and refuse one that serves another. */
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';

async function main(): Promise<void> {
  // Somebody else's server: it answers as the game does, and no lock of this folder names its port.
  const other = http.createServer((_, res) => res.end('ok'));
  await new Promise<void>((done) => other.listen(0, () => done()));
  const { port } = other.address() as AddressInfo;
  process.env.DEV_PORT = String(port);
  const { ORIGIN, ensureServer, megabytes, servesFolder } = await import('../devServer');
  assert.equal(ORIGIN, `http://localhost:${port}`, 'DEV_PORT gives the port');
  await assert.rejects(ensureServer(), /serves another folder .*DEV_PORT=/, 'a server of another folder is refused');
  other.close();

  // The size after which a server of these scripts is replaced, as `top` prints it.
  assert.deepEqual(['14G', '926M+', '1.5G-', '512K'].map(megabytes), [14336, 926, 1536, 0.5], 'a size from top is read');
  assert.ok(Number.isNaN(megabytes('MEM')) && Number.isNaN(megabytes('')), 'what is no size never counts as too large');

  const root = mkdtempSync(path.join(os.tmpdir(), 'dev-server-'));
  try {
    assert.equal(servesFolder(root, 3417), false, 'no server was started in this folder');
    mkdirSync(path.join(root, '.next', 'dev'), { recursive: true });
    const lock = (pid: number) => writeFileSync(path.join(root, '.next', 'dev', 'lock'), JSON.stringify({ pid, port: 3417 }));
    lock(process.pid);
    assert.equal(servesFolder(root, 3417), true, 'the own server is used');
    assert.equal(servesFolder(root, 3418), false, 'the own server stands on another port');
    lock(2 ** 30);
    assert.equal(servesFolder(root, 3417), false, 'the lock of a server that was killed says nothing');
  } finally {
    rmSync(root, { recursive: true });
  }
  console.log('dev server: ok');
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
