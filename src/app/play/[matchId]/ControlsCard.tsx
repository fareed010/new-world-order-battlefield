'use client';

import { useArmyKey } from './useArmyKey';
import { WIN_ROW_TEXT, modKey } from './game/hudText';
import { useIsMac } from './useMedia';
import { derrickIncomePerMin } from './game/derrick';
import { HudButton, HudLabel, KeyCap, POPOVER } from './hud/ui';

/** Mouse / keyboard reference (desktop). Lines stay under six words. */
export const MOUSE: ReadonlyArray<readonly [string, string]> = [
  ['Click', 'Select unit or building'],
  ['Drag', 'Box-select (combat units first)'],
  ['Double-click unit', 'Select its type on screen'],
  ['Right-click', 'Move or attack'],
  ['Right-click ally', 'Move alongside it'],
  ['Shift + right-click', 'Queue waypoints'],
  ['Right-click (factory selected)', 'Set its rally point'],
  // Polish loop 68: the free Engineer and the Oil Derricks were never explained.
  ['Right-click derrick (Engineer selected)', `Capture it: +$${derrickIncomePerMin()}/min`],
  ['Right-click minimap', 'Send selected units there (needs radar)'],
  ['Shift + click', 'Keep placing structures'],
  // The build card, not a unit on the map (playtest 6).
  ['Shift + click a build card', 'Queue 5 of that unit'],
  // Polish loop 58: repeat and cancel-one were only in the tile's hover title. 'Ctrl / Cmd' is shown
  // as the one key this device uses (mouseRows).
  ['Ctrl / Cmd + click a build card, or its ↻', 'Keep training it (repeat)'],
  ['Right-click a build card', 'Cancel one'],
  ['Two-finger scroll / middle-drag', 'Move the map'],
  ['Pinch / mouse wheel', 'Zoom: out to the globe, in to the selected unit'],
  ['Mouse (riding)', 'Aim: click or Space fires, right button is the sight'],
];
export const KEYS: ReadonlyArray<readonly [string, string]> = [
  ['Q', 'Select all combat units'],
  ['G', 'Attack-move'],
  ['E', 'Attack with your army'],
  ['Shift + E', 'Pull the attack back to base'],
  ['Z', 'Build cards: number keys pick (again: next tab)'],
  ['J / K / L', 'Aim a support power'],
  ['Y', 'Airlift: a unit to a place you pick; riding: you, to the front or back to where you fell'],
  ['T', 'Aim the next ready power (superweapon first)'],
  ['X', 'Stop: hold position'],
  ['Ctrl / Alt + 1-9', 'Assign group'],
  ['1-9', 'Select group (twice: centre)'],
  ['F', 'Deploy'],
  ['U', 'Unload transport'],
  ['R', 'Repair mode'],
  ['V', 'Ride a unit; riding: first person or third person (Esc: back)'],
  ['N', 'Sell mode'],
  ['O', 'Out to the globe and back'],
  ['Click / drag (globe)', 'Fly down to that place or army / turn the Earth'],
  ['B', 'Players and diplomacy'],
  ['H', 'Centre on base'],
  ['Space', 'Jump to latest alert'],
  ['WASD / arrows', 'Pan the map'],
  ['P', 'Pause (skirmish)'],
  ['[ / ]', 'Game speed (skirmish)'],
  ['M', 'Mute sound'],
  ['C', 'Colours: team / you-ally-enemy'],
  ['Esc', 'Cancel'],
  ['? / F1', 'This card'],
  ['WASD (riding)', 'Drive the way you look'],
  ['Q (riding)', 'Unit ability: smoke, sprint, dash, siege, flares or repair'],
  ['E / Shift + E (riding)', 'Next unit / next kind of unit'],
  ['R (riding)', 'Drive on by itself to the place you look at; steer to take over'],
  ['B (riding)', 'Do what your base needs next: put up a building or train units'],
  ['G (riding)', 'Take over the unit under fire, or drive to the latest attack or event'],
  ['1 / 2 / 3 (riding)', 'Squad: follow me (twice: call every idle unit) / attack my target / hold here'],
  ['Z (riding)', 'Build without leaving the unit: number keys pick'],
  ['Tab (riding)', 'Whole map or close up (needs radar)'],
  ['Gamepad (riding)', 'Sticks drive and aim, RT fire, LT sight, A ability, X next, Y view, B back, LB help, RB drive on, Back whole map, Start Airlift, D-pad squad, D-pad left build'],
];
/** Simple controls (setting): what changes in the mouse column. */
export const SIMPLE_MOUSE: ReadonlyArray<readonly [string, string]> = [
  // Units selected. A ground click is an attack-move, not a plain move (playtest 6).
  ['Click ground', 'Attack-move (units fight on the way)'],
  ['Double-click ground', 'Move (retreat, no fighting)'],
  ['Ctrl / Cmd + click ground', 'Move (retreat, no fighting)'],
  ['Click enemy', 'Attack it'],
  ['Click ground (factory selected)', 'Set its rally point'],
  ['Shift + click ground', 'Queue waypoints'],
  ['Right-click ground', 'Deselect'],
];
/**
 * The mouse column for the Simple controls setting: with it on, the Simple rows replace the classic
 * "Right-click: Move or attack" (a right-click on the ground deselects then). 'Ctrl / Cmd' names the
 * one modifier this device uses (`mac`: ⌘, else Ctrl), as the build tile's title does.
 */
