'use client';

import { useEffect, useRef, useState, type PointerEvent, type ReactNode, type RefObject } from 'react';
import type { EntityId } from '@/shared/types';
import { SKIRMISH_SPEEDS_PCT as SPEEDS_PCT } from '@/engine/LockstepLoop';
import { initials } from './game/colors';
import { RELATION_COLORS } from './game/relations';
import { ORE_LOW_SECONDS, buildTileGestureHint, conditionText, oreLeftText, powerLineText, trackFunds, type FundsTrack } from './game/hudText';
import type { HudSnapshot, HudStructureButton, HudUnitButton } from './game/controller';
import { unitThumbKeys } from './game/sprites';
import { useSpriteUrl } from './game/useSpriteUrl';
import AudioSettingsButton from '@/app/audio/AudioSettingsButton';
import type { RoleKey } from './game/staff';
import SpendLog from './SpendLog';
import TeammateList from './TeammateList';
import { useIsMac, useMedia } from './useMedia';
import { splitAiName } from '@/shared/aiNames';

/** Padlock glyph for controls another seat holds (role gating). */
function LockGlyph({ className = 'h-3 w-3' }: { className?: string }) {
  return (
    <svg viewBox="0 0 16 16" className={className} fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
      <rect x="3" y="7" width="10" height="7" rx="1" fill="currentColor" fillOpacity="0.25" />
      <path d="M5.5 7V5a2.5 2.5 0 0 1 5 0v2" strokeLinecap="round" />
    </svg>
  );
}

/** A locked tile's reason in short ("Requires Power Plant" -> "Power Plant"); the tile's title keeps the full sentence. */
const shortReason = (r: string) => r.replace(/^Requires /, '');

/** A locked tile's reason: lock glyph plus up to two lines (a single truncated line cut most reasons). */
function TileReason({ reason }: { reason: string }) {
  return (
    <div className="flex items-center gap-1 font-mono text-[10px] pointer-coarse:text-xs text-rose-300/90 [text-shadow:0_1px_2px_#000]">
      <LockGlyph className="h-2.5 w-2.5 shrink-0" />
      <span className="line-clamp-2 leading-tight">{shortReason(reason)}</span>
    </div>
  );
}

/** "Held by <name> (<title>)" caption under a dimmed control. */
function HeldBy({ text, className = '' }: { text: string; className?: string }) {
  return (
    <span className={`flex min-w-0 items-center gap-1 font-mono text-[10px] pointer-coarse:text-xs normal-case tracking-normal text-slate-400 ${className}`}>
      <LockGlyph className="h-3 w-3 shrink-0 text-amber-300/80" />
      <span className="truncate">{text}</span>
    </span>
  );
}

/**
 * Small sprite image (recoloured blob URL of a static SVG). Plain <img>: next/image cannot
 * optimise blob URLs, and these are tiny vector sprites. Renders `fallback` until loaded / if missing.
 */
function SpriteImg({
  keys,
  color = null,
  className,
  fallback = null,
}: {
  keys: string | readonly string[];
  color?: string | null;
  className: string;
  fallback?: React.ReactNode;
}) {
  const url = useSpriteUrl(keys, color);
  if (!url) return <>{fallback}</>;
  // eslint-disable-next-line @next/next/no-img-element -- static SVG sprite via blob URL (see above)
  return <img src={url} alt="" aria-hidden draggable={false} className={className} />;
}

export interface SidebarProps {
  hud: HudSnapshot;
  minimapRef: RefObject<HTMLCanvasElement | null>;
  /** Left-click / drag on the minimap; returns true when the click gave an armed order (no drag). */
  onMinimapPoint: (x: number, y: number, cssWidth: number, shift: boolean) => boolean | void;
  /** Alt+click on the minimap: a map ping there (online only). */
  onMinimapPing?: (x: number, y: number, cssWidth: number) => void;
  /** Right-click on the minimap: order the selected units there (Shift queues). */
  onMinimapCommand?: (x: number, y: number, cssWidth: number, shift: boolean) => void;
  /** Defeated observer: centre on the fighting (an ally's front or base). */
  onWatchFront?: () => void;
  /** Skirmish: pause / resume (shown when hud.canPause). */
  onTogglePause?: () => void;
  /** Skirmish only: set the game speed (percent of real time). */
  onSetSpeed?: (pct: number) => void;
  onBuildStructure: (structureTypeId: string) => void;
  /** Field orders (newcomers): the structure the current order asks for; its tile gets a pulsing ring while usable. */
  nextStructureId?: string | null;
  /** `count`: 1 per click, 5 with Shift (MAX_BUILD_COUNT; the controller trims it to the queue room). */
  onBuildUnit: (unitTypeId: string, producerId: EntityId | null, count: number) => void;
  /** Dequeue one queued unit of this type (right-click, or the corner cancel button). */
  onCancelUnit: (unitTypeId: string, producerId: EntityId | null) => void;
  /** Repeat on / off for a unit type (polish loop 56): the controller keeps its factories busy. */
  onToggleRepeat?: (unitTypeId: string) => void;
  /** A locked build tile was clicked / tapped: say why (tooltips never show on touch). */
  onUnavailable?: (reason: string) => void;
  onDeploy: () => void;
  onUnload: () => void;
  /** Selected units hold position (STOP). */
  onStop?: () => void;
  onHome: () => void;
  /** Open the Controls reference card. */
  onControls?: () => void;
  /** Online: open the in-match chat (the only way in without a keyboard's Enter). */
  onChat?: () => void;
  /** Flip faction / relation (own, ally, enemy) colours on the map, minimap and legend (C). */
  onRelationColors?: () => void;
  /** Leave (a running match opens the page's Leave dialog, which shows what leaving costs). */
  onLeave: () => void;
  /** Accessible name of the Leave button (e.g. 'Leave match'). */
  leaveLabel?: string;
  /** Toggle the repair / sell tool (clicking the active tool turns it off). */
  onToolMode: (mode: 'repair' | 'sell') => void;
  /** Phones: the sidebar is a drawer over the battlefield. `drawer` is null on wider screens. */
  drawer?: { open: boolean; onClose: () => void; notice?: ReactNode } | null;
  /** President: hand a role to a teammate (TeammateList). */
  onAssignRole?: (seatId: string, role: RoleKey) => void;
  /** Take a vacant role (TeammateList). */
  onClaimRole?: (role: RoleKey) => void;
  /** Cancel one queued item (queue list). */
  onCancelQueueItem?: (producerId: EntityId, index: number, unitTypeId: string) => void;
  /** Open / close the DiplomacyPanel (shown when the match has diplomacy). */
  onDiplomacy?: () => void;
  diplomacyOpen?: boolean;
}

