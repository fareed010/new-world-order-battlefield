/**
 * Player-facing copy for every relay error code, and where each error is shown
 * (docs/lobby-redesign.md section 8). Pure TS: no React, no DOM.
 */
import { FIND_PLAYERS } from '@/config/playNames';
import { TOO_MANY_BATTLES, type ErrorCode, type ErrorMsg } from '@/shared/types';

export type Placement = 'inline' | 'toast' | 'screen';
export type ErrorActionKind = 'retry' | 'reload' | 'home' | 'focus-board' | 'dismiss';
export interface ErrorCopy {
  title: string;
  body: string;
  action?: { label: string; kind: ErrorActionKind };
  placement: Placement;
  tone: 'error' | 'warning' | 'info';
}

export type ActionKind =
  | 'create'
  | 'join'
  | 'leaveRoom'
  | 'selectCountry'
  | 'claimRoles'
  | 'lock'
  | 'partner'
  | 'ready'
  | 'settings'
  | 'reorder'
  | 'kick'
  | 'chat';

/** The last lobby action this client sent (target: countryId for joins, settings field for host edits). */
export interface LastAction {
  kind: ActionKind;
  target?: string;
  at: number;
}

/** Numbers the copy needs, read from the lobby (never from the server's message text). */
export interface ErrorContext {
  seatCap?: number;
  minNations?: number;
  /** The reader hosts the room: copy that says "ask the host" speaks to them directly instead. */
  host?: boolean;
}

const something: ErrorCopy = {
  title: 'Something went wrong',
  body: 'Your last action was not accepted. Try again.',
  placement: 'toast',
  tone: 'error',
};
const unavailable: ErrorCopy = {
  title: 'Nation unavailable',
  body: 'This nation cannot be joined in this version.',
  placement: 'inline',
  tone: 'error',
};
const updateRequired: ErrorCopy = {
  title: 'Update required',
  body: "Your game version differs from the server's. Reload to update.",
  action: { label: 'Reload', kind: 'reload' },
  placement: 'screen',
  tone: 'error',
};

/** KICKED with removedBy 'wait': nobody removed him, the wait of the others was over. */
export const WAIT_OVER = {
  title: 'They went on without you',
  body: `The others were ready and waited a minute for you. Press ${FIND_PLAYERS} when you want to play.`,
};

export const ERROR_COPY: Record<ErrorCode, ErrorCopy> = {
  NATION_FULL: {
    title: 'Nation full',
    body: 'All {cap} seats were taken a moment ago. Pick another nation.',
    action: { label: 'Back to the board', kind: 'focus-board' },
    placement: 'inline',
    tone: 'error',
  },
  NATION_LOCKED: {
    title: 'Nation closed',
    body: 'Its first seat closed it to new commanders.',
    action: { label: 'Back to the board', kind: 'focus-board' },
    placement: 'inline',
    tone: 'error',
  },
  ROLE_TAKEN: {
    title: 'Role already claimed',
    body: 'Another commander claimed it first. Your other claims are unchanged.',
    placement: 'inline',
    tone: 'error',
  },
  ROLE_LIMIT: {
    title: 'Too many roles',
    body: 'Leave at least one role for each other commander in your nation.',
    placement: 'inline',
    tone: 'error',
  },
  NO_SPAWN: {
    title: 'No spawn left',
    body: 'This map has no free spawn. The host can pick a larger map.',
    placement: 'inline',
    tone: 'error',
  },
  MAP_TOO_SMALL: {
    title: 'Map too small',
    body: 'More nations than that map has spawns.',
    placement: 'inline',
    tone: 'error',
  },
  NOT_ENOUGH_NATIONS: {
    title: 'More nations needed',
    body: 'At least {min} nations must be in the battle. Join another nation or ask the host to add an AI nation.',
    placement: 'inline',
    tone: 'warning',
  },
  RATE_LIMITED: {
    title: 'Slow down',
    body: 'Too many actions in a few seconds. Wait a moment and try again.',
    placement: 'inline',
    tone: 'warning',
  },
  PARTNER_INELIGIBLE: {
    title: 'Partner unavailable',
    body: 'That partner is not available to your nation.',
    placement: 'inline',
    tone: 'error',
  },
  FORBIDDEN_ROLE: {
    title: 'President only',
    body: "Only your nation's President picks the partner.",
    placement: 'inline',
    tone: 'error',
  },
  NOT_HOST: { title: 'Host only', body: 'Only the host can change room orders.', placement: 'toast', tone: 'error' },
  NOT_READY: { title: 'Join a nation first', body: 'You need a nation for that.', placement: 'inline', tone: 'error' },
  WRONG_PHASE: { title: 'Room closed', body: 'The battle is already starting.', placement: 'toast', tone: 'info' },
  ROOM_NOT_FOUND: {
    title: 'Room not found',
    body: 'Check the 5-character code. The room may have closed.',
    placement: 'inline',
    tone: 'error',
  },
  ROOM_FULL: { title: 'Room full', body: 'This room has no free seat.', placement: 'inline', tone: 'error' },
  LISTING_GONE: { title: 'Room unavailable', body: 'That room just filled or closed.', placement: 'toast', tone: 'info' },
  KICKED: {
    title: 'Removed from the room',
    body: 'The host removed you from this room. You cannot rejoin it.',
    action: { label: 'Back to lobby', kind: 'dismiss' },
    placement: 'screen',
    tone: 'error',
  },
  VERSION_MISMATCH: updateRequired,
  PROTOCOL_MISMATCH: updateRequired,
  REJOIN_FAILED: {
    title: 'Seat no longer held',
    body: 'The battle moved on without you.',
    action: { label: 'Back to lobby', kind: 'dismiss' },
    placement: 'screen',
    tone: 'error',
  },
  SEAT_IN_USE: {
    title: 'Seat open elsewhere',
    body: 'This seat is still playing in another tab or window.',
    placement: 'toast',
    tone: 'info',
  },
  UNKNOWN_COUNTRY: unavailable,
  NOT_PLAYABLE: unavailable,
  BAD_MESSAGE: something,
  NOT_IN_ROOM: something,
};

