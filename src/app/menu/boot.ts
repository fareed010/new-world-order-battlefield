/**
 * What the menu must know before its first paint, read by a script in the root layout: whether the title moment has
 * been seen, and whose picture stands behind it. MainMenu takes both over once React runs.
 */
import { PLAYABLE_NATION_ORDER } from '@/config/countryFacts';
import { localStore } from '@/lib/localStore';
import { PROFILE_KEY } from '@/lib/profile';

export const PANELS = ['campaign', 'multiplayer', 'nation', 'battlefield'] as const;
export type PanelId = (typeof PANELS)[number];

const SEEN_KEY = 'rts.menu.seen';

/** The title moment has been shown on this device. */
export const menuSeen = localStore<boolean>(SEEN_KEY, () => false, (raw) => (typeof raw === 'boolean' ? raw : null));

type StillShape = 'wide' | 'tall';
export const stillOf = (nation: string, shape: StillShape): string => `url(/menu/${nation}-${shape}.webp)`;

/** `menu-seen` skips the title moment; the two pictures are what menu.css shows until React knows the nation. */
export const MENU_BOOT_SCRIPT = `try{var h=document.documentElement,n=JSON.parse(localStorage.getItem(${JSON.stringify(PROFILE_KEY)})||"{}").favouriteNation;if(localStorage.getItem(${JSON.stringify(SEEN_KEY)})==="true"||${JSON.stringify(PANELS)}.indexOf(location.hash.slice(1))>=0)h.dataset.menuSeen="";if(${JSON.stringify(PLAYABLE_NATION_ORDER)}.indexOf(n)>=0){h.style.setProperty("--still-wide","url(/menu/"+n+"-wide.webp)");h.style.setProperty("--still-tall","url(/menu/"+n+"-tall.webp)")}}catch(e){}`;
