'use client';

import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useRouter } from 'next/navigation';
import type { MatchConfig, PlayerId } from '@/shared/types';
import type { SkirmishBot } from '@/engine';
import { type SkirmishSetup } from '@/lib/skirmish';
import { getRelay, type RegroupFailure } from '@/lib/relayClient';
import { joinAndSeat, quickPlay, quickPlayStore, isBusy, startSkirmish } from '@/lib/quickPlay';
import { showToast } from '@/app/toasts/toastStore';
import { record, upgradeAbandoned, deriveStats, type MatchResult } from '@/lib/history';
import { useHistory } from '@/app/identity/useProfile';
import { touchRecent } from '@/lib/contacts';
import { getCountry, isCountryId } from '@/config/countries';
import { buildHistoryEntry, matchHumans } from './game/matchRecord';
import ResultsOverlay, { type ResultAction } from './ResultsOverlay';
import FieldOrders from './FieldOrders';
import ControlsCard from './ControlsCard';
import { controlsSeen } from '@/lib/controlsSeen';
import { getGameController, type HudSnapshot } from './game/controller';
import MatchStats from './MatchStats';
import Sidebar from './Sidebar';
import SupportPowers from './SupportPowers';
import { useMedia } from './useMedia';

/**
 * HUD refresh period. The HUD snapshot is the only game data held in React state, and it
 * carries only display values (elapsed seconds, a health band), never the raw tick or HP.
 */
const HUD_INTERVAL_MS = 250;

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
const NEWCOMER_MATCHES = 5;
/** Seconds into a match before a newcomer's one-time Controls card opens. */
const CONTROLS_AUTO_OPEN_S = 5;

