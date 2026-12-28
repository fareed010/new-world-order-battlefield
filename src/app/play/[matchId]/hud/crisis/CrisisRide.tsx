'use client';

import type { CrisisHud } from '../../game/theatre/desk';
import { Figure, HudFact, HudLabel, edge } from '../ui';
import { NextLine, Pressed } from './ChairDeck';
import CrisisTop from './CrisisTop';

const LINE = 'hud-fade flex min-h-7 max-w-full items-center gap-2 py-0.5 pl-3 pr-10';

/**
 * The war while the player rides: both wills, the clock, his side's aim, the next strike to arrive, the last word of the talk,
 * and the next step of his chair. Everything else waits on the map.
 */
export default function CrisisRide({ crisis, touch, onNext }: { crisis: CrisisHud; touch: boolean; onNext: () => void }) {
  const { aim } = crisis;
  const next = crisis.incoming[0];
  const report = crisis.reports.at(-1);
  const said = crisis.lines.at(-1);
  return (
    <section aria-label="The war" className="flex w-full flex-col items-start gap-1">
      <CrisisTop crisis={crisis} compact />
      {aim && (
        <p className={LINE} title={aim.how}>
          <HudFact className="text-[17px] text-[var(--text-strong)]">
            {aim.name} {Math.round(aim.share * 100)}%<span className={aim.now.met ? 'text-[var(--ok)]' : 'text-[var(--warn)]'}>: {aim.now.short}</span>
          </HudFact>
        </p>
      )}
      {next && (
        <p role="status" className="hud-note flex w-full items-center gap-2" style={edge('var(--err)')}>
          <HudLabel tone="err" className="shrink-0">
            {next.what}
          </HudLabel>
          <span className="min-w-0 flex-1 truncate">to {next.place}</span>
          <Figure tone="err">{next.seconds} s</Figure>
        </p>
      )}
      {report && (
        <p role="status" className="hud-note w-full short:hidden" style={edge(`var(--${report.tone})`)}>
          {report.text}
        </p>
      )}
      {said && (
        <p className="line-clamp-2 max-w-full bg-[var(--plate)] px-2.5 py-1 text-[14px] leading-snug text-[var(--text)] short:hidden">
          {said.who && <HudLabel className="text-[var(--info)]">{said.who}: </HudLabel>}
          {said.text}
        </p>
      )}
      {crisis.next && <Pressed answer={crisis.answer} className="max-w-full"><NextLine next={crisis.next} touch={touch} k={touch ? '' : 'Z'} className="max-w-full" onPress={onNext} /></Pressed>}
    </section>
  );
}
