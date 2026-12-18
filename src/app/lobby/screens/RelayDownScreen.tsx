'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import Panel from '../ui/Panel';
import { PLAY_VS_AI } from '@/lib/quickPlay';

// The hub's offline buttons (/matches 'Uplink offline'): uppercase mono, CTA first, outlined secondaries.
const BTN = 'flex min-h-[44px] items-center justify-center rounded-sm px-4 font-mono text-[12px] font-semibold uppercase tracking-[0.16em]';
const BTN_PRIMARY = `${BTN} bg-[var(--cta)] font-bold text-[var(--on-cta)] hover:bg-[var(--cta-hover)]`;
const BTN_SECONDARY = `${BTN} border border-[var(--line-strong)] text-[var(--text-strong)] hover:border-[var(--accent)] disabled:cursor-not-allowed disabled:opacity-55`;

/** How long Retry shows "Retrying…" before the screen says the network is still unreachable. */
const RETRY_FEEDBACK_MS = 1200;

/**
 * The relay could not be reached (or the link closed outside a room). Retry always gives feedback: it
 * shows "Retrying…" for a moment, then "Still unreachable (attempt N)" if this screen is still up (a
 * successful reconnect replaces the screen). `context` names what the player was trying to do, e.g.
 * the invite code, so an invite link does not lose its meaning. Wording and buttons match the hub's
 * offline states ('Uplink offline', PLAY vs AI, Retry); "Back to HQ" is the way out, since
 * these screens sit outside the hub navigation.
 */
export default function RelayDownScreen({
  onRetry,
  retrying = false,
  onOffline,
  context,
}: {
  onRetry: () => void;
  retrying?: boolean;
  onOffline?: () => void;
  context?: string;
}) {
  const [busy, setBusy] = useState(false);
  const [attempts, setAttempts] = useState(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);
  const retry = () => {
    if (busy) return;
    setBusy(true);
    onRetry();
    timer.current = setTimeout(() => {
      setBusy(false);
      setAttempts((n) => n + 1);
    }, RETRY_FEEDBACK_MS);
  };
  const working = busy || retrying;
  return (
    <div className="flex flex-1 items-center justify-center py-12">
      <Panel className="w-full max-w-[480px]" as="section" labelledBy="relay-down-title">
        <p className="font-mono text-[11px] font-semibold uppercase tracking-[0.2em] text-[var(--warn)]">Uplink offline</p>
        <h1 id="relay-down-title" className="text-xl font-semibold text-[var(--text-strong)] sm:text-2xl">
          {context ?? "Can't reach HQ"}
        </h1>
        <p className="text-sm text-[var(--text-muted)]">HQ is not answering right now. Your call sign is saved.</p>
        <div className="flex flex-wrap gap-2">
          {onOffline ? (
            <button type="button" onClick={onOffline} className={BTN_PRIMARY}>
              {PLAY_VS_AI}
            </button>
          ) : (
            <Link href="/skirmish" className={BTN_PRIMARY}>
              {PLAY_VS_AI}
            </Link>
          )}
          <button type="button" onClick={retry} disabled={working} aria-busy={working || undefined} className={BTN_SECONDARY}>
            {working ? 'Retrying…' : 'Retry'}
          </button>
          <Link href="/" className={BTN_SECONDARY}>
            Back to HQ
          </Link>
        </div>
        <p role="status" aria-live="polite" className="min-h-4 font-mono text-[11px] uppercase tracking-[0.12em] text-[var(--text-dim)]">
          {working ? 'Calling HQ…' : attempts > 0 ? `Still unreachable · attempt ${attempts}` : ''}
        </p>
      </Panel>
    </div>
  );
}
