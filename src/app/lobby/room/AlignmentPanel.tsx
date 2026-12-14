'use client';

import SlotGlyph from '@/app/components/SlotGlyph';
import type { RoomDiplomacy } from '@/shared/types';
import { DIPLOMACY_LABELS, countryName, type AlignmentVM } from '../model';
import InlineError from '../ui/InlineError';
import Stencil from '../ui/Stencil';
import { BLOC_DISCLAIMER } from './BlocFolder';

type Entry = AlignmentVM['solo'][number];

function NationLine({ e }: { e: Entry }) {
  return (
    <li className="flex items-center gap-2 text-sm">
      <SlotGlyph slot={e.slot} label={`Slot ${e.slot + 1}`} />
      <span className="text-[var(--text-strong)]">{countryName(e.countryId)}</span>
      <span className="text-[12px] text-[var(--text-muted)]">
        {e.ai ? 'AI' : `${e.seats} ${e.seats === 1 ? 'commander' : 'commanders'}`}
      </span>
    </li>
  );
}

/** Starting groups (diplomacy blocs / locked): who starts with whom, and who starts solo over the cap. */
export default function AlignmentPanel({
  preview,
  diplomacy,
  balance,
  isHost,
}: {
  preview: AlignmentVM | null;
  diplomacy: RoomDiplomacy;
  balance: { warn: boolean; max: number; min: number };
  isHost: boolean;
}) {
  if (!preview || (diplomacy !== 'blocs' && diplomacy !== 'locked'))
    return (
      <p className="text-xs text-[var(--text-muted)]">
        Starting alignment is off (diplomacy: {DIPLOMACY_LABELS[diplomacy]}).
      </p>
    );
  const empty = !preview.groups.length && !preview.solo.length && !preview.unaligned.length;
  return (
    <div className="flex flex-col gap-3">
      <Stencil as="h3">Starting alignment</Stencil>
      {!empty && (
        <p className="text-xs text-[var(--text-muted)]">
          {preview.cap <= 1
            ? 'Alliance cap 1: with this few nations, every nation starts on its own.'
            : `Alliance cap ${preview.cap}: at most ${preview.cap} nations per starting group.`}
        </p>
      )}
      {empty && <p className="text-sm text-[var(--text-muted)]">Groups appear when nations are joined.</p>}
      {preview.groups.map((g) => (
        <div key={g.id} className="rounded-sm border border-[var(--line)] bg-[var(--panel-raised)] p-2">
          <p className="mb-1 text-sm font-semibold text-[var(--text-strong)]">{g.name}</p>
          <ul className="flex flex-col gap-1">
            {g.nations.map((e) => (
              <NationLine key={e.countryId} e={e} />
            ))}
          </ul>
        </div>
      ))}
      {preview.solo.length > 0 && (
        <div className="rounded-sm border border-[rgba(125,211,252,0.35)] bg-[var(--info-bg)] p-2">
          <p className="text-sm font-semibold text-[var(--info)]">
            <span aria-hidden>◇ </span>Starts solo (over the cap)
          </p>
          <p className="mb-1 text-xs text-[var(--text-muted)]">Cap {preview.cap}: the highest-slot bloc member starts unaligned.</p>
          <ul className="flex flex-col gap-1">
            {preview.solo.map((e) => (
              <NationLine key={e.countryId} e={e} />
            ))}
          </ul>
        </div>
      )}
      {preview.unaligned.length > 0 && (
        <div className="rounded-sm border border-[var(--line)] p-2">
          <p className="mb-1 text-sm font-semibold text-[var(--text-strong)]">Unaligned at start</p>
          <ul className="flex flex-col gap-1">
            {preview.unaligned.map((e) => (
              <NationLine key={e.countryId} e={e} />
            ))}
          </ul>
        </div>
      )}
      {balance.warn && (
        <InlineError tone="warning" alert={false}>
          Starting groups are uneven ({balance.max} vs {balance.min} commanders; an AI nation counts as one). The host can reorder slots or adjust AI nations.
        </InlineError>
      )}
      {isHost && <p className="text-xs text-[var(--text-muted)]">Slot order decides who starts solo. Reorder below.</p>}
      <p className="text-xs text-[var(--text-muted)]">{BLOC_DISCLAIMER}</p>
    </div>
  );
}
