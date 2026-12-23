'use client';

import { useArmyKey } from './useArmyKey';
import { WIN_ROW_TEXT, modKey } from './game/hudText';
import { useIsMac } from './useMedia';
import { derrickIncomePerMin } from './game/derrick';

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
  ['B (riding)', 'Put up the building your base needs next'],
  ['G (riding)', 'Take over the unit under fire, or drive to the latest attack or event'],
  ['1 / 2 / 3 (riding)', 'Squad: follow me / attack my target / hold here'],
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

export function Column({ title, rows }: { title: string; rows: ReadonlyArray<readonly [string, string]> }) {
  return (
    <div className="min-w-0 flex-1">
      <h3 className="text-[12px] font-semibold text-[#7b8a99]">{title}</h3>
      <dl className="mt-1.5 grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 text-[12px] leading-snug">
        {rows.map(([k, v]) => (
          <div key={k} className="contents">
            <dt className="max-w-[10.5rem] text-[12px] text-[#f2b544]">{k}</dt>
            <dd className="min-w-0 break-words text-[#e6edf3]">{v}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

/**
 * Controls reference card ('?' / F1, or Menu, All controls). Squared hairline panel; touch devices
 * get their own gestures. Any click on it, or Esc, closes it.
 */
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

export default function ControlsCard({
  touch,
  comms = false,
  docked = false,
  pause = false,
  diplomacy = true,
  simple = false,
  goal,
  onSimpleChange,
  onClose,
}: {
  touch: boolean;
  comms?: boolean;
  /** Auto-opened for a newcomer: a small card in the bottom-right corner (phones: above the touch chips). */
  docked?: boolean;
  /** The match can be paused (skirmish): list the P key (touch: the PAUSE button). */
  pause?: boolean;
  /** The match has diplomacy (alliance modes): list the B key. Off in a free-for-all (playtest 5: B did nothing). */
  diplomacy?: boolean;
  /** Simple controls are on (desktop): left-click gives orders. */
  simple?: boolean;
  /** What wins this battle, when an operation says so. */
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
  // Docked (auto-opened for a newcomer): a small essentials card in the bottom-right corner, clear of
  // the base and the ground around it where the first buildings go; '?' / F1 opens the full card.
  const place = docked
    ? // Phones: above the touch chip cluster (the dock: selection, powers, Army to Build),
      // which reaches about 11 rem up from the bottom (playtest 6: the card hid Pause and half of Base).
      'bottom-[11.5rem] right-3 max-h-[calc(100%-13rem)] w-[min(17rem,calc(100%-1.5rem))] overflow-y-auto sm:bottom-3 sm:max-h-[calc(100%-1.5rem)] wide:bottom-auto wide:top-[72px] wide:max-h-[calc(100%-400px)]'
    : 'left-1/2 top-1/2 max-h-[calc(100%-1.5rem)] w-[min(46rem,calc(100%-1.5rem))] -translate-x-1/2 -translate-y-1/2 overflow-y-auto';
  const essentials: ReadonlyArray<readonly [string, string]> = [
    ['Click', 'Select'],
    ['Drag', 'Box-select'],
    simple ? ['Click ground', 'Attack-move'] : ['Right-click', 'Move or attack'],
    [armyKey, 'Select all combat units'],
    ['V', 'Drive a unit yourself'],
    ['H', 'Centre on base'],
    ['? / F1', 'All controls'],
    ['Win', goal ?? 'Destroy every enemy building and MCV'],
  ];
  // The docked card is narrow (17rem): touch gets short essentials too, not the full touch column.
  const touchEssentials: ReadonlyArray<readonly [string, string]> = [
    ['Drag', 'Move the map'],
    ['Pinch', 'Zoom'],
    ['Tap unit', 'Select it'],
    ['Tap ground', 'Attack-move'],
    ['Army button', 'Select all combat units'],
    ['Menu', 'All controls, sound and settings'],
    ['Win', goal ?? 'Destroy every enemy building and MCV'],
  ];
  return (
    <section
      role="dialog"
      aria-labelledby="controls-title"
      onClick={onClose}
      className={`pointer-events-auto absolute ${place} z-20 cursor-pointer rounded-sm border border-[#1f2a36] border-t-2 border-t-[#2dd4bf] bg-[#0d131a]/95 px-4 py-3 text-slate-200 shadow-2xl`}
    >
      <div className="flex items-center justify-between gap-2">
        <h2 id="controls-title" className="text-[12px] font-semibold text-[#2dd4bf]">
          Controls
        </h2>
        <button
          type="button"
          onClick={onClose}
          className="-mr-1 min-h-[28px] px-1 pointer-coarse:min-h-11 pointer-coarse:min-w-11 text-[12px] text-[#7b8a99] hover:text-[#e6edf3]"
        >
          Close<span className="sr-only"> controls</span>
        </button>
      </div>
      <div className="mt-2 flex flex-col gap-4 sm:flex-row">
        {docked ? (
          <Column title="Essentials" rows={touch ? touchEssentials : essentials} />
        ) : touch ? (
          <Column
            title="Touch"
            rows={[...TOUCH, ...(pause ? ([['Pause button', 'Pause / resume (skirmish)']] as const) : []), ...(comms ? COMMS_TOUCH : [])]}
          />
        ) : (
          <>
            <Column title="Mouse" rows={mouse} />
            <Column title="Keys" rows={comms ? [...keys, ...COMMS_KEYS] : keys} />
          </>
        )}
      </div>
      {/* Polish loop 41: the full card says how to win too (the docked essentials have a Win row). */}
      {!docked && (
        <p className="mt-3 text-[12px] leading-snug text-[#e6edf3]">
          <span className="mr-2 text-[12px] text-[#f2b544]">Win</span>
          {WIN_ROW_TEXT}
        </p>
      )}
      {!touch && !docked && onSimpleChange && (
        <button
          type="button"
          role="switch"
          aria-checked={simple}
          onClick={(e) => {
            e.stopPropagation();
            onSimpleChange(!simple);
          }}
          className="mt-3 flex w-full items-center justify-between gap-3 rounded-sm border border-[#1f2a36] px-2 py-1.5 text-left text-[12px] hover:border-[#2dd4bf]/60"
        >
          <span>
            <span className="text-[12px] text-[#f2b544]">Simple controls</span>
            <span className="ml-2 text-[#c4ced8]">Left-click the ground or an enemy to give orders</span>
          </span>
          <span aria-hidden className={`text-[12px] ${simple ? 'text-[#2dd4bf]' : 'text-[#7b8a99]'}`}>{simple ? 'On' : 'Off'}</span>
        </button>
      )}
    </section>
  );
}
