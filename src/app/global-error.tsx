'use client';

import { isChunkError } from './shell/chunkError';

/**
 * Last-resort boundary for a failure in the root layout itself. It replaces the whole document, so
 * it carries its own <html>/<body> and inline styles (global CSS is not guaranteed to be loaded).
 * A chunk that failed to load during client navigation also lands here (the router's own chunk, so
 * the hub boundary never sees it; playtest 5): then the copy says so and the primary button does a
 * full reload, since re-rendering cannot fetch the missing chunk.
 */
export default function GlobalError({ error, retry }: { error: unknown; retry: () => void }) {
  const chunk = isChunkError(error);
  const button: React.CSSProperties = {
    margin: '0 4px',
    padding: '8px 16px',
    border: '1px solid #64748b',
    background: '#1e293b',
    color: '#f1f5f9',
    font: '600 12px ui-monospace, monospace',
    letterSpacing: '0.1em',
    textTransform: 'uppercase',
    cursor: 'pointer',
    textDecoration: 'none',
  };
  return (
    <html lang="en">
      <body style={{ margin: 0, minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#0a0f14', color: '#cbd5e1', fontFamily: 'system-ui, sans-serif' }}>
        <title>Something went wrong · Frontline Command</title>
        <div role="alert" style={{ maxWidth: 480, padding: 32, textAlign: 'center', border: '1px solid rgba(244,63,94,0.5)', background: '#0d131a' }}>
          <h1 style={{ font: '700 22px ui-monospace, monospace', letterSpacing: '0.2em', textTransform: 'uppercase', color: '#fda4af' }}>Something went wrong</h1>
          <p style={{ fontSize: 14 }}>
            {chunk
              ? 'A new version of the game was deployed, or the connection dropped while loading this screen. Reload to pick it up.'
              : 'This screen could not load. Try again, reload the page, or head back to HQ.'}
          </p>
          <div style={{ marginTop: 24 }}>
            {!chunk && (
              <button type="button" style={button} onClick={() => retry()}>
                Try again
              </button>
            )}
            <button type="button" style={button} onClick={() => window.location.reload()}>
              Reload
            </button>
            {/* A full page load on purpose: the client router may be what failed. */}
            {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
            <a href="/" style={button}>
              Back to HQ
            </a>
          </div>
        </div>
      </body>
    </html>
  );
}
