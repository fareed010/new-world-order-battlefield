'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { ErrorCard, HqLink, errorBtn } from '@/app/shell/ErrorCard';
import { QUICK_BATTLE } from '@/config/playNames';

/** How long Retry shows "Retrying…" before the screen says the network is still unreachable. */
const RETRY_FEEDBACK_MS = 1200;

/**
 * The relay could not be reached (or the link closed outside a room). Retry always gives feedback: it
 * shows "Retrying…" for a moment, then "Still unreachable (attempt N)" if this screen is still up (a
 * successful reconnect replaces the screen). `context` names what the player was trying to do, e.g.
 * the invite code, so an invite link does not lose its meaning. Wording and buttons match the hub's
 * offline states ('Uplink offline', PLAY vs AI, Retry).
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
    <ErrorCard
      kicker="Uplink offline"
      title={context ?? "Can't reach the game server"}
      tone="warn"
      actions={
        <>
          {onOffline ? (
            <button type="button" data-sfx="deploy" onClick={onOffline} className={errorBtn.primary}>
              {QUICK_BATTLE}
            </button>
          ) : (
            <Link href="/skirmish" className={errorBtn.primary}>
              {QUICK_BATTLE}
            </Link>
          )}
          <button type="button" onClick={retry} disabled={working} aria-busy={working || undefined} className={errorBtn.outline}>
            {working ? 'Retrying…' : 'Retry'}
          </button>
          <HqLink />
        </>
      }
    >
      <p>The game server is not answering right now. A battle against the AI needs no server. Your call sign is saved.</p>
      <p role="status" aria-live="polite" className="min-h-5">
        {working ? 'Calling the game server…' : attempts > 0 ? `Still unreachable · attempt ${attempts}` : ''}
      </p>
    </ErrorCard>
  );
}
