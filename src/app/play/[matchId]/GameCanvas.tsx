'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import type { MatchConfig, PlayerId } from '@/shared/types';
import type { SkirmishBot } from '@/engine';
import { createSkirmish, type SkirmishSetup } from '@/lib/skirmish';
import { getGameController, type HudSnapshot } from './game/controller';
import MatchStats from './MatchStats';
import Sidebar from './Sidebar';
import SupportPowers from './SupportPowers';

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
export default function GameCanvas({ config, seatId, bots, skirmishSetup }: GameCanvasProps) {
  const router = useRouter();
  // Same instance across Strict Mode double-invocation (module-level cache).
  const [ctrl] = useState(() => getGameController(config, seatId, bots));
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const minimapRef = useRef<HTMLCanvasElement>(null);
  const [hud, setHud] = useState<HudSnapshot>(() => ctrl.buildHudSnapshot());
  const [dismissedDefeat, setDismissedDefeat] = useState(false);
  const [dismissedResults, setDismissedResults] = useState(false);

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
    return () => {
      clearInterval(id);
      detach();
      ctrl.release();
    };
  }, [ctrl]);

  // A skirmish returns to its setup page (the online lobby would try to reach the relay).
  const isSkirmish = !!bots;
  const exitHref = isSkirmish ? '/skirmish' : '/lobby';
  const exitLabel = isSkirmish ? 'New skirmish' : 'Return to lobby';
  const leave = () => {
    // Unmount releases the controller, which sends LEAVE_ROOM online (socket stays open).
    router.push(exitHref);
  };
  const rematch = skirmishSetup
    ? () => {
        const s = createSkirmish(skirmishSetup);
        router.replace(`/play/${encodeURIComponent(s.config.matchId)}`);
      }
    : undefined;

  const finished = hud.phase === 'finished';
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
          className={`absolute inset-0 block outline-none ${hud.placing || hud.powerTargeting ? 'cursor-crosshair' : 'cursor-default'}`}
        />

        {/* Top-left status strip */}
        <div className="pointer-events-none absolute left-3 top-3 flex flex-col gap-1 font-mono text-[11px] uppercase tracking-widest text-slate-400">
          <span>
            Match {config.matchId} · T+{hud.elapsedSeconds}s
          </span>
          {hud.placing && (
            <span className="text-amber-300">Placing structure — left-click to build, right-click / Esc to cancel</span>
          )}
          {hud.cursorMode === 'repair' && (
            <span className="text-emerald-300">Repair mode — click a damaged structure to start/stop repairs, right-click / Esc to exit</span>
          )}
          {hud.cursorMode === 'sell' && (
            <span className="text-amber-300">Sell mode — click a structure to sell it, right-click / Esc to exit</span>
          )}
        </div>

        <SupportPowers powers={hud.powers} targeting={hud.powerTargeting} onSelect={(id) => ctrl.togglePowerTargeting(id)} />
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
          <Overlay
            title="Connection lost"
            tone="rose"
            body={`The relay could not restore your seat before the grace period ended.${
              hud.connectionError ? ` (${hud.connectionError})` : ''
            }`}
            action={exitLabel}
            onAction={leave}
          />
        )}

        {finished && dismissedResults && (
          <button
            type="button"
            onClick={() => setDismissedResults(false)}
            className="absolute bottom-6 left-1/2 z-10 -translate-x-1/2 rounded border border-amber-400/60 bg-black/80 px-4 py-2 font-mono text-xs uppercase tracking-widest text-amber-200 hover:bg-amber-500/15"
          >
            Show results
          </button>
        )}

        {finished && !dismissedResults && (
          <Overlay
            title={hud.isWinner ? 'Victory' : hud.winnerName ? 'Defeat' : 'Draw'}
            tone={hud.isWinner ? 'emerald' : 'rose'}
            body={
              hud.isWinner
                ? 'All enemy forces have been eliminated.'
                : hud.winnerName
                  ? `${hud.winnerName} controls the battlefield.`
                  : 'No commander survived.'
            }
            action={rematch ? 'Rematch' : exitLabel}
            onAction={rematch ?? leave}
            secondary="View battlefield"
            onSecondary={() => setDismissedResults(true)}
            tertiary={rematch ? exitLabel : undefined}
            onTertiary={leave}
          >
            {hud.matchStats && <MatchStats rows={hud.matchStats} durationSeconds={hud.elapsedSeconds} />}
          </Overlay>
        )}

        {showDefeat && (
          <Overlay
            title="Defeat"
            tone="rose"
            body="Your forces have been destroyed. You can keep watching or leave the match."
            action={rematch ? 'Rematch' : exitLabel}
            onAction={rematch ?? leave}
            tertiary={rematch ? exitLabel : undefined}
            onTertiary={leave}
            secondary="Keep watching"
            onSecondary={() => setDismissedDefeat(true)}
          >
            {hud.matchStats && <MatchStats rows={hud.matchStats} durationSeconds={hud.elapsedSeconds} />}
          </Overlay>
        )}
      </div>

      <Sidebar
        hud={hud}
        minimapRef={minimapRef}
        onMinimapPoint={(x, y, w) => ctrl.minimapJump(x, y, w)}
        onBuildStructure={(id) =>
          // Live controller state, not the 250 ms-throttled hud.placing (which can be stale).
          ctrl.placingType === id ? ctrl.cancelPlacement() : ctrl.startPlacement(id)
        }
        onBuildUnit={(id, producerId) => ctrl.queueUnit(id, producerId)}
        onDeploy={() => ctrl.deploySelected()}
        onUnload={() => ctrl.unloadSelected()}
        onHome={() => ctrl.centerOnHome()}
        onLeave={leave}
        leaveLabel={isSkirmish ? 'Leave skirmish' : 'Leave match'}
        confirmLeave={!finished && !hud.localDefeated}
        leaveConsequence={
          isSkirmish ? 'Ends this skirmish.' : 'Forfeits your seat: you cannot rejoin a running online match.'
        }
        onToggleSound={() => {
          ctrl.toggleSound();
          setHud(ctrl.buildHudSnapshot());
        }}
        onToolMode={(m) => ctrl.toggleCursorMode(m)}
      />
    </div>
  );
}

