'use client';

import Link from 'next/link';
import Button from '../ui/Button';
import Panel from '../ui/Panel';

/** The relay could not be reached (or the link closed outside a room). */
export default function RelayDownScreen({ onRetry, retrying, onOffline }: { onRetry: () => void; retrying: boolean; onOffline?: () => void }) {
  return (
    <div className="flex flex-1 items-center justify-center py-12">
      <Panel className="w-full max-w-[480px]" as="section" labelledBy="relay-down-title">
        <h1 id="relay-down-title" className="text-xl font-semibold text-[var(--text-strong)] sm:text-2xl">
          <span aria-hidden className="mr-2 text-[var(--err)]">
            ⊘
          </span>
          Command network unreachable
        </h1>
        <p className="text-sm text-[var(--text-muted)]">The match server is not responding. Your call sign is saved.</p>
        <div className="flex flex-wrap gap-2">
          {onOffline && (
            <Button variant="primary" onClick={onOffline}>
              PLAY vs AI (offline)
            </Button>
          )}
          <Button variant={onOffline ? 'outline' : 'primary'} onClick={onRetry} busy={retrying} busyText="Retrying…">
            Retry
          </Button>
          {!onOffline && <Link
            href="/skirmish"
            className="flex min-h-[44px] items-center rounded-sm border border-[var(--line-strong)] bg-[var(--panel-raised)] px-4 text-sm text-[var(--text-strong)] hover:border-[var(--accent)]"
          >
            Skirmish vs AI
          </Link>}
        </div>
      </Panel>
    </div>
  );
}
