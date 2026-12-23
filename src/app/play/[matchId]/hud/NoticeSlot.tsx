'use client';

import type { GameController, HudSnapshot } from '../game/controller';
import { breakNotices, type BreakNotice } from '../game/diplomacy';
import { aimText, nationNotices, topNotice, type NoticeKind } from '../game/notices';
import AlertSlot from './AlertSlot';
import { FirstRide } from './RideOrders';

type Alert = HudSnapshot['alerts'][number];
type Notice = { kind: NoticeKind; key: string; text?: string; live?: string; bad?: boolean; alert?: Alert; leaving?: BreakNotice };

/** The one place on wide windows where the battle talks to the player: top centre, one notice at a time (NOTICE_ORDER). */
export default function NoticeSlot({
  hud,
  ctrl,
  touch,
  spaceId,
  aimWarning,
  lesson,
  offer,
  place,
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
  /** Where the slot stands across the window. */
  place: string;
  onDone: () => void;
}) {
  const aim = aimText(hud, touch);
  const notices: Notice[] = [
    ...(hud.roleHint ? [{ kind: 'answer' as const, key: 'answer', text: hud.roleHint }] : []),
    ...(aim ? [{ kind: 'aim' as const, key: 'aim', text: aimWarning ?? aim, bad: !!aimWarning }] : []),
    ...hud.alerts.map((a) => ({ kind: a.tone === 'danger' || a.tone === 'warn' ? a.tone : ('info' as const), key: `alert-${a.id}`, alert: a })),
    ...breakNotices(hud.diplomacy?.leave.leavingInS ?? null, hud.players).map((b) => ({ kind: 'break' as const, key: `break-${b.id}`, leaving: b })),
    ...nationNotices(hud).map((n) => ({ ...n, bad: n.kind === 'last_stand' })),
    ...(lesson ? [{ kind: 'lesson' as const, key: 'lesson', text: lesson }] : []),
    ...(offer ? [{ kind: 'offer' as const, key: 'offer' }] : []),
  ];
  const top = topNotice(notices);
  if (top?.kind === 'offer' && offer) return <FirstRide name={offer} views={ctrl.views} narrow={false} onDone={onDone} />;
  return (
    <div data-hud="notice" className={`absolute top-[72px] flex w-[min(420px,34vw)] justify-center ${place}`}>
      {top?.text ? (
        <div className={`w-fit max-w-full border bg-[var(--panel-solid)] px-3 py-1.5 text-center text-[13px] leading-snug text-[var(--text-strong)] ${top.bad ? 'border-[var(--err)]' : top.kind === 'answer' ? 'border-[var(--warn)]' : 'border-[var(--line-strong)]'}`}>
          <span role="status" className={top.live ? 'sr-only' : ''}>
            {top.live ?? top.text}
          </span>
          {top.live && <span aria-hidden>{top.text}</span>}
        </div>
      ) : (
        <AlertSlot alerts={top?.alert ? [top.alert] : []} breaks={top?.leaving ? [top.leaving] : []} spaceId={spaceId} onGo={(id) => ctrl.jumpToAlert(id)} />
      )}
    </div>
  );
}
