'use client';

import { useState } from 'react';
import type { RoomSettings } from '@/shared/types';
import { Choice } from '@/app/menu/controls';
import AnchoredError from '../ui/AnchoredError';
import { coopAiNation } from '../model';
import { selectedNation } from '@/lib/nationChoice';
import { loadProfile } from '@/lib/profile';
import { defaultVsAiDifficulty, loadHistory } from '@/lib/history';

type Preset = 'ffa' | 'blocs' | 'coop';

function presetSettings(p: Preset): Partial<RoomSettings> {
  if (p === 'blocs') return { diplomacy: 'blocs', partnerMode: 'bonus' };
  if (p === 'coop') {
    const history = loadHistory();
    const ai = coopAiNation(selectedNation(loadProfile(), history));
    return ai ? { aiNations: [{ countryId: ai, difficulty: defaultVsAiDifficulty(history) }] } : {};
  }
  return {};
}

/**
 * Open a room of your own: how it is fought and who can find it (docs/player-flows.md D5: friends only at first). The host can
 * change both, and everything else, in the room.
 */
export default function CreateRoomCard({
  disabled,
  unavailableReason,
  onUnavailable,
  busy,
  onCreate,
}: {
  disabled: boolean;
  /** Why opening is unavailable while `disabled` (e.g. the uplink is offline): shown under the button. */
  unavailableReason?: string;
  /** Create was pressed while `disabled`: e.g. toast the reason. */
  onUnavailable?: () => void;
  busy: boolean;
  onCreate: (settings: Partial<RoomSettings>) => void;
}) {
  const [preset, setPreset] = useState<Preset>('ffa');
  const [listed, setListed] = useState(false);
  return (
    <div role="group" aria-labelledby="create-title" className="menu-options">
      <Choice<Preset>
        label="Mode"
        value={preset}
        onChange={setPreset}
        options={[
          { value: 'ffa', label: 'Free-for-all' },
          { value: 'blocs', label: 'Alliances' },
          { value: 'coop', label: 'Co-op vs AI' },
        ]}
      />
      <Choice<boolean>
        id="create-listed"
        label="Open to"
        value={listed}
        onChange={setListed}
        options={[
          { value: false, label: 'Friends' },
          { value: true, label: 'Everyone' },
        ]}
      />
      <button
        id="entry-create"
        type="button"
        data-sfx="confirm"
        aria-disabled={disabled || busy}
        aria-describedby={disabled && unavailableReason ? 'create-unavailable' : undefined}
        onClick={() => {
          if (disabled) return onUnavailable?.();
          if (!busy) onCreate({ ...presetSettings(preset), listed });
        }}
        className="menu-act self-start"
      >
        {busy ? 'Creating…' : 'Create room'}
      </button>
      {disabled && unavailableReason && (
        <p id="create-unavailable" className="text-xs text-[var(--warn)]">
          {unavailableReason}
        </p>
      )}
      <AnchoredError anchor="entry-create" />
    </div>
  );
}
