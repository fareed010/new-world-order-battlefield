'use client';

import type { RoomSettings } from '@/shared/types';
import { settingsSummary } from '../model';
import Button from '../ui/Button';
import Stencil from '../ui/Stencil';

/** Settings summary chips; the host edits them in HostSettingsSheet. */
export default function RoomOrders({
  settings,
  isHost,
  hostName,
  onEdit,
}: {
  settings: RoomSettings;
  isHost: boolean;
  hostName: string;
  onEdit: () => void;
}) {
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-2">
        <Stencil as="h3">Room orders</Stencil>
        {isHost && (
          <Button id="edit-orders" variant="secondary" size="sm" onClick={onEdit}>
            Room settings
          </Button>
        )}
      </div>
      <ul className="flex flex-wrap gap-1.5">
        {settingsSummary(settings).map((s) => (
          <li key={s} className="rounded-sm border border-[var(--line)] bg-[var(--panel-raised)] px-2 py-1 text-xs text-[var(--text)]">
            {s}
          </li>
        ))}
      </ul>
      {!isHost && <p className="text-xs text-[var(--text-muted)]">Set by the host ({hostName}).</p>}
    </div>
  );
}
