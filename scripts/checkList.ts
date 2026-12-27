/**
 * Which check programs there are. Nobody keeps a list: every file in a `__checks__` folder runs in `npm run check:all` and
 * `npm run test:relay`, except one that another check imports (a helper, or a part of a larger check) and one that has an
 * npm script of its own (the long measurements, and `determinism.ts`, which check:all splits into parts).
 */
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';

/** A check that reads the documents and lives outside a `__checks__` folder, as it has a script of its own too. */
const DOCS = 'scripts/checkDocs.ts';

export function checkFiles(root: string): string[] {
  const read = (file: string) => readFileSync(path.join(root, file), 'utf8');
  const files = ['src', 'server', 'scripts']
    .flatMap((dir) => readdirSync(path.join(root, dir), { recursive: true, encoding: 'utf8' }).map((f) => `${dir}/${f.split(path.sep).join('/')}`))
    .filter((f) => /\/__checks__\/.*\.tsx?$/.test(f))
    .sort();
  const commands = Object.values((JSON.parse(read('package.json')) as { scripts: Record<string, string> }).scripts);
  const used = new Set<string>();
  for (const file of files) {
    for (const [, from] of read(file).matchAll(/(?:from|import)\s*\(?\s*['"]([^'"]+)['"]/g)) {
      const target = from.startsWith('@/') ? `src/${from.slice(2)}` : from.startsWith('.') ? path.posix.join(path.posix.dirname(file), from) : null;
      if (target !== null) for (const end of ['', '.ts', '.tsx']) used.add(target + end);
    }
  }
  return [...files.filter((f) => !used.has(f) && !commands.some((c) => c.includes(f))), DOCS];
}
