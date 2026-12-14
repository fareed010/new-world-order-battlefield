'use client';

import { useState } from 'react';
import Link from 'next/link';
import type { RoomSettings } from '@/shared/types';
import Panel from '../ui/Panel';
import Button from '../ui/Button';
import CallSignField from './CallSignField';
import JoinByCodeForm from './JoinByCodeForm';
import CreateRoomCard from './CreateRoomCard';
import NationPrimer from './NationPrimer';
import { NAME_KEY, savedName } from '../useLobbyActions';
import UnitSprite from '../ui/UnitSprite';

/** Generic base units for the entry banner (no nation implied). */
const ENTRY_UNITS = ['rifleman', 'light_tank', 'heavy_tank', 'artillery', 'attack_helicopter', 'destroyer'] as const;

/** Call sign, join by code, open a briefing; plus skirmish link and the nation primer. */
export default function EntryScreen({
  connected,
  pending,
  initialCode,
  relayHost,
  runningMatch,
  onCreate,
  onJoin,
}: {
  connected: boolean;
  pending: 'create' | 'join' | null;
  initialCode: string;
  relayHost: string;
  runningMatch: { onReturn: () => void } | null;
  onCreate: (name: string, settings: Partial<RoomSettings>) => void;
  onJoin: (code: string, name: string) => void;
}) {
  const [name, setName] = useState(savedName);
  const [nameError, setNameError] = useState<string | null>(null);
  const trimmed = name.trim();
  const withName = (fn: (n: string) => void) => {
    if (!trimmed) {
      setNameError('Enter a call sign first.');
      document.getElementById('callsign')?.focus();
      return;
    }
    fn(trimmed);
  };
  const onName = (v: string) => {
    setName(v);
    if (v.trim()) setNameError(null);
    try {
      localStorage.setItem(NAME_KEY, v);
    } catch {
      /* storage unavailable */
    }
  };

  const join = (
    <JoinByCodeForm
      initialCode={initialCode}
      disabled={!connected}
      busy={pending === 'join'}
      autoFocus={!!initialCode}
      onJoin={(code) => withName((n) => onJoin(code, n))}
    />
  );
  const create = (
    <CreateRoomCard disabled={!connected} busy={pending === 'create'} onCreate={(s) => withName((n) => onCreate(n, s))} />
  );
  const divider = (
    <div className="flex items-center gap-3 font-mono text-[11px] uppercase tracking-[0.18em] text-[var(--text-muted)]" aria-hidden>
      <span className="h-px flex-1 bg-[var(--line)]" />
      or
      <span className="h-px flex-1 bg-[var(--line)]" />
    </div>
  );

  return (
    <div className="mx-auto flex w-full max-w-[480px] flex-col gap-4 py-2 sm:py-8">
      {runningMatch && (
        <div role="status" className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[rgba(125,211,252,0.35)] bg-[var(--info-bg)] px-4 py-2 text-sm text-[var(--info)]">
          <span>Your battle is still running.</span>
          <Button variant="outline" size="sm" onClick={runningMatch.onReturn}>
            Return to battle
          </Button>
        </div>
      )}
      <div className="bf-table bf-ticks relative overflow-hidden rounded-xl px-4 pb-3 pt-4">
        <p className="font-mono text-[12px] font-semibold uppercase tracking-[0.14em] text-[var(--accent)]">Multiplayer · Online</p>
        <h1 className="mt-1 text-2xl font-bold tracking-tight text-[var(--text-strong)] sm:text-[28px]">Command briefing room</h1>
        <p className="mt-1 text-sm text-[var(--text-muted)]">
          Pick a nation, share its four command roles with other commanders, and deploy together.
        </p>
        <div aria-hidden className="mt-3 flex items-end justify-between gap-1 border-t border-[rgba(45,212,191,0.2)] pt-2">
          {ENTRY_UNITS.map((u) => (
            <UnitSprite key={u} unitId={u} size={64} className="max-sm:!h-[40px] max-sm:!w-[52px]" />
          ))}
        </div>
      </div>
      <Panel title="Briefing access" titleId="entry-title">
        <CallSignField value={name} onChange={onName} error={nameError} />
        {join}
        {divider}
        {create}
      </Panel>
      <Link href="/skirmish" className="flex min-h-[44px] items-center justify-center text-sm text-[var(--accent)] hover:underline">
        Skirmish vs AI (offline)
      </Link>
      <NationPrimer />
      <p className="hidden text-center font-mono text-[11px] text-[var(--text-muted)] lg:block">Relay {relayHost}</p>
    </div>
  );
}
