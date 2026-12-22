'use client';

import { useSyncExternalStore } from 'react';
import { useReducedMotion } from '@/app/shell/useReducedMotion';
import { turnSoundOn } from '@/app/audio/settings';
import { showToast } from '@/app/toasts/toastStore';
import { useAudioSettings } from '@/app/audio/useAudioSettings';
import Glyph from '@/app/components/icons/Glyph';
import { Globe } from './Globe';
import { useFeed } from './HomeLive';
import { useNationChoice } from './useNationChoice';

const noop = () => () => {};

/** The globe: click a nation to select it. Live figures sit in its corner only while there are any. */
export default function GlobePicker({ className = '' }: { className?: string }) {
  const { battles, stats, status } = useFeed();
  const still = useReducedMotion();
  const [nation, choose] = useNationChoice();
  const master = useAudioSettings().master;
  // The saved setting is known only in the browser: the served page does not guess 'off'.
  const hydrated = useSyncExternalStore(noop, () => true, () => false);
  const silent = hydrated && (master.muted || master.volume === 0);
  const fighting = stats?.battlesInProgress ?? 0;
  const online = stats?.commandersOnline ?? 0;
  const figures = status !== 'live' ? [] : [fighting > 0 && `${fighting} ${fighting === 1 ? 'battle' : 'battles'} live`, online > 0 && `${online} online`].filter(Boolean);
  return (
    <div className={`relative ${className}`}>
      <div className="absolute inset-0 flex items-center justify-center [container-type:size]">
        <Globe battles={battles} selected={nation} onSelect={choose} reduceMotion={still} />
      </div>
      <div className="pointer-events-none absolute inset-x-0 top-0 flex items-start justify-between gap-3">
        <p className="text-[13px] text-[var(--text-muted)]">{figures.join(', ')}</p>
        {/* Sound starts off (a release rule). Laid over the globe's corner: nothing moves when it goes. */}
        {silent && (
          <button
            type="button"
            onClick={() => {
              turnSoundOn();
              showToast({ title: 'Sound on', body: 'The speaker button at the top has volume and mute.', tone: 'info', key: 'sound-toggle', durationMs: 2500 });
            }}
            className="pointer-events-auto flex min-h-11 shrink-0 items-center gap-2 rounded-sm border border-[var(--line-strong)] bg-[var(--panel)] px-3 text-[13px] font-semibold text-[var(--text)] hover:border-[var(--accent)] hover:text-[var(--text-strong)]"
          >
            <Glyph id="sound" className="h-4 w-4" />
            Turn on sound
          </button>
        )}
      </div>
    </div>
  );
}