/** Classic right-hand command sidebar. Pure presentation of the throttled HudSnapshot. */
export default function Sidebar({
  hud,
  minimapRef,
  onMinimapPoint,
  onMinimapPing,
  onMinimapCommand,
  onTogglePause,
  onSetSpeed,
  onBuildStructure,
  nextStructureId = null,
  onBuildUnit,
  onCancelUnit,
  onToggleRepeat,
  onUnavailable,
  onDeploy,
  onUnload,
  onStop,
  onHome,
  onControls,
  onChat,
  onRelationColors,
  onLeave,
  leaveLabel = 'Leave match',
  onToolMode,
  drawer = null,
  onAssignRole,
  onClaimRole,
  onCancelQueueItem,
  onDiplomacy,
  diplomacyOpen = false,
  onWatchFront,
}: SidebarProps) {
  // A defeated nation watches on (playtest 7): no funds, power or build lists it can no longer use.
  const observer = hud.localDefeated;
  // Phone drawer (playtest 7: the build list got 1.5-2.5 rows): the build list comes right after
  // funds at its full height and the drawer itself scrolls; radar, nations and the footer follow it.
  const after = drawer ? 'order-2' : '';
  const dragging = useRef(false);
  // The drawer opens with focus on its own 'Back to battlefield' (polish loop 42: focus stayed on the
  // toggle under the backdrop).
  const backRef = useRef<HTMLButtonElement>(null);
  const drawerOpen = drawer?.open === true;
  useEffect(() => {
    if (drawerOpen) backRef.current?.focus({ preventScroll: true });
  }, [drawerOpen]);
  // Playtest 12 (phone): a factory finishing while the drawer was open put its unit section above
  // Structures, and the card under the thumb jumped ~150 px. While the drawer stays open, only the
  // sections that led when it opened lead; a newly ready factory keeps its place below Structures.
  const readyGroups = hud.unitGroups.filter((g) => g.producerCount > 0).map((g) => g.producerType);
  const [drawerLead, setDrawerLead] = useState<readonly string[] | null>(null);
  if (drawerOpen && drawerLead === null) setDrawerLead(readyGroups);
  if (!drawerOpen && drawerLead !== null) setDrawerLead(null);
  const leads = (g: HudSnapshot['unitGroups'][number]) => g.producerCount > 0 && (!drawerOpen || drawerLead === null || drawerLead.includes(g.producerType));

  const powerLine = powerLineText(hud.powerProduced, hud.powerConsumed, hud.powerPending, hud.powerPendingName ?? null);
  const powerMax = Math.max(hud.powerProduced, hud.powerConsumed, 1);
  const producedPct = (hud.powerProduced / powerMax) * 100;
  const consumedPct = (hud.powerConsumed / powerMax) * 100;
  const balance = hud.powerProduced - hud.powerConsumed;
  const swPct = hud.superweapon.total > 0 ? Math.floor((hud.superweapon.charge / hud.superweapon.total) * 100) : 0;

  const minimapPoint = (ev: PointerEvent<HTMLCanvasElement>) => {
    const r = ev.currentTarget.getBoundingClientRect();
    return onMinimapPoint(ev.clientX - r.left, ev.clientY - r.top, r.width, ev.shiftKey) === true;
  };

  // Without radar the minimap is a one-line strip everywhere (polish loop 34): a full 2:1 black
  // 'Radar offline' canvas squeezed the build list to nothing on short desktop screens.
  const compactRadar = !hud.minimapOpen;
  /** Tall screens can afford the superweapon's 'Offline' bar before its site exists. */
  const tall = useMedia('(min-height: 820px)');
  const renderGroup = (g: HudSnapshot['unitGroups'][number]) => {
    const grid = (
      <div className="grid grid-cols-2 gap-1.5">
        {g.units.map((u) => (
          <UnitButton
            key={u.id}
            u={u}
            color={hud.playerColor}
            onClick={(count) => onBuildUnit(u.id, u.producerId, count)}
            onUnavailable={(why) => onUnavailable?.(why)}
            onCancel={() => onCancelUnit(u.id, u.producerId)}
            onToggleRepeat={onToggleRepeat ? () => onToggleRepeat(u.id) : undefined}
          />
        ))}
      </div>
    );
    // No factory yet (polish loop 31): one compact row instead of a greyed tile per unit, which
    // pushed the tiles a player can act on off-screen. The tiles stay one click away. Shared-nation
    // seats (heldBy) and anything already queued keep the full grid.
    const collapsed = g.producerCount === 0 && g.units.every((u) => u.queued === 0 && !u.heldBy);
    const producer = hud.structures.find((s) => s.id === g.producerType);
    const lock = producer && !producer.available && producer.reason?.startsWith('Requires ') ? producer.reason : null;
    // Placed but not finished: say so rather than 'none' (or the old 'x1' while every unit was locked).
    const producerBuilding = g.producerCount === 0 && (producer?.constructing ?? null) !== null;
    // Polish loop 36: a factory with nothing queued while the money for a unit sits in the bank
    // says so (the queue ran dry after Field orders and nothing on screen told the newcomer).
    const buildable = g.units.filter((u) => u.permitted && !u.heldBy && u.producerId !== null && (u.available || u.reason === 'Insufficient funds'));
    const cheapest = buildable.reduce((m, u) => Math.min(m, u.cost), Number.POSITIVE_INFINITY);
    const idle = g.producerCount > 0 && g.units.reduce((n, u) => n + u.queued, 0) === 0 && hud.credits >= cheapest;
    return (
      <section key={g.producerType}>
        <h3 className="mb-1 flex items-center justify-between px-1 font-mono text-[10px] pointer-coarse:text-xs uppercase tracking-[0.25em] text-slate-400">
          <span>{g.producerName}</span>
          {idle ? (
            <span
              title="Nothing in production: queue units"
              className="rounded-sm border border-amber-300/60 bg-amber-500/15 px-1 tracking-[0.15em] text-amber-200 motion-safe:animate-pulse"
            >
              Idle
            </span>
          ) : (
            <span className="tracking-normal">
              {g.producerCount > 0 ? `×${g.producerCount}` : producerBuilding ? `building ${Math.round((producer?.constructing ?? 0) * 100)}%` : 'none'}
            </span>
          )}
        </h3>
        {collapsed ? (
          <details className="group rounded-sm border border-slate-800 bg-slate-900/60">
            <summary className="flex min-h-[32px] cursor-pointer list-none items-center gap-1.5 px-2 py-1 text-[11px] leading-snug text-slate-400 hover:text-slate-200 pointer-coarse:min-h-10 [&::-webkit-details-marker]:hidden">
              <LockGlyph className="h-3 w-3 shrink-0 text-slate-400" />
              <span className="min-w-0 flex-1">
                {producerBuilding ? (
                  <>
                    {g.producerName} under construction: {g.units.length} unit{g.units.length === 1 ? '' : 's'} unlock when it is done
                  </>
                ) : (
                  <>
                    Build {/^[aeiou]/i.test(g.producerName) ? 'an' : 'a'} {g.producerName} to unlock {g.units.length} unit{g.units.length === 1 ? '' : 's'}
                    {lock && <span className="text-slate-400"> · needs {shortReason(lock)}</span>}
                  </>
                )}
              </span>
              <span aria-hidden className="font-mono text-[10px] text-slate-400 group-open:rotate-90">›</span>
            </summary>
            <div className="p-1.5 pt-0">{grid}</div>
          </details>
        ) : (
          grid
        )}
      </section>
    );
  };

  return (
    <aside
      id="command-sidebar"
      aria-label="Command sidebar"
      inert={drawer !== null && !drawer.open}
      className={`flex w-[300px] shrink-0 flex-col overflow-y-auto border-l-2 [scrollbar-width:thin] ${
        drawer ? `fixed inset-y-0 right-0 z-30 max-w-[88vw] transition-transform duration-200 motion-reduce:transition-none ${drawer.open ? 'translate-x-0' : 'translate-x-full'}` : ''
      } border-slate-700 bg-gradient-to-b from-slate-900 via-[#0d1218] to-slate-950 shadow-[inset_2px_0_0_rgba(255,255,255,0.04)]`}
    >
      {drawer && (
        <button
          ref={backRef}
          type="button"
          onClick={drawer.onClose}
          // Playtest 13 (phone): it scrolled away with the list, leaving only the thin map strip to close the drawer.
          className="sticky top-0 z-10 flex min-h-[44px] shrink-0 items-center justify-between border-b border-slate-700/80 bg-slate-950 px-3 font-mono text-[11px] uppercase tracking-[0.18em] text-slate-300 hover:text-white"
        >
          <span>Back to battlefield</span>
          <span aria-hidden="true">→</span>
        </button>
      )}
      {/* Tool strip: repair wrench + sell */}
      <div className={`grid grid-cols-2 gap-1 border-b border-slate-700/80 bg-black/30 p-1.5 ${observer ? 'hidden' : ''}`} role="toolbar" aria-label="Structure tools">
        <ToolButton
          active={hud.cursorMode === 'repair'}
          tone="emerald"
          label="Repair"
          heldBy={hud.tools.repair}
          title="Repair mode: click your damaged structures to start/stop repairs (costs credits). Right-click or Esc to exit. (R)"
          onClick={() => onToolMode('repair')}
          icon={
            <SpriteImg
              keys="icons/repair"
              className="h-5 w-7 object-contain"
              fallback={
                <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M14.7 6.3a4 4 0 0 0-5.4 5.4L3 18v3h3l6.3-6.3a4 4 0 0 0 5.4-5.4l-2.5 2.5-2.4-.6-.6-2.4z" />
                </svg>
              }
            />
          }
        />
        <ToolButton
          active={hud.cursorMode === 'sell'}
          tone="amber"
          label="Sell"
          heldBy={hud.tools.sell}
          title="Sell mode: click your structures to sell them (50% refund scaled by health; cancels foundations for a full refund). Right-click or Esc to exit. (V)"
          onClick={() => onToolMode('sell')}
          icon={
            <SpriteImg
              keys="icons/sell"
              className="h-5 w-7 object-contain"
              fallback={<span className="font-mono text-base font-bold leading-none" aria-hidden="true">$</span>}
            />
          }
        />
      </div>
      {/* Phone drawer: the latest alert / refusal, in the flow under the tools so it never covers them (playtest 5). */}
      {drawer?.open && drawer.notice}

      {/* Header: commander + country */}
      <div className="flex flex-wrap items-center gap-x-2 border-b border-slate-700/80 px-3 py-2">
        <span className="h-3 w-3 rounded-sm ring-1 ring-black" style={{ background: hud.playerColor }} />
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm font-semibold text-slate-100">{hud.playerName}</div>
          {/* Wraps instead of truncating: the passive's name is the nation's identity (playtest 6 phone read 'MANUFACTURIN…'). */}
          <div
            className="break-words font-mono text-[10px] pointer-coarse:text-xs uppercase leading-snug tracking-widest"
            // The side's team colour (the dot beside it and its units on the map), not the menus' nation
            // colour: playtest 6 read 'CHINA' in red beside a blue dot. Team colours follow the lobby
            // slot because two sides may pick the same nation.
            style={{ color: hud.playerColor }}
            title={hud.passiveDetail ? `${hud.countryName}\n${hud.passiveDetail}` : undefined}
          >
            {hud.countryName}
            {hud.passiveName && !drawer && <span className="text-slate-400"> · {hud.passiveName}</span>}
          </div>
        </div>
        <button
          type="button"
          onClick={onHome}
          title="Centre on base (H)"
          className="min-h-[32px] rounded border border-slate-600 px-2.5 py-0.5 font-mono text-[10px] pointer-coarse:text-xs uppercase text-slate-300 hover:bg-slate-800 sm:min-h-0 pointer-coarse:min-h-10 pointer-coarse:min-w-10"
        >
          Base
        </button>
        {onControls && (
          <button
            type="button"
            onClick={onControls}
            title="Controls (? / F1)"
            aria-label="Controls"
            className="min-h-[32px] rounded border border-slate-600 px-2 py-0.5 font-mono text-[10px] pointer-coarse:text-xs uppercase text-slate-300 hover:bg-slate-800 sm:min-h-0 pointer-coarse:min-h-10 pointer-coarse:min-w-10"
          >
            ?
          </button>
        )}
        {/* Phone drawer (playtest 13): beside BASE and ? the passives wrapped to 4 lines: full width below. */}
        {drawer && hud.passiveName && (
          <div
            className="mt-0.5 w-full break-words font-mono text-[10px] pointer-coarse:text-xs uppercase leading-snug tracking-wide text-slate-400"
            title={hud.passiveDetail ?? undefined}
          >
            {hud.passiveName}
          </div>
        )}
      </div>

      {/* Command staff: the local seat's roles and the nation's other seats (shared nations only). */}
      {(hud.seat.shared || hud.seat.spectator) && (
        <TeammateList hud={hud} onAssign={(id, role) => onAssignRole?.(id, role)} onClaim={(role) => onClaimRole?.(role)} />
      )}
      {hud.seat.shared && <SpendLog hud={hud} onCancel={(id, index, unitTypeId) => onCancelQueueItem?.(id, index, unitTypeId)} />}

      {/* Funds + power */}
      <div className={`space-y-2 border-b border-slate-700/80 px-3 py-2 ${observer ? 'hidden' : ''}`}>
        <div className="flex items-baseline justify-between">
          <span className="flex items-center gap-1.5 font-mono text-[10px] pointer-coarse:text-xs uppercase tracking-widest text-slate-400">
            <SpriteImg keys="icons/credits" className="h-5 w-6 object-contain" />
            Funds
          </span>
          <FundsFigure credits={hud.credits} quiet={!!hud.catchUp} />
        </div>
        {/* Playtest 13 (phone drawer): every row above the build list keeps one fixed line (truncated, the
            full text in its title), so the cards never move between seeing one and tapping it. */}
        {hud.incomePerMin !== null ? (
          <div className="-mt-1 truncate text-right font-mono text-[10px] pointer-coarse:text-xs uppercase tracking-widest text-slate-400" title="Harvest income over the last minute of game time">
            ≈ ${hud.incomePerMin.toLocaleString('en-US')}/min income
          </div>
        ) : drawer ? (
          <div aria-hidden className="invisible -mt-1 font-mono text-[10px] pointer-coarse:text-xs">&nbsp;</div>
        ) : null}
        {/* Polish loop 51: the base field ran dry with no warning before income fell. */}
        {/* Phone drawer (playtest 12): the line keeps its row while hidden, so the cards below never jump. */}
        {hud.baseOre && hud.baseOre.secondsLeft !== null && (hud.baseOre.low || hud.baseOre.secondsLeft < 2 * ORE_LOW_SECONDS) ? (
          <div className={`-mt-1 text-right font-mono text-[10px] pointer-coarse:text-xs uppercase tracking-widest ${drawer ? 'truncate' : ''} ${hud.baseOre.low ? 'text-amber-300' : 'text-slate-400'}`} title={`${oreLeftText(hud.baseOre.secondsLeft, hud.baseOre.credits)}: ore left near your refineries at the current income; expand to fresh ore before it runs out`}>
            {oreLeftText(hud.baseOre.secondsLeft, hud.baseOre.credits)}
          </div>
        ) : drawer ? (
          <div aria-hidden className="invisible -mt-1 font-mono text-[10px] pointer-coarse:text-xs">&nbsp;</div>
        ) : null}
        <div>
          {/* Phone drawer: two lines reserved, so the 'when ... finishes' line coming and going never moves the cards. */}
          {/* Playtest 13: a wrapped grid line plus a wrapped pending line grew past the two reserved lines,
              and the cards jumped 48 px when the building finished. In the drawer: exactly two lines. */}
          <div className={`font-mono text-[10px] pointer-coarse:text-xs uppercase tracking-widest ${drawer ? 'h-[2lh] overflow-hidden' : ''}`} title={drawer ? [powerLine.grid, powerLine.pending].filter(Boolean).join('\n') : undefined}>
            <div className="flex items-baseline justify-between gap-2">
              <span className="flex shrink-0 items-center gap-1.5 text-slate-400">
                <SpriteImg keys="icons/power" className="h-4 w-5 object-contain" />
                Power
              </span>
              {/* Wraps only between terms, never inside one ('-30' / 'building)', playtest 12). */}
              <span
                title={hud.lowPower ? 'Low power: production and construction at half speed, defences fire at half rate, radar offline' : undefined}
                className={`min-w-0 text-right normal-case tracking-normal ${drawer ? 'truncate' : ''} ${hud.lowPower ? 'motion-safe:animate-pulse text-rose-400' : 'text-emerald-300'}`}
              >
                {powerLine.grid.split(' · ').map((term, i) => (
                  <span key={i} className="whitespace-nowrap">
                    {i > 0 ? ' · ' : ''}
                    {term}
                  </span>
                ))}
              </span>
            </div>
            {powerLine.pending && (
              <div className={`text-right normal-case tracking-normal text-slate-400 ${drawer ? 'truncate' : ''}`}>{powerLine.pending}</div>
            )}
          </div>
          <div
            className={`relative mt-1 h-2.5 overflow-hidden rounded-sm bg-slate-800 ring-1 ring-black ${drawer ? 'hidden' : ''}`}
            title={`Produced ${hud.powerProduced}, consumed ${hud.powerConsumed}${hud.lowPower ? ' — low power: production and construction at half speed, defences fire at half rate, radar offline' : ''}`}
          >
            <div
              className={`absolute inset-y-0 left-0 ${hud.lowPower ? 'bg-rose-500' : 'bg-emerald-500'}`}
              style={{ width: `${producedPct}%` }}
            />
            <div className="absolute inset-y-0 w-0.5 bg-white/90" style={{ left: `calc(${consumedPct}% - 1px)` }} />
          </div>
        </div>
      </div>

      {/* Minimap (without radar: a one-line strip, so the build list gets the room) */}
      <div className={`border-b border-slate-700/80 p-2 ${after}`}>
        <div className={`relative rounded-sm bg-black ring-1 ring-slate-700 ${compactRadar ? 'px-2 py-1.5' : 'p-1'}`}>
          {compactRadar ? (
            // Playtest 10: the strip sits where the minimap was, and a click on it did nothing. It says why.
            <button
              type="button"
              onClick={() => onMinimapPoint(0, 0, 1, false)}
              title="The minimap needs a powered Radar Dome"
              // Playtest 11 (phone): 32 px tall and cut to 'BUILD A RADAR DO…'. A 40 px target that wraps.
              className="flex w-full cursor-not-allowed flex-wrap items-center justify-between gap-x-2 text-left font-mono text-[10px] pointer-coarse:min-h-10 pointer-coarse:text-xs uppercase tracking-widest"
            >
              <span className={hud.radar === 'low_power' ? 'motion-safe:animate-pulse text-rose-400' : 'text-slate-400'}>Radar offline</span>
              <span className="text-slate-400">{hud.radar === 'low_power' ? 'Low power' : 'Build a Radar Dome'}</span>
            </button>
          ) : !hud.minimapOpen && (
            <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-0.5 text-center font-mono uppercase">
              <span className={`text-xs tracking-widest ${hud.radar === 'low_power' ? 'motion-safe:animate-pulse text-rose-400' : 'text-slate-400'}`}>
                Radar offline
              </span>
              <span className="text-[10px] pointer-coarse:text-xs text-slate-400">
                {hud.radar === 'low_power' ? 'Low power — build Power Plants' : 'Build a Radar Dome'}
              </span>
            </div>
          )}
          <canvas
            ref={minimapRef}
            className={`${compactRadar ? 'hidden' : 'block'} w-full touch-none ${hud.minimapOpen ? 'cursor-pointer' : 'cursor-not-allowed'}`}
            style={{ aspectRatio: '2 / 1' }}
            aria-label="Minimap"
            onContextMenu={(ev) => ev.preventDefault()}
            onPointerDown={(ev) => {
              if (ev.button === 2) {
                // Right-click: an order for the selected units (classic radar command), never a pan.
                ev.preventDefault();
                if (onMinimapCommand) {
                  const r = ev.currentTarget.getBoundingClientRect();
                  onMinimapCommand(ev.clientX - r.left, ev.clientY - r.top, r.width, ev.shiftKey);
                }
                return;
              }
              if (ev.altKey && onMinimapPing) {
                const r = ev.currentTarget.getBoundingClientRect();
                onMinimapPing(ev.clientX - r.left, ev.clientY - r.top, r.width);
                return;
              }
              // An armed attack-move (G) takes the click as its destination: no camera drag then.
              if (minimapPoint(ev)) return;
              dragging.current = true;
              ev.currentTarget.setPointerCapture(ev.pointerId);
            }}
            onPointerMove={(ev) => {
              if (dragging.current) minimapPoint(ev);
            }}
            onPointerUp={() => {
              const jumped = dragging.current;
              dragging.current = false;
              // Phone drawer: the camera just moved behind it, so get out of the way to show where.
              if (jumped && drawer?.open && hud.minimapOpen) drawer.onClose();
            }}
            onPointerCancel={() => (dragging.current = false)}
          />
        </div>
        {/* Faction legend: the minimap dot color of each player; allies carry a pip (backlog M3.3). */}
        {/* Playtest 13: 'Nations · you/ally/enemy' + Diplomacy + 'Colours: You/Ally/Enemy' ran past the 300 px
            sidebar's edge. The chip names the colour mode, so the heading drops its copy; the row may wrap. */}
        <div className="mt-1.5 flex flex-wrap items-center justify-between gap-y-1 font-mono text-[10px] pointer-coarse:text-xs uppercase tracking-widest text-slate-400">
          {/* Playtest 7: China was red on Home and blue here. The dots are seat (team) colours, picked
              per lobby slot so two seats never share one: say so where they are read. */}
          {/* Playtest 12: the heading said 'team colours' while You/Ally/Enemy colours were on. */}
          <span
            title={
              hud.relationColors
                ? 'Dots show you green, allies blue, enemies red, as on the map.'
                : 'Dots show team colours for this battle (by lobby slot), not the nation colours used on Home and in menus.'
            }
          >
            Nations
            {!onRelationColors && <span className="normal-case tracking-normal text-slate-400"> · {hud.relationColors ? 'you/ally/enemy' : 'team colours'}</span>}
          </span>
          {hud.diplomacy && onDiplomacy && (
            <button
              type="button"
              onClick={onDiplomacy}
              aria-pressed={diplomacyOpen}
              title="Diplomacy: alliances, proposals, leave (B)"
              className={`relative ml-auto mr-1 rounded-sm px-1 py-px ring-1 transition-colors pointer-coarse:min-h-10 pointer-coarse:px-2.5 pointer-coarse:py-2 ${
                diplomacyOpen ? 'bg-sky-500/15 text-sky-200 ring-sky-400/60' : 'text-slate-400 ring-slate-700 hover:text-slate-200'
              }`}
            >
              Diplomacy
              {hud.diplomacy.incoming > 0 && (
                <span className="absolute -right-1.5 -top-1.5 flex h-3.5 min-w-3.5 items-center justify-center rounded-full bg-[#f2b544] px-0.5 text-[10px] font-bold text-black">
                  {hud.diplomacy.incoming}
                </span>
              )}
            </button>
          )}
          {onRelationColors && (
            <button
              type="button"
              onClick={onRelationColors}
              aria-pressed={hud.relationColors}
              title={
                hud.relationColors
                  ? 'Colours: you green, allies blue, enemies red. Click for team colours (C)'
                  : 'Colours: team colours. Click for you green, allies blue, enemies red (C)'
              }
              className={`inline-flex items-center gap-1 rounded-sm px-1 py-px ring-1 transition-colors pointer-coarse:min-h-10 pointer-coarse:px-2.5 pointer-coarse:py-2 ${
                hud.relationColors ? 'bg-sky-500/15 text-sky-200 ring-sky-400/60' : 'text-slate-400 ring-slate-700 hover:text-slate-200'
              }`}
            >
              {hud.relationColors && (
                <span aria-hidden className="inline-flex gap-px">
                  <span className="h-1.5 w-1.5 rounded-full" style={{ background: RELATION_COLORS.self }} />
                  <span className="h-1.5 w-1.5 rounded-full" style={{ background: RELATION_COLORS.ally }} />
                  <span className="h-1.5 w-1.5 rounded-full" style={{ background: RELATION_COLORS.enemy }} />
                </span>
              )}
              <span className="sr-only">Colours: </span>
              {hud.relationColors ? 'You/Ally/Enemy' : 'Team colours'}
            </button>
          )}
        </div>
        {/* Up to four nations get a full-width row each, so name, difficulty and nation stay readable. */}
        {/* Polish loop 68: one row per nation at any count. Two columns above four nations cut every
            name and country off ('Bastion · Recru… Chi…'); an AI shows its call sign here, with the
            level in the title and for screen readers. */}
        <ul className="mt-1 grid grid-cols-1 gap-y-0.5" aria-label="Players">
          {hud.players.map((p) => {
            const tag =
              p.relation === 'self' ? 'you' : p.relation === 'ally' ? 'ally' : p.relation === 'leaving' ? 'leaving alliance' : null;
            const { callSign, level } = splitAiName(p.name);
            return (
              <li
                key={p.id}
                title={`${p.name} — ${p.countryName}${tag ? ` (${tag})` : ''}${p.defeated ? ' (defeated)' : ''}`}
                className={`flex min-w-0 flex-wrap items-center gap-x-1 font-mono text-[10px] leading-tight pointer-coarse:text-xs ${p.defeated ? 'text-slate-400 line-through' : 'text-slate-300'}`}
              >
                <span className="h-2 w-2 shrink-0 rounded-full ring-1 ring-black" style={{ background: p.color }} />
                {p.relation === 'ally' && (
                  <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-sky-300 ring-1 ring-black" aria-label="Ally" role="img" />
                )}
                {p.relation === 'leaving' && (
                  <span
                    className="h-1.5 w-1.5 shrink-0 rounded-full bg-rose-900 ring-1 ring-rose-500"
                    aria-label="Leaving alliance"
                    role="img"
                  />
                )}
                <span className="min-w-0 break-words">
                  {callSign}
                  {level && <span className="sr-only"> · {level}</span>}
                </span>
                {/* The strikethrough is visual only (polish loop 63). */}
                {p.defeated && <span className="sr-only"> (defeated)</span>}
                {/* Which dot is you: in-match colours are team colours, not the menus' nation colours. */}
                {p.relation === 'self' && <span className="shrink-0 uppercase text-slate-100">(you)</span>}
                {p.abandonedInS !== null ? (
                  <span className="shrink-0 tabular-nums text-amber-300" title={`Every commander of ${p.countryName} left: it forfeits in ${p.abandonedInS}s`}>
                    left · {p.abandonedInS}s
                  </span>
                ) : p.leavingInS !== null ? (
                  <span className="shrink-0 tabular-nums text-rose-400">{p.leavingInS}s</span>
                ) : (
                  <span className="min-w-0 break-words text-slate-400">{p.countryName}</span>
                )}
              </li>
            );
          })}
        </ul>
      </div>

      {/* Superweapon (phone drawer and short screens: only once its site is built) */}
      {hud.superweapon.name && (hud.superweapon.built || (!drawer && tall)) && (
        <div className={`border-b border-slate-700/80 px-3 py-2 ${after}`}>
          <div className="flex items-baseline justify-between font-mono text-[10px] pointer-coarse:text-xs uppercase tracking-widest">
            <span className="text-slate-400">{hud.superweapon.name}</span>
            <span className={hud.superweapon.ready ? 'motion-safe:animate-pulse text-rose-300' : 'text-slate-400'}>
              {hud.superweapon.ready ? 'READY' : hud.superweapon.built ? `${swPct}%` : 'Offline'}
            </span>
          </div>
          <div className="mt-1 h-1.5 overflow-hidden rounded-sm bg-slate-800 ring-1 ring-black">
            <div
              className={hud.superweapon.ready ? 'h-full bg-rose-500' : 'h-full bg-sky-500'}
              style={{ width: `${hud.superweapon.built ? swPct : 0}%` }}
            />
          </div>
          {hud.powersHeldBy && <HeldBy text={hud.powersHeldBy} className="mt-1" />}
        </div>
      )}

      {observer && (
        <div className={`flex-1 space-y-2 px-3 py-3 text-[12px] leading-snug text-slate-300 ${drawer ? 'order-1' : ''}`}>
          {/* Playtest 8: once the battle is over there is no rest of it to watch, nor fighting to go to. */}
          <h3 className="font-mono text-[10px] pointer-coarse:text-xs uppercase tracking-[0.25em] text-[#f87171]">{hud.phase === 'finished' ? 'Battle over' : 'Observing'}</h3>
          <p>
            {hud.phase === 'finished'
              ? `Your nation fell before the end. ${drawer ? 'Tap' : 'Click'} the minimap to look over the battlefield.`
              : `Your nation has fallen. Watch the rest of the battle: ${drawer ? 'tap' : 'click'} the minimap to look around.`}
          </p>
          {onWatchFront && hud.phase !== 'finished' && (
            <button
              type="button"
              onClick={onWatchFront}
              className="min-h-[32px] w-full rounded-sm border border-[#2dd4bf]/60 bg-[#2dd4bf]/15 px-2 font-mono text-[10px] pointer-coarse:text-xs font-semibold uppercase tracking-[0.14em] text-[#2dd4bf] hover:bg-[#2dd4bf]/25 pointer-coarse:min-h-10"
            >
              Go to the fighting
            </button>
          )}
        </div>
      )}
      {/* Build lists */}
      {/* A floor of about two tile rows; on very short screens the aside itself scrolls so the
          footer (Sound / Leave / Pause) stays reachable. */}
      <div
        data-build-scroll
        className={`space-y-3 px-2 py-2 ${drawer ? 'order-1 shrink-0' : 'min-h-[8.5rem] flex-1 overflow-y-auto [scrollbar-width:thin]'} ${observer ? 'hidden' : ''}`}
      >
        {/* Polish loop 56: unit groups that have a factory come first. Below all 11 structure tiles, the
            Train tiles and the factory's Idle chip were out of view at 1440x900 while money piled up. */}
        {hud.unitGroups.filter(leads).map(renderGroup)}
        <section>
          <h3 className="mb-1 px-1 font-mono text-[10px] pointer-coarse:text-xs uppercase tracking-[0.25em] text-slate-400">Structures</h3>
          <div className="grid grid-cols-2 gap-1.5">
            {hud.structures.map((s) => (
              <StructureButton
                key={s.id}
                s={s}
                color={hud.playerColor}
                active={hud.placing === s.id}
                suggested={s.id === nextStructureId}
                // Polish loop 41: count structures still going up, like the placing chip and Field orders.
                powerBalance={balance + hud.powerPending}
                onClick={() => onBuildStructure(s.id)}
                onUnavailable={(why) => onUnavailable?.(why)}
              />
            ))}
          </div>
        </section>

        {hud.unitGroups.filter((g) => !leads(g)).map(renderGroup)}
      </div>

      {/* Selection + footer */}
      <div className={`space-y-2 border-t border-slate-700/80 px-3 py-2 ${after}`}>
        {/* Wraps (playtest 7): a truncated line hid the condition behind a long mixed-army label. */}
        <div className="flex min-h-[1.25rem] flex-wrap items-baseline gap-x-2 break-words font-mono text-[11px] leading-snug text-slate-300">
          <span className="min-w-0">{hud.selection.label || <span className="text-slate-400">No selection</span>}</span>
          {hud.selection.rankName && (
            <span
              title={`${hud.selection.kills} kill${hud.selection.kills === 1 ? '' : 's'}`}
              className={`whitespace-nowrap uppercase tracking-widest ${
                hud.selection.rank >= 2 ? 'text-yellow-300' : hud.selection.rank === 1 ? 'text-slate-100' : 'text-slate-400'
              }`}
            >
              {'^'.repeat(hud.selection.rank)}
              {hud.selection.rank > 0 ? ' ' : ''}
              {hud.selection.rankName} · {hud.selection.kills}k
            </span>
          )}
          {hud.selection.condition && (
            <span
              className={`whitespace-nowrap uppercase tracking-widest ${
                hud.selection.condition === 'healthy' || hud.selection.condition === 'building'
                  ? 'text-emerald-400'
                  : hud.selection.condition === 'damaged'
                    ? 'text-amber-300'
                    : 'text-rose-400'
              }`}
            >
              {conditionText(hud.selection)}
            </span>
          )}
        </div>
        {hud.selection.hint && <p className="text-[11px] leading-snug text-sky-300/90">{hud.selection.hint}</p>}
        {hud.selection.lockedUnits > 0 && hud.selection.lockedHeldBy && (
          <p className="flex items-center gap-1 text-[11px] leading-snug text-slate-400">
            <LockGlyph className="h-3 w-3 shrink-0 text-amber-300/80" />
            <span>
              {hud.selection.lockedUnits === 1 ? 'Selected for info only' : `${hud.selection.lockedUnits} units for info only`} · {hud.selection.lockedHeldBy}
            </span>
          </p>
        )}
        {!hud.selection.canUnload && hud.selection.unloadHeldBy && <DisabledAction label="Unload" heldBy={hud.selection.unloadHeldBy} />}
        {!hud.selection.canDeploy && hud.selection.deployHeldBy && <DisabledAction label="Deploy MCV" heldBy={hud.selection.deployHeldBy} />}
        {onStop && hud.selection.ownUnits > 0 && (
          <button
            type="button"
            onClick={onStop}
            className="w-full rounded border border-slate-500/70 bg-slate-500/15 py-1.5 pointer-coarse:min-h-10 font-mono text-xs uppercase tracking-widest text-slate-200 hover:bg-slate-500/25"
            title="Selected units stop and hold position (X)"
          >
            Stop
          </button>
        )}
        {hud.selection.canUnload && (
          <button
            type="button"
            onClick={onUnload}
            className="w-full rounded border border-sky-400/60 bg-sky-500/15 py-1.5 pointer-coarse:min-h-10 font-mono text-xs uppercase tracking-widest text-sky-200 hover:bg-sky-500/25"
            title="Unload passengers onto the shore within 2 tiles (U)"
          >
            Unload
          </button>
        )}
        {hud.selection.canDeploy && (
          <button
            type="button"
            onClick={onDeploy}
            className="w-full rounded border border-amber-400/60 bg-amber-500/15 py-1.5 pointer-coarse:min-h-10 font-mono text-xs uppercase tracking-widest text-amber-200 hover:bg-amber-500/25"
            title="Deploy the selected MCV into a Construction Yard (F)"
          >
            Deploy MCV
          </button>
        )}
        {/* Speed and Pause get a row of their own (polish loop 32): beside Sound, Chat and Leave in the
            276px sidebar the speed group was squeezed until 1.5x and 2x were clipped away. */}
        {onSetSpeed && hud.canPause && (
          <div className="flex items-center gap-1">
            <div role="group" aria-label="Game speed ([ slower, ] faster)" className="grid flex-1 grid-cols-4 overflow-hidden rounded border border-slate-600">
              {SPEEDS_PCT.map((pct) => (
                <button
                  key={pct}
                  type="button"
                  onClick={() => onSetSpeed(pct)}
                  aria-pressed={hud.speedPct === pct}
                  title={`Game speed ${pct}% ([ / ])`}
                  className={`min-h-[32px] px-1 py-0.5 font-mono text-[10px] pointer-coarse:text-xs whitespace-nowrap sm:min-h-0 pointer-coarse:min-h-10 ${
                    hud.speedPct === pct ? 'bg-sky-500/25 text-sky-100' : 'text-slate-400 hover:bg-slate-700/60'
                  }`}
                >
                  {pct / 100}x
                </button>
              ))}
            </div>
            {onTogglePause && (
              <button
                type="button"
                onClick={onTogglePause}
                aria-pressed={hud.paused}
                title={hud.paused ? 'Resume the skirmish (P)' : 'Pause the skirmish (P)'}
                className={`min-h-[32px] shrink-0 rounded border px-2.5 py-0.5 font-mono text-[10px] pointer-coarse:text-xs uppercase sm:min-h-0 pointer-coarse:min-h-10 pointer-coarse:min-w-10 ${
                  hud.paused ? 'border-amber-400 bg-amber-500/25 text-amber-100 hover:bg-amber-500/35' : 'border-slate-600 text-slate-300 hover:bg-slate-700/60'
                }`}
              >
                {hud.paused ? 'Resume' : 'Pause'}
              </button>
            )}
          </div>
        )}
        <div className="flex items-center justify-between">
          <AudioSettingsButton variant="hud" placement="above-start" />
          {onChat && (
            <button
              type="button"
              onClick={onChat}
              title="Chat (Enter)"
              className="ml-2 min-h-[32px] rounded border border-slate-600 px-2.5 py-0.5 font-mono text-[10px] pointer-coarse:text-xs uppercase text-slate-300 hover:bg-slate-700/60 sm:min-h-0 pointer-coarse:min-h-10 pointer-coarse:min-w-10"
            >
              Chat
            </button>
          )}
          {onTogglePause && hud.canPause && !onSetSpeed && (
            <button
              type="button"
              onClick={onTogglePause}
              aria-pressed={hud.paused}
              title={hud.paused ? 'Resume the skirmish (P)' : 'Pause the skirmish (P)'}
              className={`ml-auto mr-2 min-h-[32px] shrink-0 rounded border px-2.5 py-0.5 font-mono text-[10px] pointer-coarse:text-xs uppercase sm:min-h-0 pointer-coarse:min-h-10 pointer-coarse:min-w-10 ${
                hud.paused ? 'border-amber-400 bg-amber-500/25 text-amber-100 hover:bg-amber-500/35' : 'border-slate-600 text-slate-300 hover:bg-slate-700/60'
              }`}
            >
              {hud.paused ? 'Resume' : 'Pause'}
            </button>
          )}
          <LeaveButton onLeave={onLeave} label={leaveLabel} />
        </div>
      </div>
    </aside>
  );
}

