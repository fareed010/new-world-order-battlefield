'use client';

import Link from 'next/link';
import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import MenuMusic from '@/app/audio/MenuMusic';
import { SpeakerIcon } from '@/app/audio/AudioMixer';
import { toggleMasterMute, turnSoundOn } from '@/app/audio/settings';
import { useAudioSettings } from '@/app/audio/useAudioSettings';
import NationEmblem from '@/app/components/NationEmblem';
import { warmBattle } from '@/app/earth/warm';
import { theatreName } from '@/app/home/feedFormat';
import { useBattlePlan } from '@/app/home/useBattlePlan';
import { useCampaign } from '@/app/home/useCampaign';
import Insignia from '@/app/identity/Insignia';
import { useProfile } from '@/app/identity/useProfile';
import StorageNotice from '@/app/shell/StorageNotice';
import UplinkPill from '@/app/shell/UplinkPill';
import { CAMPAIGN } from '@/config/campaign';
import { getCountry } from '@/config/countries';
import { wonCount } from '@/lib/campaign';
import { career, drivenKills, driverRank } from '@/lib/career';
import { cancelQuickPlay, isBusy, playVsAiUrl, quickPlayStore } from '@/lib/quickPlay';
import Backdrop from './Backdrop';
import { menuSeen, type PanelId } from './boot';
import CampaignPanel from './CampaignPanel';
import { menuFont } from './font';
import { useLaunch } from './launch';
import Logo from './Logo';
import MissionCard from './MissionCard';
import MultiplayerPanel from './MultiplayerPanel';
import { BattlefieldPanel, NationPanel } from './NationPanel';
import { closePanel, openPanel, usePanel } from './panels';
import { isMenuNation } from './scene/posters';
import { useSteering } from './useSteering';

type ItemId = 'play' | 'campaign' | 'multiplayer' | 'custom' | 'nation' | 'profile' | 'settings';
interface Item {
  id: ItemId;
  label: string;
  note?: string;
  /** A panel over the scene, or a page of its own. */
  opens: PanelId | `/${string}`;
}
/** The item a panel was opened from gets the focus back. */
const ITEM_OF: Readonly<Record<PanelId, ItemId>> = { campaign: 'campaign', multiplayer: 'multiplayer', nation: 'nation', battlefield: 'nation' };

const never = () => () => {};
const useHydrated = () => useSyncExternalStore(never, () => true, () => false);

