import { PLAYABLE_COUNTRY_IDS } from '@/config/countries';

const NUMBER_WORDS = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve'];

/**
 * The number of nations a player can pick today, as a capitalised word ("Five"), so headings and the
 * link preview stay true as more become playable. Shared by the launcher and opengraph-image.
 */
export const PLAYABLE_COUNT_WORD = NUMBER_WORDS[PLAYABLE_COUNTRY_IDS.length] ?? String(PLAYABLE_COUNTRY_IDS.length);

/** "nation" or "nations" for PLAYABLE_COUNT_WORD. */
export const PLAYABLE_NATIONS_NOUN = PLAYABLE_COUNTRY_IDS.length === 1 ? 'nation' : 'nations';
