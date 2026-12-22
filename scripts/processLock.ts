/**
 * Locks shared by every process on this machine (several agents run checks and screenshots at once).
 *
 * A lock is a loopback port the holder listens on, so the system frees it the moment the holder ends,
 * however it ends: there is no lock file to go stale. Waiters connect to the holder and are woken when
 * that connection closes.
 */
import net from 'node:net';

const HOST = '127.0.0.1';
const PORTS = { check: [47311], shot: [47321, 47322], devServer: [47331] } as const;
export type LockName = keyof typeof PORTS;
const GREETING_MS = 2000;
const greeting = (name: LockName) => `multiplayer-lock ${name} `;

function tryListen(name: LockName, port: number): Promise<(() => Promise<void>) | null> {
  return new Promise((resolve, reject) => {
    const waiters = new Set<net.Socket>();
    const server = net.createServer((s) => {
      waiters.add(s);
      s.on('error', () => {});
      s.on('close', () => waiters.delete(s));
      s.write(`${greeting(name)}${process.pid}\n`);
    });
    server.once('error', (e: NodeJS.ErrnoException) => (e.code === 'EADDRINUSE' ? resolve(null) : reject(e)));
    server.listen({ host: HOST, port, exclusive: true }, () =>
      resolve(
        () =>
          new Promise((done) => {
            server.close(() => done());
            for (const s of waiters) s.destroy();
          }),
      ),
    );
  });
}

/** Connect to the holder: `pid` once it has said hello, `freed` when it lets go. */
function watch(name: LockName, port: number): { pid: Promise<string>; freed: Promise<void>; stop: () => void } {
  const s = net.connect(port, HOST);
  let text = '';
  const freed = new Promise<void>((resolve) => s.once('close', () => resolve()));
  const pid = new Promise<string>((resolve, reject) => {
    const late = setTimeout(() => reject(new Error(`port ${port} is used by another program, so the "${name}" lock cannot be taken`)), GREETING_MS);
    s.on('data', (d) => {
      text += d;
      if (!text.includes('\n')) return;
      clearTimeout(late);
      if (text.startsWith(greeting(name))) resolve(text.slice(greeting(name).length).trim());
      else reject(new Error(`port ${port} is used by another program, so the "${name}" lock cannot be taken`));
    });
    s.once('close', () => {
      clearTimeout(late);
      resolve('');
    });
  });
  s.on('error', () => {});
  return { pid, freed, stop: () => s.destroy() };
}

/** Take a slot of the lock, waiting in turn for as long as it takes. Returns the release. */
export async function acquireLock(name: LockName, onWait?: (holders: string[]) => void): Promise<() => Promise<void>> {
  for (let told = false; ; ) {
    for (const port of PORTS[name]) {
      const release = await tryListen(name, port);
      if (release) return release;
    }
    const holders = PORTS[name].map((p) => watch(name, p));
    try {
      const pids = await Promise.all(holders.map((h) => h.pid));
      if (!told && pids.every((p) => p !== '')) {
        told = true;
        onWait?.(pids);
      }
      await Promise.race(holders.map((h) => h.freed));
    } finally {
      for (const h of holders) h.stop();
    }
  }
}
