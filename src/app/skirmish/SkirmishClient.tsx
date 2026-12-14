'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { COUNTRY_IDS, getCountry } from '@/config/countries';
import { MAP_CATALOG, getMapCatalogEntry } from '@/config/maps/catalog';
import type { AIDifficulty } from '@/engine';
import { createSkirmish, type SkirmishOpponent } from '@/lib/skirmish';
import AudioSettingsButton from '@/app/audio/AudioSettingsButton';
import MenuMusic from '@/app/audio/MenuMusic';

const DIFFICULTIES: { id: AIDifficulty; label: string; hint: string }[] = [
  { id: 'easy', label: 'Easy', hint: 'Slow decisions, small late waves, no support powers.' },
  { id: 'normal', label: 'Normal', hint: 'Full build order, steady waves, uses powers and superweapon.' },
  { id: 'hard', label: 'Hard', hint: 'Fast decisions, early growing waves, double factories.' },
];

/** Single-player setup: country, map and up to (map seats - 1) AI opponents. Runs fully offline. */
export default function SkirmishClient() {
  const router = useRouter();
  const [countryId, setCountryId] = useState<string>(COUNTRY_IDS[0]);
  const [mapId, setMapId] = useState<string>('random');
  const [opponents, setOpponents] = useState<SkirmishOpponent[]>([{ countryId: 'random', difficulty: 'normal' }]);
  const [starting, setStarting] = useState(false);

  const map = getMapCatalogEntry(mapId);
  const maxOpponents = Math.max(1, map.maxPlayers - 1);
  const shown = opponents.slice(0, maxOpponents);

  const updateOpponent = (i: number, patch: Partial<SkirmishOpponent>) =>
    setOpponents((list) => list.map((o, j) => (j === i ? { ...o, ...patch } : o)));

  const start = () => {
    setStarting(true);
    const s = createSkirmish({ playerName: 'Commander', countryId, mapId, opponents: shown });
    router.push(`/play/${encodeURIComponent(s.config.matchId)}`);
  };

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-5 px-4 py-6">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-teal-500/20 pb-4">
        <div>
          <p className="font-mono text-[10px] uppercase tracking-[0.4em] text-teal-400/70">Single Player</p>
          <h1 className="text-3xl font-black uppercase tracking-tight text-slate-100">Skirmish vs AI</h1>
        </div>
        <div className="flex items-center gap-2">
          <AudioSettingsButton />
          <Link
            href="/lobby"
            className="rounded-sm border border-slate-600 px-3 py-1 font-mono text-xs uppercase tracking-widest text-slate-300 hover:bg-slate-800"
          >
            Multiplayer lobby
          </Link>
        </div>
      </header>
      <MenuMusic scene={starting ? 'off' : 'menu'} />

      <section className="rounded-md border border-slate-700/80 bg-slate-950/70 p-4">
        <h2 className="mb-3 font-mono text-[11px] uppercase tracking-[0.3em] text-teal-300/80">Your country</h2>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4" role="radiogroup" aria-label="Country">
          {COUNTRY_IDS.map((id) => {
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
                  <span className="h-2.5 w-2.5 rounded-full" style={{ background: c.color }} />
                  {c.name}
                </span>
                <span className="mt-0.5 block truncate text-[11px] text-slate-400">{c.passiveName}</span>
              </button>
            );
          })}
        </div>
      </section>

      <div className="grid gap-5 md:grid-cols-2">
        <section className="rounded-md border border-slate-700/80 bg-slate-950/70 p-4">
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

        <section className="rounded-md border border-slate-700/80 bg-slate-950/70 p-4">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="font-mono text-[11px] uppercase tracking-[0.3em] text-teal-300/80">
              Opponents ({shown.length}/{maxOpponents})
            </h2>
            <button
              type="button"
              disabled={shown.length >= maxOpponents}
              onClick={() => setOpponents((l) => [...l.slice(0, maxOpponents), { countryId: 'random', difficulty: 'normal' }])}
              className="rounded-sm border border-teal-500/50 px-2 py-0.5 font-mono text-[10px] uppercase tracking-widest text-teal-200 enabled:hover:bg-teal-500/15 disabled:opacity-40"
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
                  className="rounded-sm border border-slate-700 bg-slate-950 px-1.5 py-0.5 text-xs text-slate-200"
                >
                  <option value="random">Random country</option>
                  {COUNTRY_IDS.map((id) => (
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
                      className={`rounded-sm border px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-wider ${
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
                    className="ml-auto font-mono text-xs text-rose-300/80 hover:text-rose-200"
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

      <div className="flex justify-end">
        <button
          type="button"
          onClick={start}
          data-sfx="confirm"
          disabled={starting}
          className="rounded-sm border border-teal-400 bg-teal-500/20 px-6 py-2 font-mono text-sm font-bold uppercase tracking-[0.3em] text-teal-100 hover:bg-teal-500/30 disabled:opacity-50"
        >
          {starting ? 'Deploying…' : 'Start skirmish'}
        </button>
      </div>
    </div>
  );
}
