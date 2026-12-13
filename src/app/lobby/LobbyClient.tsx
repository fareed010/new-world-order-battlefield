'use client';

import Link from 'next/link';
import { use, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { browser } from 'react-dom';
import { useRouter } from 'next/navigation';
import { getRelay, relayStore, RELAY_URL, type RelayStatus } from '@/lib/relayClient';
import { getCountry, isCountryId } from '@/config/countries';
import { getMapCatalogEntry, MAP_CATALOG } from '@/config/maps/catalog';
import type { CountryId, LobbyPlayer } from '@/shared/types';
import CountryBrowser from './CountryBrowser';
import LobbyChat from './LobbyChat';
import MapPreview from './MapPreview';

const NAME_KEY = 'rts.commanderName';
const ROOM_CODE_RE = /^[A-Z0-9]{5}$/;

const STATUS_STYLE: Record<RelayStatus, { label: string; dot: string; text: string }> = {
  idle: { label: 'Offline', dot: 'bg-slate-500', text: 'text-slate-400' },
  connecting: { label: 'Connecting', dot: 'bg-amber-400 animate-pulse', text: 'text-amber-300' },
  open: { label: 'Uplink online', dot: 'bg-emerald-400', text: 'text-emerald-300' },
  closed: { label: 'Uplink lost', dot: 'bg-rose-500', text: 'text-rose-300' },
};

function countryColor(id: CountryId | null): string | undefined {
  return id && isCountryId(id) ? getCountry(id).color : undefined;
}

export default function LobbyClient() {
  // localStorage + WebSocket: render only in the browser (suspends to the page's <Suspense> on the server).
  use(browser('The lobby reads localStorage and talks to the relay over a WebSocket.'));

  const router = useRouter();
  const snap = useSyncExternalStore(relayStore.subscribe, relayStore.getSnapshot, relayStore.getServerSnapshot);

  const [name, setName] = useState(() => localStorage.getItem(NAME_KEY) ?? '');
  const [joinCode, setJoinCode] = useState('');
  const [uniqueOnCreate, setUniqueOnCreate] = useState(true);
  const [copied, setCopied] = useState(false);
  // The match this lobby instance has already handled: either redirected to /play for it, or it
  // was already running when the page mounted (user navigated back), which must not auto-redirect.
  // Keyed by matchId, not a one-shot flag: with cacheComponents the lobby is kept mounted but
  // hidden (React Activity) across /play visits, so a later match must still redirect.
  const handledMatch = useRef<string | null>(getRelay().getSnapshot().match?.matchId ?? null);

  // Connect on mount. Never disconnect on unmount: /play reuses the socket.
  useEffect(() => {
    void getRelay().connect();
  }, []);

  // START_MATCH -> client-side navigation to /play (keeps the socket and buffered TICKs).
  useEffect(() => {
    const m = snap.match;
    if (!m || !snap.playerId || m.matchId === handledMatch.current) return;
    handledMatch.current = m.matchId;
    const qs = new URLSearchParams({ player: snap.playerId, seed: String(m.matchSeed) });
    router.push(`/play/${encodeURIComponent(m.matchId)}?${qs.toString()}`);
  }, [snap.match, snap.playerId, router]);

  const relay = getRelay();
  const connected = snap.status === 'open' && !!snap.playerId;
  const lobby = snap.lobby;
  const me: LobbyPlayer | undefined = lobby?.players.find((p) => p.id === snap.playerId);
  const inRoom = !!lobby && !!me;
  const isHost = inRoom && lobby.hostId === me.id;
  const trimmedName = name.trim();
  const codeValid = ROOM_CODE_RE.test(joinCode);

  const pickedBy: Record<CountryId, string[]> = {};
  for (const p of lobby?.players ?? []) {
    if (!p.countryId || p.id === snap.playerId) continue;
    (pickedBy[p.countryId] ??= []).push(p.name);
  }

  const onNameChange = (v: string) => {
    const next = v.slice(0, 24);
    setName(next);
    try {
      localStorage.setItem(NAME_KEY, next);
    } catch {
      /* storage unavailable */
    }
  };

  const copyCode = async () => {
    if (!lobby) return;
    try {
      await navigator.clipboard.writeText(lobby.matchId);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      /* clipboard blocked */
    }
  };

  let lockHint: string | null = null;
  if (!connected) lockHint = 'Not connected';
  else if (!inRoom) lockHint = 'Create or join a room to lock in';
  else if (me.ready) lockHint = 'Un-ready to change country';
  else if (lobby.phase !== 'waiting') lockHint = 'Match already started';

  const status = STATUS_STYLE[snap.status];
  // Any match still in the relay snapshot while the lobby is shown is one the player left the
  // /play page of (a new one is redirected by the effect above): offer to go back to it.
  const runningMatch = snap.match;

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-5 px-4 py-6">
      {/* Header */}
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-teal-500/20 pb-4">
        <div>
          <p className="font-mono text-[10px] uppercase tracking-[0.4em] text-teal-400/70">Command Network</p>
          <h1 className="text-3xl font-black uppercase tracking-tight text-slate-100">Staging Area</h1>
        </div>
        <Link
          href="/skirmish"
          className="rounded-sm border border-amber-400/60 bg-amber-500/10 px-3 py-1 font-mono text-xs uppercase tracking-widest text-amber-200 hover:bg-amber-500/20"
        >
          Skirmish vs AI →
        </Link>
        <div className="flex items-center gap-3 font-mono text-xs">
          <span className={`flex items-center gap-2 uppercase tracking-widest ${status.text}`}>
            <span className={`h-2 w-2 rounded-full ${status.dot}`} />
            {status.label}
          </span>
          {snap.status === 'open' && <PingBadge ms={snap.pingMs} />}
          <span className="hidden text-slate-600 sm:inline">{RELAY_URL}</span>
          {(snap.status === 'closed' || snap.status === 'idle') && (
            <button
              type="button"
              onClick={() => void relay.connect()}
              className="rounded-sm border border-amber-400/60 px-3 py-1 uppercase tracking-widest text-amber-200 hover:bg-amber-400/10"
            >
              Reconnect
            </button>
          )}
        </div>
      </header>

      {snap.lastError && (
        <div
          role="alert"
          className="flex items-start justify-between gap-3 rounded-sm border border-rose-500/50 bg-rose-950/40 px-4 py-2 text-sm text-rose-200"
        >
          <span>
            <span className="mr-2 font-mono text-[10px] uppercase tracking-widest text-rose-400">{snap.lastError.code}</span>
            {snap.lastError.message}
          </span>
          <button
            type="button"
            onClick={() => relay.clearError()}
            aria-label="Dismiss error"
            className="font-mono text-rose-300 hover:text-rose-100"
          >
            ✕
          </button>
        </div>
      )}

      {snap.status === 'closed' && (
        <p className="rounded-sm border border-amber-500/30 bg-amber-950/30 px-4 py-2 text-sm text-amber-200">
          Connection to the relay was lost. Reconnecting gives you a fresh session; rejoin your room with its code.
        </p>
      )}

      {runningMatch && (
        <div className="flex items-center justify-between gap-3 rounded-sm border border-teal-500/40 bg-teal-950/30 px-4 py-2 text-sm">
          <span>Match {runningMatch.matchId} is still in progress.</span>
          <button
            type="button"
            onClick={() =>
              router.push(
                `/play/${encodeURIComponent(runningMatch.matchId)}?${new URLSearchParams({
                  player: snap.playerId ?? '',
                  seed: String(runningMatch.matchSeed),
                }).toString()}`,
              )
            }
            className="rounded-sm border border-teal-400/60 px-3 py-1 font-mono text-xs uppercase tracking-widest text-teal-100 hover:bg-teal-500/20"
          >
            Return to battle
          </button>
        </div>
      )}

      <div className="grid gap-5 lg:grid-cols-[340px_1fr]">
        {/* Left column: identity + room */}
        <div className="flex flex-col gap-5">
          <Panel title="Commander">
            <label className="flex flex-col gap-1">
              <span className="font-mono text-[10px] uppercase tracking-widest text-slate-500">Call sign</span>
              <input
                value={name}
                onChange={(e) => onNameChange(e.target.value)}
                disabled={inRoom}
                maxLength={24}
                placeholder="Enter your name"
                className="rounded-sm border border-slate-700 bg-slate-900 px-3 py-2 text-slate-100 outline-none placeholder:text-slate-600 focus:border-teal-400 disabled:opacity-60"
              />
            </label>
          </Panel>

          {!inRoom ? (
            <>
              <Panel title="Open a new room">
                <label className="flex cursor-pointer items-center justify-between gap-2 text-sm text-slate-300">
                  Unique countries
                  <Toggle checked={uniqueOnCreate} onChange={setUniqueOnCreate} />
                </label>
                <button
                  type="button"
                  disabled={!connected || !trimmedName}
                  onClick={() => relay.createRoom(trimmedName, uniqueOnCreate)}
                  className={primaryBtn}
                >
                  Create room
                </button>
              </Panel>

              <Panel title="Join a room">
                <form
                  className="flex gap-2"
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (connected && trimmedName && codeValid) relay.joinRoom(joinCode, trimmedName);
                  }}
                >
                  <input
                    value={joinCode}
                    onChange={(e) => setJoinCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 5))}
                    placeholder="CODE"
                    aria-label="Room code"
                    className="w-28 rounded-sm border border-slate-700 bg-slate-900 px-3 py-2 text-center font-mono text-lg uppercase tracking-[0.3em] text-slate-100 outline-none placeholder:text-slate-600 focus:border-teal-400"
                  />
                  <button type="submit" disabled={!connected || !trimmedName || !codeValid} className={`${primaryBtn} flex-1`}>
                    Join
                  </button>
                </form>
              </Panel>
              {!trimmedName && <p className="font-mono text-[10px] uppercase text-slate-500">Enter a call sign first.</p>}
            </>
          ) : (
            <>
              <Panel title="Room code">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-4xl font-bold tracking-[0.35em] text-teal-200">{lobby.matchId}</span>
                  <button
                    type="button"
                    onClick={() => void copyCode()}
                    className="rounded-sm border border-slate-600 px-2 py-1 font-mono text-[10px] uppercase tracking-widest text-slate-300 hover:border-teal-400 hover:text-teal-200"
                  >
                    {copied ? 'Copied' : 'Copy'}
                  </button>
                </div>
                <label className="flex items-center justify-between gap-2 text-sm text-slate-300">
                  <span>
                    Unique countries
                    {!isHost && <span className="ml-2 font-mono text-[10px] uppercase text-slate-500">(host only)</span>}
                  </span>
                  <Toggle
                    checked={lobby.settings.uniqueCountries}
                    disabled={!isHost || lobby.phase !== 'waiting'}
                    onChange={(v) => relay.send({ type: 'UPDATE_SETTINGS', settings: { uniqueCountries: v } })}
                  />
                </label>
              </Panel>

              <Panel title="Battlefield">
                <MapPicker
                  selected={lobby.settings.mapId}
                  occupiedSlots={lobby.players.map((p) => p.slot)}
                  players={lobby.players.length}
                  editable={isHost && lobby.phase === 'waiting'}
                  onSelect={(mapId) => relay.send({ type: 'UPDATE_SETTINGS', settings: { mapId } })}
                />
              </Panel>

              <Panel title={`Commanders ${lobby.players.length}/${lobby.settings.maxPlayers}`}>
                <ul className="flex flex-col gap-1.5">
                  {[...lobby.players]
                    .sort((a, b) => a.slot - b.slot)
                    .map((p) => (
                      <PlayerRow key={p.id} player={p} isMe={p.id === snap.playerId} />
                    ))}
                  {Array.from({ length: Math.max(0, lobby.settings.maxPlayers - lobby.players.length) }, (_, i) => (
                    <li
                      key={`empty-${i}`}
                      className="rounded-sm border border-dashed border-slate-800 px-3 py-2 font-mono text-[10px] uppercase tracking-widest text-slate-600"
                    >
                      Awaiting commander
                    </li>
                  ))}
                </ul>
              </Panel>

              <Panel title="Room chat">
                <LobbyChat
                  messages={snap.chat}
                  players={lobby.players}
                  myId={snap.playerId}
                  disabled={!connected}
                  onSend={(text) => relay.sendChat(text)}
                />
              </Panel>

              <div className="flex flex-col gap-2">
                <button
                  type="button"
                  disabled={!connected || !me.countryId || lobby.phase !== 'waiting'}
                  onClick={() => relay.send({ type: 'SET_READY', ready: !me.ready })}
                  className={
                    me.ready
                      ? 'rounded-sm border border-emerald-400/70 bg-emerald-500/20 px-4 py-3 font-mono text-sm uppercase tracking-[0.3em] text-emerald-100 hover:bg-emerald-500/30'
                      : `${primaryBtn} py-3`
                  }
                >
                  {me.ready ? 'Ready — click to stand down' : 'Ready up'}
                </button>
                <p className="text-center font-mono text-[10px] uppercase tracking-widest text-slate-500">
                  {me.countryId ? 'Match starts automatically when everyone is ready' : 'Lock in a country to ready up'}
                </p>
                {lobby.phase === 'in_game' && (
                  <p className="animate-pulse text-center font-mono text-xs uppercase tracking-widest text-teal-300">
                    Deploying forces…
                  </p>
                )}
                <button
                  type="button"
                  onClick={() => relay.leaveRoom()}
                  className="rounded-sm border border-slate-700 px-4 py-2 font-mono text-xs uppercase tracking-widest text-slate-400 hover:border-rose-400/60 hover:text-rose-200"
                >
                  Leave room
                </button>
              </div>
            </>
          )}
        </div>

        {/* Right column: countries */}
        <CountryBrowser
          lockedCountryId={me?.countryId ?? null}
          pickedBy={pickedBy}
          uniqueCountries={lobby?.settings.uniqueCountries ?? false}
          canLock={lockHint === null}
          lockHint={lockHint}
          onLock={(countryId) => relay.send({ type: 'SELECT_COUNTRY', countryId })}
        />
      </div>
    </div>
  );
}

