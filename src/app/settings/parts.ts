import type { Part } from '@/app/menu/parts';

export type SettingsPart = 'audio' | 'graphics' | 'gameplay' | 'controls' | 'commander' | 'data';
export const SETTINGS_PARTS: readonly Part<SettingsPart>[] = [
  { id: 'audio', label: 'Audio' },
  { id: 'graphics', label: 'Graphics' },
  { id: 'gameplay', label: 'Gameplay' },
  { id: 'controls', label: 'Controls' },
  { id: 'commander', label: 'Commander' },
  { id: 'data', label: 'Data' },
];
