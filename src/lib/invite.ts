/**
 * Invite links (docs/player-flows.md D8, D10): `${origin}/join/CODE`. Copy / share locally; nothing
 * is sent anywhere but the clipboard or the platform share sheet.
 */
import { showToast } from '@/app/toasts/toastStore';

const OPEN_INVITE_KEY = 'rts.openInvite';
export const ROOM_CODE_RE = /^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{5}$/;

export function inviteUrl(code: string): string {
  return `${window.location.origin}/join/${encodeURIComponent(code)}`;
}

async function copyText(text: string): Promise<boolean> {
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
export async function copyInvite(code: string, friend?: string, opts: { quietFail?: boolean } = {}): Promise<boolean> {
  const ok = await copyText(inviteUrl(code));
  if (!ok && opts.quietFail) return false;
  showToast(
    ok
      ? { title: friend ? `Invite link for ${friend} copied` : 'Invite link copied', body: 'Send it any way you like. It opens this briefing.', tone: 'ok' }
      : { title: 'Could not copy the link', body: inviteUrl(code), tone: 'warning', durationMs: 10_000 },
  );
  return ok;
}

/** navigator.share when the platform has it, else copy. */
export async function shareInvite(code: string): Promise<void> {
  if (typeof navigator.share === 'function') {
    try {
      await navigator.share({ title: 'Frontline Command briefing', url: inviteUrl(code) });
      return;
    } catch {
      /* cancelled or unavailable: fall back to copying */
    }
  }
  await copyInvite(code);
}

/** Ask the lobby to open its InviteSheet once for this room (Play with friends / Create briefing). */
export function requestInviteSheet(code: string) {
  try {
    sessionStorage.setItem(OPEN_INVITE_KEY, code);
  } catch {
    /* ignore */
  }
}

/** True once per requested room. */
export function takeInviteSheetRequest(code: string): boolean {
  try {
    if (sessionStorage.getItem(OPEN_INVITE_KEY) !== code) return false;
    sessionStorage.removeItem(OPEN_INVITE_KEY);
    return true;
  } catch {
    return false;
  }
}
