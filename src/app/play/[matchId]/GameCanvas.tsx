'use client';

import { startTransition, useCallback, useEffect, useEffectEvent, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { useRouter } from 'next/navigation';
import { nationOfSeat, type MatchConfig, type PlayerId } from '@/shared/types';
import type { SkirmishBot } from '@/engine';
import { getMapCatalogEntry, type MapId } from '@/config/maps/catalog';
import { clearSkirmish, holdSkirmishMounted, loadSkirmish, markSkirmishFinished, nextChallenge, skirmishEndedCard, pinSkirmishCountries, planSkirmish, skirmishDiplomacyLabel, skirmishOpponentNationId, skirmishSetupQuery, startingAllies, stepDifficulty, type SkirmishSetup } from '@/lib/skirmish';
import { CRISIS_WIN, crisisChoice, startCrisis } from '@/lib/crisis';
import { CHAIR_PRESIDENT, firstOffered } from '@/config/theatre';
import { operationResultLines } from '@/app/home/operations';
import { CAMPAIGN_WON, campaignProgress, followingBattle, isFinale } from '@/lib/campaign';
import { battleBrief, briefOf } from '@/lib/battleBrief';
import { friendsStillHere, getRelay, relayStore, type RegroupFailure } from '@/lib/relayClient';
import { joinAndSeat, quickPlay, quickPlayStore, isBusy, regroupVoidBattle, startSkirmish, voidRegroupLeader } from '@/lib/quickPlay';
import { dismissToast, showToast } from '@/app/toasts/toastStore';
import { record, upgradeAbandoned, voidAbandoned, deriveStats, finishedCount, NEWCOMER_MATCHES, SKIRMISH_FORFEIT_AFTER_S, type HistoryEntry, type MatchResult } from '@/lib/history';
import { battleAwards, countBattle } from '@/lib/career';
import { useCareer, useHistory } from '@/app/identity/useProfile';
import { touchRecent } from '@/lib/contacts';
import { getCountry, isCountryId } from '@/config/countries';
import { buildHistoryEntry, matchHumans } from './game/matchRecord';
import NationEmblem from '@/app/components/NationEmblem';
import MatchHighlights from './MatchHighlights';
import ServiceAwards from './ServiceAwards';
import { defeatTip, highlightCards, personalChallenge } from './game/highlights';
import LeaveDialog from './LeaveDialog';
import Finale from './Finale';
import ResultsOverlay, { type ResultAction } from './ResultsOverlay';
import FieldOrders, { type OrderTold } from './FieldOrders';
import SuperweaponTimers from './hud/SuperweaponTimers';
import { PAD, onPadPress } from './game/gamepad';
import { RIDE_OFFER_S } from './game/rideOffer';
import { aimText, nationNotices } from './game/notices';
import OperationGoal from './hud/OperationGoal';
import { CAMPAIGN } from '@/config/campaign';
import ControlsCard from './ControlsCard';
import { battleTitle } from './game/tabTitle';
import { learnedChoice, simpleControls, simpleControlsOn } from '@/lib/simpleControls';
import { fieldOrders, fieldOrdersMount, usedOrdersChoice } from '@/lib/fieldOrders';
import { getGameController, type HudSnapshot } from './game/controller';
import { parkedNotice, slowNotice, waitingNotice } from './game/waitingNotice';
import type { MatchStatsRow } from './game/results';
import { goalOrder, goalWinText } from './game/operationGoal';
import { DroneLesson } from './game/droneLesson';
import { TOUCH_LESSON_TEXT } from './game/touchLessons';
import { MISSION_SECONDS, connectionLostCopy, desyncCopy, missionShortText, missionText, regroupOfferCopy } from './game/hudText';
import MatchStats from './MatchStats';
import HudErrorBoundary from './HudErrorBoundary';
import SkirmishEnded from './SkirmishEnded';
import CommsStrip from './CommsStrip';
import PlayersDrawer, { type AllianceActions } from './hud/PlayersDrawer';
import AlertSlot from './hud/AlertSlot';
import RideHud from './hud/RideHud';
import { FirstRide } from './hud/RideOrders';
import BuildSheet from './hud/BuildSheet';
import MinimapPanel from './hud/MinimapPanel';
import DroneButton from './hud/DroneButton';
import PhoneDock from './hud/PhoneDock';
import ResourceBar from './hud/ResourceBar';
import BattleMenu from './hud/BattleMenu';
import TopActions from './hud/TopActions';
import WideHud from './hud/WideHud';
import ChairDeck, { AimStrip, ChairStep } from './hud/crisis/ChairDeck';
import CrisisTalk, { TalkBoard } from './hud/crisis/CrisisTalk';
import CrisisTop, { Asked, Incoming, WarBanner } from './hud/crisis/CrisisTop';
import SidePanel from './hud/crisis/SidePanel';
import CrisisReport from './hud/crisis/CrisisReport';
import TouchDrive, { TouchDrone } from './hud/TouchDrive';
import ViewSwitch, { ViewFold } from './hud/ViewSwitch';
import { INK } from './game/hudInk';
import { Bar, BarButton, Message } from './hud/Message';
import { Figure, HudButton, HudLabel, HudNote, KeyCap, Meter, OnGamepad } from './hud/ui';
import { warmBattle } from '@/app/earth/warm';
import { destinationOf } from './loading/destination';
import { LoadingScreen } from './loading/LoadingScreen';
import { StillLoading } from './loading/StillLoading';
import { loadingShare } from './loading/share';
import { useBattleWorld } from './useBattleWorld';
import { useEarthLanding } from './useEarthLanding';
import type { Insets } from './game/iso';
import { breakNotices, pendingOffers } from './game/diplomacy';
import { CHAIR_COLUMN_W, CHAIR_DECK_H, CHAIR_DECK_PHONE_H, CHAIR_TABS_H, HUD_GAP, HUD_INSETS, HUD_SCALE, HUGE_QUERY, LARGE_QUERY, NARROW_QUERY, PHONE_CRISIS_INSETS, PHONE_CRISIS_SIDEWAYS_INSETS, PHONE_INSETS, PHONE_SIDEWAYS_INSETS, STACK_QUERY, TIGHT_QUERY } from './hud/hudLayout';
import { useDiplomacyToasts } from './useDiplomacyToasts';
import { useMedia } from './useMedia';
import { useWakeLock } from './useWakeLock';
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
const FINISH_DEAF_MS = 700;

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
/** How wide a status line of the left HUD column may be. */
/** On a touch screen the offer to drive a unit waits so long: first the first order, s. */
const TOUCH_RIDE_OFFER_S = 14;
const HUD_CHIP = 'w-fit max-w-[calc(100vw-1rem)] short:max-w-[calc(50vw-0.75rem)]';
/**
 * A HUD chip held to the left column's width (the Field orders panel, 17rem). Playtest 8: HUD_CHIP's
 * own max-width won over a second max-w class, so the first-order hint ran one 820 px line across the
 * middle of the base and the selected units.
 */
const HUD_CHIP_COLUMN = 'w-fit max-w-[min(17rem,calc(100vw-1rem))]';
/** A line between the outcome and what to do next. */
const LEAD = 'mt-3 border-l-4 border-[var(--cta)] pl-3 text-[15px] leading-snug text-[var(--text-strong)]';
/** How long a new commander is told how to select something. */
const FIRST_CLICK_LESSON_S = 60;
/** On wide windows, with one notice at a time, the offer of a first ride leads for this long; the objective follows. */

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
  const worldRef = useRef<HTMLDivElement>(null);
  const backdropRef = useRef<HTMLDivElement>(null);
  const minimapRef = useRef<HTMLCanvasElement>(null);
  /** Phones after the match ('View battlefield'): the dock, home of the minimap, is gone. */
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
  // Phones (either way up) and small windows: a top row, a bottom dock and the Build sheet. Wide windows get WideHud.
  const narrow = useMedia(NARROW_QUERY);
  const stacked = useMedia(STACK_QUERY);
  /** The top row has no room for the long names of the views. */
  const tight = useMedia(TIGHT_QUERY);
  const touch = useMedia('(pointer: coarse)');
  const sideways = useMedia('(max-height: 520px)');
  /** A phone while a World Crisis asks for a place: everything but the strip of the order steps aside. */
  const aimStrip = narrow && !!hud.crisis?.armed && hud.phase !== 'finished';
  /** The cabinet on a phone on its side: two columns over the whole width, so that all eight chairs are seen. */
  const wideCabinet = narrow && sideways && hud.crisis?.panel?.kind === 'cabinet';
  /** World Crisis on a phone on its side: the cards stand at the left of the map. */
  const cardsAside = narrow && sideways && config.theatre !== undefined;
  /** World Crisis on an upright phone: one row between the map and the cards holds a line of talk and the button of the views. */
  const oneRow = narrow && !sideways && config.theatre !== undefined;
  const [mapOpen, setMapOpen] = useState(false);
  // Browser Back during a running online match asks first (history guard below).
  const [backConfirm, setBackConfirm] = useState(false);
  /**
   * Playtest 11 (phone): 'Leave skirmish' went straight to HQ, with no stats for a 25-minute match.
   * A skirmish left mid-battle now ends here on an after-action report (stats taken when it was left).
   */
  const [forfeit, setForfeit] = useState<{ stats: MatchStatsRow[]; seconds: number; counted: boolean; crisis: ReturnType<NonNullable<typeof ctrl.crisis>['leftReport']> } | null>(null);
  const [chatOpen, setChatOpen] = useState(false);
  // Players drawer visibility (a UI flag; its content comes from the HUD snapshot).
  const [diplomacyOpen, setDiplomacyOpen] = useState(false);
  // Field orders: the structure the current order asks for (the sidebar rings its tile). UI only.
  const [ordersNext, setOrdersNext] = useState<string | null>(null);
  const [order, setOrder] = useState<OrderTold | null>(null);
  const [openDiplomacy] = useState(() => () => setDiplomacyOpen(true));
  // The wide HUD pins offers; in a small window the open Players drawer shows them, and a toast would cover it.
  useDiplomacyToasts(ctrl, openDiplomacy, !narrow || diplomacyOpen);
  const qp = useSyncExternalStore(quickPlayStore.subscribe, quickPlayStore.getSnapshot, quickPlayStore.getServerSnapshot);
  const roomNow = useSyncExternalStore(relayStore.subscribe, () => relayStore.getSnapshot().lobby, () => null);
  const simpleChoice = useSyncExternalStore(simpleControls.subscribe, simpleControls.get, () => simpleControls.initial);
  const ordersChoice = useSyncExternalStore(fieldOrders.subscribe, fieldOrders.get, () => fieldOrders.initial);

  const large = useMedia(LARGE_QUERY);
  const huge = useMedia(HUGE_QUERY);
  const scale = huge ? HUD_SCALE.huge : large ? HUD_SCALE.large : HUD_SCALE.normal;
  /** Under the thumbs of a large touch screen everything keeps its size. */
  const rideScale = touch ? 1 : scale;
  useEffect(() => {
    ctrl.setRideScale(rideScale);
  }, [ctrl, rideScale]);
  /** World Crisis: what is reserved for the cards of the chair; it grows with them and begins anew with another number of chairs. */
  const [deck, setDeck] = useState({ chairs: 1, narrow, px: 0 });
  const deckTall = useCallback((px: number, chairs: number) => {
    setDeck((d) => (d.chairs === chairs && d.narrow === narrow && px <= d.px ? d : { chairs, narrow, px }));
  }, [narrow]);
  const deckPx = Math.max(deck.narrow === narrow ? deck.px : 0, (narrow ? CHAIR_DECK_PHONE_H : CHAIR_DECK_H) + (deck.chairs > 1 ? CHAIR_TABS_H : 0));
  const wideInsets = useMemo(() => ({ ...HUD_INSETS, top: HUD_INSETS.top * scale, bottom: (config.theatre === undefined ? HUD_INSETS.bottom : deckPx + 2 * HUD_GAP) * scale }), [scale, config.theatre, deckPx]);
  const uprightInsets = useMemo(() => ({ ...PHONE_CRISIS_INSETS, bottom: PHONE_CRISIS_INSETS.bottom + deckPx }), [deckPx]);
  const restInsets = !narrow ? wideInsets : config.theatre !== undefined ? (sideways ? PHONE_CRISIS_SIDEWAYS_INSETS : uprightInsets) : sideways ? PHONE_SIDEWAYS_INSETS : PHONE_INSETS;
  // Before attach, so the first frame already centres the base in the part of the view the HUD leaves clear.
  useEffect(() => {
    ctrl.setInsets(restInsets);
  }, [ctrl, restInsets]);
  const coverMap = useCallback((covered: Insets) => ctrl.setInsets(covered), [ctrl]);
  // The Build sheet starts closed, whatever the desktop deck was doing before the window shrank.
  useEffect(() => {
    if (narrow) ctrl.setDeckOpen(false);
  }, [ctrl, narrow]);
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
    const showHud = () => setHud(ctrl.buildHudSnapshot());
    const drawMinimaps = () => {
      if (minimapRef.current) ctrl.drawMinimap(minimapRef.current);
      // Drawn last, so the controller's minimap redraw on a jump goes to this one while it is shown.
      if (obsMinimapRef.current) ctrl.drawMinimap(obsMinimapRef.current);
    };
    showHud();
    drawMinimaps();
    // On a slow machine a whole HUD at once holds the battle up for several frames, four times a second. As a transition
    // React makes it in slices between frames, and the minimap has its turn half a period later.
    let hudNext = true;
    const id = setInterval(() => {
      if (hudNext) startTransition(showHud);
      else drawMinimaps();
      hudNext = !hudNext;
    }, HUD_INTERVAL_MS / 2);
    // Hotkey-driven UI flags (e.g. the Controls card) show at once, not on the next HUD refresh.
    const offUi = ctrl.onUiChange(showHud);
    return () => {
      clearInterval(id);
      offUi();
      detach();
      ctrl.release();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- per controller; config / seatId / bots are fixed for this mount (keyed by match)
  }, [ctrl]);

  const { choice: graphicsChoice, restoring } = useBattleWorld(ctrl, worldRef);
  // Without the tab's storage the setup itself still says most of it.
  const [brief] = useState(() => briefOf(config.matchId) ?? battleBrief(config, seatId, { hands: touch ? 'touch' : 'keys' }));
  useEffect(() => loadingShare.reach(config.matchId, hud.artLoading ? 'code' : 'open', config.mapId), [config.matchId, config.mapId, hud.artLoading]);
  const { fromEarth, behind } = useEarthLanding(ctrl, hud.artLoading, !bots, backdropRef);

  const isSkirmish = !!bots;
  /** World Crisis has its own orders, talk and results (docs/theatre-design.md, section 17). */
  const crisis = config.theatre !== undefined;
  const matchLabel = crisis ? 'World Crisis' : isSkirmish ? 'Battle' : `Op ${config.matchId}`;
  const finished = hud.phase === 'finished';
  /** A phone aiming a support power: the HUD steps aside so the map is visible to aim in. */
  const aimingTouch = touch && !!hud.powerTargeting;

  // Service record (docs/player-flows.md 5): once per match id. Leaving or closing the tab before the
  // end writes 'abandoned' (a loss if already defeated); the real outcome replaces it if it comes.
  const outcome: MatchResult = finished ? (hud.isWinner ? 'win' : hud.winnerName ? 'loss' : 'draw') : hud.localDefeated ? 'loss' : 'abandoned';
  const history = useHistory();
  const careerNow = useCareer();
  const historyEntry = (result: MatchResult, durationS: number) => {
    // A skirmish closed within its first seconds was never really played: keep it out of Recent
    // operations (stats already skip skirmishes abandoned early).
    if (result === 'abandoned' && isSkirmish && durationS < SKIRMISH_RECORD_MIN_S) return null;
    const allyIds = hud.players.filter((p) => p.relation === 'ally').map((p) => p.id);
    const plan = skirmishSetup ? planSkirmish(skirmishSetup).nations : [];
    const aiDifficulty = (nationId: string) => plan.find((n) => n.id === nationId)?.difficulty ?? undefined;
    return buildHistoryEntry(config, seatId, { skirmish: isSkirmish, result, durationS, allyIds, aiDifficulty, operationDay: skirmishSetup?.operation?.day });
  };
  const writeCareer = (e: HistoryEntry | null) => {
    if (e) countBattle(e, ctrl.highlights.tally, ctrl.statsNow().find((row) => row.isLocal) ?? { structuresBuilt: 0, structuresLost: 0 });
  };
  const writeRecord = (result: MatchResult, durationS: number = hud.elapsedSeconds) => {
    const e = historyEntry(result, durationS);
    if (!e) return;
    writeCareer(e);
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
  const fallen = !finished && hud.localDefeated && !recordElsewhere;
  useEffect(() => {
    // The Defeat card shows what was earned. The history waits: allies may still win the battle.
    if (fallen) writeCareer(historyEntry('loss', hud.elapsedSeconds));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per defeat (a battle counted again adds only what is new)
  }, [fallen]);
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
  useWakeLock(touch && !finished && !hud.paused && !connectionLost);
  // The end of the match gets a beat before the results card (polish loop 44): a VICTORY / DEFEAT
  // banner over the battlefield while the camera eases to the deciding spot. None with reduced motion,
  // behind a connection-lost or desync card, or when the match ended during a reload catch-up.
  // Any click, key or gamepad button skips it.
  const [holdStarted, setHoldStarted] = useState(false);
  const [holding, setHolding] = useState(false);
  if (finished && !holdStarted) {
    setHoldStarted(true);
    setHolding(!reduceMotion && !connectionLost && hud.desyncTick === null && ctrl.finishedLive);
  }
  useEffect(() => {
    if (!holding) return;
    const since = performance.now();
    const end = () => {
      ctrl.skipFinale();
      setHolding(false);
    };
    // The trigger or a steering key of a battle just won is no wish to skip its end.
    const skip = (ev?: Event) => {
      if ((ev instanceof KeyboardEvent && ev.repeat) || performance.now() - since < FINISH_DEAF_MS) return;
      end();
    };
    const svg = emblemRef.current?.querySelector('svg');
    ctrl.raiseBanner(svg ? new XMLSerializer().serializeToString(svg) : null);
    const t = setTimeout(end, ctrl.finaleMs || FINISH_HOLD_MS);
    window.addEventListener('keydown', skip);
    window.addEventListener('pointerdown', skip);
    const padOff = onPadPress(skip);
    return () => {
      clearTimeout(t);
      padOff();
      window.removeEventListener('keydown', skip);
      window.removeEventListener('pointerdown', skip);
    };
  }, [holding, ctrl]);
  const emblemRef = useRef<HTMLSpanElement>(null);
  const viewBattlefield = () => {
    ctrl.backToField();
    setDismissedResults(true);
  };
  const resultsTitle = hud.isWinner && isFinale(skirmishSetup?.operation?.campaignId) ? CAMPAIGN_WON : hud.finishedCopy?.title ?? (hud.isWinner ? 'Victory' : hud.winnerName ? 'Defeat' : 'Draw');
  const resultsTone = hud.finishedCopy?.tone ?? (hud.isWinner ? 'win' : hud.winnerName ? 'loss' : 'neutral');
  const guardUnload = !isSkirmish && !finished && !hud.localDefeated && !connectionLost;
  // A skirmish outlives a reload (lib/battleDiary.ts), but not a closed tab, and the page cannot tell them apart: it asks first.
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
  // The battlefield wears a ring only for those who go through the page with Tab. :focus-visible shows it after a click too:
  // the battlefield takes the focus by script, on the way of a player who also uses keys. On a unit Tab opens the map.
  useEffect(() => {
    const tabbed = (ev: Event) => {
      const on = ev instanceof KeyboardEvent;
      if (!on || (ev.key === 'Tab' && !ctrl.views.pilot)) canvasRef.current?.toggleAttribute('data-tabbed', on);
    };
    window.addEventListener('keydown', tabbed, true);
    window.addEventListener('pointerdown', tabbed, true);
    return () => {
      window.removeEventListener('keydown', tabbed, true);
      window.removeEventListener('pointerdown', tabbed, true);
    };
  }, [ctrl]);
  // Esc closes the Players drawer first (capture phase, before the battlefield's own Esc), unless the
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
  // The phone HUD steps back when the Results / Defeat / Connection-lost cards appear.
  const phoneHud = narrow && !finished && !showDefeat && !connectionLost && !forfeit;
  const sheetOpen = phoneHud && !hud.localDefeated && !hud.seat.spectator && hud.deck.open && !hud.placing && !hud.powerTargeting && hud.cursorMode === 'normal' && !diplomacyOpen;
  const closeSheet = useCallback(() => {
    ctrl.setDeckOpen(false);
    canvasRef.current?.focus({ preventScroll: true });
  }, [ctrl]);
  useEffect(() => {
    if (sheetOpen) return () => ctrl.setInsets(restInsets);
  }, [ctrl, sheetOpen, restInsets]);
  // Esc closes the Build sheet (capture phase, before the battlefield's Esc, which clears the selection).
  useEffect(() => {
    // The Leave dialog takes Esc first.
    if (!sheetOpen || backConfirmShown) return;
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key !== 'Escape') return;
      const t = ev.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
      ev.preventDefault();
      ev.stopPropagation();
      closeSheet();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [sheetOpen, backConfirmShown, closeSheet]);
  useEffect(() => {
    if (!commsOn || hud.menuOpen) return;
    const onKey = (ev: KeyboardEvent) => {
      // While a building is being placed, Enter puts it up.
      if (ev.key !== 'Enter' || ev.defaultPrevented || ctrl.placingType || ev.isComposing || ev.altKey || ev.ctrlKey || ev.metaKey) return;
      const t = ev.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'BUTTON' || t.tagName === 'SELECT' || t.isContentEditable)) return;
      ev.preventDefault();
      if (narrow) closeSheet();
      setChatOpen(true);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [ctrl, commsOn, hud.menuOpen, narrow, closeSheet]);
  // B toggles the Players drawer, with the same text-field / button guards as Enter.
  // Not under the Defeat / Connection-lost cards either: the panel would sit on top of them.
  const riding = hud.view?.kind === 'third' || hud.view?.kind === 'first';
  const hudFolded = !!hud.view && (finished ? holding && ctrl.finaleMs > 0 : riding || (hud.view.kind === 'globe' && !crisis) || hud.view.opening);
  /** The end of the battle, or of this player's part in it: it has the screen to itself. */
  const resultsUp = connectionLost || showDefeat || (finished && !dismissedResults) || !!forfeit;
  // A skirmish holds still while the menu or the controls are open or the Leave dialog asks (playtest 6: the clock ran on behind it). Only a
  // pause made by them is undone when they close; a skirmish the player had paused stays paused.
  const menuUp = hud.menuOpen && !backConfirmShown && !hud.controlsOpen && !resultsUp;
  const holdStill = backConfirmShown || hud.controlsOpen || menuUp;
  useEffect(() => {
    if (hud.menuOpen && !menuUp) ctrl.toggleMenu(false);
  }, [ctrl, hud.menuOpen, menuUp]);
  useEffect(() => {
    if (!holdStill || !isSkirmish || ctrl.isPaused) return;
    ctrl.togglePause(true);
    return () => ctrl.togglePause(false);
  }, [holdStill, isSkirmish, ctrl]);
  // A card or dialog over the battlefield needs the mouse a ridden unit holds.
  const modalUp = backConfirmShown || resultsUp || chatOpen || hud.desyncTick !== null || hud.controlsOpen || menuUp;
  const firstRide = !crisis && !hudFolded && !finished && !modalUp && !sheetOpen && !hud.placing && !hud.powerTargeting && !hud.localDefeated ? (hud.view?.firstRide ?? null) : null;
  useEffect(() => {
    ctrl.views.suspend(modalUp);
  }, [ctrl, modalUp]);
  const diplomacyKeyOn = !crisis && !hudFolded && !finished && !showDefeat && !connectionLost && !backConfirmShown && !menuUp;
  if (diplomacyOpen && (finished || showDefeat || connectionLost)) setDiplomacyOpen(false);
  // Open alliance offers stay pinned under the Players button; the open drawer shows them itself.
  const pinnedOffers = narrow || diplomacyOpen || finished || showDefeat || connectionLost || hud.localDefeated ? [] : pendingOffers(hud.nations);
  // Toasts sit beside the open Players drawer or a pinned offer, not on them (ToastHost reads this).
  const drawerBesideToasts = !narrow && (diplomacyOpen || pinnedOffers.length > 0);
  useEffect(() => {
    if (!drawerBesideToasts) return;
    const root = document.documentElement.style;
    root.setProperty('--hud-toast-right', '376px');
    return () => {
      root.removeProperty('--hud-toast-right');
    };
  }, [drawerBesideToasts]);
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
      else {
        ctrl.backToField();
        setDismissedResults(true);
      }
      canvasRef.current?.focus({ preventScroll: true });
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- keepWatching only reads ctrl (per mount)
  }, [showDefeat, resultsShown, holding, backConfirmShown, ctrl]);
  useEffect(() => {
    if (!diplomacyKeyOn) return;
    const onKey = (ev: KeyboardEvent) => {
      if (letterKey(ev) !== 'b' || ev.isComposing || ev.repeat || ev.altKey || ev.ctrlKey || ev.metaKey) return;
      const t = ev.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'BUTTON' || t.tagName === 'SELECT' || t.isContentEditable)) return;
      ev.preventDefault();
      setDiplomacyOpen((o) => !o);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [diplomacyKeyOn]);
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
  // The chip Space jumps to (the controller's Space key uses the same pick): only it says 'or Space'.
  const spaceAlertId = hud.spaceAlert ?? undefined;
  // The Build sheet's fixed message line: why the last tap did nothing, else the newest alert.
  const sheetAlert = hud.alerts[0];
  const sheetMessage = hud.roleHint ? { text: hud.roleHint, tone: 'warn' as const } : sheetAlert ? { text: sheetAlert.text, tone: sheetAlert.tone } : null;
  const rematch = crisis && isSkirmish
    ? () => {
        if (!finished) writeRecord(outcome);
        endSkirmish();
        router.replace(startCrisis());
      }
    : skirmishSetup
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
  const lost = finished ? !hud.isWinner : hud.localDefeated || !!forfeit?.counted;
  const startAllies = skirmishSetup ? startingAllies(config, nationOfSeat(config, seatId) ?? seatId) : null;
  const isEnemyRow = (i: number) => !startAllies?.has(skirmishOpponentNationId(i));
  const enemyRows = skirmishSetup ? skirmishSetup.opponents.filter((_, i) => isEnemyRow(i)) : [];
  const stepRows = (setup: SkirmishSetup, by: 1 | -1): SkirmishSetup => ({
    ...setup,
    // Another difficulty is another battle, not the Daily operation (polish loop 63); the campaign goes on with any.
    operation: setup.operation?.campaignId ? setup.operation : undefined,
    opponents: setup.opponents.map((o, i) => (isEnemyRow(i) ? { ...o, difficulty: stepDifficulty(o.difficulty, by) } : o)),
  });
  // Polish loop 38: fallen but the alliance fights on ('Nation fallen'): the battle may still end in a
  // shared victory, so watching comes first and no 'easier AI' rematch is offered yet.
  const allianceAlive = !finished && !!hud.defeatCopy?.eliminated;
  const easierSetup = skirmishSetup && lost && !allianceAlive && enemyRows.some((o) => o.difficulty !== 'easy') ? stepRows(skirmishSetup, -1) : null;
  const following = skirmishSetup && finished && hud.isWinner ? followingBattle(skirmishSetup, campaignProgress.get()) : null;
  const harderSetup = skirmishSetup && !skirmishSetup.operation?.campaignId && finished && hud.isWinner && enemyRows.some((o) => o.difficulty !== 'hard') ? nextChallenge(skirmishSetup, isEnemyRow) : null;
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
  const nextInCampaign = following
    ? () => {
        endSkirmish();
        router.replace(startSkirmish(following.setup));
      }
    : undefined;
  const rematchEasier = easierSetup
    ? () => {
        if (!finished) writeRecord(outcome);
        endSkirmish();
        router.replace(startSkirmish(easierSetup));
      }
    : undefined;
  // The battle of the report's lit button comes while it is read; with people their new room sees to it.
  const nextLand = isSkirmish && finished ? (((following?.setup ?? harderSetup)?.mapId ?? config.mapId) as MapId) : null;
  useEffect(() => (nextLand ? warmBattle(nextLand, { afterBattle: true }) : undefined), [nextLand]);
  const setupLabel = skirmishSetup?.operation?.campaignId ? 'Campaign' : 'Change setup';
  const changeSetup = () => {
    if (!finished) writeRecord(outcome);
    endSkirmish();
    // A one-off (Daily operation, Rematch) is not the saved setup /skirmish opens on: carry the battle
    // just fought in the link (polish loop 63: it opened a different nation, map and roster).
    if (crisis) return navigateAway('/#crisis');
    if (skirmishSetup?.operation?.campaignId) return navigateAway('/#campaign');
    navigateAway(skirmishSetup?.oneOff ? `/skirmish?${skirmishSetupQuery(pinSkirmishCountries(skirmishSetup, config))}` : '/skirmish');
  };
  const ownCountry = config.players.find((p) => p.id === nationOfSeat(config, seatId))?.countryId;
  const ownChair = firstOffered(config.seats?.find((q) => q.id === seatId)?.roles ?? 0) || undefined;
  const playAgain = (countryId = ownCountry) => {
    if (!finished) writeRecord(outcome);
    void quickPlay((url) => router.push(url), config.theatre ? { crisis: { theatre: config.theatre, countryId, chair: ownChair } } : {});
  };
  /** World Crisis: the same chair on the other side. */
  const changeSides = () => {
    if (!isSkirmish) return playAgain(config.players.find((p) => p.countryId !== ownCountry)?.countryId);
    crisisChoice.update((c) => ({ ...c, side: c.side === 0 ? 1 : 0 }));
    rematch?.();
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
          // Whoever shared my nation is found there again.
          const nation = nationOfSeat(config, seatId);
          const mate = config.seats?.some((s) => s.name === r.name && s.id !== seatId && s.nationId === nation);
          void joinAndSeat({ code: r.code }, (url) => router.replace(url), { team: mate ? ownCountry : null }).then((err) => {
            if (err) setRegrouping(false);
          });
        }
      })
      .catch((f: RegroupFailure) => {
        setRegrouping(false);
        showToast(
          f.code === 'WRONG_PHASE'
            ? { key: 'regroup', title: 'Regroup not open yet', body: 'Regroup opens once the result is confirmed.', tone: 'info' }
            : { key: 'regroup', title: 'Regroup unavailable', body: f.code === 'OFFLINE' ? 'Could not reach the game server.' : f.message, tone: 'warning' },
        );
      });
  };
  const stats = finished && history.some((e) => e.id === config.matchId && e.result !== 'abandoned') ? deriveStats(history) : null;
  const recordLine = stats
    ? `Service record: ${stats.matches} ${stats.matches === 1 ? 'battle' : 'battles'} · ${stats.wins} ${stats.wins === 1 ? 'win' : 'wins'}${
        stats.currentStreak > 1 ? ` · streak ${stats.currentStreak}` : ''
      }`
    : null;
  // Polish loop 63: the Daily operation and Campaign of five pay off on the results card, not only at HQ.
  const opLines = isSkirmish && finished ? operationResultLines(history, config.matchId, skirmishSetup?.operation) : null;
  const resultLeads = [opLines?.operation, opLines?.campaign, nextChallengeLine ?? (finished && !crisis && hud.isWinner ? personalChallenge(ctrl.highlights) : null)].filter((l): l is string => !!l);
  const awards = <ServiceAwards awards={battleAwards(careerNow, config.matchId)} />;
  const highlights = finished || showDefeat || forfeit ? (
    <>
      {awards}
      <MatchHighlights cards={highlightCards(ctrl.highlights, ctrl.crisis ? { strike: ctrl.crisis.bestStrike, chairs: ctrl.crisis.chairs } : undefined)} />
    </>
  ) : null;
  const tip = !crisis && hud.matchStats && (finished ? resultsTone === 'loss' : showDefeat && !allianceAlive) ? defeatTip(hud.matchStats.find((row) => row.isLocal), hud.matchStats, ctrl.highlights, hud.credits) : null;
  const forfeitTip = forfeit?.crisis ? forfeit.crisis.tip : forfeit?.counted ? defeatTip(forfeit.stats.find((row) => row.isLocal), forfeit.stats, ctrl.highlights, hud.credits) : null;
  /** The same battle one level lower. */
  const easierAction: ResultAction[] =
    rematchEasier && easierSetup
      ? [{ label: enemiesOf(easierSetup).every((o) => o.difficulty === 'easy') ? `Try ${AI_DIFFICULTY_LABEL.easy}` : 'Rematch, easier AI', onClick: rematchEasier, launches: true }]
      : [];
  const heldFor = `${Math.floor(hud.elapsedSeconds / 60)}:${String(hud.elapsedSeconds % 60).padStart(2, '0')}`;
  const roster = humans.map((h) => ({ name: h.name, country: isCountryId(h.countryId) ? getCountry(h.countryId).name : '' }));
  // A battle among friends goes on with the same people; whoever already waits in the new room is named first.
  const friends = isSkirmish || !finished ? [] : friendsStillHere(roomNow, config.matchId, seatId);
  const waitingFriend = finished ? hud.regroupWaiting : null;
  const together = waitingFriend ? [waitingFriend] : friends;
  const againAction: ResultAction = {
    label: together.length > 0 ? 'Again with' : 'Regroup',
    note: waitingFriend ? `${waitingFriend} · waiting for you` : friends.join(', ') || undefined,
    onClick: regroup,
    primary: together.length > 0,
    busy: regrouping,
  };
  // The report's lit button offers it; over the battlefield, where no report stands, a notice does.
  const offeredBy = dismissedResults ? waitingFriend : null;
  const accept = useEffectEvent(regroup);
  useEffect(() => {
    if (!offeredBy) return;
    const { match, playerId } = getRelay().getSnapshot();
    const id = showToast({ ...regroupOfferCopy(match, playerId, offeredBy), tone: 'info', durationMs: 60_000, actions: [{ label: 'Join', onClick: () => accept() }] });
    return () => dismissToast(id);
  }, [offeredBy]);
  const newOpponents = together.length > 0 ? 'New opponents' : null;
  const endActions = (watchLabel: string, onWatch: () => void): ResultAction[] =>
    allianceAlive
      ? [
          { label: watchLabel, onClick: onWatch, primary: true },
          ...(isSkirmish
            ? [...(rematch ? [{ label: 'Rematch', onClick: rematch, launches: true }] : []), { label: setupLabel, onClick: changeSetup }]
            : [{ label: 'Play again', onClick: () => playAgain(), busy: isBusy(qp.state) }]),
          { label: 'Leave (counts as defeat)', onClick: leave },
        ]
      : crisis
      ? [
          ...(together.length > 0 ? [againAction] : []),
          { label: newOpponents ?? 'Again', onClick: isSkirmish && rematch ? rematch : () => playAgain(), primary: together.length === 0, busy: !isSkirmish && isBusy(qp.state), launches: isSkirmish },
          { label: 'Change sides', onClick: changeSides, launches: isSkirmish },
          ...(isSkirmish ? [{ label: 'Another chair', onClick: changeSetup }] : together.length === 0 ? [againAction] : []),
          { label: watchLabel, onClick: onWatch },
          { label: 'Main menu', onClick: leave },
        ]
      : isSkirmish
      ? [
          ...(nextInCampaign ? [{ label: following!.forStar ? 'Go for the star' : 'Next operation', note: `${following!.op.codename}, ${getMapCatalogEntry(following!.op.mapId).name}`, onClick: nextInCampaign, primary: true, launches: true }] : []),
          ...(rematchHarder
            ? [{ label: 'Next challenge', note: `${nextLabel ?? 'harder'} AI in ${getMapCatalogEntry(harderSetup!.mapId).name}`, onClick: rematchHarder, primary: true, launches: true }]
            : []),
          ...(rematch ? [{ label: 'Rematch', onClick: rematch, primary: !rematchHarder && !nextInCampaign, launches: true }] : []),
          ...easierAction,
          { label: setupLabel, onClick: changeSetup },
          { label: watchLabel, onClick: onWatch },
          { label: 'Main menu', onClick: leave },
        ]
      : [
          // Playtest 11: once the 60 s rematch toast was gone nothing said a squadmate waited in a briefing.
          ...(together.length > 0 ? [againAction] : []),
          { label: newOpponents ?? 'Play again', onClick: () => playAgain(), primary: together.length === 0, busy: isBusy(qp.state) },
          ...(finished && together.length === 0 ? [againAction] : []),
          { label: watchLabel, onClick: onWatch },
          { label: 'Main menu', onClick: leave },
        ];

  // New commanders (fewer than 5 earlier *finished* operations on this device) get newcomer help.
  // Abandoned tries (a quick quit, a reload) do not count (polish loop 34), as in lib/history.
  const newcomer = finishedCount(history.filter((e) => e.id !== config.matchId)) < NEWCOMER_MATCHES;
  /**
   * Field orders (the opening build as a checklist): the Settings switch, or the newcomer default.
   * Polish loop 62: a veteran who never chose gets the folded 'Orders ›' chip, not nothing.
   */
  const ordersMount = fieldOrdersMount(ordersChoice, newcomer);
  const showOrders = ordersMount !== 'off' && !crisis;
  const droneLesson = useMemo(() => new DroneLesson(ctrl.sim, ctrl.localNationId), [ctrl]);
  const droneOrder = useSyncExternalStore(droneLesson.subscribe, droneLesson.now, droneLesson.now);
  /** A Field Orders action was used: with no stored choice, keep the panel on after the newcomer matches. */
  const ordersUsed = () => {
    const pin = usedOrdersChoice(ordersChoice);
    if (pin !== null) fieldOrders.set(pin);
  };
  /** Field orders BUILD (again: cancel). A refinery's ghost starts on the best ore-ward spot. */
  const buildFromOrders = (id: string) => {
    if (ctrl.placingType === id) return ctrl.cancelPlacement();
    ctrl.buildFromOrders(id);
    if (ctrl.placingType === id) ctrl.setDeckOpen(false);
  };
  // Polish loop 58: repeat build keeps back the price of the structure Field Orders shows.
  const repeatGoal = showOrders && !finished && !hud.localDefeated ? ordersNext : null;
  useEffect(() => {
    ctrl.setRepeatGoal(repeatGoal, order);
  }, [ctrl, repeatGoal, order]);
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
  const titleAlertable = !finished && !hud.localDefeated && !forfeit;
  const titleOf = useEffectEvent((alert: string | null) => battleTitle(hud, { left: forfeit, alert }));
  const tabTitle = battleTitle(hud, { left: forfeit, alert: dangerAlert });
  useEffect(() => {
    const apply = () => {
      if (!document.hidden || !titleAlertable) stickyAlert.current = null;
      else if (dangerAlert) stickyAlert.current = dangerAlert;
      const title = !dangerAlert && stickyAlert.current ? titleOf(stickyAlert.current) : tabTitle;
      if (document.title !== title) document.title = title;
      writtenTitle.current = title;
    };
    apply();
    document.addEventListener('visibilitychange', apply);
    return () => document.removeEventListener('visibilitychange', apply);
  }, [tabTitle, dangerAlert, titleAlertable]);
  // A void battle (relay restart) with friends in it: Regroup reopens the room for the same commanders.
  const voidLeader = !isSkirmish && hud.connectionGone ? voidRegroupLeader(config.seats, seatId) : null;
  const voidLeaderName = voidLeader ? (config.seats?.find((s) => s.id === voidLeader)?.name ?? 'your host') : null;
  const lostCopy = connectionLostCopy(hud.connectionErrorCode, hud.connectionEndedAway, hud.connectionCanReconnect, hud.connectionDropped, hud.connectionEndedOutcome, hud.connectionGone, false, voidLeader !== null, hud.connectionRemovedBy);
  const reconnecting = !finished && hud.connection === 'connecting' && !hud.catchUp;
  // A skirmish runs on a local host: a brief stall there is a slow frame, never a server to wait on.
  const waiting = !finished && !isSkirmish && (hud.waitingFor.length > 0 || hud.stalled);
  const waitingText = waiting
    ? waitingNotice({ names: hud.waitingFor, elapsedS: hud.waitingElapsedS, stallS: hud.waitingStallS, graceS: hud.waitingGraceS, catchingUp: hud.waitingCatchingUp, selfCatchingUp: hud.waitingSelfCatchingUp })
    : null;
  const slowText = slowNotice(hud.slowLine);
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

  const aim = aimText(hud, touch);
  /** The operation panel says what wins. */
  const ownGoal = !!skirmishSetup?.operation?.campaignId || config.objective !== undefined;
  // Without a touch screen (that one has its briefing chip): the objective once at the start, then how to give the
  // first order. One thing at a time.
  const offerS = !narrow && firstRide ? RIDE_OFFER_S : 0;
  const lesson =
    crisis || touch || finished || hud.localDefeated || hud.elapsedSeconds < offerS
      ? null
      : hud.elapsedSeconds < offerS + MISSION_SECONDS
        ? missionText(ownGoal, hud.enemyDirection, hud.enemyDirections)
        : !newcomer || hud.orderGiven || hud.controlsOpen || aim
          ? null
          : hud.view?.pad
            ? hud.selection.ownUnits > 0
              ? `${PAD.ability.name} on the ground sends them · ${PAD.ability.name} on an enemy attacks`
              : `Left stick moves the map · ${PAD.ability.name} selects · ${PAD.next.name} takes the whole army`
          : hud.selection.ownUnits > 0
            ? hud.simpleControls
              ? 'Click the ground to send them · click an enemy to attack · Esc lets go'
              : 'Right-click the ground to move · right-click an enemy to attack'
            : hud.selection.count === 0 && hud.elapsedSeconds < FIRST_CLICK_LESSON_S
              ? 'Click a unit or building, or drag a box around several'
              : null;

  /** A touch screen's lesson, a line of its own under the orders: one gesture at a time, then what wins. */
  const gesture = crisis || !touch || finished || hud.localDefeated || hud.controlsOpen || aim || hud.placing || hud.alerts.length > 0 || sheetOpen || (sideways && mapOpen) ? null : hud.touchLesson;
  const gestureText = gesture === 'goal' ? missionShortText(ownGoal, hud.enemyDirection, hud.enemyDirections) : gesture && TOUCH_LESSON_TEXT[gesture];

  const fieldOrdersPanel = showOrders && !finished && !hud.localDefeated ? (
    <FieldOrders
      structures={hud.structures}
      units={hud.unitGroups.flatMap((g) => g.units)}
      factoryUnits={hud.unitGroups.filter((g) => g.producerType === 'war_factory').flatMap((g) => g.units)}
      armyCount={hud.armyCount}
      attackArmyCount={hud.attackArmyCount}
      attackArmyStrength={hud.attackArmyStrength}
      attackArmyInfantry={hud.attackArmyInfantry}
      armyMix={hud.armyMix}
      harvesters={hud.harvesters}
      harvestersStalled={hud.harvestersStalled}
      onShowHarvester={() => ctrl.showStalledHarvester()}
      onSell={() => ctrl.armSell()}
      onSellSpare={(id) => ctrl.sellSpare(id)}
      sideAim={hud.sideAim}
      attackPower={hud.attackPower}
      onAttackPower={() => {
        ordersUsed();
        ctrl.usePowerForAttack();
      }}
      onSideAim={() => {
        ordersUsed();
        ctrl.goForEvent();
      }}
      onGiveUp={guardBack ? () => setBackConfirm(true) : undefined}
      onCancelQueues={() => {
        ordersUsed();
        ctrl.cancelQueues();
      }}
      warships={hud.warships}
      yardUnits={hud.unitGroups.filter((g) => g.producerType === 'naval_yard').flatMap((g) => g.units)}
      radar={hud.radar}
      enemyDirection={hud.enemyDirection}
      enemyRemnantsOnly={hud.enemyRemnantsOnly}
      touch={touch}
      minimapInDrawer={narrow}
      dock={!narrow}
      simple={simple}
      lowPower={hud.lowPower}
      powerSpare={hud.powerProduced - hud.powerConsumed + hud.powerPending}
      lastAttackLost={hud.lastAttackLost ?? 0}
      wipedPushMax={hud.wipedPushMax ?? 0}
      enemyArmySeen={hud.enemyArmySeen ?? 0}
      enemyLevel={hud.enemyLevel ?? null}
      enemyWorn={hud.enemyWorn ?? 0}
      leadUnit={hud.leadUnit ?? null}
      lastAttackLostReason={hud.lastAttackLostReason ?? null}
      lastAttackLostToDefences={hud.lastAttackLostToDefences ?? false}
      attackUnderway={hud.attackUnderway ?? null}
      fight={hud.fight ?? null}
      defenders={hud.defenders ?? 0}
      withYou={hud.view?.squad.order === 'follow' ? hud.view.squad.count : 0}
      onDefend={() => {
        ordersUsed();
        ctrl.defendBase();
      }}
      onRecall={() => ctrl.recallArmy()}
      engaged={hud.engaged ?? 0}
      comingHome={hud.comingHome ?? 0}
      onPressOn={() => ctrl.pressOn()}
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
      droneOrder={droneOrder}
      onDroneOrderRead={droneLesson.read}
      goalOrder={goalOrder(ctrl.sim.objectiveStatus)}
      winText={goalWinText(ctrl.sim.objectiveStatus)}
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
      onOrder={setOrder}
      onPointerUp={refocusBattlefield}
    />
  ) : null;

  const campaignId = skirmishSetup?.operation?.campaignId;
  /** On an upright phone the whole map, the build cards and the choice after a loss stand where the button does. */
  const seatMenu = touch && riding && !finished && !(narrow && !sideways && (hud.view?.wholeMap || hud.deck.armed || hud.view?.fallen));
  /** On a unit or over the globe: the notices are RideHud's to show. */
  const viewsInRow = oneRow && !hudFolded && !finished;
  const rideHudUp = hudFolded && !finished && !hud.view?.opening && !hud.localDefeated && !connectionLost && !forfeit && !backConfirmShown;

  const allianceActions: AllianceActions = {
    onPropose: (id) => ctrl.proposeAlliance(id),
    onRespond: (from, accept) => ctrl.respondAlliance(from, accept),
    onCancel: (id) => ctrl.cancelProposal(id),
    onVeto: (id) => ctrl.vetoProposal(id),
    onLeave: () => ctrl.leaveAlliance(),
    onSuggest: (action, id) => ctrl.suggestToPresident(action, id),
  };
  // A President finds teammates' suggestions in the chat strip, with a button to the drawer.
  const openPlayersFromChat = hud.diplomacy?.canAct && hud.seat.shared ? openDiplomacy : undefined;
  const goToTile = (at: { x: number; y: number }) => {
    ctrl.lookAt(at);
    canvasRef.current?.focus({ preventScroll: true });
  };
  const openWill = () => {
    ctrl.setTalk(false);
    ctrl.crisis?.setPanel('will');
    ctrl.refreshHud();
  };
  const openCabinet = () => {
    ctrl.crisis?.setPanel('cabinet');
    ctrl.refreshHud();
  };
  const talkBoard = hud.crisis && hud.talkOpen ? (
    <TalkBoard
      ctrl={ctrl}
      mark={hud.crisis.mark}
      touch={touch}
      onWrite={
        commsOn
          ? () => {
              ctrl.setTalk(false);
              setChatOpen(true);
            }
          : undefined
      }
    />
  ) : null;
  const localCountryId = config.players.find((p) => p.id === ctrl.localNationId)?.countryId ?? '';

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
    <div data-results={resultsUp || undefined} className="fixed inset-0 flex select-none overflow-clip bg-[var(--bg)] text-[var(--text)]">
      <div className="relative min-w-0 flex-1">
        {/* The 3D battlefield; the canvas above it takes the input and draws the markings (or the 2D battlefield). */}
        <div ref={worldRef} aria-hidden className="absolute inset-0" />
        <canvas
          ref={canvasRef}
          tabIndex={0}
          aria-label="Battlefield"
          className={`absolute inset-0 block touch-none outline-none data-[tabbed]:focus:outline-solid data-[tabbed]:focus:outline-3 data-[tabbed]:focus:-outline-offset-3 data-[tabbed]:focus:outline-[var(--cta)] ${hud.placing || hud.powerTargeting ? 'cursor-crosshair' : 'cursor-default'}`}
        />

        {/* Where the menu's Earth hangs while the war goes on and the 3D battlefield is not there yet (useEarthLanding). */}
        <div ref={backdropRef} aria-hidden className="pointer-events-none absolute inset-0 isolate" />

        {/* A render error in a HUD piece stays here (canvas and seat survive), not in app/error.tsx. */}
        <HudErrorBoundary>
        <LoadingScreen
          active={hud.artLoading && !hud.catchUp && (!fromEarth || restoring) && !connectionLost}
          behind={behind && !restoring}
          to={{ ...destinationOf(config.mapId, localCountryId), brief, seconds: hud.elapsedSeconds, seed: config.matchSeed }}
          space={graphicsChoice !== '2d'}
          doing={restoring ? 'Graphics were reset, restoring 3D…' : undefined}
        />
        {hud.view && !hud.view.opening && !hud.view.drone?.away && (finished ? dismissedResults : !hud.localDefeated) && !connectionLost && !forfeit && !backConfirmShown && !(narrow && (mapOpen || sheetOpen || hud.talkOpen || hud.crisis?.panel) && !riding && !hudFolded) && !viewsInRow && (
          // On a phone the open map and the build cards stand where these buttons do, and a chair's cards (300 px) under them.
          <div inert={hud.controlsOpen} style={{ zoom: narrow ? 1 : riding ? rideScale : scale }} className={`absolute z-[6] ${narrow ? (riding ? 'right-2 top-2 z-20' : `right-2 -translate-y-1/2 short:top-[42%] ${crisis ? 'top-[min(50%,calc(100%-408px))]' : 'top-[min(60%,calc(100%-300px))]'}`) : riding ? 'right-3 top-3' : tight ? 'left-[max(50%,620px)] top-3 -translate-x-1/2 max-[1159px]:z-[4] max-[1159px]:left-auto max-[1159px]:right-3 max-[1159px]:top-[68px] max-[1159px]:translate-x-0' : 'left-[max(50%,696px)] top-3 -translate-x-1/2'}`}>
            <ViewSwitch crisis={crisis} view={hud.view} views={ctrl.views} compact={narrow || tight || (touch && riding)} column={narrow && !riding} watching={finished} menuOpen={hud.menuOpen} onMenu={seatMenu ? () => ctrl.toggleMenu() : undefined} onPause={riding && !narrow && hud.canPause && !hud.paused ? () => ctrl.togglePause() : undefined} onDone={() => canvasRef.current?.focus({ preventScroll: true })} />
          </div>
        )}
        {touch && riding && hud.view?.drone?.away && !finished && <TouchDrone drone={hud.view.drone} views={ctrl.views} />}
        {touch && riding && hud.view && !hud.view.drone?.away && !hud.view.fallen && !hud.deck.armed && !finished && <TouchDrive view={hud.view} views={ctrl.views} onBuild={crisis ? undefined : () => ctrl.stepDeck()} />}
        {rideHudUp && !riding && (
          <div data-keep className={`pointer-events-none absolute z-[6] ${narrow ? 'left-2 top-2' : 'left-3 top-3'}`} style={{ zoom: narrow ? 1 : scale }}>
            {hud.crisis ? <CrisisTop crisis={hud.crisis} compact={narrow} /> : <ResourceBar hud={hud} nationId={localCountryId} matchLabel={matchLabel} compact={narrow} />}
          </div>
        )}
        {rideHudUp && !hud.view?.drone?.away && (
          <RideHud scale={rideScale} ownGoal={ownGoal} hud={hud} ctrl={ctrl} riding={riding} narrow={narrow} touch={touch} order={order} onPointerUp={refocusBattlefield} onDone={() => canvasRef.current?.focus({ preventScroll: true })} />
        )}
        {rideHudUp && !riding && (
          // Over the globe the rest of the HUD is folded away, but not the way out of the battle.
          <div inert={hud.controlsOpen} style={{ zoom: narrow ? 1 : scale }} className={`absolute z-30 ${narrow ? 'right-2 top-2' : 'right-3 top-3'}`} onPointerUp={refocusBattlefield}>
            <TopActions
              hud={hud}
              compact={narrow}
              playersOpen={false}
              onPause={isSkirmish ? () => ctrl.togglePause() : undefined}
              onMenu={() => ctrl.toggleMenu()}
            />
          </div>
        )}
        {campaignId && hudFolded && riding && !narrow && !finished && !hud.view?.opening && !hud.view?.fallen && !hud.localDefeated && !connectionLost && !forfeit && !backConfirmShown && (
          // Under the view buttons and Pause; on a touch screen the plate of the unit and the round map stand there.
          <div className={`absolute right-3 z-[6] ${touch ? 'top-[318px]' : 'top-[104px]'}`} style={{ zoom: rideScale }}>
            <OperationGoal campaignId={campaignId} ctrl={ctrl} riding />
          </div>
        )}
        {hud.crisis?.banner && !finished && !connectionLost && !forfeit && !backConfirmShown && (
          <div key={hud.crisis.banner.id} className="pointer-events-none absolute inset-x-3 top-[44%] z-20 flex justify-center short:top-[34%]" style={{ zoom: narrow ? 1 : scale }}>
            <WarBanner banner={hud.crisis.banner} />
          </div>
        )}
        {/* The command HUD folds away on a unit, over the globe and during the descent; kept mounted, so nothing in it resets. */}
        <div className={hudFolded || resultsUp ? 'hidden' : 'contents'}>
        {/* Left HUD column: Field orders, then status chips and alerts, then (phones) the dock at the
            bottom. One flow container, so the pieces push each other down instead of stacking.
            Field orders sit above every chip that comes and goes (polish loop 33: a 'Structure online'
            alert or the placing chip moved its BUILD button under the cursor). */}
        <div
          inert={hud.controlsOpen}
          className={`group/column pointer-events-none absolute flex-col items-start gap-2 ${crisis ? 'short:gap-1' : ''} ${aimStrip ? 'hidden' : 'flex'}`}
          // Between the top row and the bottom edge; on wide windows above the command bar, which stands alone under the map of the theatre.
          style={narrow ? { top: crisis ? 56 : 60, bottom: crisis ? 4 : 8, left: 8, right: 8 } : { top: 72, bottom: stacked && !crisis ? 356 : crisis && hud.view?.kind === 'globe' ? 72 + (hud.selection.count > 0 ? 54 : 0) + (hud.groups.length > 0 ? 36 : 0) : 216, left: 12, right: '50%', marginRight: 220, zoom: scale }}
        >
          {!crisis && !finished && !aimingTouch && <SuperweaponTimers hud={hud} ctrl={ctrl} touch={touch} narrow={narrow} />}
          {campaignId && !finished && !hud.localDefeated && !aimingTouch && !(narrow && hud.placing) && (
            <OperationGoal campaignId={campaignId} ctrl={ctrl} onDone={() => canvasRef.current?.focus({ preventScroll: true })} />
          )}
          {/* Every status line sits on a plate: bare text is unreadable over grass and beach terrain. */}
          {/* Phones while placing (playtest 8): the orders line steps aside so the HUD stack leaves the
              base ground free to tap; kept mounted, so its ticks and Hide choice survive. */}
          {narrow && fieldOrdersPanel && (
            // Playtest 10 (phone): aiming a support power, the orders, banner, CANCEL and alerts left under half
            // the map to aim in. The orders step aside then too.
            <div className={(touch && (hud.placing || hud.powerTargeting || hud.drones?.aiming)) || (hud.fight === 'base' && hud.alerts.length > 0) ? 'hidden' : sheetOpen && sideways ? 'max-w-[calc(50vw-1rem)]' : 'contents'}>
            {fieldOrdersPanel}
            </div>
          )}

          {narrow && hud.crisis && !finished && (
            <div data-keep className="flex w-full max-w-[28rem] flex-col gap-1" style={cardsAside ? { maxWidth: CHAIR_COLUMN_W } : undefined} onPointerUp={refocusBattlefield}>
              <Incoming crisis={hud.crisis} most={hud.watching || sideways || hud.crisis.asked.length > 0 ? 1 : 2} watching={hud.watching} onGo={goToTile} onAim={(id) => ctrl.crisis?.aimReport(id)} />
              {!hud.watching && !cardsAside && <Asked crisis={hud.crisis} most={1} onGo={goToTile} onChair={(chair) => ctrl.crisis?.setChair(chair)} />}
            </div>
          )}
          {hud.crisis?.panel && ctrl.crisis && !finished && !(narrow && hud.watching) && (
            <div data-keep className={`flex min-h-0 w-full shrink ${wideCabinet ? '' : 'max-w-[380px]'}`} style={cardsAside && !wideCabinet ? { position: 'absolute', top: 0, bottom: 54 + (hud.selection.count > 0 ? 62 : 0), left: CHAIR_COLUMN_W + 6, width: `calc(100% - ${CHAIR_COLUMN_W + 6 + 62}px)` } : undefined} onPointerUp={refocusBattlefield}>
              <SidePanel panel={hud.crisis.panel} desk={ctrl.crisis} touch={touch} twoColumns={wideCabinet} onChange={ctrl.refreshHud} />
            </div>
          )}
          {/* The column of cards has no height to spare: beside it, or one notice more would push the buttons off the screen. */}
          <div data-keep className="flex flex-col items-start gap-1 text-[13px]" style={cardsAside ? { position: 'absolute', top: 0, left: CHAIR_COLUMN_W + 6, maxWidth: `calc(100% - ${CHAIR_COLUMN_W + 6 + 62}px)` } : undefined}>
            {cardsAside && hud.crisis && !finished && !hud.watching && <Asked crisis={hud.crisis} most={1} onGo={goToTile} onChair={(chair) => ctrl.crisis?.setChair(chair)} />}
            {/* On wide windows the notice slot says these, one at a time (hud/NoticeSlot.tsx). */}
            {narrow && aim && <HudNote tone="main" className={HUD_CHIP}>{aim}</HudNote>}
            {narrow && placingPowerWarning && (
              <HudNote role="status" tone="err" className={HUD_CHIP}>
                {placingPowerWarning}
              </HudNote>
            )}
            {/* Desktop aiming with the enemy HQ out of view (playtest 13: radar offline, the red mark was off
                screen and the minimap dark): the same camera jump the phone has beside Cancel. */}
            {!touch && hud.powerTargeting && hud.strikeIntel && !finished && (
              <HudButton label="Enemy HQ" tone="danger" onClick={() => ctrl.jumpToStrikeIntel()} aria-label="Look at the enemy HQ (last intel)" />
            )}
            {/* Touch has no right-click or Esc: a real button cancels placement, attack-move, power aim and tool modes. */}
            {touch && !finished && (hud.placing || hud.attackMoveArmed || hud.moveArmed || hud.pingArmed || hud.drones?.aiming || hud.powerTargeting || hud.cursorMode !== 'normal') && (
              <HudButton icon="close" label="Cancel" tone="danger" onClick={() => ctrl.cancelArmedAction()} className="min-w-24" />
            )}
            {/* Phone aiming a power (playtest 11): no minimap and the ARMY/BASE cluster steps aside, so the
                camera jumps sit by Cancel: to the red last-intel marker, and home from the black shroud. */}
            {aimingTouch && !finished && (
              <div className="flex gap-0.5">
                {hud.strikeIntel && (
                  <HudButton label="Enemy HQ" tone="danger" onClick={() => ctrl.jumpToStrikeIntel()} aria-label="Look at the enemy HQ (last intel)" />
                )}
                <HudButton label="Base" onClick={() => ctrl.showBase()} aria-label="Centre on your base" />
              </div>
            )}
            {/* Nations about to drop out: abandoned, or with no buildings left. */}
            {narrow &&
              !finished &&
              nationNotices(hud).map((n) => (
                <HudNote key={n.key} tone="warn" className={HUD_CHIP}>
                  <span role="status" className="sr-only">
                    {n.live}
                  </span>
                  <span aria-hidden>{n.text}</span>
                </HudNote>
              ))}
            {/* Visual twin of the voice alerts (works with sound off). Phones: one, and how many
                more there are, so the map stays clear. */}
            {narrow && !finished && !hud.localDefeated && !(crisis && (hud.watching || hud.talkOpen || hud.crisis?.panel)) && (
              // Beside the column of cards an alert has the top row, between the figures and the buttons; upright it ends beside the view buttons.
              <div data-keep={cardsAside || undefined} className={cardsAside ? 'absolute -left-[50px] -top-[50px] w-[calc(100vw-348px)]' : crisis ? 'flex w-full pr-[68px] short:pr-0' : 'contents'}>
                <AlertSlot
                  compact
                  alerts={hud.alerts.slice(0, 1)}
                  more={hud.alerts.length - 1}
                  breaks={breakNotices(hud.diplomacy?.leave.leavingInS ?? null, hud.players)}
                  spaceId={spaceAlertId}
                  onGo={(id) => ctrl.jumpToAlert(id)}
                  onPointerUp={refocusBattlefield}
                />
              </div>
            )}
            {/* Role gating: why the last action was refused (another seat of this nation holds the role).
                Under the alerts, so a hint coming and going never moves a tappable alert chip (playtest 6). */}
            {narrow && !sheetOpen && hud.roleHint && !(hud.paused && !finished) && (
              <HudNote role="status" tone="warn" className={HUD_CHIP_COLUMN}>
                {hud.roleHint}
              </HudNote>
            )}
            {narrow && lesson && (
              <HudNote role="status" tone="main" className={HUD_CHIP_COLUMN}>
                {lesson}
              </HudNote>
            )}
            {gestureText && (
              <HudNote tone="main" className={`flex items-center gap-1 ${HUD_CHIP_COLUMN}`}>
                <span role="status">{gestureText}</span>
                <button
                  type="button"
                  onClick={() => {
                    ctrl.touchLessons.close();
                    ctrl.refreshHud();
                  }}
                  aria-label="Close hint"
                  className="-my-2.5 -mr-2 flex h-11 w-11 shrink-0 items-center justify-center text-sm text-[var(--text-muted)] active:text-[var(--text-strong)]"
                >
                  ✕
                </button>
              </HudNote>
            )}
          </div>

          <div className={`mt-auto flex w-full flex-col items-start gap-2 ${crisis ? 'short:gap-1' : ''}`} onPointerUp={refocusBattlefield}>
            {/* Polish loop 53 (390x844): the floating chat input covered the touch buttons and powers; it
                sits in this column, above everything else in it. */}
            {hud.crisis && ctrl.crisis && !finished && !(narrow && (hud.crisis.panel || hud.talkOpen || (hud.watching && !oneRow))) && (
              <div className={`flex w-full ${oneRow ? 'items-end justify-end gap-1' : narrow ? 'pr-[68px]' : ''} ${cardsAside ? (hud.crisis.held.length > 1 ? 'hidden' : '[@media(max-height:407px)]:group-has-[ul]/column:hidden') : ''}`} style={cardsAside ? { maxWidth: CHAIR_COLUMN_W, paddingRight: 0 } : undefined}>
              {!(oneRow && hud.watching) && <CrisisTalk crisis={hud.crisis} desk={ctrl.crisis} online={!isSkirmish} more={chatOpen} brief={hud.crisis.panel !== null} single={oneRow} roomy={cardsAside} touch={touch} onGo={goToTile} onTalk={() => ctrl.setTalk(!hud.talkOpen)} />}
              {viewsInRow && hud.view && !mapOpen && <ViewFold crisis view={hud.view} views={ctrl.views} onDone={() => canvasRef.current?.focus({ preventScroll: true })} />}
              </div>
            )}
            {narrow && talkBoard}
            {commsOn && (
              <div className={sheetOpen && !sideways ? 'absolute inset-x-0 bottom-[calc(min(52dvh,460px)-0.25rem)]' : 'contents'}>
              <CommsStrip
                open={chatOpen}
                touch={touch}
                crisis={crisis ? { president: (hud.crisis?.held ?? []).includes(CHAIR_PRESIDENT) } : undefined}
                hasAllies={() => ctrl.allyCountryIds().length > 0}
                onAllyChat={(text) => ctrl.sendAllyChat(text)}
                onOpenPlayers={openPlayersFromChat}
                onGoToPing={(x, y) => {
                  ctrl.centerOnTile(x + 0.5, y + 0.5);
                  canvasRef.current?.focus({ preventScroll: true });
                }}
                onClose={() => {
                  setChatOpen(false);
                  canvasRef.current?.focus({ preventScroll: true });
                }}
              />
              </div>
            )}
            {/* Phone aiming a power (polish loop 54, playtest 10: under half the map left to aim in): the
                cluster steps aside like Field orders does, kept mounted; only the aimed power stays. */}
            <div className={aimingTouch ? 'hidden' : 'contents'}>
            {/* The one-tap ATTACK's army (playtest 6): the camera follows it; this chip stops or resumes that. */}
            {!finished && hud.armyFollow && (
              <HudButton data-keep label={hud.armyFollow === 'following' ? 'Following army' : 'Watch army'} on={hud.armyFollow === 'following'} aria-pressed={hud.armyFollow === 'following'} onClick={() => ctrl.toggleFollowArmy()} />
            )}
            </div>
            {phoneHud && hud.drones && !hud.crisis && !finished && !hud.localDefeated && !hud.placing && !aimingTouch && !sheetOpen && <DroneButton drones={hud.drones} onAim={() => ctrl.aimDrones()} onAgain={() => ctrl.sendDronesAgain()} />}
            {narrow && firstRide && hud.selection.count === 0 && hud.alerts.length === 0 && !(touch && hud.elapsedSeconds < TOUCH_RIDE_OFFER_S) && <FirstRide ask={firstRide} views={ctrl.views} narrow onDone={() => canvasRef.current?.focus({ preventScroll: true })} />}
            {phoneHud && (
              <div className={`flex w-full flex-col gap-1.5 ${sheetOpen ? 'invisible short:visible' : ''}`}>
                {hud.crisis && ctrl.crisis && !hud.talkOpen && !hud.placing && !wideCabinet && (
                  <div data-keep style={cardsAside ? { width: CHAIR_COLUMN_W } : undefined}>
                    <ChairDeck crisis={hud.crisis} desk={ctrl.crisis} touch={touch} narrow aside={cardsAside} folded={hud.watching !== null || hud.crisis.panel?.kind === 'cabinet'} onTall={oneRow ? deckTall : undefined} onChange={ctrl.refreshHud} />
                  </div>
                )}
                <PhoneDock
                  hud={hud}
                  aiming={!!hud.powerTargeting}
                  mapOpen={mapOpen}
                  step={cardsAside ? hud.crisis && ctrl.crisis && !hud.talkOpen && !hud.placing && !wideCabinet && <ChairStep crisis={hud.crisis} desk={ctrl.crisis} onChange={ctrl.refreshHud} /> : undefined}
                  map={
                    <MinimapPanel
                      hud={hud}
                      canvasRef={minimapRef}
                      onPoint={(x, y, w, shift) => ctrl.minimapJump(x, y, w, shift)}
                      onCommand={(x, y, w, shift) => ctrl.minimapCommand(x, y, w, shift)}
                      onPing={isSkirmish ? undefined : (x, y, w) => ctrl.minimapPing(x, y, w)}
                    />
                  }
                  actions={{
                    onKeep: (typeId) => ctrl.keepType(typeId),
                    onArmy: () => ctrl.selectArmy(true),
                    onBase: () => ctrl.showBase(),
                    onMove: () => ctrl.armPlainMove(),
                    onAttackMove: () => ctrl.armAttackMove(),
                    onStop: () => ctrl.stopSelected(),
                    onDeploy: () => ctrl.deploySelected(),
                    onUnload: () => ctrl.unloadSelected(),
                    onRepair: () => ctrl.toolOnSelected('repair'),
                    onSell: () => ctrl.toolOnSelected('sell'),
                    onTool: (m) => ctrl.toggleCursorMode(m),
                    onExplain: (text) => ctrl.explainUnavailable(text),
                    onWatchFront: () => ctrl.watchFront(),
                    onClear: () => ctrl.clearSelection(),
                    onPower: (id) => ctrl.togglePowerTargeting(id),
                    onMap: () => setMapOpen((o) => !o),
                    onBuild: () => {
                      setDiplomacyOpen(false);
                      ctrl.setDeckOpen(true);
                    },
                    onTalk: crisis ? () => ctrl.setTalk(!hud.talkOpen) : undefined,
                    onPause: isSkirmish ? () => ctrl.togglePause() : undefined,
                    onChat: commsOn ? () => setChatOpen(true) : undefined,
                    onPing: commsOn ? () => ctrl.armPing() : undefined,
                  }}
                />
              </div>
            )}
          </div>
        </div>
        {aimStrip && phoneHud && hud.crisis?.armed && ctrl.crisis && (
          <div data-keep inert={hud.controlsOpen} className="absolute inset-x-2 bottom-1 z-[6]" onPointerUp={refocusBattlefield}>
            <AimStrip armed={hud.crisis.armed} desk={ctrl.crisis} refused={hud.roleHint ?? null} onChange={ctrl.refreshHud} />
          </div>
        )}
        {narrow && !finished && !showDefeat && (
          // Behind the Leave dialog and with the seat lost it is inert, and looks it.
          <div
            data-hud="phone"
            className={connectionLost ? 'opacity-40 grayscale' : backConfirmShown || forfeit ? 'opacity-40' : ''}
            inert={connectionLost || backConfirmShown || !!forfeit || hud.controlsOpen}
            onPointerUp={refocusBattlefield}
          >
            <div className="pointer-events-none absolute inset-x-2 top-2 z-30 flex justify-between gap-1">
              <div data-keep className="min-w-0">
                {hud.crisis ? <CrisisTop crisis={hud.crisis} compact onWill={openWill} /> : <ResourceBar hud={hud} nationId={localCountryId} matchLabel={matchLabel} compact />}
              </div>
              <TopActions
                hud={hud}
                compact
                playersOpen={diplomacyOpen}
                onPlayers={() => {
                  if (ctrl.crisis) return openCabinet();
                  ctrl.setDeckOpen(false);
                  setDiplomacyOpen((o) => !o);
                }}
                onMenu={() => ctrl.toggleMenu()}
              />
            </div>
            {sheetOpen && (
              <BuildSheet
                hud={hud}
                nextId={repeatGoal}
                message={sheetMessage}
                onTab={(tab) => ctrl.setDeckTab(tab)}
                onPick={(id, five) => {
                  ctrl.pickDeckCard(id, five, true);
                  // Out of the way, so the player can see where to build.
                  if (ctrl.placingType === id) ctrl.setDeckOpen(false);
                }}
                onCancel={(id) => {
                  const u = hud.unitGroups.flatMap((g) => g.units).find((x) => x.id === id);
                  if (u) ctrl.cancelUnit(id, u.producerId);
                }}
                onRepeat={(id) => ctrl.toggleRepeat(id)}
                onTool={(m) => {
                  ctrl.toggleCursorMode(m);
                  closeSheet();
                }}
                onExplain={(text) => ctrl.explainUnavailable(text)}
                onClose={closeSheet}
                onCover={coverMap}
              />
            )}
          </div>
        )}
        {!narrow && talkBoard && !finished && (
          <div className={`absolute bottom-[230px] z-20 w-[min(520px,46vw)] ${ctrl.talkOnRight ? 'right-3' : 'left-3'}`} style={{ zoom: scale }}>
            {talkBoard}
          </div>
        )}
        {!narrow && (
          <OnGamepad value={hud.view?.pad ?? false}>
          <WideHud
            scale={scale}
            touch={touch}
            aimWarning={placingPowerWarning}
            lesson={lesson}
            offer={firstRide}
            onDeckTall={deckTall}
            onNoticeDone={() => canvasRef.current?.focus({ preventScroll: true })}
            hud={hud}
            ctrl={ctrl}
            nationId={localCountryId}
            matchLabel={matchLabel}
            minimapRef={minimapRef}
            orders={fieldOrdersPanel}
            nextId={repeatGoal}
            spaceAlertId={spaceAlertId}
            playersOpen={diplomacyOpen || hud.crisis?.panel?.kind === 'cabinet'}
            onPlayers={(open) => {
              if (ctrl.crisis) return openCabinet();
              setDiplomacyOpen(open);
              if (!open) canvasRef.current?.focus({ preventScroll: true });
            }}
            offers={pinnedOffers}
            allianceActions={allianceActions}
            online={!isSkirmish}
            diplomacyLabel={skirmishSetup ? skirmishDiplomacyLabel(skirmishSetup) : undefined}
            onChat={commsOn ? () => setChatOpen(true) : undefined}
            inert={backConfirmShown || !!forfeit || hud.controlsOpen}
            lost={connectionLost && !finished}
            onPointerUp={refocusBattlefield}
          />
          </OnGamepad>
        )}
        </div>
        {/* Playtest 12: the first-run card stayed undimmed over the Leave dialog and the 'Skirmish left' report. */}
        {hud.controlsOpen && !finished && !showDefeat && !connectionLost && !forfeit && !backConfirmShown && (
          <ControlsCard
            touch={touch}
            comms={!isSkirmish}
            pause={isSkirmish}
            diplomacy
            drones={config.drones === true}
            simple={simple}
            flat={!hud.view}
            riding={riding}
            flying={hud.view?.drone?.away === true}
            start={hud.view?.pad ? 'pad' : riding ? 'riding' : !crisis && (hud.deck.armed || sheetOpen) ? 'build' : 'command'}
            crisis={crisis}
            goal={crisis ? CRISIS_WIN : CAMPAIGN.find((op) => op.id === campaignId)?.objective}
            onSimpleChange={(on) => simpleControls.set(on)}
            onClose={() => ctrl.toggleControls(false)}
          />
        )}
        {menuUp && (
          <div className={`absolute z-40 ${narrow ? 'right-2 top-[58px]' : 'right-3 top-[62px]'}`} style={{ zoom: narrow ? 1 : riding ? rideScale : scale }}>
            <BattleMenu
              hud={hud}
              compact={narrow || (touch && riding)}
              onSpeed={isSkirmish ? (pct) => ctrl.setSpeed(pct) : undefined}
              onControls={() => ctrl.toggleControls()}
              onLeave={guardBack ? () => setBackConfirm(true) : leave}
              leaveLabel={crisis ? 'Leave the war' : 'Leave battle'}
              onClose={() => ctrl.toggleMenu(false)}
            />
          </div>
        )}
        {backConfirmShown && (
          <LeaveDialog
            ref={backDialogRef}
            crisis={crisis}
            cost={
              isSkirmish
                ? hud.elapsedSeconds >= SKIRMISH_FORFEIT_AFTER_S && !hud.localDefeated
                  ? `Ends this ${crisis ? 'war' : 'battle'} and counts as a loss: it cannot be resumed.`
                  : `Ends this ${crisis ? 'war' : 'battle'}: it cannot be resumed.`
                : // Playtest 10: the defeat was only said in the toast after leaving.
                  hud.localDefeated
                  ? 'Your nation has fallen (recorded as a defeat): you cannot rejoin a running online battle.'
                  : crisis
                    ? 'A bot takes your chair and it counts as a defeat. You can come back only while the crisis still takes people in.'
                    : 'Forfeits your seat and counts as a defeat: you cannot rejoin a running online battle.'
            }
            onStay={() => {
              setBackConfirm(false);
              canvasRef.current?.focus({ preventScroll: true });
            }}
            onLeave={() => {
              setBackConfirm(false);
              if (isSkirmish && !finished && !hud.localDefeated) {
                // The record is written now (it counts as left); the report stays until they move on.
                writeRecord(outcome);
                // Paused for good (the dialog's own pause is undone when it closes) and no hotkeys.
                ctrl.endLocally();
                setForfeit({ stats: ctrl.statsNow(), seconds: hud.elapsedSeconds, counted: hud.elapsedSeconds >= SKIRMISH_FORFEIT_AFTER_S, crisis: ctrl.crisis?.leftReport() ?? null });
                return;
              }
              leave();
            }}
          />
        )}
        {narrow && diplomacyOpen && !hudFolded && !finished && !showDefeat && !connectionLost && (
          <div className="absolute right-2 top-[60px] z-20 flex max-h-[calc(100%-68px)]" onPointerUp={refocusBattlefield}>
            <PlayersDrawer
              hud={hud}
              actions={allianceActions}
              modeLabel={skirmishSetup ? skirmishDiplomacyLabel(skirmishSetup) : undefined}
              onRelationColors={() => ctrl.toggleRelationColors()}
              onAssignRole={(id, role) => ctrl.assignRole(id, role)}
              onClaimRole={(role) => ctrl.claimVacantRole(role)}
              onCancelQueueItem={(id, index, unitTypeId) => ctrl.cancelQueueItem(id, index, unitTypeId)}
              onClose={() => {
                setDiplomacyOpen(false);
                canvasRef.current?.focus({ preventScroll: true });
              }}
            />
          </div>
        )}

        {hud.catchUp && !connectionLost && (
          <div role="status" aria-live="polite" className="fixed inset-0 z-50 flex items-center justify-center bg-[var(--shade)] p-3">
            <Message kicker={isSkirmish ? 'Battle kept' : 'Connection restored'} title={isSkirmish ? 'Returning to your battle…' : 'Reconnecting to your battle…'} className="w-[min(34rem,100%)]">
              <p>
                {isSkirmish ? 'Playing again what happened before the page was reloaded' : 'Catching up on what happened while you were away'}
                {hud.catchUp.secondsLeft > 0 ? ` (${formatClock(hud.catchUp.secondsLeft)} of battle to replay)` : ''}.
              </p>
              <div className="flex items-center gap-3">
                <Meter share={hud.catchUp.percent / 100} className="h-3.5 flex-1" />
                <Figure>{hud.catchUp.percent}%</Figure>
              </div>
            </Message>
          </div>
        )}

        {/* Top banners stack in one column, right of the left HUD column on wide screens, so the
            newcomer hints, Field orders and the base in the middle of the view are never covered.
            Narrow screens have no room beside that column: the banners sit below its timer, orders
            and alerts instead of on top of them (playtest 4 batch 2: PAUSED hid the match clock). */}
        <div
          className={`pointer-events-none absolute flex flex-col items-center gap-2 ${
            hud.view?.fallen
              ? // Over the title of what was lost, not on it.
                'inset-x-3 top-[60px] z-10 short:top-2 md:top-3'
              : sheetOpen
              ? 'inset-x-3 top-[60px] z-30 short:right-[calc(50%+8px)]'
              : `inset-x-3 top-[38%] z-10 md:left-[23.5rem] md:top-[60px] wide:left-3 ${crisis ? 'wide:top-[56%]' : 'wide:top-[156px]'}`
          }`}
        >
          {hud.paused && !finished && !backConfirmShown && !forfeit && (
            <BarButton tone="main" lead onClick={() => ctrl.togglePause(false)}>
              <span className="text-[30px]">Paused</span>
              <HudLabel className="flex items-center gap-1.5">
                {!touch && <KeyCap k={hud.view?.pad ? PAD.menu.name : 'P'} />}
                {touch ? 'Tap to resume' : 'Resume'}
              </HudLabel>
            </BarButton>
          )}
          {/* Paused: the refusal hint sits right under the banner (the left HUD column is behind it on phones). */}
          {/* Wide windows with the command HUD up say it in the notice slot. */}
          {hud.roleHint && !hud.view?.fallen && !rideHudUp && (narrow ? hud.paused && !finished : hudFolded || finished || hud.localDefeated) && (
            <HudNote role="status" tone="warn" className="max-w-full">
              {hud.roleHint}
            </HudNote>
          )}

          {hud.view?.opening && !finished && (
            <HudNote role="status">
              {touch ? 'Tap to land' : hud.view.pad ? `Press ${PAD.ability.name} to land` : 'Press any key to land'}
            </HudNote>
          )}

          {behind && !restoring && hud.artLoading && !hud.catchUp && !connectionLost && !finished && <StillLoading />}

          {reconnecting && (
            <Bar role="status" tone="warn" lead>
              Connection dropped: reconnecting…
            </Bar>
          )}

          {waiting && !connectionLost && !reconnecting && waitingText && (
            <HudNote role="status" tone="warn" className="max-w-full">
              <HudLabel className="block text-[20px]">{waitingText.title}</HudLabel>
              {waitingText.detail && <div className="mt-1">{waitingText.detail}</div>}
              {/* A frozen opponent no longer holds everyone for 45 s (playtest 6): after a short wait any
                  player may go on without them (the relay parks their seat: they can still rejoin). */}
              {stopWaitingTick !== null && <HudButton label="Continue without them" tone="main" className="mt-2 h-11" onClick={() => getRelay().send({ type: 'STOP_WAITING', tick: stopWaitingTick })} />}
            </HudNote>
          )}

          {!waiting && !finished && !isSkirmish && slowText && (
            <HudNote role="status" tone="warn" className="flex max-w-full items-center gap-3">
              {slowText}
              {hud.slowLine?.remove && (
                <HudButton label="Remove" tone="danger" className="pointer-events-auto h-9 shrink-0 pointer-coarse:h-11" title="Ask that this person leaves the war: press twice" onClick={() => hud.slowLine?.remove && ctrl.crisis?.run({ do: 'remove', name: hud.slowLine.name, seatId: hud.slowLine.remove })} />
              )}
            </HudNote>
          )}

          {!waiting && !finished && parkedText && (
            <HudNote role="status" tone="warn" className="max-w-full">
              {parkedText}
            </HudNote>
          )}

          {hud.desyncTick !== null && (
            <HudNote role="alert" tone="err" title={`Desync at tick ${hud.desyncTick}`} className="flex max-w-full flex-wrap items-center gap-x-4 gap-y-2">
              <div>
                <HudLabel className="block text-[20px]">{desyncCopy().title}</HudLabel>
                <div className="mt-0.5">{desyncCopy().detail}</div>
              </div>
              <HudButton label="Leave battle" tone="danger" onClick={leave} />
            </HudNote>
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
                    { label: 'Main menu', onClick: leave },
                  ]
                : lostCopy.action === 'reconnect'
                  ? [
                      { label: 'Reconnect', onClick: () => void getRelay().reconnectMatch(), primary: true },
                      { label: 'Main menu', onClick: leave },
                    ]
                : lostCopy.action === 'none'
                  ? [{ label: 'Main menu', onClick: leave, primary: true }]
                  : lostCopy.action === 'reopen'
                  ? [
                      {
                        label: voidLeader === seatId ? 'Regroup' : regrouping ? `Waiting for ${voidLeaderName}…` : 'Regroup',
                        onClick: regroupVoid,
                        primary: true,
                        busy: regrouping && voidLeader === seatId,
                      },
                      { label: 'Play again', onClick: () => playAgain(), busy: isBusy(qp.state) },
                      { label: 'Main menu', onClick: leave },
                    ]
                  : lostCopy.action === 'regroup'
                    ? [
                        { label: hud.regroupWaiting ? `Regroup · ${hud.regroupWaiting} waiting` : 'Regroup', onClick: regroup, primary: true, busy: regrouping },
                        { label: 'Play again', onClick: () => playAgain(), busy: isBusy(qp.state) },
                        { label: 'Main menu', onClick: leave },
                      ]
                    : [
                      { label: 'Play again', onClick: () => playAgain(), primary: true, busy: isBusy(qp.state) },
                      { label: 'Main menu', onClick: leave },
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
          // Playtest 7 (phone): the observer view had no minimap (it lives in the dock), so the
          // 128x128 map could only be dragged around. Tap or drag on it to look anywhere.
          <canvas
            ref={(el) => {
              obsMinimapRef.current = el;
              if (el) ctrl.drawMinimap(el);
            }}
            aria-label="Minimap: tap to look there"
            className="absolute bottom-20 left-3 z-10 block w-[min(46vw,240px)] touch-none bg-[var(--panel-solid)] ring-4 ring-[var(--plate)]"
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
          <div className="absolute bottom-6 left-1/2 z-10 -translate-x-1/2 wide:bottom-[64px]">
            <HudButton label="Show results" tone="main" className="h-11" onClick={() => setDismissedResults(false)} />
          </div>
        )}

        {finished && holding && (
          <Finale title={resultsTitle} tone={resultsTone} line={ctrl.finaleMs > 0 ? (resultsTone === 'loss' ? `You held for ${heldFor}` : `Won in ${heldFor}`) : null} skip={hud.view?.pad ? 'Press any button to skip' : touch ? 'Tap to skip' : 'Press any key to skip'}>
            {ctrl.victor && (
              <span ref={emblemRef} hidden>
                <NationEmblem nation={ctrl.victor} color={INK} size={256} />
              </span>
            )}
          </Finale>
        )}

        {finished && !dismissedResults && !holding && (
          <ResultsOverlay
            title={resultsTitle}
            tone={resultsTone}
            badge={hud.finishedCopy?.eliminated ? 'Eliminated' : null}
            body={hud.crisis?.report?.reason ?? hud.finishedCopy?.body ?? ''}
            recordLine={recordLine}
            roster={roster}
            actions={endActions('View battlefield', viewBattlefield)}
            lead={
              <>
                {tip && <p className={LEAD}>{tip}</p>}
                {resultLeads.map((l) => (
                  <p key={l} className={`${LEAD} font-semibold`}>
                    {l}
                  </p>
                ))}
              </>
            }
          >
            {hud.crisis?.report && <CrisisReport report={hud.crisis.report} />}
            {highlights}
            {!crisis && hud.matchStats && <MatchStats rows={hud.matchStats} durationSeconds={hud.elapsedSeconds} grouped={hud.statsGrouped} />}
          </ResultsOverlay>
        )}

        {!finished && hud.localDefeated && dismissedDefeat && !connectionLost && (
          <div className={`absolute left-1/2 z-10 -translate-x-1/2 ${narrow && !(mapOpen && !sideways) ? 'bottom-20' : 'bottom-[200px]'}`}>
            <HudButton label="After-action report" tone="main" className="h-11" onClick={() => setDismissedDefeat(false)} />
          </div>
        )}

        {forfeit && (
          <ResultsOverlay
            title={forfeit.counted ? 'Defeat' : crisis ? 'You left the war' : 'Battle left'}
            tone={forfeit.counted ? 'loss' : 'neutral'}
            body={
              forfeit.crisis
                ? `${forfeit.crisis.report.reason} ${forfeit.counted ? 'It counts as a loss.' : 'It is not counted against your record.'}`
                : forfeit.counted
                ? 'You gave up the battle: it counts as a loss. Here is how it stood.'
                : 'You left the battle early: not counted against your record. Here is how it stood.'
            }
            roster={roster}
            actions={forfeit.crisis ? [
              ...(rematch ? [{ label: 'Again', onClick: rematch, primary: true, launches: true }] : []),
              { label: 'Another chair', onClick: changeSetup },
              { label: 'Change sides', onClick: changeSides, launches: true },
              { label: 'Main menu', onClick: () => navigateAway(exitHref) },
            ] : [
              ...(rematch ? [{ label: 'Rematch', onClick: rematch, primary: true, launches: true }] : []),
              ...easierAction,
              { label: setupLabel, onClick: changeSetup, primary: !rematch },
              { label: 'Main menu', onClick: () => navigateAway(exitHref) },
            ]}
            lead={forfeitTip && <p className={LEAD}>{forfeitTip}</p>}
          >
            {forfeit.crisis && <CrisisReport report={forfeit.crisis.report} />}
            {forfeit.crisis ? highlights : awards}
            {!forfeit.crisis && <MatchStats rows={forfeit.stats} durationSeconds={forfeit.seconds} label="Left at" grouped={hud.statsGrouped} />}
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
              tip ? <p className={LEAD}>{tip}</p> : allianceAlive && (
                <p className={`${LEAD} font-semibold`}>Stay to share the win if your allies hold. Leaving now counts as a defeat.</p>
              )
            }
          >
            {highlights}
            {hud.matchStats && (
              <MatchStats rows={hud.matchStats} durationSeconds={defeatAt ?? hud.elapsedSeconds} label="Fell at" grouped={hud.statsGrouped} />
            )}
          </ResultsOverlay>
        )}
        </HudErrorBoundary>
      </div>
    </div>
  );
}
