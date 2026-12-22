'use client';

import { useEffect, useState } from 'react';
import Glyph from '@/app/components/icons/Glyph';
import NationEmblem from '@/app/components/NationEmblem';
import { nationAccent } from '@/app/theme/nations';
import type { HudSnapshot } from '../game/controller';
import { ORE_LOW_SECONDS, oreLeftText, powerLineText, trackFunds, type FundsTrack } from '../game/hudText';
import { PANEL, clock } from './ui';

const LOW_POWER = 'Low power: production and construction run at half speed, defences fire at half rate, radar is offline';

/** Funds, power and the clock. Every cell has a fixed width, so nothing beside it ever moves. */
export default function ResourceBar({ hud, nationId, matchLabel, compact = false }: { hud: HudSnapshot; nationId: string; matchLabel: string; compact?: boolean }) {
  const power = powerLineText(hud.powerProduced, hud.powerConsumed, hud.powerPending, hud.powerPendingName ?? null);
  const spare = hud.powerProduced - hud.powerConsumed;
  const max = Math.max(hud.powerProduced, hud.powerConsumed, 1);
  const ore = hud.baseOre;
  const oreShown = !!ore && ore.secondsLeft !== null && (ore.low || ore.secondsLeft < 2 * ORE_LOW_SECONDS);
  if (compact)
    return (
      <div className={`${PANEL} flex h-11 min-w-0 items-stretch border-t-2 text-[11px] leading-[13px]`} style={{ borderTopColor: nationAccent(nationId) }}>
        {!hud.localDefeated && (
          <>
            <div className="relative flex w-[92px] flex-col justify-center border-r border-[var(--line)] px-2">
              <Funds credits={hud.credits} quiet={!!hud.catchUp} compact />
              <span className={`truncate ${oreShown && ore.low ? 'text-[var(--warn)]' : 'text-[var(--text-muted)]'}`}>
                {oreShown && ore.low ? 'Ore running out' : hud.incomePerMin === null ? 'Funds' : `+$${hud.incomePerMin.toLocaleString('en-US')}/min`}
              </span>
            </div>
            <div className="flex w-[84px] flex-col justify-center border-r border-[var(--line)] px-2">
              <span className="font-mono text-[14px] font-semibold leading-[18px] tabular-nums text-[var(--text-strong)]">
                {hud.powerConsumed}/{hud.powerProduced}
              </span>
              <span className={`truncate ${hud.lowPower ? 'font-semibold text-[var(--err)]' : 'text-[var(--text-muted)]'}`}>{hud.lowPower ? 'Low power' : hud.powerProduced === 0 ? 'No power' : 'Power OK'}</span>
            </div>
          </>
        )}
        <div className="flex w-[56px] flex-col justify-center px-2">
          <span className="font-mono text-[14px] font-semibold leading-[18px] tabular-nums text-[var(--text-strong)]">{clock(hud.elapsedSeconds)}</span>
          <span className="truncate text-[var(--text-muted)]">{hud.speedPct !== 100 ? `${hud.speedPct / 100}x` : 'Time'}</span>
        </div>
      </div>
    );
  return (
    <div className={`${PANEL} flex h-[52px] items-stretch border-t-2`} style={{ borderTopColor: nationAccent(nationId) }}>
      <div className="flex w-11 items-center justify-center border-r border-[var(--line)]" title={`${hud.countryName}: ${hud.passiveDetail}`}>
        <NationEmblem nation={nationId} size={26} />
        <span className="sr-only">{hud.countryName}</span>
      </div>
      {!hud.localDefeated && (
        <>
          <div className="flex w-[186px] flex-col justify-center border-r border-[var(--line)] px-2.5">
            <Funds credits={hud.credits} quiet={!!hud.catchUp} />
            <div
              className={`truncate text-[12px] leading-[14px] ${oreShown && ore.low ? 'text-[var(--warn)]' : 'text-[var(--text-muted)]'}`}
              title={oreShown ? `${oreLeftText(ore.secondsLeft!, ore.credits)}. Expand to fresh ore before it runs out.` : 'Harvest income over the last minute'}
            >
              {oreShown && ore.low ? (
                ore.credits === 0 ? 'Ore nearby is used up' : `Ore left: about ${Math.max(1, Math.round(ore.secondsLeft! / 60))} min`
              ) : hud.incomePerMin === null ? (
                'Income: measuring'
              ) : (
                <>
                  <span className="font-mono tabular-nums">+${hud.incomePerMin.toLocaleString('en-US')}</span> a minute
                </>
              )}
            </div>
          </div>
          <div className="flex w-[186px] flex-col justify-center gap-1 border-r border-[var(--line)] px-2.5" title={hud.lowPower ? LOW_POWER : `Power ${power.grid}${power.pending ? `, ${power.pending}` : ''}`}>
            <div className="flex items-center gap-1.5 leading-none">
              <Glyph id="power" className={`h-4 w-4 ${hud.lowPower ? 'text-[var(--err)]' : 'text-[var(--ok)]'}`} />
              <span className="font-mono text-[14px] font-semibold tabular-nums text-[var(--text-strong)]">
                {hud.powerConsumed}/{hud.powerProduced}
              </span>
              <span aria-hidden className="relative ml-auto h-1.5 w-14 bg-[var(--line)]">
                <span className={`absolute inset-y-0 left-0 ${hud.lowPower ? 'bg-[var(--err)]' : 'bg-[var(--ok)]'}`} style={{ width: `${(Math.min(hud.powerConsumed, hud.powerProduced) / max) * 100}%` }} />
              </span>
            </div>
            <div className={`truncate text-[12px] leading-[14px] ${hud.lowPower ? 'font-semibold text-[var(--err)]' : 'text-[var(--text-muted)]'}`}>
              {hud.lowPower ? 'Low power: half speed' : power.pending ? power.pending : hud.powerProduced === 0 ? 'No power yet' : `Power OK, ${spare} spare`}
            </div>
          </div>
        </>
      )}
      <div className="flex w-[84px] flex-col justify-center px-2.5" title={matchLabel}>
        <span className="font-mono text-[14px] font-semibold leading-[18px] tabular-nums text-[var(--text-strong)]">{clock(hud.elapsedSeconds)}</span>
        <span className="truncate text-[12px] leading-[14px] text-[var(--text-muted)]">{hud.speedPct !== 100 ? `Speed ${hud.speedPct / 100}x` : matchLabel}</span>
      </div>
    </div>
  );
}