export default function MainMenu() {
  const root = useRef<HTMLDivElement>(null);
  const hydrated = useHydrated();
  const seen = useSyncExternalStore(menuSeen.subscribe, menuSeen.get, () => false);
  const panel = usePanel();
  const { nation, battlefield, rivals } = useBattlePlan();
  const { progress } = useCampaign();
  const flight = useLaunch();
  const [lit, setLit] = useState<ItemId | null>('play');
  /** Until React knows this device, menu.css shows what the boot script found. */
  const stage = !hydrated ? 'boot' : seen || panel ? 'menu' : 'title';

  useEffect(() => warmBattle(battlefield), [battlefield]);

  // Into the panel, and back to the item it came from.
  const was = useRef<PanelId | null>(null);
  useEffect(() => {
    const from = was.current;
    was.current = panel;
    if (panel === from || !root.current) return;
    if (panel) root.current.querySelector<HTMLElement>('#panel-title')?.focus({ preventScroll: true });
    else if (from) root.current.querySelector<HTMLElement>(`[data-item="${ITEM_OF[from]}"]`)?.focus({ preventScroll: true });
  }, [panel]);

  const enter = () => menuSeen.set(true);
  const play = () => flight.launch(playVsAiUrl);
  const device = useSteering(root, {
    anyKey: stage === 'title' ? enter : null,
    back: () => {
      if (isBusy(quickPlayStore.getSnapshot().state)) cancelQuickPlay();
      else if (panel) closePanel();
    },
    play,
  });

  const me = getCountry(nation);
  const items: Item[] = [
    { id: 'campaign', label: 'Campaign', note: `${wonCount(progress)}/${CAMPAIGN.length}`, opens: 'campaign' },
    { id: 'multiplayer', label: 'Multiplayer', opens: 'multiplayer' },
    { id: 'custom', label: 'Custom battle', opens: '/skirmish' },
    { id: 'nation', label: 'Nation', note: '& Battlefield', opens: 'nation' },
    { id: 'profile', label: 'Profile', opens: '/profile' },
    { id: 'settings', label: 'Settings', opens: '/settings' },
  ];
  const item = (id: ItemId) => ({
    'data-item': id,
    'data-lit': lit === id,
    // The pointer and the keys move one and the same light.
    onPointerMove: (e: React.PointerEvent<HTMLElement>) => {
      if (e.pointerType === 'mouse' && document.activeElement !== e.currentTarget) e.currentTarget.focus({ preventScroll: true });
    },
  });

  return (
    <div
      ref={root}
      data-menu
      data-stage={stage}
      data-panel={panel ?? undefined}
      className={`menu ${menuFont.variable}`}
      onFocus={(e) => setLit(((e.target as HTMLElement).dataset.item as ItemId | undefined) ?? null)}
      onBlur={(e) => {
        if (!e.relatedTarget) setLit(((e.target as HTMLElement).dataset.item as ItemId | undefined) ?? 'play');
      }}
    >
      <MenuMusic />
      <Backdrop nation={hydrated && isMenuNation(nation) ? nation : null} earth={panel === 'battlefield' || panel === 'campaign' ? panel : null} />
      <div className="menu-front" inert={panel !== null}>
        <h1 className="menu-logo">
          <Logo />
          <span className="sr-only">Frontline Command</span>
        </h1>
        <Plate />
        <nav aria-label="Main menu" data-column className="menu-list" inert={stage === 'title'}>
          <button type="button" data-sfx="deploy" aria-keyshortcuts="P" disabled={flight.to !== null} onClick={play} className="menu-item menu-play" {...item('play')}>
            <span className="menu-word">Play</span>
            <span className="menu-plan">
              <NationEmblem nation={nation} size={22} />
              <b>{me.name}</b>
              <span>vs {rivals.length > 1 ? 'the world' : getCountry(rivals[0]).name}</span>
              <i aria-hidden />
              <span>
                <span className="sr-only">on the </span>
                {theatreName(battlefield)}
              </span>
            </span>
          </button>
          {items.map(({ id, label, note, opens }) => {
            const inside = (
              <>
                <span className="menu-word">{label}</span>
                {note && <span className="menu-note">{note}</span>}
              </>
            );
            return opens.startsWith('/') ? (
              <Link key={id} href={opens} data-sfx="confirm" className="menu-item" {...item(id)}>
                {inside}
              </Link>
            ) : (
              <button key={id} type="button" data-sfx="confirm" onClick={() => openPanel(opens as PanelId)} className="menu-item" {...item(id)}>
                {inside}
              </button>
            );
          })}
        </nav>
        <MissionCard {...flight} />
        <StorageNotice />
      </div>
      {stage !== 'menu' && <Title onStart={enter} device={device} />}
      {panel === 'campaign' && <CampaignPanel {...flight} />}
      {panel === 'multiplayer' && <MultiplayerPanel />}
      {panel === 'nation' && <NationPanel {...flight} />}
      {panel === 'battlefield' && <BattlefieldPanel {...flight} />}
      <Hints device={device} inPanel={panel !== null} />
      {flight.to !== null && (
        <div role="status" className="menu-curtain">
          <p>Deploying</p>
          <p>{flight.to}</p>
        </div>
      )}
    </div>
  );
}

/** The first visit's moment: the logo over the scene, and any key. */
function Title({ onStart, device }: { onStart: () => void; device: 'keys' | 'pad' }) {
  return (
    <div className="menu-title">
      <button type="button" data-sfx="confirm" onClick={onStart} className="menu-start">
        <span className="any-pointer-coarse:hidden">{device === 'pad' ? 'Press any button' : 'Press any key'}</span>
        <span className="hidden any-pointer-coarse:inline">Tap to start</span>
      </button>
      <button
        type="button"
        data-sfx="none"
        onClick={() => {
          turnSoundOn();
          onStart();
        }}
        className="menu-start-sound"
      >
        <SpeakerIcon muted={false} className="h-4 w-4" /> Start with sound
      </button>
    </div>
  );
}

function Plate() {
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
    <button type="button" data-sfx="none" aria-label={off ? 'Sound is off: turn it on' : 'Sound is on: turn it off'} onClick={() => (off ? turnSoundOn() : toggleMasterMute())} className={className}>
      {children}
      <SpeakerIcon muted={off} className="h-4 w-4" />
      <span aria-hidden>{off ? 'Sound off' : 'Sound on'}</span>
    </button>
  );
}

/** What the keys or the gamepad's buttons do here, along the bottom edge. */
function Hints({ device, inPanel }: { device: 'keys' | 'pad'; inPanel: boolean }) {
  const pad = device === 'pad';
  return (
    <div className="menu-hints">
      <span aria-hidden>
        <kbd>{pad ? '✚' : '↑↓'}</kbd> Select
      </span>
      <span aria-hidden>
        <kbd>{pad ? 'A' : 'Enter'}</kbd> Confirm
      </span>
      {inPanel && (
        <span aria-hidden>
          <kbd>{pad ? 'B' : 'Esc'}</kbd> Back
        </span>
      )}
      <SoundButton className="menu-hints-sound">
        <kbd aria-hidden>M</kbd>
      </SoundButton>
    </div>
  );
}
