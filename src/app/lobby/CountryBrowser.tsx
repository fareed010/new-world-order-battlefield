'use client';

import { useState, type KeyboardEvent } from 'react';
import {
  COUNTRY_IDS,
  describePassive,
  getCountry,
  getCountryTechTree,
  type SuperweaponDefinition,
} from '@/config/countries';
import { BASE_UNITS, SUBTILES_PER_TILE, isBaseUnitId } from '@/config/units';
import { TICK_RATE_HZ, type CountryId } from '@/shared/types';

export interface CountryBrowserProps {
  /** Country the local player has locked in (null if none / not in a room). */
  lockedCountryId: CountryId | null;
  /** countryId -> names of *other* players that locked it. */
  pickedBy: Record<CountryId, string[]>;
  /** When true, countries picked by others cannot be locked. */
  uniqueCountries: boolean;
  /** Whether the lock-in button is usable at all (in a room, not ready, connected). */
  canLock: boolean;
  /** Why lock-in is unavailable, shown when canLock is false. */
  lockHint: string | null;
  onLock: (countryId: CountryId) => void;
}

function unitName(id: string, fallbackTree: ReturnType<typeof getCountryTechTree>): string {
  if (isBaseUnitId(id)) return BASE_UNITS[id].name;
  return fallbackTree.units[id]?.name ?? id;
}

/** Display-only conversion: subtiles per tick -> tiles per second. */
function tilesPerSecond(speed: number): string {
  return ((speed * TICK_RATE_HZ) / SUBTILES_PER_TILE).toFixed(1);
}

function superweaponDetail(sw: SuperweaponDefinition): string {
  const charge = `${Math.round(sw.chargeTicks / TICK_RATE_HZ / 60)} min charge`;
  switch (sw.kind) {
    case 'strike':
      return `${sw.damage} damage · radius ${sw.radiusTiles} · ${charge}`;
    case 'damage_over_time':
      return `${sw.damagePerTick}/tick for ${(sw.durationTicks / TICK_RATE_HZ).toFixed(0)}s · radius ${sw.radiusTiles} · ${charge}`;
    case 'spawn':
      return `Drops ${sw.units.reduce((n, u) => n + u.count, 0)} units · ${charge}`;
  }
}