/** Errors that end the lobby session and get a full screen (RemovedScreen). */
export const TERMINAL_CODES: ReadonlySet<ErrorCode> = new Set(['KICKED', 'VERSION_MISMATCH', 'PROTOCOL_MISMATCH', 'REJOIN_FAILED']);

/** DOM id of the place an action's errors appear next to. */
export function anchorForAction(last: LastAction | null): string | null {
  if (!last) return null;
  switch (last.kind) {
    case 'create':
      return 'entry-create';
    case 'join':
      return 'entry-join';
    case 'selectCountry':
      return last.target ? `join-${last.target}` : null;
    case 'claimRoles':
      return 'claim-roles';
    case 'lock':
      return 'lock';
    case 'partner':
      return 'partner';
    case 'ready':
      return 'ready';
    case 'settings':
    case 'reorder':
      return `host-${last.target ?? 'map'}`;
    case 'chat':
      return 'composer';
    default:
      return null;
  }
}

function fill(copy: ErrorCopy, ctx: ErrorContext): ErrorCopy {
  return {
    ...copy,
    body: copy.body.replace('{cap}', String(ctx.seatCap ?? 4)).replace('{min}', String(ctx.minNations ?? 2)),
  };
}

/** How the relay's message starts when a ready seat must stand down first (server/relay.ts; checked there). */
export const UNREADY_FIRST = 'Un-ready before';

/** Copy for an error plus the DOM id to show it at (null = toast or screen). */
export function placeError(err: ErrorMsg, last: LastAction | null, ctx: ErrorContext = {}): { copy: ErrorCopy; anchor: string | null } {
  let copy = fill(ERROR_COPY[err.code] ?? something, ctx);
  if (err.code === 'RATE_LIMITED' && last?.kind === 'chat') copy = { ...copy, body: 'Wait a few seconds before sending again.' };
  if (err.code === 'RATE_LIMITED' && err.message.startsWith(TOO_MANY_BATTLES))
    copy = { ...copy, title: 'Too many battles here', body: 'Your network has as many battles running as it may. Press Ready again when one of them has ended.' };
  if (err.code === 'NOT_ENOUGH_NATIONS' && ctx.host)
    copy = { ...copy, body: `At least ${ctx.minNations ?? 2} nations must be in the battle: add an AI nation (Add AI & deploy) or invite a friend.` };
  // The relay refuses nation, role and partner changes from a ready seat with the code it also uses for a
  // started match; 'The match is already starting' was simply untrue then.
  if (err.code === 'WRONG_PHASE' && err.message.startsWith(UNREADY_FIRST))
    copy = { title: 'You are ready', body: 'Stand down first, then make the change.', placement: 'inline', tone: 'info' };
  if (copy.placement !== 'inline') return { copy, anchor: null };
  let anchor: string | null;
  switch (err.code) {
    case 'ROLE_TAKEN':
    case 'ROLE_LIMIT':
      anchor = 'claim-roles';
      break;
    case 'PARTNER_INELIGIBLE':
    case 'FORBIDDEN_ROLE':
      anchor = 'partner';
      break;
    case 'NOT_ENOUGH_NATIONS':
      anchor = 'ready';
      break;
    case 'ROOM_NOT_FOUND':
    case 'ROOM_FULL':
      anchor = last?.kind === 'create' ? 'entry-create' : 'entry-join';
      break;
    case 'MAP_TOO_SMALL':
      anchor = last?.kind === 'settings' && last.target === 'ai' ? 'host-ai' : 'host-map';
      break;
    case 'NO_SPAWN':
      anchor = last?.kind === 'settings' ? `host-${last.target ?? 'ai'}` : anchorForAction(last);
      break;
    default:
      anchor = anchorForAction(last);
  }
  return { copy, anchor };
}
