'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import Button from '../ui/Button';
import Panel from '../ui/Panel';

/** How long Retry shows "Retrying…" before the screen says the network is still unreachable. */
const RETRY_FEEDBACK_MS = 1200;

/**
 * The relay could not be reached (or the link closed outside a room). Retry always gives feedback: it
 * shows "Retrying…" for a moment, then "Still unreachable (attempt N)" if this screen is still up (a
 * successful reconnect replaces the screen). `context` names what the player was trying to do, e.g.
 * the invite code, so an invite link does not lose its meaning. "Back to HQ" is the way out, since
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
  return (
    <div className="flex flex-1 items-center justify-center py-12">
      <Panel className="w-full max-w-[480px]" as="section" labelledBy="relay-down-title">
        <h1 id="relay-down-title" className="text-xl font-semibold text-[var(--text-strong)] sm:text-2xl">
          <span aria-hidden className="mr-2 text-[var(--err)]">
            ⊘
          </span>
          {context ?? 'Command network unreachable'}
        </h1>
        <p className="text-sm text-[var(--text-muted)]">
          {context ? 'The command network is not responding. ' : 'The match server is not responding. '}Your call sign is saved.
        </p>
        <div className="flex flex-wrap gap-2">
          {onOffline && (
            <Button variant="primary" onClick={onOffline}>
              PLAY vs AI (offline)
            </Button>
          )}
          <Button variant={onOffline ? 'outline' : 'primary'} onClick={retry} busy={busy || retrying} busyText="Retrying…">
            Retry
          </Button>
          {!onOffline && (
            <Link
              href="/skirmish"
              className="flex min-h-[44px] items-center rounded-sm border border-[var(--line-strong)] bg-[var(--panel-raised)] px-4 text-sm text-[var(--text-strong)] hover:border-[var(--accent)]"
            >
              Skirmish vs AI
            </Link>
          )}
          <Link
            href="/"
            className="flex min-h-[44px] items-center px-2 font-mono text-[11px] uppercase tracking-[0.14em] text-[var(--text-muted)] hover:text-[var(--text-strong)]"
          >
            Back to HQ
          </Link>
        </div>
        <p role="status" aria-live="polite" className="min-h-4 font-mono text-[11px] uppercase tracking-[0.12em] text-[var(--text-dim)]">
          {busy || retrying ? 'Calling HQ…' : attempts > 0 ? `Still unreachable · attempt ${attempts}` : ''}
        </p>
      </Panel>
    </div>
  );
}
