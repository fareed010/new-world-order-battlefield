'use client';

import Link from 'next/link';
import { useSyncExternalStore, type ReactNode } from 'react';
import { SpeakerIcon } from '@/app/audio/AudioMixer';
import { toggleMasterMute, turnSoundOn } from '@/app/audio/settings';
import { useAudioSettings } from '@/app/audio/useAudioSettings';
import Insignia from '@/app/identity/Insignia';
import { useProfile } from '@/app/identity/useProfile';
import UplinkPill from '@/app/shell/UplinkPill';
import { career, drivenKills, driverRank } from '@/lib/career';
import type { Device } from './useSteering';

/** Upper right on every menu page: who plays, and the line to HQ. */
export function Plate() {
  const { callSign, emblem } = useProfile();
  const record = useSyncExternalStore(career.subscribe, career.get, () => career.initial);
  return (
    <div className="menu-plate">
      <SoundButton className="menu-plate-sound" />
      <Link href="/profile" className="menu-plate-me">
        <Insignia callSign={callSign} emblem={emblem} size={48} />
        <span className="menu-plate-text">
          <span className="menu-plate-name">{callSign}</span>
          <span className="menu-plate-rank">{driverRank(drivenKills(record)).name}</span>
        </span>
        <span className="sr-only">Your profile</span>
      </Link>
      <UplinkPill dotOnly />
    </div>
  );
}

function SoundButton({ className, children }: { className: string; children?: ReactNode }) {
  const { master } = useAudioSettings();
  const off = master.muted || master.volume === 0;
  return (
    <button type="button" data-sfx="none" aria-label={off ? 'Sound off: turn it on' : 'Sound on: turn it off'} onClick={() => (off ? turnSoundOn() : toggleMasterMute())} className={className}>
      {children}
      <SpeakerIcon muted={off} className="h-4 w-4" />
      <span aria-hidden>{off ? 'Sound off' : 'Sound on'}</span>
    </button>
  );
}

/** What the keys or the gamepad's buttons do here, along the bottom edge. */
export function Hints({ device, canGoBack, sound = true }: { device: Device; canGoBack: boolean; /** Off where the page has the switch elsewhere. */ sound?: boolean }) {
  const pad = device === 'pad';
  return (
    <div className="menu-hints">
      <span aria-hidden>
        <kbd>{pad ? '✚ ↕' : '↑↓'}</kbd> Select
      </span>
      {/* Only where a row or a group has something to change (menu.css). */}
      <span aria-hidden className="menu-hints-change">
        <kbd>{pad ? '✚ ↔' : '←→'}</kbd> Change
      </span>
      <span aria-hidden>
        <kbd>{pad ? 'A' : 'Enter'}</kbd> Confirm
      </span>
      {canGoBack && (
        <span aria-hidden>
          <kbd>{pad ? 'B' : 'Esc'}</kbd> Back
        </span>
      )}
      {sound && (
        <SoundButton className="menu-hints-sound">
          <kbd aria-hidden>M</kbd>
        </SoundButton>
      )}
    </div>
  );
}
