'use client';

import { useEffect, useState } from 'react';
import { dismissToast, type ToastMsg } from '@/app/toasts/toastStore';

const TONE: Record<ToastMsg['tone'], { line: string; text: string; tag: string }> = {
  error: { line: 'border-l-[#f87171]', text: 'text-[#f87171]', tag: 'ALERT' },
  warning: { line: 'border-l-[#fbbf24]', text: 'text-[#fbbf24]', tag: 'CAUTION' },
  info: { line: 'border-l-[#7dd3fc]', text: 'text-[#7dd3fc]', tag: 'NOTICE' },
  ok: { line: 'border-l-[#2dd4bf]', text: 'text-[#2dd4bf]', tag: 'CONFIRMED' },
};

/** One toast: a squared signal slip with a coloured left rule, stencil tag, title, body and actions. */
export default function Toast({ toast }: { toast: ToastMsg }) {
  const tone = TONE[toast.tone];
  return (
    <div
      role={toast.tone === 'error' ? 'alert' : 'status'}
      className={`bf-fade pointer-events-auto flex w-full items-start gap-3 rounded-sm border border-[#2a3846] border-l-2 bg-[#0d131a] px-3 py-2.5 shadow-md shadow-black/40 ${tone.line}`}
    >
      <div className="min-w-0 flex-1 text-sm">
        <p className={`font-mono text-[10px] font-semibold uppercase tracking-[0.18em] ${tone.text}`}>{tone.tag}</p>
        <p className="font-semibold text-[#f8fafc]">{toast.title}</p>
        {(toast.body || toast.endsAt) && (
          <p className="text-[13px] text-[#cbd5e1]">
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
                className={`min-h-[36px] rounded-sm border px-3 font-mono text-[11px] font-semibold uppercase tracking-[0.14em] ${
                  i === 0 ? 'border-[#2dd4bf] text-[#2dd4bf] hover:bg-[rgba(45,212,191,0.08)]' : 'border-[#2a3846] text-[#94a3b8] hover:text-[#f8fafc]'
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
        className="-mr-2 -mt-2 flex h-11 w-11 shrink-0 items-center justify-center rounded-sm text-[#94a3b8] hover:text-[#f8fafc]"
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
  return <span className="ml-1 font-mono text-[12px] text-[#7dd3fc]">{s}s left</span>;
}
