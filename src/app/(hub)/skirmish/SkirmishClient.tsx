'use client';

import { use, useEffect, useState } from 'react';
import { browser } from 'react-dom';
import { useRouter, useSearchParams } from 'next/navigation';
import { PLAYABLE_COUNTRY_IDS, getCountry, isCountryId, isPlayableCountryId } from '@/config/countries';
import { MAP_CATALOG, getMapCatalogEntry } from '@/config/maps/catalog';
import type { AIDifficulty } from '@/engine';
import type { SkirmishOpponent } from '@/lib/skirmish';
import { loadProfile } from '@/lib/profile';
import { loadHistory } from '@/lib/history';
import { startSkirmish } from '@/lib/quickPlay';
import MenuMusic from '@/app/audio/MenuMusic';

const DIFFICULTIES: { id: AIDifficulty; label: string; hint: string }[] = [
  { id: 'easy', label: 'Easy', hint: 'Slow decisions, first attack after about 6 minutes, small waves, no support powers.' },
  { id: 'normal', label: 'Normal', hint: 'First attack around 4 minutes, waves grow each minute, uses powers and superweapon.' },
  { id: 'hard', label: 'Hard', hint: 'Fast decisions, early growing waves, double factories.' },
];

/** Profile defaults (docs/player-flows.md 7.5): the last skirmish, else the favourite / last-played nation. */
function defaults() {
  const p = loadProfile();
  const last = p.lastSkirmish;
  return {
    // Only playable nations (backlog M4.1); a stored pick of a country that is no longer playable falls through.
    countryId: [last?.countryId, p.favouriteNation, loadHistory()[0]?.countryId].find(isPlayableCountryId) ?? PLAYABLE_COUNTRY_IDS[0],
    mapId: last?.mapId ?? 'random',
    // A first-ever skirmish (no service record yet) starts against Easy.
    opponents: (last?.ai.length ? last.ai : [{ countryId: 'random', difficulty: loadHistory().length === 0 ? 'easy' : 'normal' }]) as SkirmishOpponent[],
  };
}

