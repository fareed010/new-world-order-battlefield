'use client';

import { useEffect, useRef, useState, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { getCountry } from '@/config/countries';
import { COUNTRY_FACTS, PLAYABLE_NATION_ORDER } from '@/config/countryFacts';
import { battlefieldAt, homelandOf, ownerOf } from '@/config/maps/battlefields';
import { MAP_CATALOG, WORLD_MAP_ID, getMapCatalogEntry, type MapId } from '@/config/maps/catalog';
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
const NOBODY: readonly CountryId[] = [];
const NOWHERE: readonly EarthStop[] = [];

/** A place on a tour of the Earth, joined to the one before it. */
export interface EarthStop {
  at: readonly [number, number];
  name: string;
  state: 'won' | 'next' | 'later';
}
const STOP_COLOUR = { won: '#46e08c', next: '#ffffff', later: '#94a3b8' } as const;
const capitalOf = (id: string) => COUNTRY_FACTS[id as PlayableCountryId].capitalLonLat;

interface Props {
  mode: EarthMode;
  /** Null: none picked yet. */
  nation: CountryId | null;
  battlefield: MapId;
  /** Nations known to fight you there. */
  rivals: readonly CountryId[];
  /** Nations that start on your side. */
  allies?: readonly CountryId[];
  /** Who leads a nation, written after its name. */
  leaders?: Readonly<Partial<Record<CountryId, string>>>;
  /** What to turn to instead of the nation or the battlefield. */
  facing?: readonly [number, number];
  /** Only those who march have a name on it. */
  closed?: boolean;
  onNation: (id: CountryId) => void;
  onBattlefield: (id: MapId) => void;
  battles?: readonly FeedBattle[];
  /** A tour to draw. Its places take the battlefields' names over. */
  stops?: readonly EarthStop[];
  /** The part of the canvas the globe fills; the whole of it without one. */
  box?: RefObject<HTMLElement | null>;
  className: string;
}

/**
 * The real Earth as a chooser: your nation in gold, its rivals in red, its allies in green, and their ways to the battlefield. A pointer
 * shortcut only: the same choices are buttons beside it. Where it cannot be drawn the flat globe stands in.
 */
export default function WarEarth({ mode, nation, battlefield, rivals: against, allies: beside = NOBODY, leaders, facing, closed = false, onNation, onBattlefield, battles = [], stops = NOWHERE, box, className }: Props) {
  // Two AI nations may lead the same country.
  const rivals = [...new Set(against)].filter((id) => id !== nation);
  const allies = [...new Set(beside)].filter((id) => id !== nation && !rivals.includes(id));
  const marching: { id: CountryId; colour: string }[] = [
    ...(nation ? [{ id: nation, colour: '#ffc65c' }] : []),
    ...rivals.map((id) => ({ id, colour: '#ff7a62' })),
    ...allies.map((id) => ({ id, colour: '#6fe3a4' })),
  ];
  const host = useRef<HTMLDivElement>(null);
  const names = useRef<HTMLDivElement>(null);
  const routes = useRef<SVGGElement>(null);
  const legs = useRef<SVGGElement>(null);
  const [state, setState] = useState<'loading' | 'ready'>('loading');
  /** Where the flat globe is drawn, when it has to be. */
  const [flatIn, setFlatIn] = useState<HTMLElement | null>(null);
  const [hovered, setHovered] = useState<PlayableCountryId | null>(null);
  const still = useReducedMotion();
  const view = useRef<EarthView | null>(null);
  const live = useRef({ mode, battlefield, marching, stops, onNation, onBattlefield });
  const [lon, lat] = facing ?? ((mode === 'battlefield' || !nation) && battlefield !== WORLD_MAP_ID ? battlefieldAt(battlefield) : nation ? lookOf(nation) : [48, 28]);
  const opening = useRef(facing ?? (nation ? lookOf(nation) : ([lon, lat] as const)));

  useEffect(() => {
    live.current = { mode, battlefield, marching, stops, onNation, onBattlefield };
  });

  useEffect(() => {
    const el = host.current;
    if (!el) return;
    const back = showEarth({
      host: el,
      box: box?.current ?? el,
      look: opening.current,
      onReady: (v) => {
        view.current = v;
        setFlatIn(null);
        setState('ready');
      },
      onFail: () => setFlatIn(box?.current ?? el),
      onFrame: (v) => {
        if (names.current) layOutNames(v, names.current, (box?.current ?? el).getBoundingClientRect().right - el.getBoundingClientRect().left);
        const { battlefield: field, marching: all, stops: tour } = live.current;
        tour.forEach((s, i) => i > 0 && legs.current?.children[i - 1]?.setAttribute('d', routePath(v, tour[i - 1].at, s.at)));
        const paths = routes.current?.children;
        if (!paths) return;
        all.forEach(({ id }, i) => paths[i]?.setAttribute('d', field === WORLD_MAP_ID ? '' : routePath(v, capitalOf(id), battlefieldAt(field))));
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
  const friends = allies.join();
  useEffect(() => {
    const v = view.current;
    if (state !== 'ready' || !v) return;
    v.setAnyNation(mode === 'battlefield');
    v.setChosen(nation as PlayableCountryId, idsIn(enemies), idsIn(friends));
  }, [state, mode, nation, enemies, friends]);
  useEffect(() => {
    if (state === 'ready') view.current?.flyTo([lon, lat], EARTH_DISTANCE);
  }, [state, lon, lat]);

  const flat =
    flatIn &&
    createPortal(
      <div className="pointer-events-auto absolute inset-0 flex items-center justify-center [container-type:size]">
        <Globe battles={battles} selected={(mode === 'nation' ? nation : (ownerOf(battlefield) ?? nation)) ?? ownerOf(battlefield) ?? PLAYABLE_NATION_ORDER[0]} reduceMotion={still} onSelect={(id) => (mode === 'nation' ? onNation(id) : onBattlefield(homelandOf(id) ?? battlefield))} />
      </div>,
      flatIn,
    );
  const fought = new Set(battles.filter((b) => b.phase === 'in_game').map((b) => b.mapId));
  const nations: CountryId[] = [...marching.map((m) => m.id), ...(closed ? [] : PLAYABLE_NATION_ORDER.filter((id) => !marching.some((m) => m.id === id)))];
  const here = (s: EarthStop) => battlefield !== WORLD_MAP_ID && s.at === battlefieldAt(battlefield);
  const tour = [...stops].sort((a, b) => Number(here(b)) - Number(here(a)));
  const fields = [...FIELDS].sort((a, b) => Number(b.id === battlefield) - Number(a.id === battlefield));
  return (
    <div ref={host} aria-hidden data-earth={state} className={`${className} pointer-events-auto overflow-hidden bg-[#020409] [&>canvas]:absolute [&>canvas]:inset-0 [&>canvas]:transition-opacity [&>canvas]:duration-700 ${state === 'ready' ? '' : '[&>canvas]:opacity-0'}`}>
      <svg className="pointer-events-none absolute inset-0 z-[1] h-full w-full">
        <g ref={legs}>
          {stops.slice(1).map((s) => (
            <path key={s.name} fill="none" strokeLinecap="round" stroke={STOP_COLOUR[s.state]} strokeWidth={s.state === 'later' ? 1.5 : 2.5} strokeOpacity={s.state === 'later' ? 0.55 : 0.9} strokeDasharray={s.state === 'won' ? undefined : '2 6'} />
          ))}
        </g>
        <g ref={routes}>
        {marching.map(({ id, colour }) => (
          <path key={id} fill="none" strokeWidth={2} strokeLinecap="round" strokeDasharray="7 7" className="earth-route" stroke={colour} />
        ))}
        </g>
      </svg>
      <div ref={names} className="pointer-events-none absolute inset-0 z-[1] text-[12px] font-semibold leading-none [text-shadow:0_0_4px_#000,0_1px_2px_#000]">
        {battlefield !== WORLD_MAP_ID && stops.length === 0 && <Name at={battlefieldAt(battlefield)} name={mode === 'battlefield' ? getMapCatalogEntry(battlefield).name : `Battlefield: ${getMapCatalogEntry(battlefield).name}`} tone="field" />}
        {mode === 'nation'
          ? nations.map((id) => <Name key={id} at={capitalOf(id)} name={getCountry(id).name} leader={leaders?.[id]} tone={id === nation ? 'you' : rivals.includes(id) ? 'rival' : allies.includes(id) ? 'ally' : id === hovered ? 'lit' : 'rest'} />)
          : stops.length > 0
          ? tour.map((s) => <Name key={s.name} at={s.at} name={s.name} tone={here(s) ? 'field' : s.state === 'won' ? 'ally' : s.state === 'next' ? 'lit' : 'rest'} />)
          : fields.filter((m) => m.id !== battlefield).map((m) => <Name key={m.id} at={battlefieldAt(m.id)} name={m.name} tone={hovered && homelandOf(hovered) === m.id ? 'lit' : 'rest'} fought={fought.has(m.id)} />)}
      </div>
      {flat}
    </div>
  );
}

const idsIn = (list: string) => (list ? (list.split(',') as PlayableCountryId[]) : []);

/** A little south of the capital's own latitude, so the globe keeps an upright look. */
const lookOf = (id: CountryId): readonly [number, number] => {
  const home = homelandOf(id);
  const [lon, lat] = home ? battlefieldAt(home) : capitalOf(id);
  return [lon, lat * 0.75];
};

const TONES = {
  you: ['bg-[#ffc65c]', 'text-[14px] text-white'],
  rival: ['bg-[#ff7a62]', 'text-[13px] text-[#ffc9be]'],
  ally: ['bg-[#46e08c]', 'text-[13px] text-[#c4f5d9]'],
  field: ['bg-white ring-4 ring-[#ff5238]/70 motion-safe:animate-pulse', 'text-[14px] text-white'],
  lit: ['bg-white', 'text-white'],
  rest: ['bg-slate-300/80', 'text-slate-200/90'],
} as const;

function Name({ at, name, tone, leader, fought = false }: { at: readonly [number, number]; name: string; leader?: string; tone: keyof typeof TONES; fought?: boolean }) {
  const [dot, text] = TONES[tone];
  return (
    <span data-lon={at[0]} data-lat={at[1]} className={`invisible absolute -left-1 top-0 flex items-center gap-2 whitespace-nowrap py-1 ${text}`}>
      <span className={`h-2 w-2 shrink-0 rounded-full ${fought ? 'bg-[#ff5238] ring-4 ring-[#ff5238]/40 motion-safe:animate-pulse' : dot}`} />
      {name}
      {leader && <span className="font-normal opacity-80">{leader}</span>}
    </span>
  );
}
