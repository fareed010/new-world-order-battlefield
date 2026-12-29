'use client';

import type { ErrorCode, RemovedBy } from '@/shared/types';
import { ERROR_COPY, WAIT_OVER } from '../errors';
import { ErrorCard, HqLink, errorBtn } from '@/app/shell/ErrorCard';

/** Terminal states: KICKED, VERSION_MISMATCH / PROTOCOL_MISMATCH, REJOIN_FAILED. */
export default function RemovedScreen({ code, by, onBack }: { code: ErrorCode; by?: RemovedBy; onBack: () => void }) {
  const copy = by === 'wait' ? WAIT_OVER : ERROR_COPY[code];
  const update = code === 'VERSION_MISMATCH' || code === 'PROTOCOL_MISMATCH';
  return (
    <ErrorCard
      kicker={update ? 'New version' : 'Out of the room'}
      title={copy.title}
      tone="err"
      actions={
        update ? (
          <>
            <button type="button" onClick={() => window.location.reload()} className={errorBtn.primary}>
              Reload
            </button>
            <HqLink />
          </>
        ) : (
          <button type="button" onClick={onBack} className={errorBtn.primary}>
            Multiplayer
          </button>
        )
      }
    >
      <p>{copy.body}</p>
    </ErrorCard>
  );
}
