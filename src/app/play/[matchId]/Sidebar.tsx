'use client';

import { useEffect, useRef, useState, type PointerEvent, type RefObject } from 'react';
import type { EntityId } from '@/shared/types';
import { initials } from './game/colors';
import type { HudSnapshot, HudStructureButton, HudUnitButton } from './game/controller';
import { unitThumbKeys } from './game/sprites';
import { useSpriteUrl } from './game/useSpriteUrl';
import AudioSettingsButton from '@/app/audio/AudioSettingsButton';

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
  onMinimapPoint: (x: number, y: number, cssWidth: number) => void;
  onBuildStructure: (structureTypeId: string) => void;
  onBuildUnit: (unitTypeId: string, producerId: EntityId | null) => void;
  onDeploy: () => void;
  onUnload: () => void;
  onHome: () => void;
  onLeave: () => void;
  /** Accessible name of the Leave button (e.g. 'Leave match'). */
  leaveLabel?: string;
  /** Require a second click within a few seconds before leaving (a running match). */
  confirmLeave?: boolean;
  /** What leaving does, shown in the tooltip and the confirm state. */
  leaveConsequence?: string;
  /** Toggle the repair / sell tool (clicking the active tool turns it off). */
  onToolMode: (mode: 'repair' | 'sell') => void;
  /** Phones: the sidebar is a drawer over the battlefield. `drawer` is null on wider screens. */
  drawer?: { open: boolean; onClose: () => void } | null;
}

