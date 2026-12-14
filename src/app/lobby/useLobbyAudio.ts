'use client';

import { useEffect, useRef } from 'react';
import type { RelaySnapshot } from '@/lib/relayClient';
import { getAudio } from '@/app/audio/engine';

interface Seen {
  room: string | null;
  others: Set<string>;
  ready: boolean;
  locked: boolean;
  roles: number;
  error: unknown;
  chatId: number;
  match: string | null;
}

/**
 * Lobby sound cues, derived by diffing the relay snapshot and lobby session (UI only):
 * room created/joined, ready, nation locked and match starting (confirm); seats joining or leaving,
 * chat (notify); errors (error); the local seat's roles changing (voice). Toast cues come from ToastHost.
 */
export function useLobbyAudio(snap: RelaySnapshot): void {
  const seen = useRef<Seen | null>(null);
  useEffect(() => {
    const audio = getAudio();
    const lobby = snap.lobby && snap.lobby.phase === 'waiting' ? snap.lobby : null;
    const self = lobby?.players.find((p) => p.id === snap.playerId) ?? null;
    const others = new Set((lobby?.players ?? []).filter((p) => p.id !== snap.playerId).map((p) => p.id));
    const now: Seen = {
      room: lobby?.matchId ?? null,
      others,
      ready: self?.ready ?? false,
      locked: !!(self?.countryId && lobby?.nationLocked[self.countryId]),
      roles: self?.roles ?? 0,
      error: snap.lastError,
      chatId: snap.chat.length ? snap.chat[snap.chat.length - 1].id : -1,
      match: snap.match?.matchId ?? null,
    };
    const prev = seen.current;
    seen.current = now;
    if (!prev) return;

    if (now.match && now.match !== prev.match) audio.playUi('ui_confirm');
    else if (now.room && now.room !== prev.room) audio.playUi('ui_confirm');
    else if (now.room && now.room === prev.room) {
      const joined = [...now.others].some((id) => !prev.others.has(id));
      const left = [...prev.others].some((id) => !now.others.has(id));
      if (joined || left) audio.playUi('ui_notify');
      if (now.ready && !prev.ready) audio.playUi('ui_confirm');
      if (now.locked && !prev.locked) audio.playUi('ui_confirm');
      if (now.roles !== 0 && now.roles !== prev.roles) audio.say('role_assigned');
    }
    if (now.error && now.error !== prev.error) audio.playUi('ui_error');
    if (now.chatId > prev.chatId && snap.chat[snap.chat.length - 1]?.fromId !== snap.playerId) audio.playUi('ui_notify');
  }, [snap]);
}
