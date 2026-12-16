'use client';

import type { PlayerId } from '@/shared/types';
import type { HudSnapshot } from './game/controller';
import { useArmedConfirm } from './useArmedConfirm';

export type SuggestAction = 'propose' | 'accept' | 'decline' | 'cancel' | 'veto' | 'leave';

export interface DiplomacyPanelProps {
  diplomacy: NonNullable<HudSnapshot['diplomacy']>;
  nations: HudSnapshot['nations'];
  onPropose: (to: PlayerId) => void;
  onRespond: (from: PlayerId, accept: boolean) => void;
  onCancel: (to: PlayerId) => void;
  onVeto: (to: PlayerId) => void;
  onLeave: () => void;
  onSuggest: (action: SuggestAction, nationId?: PlayerId) => void;
  onClose: () => void;
  /** Overrides the mode line (a skirmish names the mode picked at setup, e.g. 'Balanced blocs'). */
  modeLabel?: string;
}

const MODE_LABEL: Record<NonNullable<HudSnapshot['diplomacy']>['mode'], string> = {
  open: 'Open diplomacy',
  blocs: 'Starting blocs · alignment may change',
  locked: 'Locked blocs · alliances are fixed',
};

const btn =
  'min-h-[28px] pointer-coarse:min-h-10 pointer-coarse:px-3 rounded-sm border px-2 font-mono text-[10px] font-semibold uppercase tracking-[0.14em] disabled:cursor-not-allowed disabled:opacity-40';
const primary = `${btn} border-[#2dd4bf] text-[#2dd4bf] hover:bg-[rgba(45,212,191,0.08)] disabled:hover:bg-transparent`;
const neutral = `${btn} border-[#2a3846] text-[#94a3b8] hover:text-[#f8fafc] disabled:hover:text-[#94a3b8]`;
const danger = `${btn} border-rose-500/60 text-rose-200 hover:bg-rose-500/15 disabled:hover:bg-transparent`;
/** The armed 'Confirm leave alliance?' state (a second click within it serves the notice). */
const LEAVE_CONFIRM_S = 5;
const dangerArmed = `${btn} border-rose-400 bg-rose-600 text-white hover:bg-rose-500`;
const suggest = `${btn} border-dashed border-[#f2b544]/60 text-[#f2b544] hover:bg-[#f2b544]/10`;

/**
 * Diplomacy panel (backlog M3.4, design (i)): every other nation with Propose / Accept / Decline /
 * Cancel / Veto, and Leave for the local alliance. A button the sim would refuse stays visible,
 * disabled, with the reason beside it. Seats without the President's role see the same panel; their
 * buttons are replaced by "Suggest to President" (online) and a "Held by" line. Pure presentation.
 */
