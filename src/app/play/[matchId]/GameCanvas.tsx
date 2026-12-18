'use client';

import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useRouter } from 'next/navigation';
import { nationOfSeat, type MatchConfig, type PlayerId } from '@/shared/types';
import type { SkirmishBot } from '@/engine';
import { clearSkirmish, holdSkirmishMounted, isSkirmishMatchId, loadSkirmish, markSkirmishFinished, skirmishEndedCard, pinSkirmishCountries, planSkirmish, skirmishDiplomacyLabel, skirmishOpponentNationId, skirmishSetupQuery, startingAllies, stepDifficulty, type SkirmishSetup } from '@/lib/skirmish';
import { operationResultLines } from '@/app/home/operations';
import { getRelay, type RegroupFailure } from '@/lib/relayClient';
import { joinAndSeat, quickPlay, quickPlayStore, isBusy, regroupVoidBattle, startSkirmish, voidRegroupLeader } from '@/lib/quickPlay';
import { showToast } from '@/app/toasts/toastStore';
import { record, upgradeAbandoned, voidAbandoned, deriveStats, finishedCount, NEWCOMER_MATCHES, SKIRMISH_FORFEIT_AFTER_S, type MatchResult } from '@/lib/history';
import { useHistory } from '@/app/identity/useProfile';
import { touchRecent } from '@/lib/contacts';
import { getCountry, isCountryId } from '@/config/countries';
import { buildHistoryEntry, matchHumans } from './game/matchRecord';
import ResultsOverlay, { type ResultAction } from './ResultsOverlay';
import FieldOrders from './FieldOrders';
import ControlsCard from './ControlsCard';
import { controlsSeen } from '@/lib/controlsSeen';
import { learnedChoice, simpleControls, simpleControlsOn } from '@/lib/simpleControls';
import { fieldOrders, fieldOrdersMount, usedOrdersChoice } from '@/lib/fieldOrders';
import { getGameController, type HudSnapshot } from './game/controller';
import { parkedNotice, waitingNotice } from './game/waitingNotice';
import type { MatchStatsRow } from './game/results';
import { MISSION_SECONDS, TOUCH_TIP_TEXT, conditionText, connectionLostCopy, desyncCopy, missionShortText, missionText, enemySuperweaponReadyText, remnantLiveText, remnantText, showTouchRallyHint, spaceAlertTarget } from './game/hudText';
import MatchStats from './MatchStats';
import Sidebar from './Sidebar';
import HudErrorBoundary from './HudErrorBoundary';
import SkirmishEnded from './SkirmishEnded';
import SupportPowers from './SupportPowers';
import CommsStrip from './CommsStrip';
import DiplomacyPanel from './DiplomacyPanel';
import { useDiplomacyToasts } from './useDiplomacyToasts';
import { useMedia } from './useMedia';
import { useReducedMotion } from '@/app/shell/useReducedMotion';
import { letterKey } from '@/app/audio/muteKey';
import { AI_DIFFICULTY_LABEL } from '@/config/aiLabels';

/**
 * HUD refresh period. The HUD snapshot is the only game data held in React state, and it
 * carries only display values (elapsed seconds, a health band), never the raw tick or HP.
 */
const HUD_INTERVAL_MS = 250;
/** The end-of-match beat before the results card (wall clock; skipped by any click or key). */
const FINISH_HOLD_MS = 2500;

export interface GameCanvasProps {
  config: MatchConfig;
  /** This client's seat (online: the relay connection id; skirmish: the human's implicit seat). */
  seatId: PlayerId;
  /** Single-player skirmish: AI seats run locally and no relay is used. */
  bots?: SkirmishBot[];
  /** Skirmish only: the setup the match was built from, for a rematch with the same settings. */
  skirmishSetup?: SkirmishSetup;
}

/**
 * Canvas + sidebar for a running match. Loaded with next/dynamic({ ssr: false }) from PlayClient.
 * The Simulation / LockstepLoop live in GameController (plain TS), never in React state.
 */
/** Seconds into a match before a newcomer's one-time Controls card opens. */
const CONTROLS_AUTO_OPEN_S = 5;
/** The auto-opened (docked) Controls card closes itself after this long on screen... */
const CONTROLS_DOCKED_MAX_S = 45;
/** ...or once an order has been given, but not before it has been up this long. */
const CONTROLS_DOCKED_MIN_S = 8;

/** Backing plate for the left HUD column's status lines (same look as the alert chips). */
const HUD_CHIP = 'w-fit max-w-[calc(100vw-1.5rem)] rounded-none border border-slate-700/70 bg-black/75 px-2 py-0.5';
/**
 * A HUD chip held to the left column's width (the Field orders panel, 17rem). Playtest 8: HUD_CHIP's
 * own max-width won over a second max-w class, so the first-order hint ran one 820 px line across the
 * middle of the base and the selected units.
 */
const HUD_CHIP_COLUMN = 'w-fit max-w-[min(17rem,calc(100vw-1.5rem))] whitespace-normal rounded-none border border-slate-700/70 bg-black/75 px-2 py-0.5';
/**
 * Room the phone's 'Build & command' button needs on the left HUD column's bottom row: its width
 * (7.5rem, 10.5rem from 380 px) plus a 0.5rem gap (polish loop 53: it covered the superweapon tile).
 */
const DRAWER_RESERVE = 'pr-[8rem] min-[380px]:pr-[11rem]';

