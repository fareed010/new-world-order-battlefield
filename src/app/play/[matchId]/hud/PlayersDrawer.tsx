'use client';

import type { ComponentProps } from 'react';
import { splitAiName } from '@/shared/aiNames';
import type { PlayerId } from '@/shared/types';
import type { HudSnapshot } from '../game/controller';
import { LEAVE_WARNING } from '../game/diplomacy';
import SpendLog from '../SpendLog';
import TeammateList from '../TeammateList';
import HoldButton from './HoldButton';
import { HudButton, PANEL, clock } from './ui';

export type SuggestAction = 'propose' | 'accept' | 'decline' | 'cancel' | 'veto' | 'leave';

export interface AllianceActions {
  onPropose: (to: PlayerId) => void;
  onRespond: (from: PlayerId, accept: boolean) => void;
  onCancel: (to: PlayerId) => void;
  onVeto: (to: PlayerId) => void;
  onLeave: () => void;
  onSuggest: (action: SuggestAction, nationId?: PlayerId) => void;
}

type Diplomacy = NonNullable<HudSnapshot['diplomacy']>;
type Nation = HudSnapshot['nations'][number];

const RELATION = {
  self: { word: 'You', cls: 'text-[var(--ok)]' },
  ally: { word: 'Ally', cls: 'text-[var(--info)]' },
  leaving: { word: 'Leaving', cls: 'text-[var(--warn)]' },
  enemy: { word: 'Enemy', cls: 'text-[var(--err)]' },
} as const;

const MODE_LABEL: Record<Diplomacy['mode'], string> = { open: 'Open diplomacy', blocs: 'Starting blocs, can change', locked: 'Locked blocs' };

const NOTE = 'text-[12px] leading-snug text-[var(--text-muted)]';

function YourAlliance({ d, allies, fallen, modeLabel, actions }: { d: Diplomacy; allies: string[]; fallen: boolean; modeLabel?: string; actions: AllianceActions }) {
  const locked = d.mode === 'locked';
  return (
    <div className="shrink-0 space-y-1.5 border-b border-[var(--line)] px-3 py-2">
      <h3 className="flex items-baseline justify-between gap-2 text-[13px] font-semibold text-[var(--text-strong)]">
        <span>Your alliance</span>
        <span className="text-[12px] font-normal text-[var(--text-muted)]">{modeLabel ?? MODE_LABEL[d.mode]}</span>
      </h3>
      {fallen ? (
        <p className={NOTE}>{allies.length ? `Your nation has fallen. You still win if ${allies.join(' + ')} wins.` : 'Your nation has fallen.'}</p>
      ) : !d.alliancesPossible ? (
        <p className={NOTE}>Alliances need 3 or more nations. In this match every nation fights alone.</p>
      ) : (
        <>
          <p className="text-[13px] text-[var(--text)]">
            {allies.length ? `You + ${allies.join(' + ')}` : 'You fight alone'}
            <span className="text-[var(--text-muted)]">{allies.length ? `, ${d.size} of ${d.cap} nations` : `. An alliance holds up to ${d.cap} nations.`}</span>
          </p>
          {allies.length > 0 && d.leave.leavingInS === null && <p className={NOTE}>You share vision, never shoot each other, and win together.</p>}
          {locked && <p className={NOTE}>Alliances are fixed for this match.</p>}
          {d.leadName && !locked && d.leave.leavingInS === null && <p className={NOTE}>{splitAiName(d.leadName).callSign} speaks for your alliance and makes its offers. You can veto them.</p>}
          {!d.canAct && d.heldBy && !locked && <p className={NOTE}>Alliance decisions: {d.heldBy.replace(/^Held/, 'held')}.{d.canSuggest ? ' You can suggest a move.' : ''}</p>}
          {d.leave.leavingInS !== null ? (
            <p className="text-[13px] font-medium text-[var(--warn)]">You leave in {clock(d.leave.leavingInS)}. Your allies may fire on you; you cannot fire back yet.</p>
          ) : (
            allies.length > 0 &&
            !locked &&
            (d.canAct ? (
              <>
                <HoldButton label={d.leave.available ? 'Hold to leave the alliance' : `Leave the alliance: ${(d.leave.reason ?? '').toLowerCase()}`} disabled={!d.leave.available} onDone={actions.onLeave} describedBy="leave-warning" />
                <p id="leave-warning" className={NOTE}>
                  {LEAVE_WARNING}
                </p>
              </>
            ) : (
              d.canSuggest && <HudButton label="Suggest leaving" className="w-full" onClick={() => actions.onSuggest('leave')} />
            ))
          )}
        </>
      )}
    </div>
  );
}

