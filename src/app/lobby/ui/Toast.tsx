'use client';

import { dismissToast, useLobbySession } from '../useLobbyActions';

/** Screen-level, non-blocking message (top centre, 6 s, dismissible). */
export default function Toast() {
  const { toast } = useLobbySession();
  if (!toast) return null;
  const tone = {
    error: 'border-[var(--err-line)] text-[var(--err)]',
    warning: 'border-[rgba(251,191,36,0.45)] text-[var(--warn)]',
    info: 'border-[rgba(125,211,252,0.45)] text-[var(--info)]',
    ok: 'border-[rgba(74,222,128,0.45)] text-[var(--ok)]',
  }[toast.tone];
  const glyph = { error: '⊘', warning: '⚠', info: 'ℹ', ok: '✓' }[toast.tone];
  return (
    <div className="pointer-events-none fixed inset-x-0 top-[60px] z-50 flex justify-center px-3">
      <div
        key={toast.id}
        role={toast.tone === 'error' ? 'alert' : 'status'}
        className={`bf-fade pointer-events-auto flex max-w-md items-start gap-3 rounded-xl border bg-[var(--panel-raised)] px-4 py-3 shadow-2xl ${tone}`}
      >
        <span aria-hidden className="mt-0.5">
          {glyph}
        </span>
        <div className="flex-1 text-sm">
          <p className="font-semibold">{toast.title}</p>
          <p className="text-[var(--text)]">{toast.body}</p>
        </div>
        <button
          type="button"
          onClick={dismissToast}
          className="-mr-2 -mt-1 flex h-11 w-11 items-center justify-center rounded-md text-[var(--text-muted)] hover:text-[var(--text-strong)]"
        >
          <span aria-hidden>✕</span>
          <span className="sr-only">Dismiss message</span>
        </button>
      </div>
    </div>
  );
}