/**
 * Leave. In a running match the page opens its Leave dialog (polish loop 49: one confirm for the
 * sidebar and browser Back; it pauses a skirmish and says when leaving counts as a loss).
 */
function LeaveButton({ onLeave, label }: { onLeave: () => void; label: string }) {
  return (
    <button
      type="button"
      onClick={onLeave}
      aria-label={label}
      title={label}
      className="min-h-[32px] shrink-0 whitespace-nowrap rounded border border-rose-500/40 px-2.5 py-0.5 font-mono text-[10px] pointer-coarse:text-xs uppercase text-rose-300 hover:bg-rose-500/15 sm:min-h-0 pointer-coarse:min-h-10 pointer-coarse:min-w-10"
    >
      Leave
    </button>
  );
}

/** A selection action the local seat may not take: visible, dimmed, with who holds it. */
function DisabledAction({ label, heldBy }: { label: string; heldBy: string }) {
  return (
    <button
      type="button"
      disabled
      title={`${label}: ${heldBy}`}
      className="flex w-full cursor-not-allowed flex-col items-center rounded border border-slate-700 bg-slate-900/60 py-1 font-mono text-xs uppercase tracking-widest text-slate-500 opacity-70"
    >
      <span>{label}</span>
      <HeldBy text={heldBy} />
    </button>
  );
}

