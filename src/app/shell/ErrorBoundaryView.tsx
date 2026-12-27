'use client';

import { useEffect } from 'react';
import { ErrorCard, HqLink, errorBtn, isChunkError } from './ErrorCard';

/** Body of the error boundaries (root and hub): Try again, Reload, Main menu. */
export default function ErrorBoundaryView({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);
  const chunk = isChunkError(error);
  return (
    <ErrorCard
      kicker="Signal lost"
      title="Something went wrong"
      tone="err"
      actions={
        <>
          {/* A missing chunk stays missing on a re-render: Try again would only show this card again. */}
          {chunk ? (
            <button type="button" onClick={() => window.location.reload()} className={errorBtn.primary}>
              Reload
            </button>
          ) : (
            <>
              <button type="button" onClick={() => retry()} className={errorBtn.primary}>
                Try again
              </button>
              <button type="button" onClick={() => window.location.reload()} className={errorBtn.outline}>
                Reload
              </button>
            </>
          )}
          <HqLink />
        </>
      }
    >
      <p>
        {chunk
          ? 'A new version of the game was deployed while this page was open. Reload to pick it up.'
          : 'This screen hit an unexpected error. Try again, reload the page, or go back to the main menu.'}
      </p>
    </ErrorCard>
  );
}
