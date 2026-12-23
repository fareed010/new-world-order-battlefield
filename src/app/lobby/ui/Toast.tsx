'use client';

import { useEffect, useState } from 'react';
import { dismissToast, type ToastMsg } from '@/app/toasts/toastStore';

const TONE: Record<ToastMsg['tone'], { line: string; text: string; tag: string }> = {
  error: { line: 'border-l-[var(--err)]', text: 'text-[var(--err)]', tag: 'Alert' },
  warning: { line: 'border-l-[var(--warn)]', text: 'text-[var(--warn)]', tag: 'Caution' },
  info: { line: 'border-l-[var(--info)]', text: 'text-[var(--info)]', tag: 'Notice' },
  ok: { line: 'border-l-[var(--ok)]', text: 'text-[var(--ok)]', tag: 'Confirmed' },
};

/** One toast: a squared signal slip with a coloured left rule, stencil tag, title, body and actions. */
export default function Toast({ toast }: { toast: ToastMsg }) {
  const tone = TONE[toast.tone];
  return (
    <div
      role={toast.tone === 'error' ? 'alert' : 'status'}
      className={`bf-fade pointer-events-auto flex w-full items-start gap-3 rounded-sm border border-[var(--line-strong)] border-l-2 bg-[var(--panel-solid)] px-3 py-2.5 shadow-md shadow-black/40 ${tone.line}`}
    >
      <div className="min-w-0 flex-1 text-sm">
        <p className={toast.tone === 'ok' || toast.tone === 'info' ? 'sr-only' : `text-[12px] font-semibold ${tone.text}`}>{tone.tag}</p>
        <p className="font-semibold text-[var(--text-strong)]">{toast.title}</p>
        {(toast.body || toast.endsAt) && (
          <p className="text-[13px] text-[var(--text)]">
            {toast.body}
            {toast.endsAt !== undefined && <Countdown endsAt={toast.endsAt} />}
          </p>
        )}
        {toast.actions && toast.actions.length > 0 && (
          <div className="mt-2 flex flex-wrap gap-2">
            {toast.actions.map((a, i) => (
              <button
                key={a.label}
                type="button"
                onClick={() => {
                  dismissToast(toast.id);
                  a.onClick();
                }}
                className={`min-h-[36px] rounded-sm border px-3 text-[13px] font-semibold ${
                  i === 0 ? 'border-[var(--accent)] text-[var(--accent)] hover:bg-[color-mix(in_srgb,var(--accent)_8%,transparent)]' : 'border-[var(--line-strong)] text-[var(--text-muted)] hover:text-[var(--text-strong)]'
                }`}
              >
                {a.label}
              </button>
            ))}
          </div>
        )}
      </div>
      <button
        type="button"
        onClick={() => dismissToast(toast.id)}
        className="-mr-2 -mt-2 flex h-11 w-11 shrink-0 items-center justify-center rounded-sm text-[var(--text-muted)] hover:text-[var(--text-strong)]"
      >
        <svg viewBox="0 0 16 16" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="square" aria-hidden>
          <path d="M3 3l10 10M13 3 3 13" />
        </svg>
        <span className="sr-only">Dismiss message</span>
      </button>
    </div>
  );
}

/** Live seconds left until `endsAt` (an offer's deadline), ticking once a second. */
function Countdown({ endsAt }: { endsAt: number }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const s = Math.max(0, Math.ceil((endsAt - now) / 1000));
  return <span className="ml-1 font-mono text-[12px] text-[var(--info)]">{s}s left</span>;
}
