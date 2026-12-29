/**
 * `LayoutProps`, `PageProps` and the types of imported pictures come from files that Next.js generates and git ignores: a fresh
 * clone or worktree has none. By itself (`tsx scripts/routeTypes.ts`) it makes them for `npm run typecheck`.
 */
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export function ensureRouteTypes(root: string): void {
  if (existsSync(path.join(root, 'next-env.d.ts')) && existsSync(path.join(root, '.next/types/routes.d.ts'))) return;
  execFileSync(path.join(root, 'node_modules', '.bin', 'next'), ['typegen'], { cwd: root, stdio: 'ignore' });
}
if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) ensureRouteTypes(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'));
