'use client';

import Link from 'next/link';
import type { ErrorCode } from '@/shared/types';
import { ERROR_COPY } from '../errors';
import Button from '../ui/Button';
import Panel from '../ui/Panel';

/** Terminal states: KICKED, VERSION_MISMATCH / PROTOCOL_MISMATCH, REJOIN_FAILED. */
export default function RemovedScreen({ code, onBack }: { code: ErrorCode; onBack: () => void }) {
  const copy = ERROR_COPY[code];
  const update = code === 'VERSION_MISMATCH' || code === 'PROTOCOL_MISMATCH';
  return (
    <div className="flex flex-1 items-center justify-center py-12">
      <Panel className="w-full max-w-[480px]" labelledBy="removed-title">
        <h1 id="removed-title" role="alert" className="text-xl font-semibold text-[var(--text-strong)] sm:text-2xl">
          <span aria-hidden className="mr-2 text-[var(--err)]">
            ⊘
          </span>
          {copy.title}
        </h1>
        <p className="text-sm text-[var(--text-muted)]">{copy.body}</p>
        <div className="flex flex-wrap gap-2">
          {update ? (
            <>
              <Button variant="primary" onClick={() => window.location.reload()}>
                Reload
              </Button>
              <Link
                href="/"
                className="flex min-h-[44px] items-center rounded-sm border border-[var(--line-strong)] bg-[var(--panel-raised)] px-4 text-sm text-[var(--text-strong)]"
              >
                Home
              </Link>
            </>
          ) : (
            <Button variant="primary" onClick={onBack}>
              Back to lobby
            </Button>
          )}
        </div>
      </Panel>
    </div>
  );
}
