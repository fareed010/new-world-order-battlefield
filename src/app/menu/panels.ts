/**
 * Which panel is open over the scene. It lives in the address (`/#campaign`), so the browser's and the phone's Back
 * close it, a battle returns to it, and it can be linked to.
 */
import { useSyncExternalStore } from 'react';
import { PANELS, type PanelId } from './boot';

export const panelOf = (hash: string): PanelId | null => PANELS.find((p) => `#${p}` === hash) ?? null;

const listeners = new Set<() => void>();
const notify = () => {
  for (const l of listeners) l();
};
/** This page put the open panel's entry into the history, so Back leads to the menu. */
let pushed = false;

function onPop(): void {
  pushed = false;
  notify();
}

function subscribe(fn: () => void): () => void {
  if (listeners.size === 0) {
    window.addEventListener('popstate', onPop);
    window.addEventListener('hashchange', onPop);
  }
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
    if (listeners.size > 0) return;
    window.removeEventListener('popstate', onPop);
    window.removeEventListener('hashchange', onPop);
  };
}

const here = () => window.location.pathname + window.location.search;

/** Opens a panel, or puts it in the place of the open one. */
export function openPanel(id: PanelId): void {
  if (panelOf(window.location.hash)) window.history.replaceState(null, '', `${here()}#${id}`);
  else {
    window.history.pushState(null, '', `${here()}#${id}`);
    pushed = true;
  }
  notify();
}

export function closePanel(): void {
  if (pushed) return window.history.back();
  window.history.replaceState(null, '', here());
  notify();
}

export const usePanel = (): PanelId | null =>
  useSyncExternalStore(
    subscribe,
    () => panelOf(window.location.hash),
    () => null,
  );
