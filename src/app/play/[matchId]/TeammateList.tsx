'use client';

import { useState } from 'react';
import type { HudSnapshot } from './game/controller';
import type { RoleKey } from './game/staff';
import RoleBadges from './RoleBadges';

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
    <div className="space-y-1 border-b border-slate-700/80 px-3 py-1.5" role="group" aria-label="Command staff">
      <div className="flex flex-wrap items-center gap-1">
        <span className="mr-0.5 text-[12px] text-slate-400">Your post</span>
        <RoleBadges roles={hud.seat.spectator || !local ? [] : local.badges} />
      </div>
      {others.length > 0 && (
        <ul className="space-y-1" aria-label="Teammates">
          {others.map((t) => (
            <li key={t.id} className="space-y-0.5">
              <div className="flex min-w-0 items-center gap-1.5 text-[12px]">
                <span className={`truncate ${t.active ? 'text-slate-300' : 'text-slate-400 line-through'}`}>{t.name}</span>
                {!t.active && <span className="shrink-0 text-slate-400">left</span>}
                {t.active && t.idle && <span className="shrink-0 text-amber-300/80">idle</span>}
                <span className="ml-auto shrink-0">
                  {t.assignable.length > 0 && (
                    <button
                      type="button"
                      aria-expanded={assignFor === t.id}
                      onClick={() => setAssignFor(assignFor === t.id ? null : t.id)}
                      className="min-h-7 border border-slate-600 px-2 pointer-coarse:min-h-11 pointer-coarse:px-3 text-slate-300 hover:bg-slate-800"
                    >
                      Assign role…
                    </button>
                  )}
                </span>
              </div>
              {/* A departed seat holds nothing any more: "left" says it all (no Observer chip). */}
              {t.active && <RoleBadges roles={t.badges} />}
              {assignFor === t.id && t.assignable.length > 0 && (
                <div className="flex flex-wrap items-center gap-1 pt-0.5" role="group" aria-label={`Assign a role to ${t.name}`}>
                  <span className="text-[12px] text-slate-400">Give</span>
                  {t.assignable.map((r) => (
                    <button
                      key={r.key}
                      type="button"
                      onClick={() => {
                        onAssign(t.id, r.key);
                        setAssignFor(null);
                      }}
                      className="rounded-sm border border-[#f2b544]/50 min-h-7 px-2 text-[12px] pointer-coarse:min-h-11 pointer-coarse:px-3 text-[#f2b544] hover:bg-[#f2b544]/10"
                    >
                      {r.title}
                    </button>
                  ))}
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      {hud.claimable.length > 0 && (
        <div className="flex flex-wrap items-center gap-1 pt-0.5" role="group" aria-label="Vacant roles">
          {hud.claimable.map((c) =>
            c.ready ? (
              <button
                key={c.key}
                type="button"
                onClick={() => onClaim(c.key)}
                title={`${c.title} is ${c.holder === 'vacant' ? 'vacant' : `held by ${c.holder}, idle`}: take it`}
                className="rounded-sm border border-emerald-400/60 min-h-7 px-2 text-[12px] pointer-coarse:min-h-11 pointer-coarse:px-3 text-emerald-200 hover:bg-emerald-400/10"
              >
                Claim {c.title}
              </button>
            ) : (
              <span key={c.key} className="text-[12px] text-slate-400" title={`${c.title} is held by ${c.holder}`}>
                {c.title}: {c.reason}
              </span>
            ),
          )}
        </div>
      )}
    </div>
  );
}