/** Match clock as m:ss (e.g. 12:34). */
function formatClock(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/** Abandoned skirmishes shorter than this are not written to the match history. */
const SKIRMISH_RECORD_MIN_S = 10;

export default function GameCanvas({ config, seatId, bots, skirmishSetup }: GameCanvasProps) {
  const router = useRouter();
  // Same instance across Strict Mode double-invocation (module-level cache). Replaced only when the
  // route comes back (Cache Components keeps it hidden, not unmounted) with a disposed controller.
  const [ctrl, setCtrl] = useState(() => getGameController(config, seatId, bots));
  // A skirmish whose route was left and came back (browser Back): it ended, it does not resume.
  const [skirmishEnded, setSkirmishEnded] = useState(false);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const minimapRef = useRef<HTMLCanvasElement>(null);
  /** Phones after the match ('View battlefield'): the drawer, home of the minimap, is closed for good. */
  const obsMinimapRef = useRef<HTMLCanvasElement>(null);
  const obsDragging = useRef(false);
  const [hud, setHud] = useState<HudSnapshot>(() => ctrl.buildHudSnapshot());
  const [dismissedDefeat, setDismissedDefeat] = useState(false);
  const reduceMotion = useReducedMotion();
  const [dismissedResults, setDismissedResults] = useState(false);
  // When the local nation fell (a display value in seconds, not a sim tick): the Defeat card's length
  // stays put while the match plays on behind it (polish loop 23).
  const [defeatAt, setDefeatAt] = useState<number | null>(null);
  if (hud.localDefeated && defeatAt === null) setDefeatAt(hud.elapsedSeconds);
  else if (!hud.localDefeated && defeatAt !== null) setDefeatAt(null);
  const [regrouping, setRegrouping] = useState(false);
  // Phones: the command sidebar is a drawer, so the battlefield gets the whole screen.
  // Landscape phones (short viewports) get the Build & Command drawer too: the desktop sidebar
  // had no room left for a build list there.
  const narrow = useMedia('(max-width: 639px), (max-height: 520px)');
  const touch = useMedia('(pointer: coarse)');
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [touchTipClosed, setTouchTipClosed] = useState(false);
  // Browser Back during a running online match asks first (history guard below).
  const [backConfirm, setBackConfirm] = useState(false);
  /**
   * Playtest 11 (phone): 'Leave skirmish' went straight to HQ, with no stats for a 25-minute match.
   * A skirmish left mid-battle now ends here on an after-action report (stats taken when it was left).
   */
  const [forfeit, setForfeit] = useState<{ stats: MatchStatsRow[]; seconds: number; counted: boolean } | null>(null);
  const [chatOpen, setChatOpen] = useState(false);
  // DiplomacyPanel visibility (a UI flag; the panel's content comes from the HUD snapshot).
  const [diplomacyOpen, setDiplomacyOpen] = useState(false);
  // Field orders: the structure the current order asks for (the sidebar rings its tile). UI only.
  const [ordersNext, setOrdersNext] = useState<string | null>(null);
  const [openDiplomacy] = useState(() => () => setDiplomacyOpen(true));
  useDiplomacyToasts(ctrl, openDiplomacy);
  const qp = useSyncExternalStore(quickPlayStore.subscribe, quickPlayStore.getSnapshot, quickPlayStore.getServerSnapshot);
  const simpleChoice = useSyncExternalStore(simpleControls.subscribe, simpleControls.get, () => simpleControls.initial);
  const ordersChoice = useSyncExternalStore(fieldOrders.subscribe, fieldOrders.get, () => fieldOrders.initial);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    if (ctrl.isDisposed) {
      // The route was hidden (Leave / Back to HQ / Change setup disposed the controller) and is shown
      // again. A skirmish is over; online, a fresh controller is a deliberate restart (PlayClient
      // only renders this while the relay still has the match).
      const t = setTimeout(() => {
        if (bots) setSkirmishEnded(true);
        else setCtrl(getGameController(config, seatId, bots));
      }, 0);
      return () => clearTimeout(t);
    }
    ctrl.retain();
    const detach = ctrl.attach(canvas);
    const refresh = () => {
      setHud(ctrl.buildHudSnapshot());
      if (minimapRef.current) ctrl.drawMinimap(minimapRef.current);
      // Drawn last, so the controller's minimap redraw on a jump goes to this one while it is shown.
      if (obsMinimapRef.current) ctrl.drawMinimap(obsMinimapRef.current);
    };
    refresh();
    const id = setInterval(refresh, HUD_INTERVAL_MS);
    // Hotkey-driven UI flags (e.g. the Controls card) show at once, not on the next HUD refresh.
    const offUi = ctrl.onUiChange(() => setHud(ctrl.buildHudSnapshot()));
    return () => {
      clearInterval(id);
      offUi();
      detach();
      ctrl.release();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- per controller; config / seatId / bots are fixed for this mount (keyed by match)
  }, [ctrl]);

  const isSkirmish = !!bots;
  const finished = hud.phase === 'finished';
  /** A phone aiming a support power: the HUD steps aside so the map is visible to aim in. */
  const aimingTouch = touch && !!hud.powerTargeting;

  // Service record (docs/player-flows.md 5): once per match id. Leaving or closing the tab before the
  // end writes 'abandoned' (a loss if already defeated); the real outcome replaces it if it comes.
  const outcome: MatchResult = finished ? (hud.isWinner ? 'win' : hud.winnerName ? 'loss' : 'draw') : hud.localDefeated ? 'loss' : 'abandoned';
  const history = useHistory();
  const writeRecord = (result: MatchResult, durationS: number = hud.elapsedSeconds) => {
    // A skirmish closed within its first seconds was never really played: keep it out of Recent
    // operations (stats already skip skirmishes abandoned early).
    if (result === 'abandoned' && isSkirmish && durationS < SKIRMISH_RECORD_MIN_S) return;
    const allyIds = hud.players.filter((p) => p.relation === 'ally').map((p) => p.id);
    const plan = skirmishSetup ? planSkirmish(skirmishSetup).nations : [];
    const aiDifficulty = (nationId: string) => plan.find((n) => n.id === nationId)?.difficulty ?? undefined;
    const e = buildHistoryEntry(config, seatId, { skirmish: isSkirmish, result, durationS, allyIds, aiDifficulty, operationDay: skirmishSetup?.operation?.day });
    if (!e) return;
    if (result === 'abandoned') record(e);
    else upgradeAbandoned(e);
  };
  // While this battlefield is mounted, the play page keeps it (and its results) after the session is
  // marked finished below (polish loop 66: a relay snapshot re-render swapped in the 'Skirmish over' card).
  useEffect(() => (isSkirmish ? holdSkirmishMounted(config.matchId) : undefined), [isSkirmish, config.matchId]);
  useEffect(() => {
    if (finished && isSkirmish && outcome !== 'abandoned') markSkirmishFinished(config.matchId, outcome, hud.elapsedSeconds);
    if (finished) writeRecord(outcome);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per finish (record() dedupes by match id)
  }, [finished]);
  // Released while away and the battle ended: the relay's result goes on the service record (playtest 11).
  const endedOutcome = !finished && hud.connectionEndedAway ? hud.connectionEndedOutcome : null;
  useEffect(() => {
    if (endedOutcome) writeRecord(endedOutcome);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per result (upgradeAbandoned dedupes by match id)
  }, [endedOutcome]);
  // Polish loop 37: this page does not own the match's record when another tab holds the seat
  // (SEAT_IN_USE) or the battle ended while away (Regroup / the result owns it): leaving (Leave,
  // unmount, or closing the tab: polish loop 43) writes no 'abandoned' then. Polish loop 54: an
  // out-of-sync battle is void (its banner tells the player to leave), so leaving it is no defeat.
  // Polish loop 58: so is a battle the relay no longer runs (restart / redeploy: connectionGone).
  const recordElsewhere =
    !isSkirmish && (hud.connectionEndedAway || hud.connectionErrorCode === 'SEAT_IN_USE' || hud.desyncTick !== null || hud.connectionGone);
  const serverDropped = !isSkirmish && !finished && hud.connectionGone;
  useEffect(() => {
    // An 'abandoned' a pagehide wrote before a reload is void too.
    if (serverDropped) voidAbandoned(config.matchId);
  }, [serverDropped, config.matchId]);
  useEffect(() => {
    if (finished) return;
    const onHide = () => {
      if (!recordElsewhere) writeRecord(outcome);
      // Online: a reload (or tab close) keeps the seat. The socket just closes, the relay holds the
      // seat for its reconnect grace, and a reloaded page reclaims it from sessionStorage
      // (restoreSeat). A closed tab simply never comes back: the seat leaves after the grace.
      if (!isSkirmish) {
        const relay = getRelay();
        if (relay.getSnapshot().match?.matchId === config.matchId) relay.persistSeat();
      }
    };
    // Polish loop 46: a mobile tab discard (or a crash) fires no pagehide, so the stored seat kept
    // the match start as savedAt; going hidden refreshes it (no record: the tab may well come back).
    const onVisibility = () => {
      if (document.visibilityState !== 'hidden' || isSkirmish) return;
      const relay = getRelay();
      if (relay.getSnapshot().match?.matchId === config.matchId) relay.persistSeat();
    };
    window.addEventListener('pagehide', onHide);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('pagehide', onHide);
      document.removeEventListener('visibilitychange', onVisibility);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- re-armed when the outcome changes
  }, [finished, outcome, hud.elapsedSeconds, recordElsewhere]);
  // Polish loop 38: a refused chat line or ping mid-match is one-shot news (relayClient no longer keeps
  // it as lastError): say so here, or the dropped line gives no feedback at all.
  useEffect(() => {
    if (isSkirmish) return;
    return getRelay().onMessage((msg) => {
      if (msg.type !== 'ERROR' || getRelay().getSnapshot().match?.matchId !== config.matchId) return;
      if (msg.code === 'RATE_LIMITED') showToast({ key: 'match-rate-limited', title: 'Slow down', body: /chat/i.test(msg.message) ? 'Your last chat line was not sent. Chat is limited to a few lines every few seconds.' : 'That map ping was not sent. Pings are limited to a few every few seconds.', tone: 'info' });
      else if (msg.code === 'BAD_MESSAGE' || msg.code === 'FORBIDDEN_ROLE') showToast({ key: 'match-refused', title: 'Not sent', body: msg.message, tone: 'info' });
    });
  }, [isSkirmish, config.matchId]);
  // Online and still in the fight: in-app Back asks first (see guardBack), since leaving forfeits the
  // seat. Finished or defeated matches stay unguarded, and so does a lost connection (the seat is
  // already gone).
  // Also a seat released while away whose battle has since ended (its fresh connection stays open for Regroup).
  const connectionLost = hud.connection === 'closed' || hud.connection === 'idle' || hud.connectionEndedAway;
  // The end of the match gets a beat before the results card (polish loop 44): a VICTORY / DEFEAT
  // banner over the battlefield while the camera eases to the deciding spot. None with reduced motion,
  // behind a connection-lost or desync card, or when the match ended during a reload catch-up.
  // Any click or key skips it.
  const [holdStarted, setHoldStarted] = useState(false);
  const [holding, setHolding] = useState(false);
  if (finished && !holdStarted) {
    setHoldStarted(true);
    setHolding(!reduceMotion && !connectionLost && hud.desyncTick === null && ctrl.finishedLive);
  }
  useEffect(() => {
    if (!holding) return;
    const end = () => setHolding(false);
    const t = setTimeout(end, FINISH_HOLD_MS);
    window.addEventListener('keydown', end);
    window.addEventListener('pointerdown', end);
    return () => {
      clearTimeout(t);
      window.removeEventListener('keydown', end);
      window.removeEventListener('pointerdown', end);
    };
  }, [holding]);
  const resultsTitle = hud.finishedCopy?.title ?? (hud.isWinner ? 'Victory' : hud.winnerName ? 'Defeat' : 'Draw');
  const resultsTone = hud.finishedCopy?.tone ?? (hud.isWinner ? 'win' : hud.winnerName ? 'loss' : 'neutral');
  const guardUnload = !isSkirmish && !finished && !hud.localDefeated && !connectionLost;
  // A skirmish cannot resume after a reload (it restarts from 0:00), so a running one asks first.
  // Online matches get no native "Leave site?" prompt (playtest 6): while it is open the page's JS is
  // blocked, so this seat stops submitting and the lockstep battle freezes for every player until the
  // relay stall-drops it. A reload resumes the seat anyway (REJOIN), and a closed tab is held for the
  // reconnect grace.
  const guardReload = !finished && !hud.localDefeated && isSkirmish && !forfeit;
  // In-app Back asks first (an in-page dialog, which blocks nothing) in a running skirmish (polish
  // loop 26: a stray Alt+Left used to end it) and in a running online match (an unmount leaves the room).
  const guardBack = !finished && !hud.localDefeated && !forfeit && (guardUnload || isSkirmish);
  // The Leave dialog only exists while the Back guard is on. When the guard turns off (defeat, the
  // finish, a lost connection) with the dialog up, the pending Back is dropped (adjusted during
  // render), so no stale flag swallows Esc, keeps chat off or reopens the dialog on a reconnect.
  if (backConfirm && !guardBack) setBackConfirm(false);
  const backConfirmShown = backConfirm && guardBack;
  useEffect(() => {
    if (!guardReload) return;
    const onBeforeUnload = (ev: BeforeUnloadEvent) => {
      ev.preventDefault();
      ev.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [guardReload]);
  // In-app history Back (browser button, mouse back button, Alt+Left / Cmd+[) fires no beforeunload,
  // and the unmount would LEAVE_ROOM at once. Push a sentinel entry for the same URL (Next keeps its
  // router state on native pushState); a Back pops it, which we catch, re-push and confirm.
  const guardKey = `rts-back-guard:${config.matchId}`;
  const guardsLive = useRef(0);
  useEffect(() => {
    if (!guardBack) return;
    guardsLive.current++;
    const isSentinel = (state: unknown) => !!state && (state as Record<string, unknown>)[guardKey] === true;
    if (!isSentinel(window.history.state)) {
      window.history.pushState({ ...(window.history.state ?? {}), [guardKey]: true }, '', window.location.href);
    }
    const onPopState = (ev: PopStateEvent) => {
      if (isSentinel(ev.state)) return; // moved forward onto the sentinel (or a remount re-pushed it)
      window.history.pushState({ ...(window.history.state ?? {}), [guardKey]: true }, '', window.location.href);
      setBackConfirm(true);
    };
    window.addEventListener('popstate', onPopState);
    const live = guardsLive;
    return () => {
      window.removeEventListener('popstate', onPopState);
      live.current--;
      // Guard over (finished / defeated) or unmounted in place: drop the sentinel if still on top.
      // Deferred, so a Strict Mode remount (which re-arms at once) keeps it.
      setTimeout(() => {
        if (live.current === 0 && isSentinel(window.history.state)) window.history.back();
      }, 0);
    };
  }, [guardBack, guardKey]);
  // The 'Leave match?' dialog is modal for the keyboard (capture phase, before the battlefield's own
  // keys): Esc means Stay, Tab cycles its two buttons, and every other key stays inside it (Enter /
  // Space still press the focused button). Battlefield hotkeys (V sell, R repair, G attack-move, Q,
  // digits...) used to arm modes or give orders behind it.
  const backDialogRef = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!backConfirmShown) return;
    const onKey = (ev: KeyboardEvent) => {
      ev.stopPropagation();
      if (ev.key === 'Escape') {
        ev.preventDefault();
        setBackConfirm(false);
        canvasRef.current?.focus({ preventScroll: true });
        return;
      }
      if (ev.key !== 'Tab') return;
      const buttons = [...(backDialogRef.current?.querySelectorAll<HTMLButtonElement>('button') ?? [])];
      if (!buttons.length) return;
      ev.preventDefault();
      const at = buttons.indexOf(document.activeElement as HTMLButtonElement);
      const next = at === -1 ? 0 : (at + (ev.shiftKey ? buttons.length - 1 : 1)) % buttons.length;
      buttons[next].focus();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [backConfirmShown]);
  // The left skirmish is cleared once the report is closed (now, the play page would swap to
  // 'Skirmish ended' under it), or when the tab goes away meanwhile: it cannot be resumed.
  useEffect(() => {
    if (!forfeit || !isSkirmish) return;
    const end = () => clearSkirmish(config.matchId);
    window.addEventListener('pagehide', end);
    return () => {
      window.removeEventListener('pagehide', end);
      end();
    };
  }, [forfeit, isSkirmish, config.matchId]);
  // A skirmish holds still while the Leave dialog asks (playtest 6: the clock ran on behind it). Only a
  // pause this dialog made is undone when it closes; a skirmish the player had paused stays paused.
  useEffect(() => {
    if (!backConfirmShown || !isSkirmish || ctrl.isPaused) return;
    ctrl.togglePause(true);
    return () => ctrl.togglePause(false);
  }, [backConfirmShown, isSkirmish, ctrl]);
  // Esc closes the Diplomacy panel first (capture phase, before the battlefield's own Esc), unless the
  // Leave dialog is up (that one wins) or the key is meant for a text field (chat input).
  useEffect(() => {
    if (!diplomacyOpen || backConfirmShown) return;
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key !== 'Escape') return;
      const t = ev.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
      ev.preventDefault();
      ev.stopPropagation();
      setDiplomacyOpen(false);
      canvasRef.current?.focus({ preventScroll: true });
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [diplomacyOpen, backConfirmShown]);
  // Not while the link is down (polish loop 42): the Defeat card sat over the Connection-lost card
  // and hid its Reconnect action.
  const showDefeat = !finished && hud.localDefeated && !dismissedDefeat && !connectionLost;
  // 'Keep watching' on the Defeat card (its button and Esc share it).
  const keepWatching = () => {
    setDismissedDefeat(true);
    // Playtest 7: the camera stayed on the empty, fogged ex-base while the ally fought on.
    ctrl.watchFront();
  };
  // Enter on the battlefield opens the in-match chat (online only). Not under the Defeat /
  // Connection-lost overlays or the Leave dialog: the input would sit hidden beneath them.
  const commsOn = !isSkirmish && !finished && !showDefeat && !connectionLost && !backConfirmShown;
  // The chat strip unmounts under those overlays without an onBlur (a detached node's focusout never
  // reaches React), so drop the stale flag during render: it must not reopen and grab every hotkey.
  if (chatOpen && !commsOn) setChatOpen(false);
  // The phone drawer is fixed above the Results / Defeat / Connection-lost cards: close it when one
  // appears (adjusted during render, like backConfirm), so it never covers their actions.
  const drawerAllowed = narrow && !finished && !showDefeat && !connectionLost && !forfeit;
  if (drawerOpen && !drawerAllowed) setDrawerOpen(false);
  // Esc closes the Build & command drawer (capture phase, before the battlefield's Esc, which only
  // cleared the selection behind it; polish loop 42: short desktop windows get the drawer too).
  useEffect(() => {
    // The Leave dialog and the Diplomacy panel take Esc first.
    if (!drawerOpen || backConfirmShown || diplomacyOpen) return;
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key !== 'Escape') return;
      const t = ev.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
      ev.preventDefault();
      ev.stopPropagation();
      setDrawerOpen(false);
      canvasRef.current?.focus({ preventScroll: true });
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [drawerOpen, backConfirmShown, diplomacyOpen]);
  useEffect(() => {
    if (!commsOn) return;
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key !== 'Enter' || ev.isComposing || ev.altKey || ev.ctrlKey || ev.metaKey) return;
      const t = ev.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'BUTTON' || t.tagName === 'SELECT' || t.isContentEditable)) return;
      ev.preventDefault();
      setChatOpen(true);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [commsOn]);
  // B toggles the Diplomacy panel (alliance modes), with the same text-field / button guards as Enter.
  // Not under the Defeat / Connection-lost cards either: the panel would sit on top of them.
  const diplomacyKeyOn = !!hud.diplomacy && !finished && !showDefeat && !connectionLost && !backConfirmShown;
  if (diplomacyOpen && (finished || showDefeat || connectionLost)) setDiplomacyOpen(false);
  // Esc on the Results / Defeat card means 'View battlefield' / 'Keep watching' (capture phase, before
  // the battlefield's own Esc), unless the Leave dialog is up (that one wins).
  const resultsShown = finished && !dismissedResults;
  // Not while the VICTORY / DEFEAT hold runs: Esc there must reach the hold's own skip listener
  // (polish loop 47: it dismissed the results card before it was ever shown).
  useEffect(() => {
    if ((!showDefeat && !(resultsShown && !holding)) || backConfirmShown) return;
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key !== 'Escape') return;
      const t = ev.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
      ev.preventDefault();
      ev.stopPropagation();
      // The same as the Keep watching button (polish loop 37: Esc left the view on the fogged ex-base).
      if (showDefeat) keepWatching();
      else setDismissedResults(true);
      canvasRef.current?.focus({ preventScroll: true });
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- keepWatching only reads ctrl (per mount)
  }, [showDefeat, resultsShown, holding, backConfirmShown, ctrl]);
  // No diplomacy in this match (free-for-all): B says so instead of doing nothing (playtest 5).
  const diplomacyOffKey = !hud.diplomacy && !finished && !showDefeat && !connectionLost && !backConfirmShown && !hud.seat.spectator;
  useEffect(() => {
    if (!diplomacyKeyOn && !diplomacyOffKey) return;
    const onKey = (ev: KeyboardEvent) => {
      if (letterKey(ev) !== 'b' || ev.isComposing || ev.repeat || ev.altKey || ev.ctrlKey || ev.metaKey) return;
      const t = ev.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'BUTTON' || t.tagName === 'SELECT' || t.isContentEditable)) return;
      ev.preventDefault();
      if (diplomacyKeyOn) setDiplomacyOpen((o) => !o);
      else showToast({ key: 'diplomacy-off', title: 'Diplomacy is off', body: 'This is a free-for-all: every nation fights alone.', tone: 'info' });
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [diplomacyKeyOn, diplomacyOffKey]);
  // After a pointer press on HUD chrome (sidebar, support powers) hand focus back to the battlefield,
  // so Space / Enter never re-trigger the clicked button (keyboard Tab focus is left alone).
  // Not inside an open popover (the audio mix): moving focus out closed it between pointerup and
  // click, so with a mouse none of its buttons worked in a match (found in playtest 9 fix batch 2).
  const refocusBattlefield = (e: React.PointerEvent) => {
    const t = e.target as HTMLElement;
    if (e.pointerType !== 'touch' && t.closest('button') && !t.closest('[role=dialog]')) canvasRef.current?.focus({ preventScroll: true });
  };
  // Any other unmount (browser Back inside the app, a Rematch that remounts with a new key...) writes
  // the record too. release()'s dispose timer is queued before this one, so isDisposed is true only
  // on a real unmount, never on a Strict Mode remount. record() dedupes by match id.
  // Polish loop 37: no 'abandoned' write when the record is owned elsewhere (recordElsewhere, above).
  const latest = useRef({ outcome, elapsedSeconds: hud.elapsedSeconds, finished, recordElsewhere });
  useEffect(() => {
    latest.current = { outcome, elapsedSeconds: hud.elapsedSeconds, finished, recordElsewhere };
  });
  useEffect(
    () => () => {
      setTimeout(() => {
        const l = latest.current;
        if (ctrl.isDisposed && !l.finished && !l.recordElsewhere) writeRecord(l.outcome, l.elapsedSeconds);
        // A skirmish left by any route (browser Back included) is over: drop its stored setup, so a
        // later visit to its URL shows "Skirmish ended" instead of silently restarting it from 0:00.
        // A finished one keeps its result (playtest 13: a reload restarted it), unless Leave cleared it.
        if (ctrl.isDisposed && isSkirmish && !l.finished) clearSkirmish(config.matchId);
      }, 0);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps -- unmount only; reads the latest values through the ref
    [ctrl],
  );
  // Online: the other commanders become Recent contacts (local only).
  const humans = isSkirmish ? [] : matchHumans(config, seatId);
  useEffect(() => {
    if (!isSkirmish) touchRecent(matchHumans(config, seatId));
  }, [config, seatId, isSkirmish]);

  const exitHref = '/';
  // A skirmish that is left is over: a reload or Back to its URL shows "Skirmish ended".
  const endSkirmish = () => {
    if (isSkirmish) clearSkirmish(config.matchId);
  };
  // While the Back guard's sentinel entry is on top, replace it instead of pushing over it: a push
  // would leave two dead /play entries behind HQ in the history.
  const navigateAway = (href: string) => {
    const state = window.history.state as Record<string, unknown> | null;
    if (state && state[guardKey] === true) router.replace(href);
    else router.push(href);
  };
  const leave = () => {
    // Polish loop 37: Back to HQ from the Connection-lost / Battle-over card is no forfeit. Another tab
    // still plays the seat (SEAT_IN_USE) or the battle ended while away: neither writes 'abandoned'.
    if (!finished && !recordElsewhere) writeRecord(outcome);
    if (!finished && !isSkirmish && !hud.seat.spectator && hud.connectionEndedAway)
      showToast({ key: 'left-match', title: `You left ${config.matchId}`, body: 'The battle ended while you were away.', tone: 'info' });
    else if (!finished && !isSkirmish && hud.desyncTick !== null)
      showToast({ key: 'left-match', title: `You left ${config.matchId}`, body: 'The battle went out of sync: not counted against your record.', tone: 'info' });
    // Playtest 7: a forfeit dropped the player on HQ with nothing said. Say what leaving meant.
    else if (!finished && !isSkirmish && !hud.seat.spectator && !connectionLost)
      showToast({
        key: 'left-match',
        title: `You left ${config.matchId}`,
        body: hud.localDefeated ? 'Your nation had already fallen: recorded as a defeat.' : 'You forfeited a running battle: it counts as a defeat.',
        tone: 'info',
      });
    endSkirmish();
    // Unmount releases the controller, which sends LEAVE_ROOM online (socket stays open).
    navigateAway(exitHref);
  };
  // The drawer covers the battlefield's left HUD column: it repeats the latest refusal hint and the
  // newest alert in its own flow, under the tool strip (a fixed overlay hid REPAIR, playtest 5), so
  // tapping a locked tile (or a finished build) visibly answers.
  // The chip Space jumps to (the controller's Space key uses the same pick): only it says 'or Space'.
  const spaceAlertId = spaceAlertTarget(hud.alerts)?.id;
  // Playtest 10 (phone): a notice row appearing at the top of the open drawer pushed every build tile
  // down 40 px, and a tap meant for Gun Turret started a Refinery. The row always holds its one-line
  // slot (empty or not), so the tiles below never move.
  const drawerAlert = hud.roleHint ? { id: -1, text: hud.roleHint, tone: 'role' as const } : (hud.alerts[0] ?? null);
  const drawerNotice = (
    <div role="status" className="flex h-10 shrink-0 items-center border-b border-slate-700/80 bg-black/40 px-2 font-mono text-[11px] normal-case tracking-normal">
      {drawerAlert && (
        <span
          key={drawerAlert.id}
          title={drawerAlert.text}
          className={`w-full truncate rounded-sm border bg-black/90 px-2 py-1 text-center ${
            drawerAlert.tone === 'role'
              ? 'border-amber-400/60 text-amber-200'
              : `uppercase tracking-widest ${drawerAlert.tone === 'danger' ? 'border-rose-400/60 text-rose-200' : drawerAlert.tone === 'warn' ? 'border-amber-400/60 text-amber-200' : 'border-sky-400/50 text-sky-200'}`
          }`}
        >
          {drawerAlert.text}
        </span>
      )}
      {/* Playtest 11: the empty slot read as a blank band under Repair / Sell. */}
      {!drawerAlert && <span className="w-full text-center uppercase tracking-widest text-slate-400">No new reports</span>}
    </div>
  );
  const rematch = skirmishSetup
    ? () => {
        if (!finished) writeRecord(outcome);
        endSkirmish();
        // The same nations again (random rows pinned to what they drew), kept out of the saved setup
        // so the skirmish screen still says 'random'.
        router.replace(startSkirmish({ ...pinSkirmishCountries(skirmishSetup, config), oneOff: true }));
      }
    : undefined;
  // After a skirmish defeat / win: the same rematch one difficulty step lower / higher
  // (Easy -> Medium -> Normal -> Hard). Only opponent rows that started as enemies change (polish
  // loop 21): an AI that started allied with the player (bloc modes) keeps its difficulty, and is
  // neither "beaten" nor an "easier opponent" in the labels.
  const lost = finished ? !hud.isWinner : hud.localDefeated;
  const startAllies = skirmishSetup ? startingAllies(config, nationOfSeat(config, seatId) ?? seatId) : null;
  const isEnemyRow = (i: number) => !startAllies?.has(skirmishOpponentNationId(i));
  const enemyRows = skirmishSetup ? skirmishSetup.opponents.filter((_, i) => isEnemyRow(i)) : [];
  const stepRows = (setup: SkirmishSetup, by: 1 | -1): SkirmishSetup => ({
    ...setup,
    // Another difficulty is another battle, not the Daily operation (polish loop 63).
    operation: undefined,
    opponents: setup.opponents.map((o, i) => (isEnemyRow(i) ? { ...o, difficulty: stepDifficulty(o.difficulty, by) } : o)),
  });
  // Polish loop 38: fallen but the alliance fights on ('Nation fallen'): the battle may still end in a
  // shared victory, so watching comes first and no 'easier AI' rematch is offered yet.
  const allianceAlive = !finished && !!hud.defeatCopy?.eliminated;
  const easierSetup = skirmishSetup && lost && !allianceAlive && enemyRows.some((o) => o.difficulty !== 'easy') ? stepRows(skirmishSetup, -1) : null;
  const harderSetup = skirmishSetup && finished && hud.isWinner && enemyRows.some((o) => o.difficulty !== 'hard') ? stepRows(skirmishSetup, 1) : null;
  const DIFF_LABEL = AI_DIFFICULTY_LABEL;
  const uniformDifficulty = (opps: ReadonlyArray<{ difficulty: keyof typeof DIFF_LABEL }>) =>
    opps.length > 0 && opps.every((o) => o.difficulty === opps[0].difficulty) ? DIFF_LABEL[opps[0].difficulty] : null;
  const enemiesOf = (setup: SkirmishSetup) => setup.opponents.filter((_, i) => isEnemyRow(i));
  const beatLabel = harderSetup && skirmishSetup ? uniformDifficulty(enemiesOf(skirmishSetup)) : null;
  const nextLabel = harderSetup ? uniformDifficulty(enemiesOf(harderSetup)) : null;
  const nextChallengeLine = harderSetup
    ? beatLabel && nextLabel
      ? `You beat ${beatLabel}. Ready for ${nextLabel}?`
      : 'You won. Ready for a harder AI?'
    : null;
  const rematchHarder = harderSetup
    ? () => {
        endSkirmish();
        router.replace(startSkirmish(harderSetup));
      }
    : undefined;
  const rematchEasier = easierSetup
    ? () => {
        if (!finished) writeRecord(outcome);
        endSkirmish();
        router.replace(startSkirmish(easierSetup));
      }
    : undefined;
  const changeSetup = () => {
    if (!finished) writeRecord(outcome);
    endSkirmish();
    // A one-off (Daily operation, Rematch) is not the saved setup /skirmish opens on: carry the battle
    // just fought in the link (polish loop 63: it opened a different nation, map and roster).
    navigateAway(skirmishSetup?.oneOff ? `/skirmish?${skirmishSetupQuery(pinSkirmishCountries(skirmishSetup, config))}` : '/skirmish');
  };
  const playAgain = () => {
    if (!finished) writeRecord(outcome);
    void quickPlay((url) => router.push(url));
  };
  const regroupVoid = () => {
    if (regrouping || !voidLeader) return;
    setRegrouping(true);
    const leading = voidLeader === seatId;
    // A pending wait stops once the player has left this battle's page (Back to HQ, Play again).
    const stillHere = () => window.location.pathname.startsWith(`/play/${encodeURIComponent(config.matchId)}`);
    void regroupVoidBattle(config.matchId, leading, (url) => router.push(url), stillHere).then((ok) => {
      if (ok || !stillHere()) return;
      setRegrouping(false);
      if (!leading)
        showToast({ key: 'regroup', title: 'Room not reopened yet', body: `${voidLeaderName ?? 'Your host'} has not reopened ${config.matchId}. Press REGROUP to keep waiting, or ask for a new invite.`, tone: 'info' });
    });
  };
  const regroup = () => {
    if (regrouping) return;
    setRegrouping(true);
    getRelay()
      .regroup()
      .then((r) => {
        // 'moved': PlayClient follows the socket to the new briefing; take the same nation there (a
        // fresh room seats nobody). 'offer': a squadmate regrouped first; this click means "go there",
        // so join it directly.
        if (r.kind === 'moved') {
          const mine = config.players.find((p) => p.id === nationOfSeat(config, seatId));
          if (mine) getRelay().send({ type: 'SELECT_COUNTRY', countryId: mine.countryId });
        } else if (r.kind === 'offer') {
          void joinAndSeat({ code: r.code }, (url) => router.replace(url)).then((err) => {
            if (err) setRegrouping(false);
          });
        }
      })
      .catch((f: RegroupFailure) => {
        setRegrouping(false);
        showToast(
          f.code === 'WRONG_PHASE'
            ? { key: 'regroup', title: 'Regroup not open yet', body: 'Regroup opens once the result is confirmed.', tone: 'info' }
            : { key: 'regroup', title: 'Regroup unavailable', body: f.code === 'OFFLINE' ? 'Could not reach HQ.' : f.message, tone: 'warning' },
        );
      });
  };
  const stats = finished && history.some((e) => e.id === config.matchId && e.result !== 'abandoned') ? deriveStats(history) : null;
  const recordLine = stats
    ? `Service record: ${stats.matches} ${stats.matches === 1 ? 'operation' : 'operations'} · ${stats.wins} ${stats.wins === 1 ? 'win' : 'wins'}${
        stats.currentStreak > 1 ? ` · streak ${stats.currentStreak}` : ''
      }`
    : null;
  // Polish loop 63: the Daily operation and Campaign of five pay off on the results card, not only at HQ.
  const opLines = isSkirmish && finished ? operationResultLines(history, config.matchId, skirmishSetup?.operation) : null;
  const resultLeads = [opLines?.operation, opLines?.campaign, nextChallengeLine].filter((l): l is string => !!l);
  const roster = humans.map((h) => ({ name: h.name, country: isCountryId(h.countryId) ? getCountry(h.countryId).name : '' }));
  const endActions = (watchLabel: string, onWatch: () => void): ResultAction[] =>
    allianceAlive
      ? [
          { label: watchLabel, onClick: onWatch, primary: true },
          ...(isSkirmish
            ? [...(rematch ? [{ label: 'Rematch', onClick: rematch }] : []), { label: 'Change setup', onClick: changeSetup }]
            : [{ label: 'Play again', onClick: playAgain, busy: isBusy(qp.state) }]),
          { label: 'Leave (counts as defeat)', onClick: leave },
        ]
      : isSkirmish
      ? [
          ...(rematchHarder
            ? [{ label: nextLabel ? `Next challenge: ${nextLabel} AI` : 'Next challenge: harder AI', onClick: rematchHarder, primary: true }]
            : []),
          ...(rematch ? [{ label: 'Rematch', onClick: rematch, primary: !rematchHarder }] : []),
          ...(rematchEasier && easierSetup
            ? [{ label: enemiesOf(easierSetup).every((o) => o.difficulty === 'easy') ? `Rematch on ${AI_DIFFICULTY_LABEL.easy}` : 'Rematch, easier AI', onClick: rematchEasier }]
            : []),
          { label: 'Change setup', onClick: changeSetup },
          { label: watchLabel, onClick: onWatch },
          { label: 'Back to HQ', onClick: leave },
        ]
      : [
          // Playtest 11: once the 60 s rematch toast was gone nothing said a squadmate waited in a briefing.
          { label: 'Play again', onClick: playAgain, primary: !(finished && hud.regroupWaiting), busy: isBusy(qp.state) },
          ...(finished
            ? [{ label: hud.regroupWaiting ? `Regroup · ${hud.regroupWaiting} waiting` : 'Regroup', onClick: regroup, primary: !!hud.regroupWaiting, busy: regrouping }]
            : []),
          { label: watchLabel, onClick: onWatch },
          { label: 'Back to HQ', onClick: leave },
        ];

  // New commanders (fewer than 5 earlier *finished* operations on this device) get newcomer help.
  // Abandoned tries (a quick quit, a reload) do not count (polish loop 34), as in lib/history.
  const newcomer = finishedCount(history.filter((e) => e.id !== config.matchId)) < NEWCOMER_MATCHES;
  /**
   * Field orders (the opening build as a checklist): the Settings switch, or the newcomer default.
   * Polish loop 62: a veteran who never chose gets the folded 'Orders ›' chip, not nothing.
   */
  const ordersMount = fieldOrdersMount(ordersChoice, newcomer);
  const showOrders = ordersMount !== 'off';
  /** A Field Orders action was used: with no stored choice, keep the panel on after the newcomer matches. */
  const ordersUsed = () => {
    const pin = usedOrdersChoice(ordersChoice);
    if (pin !== null) fieldOrders.set(pin);
  };
  /** Sidebar tile or Field orders Build: start placing (a second click on the same tile cancels it). */
  const buildStructure = (id: string) => {
    // Live controller state, not the 250 ms-throttled hud.placing (which can be stale).
    if (ctrl.placingType === id) ctrl.cancelPlacement();
    else {
      ctrl.startPlacement(id);
      // Phones: get the drawer out of the way so the player can see where to build.
      if (ctrl.placingType === id) setDrawerOpen(false);
    }
  };
  /** Field orders BUILD: like buildStructure, but a refinery's ghost starts on the best ore-ward spot. */
  const buildFromOrders = (id: string) => {
    if (ctrl.placingType === id) ctrl.cancelPlacement();
    else {
      ctrl.startPlacement(id, true);
      if (ctrl.placingType === id) setDrawerOpen(false);
    }
  };
  // Polish loop 58: repeat build keeps back the price of the structure Field Orders shows.
  const repeatGoal = showOrders && !finished && !hud.localDefeated ? ordersNext : null;
  useEffect(() => {
    ctrl.setRepeatGoal(repeatGoal);
  }, [ctrl, repeatGoal]);
  // Simple controls (desktop): left-click on the ground / an enemy gives orders. Newcomers start with it on.
  const simple = !touch && simpleControlsOn(simpleChoice, newcomer);
  useEffect(() => {
    ctrl.setSimpleControls(simple);
  }, [ctrl, simple]);
  // The scheme the player gave their first order with becomes their choice (desktop only), so it does
  // not flip from Simple to Classic once the newcomer matches run out.
  const firstOrderGiven = hud.orderGiven;
  useEffect(() => {
    if (touch || !firstOrderGiven) return;
    const pin = learnedChoice(simpleChoice, simple);
    if (pin !== null) simpleControls.set(pin);
  }, [touch, firstOrderGiven, simpleChoice, simple]);
  // Tab title: a background tab still says when the base is hit, the seat is lost or the match ends.
  const dangerAlert = hud.alerts.find((a) => a.tone === 'danger')?.text ?? null;
  const tabTitle = finished
    ? `${hud.isWinner ? 'Victory' : hud.winnerName ? 'Defeat' : 'Draw'} · Frontline Command`
    : hud.localDefeated
      ? 'Defeated · Frontline Command'
      : dangerAlert
        ? `(!) ${dangerAlert} · Battle`
        : hud.waitingFor.length > 0
          ? `Waiting for ${hud.waitingFor.join(', ')} · Battle`
          : hud.paused
            ? 'Paused · Battle'
            : 'Battle · Frontline Command';
  // The last title this page wrote. On leaving, the title is put back only while it is still ours:
  // with cacheComponents the route is hidden (Activity), not unmounted, and the cleanup runs after the
  // next route already set its own title ('Battle' used to stick on HQ / skirmish / lobby).
  const writtenTitle = useRef<string | null>(null);
  useEffect(() => {
    const original = document.title;
    return () => {
      if (writtenTitle.current !== null && document.title === writtenTitle.current) document.title = original;
      writtenTitle.current = null;
    };
  }, []);
  // A danger alert seen while the tab is hidden (or on screen when it was hidden) stays in the title
  // until the player comes back, though the on-screen alert fades after a few seconds.
  const stickyAlert = useRef<string | null>(null);
  const titleAlertable = !finished && !hud.localDefeated;
  useEffect(() => {
    const apply = () => {
      if (!document.hidden || !titleAlertable) stickyAlert.current = null;
      else if (dangerAlert) stickyAlert.current = dangerAlert;
      const title = !dangerAlert && stickyAlert.current ? `(!) ${stickyAlert.current} · Battle` : tabTitle;
      if (document.title !== title) document.title = title;
      writtenTitle.current = title;
    };
    apply();
    document.addEventListener('visibilitychange', apply);
    return () => document.removeEventListener('visibilitychange', apply);
  }, [tabTitle, dangerAlert, titleAlertable]);
  // Newcomers get the Controls card once per device, a few seconds in. Not on touch screens: there it
  // covers the base while the player is already tapping, and the touch hint chip plus Field orders
  // already teach the gestures (the '?' button still opens it).
  // Playtest 10: an emulated phone reported no coarse pointer, and the card opened mid-placement over
  // the green outline the orders asked the player to tap. Phone-sized screens never get it, and it
  // waits while a placement is armed.
  const autoControls =
    newcomer && !touch && !narrow && !hud.placing && !finished && !hud.localDefeated && !hud.catchUp && hud.elapsedSeconds >= CONTROLS_AUTO_OPEN_S;
  // The auto-opened card is a small essentials card docked in the bottom-right corner of the
  // battlefield, clear of the base and the build ground around it, so the newcomer can keep building
  // while reading it; '?' / F1 opens the full card centred as before.
  useEffect(() => {
    if (!autoControls || controlsSeen.get()) return;
    controlsSeen.set(true);
    ctrl.toggleControls(true, true);
  }, [autoControls, ctrl]);
  // The docked card closes itself once it has done its job (polish loop 34: it stayed over the
  // battlefield for minutes, a third tutorial layer beside Field orders and the hint chip): after the
  // first order (given at least a few seconds after it opened) or ~45 s on screen. A full card opened
  // with ? / F1 is not docked and stays until closed.
  const dockedAt = useRef<number | null>(null);
  const controlsDocked = hud.controlsDocked;
  // Polish loop 67: phone-sized screens never get the docked card, also after a resize or rotation into
  // the narrow layout (it stayed docked over the BUILD & COMMAND button).
  useEffect(() => {
    if (narrow && controlsDocked) ctrl.toggleControls(false);
  }, [narrow, controlsDocked, ctrl]);
  const elapsedS = hud.elapsedSeconds;
  const orderGiven = hud.orderGiven;
  useEffect(() => {
    if (!controlsDocked) {
      dockedAt.current = null;
      return;
    }
    if (dockedAt.current === null) dockedAt.current = elapsedS;
    const shown = elapsedS - dockedAt.current;
    if (shown >= CONTROLS_DOCKED_MAX_S || (orderGiven && shown >= CONTROLS_DOCKED_MIN_S)) ctrl.toggleControls(false);
  }, [controlsDocked, elapsedS, orderGiven, ctrl]);
  // A void battle (relay restart) with friends in it: Regroup reopens the room for the same commanders.
  const voidLeader = !isSkirmish && hud.connectionGone ? voidRegroupLeader(config.seats, seatId) : null;
  const voidLeaderName = voidLeader ? (config.seats?.find((s) => s.id === voidLeader)?.name ?? 'your host') : null;
  const lostCopy = connectionLostCopy(hud.connectionErrorCode, hud.connectionEndedAway, hud.connectionCanReconnect, hud.connectionDropped, hud.connectionEndedOutcome, hud.connectionGone, false, voidLeader !== null);
  const reconnecting = !finished && hud.connection === 'connecting' && !hud.catchUp;
  // A skirmish runs on a local host: a brief stall there is a slow frame, never a server to wait on.
  const waiting = !finished && !isSkirmish && (hud.waitingFor.length > 0 || hud.stalled);
  const waitingText = waiting
    ? waitingNotice({ names: hud.waitingFor, elapsedS: hud.waitingElapsedS, stallS: hud.waitingStallS, graceS: hud.waitingGraceS, catchingUp: hud.waitingCatchingUp, selfCatchingUp: hud.waitingSelfCatchingUp })
    : null;
  const parkedText = isSkirmish ? null : parkedNotice(hud.parkedSeats);
  // "Continue without them" (the controller offers it once the relay has held the battle long enough).
  const stopWaitingTick = waitingText ? hud.stopWaitingTick : null;
  // Placing a power consumer the grid cannot carry: say so before the money is spent. Structures still
  // under construction count too (they join the grid when they finish).
  const placingDef = hud.placing ? hud.structures.find((s) => s.id === hud.placing) : undefined;
  const placingPowerWarning =
    placingDef && placingDef.power < 0 && hud.powerProduced - hud.powerConsumed + hud.powerPending + placingDef.power < 0
      ? `Uses ${-placingDef.power} power: this causes LOW POWER (radar offline, production and defences at half speed). Build a Power Plant first.`
      : null;

  if (skirmishEnded) {
    // Polish loop 67: a finished skirmish shown again from the route cache (browser Forward) keeps its
    // result and Same setup, as a reload shows them; only a skirmish left mid-battle says 'You left'.
    const card = skirmishEndedCard(isSkirmish ? loadSkirmish(config.matchId) : null);
    return (
      <div className="fixed inset-0">
        <SkirmishEnded {...card} left={!card.finished} />
      </div>
    );
  }

  return (
    <div className="fixed inset-0 flex select-none overflow-hidden bg-black text-slate-200">
      <div className="relative min-w-0 flex-1">
        <canvas
          ref={canvasRef}
          tabIndex={0}
          aria-label="Battlefield"
          className={`absolute inset-0 block touch-none outline-none ${hud.placing || hud.powerTargeting ? 'cursor-crosshair' : 'cursor-default'}`}
        />

        {/* A render error in a HUD piece stays here (canvas and seat survive), not in app/error.tsx. */}
        <HudErrorBoundary placement="overlay">
        {/* Left HUD column: the clock, then Field orders, then status chips and alerts, then support powers
            at the bottom. One flow container, so the pieces push each other down instead of stacking.
            Field orders sit above every chip that comes and goes (polish loop 33: a 'Structure online'
            alert or the placing chip moved its BUILD button under the cursor). */}
        {/* right-3: a long chip (a two-line notice) wraps 12 px short of the right edge like the rest
            (playtest 8: 'Rally point must be on open ground…' touched the phone's edge). */}
        <div className="pointer-events-none absolute bottom-3 left-3 right-3 top-3 flex flex-col items-start gap-2">
          {/* Every status line sits on a plate: bare text is unreadable over grass and beach terrain. */}
          <span className={`${HUD_CHIP} font-mono text-[11px] uppercase tracking-widest text-slate-300`}>
            {isSkirmish || isSkirmishMatchId(config.matchId) ? 'Skirmish' : `Op ${config.matchId}`} · {formatClock(hud.elapsedSeconds)}
            {hud.speedPct !== 100 && <span className={hud.speedPct > 100 ? 'text-amber-300' : 'text-sky-300'}> · {hud.speedPct / 100}x</span>}
          </span>
          {/* Hostile superweapons the player has seen: their charge countdown (polish loop 47). Tap: go to the site. */}
          {/* Unseen sites (siteId null) show too; the chip then has nowhere to go and says so. */}
          {!finished && !aimingTouch && hud.enemySuperweapons.map((w) => (
            <button
              key={w.key}
              type="button"
              onClick={() => ctrl.jumpToEnemySite(w.siteId)}
              title={
                w.siteId === null
                  ? `${w.country} ${w.name}: site not found yet. Scout to find it, then destroy it to stop the strike.`
                  : `${w.country} ${w.name}: go to the site. Destroying the site stops the strike.`
              }
              className={`pointer-events-auto w-fit max-w-[calc(100vw-1.5rem)] rounded-none border border-rose-500/70 bg-rose-950/80 px-2 py-0.5 font-mono text-[11px] uppercase tracking-widest text-rose-200 hover:brightness-125 active:brightness-125 ${touch ? 'min-h-10' : ''} ${
                w.ready || w.secondsLeft < 30 ? 'motion-safe:animate-pulse' : ''
              }`}
            >
              Enemy {w.name} {w.ready ? 'ready' : formatClock(w.secondsLeft)}
              {/* Playtest 12: a red timer alone gave no way to answer it; the Lance razed the base at 8:45. */}
              <span className="block text-left text-[10px] normal-case tracking-normal text-rose-200/80">
                {/* Playtest 13: a bare READY for 2.5 minutes, then one strike razed 7 structures. Say when it can fire. */}
                {w.ready && <span className="block font-semibold text-rose-100">{enemySuperweaponReadyText(w.holdUntilSeconds)}</span>}
                {w.siteId === null ? 'Scout to find its site, then destroy it' : `Destroy its site to stop it · ${touch ? 'tap' : 'click'} to look`}
              </span>
            </button>
          ))}

          {/* Phones while placing (playtest 8): the orders line steps aside so the HUD stack leaves the
              base ground free to tap; kept mounted, so its ticks and Hide choice survive. */}
          {showOrders && !finished && !hud.localDefeated && (
            // Playtest 10 (phone): aiming a support power, the orders, banner, CANCEL and alerts left under half
            // the map to aim in. The orders step aside then too.
            <div className={touch && (hud.placing || hud.powerTargeting) ? 'hidden' : 'contents'}>
            <FieldOrders
              structures={hud.structures}
              units={hud.unitGroups.flatMap((g) => g.units)}
              factoryUnits={hud.unitGroups.filter((g) => g.producerType === 'war_factory').flatMap((g) => g.units)}
              armyCount={hud.armyCount}
              attackArmyCount={hud.attackArmyCount}
              attackArmyStrength={hud.attackArmyStrength}
              attackArmyInfantry={hud.attackArmyInfantry}
              attackArmySiege={hud.attackArmySiege}
              harvesters={hud.harvesters}
              harvestersStalled={hud.harvestersStalled}
              onShowHarvester={() => ctrl.showStalledHarvester()}
              onSell={() => ctrl.armSell()}
              radar={hud.radar}
              enemyDirection={hud.enemyDirection}
              enemyRemnantsOnly={hud.enemyRemnantsOnly}
              touch={touch}
              minimapInDrawer={narrow}
              simple={simple}
              lowPower={hud.lowPower}
              powerSpare={hud.powerProduced - hud.powerConsumed + hud.powerPending}
              lastAttackLost={hud.lastAttackLost ?? 0}
              wipedPushMax={hud.wipedPushMax ?? 0}
              enemyArmySeen={hud.enemyArmySeen ?? 0}
              lastAttackLostReason={hud.lastAttackLostReason ?? null}
              lastAttackLostToDefences={hud.lastAttackLostToDefences ?? false}
              attackUnderway={hud.attackUnderway ?? null}
              onRecall={() => ctrl.recallArmy()}
              oreLow={hud.baseOre?.low ?? false}
              mcv={hud.mcv}
              mcvDeploying={hud.mcvDeploying}
              derrick={hud.derrickOrder}
              onCaptureDerrick={() => {
                ordersUsed();
                ctrl.captureDerrick();
              }}
              credits={hud.credits}
              incomePerMin={hud.incomePerMin}
              elapsedSeconds={hud.elapsedSeconds}
              enemyDefences={hud.enemyDefences}
              enemyBuildingsKnown={hud.enemyBuildingsKnown}
              refineryRoom={hud.refineryRoom}
              initialHidden={ordersMount === 'hidden'}
              onBuild={(id) => {
                ordersUsed();
                buildFromOrders(id);
              }}
              onTrain={(id, _producerId, count) => {
                ordersUsed();
                ctrl.queueUnitSpread(id, count);
              }}
              onToggleRepeat={(id) => {
                ordersUsed();
                ctrl.toggleRepeat(id);
              }}
              onAttack={() => {
                ordersUsed();
                ctrl.attackWithArmy(true);
              }}
              onScout={() => {
                ordersUsed();
                ctrl.scoutEnemy();
              }}
              onDeployMcv={() => ctrl.deployMcvNow()}
              onNextStructure={setOrdersNext}
              onPointerUp={refocusBattlefield}
            />
            </div>
          )}

          <div className="flex flex-col items-start gap-1 font-mono text-[11px] uppercase tracking-widest text-slate-300">
            {hud.placing && (
              <span className={`${HUD_CHIP} normal-case tracking-normal text-amber-300 sm:uppercase sm:tracking-widest`}>
                {touch ? 'Placing — tap the outline to build, or tap elsewhere to move it' : 'Placing structure — left-click to build, right-click / Esc to cancel'}
              </span>
            )}
            {placingPowerWarning && (
              <span role="status" className={`${HUD_CHIP} border-rose-400/60 normal-case tracking-normal text-rose-200`}>
                {placingPowerWarning}
              </span>
            )}
            {hud.cursorMode === 'repair' && (
              <span className={`${HUD_CHIP} text-emerald-300`}>
                {touch ? 'Repair — tap a damaged structure' : 'Repair mode — click a damaged structure to start/stop repairs, right-click / Esc to exit'}
              </span>
            )}
            {hud.cursorMode === 'sell' && (
              <span className={`${HUD_CHIP} text-amber-300`}>
                {touch ? 'Sell — tap a structure' : 'Sell mode — click a structure to sell it, right-click / Esc to exit'}
              </span>
            )}
            {hud.attackMoveArmed && (
              <span className={`${HUD_CHIP} text-rose-300`}>
                {touch ? 'Attack-move — tap a destination' : 'Attack-move — left-click a destination, right-click / Esc to cancel'}
              </span>
            )}
            {hud.moveArmed && (
              <span className={`${HUD_CHIP} text-emerald-200`}>
                {touch ? 'Move — tap a spot: units go there without stopping to fight' : 'Move — click a spot: units go there without stopping to fight'}
              </span>
            )}
            {hud.pingArmed && (
              <span className={`${HUD_CHIP} text-sky-200`}>
                {touch ? 'Ping — tap a spot' : 'Ping — click a spot, right-click / Esc to cancel'}
              </span>
            )}
            {hud.powerTargeting && (
              <span className={`${HUD_CHIP} text-pink-200`}>
                {hud.powers.find((p) => p.id === hud.powerTargeting)?.name ?? 'Power'} —{' '}
                {touch ? 'tap to aim, tap the circle to fire' : 'left-click a target, right-click / Esc to cancel'}
              </span>
            )}
            {/* Desktop aiming with the enemy HQ out of view (playtest 13: radar offline, the red mark was off
                screen and the minimap dark): the same camera jump the phone has beside Cancel. */}
            {!touch && hud.powerTargeting && hud.strikeIntel && !finished && (
              <button
                type="button"
                onClick={() => ctrl.jumpToStrikeIntel()}
                aria-label="Look at the enemy HQ (last intel)"
                className="pointer-events-auto flex min-h-[28px] items-center justify-center rounded-sm border border-rose-400/60 bg-black/85 px-3 font-mono text-xs font-semibold uppercase tracking-widest text-rose-200 hover:bg-rose-950"
              >
                Enemy HQ
              </button>
            )}
            {/* Touch has no right-click or Esc: a real button cancels placement, attack-move, power aim and tool modes. */}
            {touch && !finished && (hud.placing || hud.attackMoveArmed || hud.moveArmed || hud.pingArmed || hud.powerTargeting || hud.cursorMode !== 'normal') && (
              <button
                type="button"
                onClick={() => ctrl.cancelArmedAction()}
                className="pointer-events-auto flex min-h-10 min-w-24 items-center justify-center rounded-sm border border-rose-400/60 bg-black/85 px-3 font-mono text-xs font-semibold uppercase tracking-widest text-rose-200 active:bg-rose-950"
              >
                ✕ Cancel
              </button>
            )}
            {/* Phone aiming a power (playtest 11): no minimap and the ARMY/BASE cluster steps aside, so the
                camera jumps sit by Cancel: to the red last-intel marker, and home from the black shroud. */}
            {aimingTouch && !finished && (
              <div className="flex gap-2">
                {hud.strikeIntel && (
                  <button
                    type="button"
                    onClick={() => ctrl.jumpToStrikeIntel()}
                    aria-label="Look at the enemy HQ (last intel)"
                    className="pointer-events-auto flex min-h-10 items-center justify-center rounded-sm border border-rose-400/60 bg-black/85 px-3 font-mono text-xs font-semibold uppercase tracking-widest text-rose-200 active:bg-rose-950"
                  >
                    Enemy HQ
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => ctrl.centerOnHome()}
                  aria-label="Centre on your base"
                  className="pointer-events-auto flex min-h-10 items-center justify-center rounded-sm border border-slate-700 bg-black/85 px-3 font-mono text-xs font-semibold uppercase tracking-widest text-slate-200 active:bg-slate-800"
                >
                  Base
                </button>
              </div>
            )}
            {/* Opponents whose every commander left: they forfeit when the abandonment grace runs out. */}
            {!finished &&
              hud.players
                .filter((p) => p.abandonedInS !== null && p.relation !== 'self')
                .map((p) => (
                  // Polish loop 63: the live text has no per-second countdown (it was read out every second).
                  <span key={`abandon-${p.id}`} className={`${HUD_CHIP} border-amber-400/60 text-amber-200`}>
                    <span role="status" className="sr-only">
                      {p.countryName} abandoned: {p.relation === 'ally' ? 'leaves the field' : 'forfeits'} soon
                    </span>
                    <span aria-hidden>
                      {p.countryName} abandoned · {p.relation === 'ally' ? 'leaves the field' : 'forfeits'} in {p.abandonedInS}s
                    </span>
                  </span>
                ))}
            {/* Nations with no buildings left surrender when the clock runs out (or once their last units fall); an MCV gives a longer clock to deploy. */}
            {!finished &&
              hud.remnants.map((r) => {
                const p = hud.players.find((x) => x.id === r.id);
                if (r.self) {
                  return (
                    <span key={`remnant-${r.id}`} className={`${HUD_CHIP} border-amber-400/60 normal-case tracking-normal text-amber-200`}>
                      <span role="status" className="sr-only">
                        {remnantLiveText(null, r)}
                      </span>
                      <span aria-hidden>
                        {r.hasMcv ? `Your base is gone: deploy your MCV within ${r.surrenderInS}s or surrender` : `Your base is gone: you surrender in ${r.surrenderInS}s`}
                      </span>
                    </span>
                  );
                }
                return (
                  <span key={`remnant-${r.id}`} className={`${HUD_CHIP} border-rose-400/60 normal-case tracking-normal text-rose-200`}>
                    <span role="status" className="sr-only">
                      {remnantLiveText(p?.countryName || p?.name || 'Enemy', r)}
                    </span>
                    <span aria-hidden>{remnantText(p?.countryName || p?.name || 'Enemy', r)}</span>
                  </span>
                );
              })}
            {/* Visual twin of the voice alerts (works with sound off). Space jumps to the latest attacked spot. */}
            <div role="status" aria-live="polite" className="flex flex-col items-start gap-1 normal-case tracking-normal">
              {/* Phones: at most two chips (playtest 7: the stack covered a quarter of the screen). */}
              {/* Only the chip Space goes to says so (polish loop 37: every placed chip promised Space). */}
              {/* While placing, one (playtest 8: placing hint, CANCEL and two chips reached y=255). */}
              {/* Aiming a support power, one too (playtest 10: the stack reached y=265 on a 844 px phone). */}
              {(touch ? hud.alerts.slice(0, hud.placing || hud.powerTargeting ? 1 : 2) : hud.alerts).map((a) => {
                const cls = `rounded-none border px-2 py-0.5 font-mono text-[11px] uppercase tracking-widest ${
                  a.tone === 'danger'
                    ? 'border-rose-400/60 bg-rose-950/70 text-rose-200'
                    : a.tone === 'warn'
                      ? 'border-amber-400/60 bg-amber-950/60 text-amber-200'
                      : 'border-sky-400/50 bg-slate-950/70 text-sky-200'
                }`;
                // An alert with a place is a button that jumps the camera there (touch has no Space key;
                // desktop chips were inert spans in the pointer-events-none column).
                if (a.placed && a.tone !== 'info') {
                  return (
                    <button
                      key={a.id}
                      type="button"
                      onClick={() => ctrl.jumpToAlert(a.id)}
                      onPointerUp={refocusBattlefield}
                      className={`${cls} pointer-events-auto text-left hover:brightness-125 active:brightness-125 ${touch ? 'min-h-10' : ''}`}
                    >
                      {a.text}
                      <span className="text-slate-400">{touch ? ' · Tap: go there' : a.id === spaceAlertId ? ' · Click or Space: go there' : ' · Click: go there'}</span>
                    </button>
                  );
                }
                return (
                  <span key={a.id} className={cls}>
                    {a.text}
                  </span>
                );
              })}
            </div>
            {/* Role gating: why the last action was refused (another seat of this nation holds the role).
                Under the alerts, so a hint coming and going never moves a tappable alert chip (playtest 6). */}
            {hud.roleHint && !(hud.paused && !finished) && (
              <span role="status" className="w-fit rounded-none border border-amber-400/60 bg-black/80 px-2 py-0.5 normal-case tracking-normal text-amber-200">
                {hud.roleHint}
              </span>
            )}
            {/* Polish loop 41: say the objective once at match start (no HUD line said how to win).
                Touch screens get it inside the briefing chip below instead. */}
            {!touch && !finished && !hud.localDefeated && hud.elapsedSeconds < MISSION_SECONDS && (
              <span role="status" className={`${HUD_CHIP_COLUMN} normal-case tracking-normal text-[#f2b544]`}>
                {missionText(hud.enemyDirection, hud.enemyDirections)}
              </span>
            )}
            {/* Playtest 9 (phone): the tip could not be closed, lasted past a minute and doubled the Controls
                card. It closes with its X, after the first order, and while the Controls card is open.
                Polish loop 48: one briefing chip (short objective over a short tip, one X) as wide as the
                screen allows; the separate objective and 17rem tip chips stacked to ~27% of a 390x844 phone. */}
            {touch && !touchTipClosed && !hud.orderGiven && !hud.controlsOpen && !hud.placing && hud.cursorMode === 'normal' && !hud.powerTargeting && hud.elapsedSeconds < 90 && (
              // Playtest 10 (844x390): the 40 px X made a one-line chip two lines tall with the X sitting low.
              // Centred, with negative margins so the touch target no longer sets the chip's height.
              <span className="pointer-events-auto flex w-fit max-w-[calc(100vw-1.5rem)] items-center gap-1 whitespace-normal rounded-none border border-slate-700/70 bg-black/75 px-2 py-0.5 normal-case tracking-normal text-slate-300">
                <span className="flex flex-col py-0.5">
                  {/* Stays as long as the briefing chip (playtest 11: it went after ~5 s, often while a toast covered it). */}
                  {!finished && !hud.localDefeated && (
                    <span role="status" className="text-[#f2b544]">
                      {missionShortText(hud.enemyDirection, hud.enemyDirections)}
                    </span>
                  )}
                  <span>{TOUCH_TIP_TEXT}</span>
                </span>
                <button
                  type="button"
                  onClick={() => setTouchTipClosed(true)}
                  aria-label="Close briefing"
                  className="-my-2.5 -mr-2 flex h-10 w-10 shrink-0 items-center justify-center font-mono text-sm text-slate-400 active:text-slate-100"
                >
                  ✕
                </button>
              </span>
            )}
            {/* Desktop twin of the touch hint: how to give the first order (hidden once one was given). One
                action only, and not while the docked Controls card teaches the full set (polish loop 54). */}
            {!touch && newcomer && !finished && !hud.localDefeated && hud.selection.ownUnits > 0 && !hud.orderGiven && !hud.controlsOpen &&
              !hud.placing && hud.cursorMode === 'normal' && !hud.powerTargeting && !hud.attackMoveArmed && !hud.pingArmed && (
                <span role="status" className={`${HUD_CHIP_COLUMN} normal-case tracking-normal text-emerald-200`}>
                  {hud.simpleControls
                    ? 'Click the ground to send them · click an enemy to attack (? for more)'
                    : 'Right-click the ground to move · right-click an enemy to attack'}
                </span>
              )}
          </div>

          <div className="mt-auto flex w-full flex-col items-start gap-2" onPointerUp={refocusBattlefield}>
            {/* Polish loop 53 (390x844): the floating chat input covered the touch buttons and powers; on
                touch it sits in this column, above everything else in it. */}
            {commsOn && touch && (
              <CommsStrip
                open={chatOpen}
                touch
                inline
                hasAllies={() => ctrl.allyCountryIds().length > 0}
                onAllyChat={(text) => ctrl.sendAllyChat(text)}
                onGoToPing={(x, y) => {
                  ctrl.centerOnTile(x + 0.5, y + 0.5);
                  canvasRef.current?.focus({ preventScroll: true });
                }}
                onClose={() => {
                  setChatOpen(false);
                  canvasRef.current?.focus({ preventScroll: true });
                }}
              />
            )}
            {/* Phone aiming a power (polish loop 54, playtest 10: under half the map left to aim in): the
                cluster steps aside like Field orders does, kept mounted; only the aimed power stays. */}
            <div className={aimingTouch ? 'hidden' : 'contents'}>
            {/* The one-tap ATTACK's army (playtest 6): the camera follows it; this chip stops or resumes that. */}
            {!finished && hud.armyFollow && (
              <button
                type="button"
                onClick={() => ctrl.toggleFollowArmy()}
                aria-pressed={hud.armyFollow === 'following'}
                className={`pointer-events-auto flex min-h-10 items-center gap-2 rounded-sm border px-3 font-mono text-xs font-semibold uppercase tracking-widest ${
                  hud.armyFollow === 'following'
                    ? 'border-rose-400/70 bg-black/85 text-rose-200 active:bg-rose-950'
                    : 'border-slate-600 bg-black/80 text-slate-200 active:bg-slate-800'
                }`}
              >
                {hud.armyFollow === 'following' ? (
                  <>
                    Following army <span aria-hidden className="text-slate-400">✕</span>
                  </>
                ) : (
                  'Watch army'
                )}
              </button>
            )}
            {/* Touch: what is selected, on the battlefield (the drawer is usually closed), with a quick clear. */}
            {touch && !finished && hud.selection.count > 0 && (
              // Playtest 10 (phone): the whole chip was the clear button, so touching the info dropped the
              // army. The info is a status line; only the ✕ clears.
              <div
                role="status"
                className="pointer-events-auto flex min-h-10 max-w-[calc(100vw-1.5rem)] items-center gap-2 rounded-sm border border-emerald-400/60 bg-black/85 pl-3 font-mono text-xs font-semibold uppercase tracking-widest text-emerald-200"
              >
                {/* Playtest 7: '6 SELECTED' hid what the group is and how worn it is (the drawer had it). */}
                {/* Playtest 11: one truncated line read '10 Riflemen · 1 Light Tank · 1 …'; it wraps to two. */}
                <span className="line-clamp-2 min-w-0 py-1 normal-case leading-snug tracking-normal">{hud.selection.label || `${hud.selection.count} selected`}</span>
                {hud.selection.condition && (
                  <span
                    className={`shrink-0 ${
                      hud.selection.condition === 'healthy' || hud.selection.condition === 'building'
                        ? 'text-emerald-400'
                        : hud.selection.condition === 'damaged'
                          ? 'text-amber-300'
                          : 'text-rose-400'
                    }`}
                  >
                    {conditionText(hud.selection)}
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => ctrl.clearSelection()}
                  aria-label="Clear selection"
                  className="flex h-10 w-10 shrink-0 items-center justify-center border-l border-emerald-400/30 text-slate-400 active:bg-emerald-950"
                >
                  <span aria-hidden>✕</span>
                </button>
              </div>
            )}
            {/* Touch: the rally hint lived only in the closed drawer (playtest 5). */}
            {touch && !finished && showTouchRallyHint(hud) && (
              <p className="pointer-events-none rounded-sm border border-slate-700 bg-black/75 px-2 py-1 text-[11px] leading-snug text-slate-200">
                Tap open ground to set a rally point
              </p>
            )}
            {/* Touch: ARMY, and BASE as a way home from the black, unexplored shroud without the drawer. 48 px
                see-through buttons, with the support powers in one row below, so the cluster covers as
                little of the battlefield (new infantry, attackers at the base edge) as it can. */}
            {touch && !finished && !hud.seat.spectator && (
              // Polish loop 53: wraps instead of clipping a 7th button (ARMY..STOP online with an MCV, 390 px);
              // as the bottom row it keeps clear of the Build & command button (DRAWER_RESERVE).
              <div className={`flex max-w-full flex-wrap gap-2 ${drawerAllowed && hud.powers.length === 0 ? DRAWER_RESERVE : ''}`}>
                {!hud.localDefeated && (
                  <button
                    type="button"
                    onClick={() => ctrl.selectArmy(true)}
                    aria-label="Select all combat units"
                    className="pointer-events-auto flex h-12 w-12 items-center justify-center rounded-lg border border-slate-700 bg-slate-950/70 font-mono text-[11px] font-semibold uppercase tracking-widest text-slate-200 shadow-lg active:bg-slate-800"
                  >
                    Army
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => ctrl.centerOnHome()}
                  aria-label="Centre on your base"
                  className="pointer-events-auto flex h-12 w-12 items-center justify-center rounded-lg border border-slate-700 bg-slate-950/70 font-mono text-[11px] font-semibold uppercase tracking-widest text-slate-200 shadow-lg active:bg-slate-800"
                >
                  Base
                </button>
                {/* Online: chat and map pings without a keyboard (no Enter, no Alt+click on touch). */}
                {commsOn && (
                  <button
                    type="button"
                    onClick={() => setChatOpen(true)}
                    aria-label="Open chat"
                    className="pointer-events-auto flex h-12 w-12 items-center justify-center rounded-lg border border-slate-700 bg-slate-950/70 font-mono text-[11px] font-semibold uppercase tracking-widest text-slate-200 shadow-lg active:bg-slate-800"
                  >
                    Chat
                  </button>
                )}
                {commsOn && (
                  <button
                    type="button"
                    onClick={() => ctrl.armPing()}
                    aria-pressed={hud.pingArmed}
                    aria-label={hud.pingArmed ? 'Cancel the map ping' : 'Ping a spot on the map'}
                    className={`pointer-events-auto flex h-12 w-12 items-center justify-center rounded-lg border font-mono text-[11px] font-semibold uppercase tracking-widest shadow-lg ${
                      hud.pingArmed
                        ? 'border-sky-400 bg-sky-950/85 text-sky-200 active:bg-sky-900'
                        : 'border-slate-700 bg-slate-950/70 text-slate-200 active:bg-slate-800'
                    }`}
                  >
                    Ping
                  </button>
                )}
                {/* Skirmish: pause without opening the drawer. */}
                {isSkirmish && hud.canPause && (
                  <button
                    type="button"
                    onClick={() => ctrl.togglePause()}
                    aria-pressed={hud.paused}
                    aria-label={hud.paused ? 'Resume the skirmish' : 'Pause the skirmish'}
                    className={`pointer-events-auto flex h-12 w-12 items-center justify-center rounded-lg border font-mono text-[11px] font-semibold uppercase tracking-widest shadow-lg ${
                      hud.paused
                        ? 'border-amber-400 bg-amber-950/85 text-amber-200 active:bg-amber-900'
                        : 'border-slate-700 bg-slate-950/70 text-slate-200 active:bg-slate-800'
                    }`}
                  >
                    {hud.paused ? 'Play' : 'Pause'}
                  </button>
                )}
                {/* A selected MCV: DEPLOY right here (playtest 6: it lived only in the drawer, and only while idle). */}
                {!hud.localDefeated && hud.selection.canDeploy && (
                  <button
                    type="button"
                    onClick={() => ctrl.deploySelected()}
                    aria-label="Deploy the selected MCV into a Construction Yard"
                    className="pointer-events-auto flex h-12 min-w-12 items-center justify-center rounded-lg border border-amber-400/70 bg-amber-950/80 px-1 font-mono text-[10px] font-semibold uppercase tracking-widest text-amber-200 shadow-lg active:bg-amber-900"
                  >
                    Deploy
                  </button>
                )}
                {/* MOVE and STOP go last: they come and go with the selection, so they must not shift BASE / PAUSE under the thumb (playtest 5).
                    MOVE (polish loop 43): a tap is an attack-move, so a retreat needs a plain move for the next tap. */}
                {!hud.localDefeated && hud.selection.ownUnits > 0 && (
                  <button
                    type="button"
                    onClick={() => ctrl.armPlainMove()}
                    aria-pressed={hud.moveArmed}
                    aria-label={hud.moveArmed ? 'Cancel the move' : 'Move without fighting: tap a spot next (retreat)'}
                    className={`pointer-events-auto flex h-12 w-12 items-center justify-center rounded-lg border font-mono text-[11px] font-semibold uppercase tracking-widest shadow-lg ${
                      hud.moveArmed
                        ? 'border-emerald-400 bg-emerald-950/85 text-emerald-200 active:bg-emerald-900'
                        : 'border-slate-700 bg-slate-950/70 text-slate-200 active:bg-slate-800'
                    }`}
                  >
                    Move
                  </button>
                )}
                {!hud.localDefeated && hud.selection.ownUnits > 0 && (
                  <button
                    type="button"
                    onClick={() => ctrl.stopSelected()}
                    aria-label="Selected units stop and hold position"
                    className="pointer-events-auto flex h-12 w-12 items-center justify-center rounded-lg border border-slate-700 bg-slate-950/70 font-mono text-[11px] font-semibold uppercase tracking-widest text-slate-200 shadow-lg active:bg-slate-800"
                  >
                    Stop
                  </button>
                )}
              </div>
            )}
            </div>
            {/* The world keeps running behind the results: no power timers once the match is decided. */}
            {!finished && hud.powers.length > 0 && (
              <div className={`max-w-full ${drawerAllowed ? DRAWER_RESERVE : ''}`}>
                <SupportPowers
                  powers={hud.powers}
                  targeting={hud.powerTargeting}
                  onSelect={(id) => ctrl.togglePowerTargeting(id)}
                  onExplain={(text) => ctrl.explainUnavailable(text)}
                  compact={touch}
                  only={aimingTouch ? hud.powerTargeting : null}
                />
              </div>
            )}
          </div>
        </div>
        {/* Playtest 12: the first-run card stayed undimmed over the Leave dialog and the 'Skirmish left' report. */}
        {hud.controlsOpen && !finished && !showDefeat && !connectionLost && !forfeit && !backConfirmShown && (
          <ControlsCard
            touch={touch}
            comms={!isSkirmish}
            docked={hud.controlsDocked}
            pause={isSkirmish}
            diplomacy={!!hud.diplomacy}
            simple={simple}
            onSimpleChange={(on) => simpleControls.set(on)}
            onClose={() => ctrl.toggleControls(false)}
          />
        )}
        {commsOn && !touch && (
          <CommsStrip
            open={chatOpen}
            touch={touch}
            hasAllies={() => ctrl.allyCountryIds().length > 0}
            onAllyChat={(text) => ctrl.sendAllyChat(text)}
            onGoToPing={(x, y) => {
              ctrl.centerOnTile(x + 0.5, y + 0.5);
              canvasRef.current?.focus({ preventScroll: true });
            }}
            onClose={() => {
              setChatOpen(false);
              canvasRef.current?.focus({ preventScroll: true });
            }}
          />
        )}
        {backConfirmShown && (
          <div className="absolute inset-0 z-40 flex items-center justify-center bg-black/70 p-3">
            <section
              ref={backDialogRef}
              role="alertdialog"
              aria-modal="true"
              aria-labelledby="back-confirm-title"
              aria-describedby="back-confirm-body"
              className="w-[min(26rem,100%)] rounded-sm border border-l-2 border-[#1f2a36] border-l-[#f87171] bg-[#0d131a] p-5 shadow-md shadow-black/40"
            >
              <h2 id="back-confirm-title" className="font-mono text-lg font-bold uppercase tracking-[0.2em] text-[#f87171]">
                {isSkirmish ? 'Leave skirmish?' : 'Leave match?'}
              </h2>
              <p id="back-confirm-body" className="mt-2 text-sm text-[#c4ced8]">
                {isSkirmish
                  ? hud.elapsedSeconds >= SKIRMISH_FORFEIT_AFTER_S && !hud.localDefeated
                    ? 'Ends this skirmish and counts as a loss: it cannot be resumed.'
                    : 'Ends this skirmish: it cannot be resumed.'
                  : // Playtest 10: the defeat was only said in the toast after leaving.
                    hud.localDefeated
                    ? 'Your nation has fallen (recorded as a defeat): you cannot rejoin a running online match.'
                    : 'Forfeits your seat and counts as a defeat: you cannot rejoin a running online match.'}
              </p>
              <div className="mt-4 flex flex-wrap gap-2">
                <button
                  type="button"
                  autoFocus
                  onClick={() => {
                    setBackConfirm(false);
                    canvasRef.current?.focus({ preventScroll: true });
                  }}
                  className="min-h-11 rounded-sm border border-[#f2b544] bg-[#f2b544] px-4 py-2 font-mono text-xs font-semibold uppercase tracking-widest text-black hover:bg-[#f5c76b]"
                >
                  {isSkirmish ? 'Stay in skirmish' : 'Stay in match'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setBackConfirm(false);
                    if (isSkirmish && !finished && !hud.localDefeated) {
                      // The record is written now (it counts as left); the report stays until they move on.
                      writeRecord(outcome);
                      // Paused for good (the dialog's own pause is undone when it closes) and no hotkeys.
                      ctrl.endLocally();
                      setForfeit({ stats: ctrl.statsNow(), seconds: hud.elapsedSeconds, counted: hud.elapsedSeconds >= SKIRMISH_FORFEIT_AFTER_S });
                      return;
                    }
                    leave();
                  }}
                  className="min-h-11 rounded-sm border border-rose-500/60 px-4 py-2 font-mono text-xs uppercase tracking-widest text-rose-200 hover:bg-rose-500/15"
                >
                  {isSkirmish ? 'Leave skirmish' : 'Leave match'}
                </button>
              </div>
            </section>
          </div>
        )}
        {diplomacyOpen && hud.diplomacy && !finished && !showDefeat && !connectionLost && (
          <div className="absolute right-3 top-3 z-20" onPointerUp={refocusBattlefield}>
            <DiplomacyPanel
              diplomacy={hud.diplomacy}
              modeLabel={skirmishSetup ? skirmishDiplomacyLabel(skirmishSetup) : undefined}
              nations={hud.nations}
              onPropose={(id) => ctrl.proposeAlliance(id)}
              onRespond={(from, accept) => ctrl.respondAlliance(from, accept)}
              onCancel={(id) => ctrl.cancelProposal(id)}
              onVeto={(id) => ctrl.vetoProposal(id)}
              onLeave={() => ctrl.leaveAlliance()}
              onSuggest={(action, id) => ctrl.suggestToPresident(action, id)}
              onClose={() => {
                setDiplomacyOpen(false);
                canvasRef.current?.focus({ preventScroll: true });
              }}
            />
          </div>
        )}

        {/* Playtest 8: the first frames after a load or reload leave out the base and units until their
            art is ready; hold a cover instead of showing bare terrain. */}
        {hud.artLoading && !hud.catchUp && !connectionLost && (
          <div role="status" aria-live="polite" className="fixed inset-0 z-50 flex items-center justify-center bg-[#0b1014]">
            <div className="text-center">
              <div className="font-mono text-[10px] uppercase tracking-[0.35em] text-teal-300/70">Stand by</div>
              <div className="mt-2 font-mono text-sm font-bold uppercase tracking-[0.25em] text-slate-200">Deploying to the battlefield…</div>
            </div>
          </div>
        )}

        {hud.catchUp && !connectionLost && (
          <div role="status" aria-live="polite" className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-[2px]">
            <div className="w-[min(26rem,92vw)] rounded-sm border border-teal-400/40 bg-[#0d131a]/95 p-6 text-center shadow-2xl">
              <div className="font-mono text-[10px] uppercase tracking-[0.35em] text-teal-300/70">Uplink restored</div>
              <h2 className="mt-2 font-mono text-lg font-bold uppercase tracking-[0.2em] text-slate-100">Reconnecting to your battle…</h2>
              <p className="mt-2 text-sm text-slate-400">
                Catching up on what happened while you were away
                {hud.catchUp.secondsLeft > 0 ? ` (${formatClock(hud.catchUp.secondsLeft)} of battle to replay)` : ''}.
              </p>
              <div className="mt-4 h-2 overflow-hidden rounded-sm border border-slate-700 bg-slate-900">
                <div className="h-full bg-teal-400/80 transition-[width] duration-200" style={{ width: `${hud.catchUp.percent}%` }} />
              </div>
              <div className="mt-1 text-right font-mono text-[10px] tabular-nums text-slate-400">{hud.catchUp.percent}%</div>
            </div>
          </div>
        )}

        {/* Top banners stack in one column, right of the left HUD column on wide screens, so the
            newcomer hints, Field orders and the base in the middle of the view are never covered.
            Narrow screens have no room beside that column: the banners sit below its timer, orders
            and alerts instead of on top of them (playtest 4 batch 2: PAUSED hid the match clock). */}
        <div className="pointer-events-none absolute inset-x-3 top-[38%] z-10 flex flex-col items-center gap-2 md:left-[23.5rem] md:top-6">
          {hud.paused && !finished && !backConfirmShown && !forfeit && (
            <button
              type="button"
              onClick={() => ctrl.togglePause(false)}
              className="pointer-events-auto whitespace-nowrap rounded-sm border border-amber-400/70 bg-black/85 px-4 py-3 font-mono text-sm font-semibold uppercase tracking-[0.2em] text-amber-200 shadow-2xl hover:bg-black/95 sm:px-6 sm:tracking-[0.25em]"
            >
              Paused
              <span className="ml-2 text-xs tracking-wider text-slate-400 sm:ml-3 sm:tracking-widest">
                <span aria-hidden>· </span>
                {touch ? 'Tap to resume' : 'P to resume'}
              </span>
            </button>
          )}
          {/* Paused: the refusal hint sits right under the banner (the left HUD column is behind it on phones). */}
          {hud.paused && !finished && hud.roleHint && (
            <span
              role="status"
              className="max-w-full rounded-sm border border-amber-400/60 bg-black/85 px-3 py-1 text-center font-mono text-[11px] text-amber-200 shadow-lg"
            >
              {hud.roleHint}
            </span>
          )}

          {reconnecting && (
            <div
              role="status"
              className="rounded border border-amber-400/40 bg-black/80 px-4 py-2 font-mono text-xs uppercase tracking-widest text-amber-200 shadow-lg"
            >
              Connection dropped — reconnecting…
            </div>
          )}

          {waiting && !connectionLost && !reconnecting && waitingText && (
            <div
              role="status"
              className="max-w-full rounded border border-amber-400/40 bg-black/80 px-4 py-2 text-center font-mono text-xs uppercase tracking-widest text-amber-200 shadow-lg"
            >
              <div>{waitingText.title}</div>
              {waitingText.detail && <div className="mt-1 normal-case tracking-normal text-amber-200/75">{waitingText.detail}</div>}
              {/* A frozen opponent no longer holds everyone for 45 s (playtest 6): after a short wait any
                  player may go on without them (the relay parks their seat: they can still rejoin). */}
              {stopWaitingTick !== null && (
                <button
                  type="button"
                  onClick={() => getRelay().send({ type: 'STOP_WAITING', tick: stopWaitingTick })}
                  className="pointer-events-auto mt-2 min-h-10 rounded-sm border border-amber-400/70 bg-amber-950/60 px-3 py-1.5 font-mono text-[11px] font-semibold uppercase tracking-[0.15em] text-amber-100 hover:bg-amber-900/70"
                >
                  Continue without them
                </button>
              )}
            </div>
          )}

          {!waiting && !finished && parkedText && (
            <div
              role="status"
              className="max-w-full rounded border border-amber-400/30 bg-black/75 px-3 py-1.5 text-center font-mono text-[11px] text-amber-200/90 shadow-lg"
            >
              {parkedText}
            </div>
          )}

          {hud.desyncTick !== null && (
            <div
              role="alert"
              title={`Desync at tick ${hud.desyncTick}`}
              className="pointer-events-auto flex max-w-full flex-wrap items-center justify-center gap-x-3 gap-y-1.5 rounded border border-rose-500/60 bg-rose-950/90 px-4 py-2 text-center shadow-lg"
            >
              <div>
                <div className="font-mono text-xs font-semibold uppercase tracking-widest text-rose-200">{desyncCopy().title}</div>
                <div className="mt-0.5 text-xs text-rose-100/85">{desyncCopy().detail}</div>
              </div>
              <button
                type="button"
                onClick={leave}
                className="rounded-sm border border-rose-400/70 px-3 py-1.5 font-mono text-[11px] uppercase tracking-widest text-rose-100 hover:bg-rose-500/20"
              >
                Leave match
              </button>
            </div>
          )}
        </div>

        {connectionLost && !finished && (
          <ResultsOverlay
            eyebrow="Comms"
            title={lostCopy.title}
            tone={endedOutcome === 'win' ? 'win' : endedOutcome === 'draw' ? 'neutral' : 'loss'}
            body={lostCopy.body}
            actions={
              lostCopy.action === 'reload'
                ? [
                    { label: 'Reload', onClick: () => window.location.reload(), primary: true },
                    { label: 'Back to HQ', onClick: leave },
                  ]
                : lostCopy.action === 'reconnect'
                  ? [
                      { label: 'Reconnect', onClick: () => void getRelay().reconnectMatch(), primary: true },
                      { label: 'Back to HQ', onClick: leave },
                    ]
                : lostCopy.action === 'none'
                  ? [{ label: 'Back to HQ', onClick: leave, primary: true }]
                  : lostCopy.action === 'reopen'
                  ? [
                      {
                        label: voidLeader === seatId ? 'Regroup' : regrouping ? `Waiting for ${voidLeaderName}…` : 'Regroup',
                        onClick: regroupVoid,
                        primary: true,
                        busy: regrouping && voidLeader === seatId,
                      },
                      { label: 'Play again', onClick: playAgain, busy: isBusy(qp.state) },
                      { label: 'Back to HQ', onClick: leave },
                    ]
                  : lostCopy.action === 'regroup'
                    ? [
                        { label: hud.regroupWaiting ? `Regroup · ${hud.regroupWaiting} waiting` : 'Regroup', onClick: regroup, primary: true, busy: regrouping },
                        { label: 'Play again', onClick: playAgain, busy: isBusy(qp.state) },
                        { label: 'Back to HQ', onClick: leave },
                      ]
                    : [
                      { label: 'Play again', onClick: playAgain, primary: true, busy: isBusy(qp.state) },
                      { label: 'Back to HQ', onClick: leave },
                    ]
            }
          >
            {/* Playtest 11: the 'ended while away' card had no stats; show how it stood when contact was lost. */}
            {hud.connectionEndedAway && (
              <MatchStats rows={ctrl.statsNow()} durationSeconds={hud.elapsedSeconds} label="Lost contact at" grouped={hud.statsGrouped} />
            )}
          </ResultsOverlay>
        )}

        {finished && dismissedResults && narrow && (
          // Playtest 7 (phone): the observer view had no minimap (it lives in the closed drawer), so the
          // 128x128 map could only be dragged around. Tap or drag on it to look anywhere.
          <canvas
            ref={(el) => {
              obsMinimapRef.current = el;
              if (el) ctrl.drawMinimap(el);
            }}
            aria-label="Minimap: tap to look there"
            className="absolute bottom-20 left-3 z-10 block w-[min(46vw,240px)] touch-none rounded-sm bg-black ring-1 ring-slate-600"
            style={{ aspectRatio: '2 / 1' }}
            onPointerDown={(ev) => {
              const r = ev.currentTarget.getBoundingClientRect();
              ctrl.minimapJump(ev.clientX - r.left, ev.clientY - r.top, r.width);
              obsDragging.current = true;
              ev.currentTarget.setPointerCapture(ev.pointerId);
            }}
            onPointerMove={(ev) => {
              if (!obsDragging.current) return;
              const r = ev.currentTarget.getBoundingClientRect();
              ctrl.minimapJump(ev.clientX - r.left, ev.clientY - r.top, r.width);
            }}
            onPointerUp={() => (obsDragging.current = false)}
            onPointerCancel={() => (obsDragging.current = false)}
          />
        )}

        {finished && dismissedResults && (
          <button
            type="button"
            onClick={() => setDismissedResults(false)}
            className="absolute bottom-6 left-1/2 z-10 -translate-x-1/2 rounded-sm border border-[#f2b544]/60 bg-black/80 px-4 py-2 pointer-coarse:min-h-11 font-mono text-xs uppercase tracking-widest text-[#f2b544] hover:bg-[#f2b544]/15"
          >
            Show results
          </button>
        )}

        {finished && holding && (
          <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center" role="status" aria-live="assertive">
            <div
              className={`outcome-in border-y bg-black/55 px-10 py-4 font-mono text-4xl font-bold uppercase tracking-[0.3em] shadow-lg shadow-black/40 sm:text-6xl ${
                resultsTone === 'win' ? 'border-[#2dd4bf]/60 text-[#2dd4bf]' : resultsTone === 'loss' ? 'border-[#f87171]/60 text-[#f87171]' : 'border-slate-400/60 text-slate-200'
              }`}
            >
              {resultsTitle}
            </div>
          </div>
        )}

        {finished && !dismissedResults && !holding && (
          <ResultsOverlay
            title={resultsTitle}
            tone={resultsTone}
            badge={hud.finishedCopy?.eliminated ? 'Eliminated' : null}
            body={hud.finishedCopy?.body ?? ''}
            recordLine={recordLine}
            roster={roster}
            actions={endActions('View battlefield', () => setDismissedResults(true))}
            lead={resultLeads.map((l) => (
              <p key={l} className="mt-2 text-sm font-semibold text-[#2dd4bf]">
                {l}
              </p>
            ))}
          >
            {hud.matchStats && <MatchStats rows={hud.matchStats} durationSeconds={hud.elapsedSeconds} grouped={hud.statsGrouped} />}
          </ResultsOverlay>
        )}

        {!finished && hud.localDefeated && dismissedDefeat && !connectionLost && (
          <button
            type="button"
            onClick={() => setDismissedDefeat(false)}
            className={`absolute left-1/2 z-10 -translate-x-1/2 rounded-sm border border-[#f87171]/60 bg-black/80 px-4 py-2 font-mono text-xs uppercase tracking-widest text-[#f87171] hover:bg-[#f87171]/15 ${
              narrow ? 'bottom-20' : 'bottom-6'
            }`}
          >
            After-action report
          </button>
        )}

        {forfeit && (
          <ResultsOverlay
            title="Skirmish left"
            tone="loss"
            body={
              forfeit.counted
                ? 'You left the battle: it counts as a loss. Here is how it stood.'
                : 'You left the battle early: not counted against your record. Here is how it stood.'
            }
            roster={roster}
            actions={[
              ...(rematch ? [{ label: 'Rematch', onClick: rematch, primary: true }] : []),
              { label: 'Change setup', onClick: changeSetup, primary: !rematch },
              { label: 'Back to HQ', onClick: () => navigateAway(exitHref) },
            ]}
          >
            <MatchStats rows={forfeit.stats} durationSeconds={forfeit.seconds} label="Left at" grouped={hud.statsGrouped} />
          </ResultsOverlay>
        )}

        {showDefeat && !forfeit && (
          <ResultsOverlay
            title={hud.defeatCopy?.title ?? 'Defeat'}
            tone={hud.defeatCopy?.tone ?? 'loss'}
            body={hud.defeatCopy?.body ?? 'Your forces have been destroyed. Keep watching, or move on.'}
            roster={roster}
            actions={endActions('Keep watching', keepWatching)}
            lead={
              allianceAlive && (
                <p className="mt-2 text-sm font-semibold text-[#2dd4bf]">Stay to share the win if your allies hold. Leaving now counts as a defeat.</p>
              )
            }
          >
            {hud.matchStats && (
              <MatchStats rows={hud.matchStats} durationSeconds={defeatAt ?? hud.elapsedSeconds} label="Fell at" grouped={hud.statsGrouped} />
            )}
          </ResultsOverlay>
        )}
        </HudErrorBoundary>
      </div>

      {drawerAllowed && (
        <>
          <button
            type="button"
            onClick={() => setDrawerOpen(true)}
            aria-expanded={drawerOpen}
            aria-controls="command-sidebar"
            aria-label={`Build and command: $${hud.credits.toLocaleString('en-US')}, ${hud.lowPower ? 'low power' : 'power OK'}`}
            // A fixed width (DRAWER_RESERVE keeps the bottom-left row clear of it); below 380 px a two-line
            // BUILD / credits block, so it never covers the superweapon tile (polish loop 53, 360x780).
            className="absolute bottom-4 right-3 z-20 flex min-h-[48px] w-[7.5rem] flex-col items-end justify-center overflow-hidden rounded-sm border border-[#f2b544]/60 bg-[#0d131a]/90 px-2 py-1.5 text-right shadow-lg min-[380px]:w-[10.5rem] min-[380px]:px-3"
          >
            <span aria-hidden className="whitespace-nowrap font-mono text-[11px] font-semibold uppercase tracking-[0.18em] text-[#f2b544]">
              Build<span className="max-[379px]:hidden"> &amp; command</span>
            </span>
            <span aria-hidden className={`whitespace-nowrap font-mono text-[11px] tabular-nums ${hud.lowPower ? 'text-rose-300' : 'text-slate-300'}`}>
              ${hud.credits.toLocaleString('en-US')}
              <span className="max-[379px]:hidden"> · {hud.lowPower ? 'low power' : 'power OK'}</span>
              {hud.lowPower && <span className="min-[380px]:hidden"> · low</span>}
            </span>
          </button>
          {drawerOpen && (
            <button
              type="button"
              aria-label="Close command sidebar"
              tabIndex={-1}
              onClick={() => setDrawerOpen(false)}
              className="fixed inset-0 z-20 bg-black/40"
            />
          )}
        </>
      )}

      {/* Seat lost: the battle goes on without this player, so the build panel is greyed out and inert. */}
      <div
        // Behind the Leave dialog and the 'Skirmish left' report the sidebar is inert, so it looks it (playtest 12).
        className={connectionLost && !finished ? 'contents [&>*]:opacity-40 [&>*]:grayscale' : backConfirmShown || forfeit ? 'contents [&>*]:opacity-40' : 'contents'}
        inert={(connectionLost && !finished) || backConfirmShown || !!forfeit}
        onPointerUp={refocusBattlefield}
      >
      <HudErrorBoundary placement="sidebar">
      <Sidebar
        drawer={narrow ? { open: drawerOpen && drawerAllowed, onClose: () => setDrawerOpen(false), notice: drawerNotice } : null}
        hud={hud}
        minimapRef={minimapRef}
        onMinimapPoint={(x, y, w, shift) => ctrl.minimapJump(x, y, w, shift)}
        onMinimapCommand={(x, y, w, shift) => ctrl.minimapCommand(x, y, w, shift)}
        onTogglePause={isSkirmish && !forfeit ? () => ctrl.togglePause() : undefined}
        onSetSpeed={isSkirmish ? (pct) => ctrl.setSpeed(pct) : undefined}
        onBuildStructure={buildStructure}
        nextStructureId={repeatGoal}
        onBuildUnit={(id, producerId, count) => ctrl.queueUnit(id, producerId, count)}
        onCancelUnit={(id, producerId) => ctrl.cancelUnit(id, producerId)}
        onToggleRepeat={(id) => ctrl.toggleRepeat(id)}
        onUnavailable={(why) => ctrl.explainUnavailable(why)}
        onDeploy={() => ctrl.deploySelected()}
        onUnload={() => ctrl.unloadSelected()}
        onStop={() => ctrl.stopSelected()}
        onHome={() => {
          ctrl.centerOnHome();
          setDrawerOpen(false);
        }}
        onWatchFront={() => {
          ctrl.watchFront();
          setDrawerOpen(false);
        }}
        onControls={() => {
          ctrl.toggleControls();
          setDrawerOpen(false);
        }}
        onRelationColors={() => ctrl.toggleRelationColors()}
        onChat={
          commsOn
            ? () => {
                setChatOpen(true);
                setDrawerOpen(false);
              }
            : undefined
        }
        onAssignRole={(id, role) => ctrl.assignRole(id, role)}
        onClaimRole={(role) => ctrl.claimVacantRole(role)}
        onCancelQueueItem={(id, index, unitTypeId) => ctrl.cancelQueueItem(id, index, unitTypeId)}
        onDiplomacy={() => {
          setDiplomacyOpen((o) => !o);
          setDrawerOpen(false);
        }}
        diplomacyOpen={diplomacyOpen}
        onLeave={
          guardBack
            ? () => {
                // One confirm for every exit (polish loop 49): the Leave dialog pauses a skirmish and says
                // when leaving counts as a loss; the sidebar's own armed state showed neither.
                setDrawerOpen(false);
                setBackConfirm(true);
              }
            : leave
        }
        leaveLabel={isSkirmish ? 'Leave skirmish' : 'Leave match'}
        onToolMode={(m) => {
          ctrl.toggleCursorMode(m);
          setDrawerOpen(false);
        }}
        onMinimapPing={isSkirmish ? undefined : (x, y, w) => ctrl.minimapPing(x, y, w)}
      />
      </HudErrorBoundary>
      </div>
    </div>
  );
}
