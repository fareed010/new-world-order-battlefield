/**
 * Compiles the check programs once for check:all, instead of once per process: tsx wraps every inner function to keep
 * its name and reads every export through a getter, which cost the long checks up to half of their time.
 * The sources stay where they are for a check that reads files next to itself (`__dirname`, `import.meta.url`).
 */
import { readFileSync, rmSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { build, type Plugin } from 'esbuild';

const HERE = '__checkFileUrl';

const ownPlace: Plugin = {
  name: 'own-place',
  setup(b) {
    // Node's own loader wants the file name.
    b.onResolve({ filter: /^next\/[\w-]+$/ }, ({ path: id }) => ({ path: `${id}.js`, external: true }));
    b.onLoad({ filter: /\.[cm]?tsx?$/ }, ({ path: file }) => {
      const source = readFileSync(file, 'utf8');
      const place = `const __dirname = ${JSON.stringify(path.dirname(file))}, ${HERE} = ${JSON.stringify(pathToFileURL(file).href)};`;
      return { contents: /__dirname|import\.meta/.test(source) ? `${place}${source}` : source, loader: file.endsWith('x') ? 'tsx' : 'ts' };
    });
  },
};

export interface CheckBundle {
  /** The compiled program of a source file, for `node`. */
  program(file: string): string;
  dispose(): void;
}

export async function bundleChecks(root: string, files: readonly string[]): Promise<CheckBundle> {
  // Under node_modules, so that packages left out of the bundle resolve. One place, which the caller's lock guards: what a
  // killed run left goes with the next one.
  const dir = path.join(root, 'node_modules', '.check-programs');
  const dispose = () => rmSync(dir, { recursive: true, force: true });
  dispose();
  const programs = new Map(files.map((f, i) => [f, `check${i}`]));
  try {
    await build({
      absWorkingDir: root,
      entryPoints: Object.fromEntries([...programs].map(([f, out]) => [out, path.join(root, f)])),
      outdir: dir,
      outExtension: { '.js': '.mjs' },
      bundle: true,
      splitting: true,
      format: 'esm',
      platform: 'node',
      target: 'node22',
      sourcemap: true,
      define: { 'import.meta.url': HERE },
      external: ['ws', 'typescript', 'eslint', 'playwright-core', 'esbuild', 'react', 'react-dom'],
      loader: { '.jpg': 'empty', '.png': 'empty', '.webp': 'empty' },
      plugins: [ownPlace],
      logLevel: 'warning',
    });
  } catch (e) {
    dispose();
    throw e;
  }
  return { program: (f) => path.join(dir, `${programs.get(f)}.mjs`), dispose };
}
