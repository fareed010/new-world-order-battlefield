'use client';

import type { GameController, HudSnapshot } from '../game/controller';
import { enemySuperweaponReadyText } from '../game/hudText';
import { Figure, HudLabel, STRIP, clock, edge } from './ui';

/** From here on the timer also says what to do about it. */
const ADVICE_S = 60;

type Hostile = HudSnapshot['enemySuperweapons'][number];

/** The name and the countdown. A light flashes, not the plate: the figures stay readable. */
export function Countdown({ w }: { w: Hostile }) {
  return (
    <span className="flex min-w-0 items-center gap-2.5 whitespace-nowrap">
      {(w.ready || w.secondsLeft < 30) && <span aria-hidden className="h-2.5 w-2.5 bg-[var(--err)] motion-safe:animate-pulse" />}
      <HudLabel className="min-w-0 truncate">{w.country}: {w.name}</HudLabel>
      <Figure tone="err">{w.ready ? 'Ready' : clock(w.secondsLeft)}</Figure>
    </span>
  );
}

/**
 * Hostile superweapons, seen or not: their countdown, right under the funds and above every other panel. One line
 * each until a strike is near; a click goes to the site.
 */
export default function SuperweaponTimers({ hud, ctrl, touch, fold }: { hud: HudSnapshot; ctrl: GameController; touch: boolean; /** One line until a strike is near. */ fold: boolean }) {
  if (!hud.enemySuperweapons.length) return null;
  return (
    <div data-hud="superweapons" className="relative z-30 flex flex-col items-start gap-1">
      {hud.enemySuperweapons.map((w) => (
        <button
          key={w.key}
          type="button"
          onClick={() => ctrl.jumpToEnemySite(w.siteId)}
          title={
            w.siteId === null
              ? `${w.country} ${w.name}: site not found yet. Scout to find it, then destroy it to stop the strike.`
              : `${w.country} ${w.name}: go to the site. Destroying the site stops the strike.`
          }
          style={edge('var(--err)')}
          className={`${STRIP} w-fit max-w-[calc(100vw-1.5rem)] py-1.5 pl-6 pr-6 text-left hover:brightness-125 focus-visible:brightness-150 active:brightness-150 ${touch ? 'min-h-11' : ''}`}
        >
          <Countdown w={w} />
          {(!fold || w.ready || w.secondsLeft < ADVICE_S) && (
            <span className="block text-[13px] leading-[17px]">
              {w.ready && <span className="block font-semibold text-[var(--text-strong)]">{enemySuperweaponReadyText(w.holdUntilSeconds)}</span>}
              {(w.ready || w.secondsLeft < ADVICE_S) && `${w.does}. `}
              {w.siteId === null ? 'Find its site and destroy it' : `Destroy its site to stop it: ${touch ? 'tap' : 'click'} to look`}
            </span>
          )}
        </button>
      ))}
    </div>
  );
}
