'use client';

import Link from 'next/link';
import { useEffect, useEffectEvent, useRef, useState, useSyncExternalStore } from 'react';
import MenuMusic from '@/app/audio/MenuMusic';
import { SpeakerIcon } from '@/app/audio/AudioMixer';
import { muteSound, turnSoundOn } from '@/app/audio/settings';
import NationEmblem from '@/app/components/NationEmblem';
import { warmBattle } from '@/app/earth/warm';
import { theatreName } from '@/app/home/feedFormat';
import { useBattlePlan } from '@/app/home/useBattlePlan';
import { useCampaign } from '@/app/home/useCampaign';
import { CAMPAIGN } from '@/config/campaign';
import { getCountry } from '@/config/countries';
import { QUICK_BATTLE } from '@/config/playNames';
import { wonCount } from '@/lib/campaign';
import { CRISES } from '@/lib/crisis';
import { DESCRIPTION } from '@/lib/preview';
import { cancelQuickPlay, isBusy, playVsAiUrl, quickPlayStore } from '@/lib/quickPlay';
import { menuSeen, takeEarlyItem, takeEarlyPress, type PanelId } from './boot';
import CampaignPanel from './CampaignPanel';
import CrisisPanel from './CrisisPanel';
import { Hints, Plate } from './chrome';
import { useLaunch } from './launch';
import Logo from './Logo';
import MenuEarth, { CrisisEarth } from './MenuEarth';
import MissionCard from './MissionCard';
import MultiplayerPanel from './MultiplayerPanel';
import { BattlefieldPanel, NationPanel } from './NationPanel';
import { Deploying } from './Deploying';
import { closePanel, openPanel, usePanel } from './panels';
import { useHydrated } from './useHydrated';
import { useSteering, type Device } from './useSteering';

type ItemId = 'crisis' | 'play' | 'campaign' | 'multiplayer' | 'custom' | 'nation' | 'profile' | 'settings';
interface Item {
  id: ItemId;
  label: string;
  note?: string;
  /** A panel over the scene, or a page of its own. */
  opens: PanelId | `/${string}`;
}
/** The item a panel was opened from gets the focus back. */
const ITEM_OF: Readonly<Record<PanelId, ItemId>> = { crisis: 'crisis', campaign: 'campaign', multiplayer: 'multiplayer', nation: 'nation', battlefield: 'nation' };

const FIRST: ItemId = CRISES.length > 0 ? 'crisis' : 'play';

