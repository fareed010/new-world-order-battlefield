/**
 * Boundaries of the 3D battlefield, run by test:relay: a render module imports three, its own folder, the
 * shared files beside the modules, and `@/engine`, `@/config` and `@/shared`. Never another module, and never
 * the game's own code. Types may come from anywhere.
 */

import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const MODULES = ['terrain', 'structures', 'units', 'camera', 'sky', 'globe', 'fx'];
const IMPORT = /^\s*(?:import|export)\s+(?!type\b)(?:[^'"]*?\sfrom\s+)?['"]([^'"]+)['"]/gm;

/** What is wrong with a value import, or null. */
export function wrongImport(module: string, file: string, spec: string): string | null {
  if (!spec.startsWith('.')) return /^(three($|\/)|@\/(engine|config|shared)($|\/))/.test(spec) ? null : `imports ${spec}`;
  const [top, ...rest] = relative(ROOT, resolve(dirname(file), spec)).split('/');
  if (top === module || (rest.length === 0 && !MODULES.includes(top) && top !== '..')) return null;
  return MODULES.includes(top) ? `imports the ${top} module: use ModuleContext.modules` : `imports the game's own code (${spec}): share it through a file in game3d/ as commandCamera.ts does`;
}

const wrong: string[] = [];
const walk = (module: string, dir: string): void => {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, e.name);
    if (e.isDirectory()) {
      if (e.name !== '__checks__') walk(module, path);
    } else if (/\.tsx?$/.test(e.name))
      for (const m of readFileSync(path, 'utf8').matchAll(IMPORT)) {
        const why = wrongImport(module, path, m[1]);
        if (why) wrong.push(`${relative(ROOT, path)} ${why}`);
      }
  }
};
for (const m of MODULES) if (existsSync(join(ROOT, m))) walk(m, join(ROOT, m));

const camera = join(ROOT, 'camera/index.ts');
if (!wrongImport('camera', camera, '../../game/iso') || !wrongImport('camera', camera, '../terrain') || wrongImport('camera', camera, './boom')) wrong.push('the check no longer catches a wrong import');

if (wrong.length) {
  for (const w of wrong) console.error(`FAIL: ${w}`);
  process.exit(1);
}
console.log('imports check passed (every render module keeps to its own folder)');