/** Classic right-hand command sidebar. Pure presentation of the throttled HudSnapshot. */
export default function Sidebar({
  hud,
  minimapRef,
  onMinimapPoint,
  onBuildStructure,
  onBuildUnit,
  onDeploy,
  onUnload,
  onHome,
  onLeave,
  leaveLabel = 'Leave match',
  confirmLeave = false,
  leaveConsequence,
  onToolMode,
  drawer = null,
}: SidebarProps) {
  const dragging = useRef(false);

  const powerMax = Math.max(hud.powerProduced, hud.powerConsumed, 1);
  const producedPct = (hud.powerProduced / powerMax) * 100;
  const consumedPct = (hud.powerConsumed / powerMax) * 100;
  const balance = hud.powerProduced - hud.powerConsumed;
  const swPct = hud.superweapon.total > 0 ? Math.floor((hud.superweapon.charge / hud.superweapon.total) * 100) : 0;

  const minimapPoint = (ev: PointerEvent<HTMLCanvasElement>) => {
    const r = ev.currentTarget.getBoundingClientRect();
    onMinimapPoint(ev.clientX - r.left, ev.clientY - r.top, r.width);
  };

  return (
    <aside
      id="command-sidebar"
      aria-label="Command sidebar"
      inert={drawer !== null && !drawer.open}
      className={`flex w-[300px] shrink-0 flex-col border-l-2 ${
        drawer ? `fixed inset-y-0 right-0 z-30 max-w-[88vw] transition-transform duration-200 motion-reduce:transition-none ${drawer.open ? 'translate-x-0' : 'translate-x-full'}` : ''
      } border-slate-700 bg-gradient-to-b from-slate-900 via-[#0d1218] to-slate-950 shadow-[inset_2px_0_0_rgba(255,255,255,0.04)]`}
    >
      {drawer && (
        <button
          type="button"
          onClick={drawer.onClose}
          className="flex min-h-[44px] items-center justify-between border-b border-slate-700/80 bg-black/40 px-3 font-mono text-[11px] uppercase tracking-[0.18em] text-slate-300 hover:text-white"
        >
          <span>Back to battlefield</span>
          <span aria-hidden="true">→</span>
        </button>
      )}
      {/* Tool strip: repair wrench + sell */}
      <div className="grid grid-cols-2 gap-1 border-b border-slate-700/80 bg-black/30 p-1.5" role="toolbar" aria-label="Structure tools">
        <ToolButton
          active={hud.cursorMode === 'repair'}
          tone="emerald"
          label="Repair"
          title="Repair mode: click your damaged structures to start/stop repairs (costs credits). Right-click or Esc to exit."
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
          title="Sell mode: click your structures to sell them (50% refund scaled by health; cancels foundations for a full refund). Right-click or Esc to exit."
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

      {/* Header: commander + country */}
      <div className="flex items-center gap-2 border-b border-slate-700/80 px-3 py-2">
        <span className="h-3 w-3 rounded-sm ring-1 ring-black" style={{ background: hud.playerColor }} />
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm font-semibold text-slate-100">{hud.playerName}</div>
          <div className="truncate font-mono text-[10px] uppercase tracking-widest" style={{ color: hud.countryColor }}>
            {hud.countryName}
            {hud.passiveName && <span className="text-slate-500"> · {hud.passiveName}</span>}
          </div>
        </div>
        <button
          type="button"
          onClick={onHome}
          title="Centre on base (H)"
          className="min-h-[32px] rounded border border-slate-600 px-2.5 py-0.5 font-mono text-[10px] uppercase text-slate-300 hover:bg-slate-800 sm:min-h-0"
        >
          Base
        </button>
      </div>

      {/* Funds + power */}
      <div className="space-y-2 border-b border-slate-700/80 px-3 py-2">
        <div className="flex items-baseline justify-between">
          <span className="flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-widest text-slate-500">
            <SpriteImg keys="icons/credits" className="h-5 w-6 object-contain" />
            Funds
          </span>
          <span className="font-mono text-2xl font-bold tabular-nums text-amber-300 drop-shadow-[0_0_6px_rgba(251,191,36,0.35)]">
            ${hud.credits.toLocaleString('en-US')}
          </span>
        </div>
        <div>
          <div className="flex items-baseline justify-between font-mono text-[10px] uppercase tracking-widest">
            <span className="flex items-center gap-1.5 text-slate-500">
              <SpriteImg keys="icons/power" className="h-4 w-5 object-contain" />
              Power
            </span>
            <span className={hud.lowPower ? 'animate-pulse text-rose-400' : 'text-emerald-300'}>
              {hud.powerProduced} / {hud.powerConsumed} ({balance >= 0 ? '+' : ''}
              {balance}){hud.lowPower ? ' LOW' : ''}
            </span>
          </div>
          <div
            className="relative mt-1 h-2.5 overflow-hidden rounded-sm bg-slate-800 ring-1 ring-black"
            title={`Produced ${hud.powerProduced}, consumed ${hud.powerConsumed}${hud.lowPower ? ' — low power: production and construction at half speed, radar offline' : ''}`}
          >
            <div
              className={`absolute inset-y-0 left-0 ${hud.lowPower ? 'bg-rose-500' : 'bg-emerald-500'}`}
              style={{ width: `${producedPct}%` }}
            />
            <div className="absolute inset-y-0 w-0.5 bg-white/90" style={{ left: `calc(${consumedPct}% - 1px)` }} />
          </div>
        </div>
      </div>

      {/* Minimap */}
      <div className="border-b border-slate-700/80 p-2">
        <div className="relative rounded-sm bg-black p-1 ring-1 ring-slate-700">
          {hud.radar !== 'online' && (
            <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-0.5 text-center font-mono uppercase">
              <span className={`text-xs tracking-widest ${hud.radar === 'low_power' ? 'animate-pulse text-rose-400' : 'text-slate-500'}`}>
                Radar offline
              </span>
              <span className="text-[10px] text-slate-500">
                {hud.radar === 'low_power' ? 'Low power — build Power Plants' : 'Build a Radar Dome'}
              </span>
            </div>
          )}
          <canvas
            ref={minimapRef}
            className={`block w-full ${hud.radar === 'online' ? 'cursor-pointer' : 'cursor-not-allowed'}`}
            style={{ aspectRatio: '2 / 1' }}
            aria-label="Minimap"
            onPointerDown={(ev) => {
              dragging.current = true;
              ev.currentTarget.setPointerCapture(ev.pointerId);
              minimapPoint(ev);
            }}
            onPointerMove={(ev) => {
              if (dragging.current) minimapPoint(ev);
            }}
            onPointerUp={() => (dragging.current = false)}
            onPointerCancel={() => (dragging.current = false)}
          />
        </div>
        {/* Faction legend: the minimap dot color of each player. */}
        <ul className="mt-1.5 grid grid-cols-2 gap-x-2 gap-y-0.5" aria-label="Players">
          {hud.players.map((p) => (
            <li
              key={p.id}
              title={`${p.name} — ${p.countryName}${p.defeated ? ' (defeated)' : ''}`}
              className={`flex min-w-0 items-center gap-1 font-mono text-[10px] ${p.defeated ? 'text-slate-600 line-through' : 'text-slate-300'}`}
            >
              <span className="h-2 w-2 shrink-0 rounded-full ring-1 ring-black" style={{ background: p.color }} />
              <span className="truncate">{p.name}</span>
              <span className="truncate text-slate-500">{p.countryName}</span>
            </li>
          ))}
        </ul>
      </div>

      {/* Superweapon */}
      {hud.superweapon.name && (
        <div className="border-b border-slate-700/80 px-3 py-2">
          <div className="flex items-baseline justify-between font-mono text-[10px] uppercase tracking-widest">
            <span className="text-slate-400">{hud.superweapon.name}</span>
            <span className={hud.superweapon.ready ? 'animate-pulse text-rose-300' : 'text-slate-400'}>
              {hud.superweapon.ready ? 'READY' : hud.superweapon.built ? `${swPct}%` : 'Offline'}
            </span>
          </div>
          <div className="mt-1 h-1.5 overflow-hidden rounded-sm bg-slate-800 ring-1 ring-black">
            <div
              className={hud.superweapon.ready ? 'h-full bg-rose-500' : 'h-full bg-sky-500'}
              style={{ width: `${hud.superweapon.built ? swPct : 0}%` }}
            />
          </div>
        </div>
      )}

      {/* Build lists */}
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-2 py-2 [scrollbar-width:thin]">
        <section>
          <h3 className="mb-1 px-1 font-mono text-[10px] uppercase tracking-[0.25em] text-slate-500">Structures</h3>
          <div className="grid grid-cols-2 gap-1.5">
            {hud.structures.map((s) => (
              <StructureButton
                key={s.id}
                s={s}
                color={hud.playerColor}
                active={hud.placing === s.id}
                onClick={() => onBuildStructure(s.id)}
              />
            ))}
          </div>
        </section>

        {hud.unitGroups.map((g) => (
          <section key={g.producerType}>
            <h3 className="mb-1 flex justify-between px-1 font-mono text-[10px] uppercase tracking-[0.25em] text-slate-500">
              <span>{g.producerName}</span>
              <span className="tracking-normal">{g.producerCount > 0 ? `×${g.producerCount}` : 'none'}</span>
            </h3>
            <div className="grid grid-cols-2 gap-1.5">
              {g.units.map((u) => (
                <UnitButton key={u.id} u={u} color={hud.playerColor} onClick={() => onBuildUnit(u.id, u.producerId)} />
              ))}
            </div>
          </section>
        ))}
      </div>

      {/* Selection + footer */}
      <div className="space-y-2 border-t border-slate-700/80 px-3 py-2">
        <div className="min-h-[1.25rem] truncate font-mono text-[11px] text-slate-300">
          {hud.selection.label || <span className="text-slate-600">No selection</span>}
          {hud.selection.rankName && (
            <span
              title={`${hud.selection.kills} kill${hud.selection.kills === 1 ? '' : 's'}`}
              className={`ml-2 uppercase tracking-widest ${
                hud.selection.rank >= 2 ? 'text-yellow-300' : hud.selection.rank === 1 ? 'text-slate-100' : 'text-slate-500'
              }`}
            >
              {'^'.repeat(hud.selection.rank)}
              {hud.selection.rank > 0 ? ' ' : ''}
              {hud.selection.rankName} · {hud.selection.kills}k
            </span>
          )}
          {hud.selection.condition && (
            <span
              className={`ml-2 uppercase tracking-widest ${
                hud.selection.condition === 'healthy'
                  ? 'text-emerald-400'
                  : hud.selection.condition === 'damaged'
                    ? 'text-amber-300'
                    : 'text-rose-400'
              }`}
            >
              {hud.selection.condition}
            </span>
          )}
        </div>
        {hud.selection.hint && <p className="text-[11px] leading-snug text-sky-300/90">{hud.selection.hint}</p>}
        {hud.selection.canUnload && (
          <button
            type="button"
            onClick={onUnload}
            className="w-full rounded border border-sky-400/60 bg-sky-500/15 py-1.5 font-mono text-xs uppercase tracking-widest text-sky-200 hover:bg-sky-500/25"
            title="Unload passengers onto the shore within 2 tiles (U)"
          >
            Unload
          </button>
        )}
        {hud.selection.canDeploy && (
          <button
            type="button"
            onClick={onDeploy}
            className="w-full rounded border border-amber-400/60 bg-amber-500/15 py-1.5 font-mono text-xs uppercase tracking-widest text-amber-200 hover:bg-amber-500/25"
            title="Deploy the selected MCV into a Construction Yard (F)"
          >
            Deploy MCV
          </button>
        )}
        <div className="flex items-center justify-between">
          <AudioSettingsButton variant="hud" placement="above-start" />
          <LeaveButton onLeave={onLeave} label={leaveLabel} confirm={confirmLeave} consequence={leaveConsequence} />
        </div>
      </div>
    </aside>
  );
}

