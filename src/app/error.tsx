'use client';

import { useEffect } from 'react';
import Link from 'next/link';

/**
 * App-wide error boundary (below the root layout): a render throw anywhere in a page or the HUD, or a
 * stale code chunk after a redeploy (ChunkLoadError), lands here instead of Next's unbranded page.
 * "Reload" fetches fresh chunks, which is what recovers a ChunkLoadError.
 */
export default function ErrorPage({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);
  const chunk = error instanceof Error && (error.name === 'ChunkLoadError' || /loading chunk/i.test(error.message));
  return (
    <div role="alert" className="flex flex-1 items-center justify-center p-6">
      <div className="w-[min(32rem,100%)] rounded-sm border border-rose-500/50 bg-[#0d131a]/95 p-8 text-center text-sm text-slate-300 shadow-2xl">
        <h1 className="font-mono text-2xl font-bold uppercase tracking-[0.3em] text-rose-300">Something went wrong</h1>
        <p className="mt-4">
          {chunk
            ? 'A new version of the game was deployed while this page was open. Reload to pick it up.'
            : 'This screen hit an unexpected error. Try again, reload the page, or head back to HQ.'}
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <button
            type="button"
            onClick={() => retry()}
            className="rounded-sm border border-teal-400/60 bg-teal-900/40 px-4 py-2 font-mono text-xs uppercase tracking-widest text-teal-100 hover:bg-teal-800/50"
          >
            Try again
          </button>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="rounded-sm border border-slate-500 bg-slate-800 px-4 py-2 font-mono text-xs uppercase tracking-widest text-slate-100 hover:bg-slate-700"
          >
            Reload
          </button>
          <Link
            href="/"
            className="rounded-sm border border-slate-500 bg-slate-800 px-4 py-2 font-mono text-xs uppercase tracking-widest text-slate-100 hover:bg-slate-700"
          >
            Back to HQ
          </Link>
        </div>
      </div>
    </div>
  );
}
