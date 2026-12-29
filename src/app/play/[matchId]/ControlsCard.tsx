'use client';

import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { useSteering } from '@/app/menu/useSteering';
import { PAD } from './game/gamepad';
import { useArmyKey } from './useArmyKey';
import { WIN_ROW_TEXT, modKey } from './game/hudText';
import { useIsMac } from './useMedia';
import { derrickIncomePerMin } from './game/derrick';
import { SIMPLE_CONTROLS } from '@/lib/simpleControls';
import { HudButton, HudFact, HudLabel, HudTab, KeyCap, POPOVER } from './hud/ui';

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
  ['Right-click minimap', 'Move there (needs radar)'],
  ['G, then click minimap', 'Attack-move there'],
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
  ['I', 'Send a drone: then click an enemy'],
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
  ['Space', 'Show the largest fight, whole (none: go to the latest alert)'],
  ['WASD / arrows', 'Pan the map'],
  ['Arrows / Enter (placing)', 'Move the outline of a building / build it there'],
  ['P', 'Pause (against the AI)'],
  ['[ / ]', 'Game speed (against the AI)'],
  ['M', 'Mute sound'],
  ['C', 'Colours: team / you-ally-enemy'],
  ['Esc', 'Cancel, deselect; with nothing left, the menu'],
  ['? / F1', 'This card'],
  ['WASD (riding)', 'Drive the way you look'],
  ['Q (riding)', 'Unit ability: smoke, sprint, dash, siege, flares or repair'],
  ['E / Shift + E (riding)', 'Next unit / next kind of unit'],
  ['R (riding)', 'Drive on by itself to the place you look at; steer to take over'],
  ['B (riding)', 'Do what your base needs next: put up a building or train units'],
  ['G (riding)', 'Take over the unit under fire, or drive to the latest attack or event'],
  ['1 / 2 / 3 (riding)', 'Squad: follow me (twice: call every idle unit) / attack my target / hold here'],
  ['Z (riding)', 'Build without leaving the unit: number keys pick'],
  ['Click as a drone team (riding)', 'Launch a drone and fly it; close to the target: strike'],
  ['Tab (riding)', 'Whole map or close up (needs radar)'],
  ['Gamepad', 'Left stick moves the map under the pointer, right stick zooms, A selects, sends, attacks and builds, B cancels, X army, Y drive a unit, LB show the fight, RB aim a power, R3 Airlift, Start menu, Back globe, D-pad left build, up base, right attack, down stop, L3 deploy'],
  ['Gamepad (riding)', 'Sticks drive and aim, RT fire, LT sight, A ability, X next, Y view, B back, LB help, RB drive on, Back whole map, Start menu, R3 Airlift, D-pad squad, D-pad left build'],
];
/** World Crisis: the keys of its own. Where one of them is in KEYS too, this is what it does there. */
export const CRISIS_KEYS: ReadonlyArray<readonly [string, string]> = [
  ['1-6', 'Your cards: press one, then the place'],
  ['Z', 'Do the next step that is lit'],
  ['I', 'Talk to your side: 1-8 say a phrase, a mark goes to the named place with the gold ring'],
  ['B', 'Cabinet: ask a chair, or take one from a bot'],
  ['U', 'Neighbours (with a loaded transport: unload)'],
  ['7-9', 'Select group (twice: centre)'],
];
/** What a World Crisis does not have, or has another key's work for: Field orders, support powers, groups on 1-6. */
const NOT_IN_CRISIS = /^(?:E|Shift \+ E|J \/ K \/ L|Y|T|1-9|Z|B|U|I)$/;
/** Simple controls (setting): what changes in the mouse column. */
export const SIMPLE_MOUSE: ReadonlyArray<readonly [string, string]> = [
  // Units selected. A ground click is an attack-move, not a plain move (playtest 6).
  ['Click ground', 'Attack-move (units fight on the way)'],
  ['Double-click ground', 'Move (retreat, no fighting)'],
  ['Ctrl / Cmd + click ground', 'Move (retreat, no fighting)'],
  ['Click enemy', 'Attack it'],
  ['Click ground (factory selected)', 'Set its rally point'],
  ['Shift + click ground', 'Queue waypoints'],
  ['Right-click ground', 'Move (retreat, no fighting)'],
];
/**
 * The mouse column for the Simple controls setting: with it on, the Simple rows replace the classic
 * "Right-click: Move or attack" (they say what each button does on the ground). 'Ctrl / Cmd' names the
 * one modifier this device uses (`mac`: ⌘, else Ctrl), as the build tile's title does.
 */