/** How long the armed 'Confirm leave?' state lasts before it disarms itself. */
const LEAVE_CONFIRM_MS = 3000;

/** Two-step Leave: the first click arms it, a second click within LEAVE_CONFIRM_MS leaves. */
function LeaveButton({ onLeave, label, confirm, consequence }: { onLeave: () => void; label: string; confirm: boolean; consequence?: string }) {
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    if (!armed) return;
    const id = setTimeout(() => setArmed(false), LEAVE_CONFIRM_MS);
    return () => clearTimeout(id);
  }, [armed]);
  const isArmed = armed && confirm;
  const description = consequence ? `${label}. ${consequence}` : label;
  return (
    <button
      type="button"
      onClick={() => (confirm && !armed ? setArmed(true) : onLeave())}
      aria-label={isArmed ? `Confirm: ${description}` : description}
      title={isArmed ? 'Click again to leave' : description}
      className={`min-h-[32px] rounded border px-2.5 py-0.5 font-mono text-[10px] uppercase sm:min-h-0 ${
        isArmed
          ? 'border-rose-400 bg-rose-600 text-white hover:bg-rose-500'
          : 'border-rose-500/40 text-rose-300 hover:bg-rose-500/15'
      }`}
    >
      {isArmed ? 'Confirm leave?' : 'Leave'}
    </button>
  );
}