function ToolButton(props: {
  active: boolean;
  tone: 'emerald' | 'amber';
  label: string;
  title: string;
  /** Another seat holds this tool: dimmed, disabled, "Held by ..." in the tooltip. */
  heldBy?: string | null;
  icon: React.ReactNode;
  onClick: () => void;
}) {
  if (props.heldBy) {
    return (
      <button
        type="button"
        disabled
        title={`${props.label}: ${props.heldBy}`}
        aria-label={`${props.label} (${props.heldBy})`}
        className="flex cursor-not-allowed items-center justify-center gap-1.5 rounded border border-slate-800 bg-slate-900/60 py-1 pointer-coarse:min-h-10 font-mono text-[11px] uppercase tracking-widest text-slate-500 opacity-60"
      >
        <LockGlyph className="h-3.5 w-3.5 text-amber-300/80" />
        {props.label}
      </button>
    );
  }
  const on =
    props.tone === 'emerald'
      ? 'border-emerald-400 bg-emerald-500/25 text-emerald-200 shadow-[0_0_8px_rgba(52,211,153,0.35)]'
      : 'border-amber-400 bg-amber-500/25 text-amber-200 shadow-[0_0_8px_rgba(251,191,36,0.35)]';
  return (
    <button
      type="button"
      onClick={props.onClick}
      title={props.title}
      aria-pressed={props.active}
      className={`flex items-center justify-center gap-1.5 rounded border py-1 pointer-coarse:min-h-10 font-mono text-[11px] uppercase tracking-widest transition-colors ${
        props.active ? on : 'border-slate-600 bg-slate-800/60 text-slate-300 hover:bg-slate-700/70'
      }`}
    >
      {props.icon}
      {props.label}
    </button>
  );
}

