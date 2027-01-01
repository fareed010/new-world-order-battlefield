/**
 * The real conflict behind World Crisis, for the card on its choosing screen. Display only: the simulation never reads it, so it
 * stands outside src/config/theatre, which is hashed.
 *
 * It names a real war, so it keeps the rules of docs/country-facts.md: every line has a source, both sides' words are given as
 * theirs, no politicians, no operation names, nobody's death, no side is the villain. `src/engine/__checks__/tone.ts` and
 * `scripts/checkDocs.ts` refuse the words for that; whether a line is fair and true a person has to judge. And `npm run preflight` warns when `asOf` is older than REAL_CRISIS_FRESH_DAYS: read the news again, correct the lines, move the date.
 */

export interface SourcedLine {
  text: string;
  /** Who reported it. */
  source: string;
  url: string;
}

/** The day on which every line below was last compared with its source. */
export const REAL_CRISIS_AS_OF = '2027-01-01';
export const REAL_CRISIS_FRESH_DAYS = 30;

export const REAL_CRISIS_TITLE = 'The real crisis';
export const REAL_CRISIS_NOTE = 'The game shows only the Gulf. What happens in it is invented.';

export const REAL_CRISIS: readonly SourcedLine[] = [
  {
    text: 'The United States and Israel began striking Iran on 28 February 2026. Iran answered with missiles and drones, also against US bases in Gulf states.',
    source: 'Council on Foreign Relations',
    url: 'https://www.cfr.org/global-conflict-tracker/conflict/confrontation-between-united-states-and-iran',
  },
  {
    text: 'Iran has in effect closed the Strait of Hormuz, which carried about a fifth of the world’s oil and gas. Some ships still pass along Oman’s coast.',
    source: 'Al Jazeera',
    url: 'https://www.aljazeera.com/news/2026/11/30/is-iran-carrying-out-double-tap-attacks-on-ships-passing-through-hormuz',
  },
  {
    text: 'With Pakistan as mediator, a ceasefire came on 8 April and a memorandum was signed on 17 June. By mid-July the two sides were fighting again.',
    source: 'Al Jazeera',
    url: 'https://www.aljazeera.com/news/2026/7/14/with-us-iran-trust-broken-again-can-pakistan-bring-them-back-to-talks',
  },
  {
    text: 'The United States blockades Iranian ports. Iran says it will not negotiate until the blockade and the sanctions end.',
    source: 'Reuters, in The Jerusalem Post',
    url: 'https://www.jpost.com/middle-east/iran-news/article-919585',
  },
  {
    text: 'UN inspectors of Iran’s nuclear programme say they cannot verify its stock of enriched uranium. Iran says inspections cannot go on in the current security situation.',
    source: 'Al Jazeera',
    url: 'https://www.aljazeera.com/news/2026/11/13/un-watchdog-calls-on-iran-to-reopen-nuclear-facilities-to-inspection',
  },
];
