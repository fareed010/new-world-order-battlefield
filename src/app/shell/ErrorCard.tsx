import Link from 'next/link';
import type { ReactNode } from 'react';

/**
 * Error / 404 card in the hub's briefing look (needs a `.briefing` ancestor for its tokens). Shared by
 * the hub error boundary (inside the nav and TabBar), the root error boundary and the 404 page.
 */
export function ErrorCard({
  kicker,
  title,
  tone,
  children,
  actions,
}: {
  kicker: string;
  title: string;
  tone: 'err' | 'warn';
  children: ReactNode;
  actions: ReactNode;
}) {
  return (
    <div role={tone === 'err' ? 'alert' : undefined} className="flex flex-1 items-center justify-center p-6">
      <section className="bf-ticks w-[min(32rem,100%)] rounded-sm border border-[var(--line)] bg-[var(--panel)] p-8 text-center text-sm text-[var(--text)] shadow-2xl">
        <div className={`font-mono text-[10px] uppercase tracking-[0.35em] ${tone === 'err' ? 'text-[var(--err)]' : 'text-[var(--warn)]'}`}>
          {kicker}
        </div>
        <h1 className="mt-2 font-mono text-2xl font-bold uppercase tracking-[0.25em] text-[var(--text-strong)]">{title}</h1>
        <div className="mt-4 text-[var(--text-muted)]">{children}</div>
        <div className="mt-6 flex flex-wrap justify-center gap-2">{actions}</div>
      </section>
    </div>
  );
}

const BTN = 'flex min-h-[44px] items-center rounded-sm px-4 font-mono text-xs font-semibold uppercase tracking-widest';
export const errorBtn = {
  primary: `${BTN} bg-[var(--cta)] text-[var(--on-cta)] hover:bg-[var(--cta-hover)]`,
  outline: `${BTN} border border-[var(--line-strong)] bg-[var(--panel-raised)] text-[var(--text-strong)] hover:border-[var(--accent)]`,
};

export function HqLink({ primary = false }: { primary?: boolean }) {
  return (
    <Link href="/" className={primary ? errorBtn.primary : errorBtn.outline}>
      Back to HQ
    </Link>
  );
}

/** A render error, or a stale code chunk after a redeploy (Reload fetches fresh chunks). */
export function isChunkError(error: unknown): boolean {
  return error instanceof Error && (error.name === 'ChunkLoadError' || /loading chunk/i.test(error.message));
}
