'use client';

import { HudLabel } from './hud/ui';

/**
 * The generic role titles a seat holds, in role order. Display strings only; role masks never reach React state.
 */
export default function RoleBadges({
  roles,
  empty = 'Observer',
}: {
  roles: readonly { key: string; title: string }[];
  /** Shown when the seat holds no role. */
  empty?: string;
}) {
  if (!roles.length) return <HudLabel tone="dim">{empty}</HudLabel>;
  return (
    <span className="inline-flex flex-wrap items-center gap-1">
      {roles.map((r) => (
        <HudLabel key={r.key} className="bg-[var(--wash-hover)] px-2 py-0.5">
          {r.title}
        </HudLabel>
      ))}
    </span>
  );
}