/** The balance, with a chip for what just came in or went out (a payout is visible with sound off). */
function Funds({ credits, quiet, compact = false }: { credits: number; quiet: boolean; compact?: boolean }) {
  const [track, setTrack] = useState<FundsTrack>({ prev: credits, quiet, chip: null });
  const next = trackFunds(track, credits, quiet);
  if (next !== track) setTrack(next);
  const chip = next.chip;
  useEffect(() => {
    if (!chip) return;
    const t = setTimeout(() => setTrack((s) => (s.chip === chip ? { ...s, chip: null } : s)), 1400);
    return () => clearTimeout(t);
  }, [chip]);
  return (
    <div className={`flex items-baseline gap-2 ${compact ? 'leading-[18px]' : 'leading-[26px]'}`}>
      <span className={`font-mono ${compact ? 'text-[15px]' : 'text-[24px]'} font-semibold tabular-nums text-[var(--text-strong)]`}>
        <span className="sr-only">Funds </span>${credits.toLocaleString('en-US')}
      </span>
      {chip && (
        <span key={chip.n} aria-hidden className={`funds-chip ${compact ? 'absolute left-2 top-full bg-[var(--panel-solid)] px-1' : ''} font-mono text-[12px] font-semibold tabular-nums ${chip.delta > 0 ? 'text-[var(--ok)]' : 'text-[var(--err)]'}`}>
          {chip.delta > 0 ? '+' : '−'}
          {Math.abs(chip.delta).toLocaleString('en-US')}
        </span>
      )}
    </div>
  );
}
