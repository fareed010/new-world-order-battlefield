'use client';

import type { ComponentProps } from 'react';
import { splitAiName } from '@/shared/aiNames';
import type { PlayerId } from '@/shared/types';
import type { HudSnapshot } from '../game/controller';
import { LEAVE_WARNING } from '../game/diplomacy';
import SpendLog from '../SpendLog';
import TeammateList from '../TeammateList';
import HoldButton from './HoldButton';
import { Figure, HudButton, HudFact, HudLabel, POPOVER, clock, edge, type Tone } from './ui';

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
  self: { word: 'You', tone: 'main' },
  ally: { word: 'Ally', tone: 'ok' },
  leaving: { word: 'Leaving', tone: 'warn' },
  enemy: { word: 'Enemy', tone: 'err' },
} as const satisfies Record<string, { word: string; tone: Tone }>;

const MODE_LABEL: Record<Diplomacy['mode'], string> = { open: 'Open diplomacy', blocs: 'Starting blocs, can change', locked: 'Locked blocs' };

const NOTE = 'text-[13px] leading-snug text-[var(--text-muted)]';

function YourAlliance({ d, allies, fallen, modeLabel, actions }: { d: Diplomacy; allies: string[]; fallen: boolean; modeLabel?: string; actions: AllianceActions }) {
  const locked = d.mode === 'locked';
  return (
    <div className="shrink-0 space-y-1.5 px-4 pb-3">
      <h3 className="flex items-baseline justify-between gap-2">
        <HudLabel tone="main">Your alliance</HudLabel>
        <HudFact>{modeLabel ?? MODE_LABEL[d.mode]}</HudFact>
      </h3>
      {fallen ? (
        <p className={NOTE}>{allies.length ? `Your nation has fallen. You still win if ${allies.join(' + ')} wins.` : 'Your nation has fallen.'}</p>
      ) : !d.alliancesPossible ? (
        <p className={NOTE}>Alliances need 3 or more nations. In this battle every nation fights alone.</p>
      ) : (
        <>
          <p className="text-[14px] text-[var(--text-strong)]">
            {allies.length ? `You + ${allies.join(' + ')}` : 'You fight alone'}
            <span className="text-[var(--text-muted)]">{allies.length ? `, ${d.size} of ${d.cap} nations` : `. An alliance holds up to ${d.cap} nations.`}</span>
          </p>
          {allies.length > 0 && d.leave.leavingInS === null && <p className={NOTE}>You share vision, never shoot each other, and win together.</p>}
          {locked && <p className={NOTE}>Alliances are fixed for this battle.</p>}
          {d.leadName && !locked && d.leave.leavingInS === null && <p className={NOTE}>{splitAiName(d.leadName).callSign} speaks for your alliance and makes its offers. You can veto them.</p>}
          {!d.canAct && d.heldBy && !locked && <p className={NOTE}>Alliance decisions: {d.heldBy.replace(/^Held/, 'held')}.{d.canSuggest ? ' You can suggest a move.' : ''}</p>}
          {d.leave.leavingInS !== null ? (
            <p className="text-[14px] font-medium text-[var(--warn)]">You leave in {clock(d.leave.leavingInS)}. Your allies may fire on you; you cannot fire back yet.</p>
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
  const row = 'mt-1.5 flex gap-0.5';
  if (n.viaLead !== null && !n.vetoable) return line(`Offers go to ${splitAiName(n.viaLead).callSign}, who speaks for them.`);
  if (n.proposalInS !== null)
    return (
      <>
        <p className="text-[13px] font-medium text-[var(--info)]">Offers you an alliance, {clock(n.proposalInS)} left</p>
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
    <section aria-labelledby="players-title" className={`${POPOVER} hud-enter flex max-h-full w-[min(352px,calc(100vw-1.5rem))] flex-col overflow-y-auto [scrollbar-width:thin]`}>
      <header className="flex h-12 shrink-0 items-center justify-between pl-4 pr-1.5">
        <h2 id="players-title" className="hud-title text-[30px]">
          Players
        </h2>
        <HudButton icon="close" iconOnly label="Close players" onClick={onClose} className="h-9 pointer-coarse:h-11" />
      </header>
      {d && <YourAlliance d={d} allies={allies} fallen={hud.localDefeated} modeLabel={modeLabel} actions={actions} />}
      <ul aria-label="Players" className="flex shrink-0 flex-col gap-1 px-2">
        {hud.players.map((p) => {
          const { callSign, level } = splitAiName(p.name);
          const rel = RELATION[p.relation];
          const nation = hud.nations.find((n) => n.id === p.id);
          return (
            <li key={p.id} style={edge(p.color)} className={`hud-row px-3 py-2 pl-5 ${p.defeated ? 'text-[var(--text-dim)]' : ''}`}>
              <div className="flex items-center gap-2">
                <span className="min-w-0 flex-1">
                  <HudLabel tone={p.defeated ? 'dim' : undefined} className={`block break-words text-[20px] ${p.defeated ? 'line-through' : ''}`}>
                    {callSign}
                  </HudLabel>
                  <HudFact className="block">
                    {p.countryName}
                    {level && `, ${level}`}
                  </HudFact>
                </span>
                {!p.defeated && p.abandonedInS === null && p.leavingInS === null ? (
                  <HudLabel tone={rel.tone}>{rel.word}</HudLabel>
                ) : (
                  <Figure size="s" tone={p.defeated ? 'dim' : 'warn'}>
                    {p.defeated ? 'Defeated' : p.abandonedInS !== null ? `Left, out in ${clock(p.abandonedInS)}` : `${weLeave ? 'Ally for' : 'Leaving in'} ${clock(p.leavingInS!)}`}
                  </Figure>
                )}
              </div>
              {d && nation && (
                <div className="mt-1.5 empty:hidden">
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
      {!d && <p className={`${NOTE} shrink-0 px-4 pt-2`}>Alliances are off in this battle: every nation fights alone.</p>}
      <div className="shrink-0 p-2">
        <HudButton label={hud.relationColors ? 'Map colours: you, allies, enemies' : 'Map colours: one per player'} k="C" onClick={onRelationColors} className="w-full" />
      </div>
      {(hud.seat.shared || hud.seat.spectator) && (
        <div className="shrink-0">
          <TeammateList hud={hud} onAssign={onAssignRole} onClaim={onClaimRole} />
          {hud.seat.shared && <SpendLog hud={hud} onCancel={onCancelQueueItem} />}
        </div>
      )}
    </section>
  );
}
