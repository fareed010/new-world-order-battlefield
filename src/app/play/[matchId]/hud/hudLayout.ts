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

/** Large screens are looked at from as far away: there the command HUD grows with them. */
export const LARGE_QUERY = '(min-width: 1800px) and (min-height: 950px)';
export const HUGE_QUERY = '(min-width: 2400px) and (min-height: 1250px)';
export const HUD_SCALE = { normal: 1, large: 1.2, huge: 1.5 } as const;

export const HUD_GAP = 12;
export const MINIMAP_W = 240;
export const DECK_W = 560;
/** The top row (funds, alerts, players) and the bottom row (minimap, commands): what the camera keeps clear of. */
export const HUD_INSETS = { left: 0, right: 0, top: 72, bottom: 172 } as const;
/**
 * World Crisis: the height of a chair's cards under a lit step of two lines, and of the tabs over them for whoever holds more chairs.
 * The map of the theatre keeps clear of the whole deck. The room is reserved from the start and only grows with what is measured, so
 * that the map stands still while the lit step gets a second line or a weapon is chosen.
 */
export const CHAIR_DECK_H = 216;
export const CHAIR_TABS_H = 42;
/** The same on an upright phone, where the cards stand in two rows. */
export const CHAIR_DECK_PHONE_H = 262;
/** The phone HUD: the top row, and the bottom rows with something selected. */
export const PHONE_INSETS = { left: 0, right: 0, top: 56, bottom: 170 } as const;
export const PHONE_SIDEWAYS_INSETS = { left: 0, right: 0, top: 56, bottom: 116 } as const;
/** World Crisis on an upright phone: under the cards of the chair, whose height comes on top, the bottom row; over them one row with a line of talk and the button of the views. */
export const PHONE_CRISIS_INSETS = { left: 0, right: 0, top: 56, bottom: 58 + 54 } as const;
/**
 * On its side a phone has width to spare and no height: there the cards stand in a column at the left, and the lit step in the bottom row,
 * so that the whole theatre is seen beside them. The same while a place is chosen, or the map would move under the finger.
 */
export const CHAIR_COLUMN_W = 248;
export const PHONE_CRISIS_SIDEWAYS_INSETS = { left: 8 + CHAIR_COLUMN_W + 6, right: 68, top: 56, bottom: 56 } as const;