/** Single-player setup: country, map and up to (map seats - 1) AI opponents. Runs fully offline. */
export default function SkirmishClient() {
  // Defaults come from localStorage: render only in the browser.
  use(browser('The skirmish setup reads the local profile.'));
  const router = useRouter();
  // ?country=<id> (the homepage nation cards) preselects a playable nation.
  const queryCountry = useSearchParams().get('country');
  const [initial] = useState(() => {
    const d = defaults();
    return isPlayableCountryId(queryCountry) ? { ...d, countryId: queryCountry } : d;
  });
  const [countryId, setCountryId] = useState<string>(initial.countryId);
  // The route may be kept alive (Cache Components): follow a later ?country= too.
  const [seenQuery, setSeenQuery] = useState(queryCountry);
  if (queryCountry !== seenQuery) {
    setSeenQuery(queryCountry);
    if (isPlayableCountryId(queryCountry)) setCountryId(queryCountry);
  }
  const [mapId, setMapId] = useState<string>(initial.mapId);
  const [opponents, setOpponents] = useState<SkirmishOpponent[]>(initial.opponents);
  const [starting, setStarting] = useState(false);
  // Cache Components keeps this route's state alive (hidden) after Start navigates away, so CHANGE SETUP
  // would come back to a stuck "Deploying…" button. Hiding the route runs effect cleanups: reset there.
  useEffect(() => () => setStarting(false), []);

  const map = getMapCatalogEntry(mapId);
  const maxOpponents = Math.max(1, map.maxPlayers - 1);
  const shown = opponents.slice(0, maxOpponents);

  const updateOpponent = (i: number, patch: Partial<SkirmishOpponent>) =>
    setOpponents((list) => list.map((o, j) => (j === i ? { ...o, ...patch } : o)));

  const start = () => {
    setStarting(true);
    router.push(startSkirmish({ playerName: loadProfile().callSign, countryId, mapId, opponents: shown }));
  };

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-5 px-4 py-6">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-teal-500/20 pb-4">
        <div>
          <p className="font-mono text-[10px] uppercase tracking-[0.4em] text-teal-400/70">Single Player</p>
          <h1 className="text-3xl font-black uppercase tracking-tight text-slate-100">Skirmish vs AI</h1>
        </div>
      </header>
      <MenuMusic scene={starting ? 'off' : 'menu'} />

      <section className="rounded-sm border border-slate-700/80 bg-slate-950/70 p-4">
        <h2 className="mb-3 font-mono text-[11px] uppercase tracking-[0.3em] text-teal-300/80">Your country</h2>
        {/* The playable list (backlog M4.1): one row on wider screens however many nations are playable. */}
        <div className="grid grid-cols-2 gap-2 sm:auto-cols-fr sm:grid-flow-col" role="radiogroup" aria-label="Country">
          {PLAYABLE_COUNTRY_IDS.map((id) => {
            const c = getCountry(id);
            const active = id === countryId;
            return (
              <button
                key={id}
                type="button"
                role="radio"
                aria-checked={active}
                onClick={() => setCountryId(id)}
                className={`rounded-sm border px-3 py-2 text-left transition ${
                  active ? 'border-teal-400 bg-teal-500/15' : 'border-slate-700 bg-slate-900/60 hover:border-teal-500/60'
                }`}
              >
                <span className="flex items-center gap-2 text-sm font-semibold text-slate-100">
                  <span className="h-2.5 w-2.5 rotate-45" style={{ background: c.color }} />
                  {c.name}
                </span>
                <span className="mt-0.5 block text-[11px] leading-snug text-slate-400 sm:truncate">{c.passiveName}</span>
              </button>
            );
          })}
        </div>
      </section>

      <div className="grid gap-5 md:grid-cols-2">
        <section className="rounded-sm border border-slate-700/80 bg-slate-950/70 p-4">
          <h2 className="mb-3 font-mono text-[11px] uppercase tracking-[0.3em] text-teal-300/80">Battlefield</h2>
          <div className="grid grid-cols-2 gap-1.5" role="radiogroup" aria-label="Map">
            {MAP_CATALOG.map((m) => (
              <button
                key={m.id}
                type="button"
                role="radio"
                aria-checked={m.id === mapId}
                onClick={() => setMapId(m.id)}
                title={m.blurb}
                className={`flex flex-col items-start rounded-sm border px-2 py-1.5 text-left transition ${
                  m.id === mapId
                    ? 'border-teal-400 bg-teal-500/20 text-teal-100'
                    : 'border-slate-700 bg-slate-900/60 text-slate-300 hover:border-teal-500/60'
                }`}
              >
                <span className="text-sm font-semibold">{m.name}</span>
                <span className="font-mono text-[10px] uppercase tracking-widest text-slate-500">
                  {m.size}×{m.size} · {m.maxPlayers}p
                </span>
              </button>
            ))}
          </div>
          <p className="mt-2 text-xs text-slate-400">{map.blurb}</p>
        </section>

        <section className="rounded-sm border border-slate-700/80 bg-slate-950/70 p-4">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="font-mono text-[11px] uppercase tracking-[0.3em] text-teal-300/80">
              Opponents ({shown.length}/{maxOpponents})
            </h2>
            <button
              type="button"
              disabled={shown.length >= maxOpponents}
              onClick={() =>
                // A new row copies the last row's difficulty (a newcomer on Easy stays on Easy).
                setOpponents((l) => [...l.slice(0, maxOpponents), { countryId: 'random', difficulty: l.slice(0, maxOpponents).at(-1)?.difficulty ?? 'normal' }])
              }
              className="rounded-sm border border-teal-500/50 px-2 py-0.5 pointer-coarse:min-h-10 pointer-coarse:px-3 font-mono text-[10px] uppercase tracking-widest text-teal-200 enabled:hover:bg-teal-500/15 disabled:opacity-40"
            >
              + Add AI
            </button>
          </div>
          <ul className="space-y-2">
            {shown.map((o, i) => (
              <li key={i} className="flex flex-wrap items-center gap-2 rounded-sm border border-slate-800 bg-slate-900/50 px-2 py-1.5">
                <span className="w-10 font-mono text-[11px] uppercase text-slate-500">AI {i + 1}</span>
                <select
                  aria-label={`AI ${i + 1} country`}
                  value={o.countryId}
                  onChange={(ev) => updateOpponent(i, { countryId: ev.target.value })}
                  className="rounded-sm border border-slate-700 bg-slate-950 px-1.5 py-0.5 pointer-coarse:min-h-10 text-xs text-slate-200"
                >
                  <option value="random">Random country</option>
                  {PLAYABLE_COUNTRY_IDS.map((id) => (
                    <option key={id} value={id}>
                      {getCountry(id).name}
                    </option>
                  ))}
                </select>
                <div className="flex gap-1" role="radiogroup" aria-label={`AI ${i + 1} difficulty`}>
                  {DIFFICULTIES.map((d) => (
                    <button
                      key={d.id}
                      type="button"
                      role="radio"
                      aria-checked={o.difficulty === d.id}
                      title={d.hint}
                      onClick={() => updateOpponent(i, { difficulty: d.id })}
                      className={`rounded-sm border px-1.5 py-0.5 pointer-coarse:min-h-10 pointer-coarse:min-w-12 pointer-coarse:px-2.5 font-mono text-[10px] uppercase tracking-wider ${
                        o.difficulty === d.id
                          ? 'border-amber-400 bg-amber-500/15 text-amber-200'
                          : 'border-slate-700 text-slate-400 hover:border-amber-400/60'
                      }`}
                    >
                      {d.label}
                    </button>
                  ))}
                </div>
                {shown.length > 1 && (
                  <button
                    type="button"
                    aria-label={`Remove AI ${i + 1}`}
                    onClick={() => setOpponents((l) => l.filter((_, j) => j !== i))}
                    className="ml-auto font-mono text-xs text-rose-300/80 hover:text-rose-200 pointer-coarse:min-h-10 pointer-coarse:min-w-10"
                  >
                    ✕
                  </button>
                )}
              </li>
            ))}
          </ul>
          <p className="mt-2 text-[11px] text-slate-500">
            AI commanders play every country from data, issue the same commands as players and know where your base is.
          </p>
        </section>
      </div>

      {/* Sticky so the start button is always one tap away (above the phone tab bar, 4rem). */}
      <div className="sticky bottom-[calc(4rem+env(safe-area-inset-bottom))] z-10 -mx-4 flex items-center justify-between gap-3 border-t border-slate-700/80 bg-[#070b10]/95 px-4 py-3 backdrop-blur md:bottom-0">
        {/* Phones: nation over battlefield + AI count (two short lines), so the AI count is never cut off. */}
        <p className="flex min-w-0 flex-col text-sm leading-tight text-slate-300 sm:block sm:truncate">
          <span className="truncate font-semibold text-slate-100">{isCountryId(countryId) ? getCountry(countryId).name : 'Random'}</span>
          <span className="truncate text-xs sm:text-sm">
            <span className="hidden sm:inline"> · </span>
            {shown.length} AI · {map.name}
          </span>
        </p>
        <button
          type="button"
          onClick={start}
          data-sfx="confirm"
          disabled={starting}
          className="min-h-[52px] shrink-0 rounded-sm bg-[var(--cta)] px-4 font-mono text-sm font-bold uppercase tracking-[0.16em] text-[var(--on-cta)] sm:px-6 sm:tracking-[0.24em] hover:bg-[var(--cta-hover)] disabled:opacity-50"
        >
          {starting ? 'Deploying…' : 'Start skirmish'}
        </button>
      </div>
    </div>
  );
}