function ToolButton(props: {
  active: boolean;
  tone: 'emerald' | 'amber';
  label: string;
  title: string;
  icon: React.ReactNode;
  onClick: () => void;
}) {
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
      className={`flex items-center justify-center gap-1.5 rounded border py-1 font-mono text-[11px] uppercase tracking-widest transition-colors ${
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

function StructureButton({
  s,
  active,
  color,
  onClick,
}: {
  s: HudStructureButton;
  active: boolean;
  color: string;
  onClick: () => void;
}) {
  const title = [
    `${s.name} — $${s.cost}`,
    s.description,
    `Footprint ${s.footprint}, power ${s.power > 0 ? '+' : ''}${s.power}`,
    s.reason ? `Unavailable: ${s.reason}` : active ? 'Click again to cancel placement' : 'Click, then place on the map',
  ].join('\n');
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={!s.available && !active}
      title={title}
      className={`group relative flex h-16 flex-col justify-between overflow-hidden rounded-sm border p-1.5 text-left transition-colors ${
        active
          ? 'border-amber-300 bg-amber-500/20'
          : s.available
            ? 'border-slate-600 bg-slate-800/80 hover:border-slate-400 hover:bg-slate-700/80'
            : 'cursor-not-allowed border-slate-800 bg-slate-900/60 opacity-50'
      }`}
    >
      {s.constructing !== null && <ProgressFill frac={s.constructing} tone="amber" />}
      <SpriteImg keys={`structures/${s.id}`} color={color} className={THUMB_CLASS} />
      <div className="relative flex items-start justify-between gap-1">
        <span className="font-mono text-lg font-bold leading-none text-slate-300 [text-shadow:0_1px_2px_#000]">{initials(s.name)}</span>
        {s.constructingCount > 0 && (
          <span className="rounded bg-amber-500/80 px-1 font-mono text-[9px] font-bold text-black">
            {Math.floor((s.constructing ?? 0) * 100)}%
          </span>
        )}
      </div>
      <div className="relative">
        <div className="truncate text-[11px] leading-tight text-slate-200">{s.name}</div>
        <div className="font-mono text-[10px] text-amber-300/90">${s.cost}</div>
      </div>
    </button>
  );
}

function UnitButton({ u, color, onClick }: { u: HudUnitButton; color: string; onClick: () => void }) {
  const title = [
    `${u.name} — $${u.cost}${u.exclusive ? ' (exclusive)' : ''}`,
    u.description,
    u.reason ? `Unavailable: ${u.reason}` : 'Click to queue',
    u.waitingForFunds ? 'Waiting for funds' : '',
  ]
    .filter(Boolean)
    .join('\n');
  // Allow queuing while short of funds (the item waits), but not without a producer / prerequisites.
  const canQueue = u.available || (u.reason === 'Insufficient funds' && u.producerId !== null);
  return (
    <button
      type="button"
      onClick={onClick}
      data-sfx="none"
      disabled={!canQueue}
      title={title}
      className={`relative flex h-16 flex-col justify-between overflow-hidden rounded-sm border p-1.5 text-left transition-colors ${
        canQueue
          ? 'border-slate-600 bg-slate-800/80 hover:border-slate-400 hover:bg-slate-700/80'
          : 'cursor-not-allowed border-slate-800 bg-slate-900/60 opacity-50'
      } ${u.exclusive ? 'ring-1 ring-inset ring-amber-400/40' : ''}`}
    >
      {u.progress !== null && <ProgressFill frac={u.progress} tone="sky" />}
      <SpriteImg keys={unitThumbKeys(u.id)} color={color} className={THUMB_CLASS} />
      <div className="relative flex items-start justify-between gap-1">
        <span className="font-mono text-lg font-bold leading-none text-slate-300 [text-shadow:0_1px_2px_#000]">{initials(u.name)}</span>
        <span className="flex gap-1">
          {u.exclusive && <span className="font-mono text-[9px] text-amber-300">★</span>}
          {u.queued > 0 && (
            <span
              className={`rounded px-1 font-mono text-[9px] font-bold text-black ${u.waitingForFunds ? 'bg-rose-400' : 'bg-sky-400'}`}
            >
              {u.queued}
            </span>
          )}
        </span>
      </div>
      <div className="relative">
        <div className="truncate text-[11px] leading-tight text-slate-200">{u.name}</div>
        <div className="font-mono text-[10px] text-amber-300/90">${u.cost}</div>
      </div>
    </button>
  );
}
