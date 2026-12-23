'use client';

import { useState } from 'react';
import { AI_DIFFICULTY_IDS, type AIDifficultyId, type AINationSetting, type CountryId } from '@/shared/types';
import { countryName } from '../model';
import Button from '../ui/Button';
import { Choice } from '@/app/menu/controls';
import { AI_DIFFICULTY_LABEL } from '@/config/aiLabels';

const DIFF_OPTIONS = AI_DIFFICULTY_IDS.map((d) => ({ value: d, label: AI_DIFFICULTY_LABEL[d] }));

/** Host: AI nations with their level; add / remove. A new one is as strong as the last. */
export default function AiNationsEditor({
  ai,
  candidates,
  spawnsLeft,
  onChange,
}: {
  ai: AINationSetting[];
  candidates: CountryId[];
  spawnsLeft: number;
  onChange: (next: AINationSetting[], debounce: boolean) => void;
}) {
  const [pick, setPick] = useState<string>('');
  const chosen = candidates.includes(pick) ? pick : (candidates[0] ?? '');
  const canAdd = spawnsLeft > 0 && !!chosen;
  return (
    <div className="menu-options">
      {ai.map((n, i) => (
        <div key={n.countryId} className="flex items-stretch gap-[5px]">
          <div className="min-w-0 flex-1">
            <Choice<AIDifficultyId>
              label={countryName(n.countryId)}
              value={n.difficulty}
              options={DIFF_OPTIONS}
              onChange={(d) => onChange(ai.map((x, j) => (j === i ? { ...x, difficulty: d } : x)), true)}
            />
          </div>
          <Button variant="secondary" size="sm" className="menu-act-plain" onClick={() => onChange(ai.filter((_, j) => j !== i), false)}>
            Remove<span className="sr-only"> {countryName(n.countryId)}</span>
          </Button>
        </div>
      ))}
      {chosen && (
        <>
          <Choice<string> label="Another nation" value={chosen} options={candidates.map((c) => ({ value: c, label: countryName(c) }))} onChange={setPick} />
          <Button
            id="host-ai"
            className="self-start"
            unavailable={!canAdd}
            aria-describedby={spawnsLeft <= 0 ? 'ai-add-reason' : undefined}
            onClick={() => onChange([...ai, { countryId: chosen, difficulty: ai.at(-1)?.difficulty ?? 'normal' }], false)}
          >
            Add {countryName(chosen)}
          </Button>
          {spawnsLeft <= 0 && (
            <p id="ai-add-reason" className="text-[13px] text-[var(--text-muted)]">
              The battlefield is full.
            </p>
          )}
        </>
      )}
    </div>
  );
}