/** What you can do about one other nation: exactly one of answer, wait, veto or propose. */
function NationActions({ n, d, fallen, actions }: { n: Nation; d: Diplomacy; fallen: boolean; actions: AllianceActions }) {
  if (fallen || !d.alliancesPossible || d.mode === 'locked' || n.defeated || n.relation !== 'enemy') return null;
  const may = d.canAct || d.canSuggest;
  const act = (run: () => void, action: SuggestAction) => (d.canAct ? run : () => actions.onSuggest(action, n.id));
  const line = (text: string) => <p className={NOTE}>{text}</p>;
  const row = 'mt-1 flex gap-1';
  if (n.viaLead !== null && !n.vetoable) return line(`Offers go to ${splitAiName(n.viaLead).callSign}, who speaks for them.`);
  if (n.proposalInS !== null)
    return (
      <>
        <p className="text-[12px] font-medium text-[var(--info)]">Offers you an alliance, {clock(n.proposalInS)} left</p>
        {may && (
          <div className={row}>
            <HudButton label={d.canAct ? 'Accept' : 'Suggest accept'} tone="main" className="flex-1" onClick={act(() => actions.onRespond(n.respondTo ?? n.id, true), 'accept')} />
            <HudButton label={d.canAct ? 'Decline' : 'Suggest decline'} className="flex-1" onClick={act(() => actions.onRespond(n.respondTo ?? n.id, false), 'decline')} />
          </div>
        )}
      </>
    );
  if (n.proposalOutS !== null)
    return (
      <>
        {line(`Your offer is waiting for an answer, ${clock(n.proposalOutS)} left`)}
        {may && (
          <div className={row}>
            <HudButton label={d.canAct ? 'Withdraw offer' : 'Suggest withdrawing'} className="flex-1" onClick={act(() => actions.onCancel(n.id), 'cancel')} />
          </div>
        )}
      </>
    );
  if (n.vetoable)
    return (
      <>
        {line(`In talks with your alliance${n.negotiationS !== null ? `, ${clock(n.negotiationS)} left` : ''}`)}
        {may && (
          <div className={row}>
            <HudButton label={d.canAct ? 'Veto: keep them out' : 'Suggest a veto'} tone="danger" className="flex-1" onClick={act(() => actions.onVeto(n.id), 'veto')} />
          </div>
        )}
      </>
    );
  // Our lead makes the offers (said once, above the list).
  if (d.leadName) return null;
  if (n.aiRefuses) return line(`Will refuse: it only allies with the ${n.blocName}.`);
  if (!n.canPropose) return n.reason ? line(n.reason) : null;
  return (
    <>
      {n.aiStance && line(n.aiStance.replace(/^AI · /, 'AI, '))}
      {may && (
        <div className={row}>
          <HudButton label={d.canAct ? 'Propose alliance' : 'Suggest an offer'} className="flex-1" onClick={act(() => actions.onPropose(n.id), 'propose')} />
        </div>
      )}
    </>
  );
}