function Overlay(props: {
  title: string;
  body: string;
  tone: 'rose' | 'emerald';
  action: string;
  onAction: () => void;
  secondary?: string;
  onSecondary?: () => void;
  tertiary?: string;
  onTertiary?: () => void;
  /** Extra content (e.g. the post-match scoreboard); widens the card. */
  children?: ReactNode;
}) {
  const accent = props.tone === 'emerald' ? 'text-emerald-300 border-emerald-400/50' : 'text-rose-300 border-rose-500/50';
  return (
    <div className="absolute inset-0 z-10 flex items-center justify-center bg-black/70 backdrop-blur-[2px]">
      <div
        className={`max-h-[90%] overflow-y-auto rounded-md border bg-slate-950/95 p-8 text-center shadow-2xl ${accent} ${
          props.children ? 'w-[min(60rem,94%)]' : 'w-[min(28rem,90%)]'
        }`}
      >
        <h2 className="font-mono text-4xl font-bold uppercase tracking-[0.3em]">{props.title}</h2>
        <p className="mt-4 text-sm text-slate-300">{props.body}</p>
        {props.children}
        <div className="mt-6 flex justify-center gap-3">
          <button
            type="button"
            onClick={props.onAction}
            className="rounded border border-slate-500 bg-slate-800 px-4 py-2 font-mono text-xs uppercase tracking-widest text-slate-100 hover:bg-slate-700"
          >
            {props.action}
          </button>
          {props.secondary && (
            <button
              type="button"
              onClick={props.onSecondary}
              className="rounded border border-slate-700 px-4 py-2 font-mono text-xs uppercase tracking-widest text-slate-300 hover:bg-slate-800"
            >
              {props.secondary}
            </button>
          )}
          {props.tertiary && (
            <button
              type="button"
              onClick={props.onTertiary}
              className="rounded border border-slate-700 px-4 py-2 font-mono text-xs uppercase tracking-widest text-slate-300 hover:bg-slate-800"
            >
              {props.tertiary}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
