import { useState } from 'react';
import type { HudSnapshot } from '../game/controller';
import { PAD } from '../game/gamepad';
import type { ViewControl } from '../game/viewControl';
import { tacMapBox } from '../game/tacMap';
import { MENU_BUTTON } from './BattleMenu';
import { HudButton, HudTab } from './ui';

/** `rest` is what a screen reader adds to the short word: the name begins with what is written, so it can be said aloud. */
const VIEWS = [
  { id: 'globe', label: 'Globe', short: 'Globe', rest: '', k: 'O', pad: '' },
  { id: 'command', label: 'Command', short: 'Command', rest: '', k: 'Esc', pad: PAD.command.name },
  { id: 'third', label: 'Third person', short: '3rd', rest: 'person', k: 'V', pad: PAD.view.name },
  { id: 'first', label: 'First person', short: '1st', rest: 'person', k: 'V', pad: PAD.view.name },
] as const;

/** Where to look from: the Earth, the battlefield, over a unit's shoulder, through its eyes. */
export default function ViewSwitch({ crisis = false, view, views, compact = false, column = false, watching = false, menuOpen = false, onPause, onMenu, onDone }: { /** The map of the theatre stands where the globe does. */ crisis?: boolean; view: NonNullable<HudSnapshot['view']>; views: ViewControl; compact?: boolean; column?: boolean; /** The match is over: only the Earth and the battlefield are left to look at. */ watching?: boolean; menuOpen?: boolean; /** On a unit, in a battle that can pause: the other buttons that say so are folded away. */ onPause?: () => void; /** On a unit on a touch screen, which has no key for it: beside the view buttons, on an upright phone under the round map. */ onMenu?: () => void; onDone: () => void }) {
  const go = (id: (typeof VIEWS)[number]['id']) => {
    // Where the camera is bound for: it is there a moment later, and a quick second press would do nothing.
    const { bound } = views;
    if (id === 'globe' || id === 'command') {
      if (bound === 'third' || bound === 'first') views.leave();
      if (bound !== id && (id === 'globe' || bound === 'globe')) views.toggleGlobe();
    } else views.ride(id);
    onDone();
  };
  const upright = compact && window.innerWidth < window.innerHeight;
  // One key goes between the two views on a unit: it stands on the one it leads to. With the pointer caught by the
  // unit's view, the keys are the only way. Over the battlefield Esc is the Menu button's, and in the open menu it closes that.
  const next = view.kind === 'third' ? 'first' : 'third';
  const keyOf = (v: (typeof VIEWS)[number]) => (((v.id === 'third' || v.id === 'first') && v.id !== next) || (v.id === 'command' && (view.kind === 'command' || menuOpen)) ? '' : view.pad ? v.pad : v.k);
  return (
    <div role="group" aria-label="View" data-keep className={`relative flex gap-0.5 ${column ? 'flex-col' : ''}`}>
      {VIEWS.slice(0, watching ? 2 : undefined).map((v) => (
        <HudTab key={v.id} label={crisis && v.id === 'globe' ? (compact ? 'Map' : 'War map') : compact ? v.short : v.label} k={compact ? undefined : keyOf(v)} chosen={view.kind === v.id} onClick={() => go(v.id)} className={compact ? 'h-11 min-w-[54px] px-2' : 'h-11'}>
          {compact && v.rest && <span className="sr-only">{v.rest}</span>}
        </HudTab>
      ))}
      {onMenu ? (
        <div className={`absolute flex gap-0.5 ${upright ? 'right-0' : 'right-full top-0 mr-0.5'}`} style={upright ? { top: tacMapBox(window.innerWidth, window.innerHeight).y1 } : undefined}>
          {onPause && <HudButton icon="pause" iconOnly label="Pause" onClick={onPause} className="h-11 w-11 px-0" />}
          <HudButton icon="menu" iconOnly label="Menu" on={menuOpen} aria-expanded={menuOpen} {...{ [MENU_BUTTON]: '' }} onClick={onMenu} className="h-11 w-11 px-0" />
        </div>
      ) : onPause && <HudButton icon="pause" label="Pause" k={view.pad ? PAD.menu.name : 'P'} title={`Pause (${view.pad ? PAD.menu.name : 'P'})`} onClick={onPause} className="absolute right-0 top-full mt-1 h-9" />}
    </div>
  );
}

/** The same behind one button, where four would cover what the war is about: they come up over it, and go again with the choice. */
export function ViewFold({ onDone, ...rest }: Pick<Parameters<typeof ViewSwitch>[0], 'crisis' | 'view' | 'views' | 'onDone'>) {
  const [open, setOpen] = useState(false);
  return (
    <div className="pointer-events-auto relative shrink-0">
      {open && (
        <div className="absolute bottom-full right-0 z-10 mb-1">
          <ViewSwitch
            {...rest}
            compact
            onDone={() => {
              setOpen(false);
              onDone();
            }}
          />
        </div>
      )}
      <HudButton data-keep label="View" on={open} aria-expanded={open} className="h-11 min-w-[54px] px-2" onClick={() => setOpen(!open)} />
    </div>
  );
}