export function mouseRows(simple: boolean, mac = false): ReadonlyArray<readonly [string, string]> {
  const rows = simple ? [...SIMPLE_MOUSE, ...MOUSE.filter(([k]) => k !== 'Right-click')] : MOUSE;
  return rows.map(([k, v]) => [k.replace('Ctrl / Cmd', modKey(mac)), v] as const);
}
/** Touch reference (phones / tablets). */
export const TOUCH: ReadonlyArray<readonly [string, string]> = [
  ['Drag', 'Move the map (flick to glide)'],
  ['Pinch', 'Zoom (two fingers also pan)'],
  ['3rd / 1st buttons', 'Ride the selected unit: stick drives, drag aims'],
  ['Tap unit', 'Select it'],
  ['Double-tap unit', 'Select its type on screen'],
  ['Hold, then drag', 'Box-select units'],
  ['Army button', 'Select all combat units'],
  ['Stop button', 'Selected units hold position'],
  ['Tap ground / enemy', 'Attack-move or attack'],
  ['Move, then tap ground', 'Move (retreat, no fighting)'],
  ['Tap ground (factory selected)', 'Set its rally point'],
  ['Tap derrick (Engineer selected)', `Capture it: +$${derrickIncomePerMin()}/min`],
  ['Hold', 'Clear selection'],
  ['Tap, tap again', 'Place a structure'],
  ['Tap power, tap target', 'Fire a support power'],
  ['Tap a unit card', 'Queue one of that unit'],
  ['Tap − on a unit card', 'Cancel one'],
  ['Tap ↻ on a unit card', 'Keep training it (repeat)'],
  ['Hold a build card', 'Read what it does'],
];

type Rows = ReadonlyArray<readonly [string, string]>;

/** 'Ctrl / Alt + 1-9' as caps with the words between them. */
function Caps({ keys }: { keys: string }) {
  return keys.split(/ (\/|\+) /).map((part, i) =>
    i % 2 ? (
      <span key={i} aria-hidden>
        {part === '+' ? '+' : ''}
      </span>
    ) : (
      <KeyCap key={i} k={part} />
    ),
  );
}

