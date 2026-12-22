'use client';

import { useEffect, useRef, useState, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { getCountry } from '@/config/countries';
import { COUNTRY_FACTS, PLAYABLE_NATION_ORDER } from '@/config/countryFacts';
import { battlefieldAt, homelandOf, ownerOf } from '@/config/maps/battlefields';
import { MAP_CATALOG, WORLD_MAP_ID, type MapId } from '@/config/maps/catalog';
import type { PlayableCountryId } from '@/config/countries';
import type { CountryId, FeedBattle } from '@/shared/types';
import type { EarthView } from '@/app/play/[matchId]/game3d/globe/EarthView';
import { Globe } from '@/app/home/Globe';
import { useReducedMotion } from '@/app/shell/useReducedMotion';
import { layOutNames, routePath } from './marks';
import { EARTH_DISTANCE, showEarth } from './stage';

export type EarthMode = 'nation' | 'battlefield';

const FIELDS = MAP_CATALOG.filter((m) => m.id !== WORLD_MAP_ID);
/** A click this close to a battlefield's mark picks it. */
const MARK_REACH_PX = 24;
const capitalOf = (id: string) => COUNTRY_FACTS[id as PlayableCountryId].capitalLonLat;

interface Props {
  mode: EarthMode;
  nation: CountryId;
  battlefield: MapId;
  /** Nations known to fight you there. */
  rivals: readonly CountryId[];
  onNation: (id: CountryId) => void;
  onBattlefield: (id: MapId) => void;
  battles?: readonly FeedBattle[];
  /** The part of the canvas the globe fills; the whole of it without one. */
  box?: RefObject<HTMLElement | null>;
  className: string;
}

/**
 * The real Earth as a chooser: your nation in gold, its rivals in red, and their ways to the battlefield. A pointer
 * shortcut only: the same choices are buttons beside it. Where it cannot be drawn the flat globe stands in.
 */
export default function WarEarth({ mode, nation, battlefield, rivals: against, onNation, onBattlefield, battles = [], box, className }: Props) {
  // Two AI nations may lead the same country.
  const rivals = [...new Set(against)].filter((id) => id !== nation);
  const host = useRef<HTMLDivElement>(null);
  const names = useRef<HTMLDivElement>(null);
  const routes = useRef<SVGSVGElement>(null);
  const [state, setState] = useState<'loading' | 'ready'>('loading');
  /** Where the flat globe is drawn, when it has to be. */
  const [flatIn, setFlatIn] = useState<HTMLElement | null>(null);
  const [hovered, setHovered] = useState<PlayableCountryId | null>(null);
  const still = useReducedMotion();
  const view = useRef<EarthView | null>(null);
  const live = useRef({ mode, nation, battlefield, rivals, onNation, onBattlefield });
  const look = mode === 'battlefield' && battlefield !== WORLD_MAP_ID ? battlefieldAt(battlefield) : lookOf(nation);
  const [lon, lat] = look;

  useEffect(() => {
    live.current = { mode, nation, battlefield, rivals, onNation, onBattlefield };
  });

  useEffect(() => {
    const el = host.current;
    if (!el) return;
    const { nation: n } = live.current;
    const back = showEarth({
      host: el,
      box: box?.current ?? el,
      look: lookOf(n),
      onReady: (v) => {
        view.current = v;
        setFlatIn(null);
        setState('ready');
      },
      onFail: () => setFlatIn(box?.current ?? el),
      onFrame: (v) => {
        if (names.current) layOutNames(v, names.current);
        const { battlefield: field, nation: you, rivals: foes } = live.current;
        const paths = routes.current?.children;
        if (!paths) return;
        [you, ...foes].forEach((id, i) => paths[i]?.setAttribute('d', field === WORLD_MAP_ID ? '' : routePath(v, capitalOf(id), battlefieldAt(field))));
      },
      onHover: setHovered,
      onPick: (id, x, y) => {
        const now = live.current;
        if (now.mode === 'nation') return void (id && now.onNation(id));
        const at = { x: 0, y: 0 };
        const near = FIELDS.find((m) => view.current?.screenOf(battlefieldAt(m.id), at) && Math.hypot(at.x - x, at.y - y) < MARK_REACH_PX);
        const field = near?.id ?? (id && homelandOf(id));
        if (field) now.onBattlefield(field);
      },
    });
    return () => {
      view.current = null;
      back();
    };
  }, [box]);

  const enemies = rivals.join();
  useEffect(() => {
    const v = view.current;
    if (state !== 'ready' || !v) return;
    v.setAnyNation(mode === 'battlefield');
    v.setChosen(nation as PlayableCountryId, enemies ? (enemies.split(',') as PlayableCountryId[]) : []);
  }, [state, mode, nation, enemies]);
  useEffect(() => {
    if (state === 'ready') view.current?.flyTo([lon, lat], EARTH_DISTANCE);
  }, [state, lon, lat]);

  const flat =
    flatIn &&
    createPortal(
      <div className="pointer-events-auto absolute inset-0 flex items-center justify-center [container-type:size]">
        <Globe battles={battles} selected={mode === 'nation' ? nation : (ownerOf(battlefield) ?? nation)} reduceMotion={still} onSelect={(id) => (mode === 'nation' ? onNation(id) : onBattlefield(homelandOf(id) ?? battlefield))} />
      </div>,
      flatIn,
    );
  const fought = new Set(battles.filter((b) => b.phase === 'in_game').map((b) => b.mapId));
  const nations: CountryId[] = [nation, ...rivals, ...PLAYABLE_NATION_ORDER.filter((id) => id !== nation && !rivals.includes(id))];
  const fields = [...FIELDS].sort((a, b) => Number(b.id === battlefield) - Number(a.id === battlefield));
  return (
    <div ref={host} aria-hidden data-earth={state} className={`${className} pointer-events-auto overflow-hidden bg-[#020409] [&>canvas]:absolute [&>canvas]:inset-0 [&>canvas]:transition-opacity [&>canvas]:duration-700 ${state === 'ready' ? '' : '[&>canvas]:opacity-0'}`}>
      <svg ref={routes} className="pointer-events-none absolute inset-0 z-[1] h-full w-full">
        {[nation, ...rivals].map((id, i) => (
          <path key={id} fill="none" strokeWidth={2} strokeLinecap="round" strokeDasharray="7 7" className="earth-route" stroke={i === 0 ? '#ffc65c' : '#ff7a62'} />
        ))}
      </svg>
      <div ref={names} className="pointer-events-none absolute inset-0 z-[1] text-[12px] font-semibold leading-none [text-shadow:0_0_4px_#000,0_1px_2px_#000]">
        {battlefield !== WORLD_MAP_ID && <Name at={battlefieldAt(battlefield)} name={mode === 'battlefield' ? fields[0].name : 'Battlefield'} tone="field" />}
        {mode === 'nation'
          ? nations.map((id) => <Name key={id} at={capitalOf(id)} name={getCountry(id).name} tone={id === nation ? 'you' : rivals.includes(id) ? 'rival' : id === hovered ? 'lit' : 'rest'} />)
          : fields.slice(battlefield === WORLD_MAP_ID ? 0 : 1).map((m) => <Name key={m.id} at={battlefieldAt(m.id)} name={m.name} tone={hovered && homelandOf(hovered) === m.id ? 'lit' : 'rest'} fought={fought.has(m.id)} />)}
      </div>
      {flat}
    </div>
  );
}

/** A little south of the capital's own latitude, so the globe keeps an upright look. */
const lookOf = (id: CountryId): readonly [number, number] => {
  const home = homelandOf(id);
  const [lon, lat] = home ? battlefieldAt(home) : capitalOf(id);
  return [lon, lat * 0.75];
};

const TONES = {
  you: ['bg-[#ffc65c]', 'text-[14px] text-white'],
  rival: ['bg-[#ff7a62]', 'text-[13px] text-[#ffc9be]'],
  field: ['bg-white ring-4 ring-[#ff5238]/70 motion-safe:animate-pulse', 'text-[14px] text-white'],
  lit: ['bg-white', 'text-white'],
  rest: ['bg-slate-300/80', 'text-slate-200/90'],
} as const;

function Name({ at, name, tone, fought = false }: { at: readonly [number, number]; name: string; tone: keyof typeof TONES; fought?: boolean }) {
  const [dot, text] = TONES[tone];
  return (
    <span data-lon={at[0]} data-lat={at[1]} className={`invisible absolute -left-1 top-0 flex items-center gap-2 whitespace-nowrap py-1 ${text}`}>
      <span className={`h-2 w-2 shrink-0 rounded-full ${fought ? 'bg-[#ff5238] ring-4 ring-[#ff5238]/40 motion-safe:animate-pulse' : dot}`} />
      {name}
    </span>
  );
}
