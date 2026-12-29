/** Which lines of talk stand on the screen while a war goes on: the bots report all the time, and a person's word would be gone in a moment. */

/** So long a person's line is safe from anything the bots say; after that only the last one is, until somebody else speaks. */
const PERSON_MS = 10_000;
/** What nobody answered for so long is over. */
const LAST_MS = 45_000;

export interface TalkLine {
  key: string;
  /** Said by a person or in answer to one, not a report of a bot or the war itself. */
  person: boolean;
  /** When it came. */
  ms: number;
}

/** The `most` lines to show, oldest first, and one more while a question and its answer are both new. One place is always left to what is new. */
export function talkLines<T extends TalkLine>(said: readonly T[], now: number, most: number): T[] {
  const lines = [...said].sort((a, b) => a.ms - b.ms);
  const people = lines.filter((l) => l.person);
  const room = most + (people.filter((l) => now - l.ms < PERSON_MS).length > 1 ? 1 : 0);
  const held = people.filter((l, i) => now - l.ms < (i === people.length - 1 ? LAST_MS : PERSON_MS)).slice(-Math.max(1, room - 1));
  const shown = new Set(held);
  for (let i = lines.length - 1; i >= 0 && shown.size < room; i--) shown.add(lines[i]);
  return lines.filter((l) => shown.has(l));
}