const primaryBtn =
  'rounded-sm border border-teal-400/60 bg-teal-500/15 px-4 py-2 font-mono text-sm uppercase tracking-[0.2em] text-teal-100 transition hover:bg-teal-500/30 disabled:cursor-not-allowed disabled:border-slate-700 disabled:bg-transparent disabled:text-slate-500';

function Panel({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-3 rounded-sm border border-teal-500/20 bg-slate-950/70 p-4">
      <h2 className="font-mono text-xs uppercase tracking-[0.3em] text-teal-300/80">{title}</h2>
      {children}
    </section>
  );
}

function MapPicker({
  selected,
  occupiedSlots,
  players,
  editable,
  onSelect,
}: {
  selected: string;
  occupiedSlots: readonly number[];
  players: number;
  editable: boolean;
  onSelect: (mapId: string) => void;
}) {
  const current = getMapCatalogEntry(selected);
  return (
    <div className="flex flex-col gap-2">
      <div className="grid grid-cols-2 gap-1.5" role="radiogroup" aria-label="Map">
        {MAP_CATALOG.map((m) => {
          const active = m.id === current.id;
          const tooSmall = m.maxPlayers < players;
          return (
            <button
              key={m.id}
              type="button"
              role="radio"
              aria-checked={active}
              disabled={!editable || tooSmall}
              onClick={() => onSelect(m.id)}
              title={tooSmall ? `Seats only ${m.maxPlayers} players` : m.blurb}
              className={`flex flex-col items-start rounded-sm border px-2 py-1.5 text-left transition disabled:cursor-not-allowed ${
                active
                  ? 'border-teal-400 bg-teal-500/20 text-teal-100'
                  : 'border-slate-700 bg-slate-900/60 text-slate-300 enabled:hover:border-teal-500/60 disabled:opacity-50'
              }`}
            >
              <span className="text-sm font-semibold">{m.name}</span>
              <span className="font-mono text-[10px] uppercase tracking-widest text-slate-500">
                {m.size}×{m.size} · {m.maxPlayers}p
              </span>
            </button>
          );
        })}
      </div>
      <MapPreview mapId={current.id} occupiedSlots={occupiedSlots} />
      <p className="text-xs text-slate-400">
        {current.blurb}
        {!editable && <span className="ml-2 font-mono text-[10px] uppercase text-slate-500">(host picks)</span>}
      </p>
    </div>
  );
}