function ProgressFill({ frac, tone }: { frac: number; tone: 'amber' | 'sky' }) {
  return (
    <div
      className={`pointer-events-none absolute inset-x-0 bottom-0 ${tone === 'amber' ? 'bg-amber-400/25' : 'bg-sky-400/25'}`}
      style={{ height: `${Math.round(Math.max(0, Math.min(1, frac)) * 100)}%` }}
    />
  );
}

/** Build-tile thumbnail behind the label text. */
const THUMB_CLASS = 'pointer-events-none absolute right-0.5 top-0.5 h-11 w-16 object-contain object-right-top drop-shadow-[0_1px_2px_rgba(0,0,0,0.8)]';
/**
 * A locked tile's thumbnail (polish loop 27): small and pinned to the top corner, so the two-line
 * lock reason below it is not drawn over the greyed sprite.
 */
/** A build tile's initials, drawn only when its sprite is missing (SpriteImg fallback). */
const INITIALS_FALLBACK_CLASS =
  'pointer-events-none absolute left-1.5 top-1.5 font-mono text-lg font-bold leading-none text-slate-300 [text-shadow:0_1px_2px_#000]';
const THUMB_SMALL_CLASS = 'pointer-events-none absolute right-0.5 top-0.5 h-5 w-9 object-contain object-right-top drop-shadow-[0_1px_2px_rgba(0,0,0,0.8)]';
/** A long-named tile's thumbnail: shorter, so the name (which reaches under the art) is not drawn over it (playtest 12: 'Missile Emplacement'). */
const THUMB_LONG_NAME_CLASS = 'pointer-events-none absolute right-0.5 top-0.5 h-7 w-12 object-contain object-right-top drop-shadow-[0_1px_2px_rgba(0,0,0,0.8)]';
/** Names longer than this reach under a full-size thumbnail on a 390 px phone drawer's tile. */
const THUMB_NAME_MAX = 12;
function thumbClass(name: string, reasonShown: boolean): string {
  return reasonShown ? THUMB_SMALL_CLASS : name.length > THUMB_NAME_MAX ? THUMB_LONG_NAME_CLASS : THUMB_CLASS;
}

