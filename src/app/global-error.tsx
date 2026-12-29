'use client';

import { useEffect, useState, useSyncExternalStore } from 'react';
import { geistMono, geistSans } from './fonts';
import { getAudio } from './audio/engine';
import { handleMuteKey } from './audio/muteKeyPress';
import { getAudioSettings, getServerAudioSettings, subscribeAudioSettings, toggleMasterMute } from './audio/settings';
import { isChunkError } from './shell/chunkError';

/**
 * Last-resort boundary for a failure in the root layout itself. It replaces the whole document, so
 * it carries its own <html>/<body> and inline styles (global CSS is not guaranteed to be loaded).
 * A chunk that failed to load during client navigation also lands here (the router's own chunk, so
 * the hub boundary never sees it; playtest 5): then the copy says so and the primary button does a
 * full reload, since re-rendering cannot fetch the missing chunk.
 *
 * Playtest 8: it matches the hub's error card (briefing colours, Geist Mono, amber primary button)
 * and keeps sound under the player's control: a sound button, and M still toggles the master mute
 * (the root layout's AudioBinder is gone while this page is up).
 */
const C = {
  bg: '#07090c',
  panel: '#0d131a',
  raised: '#111a23',
  line: '#1f2a36',
  lineStrong: '#2a3846',
  text: '#e2e8f0',
  strong: '#f8fafc',
  muted: '#94a3b8',
  cta: '#f2b544',
  onCta: '#07090c',
  err: '#f87171',
};
const MONO = 'var(--font-geist-mono), ui-monospace, SFMono-Regular, Menlo, monospace';
const SANS = 'var(--font-geist-sans), system-ui, sans-serif';

const BTN: React.CSSProperties = {
  display: 'inline-flex',
  alignItems: 'center',
  minHeight: 44,
  padding: '0 16px',
  borderRadius: 2,
  font: `600 12px ${MONO}`,
  letterSpacing: '0.1em',
  textTransform: 'uppercase',
  cursor: 'pointer',
  textDecoration: 'none',
  boxSizing: 'border-box',
};
const PRIMARY: React.CSSProperties = { ...BTN, border: `1px solid ${C.cta}`, background: C.cta, color: C.onCta };
const OUTLINE: React.CSSProperties = { ...BTN, border: `1px solid ${C.lineStrong}`, background: C.raised, color: C.strong };

export default function GlobalError({ error, retry }: { error: unknown; retry: () => void }) {
  const chunk = isChunkError(error);
  const muted = useSyncExternalStore(subscribeAudioSettings, () => getAudioSettings().master.muted, () => getServerAudioSettings().master.muted);
  const [notice, setNotice] = useState('');

  useEffect(() => {
    console.error(error);
  }, [error]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      getAudio().unlock();
      const now = handleMuteKey(e);
      if (now !== null) setNotice(now ? 'Sound off (M)' : 'Sound on (M)');
    };
    const unlock = () => getAudio().unlock();
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('pointerdown', unlock, true);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('pointerdown', unlock, true);
    };
  }, []);

  return (
    <html lang="en" className={`${geistSans.variable} ${geistMono.variable}`}>
      <body
        style={{
          margin: 0,
          minHeight: '100vh',
          display: 'flex',
          flexDirection: 'column',
          // The hub's backdrop (briefing.css), so a failed navigation does not look like another site (playtest 12).
          backgroundColor: C.bg,
          backgroundImage: 'radial-gradient(ellipse 80% 60% at 70% 20%, #0e2233 0%, #07090c 70%)',
          color: C.text,
          fontFamily: SANS,
          WebkitFontSmoothing: 'antialiased',
        }}
      >
        <title>Something went wrong · New World Order Battlefield</title>
        <header style={{ borderBottom: `1px solid ${C.line}`, background: C.panel }}>
          {/* A plain bar with the way back: this page has nothing of the app to lean on. */}
          <div style={{ boxSizing: 'border-box', maxWidth: 1360, height: 56, margin: '0 auto', padding: '0 24px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
            {/* A full page load on purpose: the client router may be what failed. */}
            {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
            <a href="/" aria-label="New World Order Battlefield" style={{ display: 'flex', alignItems: 'center', gap: 8, minHeight: 44, font: `700 13px ${MONO}`, letterSpacing: '0.2em', color: C.strong, textDecoration: 'none', whiteSpace: 'nowrap' }}>
              <span aria-hidden style={{ display: 'inline-block', width: 10, height: 10, transform: 'rotate(45deg)', border: `1px solid ${C.cta}`, boxSizing: 'border-box' }} />
              <span aria-hidden>NEW WORLD ORDER BATTLEFIELD</span>
            </a>
            <button
              type="button"
              aria-label={muted ? 'Sound is off: turn sound on' : 'Sound is on: turn sound off'}
              title={muted ? 'Sound is off (M)' : 'Sound is on (M)'}
              onClick={() => {
                getAudio().unlock();
                const now = toggleMasterMute();
                setNotice(now ? 'Sound off' : 'Sound on');
              }}
              style={{ ...OUTLINE, minHeight: 36, padding: '0 10px', fontSize: 11, color: C.muted, background: 'rgba(13,19,26,0.85)', borderColor: C.line }}
            >
              {muted ? 'Sound off' : 'Sound on'}
            </button>
          </div>
        </header>
        <main style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 24 }}>
          <section role="alert" style={{ width: 'min(32rem, 100%)', boxSizing: 'border-box', padding: 32, textAlign: 'center', fontSize: 14, border: `1px solid ${C.line}`, borderRadius: 2, background: C.panel, boxShadow: '0 25px 50px -12px rgba(0,0,0,0.6)' }}>
            <div style={{ font: `500 10px ${MONO}`, letterSpacing: '0.35em', textTransform: 'uppercase', color: C.err }}>Signal lost</div>
            <h1 style={{ margin: '8px 0 0', font: `700 24px ${MONO}`, letterSpacing: '0.25em', textTransform: 'uppercase', color: C.strong }}>Something went wrong</h1>
            <p style={{ margin: '16px 0 0', color: C.muted, lineHeight: 1.5 }}>
              {chunk
                ? 'A new version of the game was deployed, or the connection dropped while loading this screen. Reload to pick it up.'
                : 'This screen could not load. Try again, reload the page, or go back to the main menu.'}
            </p>
            <div style={{ marginTop: 24, display: 'flex', flexWrap: 'wrap', justifyContent: 'center', gap: 8 }}>
              {!chunk && (
                <button type="button" style={PRIMARY} onClick={() => retry()}>
                  Try again
                </button>
              )}
              <button type="button" style={chunk ? PRIMARY : OUTLINE} onClick={() => window.location.reload()}>
                Reload
              </button>
              {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
              <a href="/" style={OUTLINE}>
                Main menu
              </a>
            </div>
          </section>
        </main>
        <div role="status" aria-live="polite" style={{ position: 'fixed', bottom: 16, left: '50%', transform: 'translateX(-50%)', font: `600 11px ${MONO}`, letterSpacing: '0.15em', textTransform: 'uppercase', color: C.strong, background: notice ? C.raised : 'transparent', border: notice ? `1px solid ${C.lineStrong}` : 'none', padding: notice ? '8px 12px' : 0 }}>
          {notice}
        </div>
      </body>
    </html>
  );
}
