'use client';

import { useSyncExternalStore } from 'react';
import { Tabs } from './controls';

export interface Part<T extends string> {
  id: T;
  label: string;
}

const subscribe = (fn: () => void) => {
  window.addEventListener('hashchange', fn);
  return () => window.removeEventListener('hashchange', fn);
};

/** The open part of a page: the one its address names (/settings#controls), else the first. */
export function usePart<T extends string>(parts: readonly Part<T>[]): T {
  const named = useSyncExternalStore(subscribe, () => location.hash.slice(1), () => '');
  return (parts.find((p) => p.id === named) ?? parts[0]).id;
}

export function PartTabs<T extends string>({ parts, label }: { parts: readonly Part<T>[]; label: string }) {
  const open = usePart(parts);
  const show = (id: T) => {
    history.replaceState(history.state, '', `#${id}`);
    window.dispatchEvent(new HashChangeEvent('hashchange'));
  };
  return <Tabs tabs={parts} open={open} onOpen={show} label={label} />;
}