/**
 * Polish loop 69: every build tile has one fixed height whatever it shows (queued count, % chip,
 * locked reason, held-by line). A tile that grew or shrank by a line moved every row below it
 * between seeing a card and tapping it (phone drawer: a tap on Artillery landed on Harvester).
 * Budget: padding 12 + top row 16/20 + two name lines 27.5 + two status lines 25/30.
 */
export const TILE_HEIGHT_CLASS = 'h-[5.25rem] pointer-coarse:h-[5.75rem]';
/** The top row (queued count, % chip, DEF badge, a locked tile's dimmed price): always this tall. */
export const TILE_TOP_ROW_CLASS = 'relative flex h-4 pointer-coarse:h-5 shrink-0 items-start justify-between gap-1';
/** The price / lock reason / held-by line: a fixed two-line slot, bottom-aligned. */
export const TILE_STATUS_SLOT_CLASS = 'flex h-[2lh] flex-col justify-end overflow-hidden font-mono text-[10px] pointer-coarse:text-xs leading-tight';

/** Why a build tile is locked, short enough for the tile ("Requires Power Plant"); null when usable. */
function lockText(heldBy: string | null | undefined, reason: string | null | undefined): string | null {
  return heldBy ?? reason ?? null;
}

export function StructureButton({
  s,
  active,
  suggested = false,
  color,
  powerBalance,
  onClick,
  onUnavailable,
}: {
  s: HudStructureButton;
  active: boolean;
  /** The Field orders' next step: a pulsing teal ring while the tile is usable. */
  suggested?: boolean;
  color: string;
  /** Current power produced minus consumed (to warn before a build tips the base into low power). */
  powerBalance: number;
  onClick: () => void;
  onUnavailable: (reason: string) => void;
}) {
  // A consumer that would push the balance below zero: radar offline, production and charge at half speed.
  const tipsLow = s.power < 0 && powerBalance + s.power < 0;
  // Touch wording on phones and tablets (playtest 8: 'Click, then place on the map' on a phone).
  const coarse = useMedia('(pointer: coarse)');
  const title = [
    `${s.name} — $${s.cost}`,
    s.description,
    ...(s.defence ? [s.defence] : []),
    `Footprint ${s.footprint}, power ${s.power > 0 ? '+' : ''}${s.power}`,
    ...(tipsLow ? ['Warning: building this causes LOW POWER (radar offline, production and defences at half speed). Build a Power Plant first.'] : []),
    s.heldBy ?? (s.reason ? `Unavailable: ${s.reason}` : active
          ? coarse
            ? 'Tap again to cancel placement'
            : 'Click again to cancel placement'
          : coarse
            ? 'Tap, then tap the map'
            : 'Click, then place on the map'),
  ].join('\n');
  const usable = s.available && s.permitted;
  const locked = !usable && !active;
  const why = lockText(s.heldBy, s.reason);
  // The next Field Orders step: a steady teal ring, glow and tint. Not animate-pulse, which faded the
  // whole tile and caught it looking like a locked one half the time (playtest 5).
  const ring = suggested && usable && !active ? ' ring-2 ring-[#2dd4bf] shadow-[0_0_14px_rgba(45,212,191,0.55)]' : '';
  // Polish loop 56: the factories' unit tiles now sit above the structures, so the Field orders' next
  // tile is scrolled into the build list's view when it lights up (the list only, never the page).
  const ref = useRef<HTMLButtonElement>(null);
  const ringOn = ring !== '';
  useEffect(() => {
    const el = ref.current;
    const box = el?.closest<HTMLElement>('[data-build-scroll]');
    if (!ringOn || !el || !box) return;
    const r = el.getBoundingClientRect();
    const b = box.getBoundingClientRect();
    if (r.top < b.top) box.scrollTop += r.top - b.top - 4;
    else if (r.bottom > b.bottom) box.scrollTop += r.bottom - b.bottom + 4;
  }, [ringOn]);
  const reasonShown = !s.heldBy && locked && !!s.reason && s.reason !== 'Insufficient funds';
  return (
    <button
      ref={ref}
      type="button"
      // Not `disabled`: a locked tile still answers a click / tap with the reason (no hover on touch).
      onClick={locked ? () => onUnavailable(why ?? 'Unavailable') : onClick}
      aria-disabled={locked || undefined}
      title={title}
      data-build-tile=""
      className={`group relative flex ${TILE_HEIGHT_CLASS} flex-col justify-between overflow-hidden rounded-sm border p-1.5 text-left transition-colors ${
        active
          ? 'border-amber-300 bg-amber-500/20'
          : usable && ring
            ? 'border-[#2dd4bf] bg-[#0f3a3a] hover:bg-[#145050]'
            : usable
            ? 'border-slate-600 bg-slate-800/80 hover:border-slate-400 hover:bg-slate-700/80'
            : // Polish loop 36: grey only the picture. A filter on the tile greyed its red reason and red
              // 'Insufficient funds' price too, so a tile short of money looked like one locked by tech.
              'cursor-not-allowed border-slate-800 bg-slate-900/60'
      }${ring}`}
    >
      {s.constructing !== null && <ProgressFill frac={s.constructing} tone="amber" />}
      {/* The initials are only a no-art fallback (polish loop 31: they shouted over the real sprite). */}
      <SpriteImg
        // cards/: tile-only art for structures drawn in canvas in the world (the base defences,
        // playtest 7: their tiles showed 'GT' / 'ME' initials beside illustrated ones).
        keys={[`structures/${s.id}`, `cards/${s.id}`]}
        color={color}
        className={`${thumbClass(s.name, reasonShown)}${locked ? ' opacity-50 grayscale' : ''}`}
        fallback={reasonShown ? null : <span className={INITIALS_FALLBACK_CLASS}>{initials(s.name)}</span>}
      />
      <div className={TILE_TOP_ROW_CLASS}>
        {/* A locked tile's two-line reason replaces its price line: the price moves up here, dimmed. */}
        {/* Playtest 12: the DEF badge sat top-right over the art; it goes on the left, after a locked tile's price. */}
        <span className="flex items-center gap-1">
          {reasonShown && <span className="font-mono text-[10px] pointer-coarse:text-xs leading-none text-slate-400">${s.cost}</span>}
          {s.defence && s.constructingCount === 0 && (
            // Base defence: fires on its own (the range is in the tooltip).
            <span className="rounded-sm border border-amber-300/40 bg-black/50 px-1 font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-amber-200/90">
              Def
            </span>
          )}
        </span>
        {s.constructingCount > 0 && (
          <span className="rounded bg-amber-500/80 px-1 font-mono text-[10px] pointer-coarse:text-xs font-bold text-black">
            {Math.floor((s.constructing ?? 0) * 100)}%
          </span>
        )}
      </div>
      <div className="relative">
        {/* Wraps (playtest 10): a 390 px drawer cut long names to 'Mobile Construction Ve…'. */}
        <div className={`line-clamp-2 break-words text-[11px] leading-tight ${locked ? 'text-slate-400' : 'text-slate-200'}`}>{s.name}</div>
        <div className={TILE_STATUS_SLOT_CLASS}>
        {s.heldBy ? (
          <HeldBy text={s.heldBy} />
        ) : reasonShown && s.reason ? (
          <TileReason reason={s.reason} />
        ) : (
          <div className="flex items-baseline gap-1 font-mono text-[10px] pointer-coarse:text-xs">
            <span className={locked ? 'text-rose-300/90' : 'text-amber-300/90'}>${s.cost}</span>
            {s.power !== 0 && (
              // Power figure on the card: green for producers, bold red when it would tip the base into low power.
              <span className={s.power > 0 ? 'text-emerald-300/90' : tipsLow ? 'font-bold text-rose-300' : 'text-slate-400'}>
                {s.power > 0 ? '+' : '−'}
                {Math.abs(s.power)} pwr
              </span>
            )}
          </div>
        )}
        </div>
      </div>
    </button>
  );
}