export function Column({ title, rows, caps = false }: { title: string; rows: Rows; /** Drawn as keys. */ caps?: boolean }) {
  return (
    <div className="min-w-0 flex-1">
      <h3 className="hud-label" data-tone="main">
        {title}
      </h3>
      <dl className="hud-keys mt-1.5 grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 leading-snug">
        {rows.map(([k, v]) => (
          <div key={k} className="contents">
            <dt className="max-w-[10.5rem]">
              {caps ? (
                <>
                  <span className="sr-only">{k}</span>
                  <Caps keys={k} />
                </>
              ) : (
                k
              )}
            </dt>
            <dd className="min-w-0 break-words">{v}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

const RIDING = ' (riding)';
const GLOBE = '(globe)';
/** What is pressed on a ridden unit apart from what is pressed over the battlefield. */
function byPlace(rows: Rows): { field: Rows; riding: Rows } {
  return { field: rows.filter(([k]) => !k.endsWith(RIDING)), riding: rows.filter(([k]) => k.endsWith(RIDING)).map(([k, v]) => [k.slice(0, -RIDING.length), v] as const) };
}

/** Online-only touch rows (in-match comms): touch has no Enter or Alt+click. */
const COMMS_TOUCH: ReadonlyArray<readonly [string, string]> = [
  ['Chat button', 'Open the chat (tap the channel to switch)'],
  ['Ping button, tap a spot', 'Ping the map for your side'],
];

/** Online-only keys (in-match comms). */
const COMMS_KEYS: ReadonlyArray<readonly [string, string]> = [
  ['Enter', 'Chat (Tab: nation / allies / all)'],
  ['Alt + click', 'Ping the map'],
];

/** Controls reference card ('?' / F1, or Menu, All controls); touch devices get their own gestures. Any click on it, or Esc, closes it. */
export default function ControlsCard({
  touch,
  comms = false,
  pause = false,
  diplomacy = true,
  simple = false,
  goal,
  onSimpleChange,
  onClose,
}: {
  touch: boolean;
  comms?: boolean;
  /** The match can be paused (skirmish): list the P key (touch: the PAUSE button). */
  pause?: boolean;
  /** The match has diplomacy (alliance modes): list the B key. Off in a free-for-all (playtest 5: B did nothing). */
  diplomacy?: boolean;
  /** Simple controls are on (desktop): left-click gives orders. */
  simple?: boolean;
  /** What wins this battle, when an operation says so (else: the usual). */
  goal?: string;
  /** Desktop: flip the Simple controls setting (a toggle on the card). */
  onSimpleChange?: (on: boolean) => void;
  onClose: () => void;
}) {
  // The select-army key by what the keyboard prints (AZERTY: A; polish loop 39).
  const armyKey = useArmyKey();
  const relabel = (rows: ReadonlyArray<readonly [string, string]>) => rows.map(([k, v]) => [k === 'Q' ? armyKey : k, v] as const);
  const keys = relabel(KEYS.filter(([k]) => (pause || (k !== 'P' && k !== '[ / ]')) && (diplomacy || k !== 'B')));
  const mac = useIsMac();
  const mouse = mouseRows(simple, mac);
  const of = byPlace(comms ? [...keys, ...COMMS_KEYS] : keys);
  const ofMouse = byPlace(mouse);
  return (
    <section
      role="dialog"
      aria-labelledby="controls-title"
      onClick={onClose}
      className={`${POPOVER} absolute left-1/2 top-1/2 z-40 flex max-h-[calc(100%-1.5rem)] w-[min(76rem,calc(100%-1.5rem))] -translate-x-1/2 -translate-y-1/2 cursor-pointer flex-col border-l-[6px] border-l-[var(--cta)] ${touch ? 'max-w-[34rem]' : ''}`}
    >
      <div className="flex shrink-0 items-center gap-3 py-2 pl-5 pr-2">
        <h2 id="controls-title" className="hud-title flex-1">
          Controls
        </h2>
        <HudButton label="Close" k={touch ? undefined : 'Esc'} onClick={onClose} aria-label="Close controls" />
      </div>
      <div className="min-h-0 overflow-y-auto px-5 pb-4 [scrollbar-width:thin]">
        <p className="mb-4 text-[15px] leading-snug text-[var(--text-strong)]">
          <HudLabel tone="main" className="mr-2.5">
            Win
          </HudLabel>
          {goal ?? WIN_ROW_TEXT}
        </p>
        {!touch && onSimpleChange && (
          <HudButton
            role="switch"
            aria-checked={simple}
            label="Simple controls"
            className="mb-4 w-full justify-start"
            onClick={(e) => {
              e.stopPropagation();
              onSimpleChange(!simple);
            }}
          >
            <span className="min-w-0 flex-1 truncate text-left font-sans text-[13px] font-normal normal-case tracking-normal text-[var(--text)] max-sm:sr-only">Left-click the ground or an enemy to give orders</span>
            <HudLabel tone={simple ? 'main' : 'dim'} className="ml-auto">
              {simple ? 'On' : 'Off'}
            </HudLabel>
          </HudButton>
        )}
        {touch ? (
          <Column title="Touch" rows={[...TOUCH, ...(pause ? ([['Pause button', 'Pause / resume (skirmish)']] as const) : []), ...(comms ? COMMS_TOUCH : [])]} />
        ) : (
          <div className="grid gap-x-8 gap-y-5 sm:grid-cols-2 lg:grid-cols-3">
            <Column title="Mouse" rows={[...ofMouse.field, ...of.field.filter(([k]) => k.endsWith(GLOBE))]} />
            <Column title="Keys" rows={of.field.filter(([k]) => !k.endsWith(GLOBE))} caps />
            <Column title="On a unit" rows={[...ofMouse.riding, ...of.riding]} caps />
          </div>
        )}
      </div>
    </section>
  );
}
