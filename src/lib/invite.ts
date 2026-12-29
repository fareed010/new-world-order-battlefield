/**
 * Invite links (docs/player-flows.md D8, D10): `${origin}/join/CODE`, plus `?team=<nation>` to share the
 * inviter's nation (without it friends lead a nation of their own). Copy / share locally; nothing
 * is sent anywhere but the clipboard or the platform share sheet.
 */
import { getCountry, isPlayableCountryId } from '@/config/countries';
import type { CountryId } from '@/shared/types';
import { showToast } from '@/app/toasts/toastStore';

const OPEN_INVITE_KEY = 'rts.openInvite';
export const ROOM_CODE_RE = /^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{5}$/;

/** 'team': friends join the inviter's nation. 'versus': they lead their own. */
export type InviteMode = 'team' | 'versus';

export function inviteUrl(code: string, team: CountryId | null = null): string {
  return `${window.location.origin}/join/${encodeURIComponent(code)}${team ? `?team=${encodeURIComponent(team)}` : ''}`;
}

/** The nation a link's `team` value names, or null when it names none that can be joined. */
export function parseTeam(raw: string | null | undefined): CountryId | null {
  return raw && isPlayableCountryId(raw) ? raw : null;
}

export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

/**
 * Copy the room's invite link; the toast names the friend when copied from contacts. `quietFail`: no
 * toast when the copy fails (the caller opens the lobby's InviteSheet, whose Copy runs in a fresh
 * gesture: a copy after network waits fails on Safari / Firefox, polish loop 64).
 */
export async function copyInvite(code: string, friend?: string, opts: { quietFail?: boolean; team?: CountryId | null } = {}): Promise<boolean> {
  const url = inviteUrl(code, opts.team);
  const ok = await copyText(url);
  if (!ok && opts.quietFail) return false;
  showToast(
    ok
      ? { title: friend ? `Invite link for ${friend} copied` : 'Invite link copied', body: opts.team ? `Whoever opens it joins you in ${getCountry(opts.team).name}.` : 'Whoever opens it leads their own nation in this room.', tone: 'ok' }
      : { title: 'Could not copy the link', body: url, tone: 'warning', durationMs: 10_000 },
  );
  return ok;
}

/** navigator.share when the platform has it, else copy. */
export async function shareInvite(code: string, team: CountryId | null = null): Promise<void> {
  if (typeof navigator.share === 'function') {
    try {
      await navigator.share({ title: 'New World Order Battlefield room', url: inviteUrl(code, team) });
      return;
    } catch {
      /* cancelled or unavailable: fall back to copying */
    }
  }
  await copyInvite(code, undefined, { team });
}

/** Ask the lobby to open its InviteSheet once for this room (Play with friends / Create briefing). */
export function requestInviteSheet(code: string, mode: InviteMode = 'team') {
  try {
    sessionStorage.setItem(OPEN_INVITE_KEY, `${code}:${mode}`);
  } catch {
    /* ignore */
  }
}

/** The mode to open with, once per requested room; null when nothing was asked for. */
export function takeInviteSheetRequest(code: string): InviteMode | null {
  try {
    const [room, mode] = (sessionStorage.getItem(OPEN_INVITE_KEY) ?? '').split(':');
    if (room !== code) return null;
    sessionStorage.removeItem(OPEN_INVITE_KEY);
    return mode === 'versus' ? 'versus' : 'team';
  } catch {
    return null;
  }
}
