'use client';

import type { GameController, HudSnapshot } from '../game/controller';
import { breakNotices, type BreakNotice } from '../game/diplomacy';
import { spaceAlertTarget } from '../game/hudText';
import { PAD } from '../game/gamepad';
import { aimText, nationNotices, topNotice, type NoticeKind } from '../game/notices';
import AlertSlot from './AlertSlot';
import { FirstRide, TroubleCall } from './RideOrders';

type Alert = HudSnapshot['alerts'][number];
type Notice = { kind: NoticeKind; key: string; text?: string; live?: string; bad?: boolean; alert?: Alert; leaving?: BreakNotice };

/** The one place where the battle talks to the player on wide windows, on a unit and over the globe: one notice at a time (NOTICE_ORDER). */
export default function NoticeSlot({
  hud,
  ctrl,
  touch,
  spaceId,
  aimWarning,
  lesson,
  offer,
  place,
  compact = false,
  onDone,
}: {
  hud: HudSnapshot;
  ctrl: GameController;
  touch: boolean;
  spaceId?: number;
  /** Why the building being placed would hurt. */
  aimWarning: string | null;
  /** What a new commander should know now. */
  lesson: string | null;
  /** The unit a new commander is offered to drive. */
  offer: string | null;
  /** Where the slot stands. */
  place: string;
  /** Phones: on the left, and only a warning is large. */
  compact?: boolean;
  onDone: () => void;
}) {
  const aim = aimText(hud, touch);
  // On a unit its own fight needs no telling, and G goes where Space does over the battlefield.
  const ride = hud.view?.kind === 'third' || hud.view?.kind === 'first' ? hud.view : null;
  const alerts = hud.alerts.filter((a) => a.id !== ride?.ownAlert);
  const goKey = !ride ? undefined : ride.pad ? PAD.alert.name : 'G';
  const goId = ride ? (touch ? undefined : spaceAlertTarget(alerts)?.id) : spaceId;
  const trouble = ride?.trouble;
  const notices: Notice[] = [
    ...(hud.roleHint ? [{ kind: 'answer' as const, key: 'answer', text: hud.roleHint }] : []),
    ...(aim ? [{ kind: 'aim' as const, key: 'aim', text: aimWarning ?? aim, bad: !!aimWarning }] : []),
    ...(trouble ? [{ kind: 'help' as const, key: 'help' }] : []),
    ...alerts.map((a) => ({ kind: a.tone === 'danger' || a.tone === 'warn' ? a.tone : ('info' as const), key: `alert-${a.id}`, alert: a })),
    ...breakNotices(hud.diplomacy?.leave.leavingInS ?? null, hud.players).map((b) => ({ kind: 'break' as const, key: `break-${b.id}`, leaving: b })),
    ...nationNotices(hud).map((n) => ({ ...n, bad: n.kind === 'last_stand' })),
    ...(lesson ? [{ kind: 'lesson' as const, key: 'lesson', text: lesson }] : []),
    ...(offer ? [{ kind: 'offer' as const, key: 'offer' }] : []),
  ];
  const top = topNotice(notices);
  if (top?.kind === 'offer' && offer) return <FirstRide name={offer} views={ctrl.views} narrow={false} onDone={onDone} />;
  return (
    <div data-hud="notice" className={`flex ${compact ? 'justify-start' : 'justify-center'} ${place}`}>
      {top?.kind === 'help' && trouble && ride ? (
        <TroubleCall trouble={trouble} pad={ride.pad} views={ctrl.views} touch={touch} onDone={onDone} />
      ) : top?.text ? (
        <div className={`w-fit max-w-full border bg-[var(--panel-solid)] px-3 py-1.5 text-center text-[13px] leading-snug text-[var(--text-strong)] ${top.bad ? 'border-[var(--err)]' : top.kind === 'answer' ? 'border-[var(--warn)]' : 'border-[var(--line-strong)]'}`}>
          <span role="status" className={top.live ? 'sr-only' : ''}>
            {top.live ?? top.text}
          </span>
          {top.live && <span aria-hidden>{top.text}</span>}
        </div>
      ) : (
        <AlertSlot alerts={top?.alert ? [top.alert] : []} breaks={top?.leaving ? [top.leaving] : []} spaceId={goId} goKey={goKey} compact={compact} onGo={(id) => ctrl.jumpToAlert(id)} />
      )}
    </div>
  );
}
