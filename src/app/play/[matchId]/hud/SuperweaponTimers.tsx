'use client';

import type { GameController, HudSnapshot } from '../game/controller';
import { enemySuperweaponReadyText } from '../game/hudText';
import { clock } from './ui';

/** From here on the timer also says what to do about it. */
const ADVICE_S = 60;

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
          className={`pointer-events-auto w-fit max-w-[calc(100vw-1.5rem)] border border-rose-500/70 bg-rose-950/90 px-2 py-0.5 text-left text-[13px] text-rose-200 hover:brightness-125 active:brightness-125 ${touch ? 'min-h-11' : ''}`}
        >
          {/* A light flashes, not the plate: the countdown stays readable. */}
          {(w.ready || w.secondsLeft < 30) && <span aria-hidden className="mr-1.5 inline-block h-2 w-2 bg-rose-400 motion-safe:animate-pulse" />}
          Enemy {w.name} <span className="font-mono font-semibold tabular-nums text-rose-100">{w.ready ? 'ready' : clock(w.secondsLeft)}</span>
          {(!fold || w.ready || w.secondsLeft < ADVICE_S) && (
            <span className="block text-[12px] text-rose-200/80">
              {w.ready && <span className="block font-semibold text-rose-100">{enemySuperweaponReadyText(w.holdUntilSeconds)}</span>}
              {w.siteId === null ? 'Scout to find its site, then destroy it' : `Destroy its site to stop it · ${touch ? 'tap' : 'click'} to look`}
            </span>
          )}
        </button>
      ))}
    </div>
  );
}
