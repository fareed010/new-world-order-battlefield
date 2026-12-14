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

function Wordmark() {
  return (
    <Link href="/" className="flex min-h-[44px] items-center gap-2 font-mono text-[13px] font-bold tracking-[0.2em] text-[var(--text-strong)]">
      <span aria-hidden className="inline-block h-2.5 w-2.5 rotate-45 border border-[var(--cta)]" />
      FRONTLINE COMMAND
    </Link>
  );
}

/**
 * Hub navigation (docs/player-flows.md section 8). Desktop (>= md): a sticky 56 px bar with the
 * wordmark, the five tabs, PLAY, uplink, identity and audio. Phone: a 48 px strip (wordmark, uplink
 * dot, audio, insignia -> /profile); the tabs live in the bottom TabBar.
 */
export default function AppNav() {
  const pathname = usePathname() ?? '/';
  const profile = useProfile();
  // Settings > Reduced motion (System / On / Off) as a root attribute briefing.css reads.
  const motion = profile.prefs.reducedMotion;
  useEffect(() => {
    if (motion === 'system') delete document.documentElement.dataset.motion;
    else document.documentElement.dataset.motion = motion === 'on' ? 'reduce' : 'full';
  }, [motion]);
  return (
    <header className="sticky top-0 z-40 border-b border-[var(--line)] bg-[var(--panel-solid)]">
      {/* Three columns (1fr auto 1fr): the tabs stay centred on the page whatever the side clusters
          hold (PLAY only on some pages, call sign and ping arriving after load), so they never jump. */}
      <div className="mx-auto hidden h-14 w-full max-w-[1360px] grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-4 px-6 md:grid">
        <div className="justify-self-start">
          <Wordmark />
        </div>
        <nav aria-label="Primary" className="flex items-center justify-center">
          {NAV_ITEMS.map((item) => (
            <NavLink key={item.href} item={item} active={item.match(pathname)} />
          ))}
        </nav>
        <div className="flex items-center gap-3 justify-self-end">
          <NavPlayButton />
          <UplinkPill />
          <IdentityChip />
          <AudioSettingsButton />
        </div>
      </div>
      <div className="flex h-12 items-center gap-3 px-3 md:hidden">
        <Wordmark />
        <span className="flex-1" />
        <UplinkPill dotOnly />
        <AudioSettingsButton />
        <Link href="/profile" className="flex h-11 w-11 items-center justify-center" aria-label="Your profile">
          <Insignia callSign={profile.callSign} emblem={profile.emblem} size={24} />
        </Link>
      </div>
    </header>
  );
}
