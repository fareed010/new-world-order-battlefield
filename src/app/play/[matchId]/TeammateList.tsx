'use client';

import { useState } from 'react';
import type { HudSnapshot } from './game/controller';
import type { RoleKey } from './game/staff';
import RoleBadges from './RoleBadges';
import { HudButton, HudFact, HudLabel } from './hud/ui';

/**
 * Command staff of a shared nation (backlog M3.4, design (i) "TeammateList"): the local post, every
 * other seat with its roles, "Assign role…" for the President (ASSIGN_ROLE) and "Claim" for roles
 * whose holder left or went idle (CLAIM_VACANT_ROLE). Pure presentation of the HUD snapshot.
 */
export default function TeammateList({
  hud,
  onAssign,
  onClaim,
}: {
  hud: HudSnapshot;
  onAssign: (seatId: string, role: RoleKey) => void;
  onClaim: (role: RoleKey) => void;
}) {
  const [assignFor, setAssignFor] = useState<string | null>(null);
  const local = hud.teammates.find((t) => t.isLocal);
  const others = hud.teammates.filter((t) => !t.isLocal);
  return (
    <div className="space-y-2 px-4 pb-3 pt-1" role="group" aria-label="Command staff">
      <div className="flex flex-wrap items-center gap-2">
        <HudLabel tone="main">Your post</HudLabel>
        <RoleBadges roles={hud.seat.spectator || !local ? [] : local.badges} />
      </div>
      {others.length > 0 && (
        <ul className="space-y-1" aria-label="Teammates">
          {others.map((t) => (
            <li key={t.id} className="hud-row space-y-1.5 px-3 py-2">
              <div className="flex min-w-0 items-center gap-2">
                <HudLabel tone={t.active ? undefined : 'dim'} className={`truncate text-[19px] ${t.active ? '' : 'line-through'}`}>
                  {t.name}
                </HudLabel>
                {!t.active && <HudFact>left</HudFact>}
                {t.active && t.idle && <HudFact tone="warn">idle</HudFact>}
                {t.assignable.length > 0 && (
                  <HudButton label="Assign role…" on={assignFor === t.id} aria-expanded={assignFor === t.id} onClick={() => setAssignFor(assignFor === t.id ? null : t.id)} className="ml-auto h-8 pointer-coarse:h-11 shrink-0" />
                )}
              </div>
              {/* A departed seat holds nothing any more: "left" says it all (no Observer chip). */}
              {t.active && <RoleBadges roles={t.badges} />}
              {assignFor === t.id && t.assignable.length > 0 && (
                <div className="flex flex-wrap items-center gap-0.5" role="group" aria-label={`Assign a role to ${t.name}`}>
                  <HudFact className="mr-1.5">Give</HudFact>
                  {t.assignable.map((r) => (
                    <HudButton
                      key={r.key}
                      label={r.title}
                      tone="main"
                      className="h-8 pointer-coarse:h-11"
                      onClick={() => {
                        onAssign(t.id, r.key);
                        setAssignFor(null);
                      }}
                    />
                  ))}
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      {hud.claimable.length > 0 && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1" role="group" aria-label="Vacant roles">
          {hud.claimable.map((c) =>
            c.ready ? (
              <HudButton
                key={c.key}
                label={`Claim ${c.title}`}
                tone="main"
                className="h-8 pointer-coarse:h-11"
                onClick={() => onClaim(c.key)}
                title={`${c.title} is ${c.holder === 'vacant' ? 'vacant' : `held by ${c.holder}, idle`}: take it`}
              />
            ) : (
              <HudFact key={c.key} title={`${c.title} is held by ${c.holder}`}>
                {c.title}: {c.reason}
              </HudFact>
            ),
          )}
        </div>
      )}
    </div>
  );
}
