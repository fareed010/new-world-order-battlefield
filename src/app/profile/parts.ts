import type { Part } from '@/app/menu/parts';

export type ProfilePart = 'service' | 'insignia' | 'record' | 'contacts';
export const PROFILE_PARTS: readonly Part<ProfilePart>[] = [
  { id: 'service', label: 'Service' },
  { id: 'insignia', label: 'Insignia' },
  { id: 'record', label: 'Battles' },
  { id: 'contacts', label: 'Contacts' },
];
