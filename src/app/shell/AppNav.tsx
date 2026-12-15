'use client';

import Link from 'next/link';
import { useEffect } from 'react';
import { usePathname } from 'next/navigation';
import AudioSettingsButton from '@/app/audio/AudioSettingsButton';
import Insignia from '@/app/identity/Insignia';
import { useProfile } from '@/app/identity/useProfile';
import { NAV_ITEMS } from './navItems';
import NavLink from './NavLink';
import UplinkPill from './UplinkPill';
import IdentityChip from './IdentityChip';
import NavPlayButton from './NavPlayButton';

function Wordmark({ collapse = false }: { collapse?: boolean }) {
  return (
    <Link
      href="/"
      aria-label="Frontline Command"
      className="flex min-h-[44px] items-center gap-2 whitespace-nowrap font-mono text-[12px] font-bold tracking-[0.04em] text-[var(--text-strong)] min-[400px]:text-[13px] min-[400px]:tracking-[0.2em]"
    >
      <span aria-hidden className="inline-block h-2.5 w-2.5 rotate-45 border border-[var(--cta)]" />
      {/* Desktop below lg: the bar is too narrow for the full wordmark next to the tabs. */}
      <span aria-hidden className={collapse ? 'hidden lg:inline' : undefined}>
        FRONTLINE COMMAND
      </span>
      {collapse && (
        <span aria-hidden className="lg:hidden">
          FC
        </span>
      )}
    </Link>
  );
}

/**
 * Hub navigation (docs/player-flows.md section 8). Desktop (>= md): a sticky 56 px bar with the
 * wordmark, the five tabs, PLAY, uplink, identity and audio. Phone: a 48 px strip (wordmark, uplink
 * dot, audio, insignia -> /profile); the tabs live in the bottom TabBar.
 *
 * Every header item stays on one line; the right cluster sheds text as the bar narrows so it never
 * runs into the tabs: the call sign shows from 2xl, the uplink word / latency from xl, the "Sound
 * off" label from xl on every page ("Sound on" only on pages without the nav PLAY button: Home,
 * Play), and below lg the wordmark shortens and the tabs give up their centring.
 */
export default function AppNav() {
  const pathname = usePathname() ?? '/';
  const profile = useProfile();
  // Settings > Reduced motion (System / On / Off) as a root attribute briefing.css reads.
  const motion = profile.prefs.reducedMotion;
  // Home and Play have the hero PLAY instead of the nav one: the right cluster has room for a label.
  const roomy = pathname === '/' || pathname === '/play';
  useEffect(() => {
    if (motion === 'system') delete document.documentElement.dataset.motion;
    else document.documentElement.dataset.motion = motion === 'on' ? 'reduce' : 'full';
  }, [motion]);
  return (
    <header className="sticky top-0 z-40 border-b border-[var(--line)] bg-[var(--panel-solid)]">
      {/* Three columns (1fr auto 1fr): the tabs stay centred on the page whatever the side clusters
          hold (PLAY only on some pages, call sign and ping arriving after load), so they never jump. */}
      <div className="mx-auto hidden h-14 w-full max-w-[1360px] grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-4 px-6 md:grid lg:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)]">
        <div className="justify-self-start">
          <Wordmark collapse />
        </div>
        <nav aria-label="Primary" className="flex items-center justify-center">
          {NAV_ITEMS.map((item) => (
            <NavLink key={item.href} item={item} active={item.match(pathname)} />
          ))}
        </nav>
        <div className="flex shrink-0 flex-nowrap items-center gap-2 justify-self-end xl:gap-3">
          <NavPlayButton />
          <UplinkPill labelFrom="xl" />
          <IdentityChip />
          {/* "Sound off" shows from xl on every page (playtest 7: Matches / Profile / Settings had a bare
              speaker while Home said SOUND OFF, and sound starts muted); "Sound on" only where roomy. */}
          <AudioSettingsButton labelClassName={roomy ? 'hidden xl:inline' : 'hidden'} mutedLabelClassName="hidden xl:inline" />
        </div>
      </div>
      {/* Tight gaps: the strip must fit at 375 px with OFFLINE and SOUND OFF both spelled out (playtest 6). */}
      <div className="flex h-12 items-center gap-1 px-2.5 md:hidden">
        <Wordmark />
        <span className="flex-1" />
        <UplinkPill dotOnly />
        {/* Sound starts off: say so on phones too ("Sound off", from 375px); the unmuted state stays icon-only. */}
        <AudioSettingsButton mutedLabelClassName="hidden text-[10px] tracking-[0.06em] min-[375px]:inline" />
        <Link href="/profile" className="flex h-11 w-11 shrink-0 items-center justify-center" aria-label="Your profile">
          <Insignia callSign={profile.callSign} emblem={profile.emblem} size={24} />
        </Link>
      </div>
    </header>
  );
}
