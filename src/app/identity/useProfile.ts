'use client';

import { useSyncExternalStore } from 'react';
import { getProfileSnapshot, getServerProfile, subscribeProfile, type Profile } from '@/lib/profile';
import { career, type Career } from '@/lib/career';
import { getServerHistory, loadHistory, subscribeHistory, type HistoryEntry } from '@/lib/history';
import { getServerContacts, loadContacts, subscribeContacts, type Contacts } from '@/lib/contacts';

/** The local profile (UI data only; docs/player-flows.md section 5). */
export function useProfile(): Profile {
  return useSyncExternalStore(subscribeProfile, getProfileSnapshot, getServerProfile);
}

export function useHistory(): HistoryEntry[] {
  return useSyncExternalStore(subscribeHistory, loadHistory, getServerHistory);
}

export function useCareer(): Career {
  return useSyncExternalStore(career.subscribe, career.get, () => career.initial);
}

export function useContacts(): Contacts {
  return useSyncExternalStore(subscribeContacts, loadContacts, getServerContacts);
}