export default function CountryBrowser({
  lockedCountryId,
  pickedBy,
  uniqueCountries,
  canLock,
  lockHint,
  onLock,
}: CountryBrowserProps) {
  const [index, setIndex] = useState(() => {
    const i = lockedCountryId ? COUNTRY_IDS.indexOf(lockedCountryId as (typeof COUNTRY_IDS)[number]) : -1;
    return i >= 0 ? i : 0;
  });
  const step = (d: number) => setIndex((i) => (i + d + COUNTRY_IDS.length) % COUNTRY_IDS.length);

  const id = COUNTRY_IDS[index];
  const country = getCountry(id);
  const tree = getCountryTechTree(id);
  const exclusives = tree.unitIds.map((u) => tree.units[u]).filter((u) => u.exclusive);
  const takenByOthers = uniqueCountries && (pickedBy[id]?.length ?? 0) > 0;
  const isMine = lockedCountryId === id;

  let lockLabel = 'Lock in';
  let lockDisabled = !canLock;
  let reason = canLock ? null : lockHint;
  if (isMine) {
    lockLabel = 'Locked in';
    lockDisabled = true;
    reason = null;
  } else if (takenByOthers) {
    lockDisabled = true;
    reason = `Taken by ${pickedBy[id].join(', ')}`;
  } else if (lockedCountryId && canLock) {
    lockLabel = 'Switch to this country';
  }

  const onKeyDown = (e: KeyboardEvent<HTMLElement>) => {
    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      step(-1);
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      step(1);
    }
  };

  return (
    <section
      aria-label="Country selection"
      tabIndex={0}
      onKeyDown={onKeyDown}
      className="flex flex-col gap-4 rounded-sm border border-teal-500/20 bg-slate-950/70 p-4 outline-none focus-visible:border-teal-400/60"
    >
      <header className="flex items-center justify-between">
        <h2 className="font-mono text-xs uppercase tracking-[0.3em] text-teal-300/80">Choose your nation</h2>
        <span className="font-mono text-[10px] uppercase tracking-widest text-slate-500">← → to browse</span>
      </header>

      {/* Card strip */}
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {COUNTRY_IDS.map((cid, i) => {
          const c = getCountry(cid);
          const others = pickedBy[cid] ?? [];
          const taken = uniqueCountries && others.length > 0;
          const active = i === index;
          return (
            <button
              key={cid}
              type="button"
              onClick={() => setIndex(i)}
              aria-pressed={active}
              className={`group relative flex flex-col items-start gap-1 overflow-hidden rounded-sm border px-3 py-2 text-left transition ${
                active
                  ? 'border-teal-300/70 bg-teal-400/10'
                  : 'border-slate-700/70 bg-slate-900/60 hover:border-slate-500'
              } ${taken ? 'opacity-60' : ''}`}
            >
              <span className="absolute inset-y-0 left-0 w-1" style={{ backgroundColor: c.color }} />
              <span className="pl-1 text-sm font-semibold text-slate-100">{c.name}</span>
              <span className="pl-1 font-mono text-[10px] uppercase tracking-wider text-slate-400">{c.passiveName}</span>
              <span className="flex flex-wrap gap-1 pl-1">
                {lockedCountryId === cid && (
                  <span className="rounded-sm bg-emerald-500/20 px-1 font-mono text-[9px] uppercase text-emerald-300">You</span>
                )}
                {others.length > 0 && (
                  <span
                    className={`rounded-sm px-1 font-mono text-[9px] uppercase ${
                      taken ? 'bg-rose-500/20 text-rose-300' : 'bg-slate-600/30 text-slate-300'
                    }`}
                  >
                    {taken ? 'Taken' : `Also: ${others.join(', ')}`}
                  </span>
                )}
              </span>
            </button>
          );
        })}
      </div>

      {/* Detail panel */}
      <div className="grid gap-4 border-t border-slate-800 pt-4 lg:grid-cols-[1fr_1fr]">
        <div className="flex flex-col gap-3">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => step(-1)}
              aria-label="Previous country"
              className="h-8 w-8 rounded-sm border border-slate-700 font-mono text-slate-300 hover:border-teal-400 hover:text-teal-200"
            >
              ‹
            </button>
            <div className="flex-1">
              <h3 className="text-2xl font-bold tracking-tight" style={{ color: country.color }}>
                {country.name}
              </h3>
              <p className="text-sm italic text-slate-400">{country.tagline}</p>
            </div>
            <button
              type="button"
              onClick={() => step(1)}
              aria-label="Next country"
              className="h-8 w-8 rounded-sm border border-slate-700 font-mono text-slate-300 hover:border-teal-400 hover:text-teal-200"
            >
              ›
            </button>
          </div>

          {country.passives.map((passive, i) => (
            <div key={passive.name}>
              <h4 className="font-mono text-[10px] uppercase tracking-[0.25em] text-amber-300/80">
                Passive {i + 1} · {passive.name}
              </h4>
              <p className="mt-0.5 text-xs italic text-slate-400">{passive.description}</p>
              <ul className="mt-1 space-y-0.5 text-sm text-slate-300">
                {describePassive(passive).map((line) => (
                  <li key={line} className="before:mr-2 before:text-teal-400 before:content-['▸']">
                    {line}
                  </li>
                ))}
              </ul>
            </div>
          ))}

          <div>
            <h4 className="font-mono text-[10px] uppercase tracking-[0.25em] text-amber-300/80">
              Superweapon · {tree.superweapon.name}
            </h4>
            <p className="mt-1 text-sm text-slate-300">{tree.superweapon.description}</p>
            <p className="mt-0.5 font-mono text-xs text-slate-500">{superweaponDetail(tree.superweapon)}</p>
          </div>

          <div>
            <h4 className="font-mono text-[10px] uppercase tracking-[0.25em] text-amber-300/80">Starting force</h4>
            <p className="mt-1 text-sm text-slate-300">
              {tree.startingUnits.map((su) => `${su.count}× ${unitName(su.unitTypeId, tree)}`).join(' · ')}
            </p>
            <p className="font-mono text-xs text-slate-500">{tree.economy.startingCredits} starting credits</p>
          </div>
        </div>

        <div className="flex flex-col gap-3">
          <h4 className="font-mono text-[10px] uppercase tracking-[0.25em] text-amber-300/80">Exclusive units</h4>
          {exclusives.map((u) => (
            <div key={u.id} className="rounded-sm border border-slate-700/70 bg-slate-900/60 p-3">
              <div className="flex items-baseline justify-between gap-2">
                <span className="font-semibold text-slate-100">{u.name}</span>
                <span className="font-mono text-[10px] uppercase text-slate-400">{u.category}</span>
              </div>
              {u.replaces && (
                <p className="font-mono text-[10px] uppercase tracking-wider text-rose-300/80">
                  Replaces {unitName(u.replaces, tree)}
                </p>
              )}
              <p className="mt-1 text-xs text-slate-400">{u.description}</p>
              <dl className="mt-2 grid grid-cols-3 gap-x-3 gap-y-1 font-mono text-xs">
                <Stat label="Cost" value={`$${u.cost}`} />
                <Stat label="HP" value={u.hp} />
                <Stat label="Armor" value={u.armor} />
                <Stat label="Speed" value={`${tilesPerSecond(u.speed)} t/s`} />
                <Stat label="Damage" value={u.weapon ? u.weapon.damage : '—'} />
                <Stat label="Range" value={u.weapon ? u.weapon.rangeTiles : '—'} />
              </dl>
              {u.appliedModifiers.length > 0 && (
                <p className="mt-1 text-[10px] text-teal-300/70">Includes: {u.appliedModifiers.join(', ')}</p>
              )}
            </div>
          ))}

          <div className="mt-auto flex flex-col gap-1">
            <button
              type="button"
              disabled={lockDisabled}
              onClick={() => onLock(id)}
              className={`rounded-sm border px-4 py-2 font-mono text-sm uppercase tracking-[0.2em] transition ${
                isMine
                  ? 'border-emerald-400/60 bg-emerald-500/15 text-emerald-200'
                  : 'border-teal-400/60 bg-teal-500/15 text-teal-100 hover:bg-teal-500/30 disabled:cursor-not-allowed disabled:border-slate-700 disabled:bg-transparent disabled:text-slate-500'
              }`}
            >
              {lockLabel}
            </button>
            {reason && <p className="text-center font-mono text-[10px] uppercase text-slate-500">{reason}</p>}
          </div>
        </div>
      </div>
    </section>
  );
}

function Stat({ label, value }: { label: string; value: string | number }) {
  return (
    <div className="flex flex-col">
      <dt className="text-[9px] uppercase tracking-wider text-slate-500">{label}</dt>
      <dd className="text-slate-200">{value}</dd>
    </div>
  );
}
