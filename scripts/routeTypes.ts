/** `LayoutProps` and `PageProps` come from files that Next.js generates and git ignores: a fresh clone or worktree has none. */
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';

export function ensureRouteTypes(root: string): void {
  if (existsSync(path.join(root, 'next-env.d.ts')) && existsSync(path.join(root, '.next/types/routes.d.ts'))) return;
  execFileSync(path.join(root, 'node_modules', '.bin', 'next'), ['typegen'], { cwd: root, stdio: 'ignore' });
}
