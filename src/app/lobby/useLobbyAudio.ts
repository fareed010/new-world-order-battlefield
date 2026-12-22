'use client';

import { useEffect, useRef } from 'react';
import type { RelaySnapshot } from '@/lib/relayClient';
import { getAudio } from '@/app/audio/engine';
import { useLobbySession } from './useLobbyActions';

/** The last Ready starts the match at once: its cue waits this long, and the deploy cue replaces it. */
const READY_CUE_MS = 80;

interface Seen {
  room: string | null;
  others: Set<string>;
  ready: boolean;
  locked: boolean;
  roles: number;
  error: unknown;
  chatId: number;
  match: string | null;
  unready: number;
}

/**
 * Lobby sound cues, derived by diffing the relay snapshot and lobby session (UI only):
 * match starting (deploy); room created/joined, ready and nation locked (confirm); Ready taken away
 * (unready); seats joining or leaving, chat (notify); errors (error); the local seat's roles changing
 * (voice). Toast cues come from ToastHost.
 */
export function useLobbyAudio(snap: RelaySnapshot): void {
  const seen = useRef<Seen | null>(null);
  const readyCue = useRef<ReturnType<typeof setTimeout> | null>(null);
  const unready = useLobbySession().unready?.seq ?? 0;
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
      unready,
    };
    const prev = seen.current;
    seen.current = now;
    if (!prev) return;

    const dropReadyCue = () => {
      if (readyCue.current) clearTimeout(readyCue.current);
      readyCue.current = null;
    };
    if (now.match && now.match !== prev.match) {
      dropReadyCue();
      audio.playUi('ui_deploy');
    } else if (now.room && now.room !== prev.room && now.unready > prev.unready) {
      // Back in the briefing after a dropped link, and Ready was taken away meanwhile.
      dropReadyCue();
      audio.playUi('ui_unready');
    } else if (now.room && now.room !== prev.room) audio.playUi('ui_confirm');
    else if (now.room && now.room === prev.room) {
      const joined = [...now.others].some((id) => !prev.others.has(id));
      const left = [...prev.others].some((id) => !now.others.has(id));
      // A Ready taken away needs an answer, so it is heard too (the CommandBar says why).
      if (now.unready > prev.unready) {
        dropReadyCue();
        audio.playUi('ui_unready');
      } else if (joined || left) audio.playUi('ui_notify');
      if (now.ready && !prev.ready) {
        dropReadyCue();
        readyCue.current = setTimeout(() => audio.playUi('ui_confirm'), READY_CUE_MS);
      }
      if (now.locked && !prev.locked) audio.playUi('ui_confirm');
      if (now.roles !== 0 && now.roles !== prev.roles) audio.say('role_assigned');
    }
    if (now.error && now.error !== prev.error) audio.playUi('ui_error');
    if (now.chatId > prev.chatId && snap.chat[snap.chat.length - 1]?.fromId !== snap.playerId) audio.playUi('ui_notify');
  }, [snap, unready]);
  useEffect(() => () => {
    if (readyCue.current) clearTimeout(readyCue.current);
  }, []);
}