export function mouseRows(simple: boolean, mac = false): ReadonlyArray<readonly [string, string]> {
  const rows = simple ? [...SIMPLE_MOUSE, ...MOUSE.filter(([k]) => k !== 'Right-click')] : MOUSE;
  return rows.map(([k, v]) => [k.replace('Ctrl / Cmd', modKey(mac)), v] as const);
}
/** What needs the 3D battlefield, and how the rest reads without it. */
const ONLY_3D = /^Gamepad|\(riding\)|\(globe\)|^[VO]$|^3rd/;
const FLAT_WORDS: Readonly<Record<string, string>> = {
  'Pinch / mouse wheel': 'Zoom',
  Pinch: 'Zoom (two fingers also pan)',
  Space: 'Go to the latest alert',
  Y: 'Airlift: a unit to a place you pick',
};
/** The rows that hold on the flat map (no WebGL2, or 2D chosen). */
export function flatRows(rows: ReadonlyArray<readonly [string, string]>): ReadonlyArray<readonly [string, string]> {
  return rows.filter(([k]) => !ONLY_3D.test(k)).map(([k, v]) => [k, FLAT_WORDS[k] ?? v] as const);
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
  ['Drones button, tap enemy', 'Send a drone'],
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
const DRONE_ROW = /[Dd]rone/;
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

export type ControlsTab = 'command' | 'build' | 'riding' | 'pad';
const TABS: readonly { id: ControlsTab; label: string }[] = [
  { id: 'command', label: 'Command' },
  { id: 'build', label: 'Build' },
  { id: 'riding', label: 'Riding' },
  { id: 'pad', label: 'Gamepad' },
];

/** What is needed to play, a dozen to a tab; the whole list is under "Every key". */
/** What a chair needs first. */
const crisisBasics = (touch: boolean, comms: boolean): Rows =>
  touch
    ? [['Tap card', 'Choose it'], ['Tap map', 'See what it would mean'], ['Tap again', 'Send it'], ['Lit line', 'Do the next step'], ['Seals', 'The cabinet'], ['Talk', 'Phrases and marks'], ['Drag', 'Move the map'], ['Tap unit', 'Select'], ['3rd', 'Drive a unit']]
    : [['1-6', 'Your cards'], ['Click', 'The place for it'], ['Z', 'Do what is lit'], ['B', 'Cabinet'], ['U', 'Neighbours'], ['I', 'Talk and mark'], ...(comms ? ([['Enter', 'Write (Tab: to whom)']] as const) : []), ['WASD', 'Move the map'], ['Wheel', 'Zoom, out to the globe'], ['V', 'Drive a unit'], ['H', 'Your base']];

/** The gamepad over the battlefield; on a unit its buttons are in `basics`. */
const PAD_FIELD: Rows = [
  ['Left stick', 'Move the map'],
  ['Right stick', 'Zoom'],
  [PAD.ability.name, 'Select, send, attack, build'],
  [PAD.command.name, 'Cancel'],
  [PAD.next.name, 'Whole army'],
  [PAD.view.name, 'Drive a unit'],
  [PAD.build.name, 'Build cards'],
  [PAD.attack.name, 'Attack with the army'],
  [PAD.hold.name, 'Hold position'],
  [PAD.follow.name, 'Your base'],
  [PAD.alert.name, 'Show the largest fight'],
  [PAD.course.name, 'Next ready power'],
  [PAD.deploy.name, 'Deploy the MCV'],
  [PAD.map.name, 'Globe'],
  [PAD.airlift.name, 'Airlift'],
  [PAD.menu.name, 'Menu and pause'],
];

/** In the air. */
function flight(tab: 'riding' | 'pad', touch: boolean): Rows {
  if (tab === 'pad') return [['Right stick', 'Steer'], [PAD.fire.name, 'Launch; close to the target: strike'], [PAD.ability.name, 'Boost'], [PAD.command.name, 'Let it fly on'], [PAD.menu.name, 'Menu and pause']];
  return touch
    ? [['Drag', 'Steer'], ['Large button', 'Launch; close to the target: strike'], ['Boost', 'Faster for 2 s'], ['Command', 'Let it fly on']]
    : [['Mouse', 'Steer'], ['Click', 'Launch; close to the target: strike'], ['Q', 'Boost'], ['G', 'To the base when it is attacked'], ['E', 'Next unit'], ['Esc', 'Let it fly on']];
}

function basics(tab: ControlsTab, touch: boolean, simple: boolean, armyKey: string): Rows {
  if (touch)
    switch (tab) {
      case 'command':
        return [['Drag', 'Move the map'], ['Pinch', 'Zoom, out to the globe'], ['Tap unit', 'Select'], ['Tap ground', 'Send them'], ['Tap enemy', 'Attack'], ['Hold, drag', 'Box select'], ['Hold', 'Deselect'], ['Army', 'All combat units'], ['3rd', 'Drive a unit']];
      case 'build':
        return [['Tap card', 'Choose it'], ['Tap map', 'Show the spot'], ['Tap again', 'Build there'], ['−', 'Cancel one'], ['↻', 'Keep training'], ['Hold card', 'Read about it']];
      default:
        return [['Left stick', 'Drive'], ['Drag', 'Aim'], ['Fire', 'Shoot'], ['Sight', 'Zoom in'], ['Next unit', 'Change unit'], ['Whole map', 'Pick a place'], ['Cmd', 'Back to command']];
    }
  switch (tab) {
    case 'command':
      return [
        ...((simple
          ? [['Click', 'Select, send, attack'], ['Right-click', 'Move, attack'], ['Esc', 'Deselect']]
          : [['Click', 'Select'], ['Right-click', 'Move, attack']]) as Rows),
        ['Drag', 'Box select'],
        [armyKey, 'Whole army'],
        ['E', 'Attack with the army'],
        ['G', 'Attack-move'],
        ['X', 'Hold position'],
        ['Space', 'Show the largest fight'],
        ['H', 'Your base'],
        ['WASD', 'Move the map'],
        ['V', 'Drive a unit'],
        ['O', 'Globe'],
      ];
    case 'build':
      return [['Z', 'Build cards'], ['1-9', 'Pick a card'], ['Click', 'Place it'], ['Enter', 'Place it by key (arrows move it)'], ['Shift + click', 'Place more, queue 5'], ['Right-click', 'Cancel one'], ['F', 'Deploy the MCV'], ['R', 'Repair'], ['N', 'Sell'], ['J / K / L', 'Support powers'], ['Y', 'Airlift'], ['T', 'Next ready power']];
    case 'riding':
      return [['WASD', 'Drive'], ['Mouse', 'Aim'], ['Click', 'Fire'], ['Right button', 'Sight'], ['Q', 'Ability'], ['E', 'Next unit'], ['1 / 2 / 3', 'Follow, attack, hold'], ['G', 'Go to the fight'], ['B', 'Build what is needed'], ['Tab', 'Whole map'], ['V', 'First, third person'], ['Esc', 'Back to command']];
    case 'pad':
      return [['Left stick', 'Drive'], ['Right stick', 'Aim'], [PAD.fire.name, 'Fire'], [PAD.sight.name, 'Sight'], [PAD.ability.name, 'Ability'], [PAD.next.name, 'Next unit'], [PAD.view.name, 'First, third person'], [PAD.command.name, 'Back to command'], [PAD.alert.name, 'Go to the fight'], [PAD.course.name, 'Drive on'], [PAD.map.name, 'Whole map'], ['D-pad', 'Squad, build'], [PAD.airlift.name, 'Airlift'], [PAD.menu.name, 'Menu and pause']];
  }
}

/** What is only about cards, sites and powers. */
const BUILDS = /card|structure|placing|rally|derrick|^Shift \+ click$|^[ZFRNTY]$|^J \/ K/;

/**
 * How to play, opened with '?', F1 or the Menu: one tab for what the player is doing now, a dozen large keys on it. The
 * battlefield behind it waits: the keys are the card's until it closes, and then go back to where they were.
 */
export default function ControlsCard({
  touch,
  comms = false,
  pause = false,
  diplomacy = true,
  drones = true,
  simple = false,
  flat = false,
  start = 'command',
  riding: onUnit = false,
  flying = false,
  crisis = false,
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
  /** The match has FPV drones: list the I key. */
  drones?: boolean;
  /** Simple controls are on (desktop): left-click gives orders. */
  simple?: boolean;
  /** The battle is drawn as a flat map: nothing to ride and no globe. */
  flat?: boolean;
  /** The tab for what the player was doing. */
  start?: ControlsTab;
  /** The player sits in a unit: the gamepad's buttons there come first. */
  riding?: boolean;
  /** He flies a drone: that is what the riding tab tells. */
  flying?: boolean;
  /** World Crisis has cards and talk of its own. */
  crisis?: boolean;
  /** What wins this battle, when an operation says so (else: the usual). */
  goal?: string;
  /** Desktop: flip the Simple controls setting (a toggle on the card). */
  onSimpleChange?: (on: boolean) => void;
  onClose: () => void;
}) {
  const [tab, setTab] = useState<ControlsTab>(start);
  const [all, setAll] = useState(false);
  const card = useRef<HTMLElement>(null);
  const armyKey = useArmyKey();
  const mac = useIsMac();
  const tabs = TABS.filter((t) => (!touch || t.id !== 'pad') && (!flat || t.id === 'command' || t.id === 'build') && (!crisis || t.id !== 'build'));

  const onKey = useEffectEvent((ev: KeyboardEvent) => {
    ev.stopPropagation();
    if (ev.key === 'Escape' || ev.key === '?' || ev.key === 'F1') {
      ev.preventDefault();
      if (!ev.repeat) onClose();
      return;
    }
    const buttons = [...(card.current?.querySelectorAll<HTMLButtonElement>('button') ?? [])];
    const at = buttons.indexOf(document.activeElement as HTMLButtonElement);
    const side = ev.key === 'ArrowRight' ? 1 : ev.key === 'ArrowLeft' ? -1 : 0;
    if (side && buttons[at]?.role === 'tab') {
      const to = tabs[(tabs.findIndex((t) => t.id === tab) + side + tabs.length) % tabs.length];
      setTab(to.id);
      card.current?.querySelector<HTMLElement>(`[data-tab="${to.id}"]`)?.focus();
      ev.preventDefault();
    }
    if (ev.key !== 'Tab' || !buttons.length) return;
    ev.preventDefault();
    buttons[(at + (ev.shiftKey ? buttons.length - 1 : 1) + buttons.length) % buttons.length].focus();
  });
  useEffect(() => {
    const from = document.activeElement;
    const listen = (ev: KeyboardEvent) => onKey(ev);
    window.addEventListener('keydown', listen, true);
    card.current?.querySelector<HTMLElement>('[data-close]')?.focus({ preventScroll: true });
    return () => {
      window.removeEventListener('keydown', listen, true);
      const back = from instanceof HTMLElement && from.isConnected && from !== document.body ? from : document.querySelector<HTMLElement>('canvas[aria-label="Battlefield"]');
      // The HUD behind the card may still be inert as this runs.
      requestAnimationFrame(() => back?.focus({ preventScroll: true }));
    };
  }, []);

  // The arrow keys and a gamepad go through it as through the menus.
  useSteering(card, { anyKey: null, back: onClose });

  const relabel = (rows: Rows) => rows.map(([k, v]) => [k === 'Q' ? armyKey : k, v] as const);
  const keys = relabel([...(crisis ? CRISIS_KEYS : []), ...KEYS.filter(([k]) => !crisis || !NOT_IN_CRISIS.test(k))].filter(([k]) => (pause || (k !== 'P' && k !== '[ / ]')) && (diplomacy || k !== 'B') && (drones || crisis || k !== 'I') && (drones || !DRONE_ROW.test(k))));
  const field = (touch
    ? [...TOUCH.filter(([k]) => (drones && !crisis) || !DRONE_ROW.test(k)), ...(pause ? ([['Pause button', 'Pause / resume (against the AI)']] as const) : []), ...(comms ? COMMS_TOUCH : [])]
    : [...byPlace(mouseRows(simple, mac)).field, ...byPlace(keys).field, ...(comms ? COMMS_KEYS : [])]).filter(([k]) => k !== 'Gamepad');
  const riding = [...byPlace(mouseRows(simple, mac)).riding, ...byPlace(keys).riding];
  const rest: Rows =
    tab === 'command' ? field.filter(([k]) => !BUILDS.test(k)) : tab === 'build' ? field.filter(([k]) => BUILDS.test(k)) : tab === 'pad' ? (flat ? [] : onUnit ? PAD_FIELD : basics('pad', touch, simple, armyKey)) : touch ? [] : riding.filter(([k]) => k !== 'Gamepad');
  const listed = flying && (tab === 'riding' || tab === 'pad') && !all ? flight(tab, touch) : all && rest.length ? rest : crisis && tab === 'command' ? crisisBasics(touch, comms) : tab === 'pad' && !onUnit ? PAD_FIELD : basics(tab, touch, simple, armyKey);
  const rows = flat ? flatRows(listed) : listed;
  return (
    <div className="absolute inset-0 z-40 flex items-center justify-center bg-[var(--shade)] p-2" onClick={onClose}>
      <section ref={card} data-controls role="dialog" aria-modal="true" aria-labelledby="controls-title" onClick={(e) => e.stopPropagation()} className={`${POPOVER} flex max-h-full w-[min(54rem,100%)] flex-col border-l-[6px] border-l-[var(--cta)]`}>
        <div className="flex shrink-0 items-center gap-3 py-2 pl-5 pr-2 short:py-1">
          <h2 id="controls-title" className="hud-title flex-1">
            Controls
          </h2>
          <HudButton data-close label="Close" k={touch ? undefined : start === 'pad' ? PAD.command.name : 'Esc'} onClick={onClose} aria-label="Close controls" />
        </div>
        <div role="tablist" aria-label="Controls for" className="flex h-11 shrink-0 gap-0.5 px-3">
          {tabs.map((t) => (
            <HudTab key={t.id} role="tab" data-tab={t.id} tabIndex={tab === t.id ? 0 : -1} label={t.label} chosen={tab === t.id} onClick={() => setTab(t.id)} className="h-full flex-1 px-1 text-[20px] max-[480px]:text-[18px]" />
          ))}
        </div>
        <div role="tabpanel" aria-label={TABS.find((t) => t.id === tab)?.label} className="min-h-0 overflow-y-auto overscroll-contain px-5 pb-4 pt-3 [scrollbar-width:thin] short:pb-2 short:pt-2">
          {tab === 'command' && (
            <p className="hud-label mb-3 flex items-baseline gap-2.5 text-[19px] short:mb-1.5 short:text-[17px]">
              <HudLabel tone="main" className="text-[length:inherit]">
                Win
              </HudLabel>
              {goal ?? WIN_ROW_TEXT}
            </p>
          )}
          <dl className={`grid gap-x-8 ${all && rest.length ? 'hud-controls-all' : ''} ${rows.length > 6 ? 'grid-flow-row md:grid-flow-col md:grid-cols-2 md:[grid-template-rows:repeat(var(--rows),auto)] short:grid-flow-col short:grid-cols-2 short:[grid-template-rows:repeat(var(--rows),auto)]' : ''}`} style={{ '--rows': Math.ceil(rows.length / 2) } as React.CSSProperties}>
            {rows.map(([k, v]) => (
              <div key={k} className="hud-control">
                <dt>
                  {touch ? (
                    k
                  ) : (
                    <>
                      <span className="sr-only">{k}</span>
                      <Caps keys={k} />
                    </>
                  )}
                </dt>
                <dd>{v}</dd>
              </div>
            ))}
          </dl>
          <div className="mt-3 flex flex-wrap gap-1 short:mt-1.5">
            {!touch && onSimpleChange && tab === 'command' && (
              <HudButton role="switch" aria-checked={simple} label={SIMPLE_CONTROLS.label} className="flex-1 justify-start" onClick={() => onSimpleChange(!simple)}>
                <HudFact>{SIMPLE_CONTROLS.note}</HudFact>
                <HudLabel aria-hidden tone={simple ? 'main' : 'dim'} className="ml-auto">
                  {simple ? 'On' : 'Off'}
                </HudLabel>
              </HudButton>
            )}
            {rest.length > 0 && <HudButton label={tab === 'pad' ? (all === onUnit ? 'While riding' : 'Over the battlefield') : all ? 'Fewer' : touch ? 'Everything' : 'Every key'} aria-expanded={all} onClick={() => setAll(!all)} />}
          </div>
        </div>
      </section>
    </div>
  );
}
