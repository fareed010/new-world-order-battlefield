/**
 * Where the desktop HUD sits, in CSS px. One place, because the camera has to know what the panels
 * cover (GameController.setInsets) and the toasts have to miss them.
 */

/** Below this the match uses the phone HUD (hud/Phone*.tsx). Pairs with the `wide:` variant in globals.css. */
export const NARROW_QUERY = '(max-width: 1023px), (max-height: 599px)';
/** Below this the top row has no room for the views' long names. */
export const TIGHT_QUERY = '(max-width: 1359px)';
/** Below this the command bar stacks above the minimap: beside it there is no room left next to the deck. */
export const STACK_QUERY = '(max-width: 1279px)';

export const HUD_GAP = 12;
export const MINIMAP_W = 240;
export const DECK_W = 560;
/** The top row (funds, alerts, players) and the bottom row (minimap, commands): what the camera keeps clear of. */
export const HUD_INSETS = { left: 0, right: 0, top: 72, bottom: 172 } as const;
/** The phone HUD: the top row, and the bottom rows with something selected. */
export const PHONE_INSETS = { left: 0, right: 0, top: 56, bottom: 170 } as const;
export const PHONE_SIDEWAYS_INSETS = { left: 0, right: 0, top: 56, bottom: 116 } as const;
