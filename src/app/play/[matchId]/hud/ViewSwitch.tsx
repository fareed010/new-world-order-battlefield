import type { HudSnapshot } from '../game/controller';
import { PAD } from '../game/gamepad';
import type { ViewControl } from '../game/viewControl';
import { KeyCap, PANEL } from './ui';

const VIEWS = [
  { id: 'globe', label: 'Globe', short: 'Globe', k: 'O' },
  { id: 'command', label: 'Command', short: 'Map', k: 'Esc' },
  { id: 'third', label: 'Third person', short: '3rd', k: 'V' },
  { id: 'first', label: 'First person', short: '1st', k: '' },
] as const;
const PAD_KEYS = { globe: '', command: PAD.command.name, third: PAD.view.name, first: '' } as const;

/** Where to look from: the Earth, the battlefield, over a unit's shoulder, through its eyes. */
export default function ViewSwitch({ view, views, compact = false, column = false, watching = false, onDone }: { view: NonNullable<HudSnapshot['view']>; views: ViewControl; compact?: boolean; column?: boolean; /** The match is over: only the Earth and the battlefield are left to look at. */ watching?: boolean; onDone: () => void }) {
  const go = (id: (typeof VIEWS)[number]['id']) => {
    if (id === 'globe' || id === 'command') {
      if (view.kind === id) return;
      if (view.kind === 'third' || view.kind === 'first') views.leave();
      if (id === 'globe' || view.kind === 'globe') views.toggleGlobe();
    } else views.ride(id);
    onDone();
  };
  const keyOf = (v: (typeof VIEWS)[number]) => (view.pad ? PAD_KEYS[v.id] : v.k);
  return (
    <div role="group" aria-label="View" className={`${PANEL} flex p-1 ${column ? 'flex-col' : compact ? '' : 'h-11 items-center pointer-coarse:h-[52px]'}`}>
      {VIEWS.slice(0, watching ? 2 : undefined).map((v) => {
        const on = view.kind === v.id;
        return (
          <button
            key={v.id}
            type="button"
            aria-pressed={on}
            aria-label={v.label}
            onClick={() => go(v.id)}
            className={`flex items-center justify-center gap-1.5 whitespace-nowrap font-medium leading-none transition-colors duration-150 ${compact ? 'h-11 w-12 text-[12px]' : 'h-9 px-2.5 text-[13px] pointer-coarse:h-11'} ${
              on ? 'bg-[color-mix(in_srgb,var(--accent)_22%,transparent)] text-[var(--text-strong)]' : 'text-[var(--text)] hover:bg-[var(--panel-raised)] hover:text-[var(--text-strong)]'
            }`}
          >
            {compact ? v.short : v.label}
            {!compact && keyOf(v) && <KeyCap k={keyOf(v)} />}
          </button>
        );
      })}
    </div>
  );
}