/** Who is in this battle, where each stands with you and what you can do about it; then your command staff. */
export default function PlayersDrawer({
  hud,
  actions,
  modeLabel,
  onRelationColors,
  onAssignRole,
  onClaimRole,
  onCancelQueueItem,
  onClose,
}: {
  hud: HudSnapshot;
  actions: AllianceActions;
  /** The alliance mode picked at setup, e.g. 'Balanced blocs'. */
  modeLabel?: string;
  onRelationColors: () => void;
  onAssignRole: ComponentProps<typeof TeammateList>['onAssign'];
  onClaimRole: ComponentProps<typeof TeammateList>['onClaim'];
  onCancelQueueItem: ComponentProps<typeof SpendLog>['onCancel'];
  onClose: () => void;
}) {
  const d = hud.diplomacy;
  /** Our own notice runs: the others are not leaving, they are allies until it ends. */
  const weLeave = d?.leave.leavingInS != null;
  const allies = hud.nations.filter((n) => (n.relation === 'ally' || n.relation === 'leaving') && !n.defeated).map((n) => n.countryName);
  return (
    <section aria-labelledby="players-title" className={`${PANEL} flex max-h-full w-[min(352px,calc(100vw-1.5rem))] flex-col overflow-y-auto bg-[var(--panel-solid)] [scrollbar-width:thin]`}>
      <header className="flex h-11 shrink-0 items-center justify-between border-b border-[var(--line)] pl-3 pr-1">
        <h2 id="players-title" className="text-[15px] font-semibold text-[var(--text-strong)]">
          Players
        </h2>
        <button type="button" onClick={onClose} aria-label="Close players" className="flex h-9 w-9 items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-strong)] pointer-coarse:h-11 pointer-coarse:w-11">
          <span aria-hidden>✕</span>
        </button>
      </header>
      {d && <YourAlliance d={d} allies={allies} fallen={hud.localDefeated} modeLabel={modeLabel} actions={actions} />}
      <ul aria-label="Players" className="shrink-0 py-1">
        {hud.players.map((p) => {
          const { callSign, level } = splitAiName(p.name);
          const rel = RELATION[p.relation];
          const nation = hud.nations.find((n) => n.id === p.id);
          return (
            <li key={p.id} className={`px-3 py-1.5 text-[13px] leading-tight ${p.defeated ? 'text-[var(--text-dim)]' : ''}`}>
              <div className="flex items-center gap-2">
                <span aria-hidden className="h-2.5 w-2.5 shrink-0" style={{ background: p.color }} />
                <span className="min-w-0 flex-1">
                  <span className={`block break-words font-medium ${p.defeated ? 'line-through' : 'text-[var(--text-strong)]'}`}>{callSign}</span>
                  <span className="block text-[12px] text-[var(--text-muted)]">
                    {p.countryName}
                    {level && `, ${level}`}
                  </span>
                </span>
                <span className={`shrink-0 text-[12px] font-medium ${p.defeated ? '' : rel.cls}`}>
                  {p.defeated ? 'Defeated' : p.abandonedInS !== null ? `Left, out in ${clock(p.abandonedInS)}` : p.leavingInS !== null ? `${weLeave ? 'Ally for' : 'Leaving in'} ${clock(p.leavingInS)}` : rel.word}
                </span>
              </div>
              {d && nation && (
                <div className="mt-1 pl-[18px] empty:hidden">
                  {nation.relation === 'enemy' && !nation.defeated && nation.partners.length > 0 && (
                    <p className={NOTE}>Allied with {nation.partners.map((x) => splitAiName(x).callSign).join(', ')}.</p>
                  )}
                  <NationActions n={nation} d={d} fallen={hud.localDefeated} actions={actions} />
                </div>
              )}
            </li>
          );
        })}
      </ul>
      {!d && <p className={`${NOTE} shrink-0 px-3 pb-2`}>Alliances are off in this match: every nation fights alone.</p>}
      <div className="shrink-0 border-t border-[var(--line)] p-2">
        <HudButton label={hud.relationColors ? 'Map colours: you, allies, enemies' : 'Map colours: one per player'} k="C" onClick={onRelationColors} className="w-full" />
      </div>
      {(hud.seat.shared || hud.seat.spectator) && (
        <div className="shrink-0 border-t border-[var(--line)]">
          <TeammateList hud={hud} onAssign={onAssignRole} onClaim={onClaimRole} />
          {hud.seat.shared && <SpendLog hud={hud} onCancel={onCancelQueueItem} />}
        </div>
      )}
    </section>
  );
}
