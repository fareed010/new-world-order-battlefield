'use client';

/** Mouse / keyboard reference (desktop). Lines stay under six words. */
export const MOUSE: ReadonlyArray<readonly [string, string]> = [
  ['Click', 'Select unit or building'],
  ['Drag', 'Box-select (combat units first)'],
  ['Double-click unit', 'Select its type on screen'],
  ['Right-click', 'Move or attack'],
  ['Right-click ally', 'Move alongside it'],
  ['Shift + right-click', 'Queue waypoints'],
  ['Shift + click', 'Keep placing structures'],
  ['Wheel', 'Zoom'],
];
export const KEYS: ReadonlyArray<readonly [string, string]> = [
  ['Q', 'Select all combat units'],
  ['G', 'Attack-move'],
  ['Ctrl / Alt + 1-9', 'Assign group'],
  ['1-9', 'Select group (twice: centre)'],
  ['F', 'Deploy'],
  ['U', 'Unload transport'],
  ['H', 'Centre on base'],
  ['Space', 'Jump to latest alert'],
  ['WASD / arrows', 'Pan the map'],
  ['M', 'Mute sound'],
  ['C', 'Own / ally / enemy colours'],
  ['Esc', 'Cancel'],
  ['? / F1', 'This card'],
];
/** Touch reference (phones / tablets). */
export const TOUCH: ReadonlyArray<readonly [string, string]> = [
  ['Drag', 'Move the map'],
  ['Pinch', 'Zoom'],
  ['Tap unit', 'Select it'],
  ['Double-tap unit', 'Select its type on screen'],
  ['Hold, then drag', 'Box-select units'],
  ['ARMY button', 'Select all combat units'],
  ['Tap ground / enemy', 'Move or attack'],
  ['Hold', 'Clear selection'],
  ['Tap, tap again', 'Place a structure'],
  ['Tap power, tap target', 'Fire a support power'],
];

export function Column({ title, rows }: { title: string; rows: ReadonlyArray<readonly [string, string]> }) {
  return (
    <div className="min-w-0 flex-1">
      <h3 className="font-mono text-[10px] font-semibold uppercase tracking-[0.2em] text-[#7b8a99]">{title}</h3>
      <dl className="mt-1.5 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-[12px] leading-snug">
        {rows.map(([k, v]) => (
          <div key={k} className="contents">
            <dt className="whitespace-nowrap font-mono text-[11px] uppercase tracking-wider text-[#f2b544]">{k}</dt>
            <dd className="text-[#e6edf3]">{v}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

/**
 * Controls reference card ('?' / F1, or the sidebar '?' button). Squared hairline panel; touch devices
 * get their own gestures. Any click on it, or Esc, closes it.
 */
/** Online-only keys (in-match comms). */
const COMMS_KEYS: ReadonlyArray<readonly [string, string]> = [
  ['Enter', 'Chat (Shift+Enter: all)'],
  ['Alt + click', 'Ping the map'],
];

export default function ControlsCard({
  touch,
  comms = false,
  docked = false,
  onClose,
}: {
  touch: boolean;
  comms?: boolean;
  /** Auto-opened for a newcomer: sit in the top-right corner, clear of the base at the centre. */
  docked?: boolean;
  onClose: () => void;
}) {
  const place = docked
    ? 'right-3 top-3 max-h-[calc(100%-1.5rem)] w-[min(30rem,calc(100%-1.5rem))] overflow-y-auto'
    : 'left-1/2 top-1/2 w-[min(34rem,calc(100%-1.5rem))] -translate-x-1/2 -translate-y-1/2';
  return (
    <section
      role="dialog"
      aria-labelledby="controls-title"
      onClick={onClose}
      className={`pointer-events-auto absolute ${place} z-20 cursor-pointer rounded-sm border border-[#1f2a36] border-t-2 border-t-[#2dd4bf] bg-[#0d131a]/95 px-4 py-3 text-slate-200 shadow-2xl`}
    >
      <div className="flex items-center justify-between gap-2">
        <h2 id="controls-title" className="font-mono text-[11px] font-semibold uppercase tracking-[0.2em] text-[#2dd4bf]">
          Controls
        </h2>
        <button
          type="button"
          onClick={onClose}
          className="-mr-1 min-h-[28px] px-1 pointer-coarse:min-h-10 pointer-coarse:min-w-10 font-mono text-[10px] uppercase tracking-[0.14em] text-[#7b8a99] hover:text-[#e6edf3]"
        >
          Close<span className="sr-only"> controls</span>
        </button>
      </div>
      <div className="mt-2 flex flex-col gap-4 sm:flex-row">
        {touch ? (
          <Column title="Touch" rows={TOUCH} />
        ) : (
          <>
            <Column title="Mouse" rows={MOUSE} />
            <Column title="Keys" rows={comms ? [...KEYS, ...COMMS_KEYS] : KEYS} />
          </>
        )}
      </div>
    </section>
  );
}
