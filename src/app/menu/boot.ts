/**
 * What the menu must know before its first paint, read by a script in the root layout: whether the title moment has
 * been seen, and whose picture stands behind it. MainMenu takes both over once React runs.
 */
import { PLAYABLE_NATION_ORDER } from '@/config/countryFacts';
import { localStore } from '@/lib/localStore';
import { PROFILE_KEY } from '@/lib/profile';
import type { StillShape } from './scene/poster';
import type { MenuNation } from './scene/posters';
import { TALL_MEDIA, stillUrl } from './scene/stills';

export const PANELS = ['crisis', 'campaign', 'multiplayer', 'nation', 'battlefield'] as const;
export type PanelId = (typeof PANELS)[number];

const SEEN_KEY = 'rts.menu.seen';

/** The title moment has been shown on this device. */
export const menuSeen = localStore<boolean>(SEEN_KEY, () => false, (raw) => (typeof raw === 'boolean' ? raw : null));

/** A nation's still as menu.css takes it. */
export const stillOf = (nation: MenuNation, shape: StillShape): string => `url(${stillUrl(nation, shape)})`;

/** The boot script's picture, for a nation chosen since. */
export function showPictures(nation: MenuNation): void {
  for (const shape of ['wide', 'tall'] as const) document.documentElement.style.setProperty(`--still-${shape}`, stillOf(nation, shape));
}

/** The title says "press any key" from the first paint, and React listens later: a press in between is kept on the page, for takeEarlyPress. Once "Start without sound" was asked for, no other press turns the sound on. */
const KEEP_EARLY_PRESS = `var k=function(e){if(document.querySelector('.menu[data-stage="boot"]')&&(e.type==="click"?e.target.closest(".menu-start, [data-quiet]"):!(e.metaKey||e.ctrlKey||e.altKey||e.key==="Shift"||e.key==="Tab"))&&h.dataset.menuPressed!=="quiet")h.dataset.menuPressed=e.target.closest("[data-quiet]")?"quiet":"sound"};if(!("menuSeen" in h.dataset)){addEventListener("keydown",k,true);addEventListener("click",k,true)}`;

/** How the title was answered before anything listened, or null. Asked once. */
export function takeEarlyPress(): 'sound' | 'quiet' | null {
  const { dataset } = document.documentElement;
  const pressed = dataset.menuPressed;
  delete dataset.menuPressed;
  return pressed === 'sound' || pressed === 'quiet' ? pressed : null;
}

/** `menu-seen` skips the title moment; the two pictures are what menu.css shows until React knows the nation; the one the front page needs is fetched ahead of its stylesheet. */
export const MENU_BOOT_SCRIPT = `try{var h=document.documentElement,n=JSON.parse(localStorage.getItem(${JSON.stringify(PROFILE_KEY)})||"{}").favouriteNation;if(localStorage.getItem(${JSON.stringify(SEEN_KEY)})==="true"||${JSON.stringify(PANELS)}.indexOf(location.hash.slice(1))>=0)h.dataset.menuSeen="";${KEEP_EARLY_PRESS};if(${JSON.stringify(PLAYABLE_NATION_ORDER)}.indexOf(n)>=0){h.style.setProperty("--still-wide","url(/menu/"+n+"-wide.webp)");h.style.setProperty("--still-tall","url(/menu/"+n+"-tall.webp)")}else n="usa";if(location.pathname==="/"){var l=document.createElement("link");l.rel="preload";l.as="image";l.fetchPriority="high";l.href="/menu/"+n+(matchMedia(${JSON.stringify(TALL_MEDIA)}).matches?"-tall.webp":"-wide.webp");document.head.append(l)}}catch(e){}`;
