'use client';

import { useState } from 'react';
import type { RoomSettings } from '@/shared/types';
import Button from '../ui/Button';
import Segmented from '../ui/Segmented';
import AnchoredError from '../ui/AnchoredError';
import { firstAiCandidate } from '../model';

type Preset = 'ffa' | 'blocs' | 'coop';

function presetSettings(p: Preset): Partial<RoomSettings> {
  if (p === 'blocs') return { diplomacy: 'blocs', partnerMode: 'bonus' };
  if (p === 'coop') {
    const ai = firstAiCandidate();
    return ai ? { aiNations: [{ countryId: ai, difficulty: 'normal' }] } : {};
  }
  return {};
}

/** Open a new room with a preset. */
export default function CreateRoomCard({
  disabled,
  busy,
  onCreate,
}: {
  disabled: boolean;
  busy: boolean;
  onCreate: (settings: Partial<RoomSettings>) => void;
}) {
  const [preset, setPreset] = useState<Preset>('ffa');
  return (
    <div className="flex flex-col gap-3" role="group" aria-labelledby="create-title">
      <h2 id="create-title" className="text-base font-semibold text-[var(--text-strong)]">
        Open a briefing
      </h2>
      <Segmented<Preset>
        label="Room type"
        layout="card"
        value={preset}
        onChange={setPreset}
        options={[
          { value: 'ffa', label: 'Free-for-all', description: 'Every nation for itself.' },
          { value: 'blocs', label: 'Starting blocs', description: 'Nations start in their bloc; alliances can change.' },
          { value: 'coop', label: 'Co-op vs AI', description: 'Human nations against one AI nation.' },
        ]}
      />
      <Button
        id="entry-create"
        variant="primary"
        size="lg"
        unavailable={disabled}
        busy={busy}
        busyText="Opening…"
        onClick={() => onCreate(presetSettings(preset))}
      >
        Open briefing
      </Button>
      <p className="text-xs text-[var(--text-muted)]">The host can change every setting in the room.</p>
      <AnchoredError anchor="entry-create" />
    </div>
  );
}