export function UnitButton({
  u,
  color,
  onClick,
  onCancel,
  onUnavailable,
  onToggleRepeat,
}: {
  u: HudUnitButton;
  color: string;
  onClick: (count: number) => void;
  onCancel: () => void;
  onUnavailable: (reason: string) => void;
  onToggleRepeat?: () => void;
}) {
  // Allow queuing while short of funds (the item waits), but not without a producer / prerequisites.
  // Another seat's duty (role gating): dimmed with "Held by ...".
  const canQueue = u.permitted && (u.available || (u.reason === 'Insufficient funds' && u.producerId !== null));
  const reasonShown = !u.heldBy && !canQueue && !!u.reason && u.reason !== 'Insufficient funds';
  // Polish loop 36: short of funds shows before the click (a rose price, as on structure tiles); the
  // unit still queues and waits for the money.
  const short = u.reason === 'Insufficient funds' && !u.heldBy;
  const coarse = useMedia('(pointer: coarse)');
  const mac = useIsMac();
  // Polish loop 53: Android Chrome fires contextmenu on a touch long-press; only a mouse right-click
  // cancels (touch has the − button). Safari's contextmenu is no PointerEvent, so the last
  // pointerdown's type decides.
  const lastPointer = useRef<string>('mouse');
  const title = [
    `${u.name} — $${u.cost}${u.exclusive ? ' (exclusive)' : ''}`,
    u.description,
    u.matchup ?? '',
    u.heldBy ??
      (u.reason
        ? `Unavailable: ${u.reason}`
        : buildTileGestureHint(coarse, mac)),
    u.repeat ? (u.repeatSavingFor ? `Repeat paused: saving for ${u.repeatSavingFor}` : 'Repeat on: keeps training while you have the money') : '',
    u.waitingForFunds ? 'Waiting for funds' : '',
    short && canQueue && !u.waitingForFunds ? 'Not enough funds yet: it will wait in the queue' : '',
  ]
    .filter(Boolean)
    .join('\n');
  return (
    <div className="relative">
      <button
        type="button"
        onClick={
          canQueue
            ? (e) => {
                // Ctrl / Cmd + click toggles repeat (polish loop 56).
                if ((e.ctrlKey || e.metaKey) && onToggleRepeat) onToggleRepeat();
                else onClick(e.shiftKey ? 5 : 1);
              }
            : () => onUnavailable(lockText(u.heldBy, u.reason) ?? 'Unavailable')
        }
        onPointerDown={(e) => {
          lastPointer.current = e.pointerType;
        }}
        onContextMenu={(e) => {
          // Right-click dequeues one (as in C&C).
          e.preventDefault();
          const native = e.nativeEvent as globalThis.PointerEvent;
          // macOS Ctrl + click is a secondary click (contextmenu, no click) with button 0: the repeat
          // gesture, never a cancel (polish loop 57). A real right-click has button 2.
          if (native.ctrlKey && native.button === 0) {
            if (onToggleRepeat && canQueue) onToggleRepeat();
            return;
          }
          const type = typeof native.pointerType === 'string' && native.pointerType ? native.pointerType : lastPointer.current;
          if (type === 'mouse' && u.cancellable > 0) onCancel();
        }}
        data-sfx="none"
        aria-disabled={!canQueue || undefined}
        title={title}
        data-build-tile=""
        className={`relative flex ${TILE_HEIGHT_CLASS} w-full flex-col justify-between overflow-hidden rounded-sm border p-1.5 text-left transition-colors ${
          canQueue
            ? 'border-slate-600 bg-slate-800/80 hover:border-slate-400 hover:bg-slate-700/80'
            : 'cursor-not-allowed border-slate-800 bg-slate-900/60'
        } ${u.exclusive ? 'ring-1 ring-inset ring-amber-400/40' : ''}`}
      >
        {u.progress !== null && <ProgressFill frac={u.progress} tone="sky" />}
        <SpriteImg
          keys={unitThumbKeys(u.id)}
          color={color}
          className={`${thumbClass(u.name, reasonShown)}${canQueue ? '' : ' opacity-50 grayscale'}`}
          fallback={reasonShown ? null : <span className={INITIALS_FALLBACK_CLASS}>{initials(u.name)}</span>}
        />
        <div className={TILE_TOP_ROW_CLASS}>
          {reasonShown ? <span className="font-mono text-[10px] pointer-coarse:text-xs leading-none text-slate-400">${u.cost}</span> : <span />}
          <span className="flex gap-1">
            {u.exclusive && <span className="font-mono text-[10px] pointer-coarse:text-xs text-amber-300">★</span>}
            {u.queued > 0 && (
              <span
                className={`rounded px-1 font-mono text-[10px] pointer-coarse:text-xs font-bold text-black ${u.waitingForFunds ? 'bg-rose-400' : 'bg-sky-400'}`}
              >
                {u.queued}
              </span>
            )}
          </span>
        </div>
        {/* Touch: the − badge's room is always kept, so a name does not rewrap (and the row resize) as a queue empties. */}
        <div className={`relative ${u.cancellable > 0 || coarse ? 'pr-6' : ''}`}>
          <div className={`line-clamp-2 break-words text-[11px] leading-tight ${canQueue ? 'text-slate-200' : 'text-slate-400'}`}>{u.name}</div>
          <div className={TILE_STATUS_SLOT_CLASS}>
          {u.heldBy ? (
            <HeldBy text={u.heldBy} />
          ) : reasonShown && u.reason ? (
            <TileReason reason={u.reason} />
          ) : (
            <div className={`truncate font-mono text-[10px] pointer-coarse:text-xs ${short ? 'text-rose-300' : 'text-amber-300/90'}`}>
              ${u.cost}
              {short && canQueue && <span className="font-sans text-[10px] pointer-coarse:text-xs text-rose-300/80"> · waits for funds</span>}
            </div>
          )}
          </div>
        </div>
      </button>
      {/* Touch (polish loop 57): the corner badge took a quarter of a phone tile, so a plain tap there
          started endless production. It shows once something is queued, with a smaller hit area. */}
      {onToggleRepeat && (canQueue || u.repeat) && (!coarse || u.queued > 0 || u.repeat) && (
        <button
          type="button"
          onClick={onToggleRepeat}
          data-sfx="none"
          aria-pressed={u.repeat}
          aria-label={u.repeat && u.repeatSavingFor ? `Repeat ${u.name} (paused: saving for ${u.repeatSavingFor})` : `Repeat ${u.name}`}
          title={
            u.repeat
              ? u.repeatSavingFor
                ? `Repeat paused: saving for ${u.repeatSavingFor}. Click to stop repeating ${u.name}.`
                : `Repeat on: ${u.name} keeps training. Click to stop.`
              : `Repeat: keep training ${u.name} while you have the money`
          }
          // Top-left corner, like the − badge: a 40 px touch hit area (playtest 12: 32 px was missed and
          // queued another unit), a small round badge drawn.
          className="group absolute left-0 top-0 flex h-7 w-7 pointer-coarse:h-10 pointer-coarse:w-10 items-start justify-start bg-transparent p-0.5"
        >
          <span
            aria-hidden
            className={`flex h-5 w-5 items-center justify-center rounded-full border font-mono text-xs leading-none ${
              u.repeat && u.repeatSavingFor
                ? 'border-amber-300 bg-amber-500/80 text-black'
                : u.repeat
                ? 'border-emerald-300 bg-emerald-500/80 text-black'
                : 'border-slate-500/70 bg-black/50 text-slate-300 opacity-70 group-hover:opacity-100'
            }`}
          >
            {'↻'}
          </span>
          {/* Polish loop 58: repeat holds back money for the next building; say so on the badge. */}
          {u.repeat && u.repeatSavingFor && (
            <span aria-hidden className="absolute left-5 top-0.5 whitespace-nowrap rounded-sm bg-amber-500/90 px-1 font-mono text-[10px] font-semibold uppercase leading-4 text-black">
              Saving
            </span>
          )}
        </button>
      )}
      {u.cancellable > 0 && (
        <button
          type="button"
          onClick={onCancel}
          data-sfx="none"
          aria-label={`Cancel one ${u.name}`}
          title={`Cancel one ${u.name}`}
          // Touch keeps a 40 px hit area, but only a small round badge is drawn in its corner so the
          // unit picture stays visible (playtest 6: an opaque 40 px box covered half the tile).
          className="group absolute bottom-0 right-0 flex h-7 w-7 pointer-coarse:h-10 pointer-coarse:w-10 items-end justify-end bg-transparent p-0.5"
        >
          <span
            aria-hidden
            className="flex h-5 w-5 items-center justify-center rounded-full border border-slate-400/80 bg-black/60 font-mono text-xs leading-none text-slate-100 group-hover:border-rose-400 group-hover:text-rose-200"
          >
            {'−'}
          </span>
        </button>
      )}
    </div>
  );
}

