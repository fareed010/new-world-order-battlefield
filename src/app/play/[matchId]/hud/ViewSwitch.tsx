import type { HudSnapshot } from '../game/controller';
import { PAD } from '../game/gamepad';
import type { ViewControl } from '../game/viewControl';
import { HudButton, HudTab } from './ui';

/** `rest` is what a screen reader adds to the short word: the name begins with what is written, so it can be said aloud. */
const VIEWS = [
  { id: 'globe', label: 'Globe', short: 'Globe', rest: '', k: 'O', pad: '' },
  { id: 'command', label: 'Command', short: 'Command', rest: '', k: 'Esc', pad: PAD.command.name },
  { id: 'third', label: 'Third person', short: '3rd', rest: 'person', k: 'V', pad: PAD.view.name },
  { id: 'first', label: 'First person', short: '1st', rest: 'person', k: 'V', pad: PAD.view.name },
] as const;

/** Where to look from: the Earth, the battlefield, over a unit's shoulder, through its eyes. */
export default function ViewSwitch({ crisis = false, view, views, compact = false, column = false, watching = false, onPause, onDone }: { /** The map of the theatre stands where the globe does. */ crisis?: boolean; view: NonNullable<HudSnapshot['view']>; views: ViewControl; compact?: boolean; column?: boolean; /** The match is over: only the Earth and the battlefield are left to look at. */ watching?: boolean; /** On a unit, in a battle that can pause: the other buttons that say so are folded away. */ onPause?: () => void; onDone: () => void }) {
  const go = (id: (typeof VIEWS)[number]['id']) => {
    if (id === 'globe' || id === 'command') {
      if (view.kind === id) return;
      if (view.kind === 'third' || view.kind === 'first') views.leave();
      if (id === 'globe' || view.kind === 'globe') views.toggleGlobe();
    } else views.ride(id);
    onDone();
  };
  // One key goes between the two views on a unit: it stands on the one it leads to. With the pointer caught by the
  // unit's view, the keys are the only way.
  const next = view.kind === 'third' ? 'first' : 'third';
  const keyOf = (v: (typeof VIEWS)[number]) => ((v.id === 'third' || v.id === 'first') && v.id !== next ? '' : view.pad ? v.pad : v.k);
  return (
    <div role="group" aria-label="View" data-keep className={`relative flex gap-0.5 ${column ? 'flex-col' : ''}`}>
      {VIEWS.slice(0, watching ? 2 : undefined).map((v) => (
        <HudTab key={v.id} label={crisis && v.id === 'globe' ? (compact ? 'Map' : 'War map') : compact ? v.short : v.label} k={compact ? undefined : keyOf(v)} chosen={view.kind === v.id} onClick={() => go(v.id)} className={compact ? 'h-11 min-w-[54px] px-2' : 'h-11'}>
          {compact && v.rest && <span className="sr-only">{v.rest}</span>}
        </HudTab>
      ))}
      {onPause && <HudButton icon="pause" label="Pause" k={view.pad ? PAD.menu.name : 'P'} title={`Pause (${view.pad ? PAD.menu.name : 'P'})`} onClick={onPause} className="absolute right-0 top-full mt-1 h-9" />}
    </div>
  );
}
