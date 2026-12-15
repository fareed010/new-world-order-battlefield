/**
 * A stale or unreachable code chunk (a redeploy while the page was open, or a flaky network), as
 * opposed to a render error. Pure: shared by the error boundaries and global-error.
 *
 * Webpack throws `ChunkLoadError: Loading chunk N failed`, Turbopack `ChunkLoadError: Failed to load
 * chunk /_next/static/chunks/…` (playtest 5: not matched before, so the wrong copy showed), and a
 * failed dynamic import surfaces as a TypeError from the browser.
 */
export function isChunkError(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  if (error.name === 'ChunkLoadError') return true;
  return /loading (css )?chunk|failed to load chunk|dynamically imported module|importing a module script failed|error loading dynamically/i.test(error.message);
}
