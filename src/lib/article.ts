/** Names said with a vowel first: 'Airfield', and letters read out one by one, as in 'MCV' ('SAM' is a word, 'M1A2' is not). */
const VOWEL_FIRST = /^(?:[AEIOaeio]|[Uu](?!ni|[A-Z])|[FHLMNRSX](?:\d|[^AEIOUa-z\s]+(?![A-Za-z])))/;

/** "an Airfield", "a Radar Dome", "an MCV": a name with its indefinite article. Every such text goes through here. */
export function withArticle(name: string): string {
  return `${VOWEL_FIRST.test(name) ? 'an' : 'a'} ${name}`;
}