export default function DiplomacyPanel({ diplomacy: d, nations, onPropose, onRespond, onCancel, onVeto, onLeave, onSuggest, onClose, modeLabel }: DiplomacyPanelProps) {
  const locked = d.mode === 'locked';
  /** President: run it; others: suggest it (online) or nothing. */
  const act = (run: () => void, action: SuggestAction, id?: PlayerId) => (d.canAct ? run : () => onSuggest(action, id));
  const actClass = (cls: string) => (d.canAct ? cls : suggest);
  const showActions = d.canAct || d.canSuggest;
  // Leaving is irreversible (allies may fire at once): two steps like the sidebar's Leave, Esc disarms.
  const leaveConfirm = useArmedConfirm(LEAVE_CONFIRM_S, d.canAct && d.leave.available && d.leave.leavingInS === null);
  return (
    <section
      aria-labelledby="diplomacy-title"
      className="pointer-events-auto w-[min(22rem,calc(100vw-1.5rem))] rounded-sm border border-l-2 border-[#1f2a36] border-l-[#7dd3fc] bg-[#0d131a]/95 shadow-md shadow-black/40"
    >
      <header className="flex items-start gap-2 border-b border-[#1f2a36] px-3 py-2">
        <div className="min-w-0 flex-1">
          <h2 id="diplomacy-title" className="font-mono text-[12px] font-bold uppercase tracking-[0.2em] text-[#7dd3fc]">
            Diplomacy
          </h2>
          <p className="font-mono text-[10px] uppercase tracking-widest text-slate-500">{modeLabel ?? MODE_LABEL[d.mode]}</p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close diplomacy"
          className="-mr-1 flex h-7 w-7 pointer-coarse:h-10 pointer-coarse:w-10 items-center justify-center rounded-sm text-[#94a3b8] hover:text-[#f8fafc]"
        >
          <svg viewBox="0 0 16 16" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="square" aria-hidden>
            <path d="M3 3l10 10M13 3 3 13" />
          </svg>
        </button>
      </header>

      {/* Own alliance */}
      <div className="space-y-1 border-b border-[#1f2a36] px-3 py-2 text-[12px]">
        <div className="flex items-baseline gap-2">
          <span className="font-mono text-[10px] uppercase tracking-widest text-slate-500">Alliance</span>
          <span className="min-w-0 flex-1 truncate text-slate-200">{d.allies.length ? d.allies.join(', ') : 'None (solo)'}</span>
        </div>
        {d.leadName && <p className="font-mono text-[10px] text-slate-400">{d.leadName} speaks for your alliance.</p>}
        {d.leave.leavingInS !== null ? (
          <p className="font-mono text-[10px] text-rose-300">Leave notice: solo in {d.leave.leavingInS}s</p>
        ) : (
          d.allies.length > 0 &&
          !locked &&
          showActions && (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                className={d.canAct && leaveConfirm.armed ? dangerArmed : actClass(danger)}
                disabled={d.canAct && !d.leave.available}
                onClick={act(() => {
                  if (!leaveConfirm.armed) return leaveConfirm.arm();
                  leaveConfirm.disarm();
                  onLeave();
                }, 'leave')}
                title={
                  d.canAct
                    ? leaveConfirm.armed
                      ? 'Click again to serve the leave notice (Esc cancels)'
                      : 'Serve a leave notice: your allies may fire on you at once; you may not fire on them until it ends'
                    : 'Suggest leaving to your President'
                }
              >
                {d.canAct ? (leaveConfirm.armed ? `Confirm leave alliance? ${leaveConfirm.left}` : 'Leave alliance') : 'Suggest leaving'}
              </button>
              {d.canAct && d.leave.reason && <span className="font-mono text-[10px] text-slate-500">{d.leave.reason}</span>}
            </div>
          )
        )}
        {!d.canAct && d.heldBy && d.alliancesPossible && <p className="font-mono text-[10px] text-slate-400">{d.heldBy}. You may suggest moves.</p>}
        {!d.alliancesPossible && (
          <p className="font-mono text-[10px] text-amber-200">Alliances need 3+ nations: this match is every nation for itself.</p>
        )}
      </div>

      <ul className="max-h-[50vh] divide-y divide-[#1f2a36] overflow-y-auto" aria-label="Nations">
        {nations.map((n) => {
          const tag =
            n.relation === 'ally' ? 'Ally' : n.relation === 'leaving' ? `Leaving ${n.leavingInS ?? ''}s` : n.defeated ? 'Eliminated' : 'Hostile';
          return (
            <li key={n.id} className={`px-3 py-2 ${n.defeated ? 'opacity-50' : ''}`}>
              <div className="flex items-center gap-2">
                <span className="h-2.5 w-2.5 shrink-0 rounded-full ring-1 ring-black" style={{ background: n.color }} />
                <span className="min-w-0 truncate text-[13px] font-semibold text-slate-100">{n.name}</span>
                <span className="min-w-0 truncate font-mono text-[10px] uppercase tracking-widest text-slate-500">{n.countryName}</span>
                <span
                  className={`ml-auto shrink-0 rounded-sm border px-1.5 font-mono text-[9px] uppercase tracking-widest ${
                    n.relation === 'ally'
                      ? 'border-sky-400/60 text-sky-200'
                      : n.relation === 'leaving'
                        ? 'border-rose-500/60 text-rose-300'
                        : 'border-slate-700 text-slate-400'
                  }`}
                >
                  {tag}
                </span>
              </div>
              {(n.blocName || n.partners.length > 0) && (
                <p className="mt-0.5 truncate font-mono text-[10px] text-slate-500">
                  {n.blocName && <span title="Starting alignment only">{n.blocName}</span>}
                  {n.blocName && n.partners.length > 0 && ' · '}
                  {n.partners.length > 0 && <span>with {n.partners.join(', ')}</span>}
                </p>
              )}

              {n.aiStance && !locked && !n.defeated && n.relation === 'enemy' && d.alliancesPossible && (
                <p className="mt-0.5 font-mono text-[10px] text-slate-400" title="AI Presidents follow a fixed policy; the alliance rules still apply">
                  {n.aiStance}
                </p>
              )}
              {!locked && !n.defeated && n.relation !== 'self' && (
                <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                  {n.proposalInS !== null && n.respondTo !== null ? (
                    <>
                      <span className="font-mono text-[10px] text-[#7dd3fc]">Proposes an alliance · {n.proposalInS}s</span>
                      {showActions && (
                        <>
                          <button type="button" className={actClass(primary)} onClick={act(() => onRespond(n.respondTo!, true), 'accept', n.id)}>
                            {d.canAct ? 'Accept' : 'Suggest accept'}
                          </button>
                          <button type="button" className={actClass(neutral)} onClick={act(() => onRespond(n.respondTo!, false), 'decline', n.id)}>
                            {d.canAct ? 'Decline' : 'Suggest decline'}
                          </button>
                        </>
                      )}
                    </>
                  ) : n.proposalOutS !== null ? (
                    <>
                      <span className="font-mono text-[10px] text-slate-300">Proposal pending · {n.proposalOutS}s</span>
                      {showActions && (
                        <button type="button" className={actClass(neutral)} onClick={act(() => onCancel(n.id), 'cancel', n.id)}>
                          {d.canAct ? 'Cancel' : 'Suggest cancel'}
                        </button>
                      )}
                    </>
                  ) : n.vetoable ? (
                    <>
                      <span className="font-mono text-[10px] text-amber-200">Negotiating with your alliance{n.negotiationS !== null ? ` · ${n.negotiationS}s` : ''}</span>
                      {showActions && (
                        <button type="button" className={actClass(danger)} onClick={act(() => onVeto(n.id), 'veto', n.id)}>
                          {d.canAct ? 'Veto' : 'Suggest veto'}
                        </button>
                      )}
                    </>
                  ) : (
                    n.relation === 'enemy' &&
                    showActions &&
                    d.alliancesPossible && (
                      <>
                        <button
                          type="button"
                          className={actClass(primary)}
                          disabled={d.canAct && !n.canPropose}
                          onClick={act(() => onPropose(n.id), 'propose', n.id)}
                          // A disabled button says why on hover too (playtest 4 batch 2: no tooltip).
                          title={d.canAct && n.reason ? n.reason : n.viaLead ? `Goes to ${n.viaLead}, who speaks for its alliance` : undefined}
                        >
                          {d.canAct ? 'Propose alliance' : 'Suggest proposing'}
                        </button>
                        {d.canAct && n.reason && <span className="font-mono text-[10px] text-slate-500">{n.reason}</span>}
                      </>
                    )
                  )}
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
