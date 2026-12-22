'use client';

import { useState } from 'react';
import type { RoomSettings } from '@/shared/types';
import Button from '../ui/Button';
import Segmented from '../ui/Segmented';
import Switch from '../ui/Switch';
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
 * Open a new room with a preset and the "List in Matches" switch (off by default: custom briefings are
 * invite-only, docs/player-flows.md D5). `primary` = the screen's amber action.
 */
export default function CreateRoomCard({
  disabled,
  unavailableReason,
  onUnavailable,
  busy,
  onCreate,
  primary = true,
}: {
  disabled: boolean;
  /** Why opening is unavailable while `disabled` (e.g. the uplink is offline): shown under the button. */
  unavailableReason?: string;
  /** Create briefing was clicked while `disabled`: e.g. toast the reason. */
  onUnavailable?: () => void;
  busy: boolean;
  onCreate: (settings: Partial<RoomSettings>) => void;
  primary?: boolean;
}) {
  const [preset, setPreset] = useState<Preset>('ffa');
  const [listed, setListed] = useState(false);
  return (
    // Labelled by the Play hub's 'Create briefing' tile heading (polish loop 62: a second h2 with the
    // same id made aria-labelledby ambiguous and repeated the title).
    <div className="flex flex-col gap-3" role="group" aria-labelledby="create-title">
      <Segmented<Preset>
        label="Room type"
        layout="card"
        value={preset}
        onChange={setPreset}
        options={[
          { value: 'ffa', label: 'Free-for-all', description: 'Every nation for itself.' },
          { value: 'blocs', label: 'Starting blocs', description: 'Nations start in their bloc; alliances can change.' },
          { value: 'coop', label: 'Co-op vs AI', description: 'Share your nation with friends (Same team invite) against one AI nation.' },
        ]}
      />
      <div className="flex flex-col gap-0.5">
        <Switch id="create-listed" checked={listed} onChange={setListed} label="List in Matches" describedBy="create-listed-help" />
        <p id="create-listed-help" className="text-xs text-[var(--text-muted)]">
          {listed ? 'Anyone can find and join it from Matches. The room code stays private.' : 'Invite only: people join with your link or code.'}
        </p>
      </div>
      <Button
        id="entry-create"
        variant={primary ? 'primary' : 'outline'}
        size="lg"
        unavailable={disabled}
        onUnavailable={onUnavailable}
        aria-describedby={disabled && unavailableReason ? 'create-unavailable' : undefined}
        busy={busy}
        busyText="Creating…"
        onClick={() => onCreate({ ...presetSettings(preset), listed })}
        className="text-[13px]"
      >
        {/* A verb that cannot be read as "Open briefings" (rooms you can join) or "Open matches" (browse): playtest 12. */}
        Create briefing
      </Button>
      {disabled && unavailableReason ? (
        <p id="create-unavailable" className="text-xs text-[var(--warn)]">
          {unavailableReason}
        </p>
      ) : (
        <p className="text-xs text-[var(--text-muted)]">The host can change every setting in the room.</p>
      )}
      <AnchoredError anchor="entry-create" />
    </div>
  );
}
