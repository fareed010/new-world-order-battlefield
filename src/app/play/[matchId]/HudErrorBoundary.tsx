'use client';

import { Component, type ErrorInfo, type ReactNode } from 'react';

interface Props {
  children: ReactNode;
}

interface State {
  error: Error | null;
  /** Bumped by "Reload HUD": remounts the children from scratch. */
  resetKey: number;
}

/**
 * Keeps a render error in a HUD piece (build cards, Field orders, Diplomacy, Match stats, ...) inside the
 * match screen. Without it the error reached app/error.tsx, which unmounted GameCanvas: its controller
 * was disposed and sent LEAVE_ROOM, so one HUD bug cost the player their online seat. The canvas and
 * the controller stay mounted; the fallback offers to remount the HUD or reload the page (a reload
 * keeps the seat: pagehide stores it for REJOIN).
 */
export default class HudErrorBoundary extends Component<Props, State> {
  state: State = { error: null, resetKey: 0 };

  static getDerivedStateFromError(error: Error): Partial<State> {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('[hud] render error', error, info.componentStack);
  }

  private reset = () => this.setState((s) => ({ error: null, resetKey: s.resetKey + 1 }));

  render() {
    if (!this.state.error) return <HudKey key={this.state.resetKey}>{this.props.children}</HudKey>;
    return (
      <div className="pointer-events-auto fixed left-1/2 top-[72px] z-50 -translate-x-1/2">
        <div role="alert" className="w-[min(22rem,calc(100vw-1.5rem))] rounded-sm border border-amber-400/60 bg-[#0d131a]/95 p-3 text-sm text-slate-200 shadow-xl">
          <p className="text-[13px] text-amber-300">Display problem</p>
          <p className="mt-1 text-slate-300">
            Part of the battle display hit an error. Your battle is still running.
          </p>
          <div className="mt-3 flex gap-2">
            <button
              type="button"
              onClick={this.reset}
              className="min-h-[40px] rounded-sm border border-amber-400/70 px-3 text-[13px] text-amber-200 hover:bg-amber-400/10"
            >
              Reload HUD
            </button>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="min-h-[40px] rounded-sm border border-slate-600 px-3 text-[13px] text-slate-300 hover:bg-slate-700/40"
            >
              Reload page
            </button>
          </div>
        </div>
      </div>
    );
  }
}

/** A keyed pass-through, so "Reload HUD" remounts the subtree. */
function HudKey({ children }: { children: ReactNode }) {
  return <>{children}</>;
}
