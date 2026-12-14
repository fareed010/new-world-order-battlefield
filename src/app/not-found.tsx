import type { Metadata } from 'next';
import Link from 'next/link';

export const metadata: Metadata = { title: 'Not found' };

/** Unknown URLs (and notFound()) in the game's dark style, with a way back. */
export default function NotFound() {
  return (
    <div className="flex flex-1 items-center justify-center p-6">
      <div className="w-[min(32rem,100%)] rounded-sm border border-amber-400/50 bg-[#0d131a]/95 p-8 text-center text-sm text-slate-300 shadow-2xl">
        <div className="font-mono text-[10px] uppercase tracking-[0.35em] text-amber-300/70">Error 404</div>
        <h1 className="mt-2 font-mono text-2xl font-bold uppercase tracking-[0.3em] text-amber-300">Off the map</h1>
        <p className="mt-4">There is nothing at this address. Check the link, or pick up from HQ.</p>
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <Link
            href="/"
            className="rounded-sm border border-slate-500 bg-slate-800 px-4 py-2 font-mono text-xs uppercase tracking-widest text-slate-100 hover:bg-slate-700"
          >
            Back to HQ
          </Link>
          <Link
            href="/play"
            className="rounded-sm border border-teal-400/60 bg-teal-900/40 px-4 py-2 font-mono text-xs uppercase tracking-widest text-teal-100 hover:bg-teal-800/50"
          >
            Play
          </Link>
        </div>
      </div>
    </div>
  );
}