function Toggle({
  checked,
  onChange,
  disabled,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={`relative h-5 w-10 shrink-0 rounded-full border transition disabled:cursor-not-allowed disabled:opacity-50 ${
        checked ? 'border-teal-400 bg-teal-500/40' : 'border-slate-600 bg-slate-800'
      }`}
    >
      <span
        className={`absolute top-0.5 h-3.5 w-3.5 rounded-full bg-slate-100 transition-all ${checked ? 'left-5' : 'left-0.5'}`}
      />
    </button>
  );
}

function PlayerRow({ player: p, isMe }: { player: LobbyPlayer; isMe: boolean }) {
  const color = countryColor(p.countryId);
  return (
    <li
      className={`flex items-center gap-3 rounded-sm border px-3 py-2 ${
        isMe ? 'border-teal-500/40 bg-teal-500/5' : 'border-slate-800 bg-slate-900/50'
      } ${p.connected ? '' : 'opacity-50'}`}
    >
      <span className="w-6 font-mono text-xs text-slate-500">#{p.slot + 1}</span>
      <span className="h-6 w-1 rounded-sm" style={{ backgroundColor: color ?? '#334155' }} />
      <div className="flex min-w-0 flex-1 flex-col">
        <span className="flex items-center gap-2 truncate text-sm text-slate-100">
          {p.name}
          {isMe && <span className="font-mono text-[9px] uppercase text-teal-300">you</span>}
          {p.isHost && (
            <span className="rounded-sm bg-amber-500/20 px-1 font-mono text-[9px] uppercase text-amber-300">host</span>
          )}
          {!p.connected && <span className="font-mono text-[9px] uppercase text-rose-300">offline</span>}
        </span>
        <span className="font-mono text-[10px] uppercase tracking-wider" style={{ color: color ?? '#64748b' }}>
          {p.countryId && isCountryId(p.countryId) ? getCountry(p.countryId).name : 'No country'}
        </span>
      </div>
      <div className="flex flex-col items-end gap-0.5">
        <span
          className={`font-mono text-[10px] uppercase tracking-widest ${p.ready ? 'text-emerald-300' : 'text-slate-500'}`}
        >
          {p.ready ? 'Ready' : 'Standby'}
        </span>
        {p.connected && <PingBadge ms={p.pingMs} />}
      </div>
    </li>
  );
}

/** Latency readout: green < 80 ms, amber < 160 ms, red above. */
function PingBadge({ ms }: { ms: number | null }) {
  const tone = ms === null ? 'text-slate-500' : ms < 80 ? 'text-emerald-300' : ms < 160 ? 'text-amber-300' : 'text-rose-300';
  return (
    <span title="Round trip to the relay" className={`font-mono text-[10px] tabular-nums ${tone}`}>
      {ms === null ? '— ms' : `${ms} ms`}
    </span>
  );
}
