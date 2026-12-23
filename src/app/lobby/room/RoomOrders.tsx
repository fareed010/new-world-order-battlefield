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
        <Stencil as="h3">Rules</Stencil>
        {isHost && (
          <Button id="edit-orders" size="sm" className="menu-act-plain" onClick={onEdit}>
            Room settings
          </Button>
        )}
      </div>
      <ul className="flex flex-wrap gap-1">
        {settingsSummary(settings).map((s) => (
          <li key={s} className="lobby-word bg-[var(--wash)] px-2.5 py-1.5 text-[var(--text-strong)]">
            {s}
          </li>
        ))}
      </ul>
      {!isHost && <p className="text-[13px] text-[var(--text-muted)]">Set by the host ({hostName}).</p>}
    </div>
  );
}
