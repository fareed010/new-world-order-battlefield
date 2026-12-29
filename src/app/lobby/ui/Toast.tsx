'use client';

import { useEffect, useState, type CSSProperties } from 'react';
import Glyph from '@/app/components/icons/Glyph';
import { HudButton, HudLabel, type Tone } from '@/app/play/[matchId]/hud/ui';
import '@/app/play/[matchId]/hud/hud.css';
import '@/app/play/[matchId]/hud/message.css';
import { dismissToast, holdToast, type ToastMsg } from '@/app/toasts/toastStore';

const TONE: Record<ToastMsg['tone'], { tone: Tone; edge: string; tag: string }> = {
  error: { tone: 'err', edge: 'var(--err)', tag: 'Alert' },
  warning: { tone: 'warn', edge: 'var(--warn)', tag: 'Caution' },
  info: { tone: 'dim', edge: 'var(--info)', tag: 'Notice' },
  ok: { tone: 'ok', edge: 'var(--ok)', tag: 'Confirmed' },
};

/** One pop-up message, the same on every page and in the battle: a plate with its tone at the left end, what happened in capitals, and what to do. */
export default function Toast({ toast }: { toast: ToastMsg }) {
  const { tone, edge, tag } = TONE[toast.tone];
  return (
    <div
      role={toast.tone === 'error' ? 'alert' : 'status'}
      className="hud-toast bf-fade"
      style={{ '--edge': edge } as CSSProperties}
      onPointerEnter={() => holdToast(toast.id, true)}
      onPointerLeave={(e) => holdToast(toast.id, e.currentTarget.contains(document.activeElement))}
      onFocus={() => holdToast(toast.id, true)}
      onBlur={(e) => holdToast(toast.id, e.currentTarget.contains(e.relatedTarget) || e.currentTarget.matches(':hover'))}
    >
      <div className="min-w-0 flex-1 py-2.5">
        <p className={toast.tone === 'ok' || toast.tone === 'info' ? 'sr-only' : ''}>
          <HudLabel tone={tone} className="text-[15px]">
            {tag}
          </HudLabel>
        </p>
        <p className="hud-label text-[20px]">{toast.title}</p>
        {(toast.body || toast.endsAt) && (
          <p className="mt-1 text-[14px] leading-snug text-[var(--text)]">
            {toast.body}
            {toast.endsAt !== undefined && <Countdown endsAt={toast.endsAt} />}
          </p>
        )}
        {toast.actions && toast.actions.length > 0 && (
          <div className="mt-2.5 flex flex-wrap gap-1.5">
            {toast.actions.map((a, i) => (
              <HudButton
                key={a.label}
                label={a.label}
                tone={i === 0 ? 'main' : 'plain'}
                onClick={() => {
                  dismissToast(toast.id);
                  a.onClick();
                }}
              />
            ))}
          </div>
        )}
      </div>
      <button type="button" onClick={() => dismissToast(toast.id)} className="flex h-11 w-11 shrink-0 items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-strong)]">
        <Glyph id="close" className="h-5 w-5" />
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
  return <span className="ml-1 font-semibold tabular-nums text-[var(--info)]">{s}s left</span>;
}
