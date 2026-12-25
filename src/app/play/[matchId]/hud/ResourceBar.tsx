'use client';

import { useEffect, useState, type ReactNode } from 'react';
import Glyph from '@/app/components/icons/Glyph';
import NationEmblem from '@/app/components/NationEmblem';
import { nationAccent } from '@/app/theme/nations';
import type { HudSnapshot } from '../game/controller';
import { ORE_LOW_SECONDS, oreLeftText, powerLineText, trackFunds, type FundsTrack } from '../game/hudText';
import { Figure, HudFact, Meter, STRIP, Ticker, clock, edge } from './ui';

const LOW_POWER = 'Low power: production and construction run at half speed, defences fire at half rate, radar is offline';

/** Funds, power and the clock. Every cell has a fixed width, so nothing beside it ever moves. */
export default function ResourceBar({ hud, nationId, matchLabel, compact = false }: { hud: HudSnapshot; nationId: string; matchLabel: string; compact?: boolean }) {
  const power = powerLineText(hud.powerProduced, hud.powerConsumed, hud.powerPending, hud.powerPendingName ?? null);
  const spare = hud.powerProduced - hud.powerConsumed;
  const max = Math.max(hud.powerProduced, hud.powerConsumed, 1);
  const ore = hud.baseOre;
  const oreShown = !!ore && ore.secondsLeft !== null && (ore.low || ore.secondsLeft < 2 * ORE_LOW_SECONDS);
  const oreLow = oreShown && ore.low;
  const income = `+$${(hud.incomePerMin ?? 0).toLocaleString('en-US')}`;
  if (compact)
    return (
      <div className={`${STRIP} flex h-11 min-w-0 items-center gap-2.5 pl-6 pr-4`} style={edge(nationAccent(nationId))}>
        {!hud.localDefeated && (
          <>
            <div className="flex w-[72px] flex-col gap-0.5">
              <Funds credits={hud.credits} quiet={!!hud.catchUp}>
                <HudFact tone={oreLow ? 'warn' : undefined} className="truncate">
                  {oreLow ? 'Ore is low' : hud.incomePerMin === null ? 'Funds' : `${income}/min`}
                </HudFact>
              </Funds>
            </div>
            <div className="flex w-[62px] flex-col gap-0.5">
              <Figure tone={hud.lowPower ? 'err' : undefined}>
                {hud.powerConsumed}/{hud.powerProduced}
              </Figure>
              <HudFact tone={hud.lowPower ? 'err' : undefined} className="truncate">
                {hud.lowPower ? 'Low power' : hud.powerProduced === 0 ? 'No power' : 'Power'}
              </HudFact>
            </div>
          </>
        )}
        <div className="flex w-[40px] flex-col gap-0.5">
          <Figure>{clock(hud.elapsedSeconds)}</Figure>
          <HudFact className="truncate">{hud.speedPct !== 100 ? `${hud.speedPct / 100}x` : 'Time'}</HudFact>
        </div>
      </div>
    );
  return (
    <div className={`${STRIP} flex h-[56px] items-center gap-3.5 pl-6 pr-5`} style={edge(nationAccent(nationId))}>
      <div className="flex items-center" title={`${hud.countryName}: ${hud.passiveDetail}`}>
        <NationEmblem nation={nationId} size={28} />
        <span className="sr-only">{hud.countryName}</span>
      </div>
      {!hud.localDefeated && (
        <>
          <div className="flex w-[138px] flex-col gap-0.5" title={oreShown ? `${oreLeftText(ore.secondsLeft!, ore.credits)}. Expand to fresh ore before it runs out.` : 'Harvest income over the last minute'}>
            <Funds credits={hud.credits} quiet={!!hud.catchUp} />
            <HudFact tone={oreLow ? 'warn' : undefined} className="truncate">
              {oreLow
                ? ore.credits === 0
                  ? 'Ore nearby is used up'
                  : `Ore left: about ${Math.max(1, Math.round(ore.secondsLeft! / 60))} min`
                : hud.incomePerMin === null
                  ? 'Income: measuring'
                  : `${income} a minute`}
            </HudFact>
          </div>
          <div className="flex w-[146px] flex-col gap-[5px]" title={hud.lowPower ? LOW_POWER : `Power ${power.grid}${power.pending ? `, ${power.pending}` : ''}`}>
            <div className="flex items-center gap-1.5">
              <Glyph id="power" className={`-ml-0.5 h-[18px] w-[18px] ${hud.lowPower ? 'text-[var(--err)]' : 'text-[var(--ok)]'}`} />
              <Figure className="text-[24px]">
                <span className="sr-only">Power </span>
                {hud.powerConsumed}/{hud.powerProduced}
              </Figure>
              <Meter share={Math.min(hud.powerConsumed, hud.powerProduced) / max} tone={hud.lowPower ? 'err' : 'ok'} className="ml-auto w-14" />
            </div>
            <HudFact tone={hud.lowPower ? 'err' : undefined} className="truncate">
              {hud.lowPower ? 'Low power: half speed' : hud.powerPending ? `${hud.powerPending > 0 ? '+' : '−'}${Math.abs(hud.powerPending)} when it is built` : hud.powerProduced === 0 ? 'No power yet' : `${spare} to spare`}
            </HudFact>
          </div>
        </>
      )}
      <div className="flex w-[46px] flex-col gap-[5px]" title={matchLabel}>
        <Figure className="text-[24px]">{clock(hud.elapsedSeconds)}</Figure>
        <HudFact className="truncate">{hud.speedPct !== 100 ? `Speed ${hud.speedPct / 100}x` : 'Time'}</HudFact>
      </div>
    </div>
  );
}

/** The balance, with what just came in or went out (a payout is visible with sound off): beside it, or for its moment in place of the line under it (`children`). */
function Funds({ credits, quiet, children }: { credits: number; quiet: boolean; children?: ReactNode }) {
  const [track, setTrack] = useState<FundsTrack>({ prev: credits, quiet, chip: null });
  const next = trackFunds(track, credits, quiet);
  if (next !== track) setTrack(next);
  const chip = next.chip;
  useEffect(() => {
    if (!chip) return;
    const t = setTimeout(() => setTrack((s) => (s.chip === chip ? { ...s, chip: null } : s)), 1400);
    return () => clearTimeout(t);
  }, [chip]);
  const change = chip && (
    <Figure size="s" tone={chip.delta > 0 ? 'ok' : 'dim'} key={chip.n} aria-hidden className="hud-chip">
      {chip.delta > 0 ? '+' : '−'}
      {Math.abs(chip.delta).toLocaleString('en-US')}
    </Figure>
  );
  const balance = (
    <Figure size={children ? 'm' : 'l'}>
      <span className="sr-only">Funds </span>$<Ticker value={credits} />
    </Figure>
  );
  if (children)
    return (
      <>
        {balance}
        <span className="grid h-4 items-end">
          <span className={`[grid-area:1/1] flex min-w-0 ${chip ? 'opacity-0' : ''}`}>{children}</span>
          {chip && <span className="[grid-area:1/1] -translate-y-[3px]">{change}</span>}
        </span>
      </>
    );
  return (
    <div className="flex items-baseline gap-2">
      {balance}
      {change}
    </div>
  );
}
