'use client';

import ChairSeal from '@/app/components/icons/ChairSeal';
import type { CrisisDesk } from '../../game/theatre/desk';
import type { Panel, Row, RowAct } from '../../game/theatre/panels';
import { Figure, HudButton, HudFact, HudLabel, Meter, PANEL } from '../ui';

function Line({ row, touch, run, onPress, onLight }: { row: Row; touch: boolean; run: (a: RowAct) => void; onPress: (() => void) | null; /** Its mark on the map is lit while the pointer or the focus is on it. */ onLight: (on: boolean) => void }) {
  /** A chair is one line, so that the whole cabinet is seen at once. More presses than two need a line of their own. */
  const inline = row.chair !== undefined && (row.acts?.length ?? 0) <= 2;
  const name = (
    <>
      {row.chair !== undefined && <ChairSeal chair={row.chair} size={18} className={row.tone === 'main' ? 'text-[var(--cta)]' : 'text-[var(--text-muted)]'} />}
      <span className="min-w-0 flex-1">
        <HudLabel tone={row.tone === 'dim' ? undefined : row.tone} className={`block text-[17px] ${inline ? 'leading-[18px]' : 'truncate'}`}>
          {row.title}
        </HudLabel>
        {row.note && <HudFact className={`${row.chair !== undefined && row.acts?.length ? 'line-clamp-1' : 'line-clamp-2'} leading-[15px]`}>{row.note}</HudFact>}
      </span>
      {row.bars && (
        <span className="flex shrink-0 flex-col gap-1">
          {row.bars.map((b) => (
            <span key={b.label} title={b.label}>
              <Meter share={b.share} tone={b.tone} className="w-14" />
            </span>
          ))}
        </span>
      )}
      {row.figure && (
        <Figure size="s" className="min-w-[38px] text-right" tone={row.tone === 'dim' ? undefined : row.tone}>
          {row.figure}
        </Figure>
      )}
    </>
  );
  const box = 'flex w-full min-w-0 items-center gap-2 text-left';
  return (
    <li className={`border-t border-[var(--wash-hover)] first:border-t-0 ${inline ? 'flex items-center gap-2 py-1' : 'py-1.5'}`}>
      {onPress ? (
        <button type="button" onClick={onPress} onPointerEnter={() => onLight(true)} onPointerLeave={() => onLight(false)} onFocus={() => onLight(true)} onBlur={() => onLight(false)} className={`${box} hover:bg-[var(--wash)] ${touch ? 'min-h-11' : 'min-h-8'}`}>
          {name}
        </button>
      ) : (
        <div className={`${box} ${touch ? 'min-h-11' : 'min-h-8'}`}>{name}</div>
      )}
      {!!row.acts?.length && (
        <div className={`flex justify-end gap-0.5 ${inline ? 'shrink-0' : 'mt-1 flex-wrap'}`}>
          {row.acts.map((a) => (
            <HudButton key={a.id} label={a.label} tone={a.tone ?? 'plain'} on={a.on} off={!!a.off} title={a.off ?? undefined} className={`${touch ? 'h-11 min-w-11' : 'h-7'} ${a.tone === 'main' ? 'pl-5 pr-3' : 'px-2.5'}`} onClick={() => run(a)} />
          ))}
        </div>
      )}
    </li>
  );
}

/** What the open card shows: neighbours, money, bases, targets... every list in one form, with its presses in the rows. */
export default function SidePanel({ panel, desk, touch, twoColumns = false, onChange }: { panel: Panel; desk: CrisisDesk; touch: boolean; /** The screen is wide and low: the rows stand side by side. */ twoColumns?: boolean; onChange: () => void }) {
  const run = (a: RowAct) => void desk.run(a.off ? { do: 'why', text: a.off } : a.act);
  return (
    <section aria-label={panel.title} onClick={onChange} className={`${PANEL} hud-solid flex max-h-full min-h-0 w-full flex-col`}>
      <header className={`flex shrink-0 gap-2 pl-3 ${twoColumns ? 'items-center' : 'items-start p-2'}`}>
        <div className={`min-w-0 flex-1 ${twoColumns ? 'flex items-baseline gap-3' : ''}`}>
          <h2 className="hud-label block text-[20px]">{panel.title}</h2>
          {panel.note && <p className="mt-0.5 text-[13px] leading-snug text-[var(--text)]">{panel.note}</p>}
        </div>
        <HudButton icon="close" iconOnly label="Close" className={touch ? 'h-11' : 'h-8'} onClick={() => desk.setPanel(null)} />
      </header>
      {panel.choices?.map((c) => (
        <div key={c.id} role="group" aria-label={c.label} className="flex shrink-0 flex-wrap items-center gap-0.5 px-3 pb-2">
          <HudFact className="w-full">{c.label}</HudFact>
          {c.options.map((o) => (
            <HudButton key={o.id} label={o.label} on={o.on} className={`${touch ? 'h-11' : 'h-7'} flex-1 px-2`} onClick={() => run(o)} />
          ))}
        </div>
      ))}
      <ul className={`min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 ${twoColumns ? 'grid grid-cols-2 gap-x-4 [&>li:nth-child(2)]:border-t-0' : 'pb-2'}`}>
        {panel.rows.map((row) => (
          <Line
            key={row.id}
            row={row}
            touch={touch}
            run={run}
            onLight={(on) => desk.light(on ? (row.at ?? null) : null)}
            onPress={
              row.at
                ? () => desk.pressRow(row.at, row.ids, touch) : null
            }
          />
        ))}
      </ul>
    </section>
  );
}
