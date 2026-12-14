'use client';

import { describePassive, getCountry, getCountryTechTree, type SuperweaponDefinition } from '@/config/countries';
import { getCountryFacts, FACTS_SOURCES, formatGdp } from '@/config/countryFacts';
import { BASE_UNITS, SUBTILES_PER_TILE, isBaseUnitId } from '@/config/units';
import { TICK_RATE_HZ, type CountryId } from '@/shared/types';
import Stencil from '../ui/Stencil';
import UnitSprite from '../ui/UnitSprite';

function unitName(id: string, tree: ReturnType<typeof getCountryTechTree>): string {
  if (isBaseUnitId(id)) return BASE_UNITS[id].name;
  return tree.units[id]?.name ?? id;
}

/** Display-only: subtiles per tick -> tiles per second. */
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

/** Passives, exclusive units, superweapon, support powers and real-world facts of one nation. */
export default function NationIntel({ countryId }: { countryId: CountryId }) {
  const country = getCountry(countryId);
  const tree = getCountryTechTree(countryId);
  const facts = getCountryFacts(countryId);
  const exclusives = tree.unitIds.map((u) => tree.units[u]).filter((u) => u.exclusive);
  return (
    <div className="flex flex-col gap-4 text-sm">
      <div className="grid gap-3 sm:grid-cols-2">
        {country.passives.map((p, i) => (
          <div key={p.name} className="rounded-sm border border-[var(--line)] bg-[var(--panel-solid)] p-3">
            <Stencil as="h4">
              Passive {i + 1} · {p.name}
            </Stencil>
            <p className="mt-1 text-xs text-[var(--text-muted)]">{p.description}</p>
            <ul className="mt-1.5 space-y-0.5">
              {describePassive(p).map((line) => (
                <li key={line} className="before:mr-2 before:text-[var(--accent)] before:content-['▸']">
                  {line}
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>

      <div>
        <Stencil as="h4">Exclusive units</Stencil>
        <div className="mt-1.5 grid gap-2 sm:grid-cols-2">
          {exclusives.map((u) => (
            <div key={u.id} className="rounded-sm border border-[var(--line)] bg-[var(--panel-solid)] p-3">
              <UnitSprite unitId={u.id} size={72} className="mx-auto mb-1" />
              <div className="flex items-baseline justify-between gap-2">
                <span className="font-semibold text-[var(--text-strong)]">{u.name}</span>
                <span className="font-mono text-[11px] uppercase text-[var(--text-muted)]">{u.category}</span>
              </div>
              {u.replaces && <p className="font-mono text-[11px] uppercase text-[var(--text-muted)]">Replaces {unitName(u.replaces, tree)}</p>}
              <p className="mt-1 text-xs text-[var(--text-muted)]">{u.description}</p>
              <dl className="mt-2 grid grid-cols-3 gap-x-3 gap-y-1 font-mono text-xs tabular-nums">
                <Stat label="Cost" value={`$${u.cost}`} />
                <Stat label="HP" value={u.hp} />
                <Stat label="Armor" value={u.armor} />
                <Stat label="Speed" value={`${tilesPerSecond(u.speed)} t/s`} />
                <Stat label="Damage" value={u.weapon ? u.weapon.damage : '—'} />
                <Stat label="Range" value={u.weapon ? u.weapon.rangeTiles : '—'} />
              </dl>
            </div>
          ))}
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <Stencil as="h4">Superweapon · {tree.superweapon.name}</Stencil>
          <p className="mt-1">{tree.superweapon.description}</p>
          <p className="font-mono text-xs text-[var(--text-muted)]">{superweaponDetail(tree.superweapon)}</p>
        </div>
        <div>
          <Stencil as="h4">Support powers</Stencil>
          <ul className="mt-1 space-y-1">
            {tree.supportPowers.map((p) => (
              <li key={p.id}>
                <span className="font-semibold text-[var(--text-strong)]">{p.name}</span>
                <span className="text-[var(--text-muted)]"> · {p.description}</span>
              </li>
            ))}
          </ul>
        </div>
      </div>

      <div>
        <Stencil as="h4">Starting force</Stencil>
        <p className="mt-1">{tree.startingUnits.map((su) => `${su.count}× ${unitName(su.unitTypeId, tree)}`).join(' · ')}</p>
        <p className="font-mono text-xs text-[var(--text-muted)]">{tree.economy.startingCredits} starting credits</p>
      </div>

      {facts && (
        <div className="border-t border-[var(--line)] pt-3">
          <Stencil as="h4">Facts</Stencil>
          <dl className="mt-1.5 grid grid-cols-2 gap-x-3 gap-y-1.5 text-xs sm:grid-cols-4">
            <Fact label="Capital" value={facts.capital} />
            <Fact label="Population" value={facts.population} mono />
            {facts.gdp !== null && <Fact label="GDP" value={formatGdp(facts.gdp)} mono />}
            <Fact label="Land area" value={facts.landArea} mono />
          </dl>
          <p className="mt-2 text-xs text-[var(--text-muted)]">{facts.terrain}</p>
          <p className="mt-1 text-xs text-[var(--text-muted)]">Grounded in: {facts.groundedIn}</p>
          <p className="mt-2 text-[11px] text-[var(--text-muted)]">Sources: {FACTS_SOURCES}</p>
        </div>
      )}
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string | number }) {
  return (
    <div className="flex flex-col">
      <dt className="text-[11px] uppercase tracking-wider text-[var(--text-muted)]">{label}</dt>
      <dd className="text-[var(--text-strong)]">{value}</dd>
    </div>
  );
}

function Fact({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  return (
    <div>
      <dt className="text-[var(--text-muted)]">{label}</dt>
      <dd className={`text-[var(--text-strong)] ${mono ? 'font-mono tabular-nums' : ''}`}>{value}</dd>
    </div>
  );
}