export default function MainMenu() {
  const root = useRef<HTMLDivElement>(null);
  const hydrated = useHydrated();
  const seen = useSyncExternalStore(menuSeen.subscribe, menuSeen.get, () => false);
  const panel = usePanel();
  const { nation, battlefield, against } = useBattlePlan();
  const { progress } = useCampaign();
  const flight = useLaunch();
  const [lit, setLit] = useState<ItemId | null>(FIRST);
  /** Until React knows this device, menu.css shows what the boot script found. */
  const stage = !hydrated ? 'boot' : seen || panel ? 'menu' : 'title';

  // The land of what is lit or open. World Crisis is lit first, and is fought elsewhere than a quick battle.
  const crisis = panel === 'crisis' || (!panel && lit === 'crisis');
  const theatre = CRISES.at(0)?.mapId ?? battlefield;
  const [first, second] = crisis ? [theatre, battlefield] : [battlefield, theatre];
  const launching = flight.to !== null;
  useEffect(() => warmBattle(first, launching ? {} : { next: second }), [first, second, launching]);

  // Into the panel, and back to the item it came from.
  const was = useRef<PanelId | null>(null);
  useEffect(() => {
    const from = was.current;
    was.current = panel;
    if (panel === from || !root.current) return;
    if (panel) root.current.querySelector<HTMLElement>('#panel-title')?.focus({ preventScroll: true });
    else if (from) root.current.querySelector<HTMLElement>(`[data-item="${ITEM_OF[from]}"]`)?.focus({ preventScroll: true });
  }, [panel]);

  // From the title, and back from a page: the keys start at the lit word.
  useEffect(() => {
    const at = document.activeElement;
    if (stage === 'menu' && !panel && at?.contains(root.current)) root.current?.querySelector<HTMLElement>('[data-lit="true"]')?.focus({ preventScroll: true });
  }, [stage, panel]);

  const enter = () => {
    turnSoundOn();
    menuSeen.set(true);
  };
  const enterQuietly = () => {
    muteSound();
    menuSeen.set(true);
  };
  const catchUp = useEffectEvent(() => {
    const early = takeEarlyItem();
    const item = early && root.current?.querySelector<HTMLElement>(`button[data-item="${early}"]`);
    if (item) {
      // The boot script gave it the focus already, so nothing tells React which one is lit.
      setLit(early as ItemId);
      return item.click();
    }
    const pressed = takeEarlyPress();
    if (pressed === 'quiet') enterQuietly();
    else if (pressed === 'sound') enter();
  });
  useEffect(() => {
    if (stage !== 'boot') catchUp();
  }, [stage]);
  const play = () => flight.launch(playVsAiUrl);
  const device = useSteering(root, {
    anyKey: stage === 'title' ? () => (document.activeElement?.matches('[data-quiet]') ? enterQuietly() : enter()) : null,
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
    // An early press lights another one before React runs (boot.ts).
    suppressHydrationWarning: true,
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
      className="menu"
      // The title's own buttons are gone after the press: the first word stays lit under them.
      onFocus={(e) => stage !== 'title' && setLit(((e.target as HTMLElement).dataset.item as ItemId | undefined) ?? null)}
      onBlur={(e) => {
        if (!e.relatedTarget) setLit(((e.target as HTMLElement).dataset.item as ItemId | undefined) ?? FIRST);
      }}
    >
      <MenuMusic />
      {(panel === 'battlefield' || panel === 'campaign') && <MenuEarth campaign={panel === 'campaign'} />}
      {panel === 'crisis' && <CrisisEarth />}
      <div className="menu-shade" />
      <div className="menu-front" inert={panel !== null}>
        <h1 className="menu-logo">
          <Logo />
          <span className="sr-only">New World Order Battlefield</span>
        </h1>
        <p className="sr-only">{DESCRIPTION}</p>
        <Plate />
        <nav aria-label="Main menu" data-column className="menu-list" inert={stage === 'title'}>
          {FIRST === 'crisis' && (
            <button type="button" data-sfx="confirm" onClick={() => openPanel('crisis')} className="menu-item menu-play menu-crisis" {...item('crisis')}>
              <span className="menu-word">World Crisis</span>
              <span className="menu-plan">
                <b>{CRISES[0].name}</b>
                <i aria-hidden />
                <span>{CRISES[0].sides.map((q) => getCountry(q.countryId).name).join(' vs ')}</span>
              </span>
            </button>
          )}
          <button type="button" data-sfx="deploy" aria-keyshortcuts="P" disabled={flight.to !== null} onClick={play} className={`menu-item ${FIRST === 'play' ? 'menu-play' : 'menu-battle'}`} {...item('play')}>
            <span className="menu-word">{FIRST === 'play' ? 'Play' : QUICK_BATTLE}</span>
            {FIRST === 'play' ? (
              <span className="menu-plan">
                <NationEmblem nation={nation} size={22} />
                <b>{me.name}</b>
                <span>vs {against}</span>
                <i aria-hidden />
                <span>
                  <span className="sr-only">on the </span>
                  {theatreName(battlefield)}
                </span>
              </span>
            ) : (
              <span className="menu-note">
                {me.name} vs {against}
              </span>
            )}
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
      </div>
      {stage !== 'menu' && <Title onStart={enter} onQuiet={enterQuietly} device={device} />}
      {panel === 'crisis' && <CrisisPanel {...flight} />}
      {panel === 'campaign' && <CampaignPanel {...flight} />}
      {panel === 'multiplayer' && <MultiplayerPanel />}
      {panel === 'nation' && <NationPanel {...flight} />}
      {panel === 'battlefield' && <BattlefieldPanel {...flight} />}
      <Hints device={device} canGoBack={panel !== null} />
      {flight.to !== null && (
        <div className="menu-curtain">
          <Deploying brief={flight.to} />
        </div>
      )}
    </div>
  );
}

/** The first visit's moment: the logo over the scene, and any key. */
/** The first press starts the menu with its sound: a browser plays none before it. */
function Title({ onStart, onQuiet, device }: { onStart: () => void; onQuiet: () => void; device: Device }) {
  return (
    <div className="menu-title">
      <button type="button" data-sfx="confirm" onClick={onStart} className="menu-start">
        <span className="any-pointer-coarse:hidden">{device === 'pad' ? 'Press any button' : 'Press any key'}</span>
        <span className="hidden any-pointer-coarse:inline">Tap to start</span>
      </button>
      <button type="button" data-sfx="none" data-quiet onClick={onQuiet} className="menu-start-sound">
        <SpeakerIcon muted className="h-4 w-4" /> Start without sound
      </button>
    </div>
  );
}
