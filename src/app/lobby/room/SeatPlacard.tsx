'use client';

import { useState } from 'react';
import SlotGlyph from '@/app/components/SlotGlyph';
import type { SeatVM } from '../model';
import Badge from '../ui/Badge';
import ConfirmDialog from '../ui/ConfirmDialog';
import RoleChip from './RoleChip';
import { AI_DIFFICULTY_LABEL } from '@/config/aiLabels';

const STATUS = {
  ready: { glyph: '✓', word: 'Ready', tone: 'ok' },
  standby: { glyph: '◷', word: 'Not ready', tone: 'warn' },
  offline: { glyph: '⊘', word: 'Offline', tone: 'slate' },
} as const;

function pingTone(ms: number) {
  return ms < 80 ? 'text-[var(--ok)]' : ms < 160 ? 'text-[var(--warn)]' : 'text-[var(--err)]';
}

/** One seat of a nation: filled, open, closed or AI. */
export default function SeatPlacard({
  seat,
  hostId,
  canKick,
  onKick,
  aiDifficulty,
}: {
  seat: SeatVM;
  hostId: string;
  canKick: boolean;
  onKick: (id: string) => void;
  aiDifficulty?: string;
}) {
  const [menu, setMenu] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const base = 'flex min-h-[56px] items-center gap-2 rounded-sm px-3 py-2';
  if (seat.kind === 'open')
    return (
      <li className={`${base} border border-dashed border-[var(--line-strong)] text-sm text-[var(--text-muted)]`}>
        <span aria-hidden>○</span> Open seat
      </li>
    );
  if (seat.kind === 'closed')
    return (
      <li className={`${base} border border-[var(--line)] text-sm text-[var(--closed)]`}>
        <span aria-hidden>✕</span> Closed
      </li>
    );
  if (seat.kind === 'ai')
    return (
      <li className={`${base} border border-[var(--line)] bg-[var(--panel-raised)]`}>
        {seat.slot >= 0 && <SlotGlyph slot={seat.slot} hollow />}
        <span aria-hidden className="text-[var(--ai)]">
          ◆
        </span>
        <span className="flex-1 text-sm font-semibold text-[var(--text-strong)]">AI commander</span>
        <Badge tone="ai">{aiDifficulty ?? AI_DIFFICULTY_LABEL.normal}</Badge>
      </li>
    );

  const p = seat.player!;
  const st = STATUS[seat.status];
  const isHost = p.id === hostId;
  const roles = seat.roles.map((r) => r.title).join(', ') || 'no role';
  return (
    <li
      className={`${base} border bg-[var(--panel-raised)] ${
        seat.isMe ? 'border-[var(--line)] border-l-2 border-l-[var(--accent)]' : 'border-[var(--line)]'
      }`}
    >
      <span className="sr-only">
        {p.name}, {roles}, {st.word.toLowerCase()}
        {isHost ? ', host' : ''}
        {seat.isMe ? ', you' : ''}
        {seat.pingMs !== null ? `, ${seat.pingMs} milliseconds` : ''}
      </span>
      <span aria-hidden className="flex min-w-0 flex-1 flex-col gap-1.5">
        {/* Wraps on a narrow phone instead of truncating the call sign (polish loop 44): the badges and
            the status group move to the next line, the name stays whole. */}
        <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
          {seat.slot >= 0 && <SlotGlyph slot={seat.slot} />}
          <span className="min-w-0 break-words text-sm font-semibold text-[var(--text-strong)]">{p.name}</span>
          {seat.isMe && <Badge tone="info">You</Badge>}
          {isHost && <Badge tone="cta">Host</Badge>}
          <span className="ml-auto flex items-center gap-2">
            <Badge tone={st.tone} glyph={st.glyph}>
              {st.word}
            </Badge>
            {seat.pingMs !== null && <span className={`font-mono text-[12px] tabular-nums ${pingTone(seat.pingMs)}`}>{seat.pingMs}ms</span>}
          </span>
        </span>
        {seat.roles.length > 0 && (
          <span className="flex flex-wrap gap-1.5">
            {seat.roles.map((r) => (
              <RoleChip key={r.bit} title={r.title} claimed={r.claimed} small />
            ))}
          </span>
        )}
      </span>
      {canKick && (
        // Top-aligned with the name / status row rather than centred on the whole placard.
        <span className="relative -mr-2 -mt-[10px] self-start">
          <button
            type="button"
            aria-expanded={menu}
            onClick={() => setMenu((m) => !m)}
            onKeyDown={(e) => e.key === 'Escape' && setMenu(false)}
            className="flex h-11 w-11 items-center justify-center rounded-sm text-[var(--text-muted)] hover:text-[var(--text-strong)]"
          >
            <span aria-hidden>⋯</span>
            <span className="sr-only">Seat options for {p.name}</span>
          </button>
          {menu && (
            <span className="absolute right-0 top-11 z-20 block w-48 rounded-sm border border-[var(--line-strong)] bg-[var(--panel-solid)] p-1 shadow-xl">
              <button
                type="button"
                autoFocus
                onKeyDown={(e) => e.key === 'Escape' && setMenu(false)}
                onClick={() => {
                  setMenu(false);
                  setConfirm(true);
                }}
                className="min-h-[44px] w-full rounded-sm px-3 text-left text-sm font-semibold text-[var(--err)] hover:bg-[var(--err-bg)]"
              >
                Remove from room
              </button>
            </span>
          )}
          <ConfirmDialog
            open={confirm}
            title={`Remove ${p.name}?`}
            body="They cannot rejoin this room."
            confirmLabel="Remove"
            danger
            onCancel={() => setConfirm(false)}
            onConfirm={() => {
              setConfirm(false);
              onKick(p.id);
            }}
          />
        </span>
      )}
    </li>
  );
}