export default function GameCanvas({ config, seatId, bots, skirmishSetup }: GameCanvasProps) {
  const router = useRouter();
  // Same instance across Strict Mode double-invocation (module-level cache).
  const [ctrl] = useState(() => getGameController(config, seatId, bots));
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const minimapRef = useRef<HTMLCanvasElement>(null);
  const [hud, setHud] = useState<HudSnapshot>(() => ctrl.buildHudSnapshot());
  const [dismissedDefeat, setDismissedDefeat] = useState(false);
  const [dismissedResults, setDismissedResults] = useState(false);
  const [regrouping, setRegrouping] = useState(false);
  // Phones: the command sidebar is a drawer, so the battlefield gets the whole screen.
  const narrow = useMedia('(max-width: 639px)');
  const touch = useMedia('(pointer: coarse)');
  const [drawerOpen, setDrawerOpen] = useState(false);
  const qp = useSyncExternalStore(quickPlayStore.subscribe, quickPlayStore.getSnapshot, quickPlayStore.getServerSnapshot);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    ctrl.retain();
    const detach = ctrl.attach(canvas);
    const refresh = () => {
      setHud(ctrl.buildHudSnapshot());
      if (minimapRef.current) ctrl.drawMinimap(minimapRef.current);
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
  }, [ctrl]);

  const isSkirmish = !!bots;
  const finished = hud.phase === 'finished';

  // Service record (docs/player-flows.md 5): once per match id. Leaving or closing the tab before the
  // end writes 'abandoned' (a loss if already defeated); the real outcome replaces it if it comes.
  const outcome: MatchResult = finished ? (hud.isWinner ? 'win' : hud.winnerName ? 'loss' : 'draw') : hud.localDefeated ? 'loss' : 'abandoned';
  const history = useHistory();
  const writeRecord = (result: MatchResult, durationS: number = hud.elapsedSeconds) => {
    const e = buildHistoryEntry(config, seatId, { skirmish: isSkirmish, result, durationS });
    if (!e) return;
    if (result === 'abandoned') record(e);
    else upgradeAbandoned(e);
  };
  useEffect(() => {
    if (finished) writeRecord(outcome);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per finish (record() dedupes by match id)
  }, [finished]);
  useEffect(() => {
    if (finished) return;
    const onHide = (ev: PageTransitionEvent) => {
      writeRecord(outcome);
      // Online: a deliberate tab close / reload leaves the room now, so the other seats never wait
      // out this seat's reconnect grace (a reloaded page cannot reclaim the seat anyway).
      if (!isSkirmish && !ev.persisted) {
        const relay = getRelay();
        if (relay.getSnapshot().match?.matchId === config.matchId) relay.leaveMatch();
      }
    };
    window.addEventListener('pagehide', onHide);
    return () => window.removeEventListener('pagehide', onHide);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- re-armed when the outcome changes
  }, [finished, outcome, hud.elapsedSeconds]);
  // Online and still in the fight: reload / tab close / typed URL ask first (native "Leave site?"),
  // since leaving forfeits the seat. Skirmish and finished or defeated matches stay unguarded.
  const guardUnload = !isSkirmish && !finished && !hud.localDefeated;
  useEffect(() => {
    if (!guardUnload) return;
    const onBeforeUnload = (ev: BeforeUnloadEvent) => {
      ev.preventDefault();
      ev.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [guardUnload]);
  // Any other unmount (browser Back inside the app, a Rematch that remounts with a new key...) writes
  // the record too. release()'s dispose timer is queued before this one, so isDisposed is true only
  // on a real unmount, never on a Strict Mode remount. record() dedupes by match id.
  const latest = useRef({ outcome, elapsedSeconds: hud.elapsedSeconds, finished });
  useEffect(() => {
    latest.current = { outcome, elapsedSeconds: hud.elapsedSeconds, finished };
  });
  useEffect(
    () => () => {
      setTimeout(() => {
        const l = latest.current;
        if (ctrl.isDisposed && !l.finished) writeRecord(l.outcome, l.elapsedSeconds);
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
  const leave = () => {
    if (!finished) writeRecord(outcome);
    // Unmount releases the controller, which sends LEAVE_ROOM online (socket stays open).
    router.push(exitHref);
  };
  const rematch = skirmishSetup
    ? () => {
        if (!finished) writeRecord(outcome);
        router.replace(startSkirmish(skirmishSetup));
      }
    : undefined;
  const changeSetup = () => {
    if (!finished) writeRecord(outcome);
    router.push('/skirmish');
  };
  const playAgain = () => {
    if (!finished) writeRecord(outcome);
    void quickPlay((url) => router.push(url));
  };
  const regroup = () => {
    if (regrouping) return;
    setRegrouping(true);
    getRelay()
      .regroup()
      .then((r) => {
        // 'moved': PlayClient follows the socket to the new briefing. 'offer': a squadmate regrouped
        // first; this click means "go there", so join it directly.
        if (r.kind === 'offer') {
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
  const roster = humans.map((h) => ({ name: h.name, country: isCountryId(h.countryId) ? getCountry(h.countryId).name : '' }));
  const endActions = (watchLabel: string, onWatch: () => void): ResultAction[] =>
    isSkirmish
      ? [
          ...(rematch ? [{ label: 'Rematch', onClick: rematch, primary: true }] : []),
          { label: 'Change setup', onClick: changeSetup },
          { label: watchLabel, onClick: onWatch },
          { label: 'Back to HQ', onClick: leave },
        ]
      : [
          { label: 'Play again', onClick: playAgain, primary: true, busy: isBusy(qp.state) },
          ...(finished ? [{ label: 'Regroup', onClick: regroup, busy: regrouping }] : []),
          { label: watchLabel, onClick: onWatch },
          { label: 'Back to HQ', onClick: leave },
        ];

  // New commanders (fewer than 5 earlier operations on this device) get the opening build as a checklist.
  const newcomer = history.filter((e) => e.id !== config.matchId).length < NEWCOMER_MATCHES;
  // Newcomers get the Controls card once per device, a few seconds in.
  const autoControls = newcomer && !finished && !hud.localDefeated && hud.elapsedSeconds >= CONTROLS_AUTO_OPEN_S;
  useEffect(() => {
    if (!autoControls || controlsSeen.get()) return;
    controlsSeen.set(true);
    ctrl.toggleControls(true);
  }, [autoControls, ctrl]);
  const showDefeat = !finished && hud.localDefeated && !dismissedDefeat;
  const connectionLost = hud.connection === 'closed' || hud.connection === 'idle';
  const reconnecting = !finished && hud.connection === 'connecting';
  const waiting = !finished && (hud.waitingFor.length > 0 || hud.stalled);

  return (
    <div className="fixed inset-0 flex select-none overflow-hidden bg-black text-slate-200">
      <div className="relative min-w-0 flex-1">
        <canvas
          ref={canvasRef}
          tabIndex={0}
          aria-label="Battlefield"
          className={`absolute inset-0 block touch-none outline-none ${hud.placing || hud.powerTargeting ? 'cursor-crosshair' : 'cursor-default'}`}
        />

        {/* Left HUD column: status strip and alerts, then Field orders, then support powers at the bottom.
            One flow container, so the pieces push each other down instead of stacking. */}
        <div className="pointer-events-none absolute bottom-3 left-3 top-3 flex flex-col items-start gap-2">
          <div className="flex flex-col gap-1 font-mono text-[11px] uppercase tracking-widest text-slate-400">
            <span>
              Match {config.matchId} · T+{hud.elapsedSeconds}s
            </span>
            {hud.placing && (
              <span className="normal-case tracking-normal text-amber-300 sm:uppercase sm:tracking-widest">
                {touch ? 'Placing — tap to preview, tap the same spot again to build' : 'Placing structure — left-click to build, right-click / Esc to cancel'}
              </span>
            )}
            {hud.cursorMode === 'repair' && (
              <span className="text-emerald-300">
                {touch ? 'Repair — tap a damaged structure' : 'Repair mode — click a damaged structure to start/stop repairs, right-click / Esc to exit'}
              </span>
            )}
            {hud.cursorMode === 'sell' && (
              <span className="text-amber-300">{touch ? 'Sell — tap a structure' : 'Sell mode — click a structure to sell it, right-click / Esc to exit'}</span>
            )}
            {hud.attackMoveArmed && <span className="text-rose-300">Attack-move — left-click a destination, right-click / Esc to cancel</span>}
            {/* Role gating: why the last action was refused (another seat of this nation holds the role). */}
            {hud.roleHint && (
              <span role="status" className="w-fit rounded-none border border-amber-400/60 bg-black/80 px-2 py-0.5 normal-case tracking-normal text-amber-200">
                {hud.roleHint}
              </span>
            )}
            {/* Visual twin of the voice alerts (works with sound off). Space jumps to the latest attacked spot. */}
            <div role="status" aria-live="polite" className="flex flex-col items-start gap-1 normal-case tracking-normal">
              {hud.alerts.map((a) => (
                <span
                  key={a.id}
                  className={`rounded-none border px-2 py-0.5 font-mono text-[11px] uppercase tracking-widest ${
                    a.tone === 'danger'
                      ? 'border-rose-400/60 bg-rose-950/70 text-rose-200'
                      : a.tone === 'warn'
                        ? 'border-amber-400/60 bg-amber-950/60 text-amber-200'
                        : 'border-sky-400/50 bg-slate-950/70 text-sky-200'
                  }`}
                >
                  {a.text}
                  {!touch && a.tone === 'danger' ? <span className="ml-2 text-slate-400">Space: go there</span> : null}
                </span>
              ))}
            </div>
            {touch && !hud.placing && hud.cursorMode === 'normal' && !hud.powerTargeting && hud.elapsedSeconds < 90 && (
              <span className="max-w-[16rem] normal-case tracking-normal text-slate-300">
                Drag to move the map · pinch to zoom · tap a unit, then tap the ground to send it · hold to deselect
              </span>
            )}
          </div>

          {newcomer && !finished && !hud.localDefeated && <FieldOrders structures={hud.structures} />}

          <div className="mt-auto">
            <SupportPowers powers={hud.powers} targeting={hud.powerTargeting} onSelect={(id) => ctrl.togglePowerTargeting(id)} />
          </div>
        </div>
        {hud.controlsOpen && !finished && <ControlsCard touch={touch} onClose={() => ctrl.toggleControls(false)} />}
        {hud.powerTargeting && (
          <div className="pointer-events-none absolute bottom-6 left-1/2 -translate-x-1/2 rounded border border-pink-400/50 bg-black/80 px-3 py-1.5 font-mono text-[11px] uppercase tracking-widest text-pink-200">
            {hud.powers.find((p) => p.id === hud.powerTargeting)?.name ?? 'Power'} — left-click a target, right-click / Esc to cancel
          </div>
        )}

        {reconnecting && (
          <div
            role="status"
            className="pointer-events-none absolute left-1/2 top-6 -translate-x-1/2 rounded border border-amber-400/40 bg-black/80 px-4 py-2 font-mono text-xs uppercase tracking-widest text-amber-200 shadow-lg"
          >
            Connection dropped — reconnecting…
          </div>
        )}

        {waiting && !connectionLost && !reconnecting && (
          <div className="pointer-events-none absolute left-1/2 top-6 -translate-x-1/2 rounded border border-amber-400/40 bg-black/80 px-4 py-2 font-mono text-xs uppercase tracking-widest text-amber-200 shadow-lg">
            {hud.waitingFor.length > 0 ? `Waiting for ${hud.waitingFor.join(', ')}…` : 'Waiting for server…'}
          </div>
        )}

        {hud.desyncTick !== null && (
          <div className="absolute left-1/2 top-20 -translate-x-1/2 rounded border border-rose-500/60 bg-rose-950/90 px-4 py-2 text-center font-mono text-xs uppercase tracking-widest text-rose-200 shadow-lg">
            Desync detected at tick {hud.desyncTick} — simulations have diverged
          </div>
        )}

        {connectionLost && !finished && (
          <ResultsOverlay
            title="Connection lost"
            tone="loss"
            body={`The relay could not restore your seat before the grace period ended.${hud.connectionError ? ` (${hud.connectionError})` : ''}`}
            actions={[
              { label: 'Play again', onClick: playAgain, primary: true, busy: isBusy(qp.state) },
              { label: 'Back to HQ', onClick: leave },
            ]}
          />
        )}

        {finished && dismissedResults && (
          <button
            type="button"
            onClick={() => setDismissedResults(false)}
            className="absolute bottom-6 left-1/2 z-10 -translate-x-1/2 rounded-sm border border-[#f2b544]/60 bg-black/80 px-4 py-2 font-mono text-xs uppercase tracking-widest text-[#f2b544] hover:bg-[#f2b544]/15"
          >
            Show results
          </button>
        )}

        {finished && !dismissedResults && (
          <ResultsOverlay
            title={hud.isWinner ? 'Victory' : hud.winnerName ? 'Defeat' : 'Draw'}
            tone={hud.isWinner ? 'win' : hud.winnerName ? 'loss' : 'neutral'}
            body={
              hud.isWinner
                ? 'All enemy forces have been eliminated.'
                : hud.winnerName
                  ? `${hud.winnerName} controls the battlefield.`
                  : 'No commander survived.'
            }
            recordLine={recordLine}
            roster={roster}
            actions={endActions('View battlefield', () => setDismissedResults(true))}
          >
            {hud.matchStats && <MatchStats rows={hud.matchStats} durationSeconds={hud.elapsedSeconds} />}
          </ResultsOverlay>
        )}

        {showDefeat && (
          <ResultsOverlay
            title="Defeat"
            tone="loss"
            body="Your forces have been destroyed. Keep watching, or move on."
            roster={roster}
            actions={endActions('Keep watching', () => setDismissedDefeat(true))}
          >
            {hud.matchStats && <MatchStats rows={hud.matchStats} durationSeconds={hud.elapsedSeconds} />}
          </ResultsOverlay>
        )}
      </div>

      {narrow && !finished && !showDefeat && !(connectionLost && !finished) && (
        <>
          <button
            type="button"
            onClick={() => setDrawerOpen(true)}
            aria-expanded={drawerOpen}
            aria-controls="command-sidebar"
            className="absolute bottom-4 right-3 z-20 flex min-h-[48px] flex-col items-end justify-center rounded-sm border border-[#f2b544]/60 bg-[#0d131a]/90 px-4 py-1.5 text-right shadow-lg"
          >
            <span className="font-mono text-[11px] font-semibold uppercase tracking-[0.18em] text-[#f2b544]">Build &amp; command</span>
            <span className="font-mono text-[11px] tabular-nums text-slate-300">
              ${hud.credits.toLocaleString('en-US')} · {hud.lowPower ? 'low power' : 'power OK'}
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

      <Sidebar
        drawer={narrow ? { open: drawerOpen, onClose: () => setDrawerOpen(false) } : null}
        hud={hud}
        minimapRef={minimapRef}
        onMinimapPoint={(x, y, w) => ctrl.minimapJump(x, y, w)}
        onBuildStructure={(id) => {
          // Live controller state, not the 250 ms-throttled hud.placing (which can be stale).
          if (ctrl.placingType === id) ctrl.cancelPlacement();
          else {
            ctrl.startPlacement(id);
            // Phones: get the drawer out of the way so the player can see where to build.
            if (ctrl.placingType === id) setDrawerOpen(false);
          }
        }}
        onBuildUnit={(id, producerId) => ctrl.queueUnit(id, producerId)}
        onCancelUnit={(id, producerId) => ctrl.cancelUnit(id, producerId)}
        onDeploy={() => ctrl.deploySelected()}
        onUnload={() => ctrl.unloadSelected()}
        onHome={() => {
          ctrl.centerOnHome();
          setDrawerOpen(false);
        }}
        onControls={() => {
          ctrl.toggleControls();
          setDrawerOpen(false);
        }}
        onRelationColors={() => ctrl.toggleRelationColors()}
        onLeave={leave}
        leaveLabel={isSkirmish ? 'Leave skirmish' : 'Leave match'}
        confirmLeave={!finished && !hud.localDefeated}
        leaveConsequence={
          isSkirmish ? 'Ends this skirmish.' : 'Forfeits your seat: you cannot rejoin a running online match.'
        }
        onToolMode={(m) => {
          ctrl.toggleCursorMode(m);
          setDrawerOpen(false);
        }}
      />
    </div>
  );
}
