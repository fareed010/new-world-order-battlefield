import { Saira } from 'next/font/google';

/**
 * The menu's lettering once more, from the member of the family whose digits can all be of one width (hud.css .hud-figure).
 * Not preloaded: the menu, which has the battle's page ready, would fetch it for nothing.
 */
export const figureFont = Saira({ variable: '--font-figure', subsets: ['latin'], axes: ['wdth'], display: 'swap', preload: false });