/**
 * Funds with a change chip (polish loop 44): income shows a green '+$N' and a short pulse, spending a
 * red '-$N', so a payout is visible with sound off. Changes of one sign within the chip's life add up.
 */
function FundsFigure({ credits, quiet }: { credits: number; quiet: boolean }) {
  const [track, setTrack] = useState<FundsTrack>({ prev: credits, quiet, chip: null });
  const next = trackFunds(track, credits, quiet);
  if (next !== track) setTrack(next);
  const chip = next.chip;
  useEffect(() => {
    if (!chip) return;
    const t = setTimeout(() => setTrack((s) => (s.chip === chip ? { ...s, chip: null } : s)), 1400);
    return () => clearTimeout(t);
  }, [chip]);
  const gain = !!chip && chip.delta > 0;
  return (
    <span className="flex items-baseline gap-2">
      {chip && (
        <span
          key={chip.n}
          aria-hidden
          className={`funds-chip rounded-sm px-1 font-mono text-xs font-semibold tabular-nums ${gain ? 'bg-emerald-500/15 text-emerald-300' : 'bg-rose-500/15 text-rose-300'}`}
        >
          {gain ? '+' : '−'}${Math.abs(chip.delta).toLocaleString('en-US')}
        </span>
      )}
      <span
        key={gain ? `g${chip!.n}` : 'funds'}
        className={`font-mono text-2xl font-bold tabular-nums text-amber-300 drop-shadow-[0_0_6px_rgba(251,191,36,0.35)] ${gain ? 'funds-pop' : ''}`}
      >
        ${credits.toLocaleString('en-US')}
      </span>
    </span>
  );
}
