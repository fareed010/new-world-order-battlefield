'use client';

import { Component, type ErrorInfo, type ReactNode } from 'react';
import { Message } from './hud/Message';
import { HudButton } from './hud/ui';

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
        <Message
          role="alert"
          tone="warn"
          kicker="Your battle is still running"
          title="Display problem"
          className="w-[min(26rem,calc(100vw-1.5rem))]"
          actions={
            <>
              <HudButton label="Reload HUD" tone="go" onClick={this.reset} />
              <HudButton label="Reload page" onClick={() => window.location.reload()} />
            </>
          }
        >
          <p>Part of the battle display hit an error.</p>
        </Message>
      </div>
    );
  }
}

/** A keyed pass-through, so "Reload HUD" remounts the subtree. */
function HudKey({ children }: { children: ReactNode }) {
  return <>{children}</>;
}
