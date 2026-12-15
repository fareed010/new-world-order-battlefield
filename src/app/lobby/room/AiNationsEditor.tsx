'use client';

import { useState } from 'react';
import NationEmblem from '@/app/components/NationEmblem';
import { getCountry, isCountryId } from '@/config/countries';
import { AI_DIFFICULTY_IDS, type AIDifficultyId, type AINationSetting, type CountryId } from '@/shared/types';
import { countryName } from '../model';
import Button from '../ui/Button';
import Segmented from '../ui/Segmented';
import { AI_DIFFICULTY_LABEL } from '@/config/aiLabels';

const DIFF_OPTIONS = AI_DIFFICULTY_IDS.map((d) => ({ value: d, label: AI_DIFFICULTY_LABEL[d] }));

/** Host: AI nations with difficulty; add / remove. */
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
  const [diff, setDiff] = useState<AIDifficultyId>('normal');
  const chosen = candidates.includes(pick) ? pick : (candidates[0] ?? '');
  const canAdd = spawnsLeft > 0 && !!chosen;
  return (
    <div className="flex flex-col gap-3">
      {ai.length === 0 ? (
        <p className="text-sm text-[var(--text-muted)]">No AI nations. Add one to fill the map or to play co-op.</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {ai.map((n, i) => (
            <li key={n.countryId} className="flex flex-col gap-2 rounded-sm border border-[var(--line)] bg-[var(--panel-raised)] p-2">
              <div className="flex items-center gap-2">
                <NationEmblem color={isCountryId(n.countryId) ? getCountry(n.countryId).color : '#64748B'} size={22} />
                <span className="flex-1 text-sm font-semibold text-[var(--text-strong)]">{countryName(n.countryId)}</span>
                <Button variant="ghost" size="sm" onClick={() => onChange(ai.filter((_, j) => j !== i), false)}>
                  <span aria-hidden>✕</span>
                  <span className="sr-only">Remove {countryName(n.countryId)}</span>
                </Button>
              </div>
              <Segmented<AIDifficultyId>
                label={`${countryName(n.countryId)} difficulty`}
                value={n.difficulty}
                size="sm"
                options={DIFF_OPTIONS}
                onChange={(d) => onChange(ai.map((x, j) => (j === i ? { ...x, difficulty: d } : x)), true)}
              />
            </li>
          ))}
        </ul>
      )}
      {candidates.length > 0 && (
        <div className="flex flex-col gap-2 rounded-sm border border-dashed border-[var(--line-strong)] p-2">
          <label htmlFor="ai-add" className="text-sm font-semibold text-[var(--text-strong)]">
            Add AI nation
          </label>
          <select
            id="ai-add"
            value={chosen}
            onChange={(e) => setPick(e.target.value)}
            className="min-h-[44px] rounded-sm border border-[var(--line-strong)] bg-[var(--panel-solid)] px-3 text-[16px] text-[var(--text-strong)]"
          >
            {candidates.map((c) => (
              <option key={c} value={c}>
                {countryName(c)}
              </option>
            ))}
          </select>
          <Segmented<AIDifficultyId> label="New AI difficulty" value={diff} size="sm" options={DIFF_OPTIONS} onChange={setDiff} />
          <Button
            id="host-ai"
            variant="secondary"
            unavailable={!canAdd}
            aria-describedby={spawnsLeft <= 0 ? 'ai-add-reason' : undefined}
            onClick={() => onChange([...ai, { countryId: chosen, difficulty: diff }], false)}
          >
            Add
          </Button>
          {spawnsLeft <= 0 && (
            <p id="ai-add-reason" className="text-xs text-[var(--text-muted)]">
              Map has no spawn left for another nation.
            </p>
          )}
        </div>
      )}
    </div>
  );
}
