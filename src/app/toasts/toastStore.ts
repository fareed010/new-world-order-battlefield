/**
 * App-wide toasts (docs/player-flows.md 7.7). Framework-free store: at most 3 visible, newest first,
 * 4 s by default, optional actions. React reads it through useSyncExternalStore (ToastHost).
 */
export type ToastTone = 'error' | 'warning' | 'info' | 'ok';

export interface ToastAction {
  label: string;
  onClick: () => void;
}

export interface ToastMsg {
  id: number;
  title: string;
  body?: string;
  tone: ToastTone;
  actions?: ToastAction[];
  /** ms on screen; 0 = until dismissed. */
  durationMs: number;
  /** No sound cue (the caller already played one). */
  silent?: boolean;
  /** A toast with the same key replaces the older one (e.g. repeated "Hold on a second"). */
  key?: string;
  /** Wall-clock deadline (Date.now ms): the toast shows a live "Ns left" after its body. */
  endsAt?: number;
}

export const MAX_TOASTS = 3;
export const TOAST_MS = 4000;

let toasts: readonly ToastMsg[] = [];
let seq = 0;
const listeners = new Set<() => void>();
const timers = new Map<number, ReturnType<typeof setTimeout>>();

function emit() {
  for (const l of listeners) l();
}

export function showToast(t: Omit<ToastMsg, 'id' | 'durationMs'> & { durationMs?: number }): number {
  const id = ++seq;
  const msg: ToastMsg = { ...t, id, durationMs: t.durationMs ?? (t.actions?.length ? 8000 : TOAST_MS) };
  const kept = toasts.filter((x) => !(t.key && x.key === t.key));
  for (const gone of toasts) if (!kept.includes(gone)) clearTimer(gone.id);
  const next = [msg, ...kept];
  for (const dropped of next.slice(MAX_TOASTS)) clearTimer(dropped.id);
  toasts = next.slice(0, MAX_TOASTS);
  startTimer(msg);
  emit();
  return id;
}

function startTimer(t: ToastMsg) {
  if (t.durationMs > 0 && typeof window !== 'undefined') timers.set(t.id, setTimeout(() => dismissToast(t.id), t.durationMs));
}

/**
 * While the pointer or the focus is on a toast it stays; afterwards it has its whole time again. An offer with a
 * deadline (`endsAt`) goes when that has passed: its buttons do nothing any more.
 */
export function holdToast(id: number, held: boolean) {
  const t = toasts.find((x) => x.id === id);
  if (!t || t.endsAt !== undefined) return;
  clearTimer(id);
  if (!held) startTimer(t);
}

function clearTimer(id: number) {
  const t = timers.get(id);
  if (t) clearTimeout(t);
  timers.delete(id);
}

export function dismissToast(id?: number) {
  if (id === undefined) return dismissAllToasts();
  clearTimer(id);
  const next = toasts.filter((t) => t.id !== id);
  if (next.length === toasts.length) return;
  toasts = next;
  emit();
}

/** Dismiss the toast(s) shown with `key` (e.g. an offer that was answered elsewhere). */
export function dismissToastKey(key: string) {
  for (const t of toasts) if (t.key === key) dismissToast(t.id);
}

export function dismissAllToasts() {
  for (const t of toasts) clearTimer(t.id);
  if (!toasts.length) return;
  toasts = [];
  emit();
}

export const toastStore = {
  subscribe(fn: () => void) {
    listeners.add(fn);
    return () => listeners.delete(fn);
  },
  getSnapshot: (): readonly ToastMsg[] => toasts,
  getServerSnapshot: (): readonly ToastMsg[] => EMPTY,
};
const EMPTY: readonly ToastMsg[] = [];

/**
 * Screens whose controls run along the bottom edge (the match's results card, with its "Commanders
 * in this battle" PIN row) ask the stack to sit at the top on desktop while they are open (playtest 6:
 * the 60 s regroup toast covered the PIN button). Returns the release function.
 */
let topHolds = 0;
const placementListeners = new Set<() => void>();
export function holdToastsTop(): () => void {
  topHolds++;
  for (const l of placementListeners) l();
  let released = false;
  return () => {
    if (released) return;
    released = true;
    topHolds--;
    for (const l of placementListeners) l();
  };
}
export const toastPlacementStore = {
  subscribe(fn: () => void) {
    placementListeners.add(fn);
    return () => placementListeners.delete(fn);
  },
  getSnapshot: (): boolean => topHolds > 0,
  getServerSnapshot: (): boolean => false,
};
