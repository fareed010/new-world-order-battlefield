/**
 * Where a name of the war map stands: on the first of its places that is free, in its full words, and in fewer where no place holds
 * those. It keeps its place while that stays free, so that a badge passing by does not make it jump. Pure but for its memory.
 */

/** After so long a name looks for a better place again. */
const REST_MS = 8_000;

interface Berth {
  words: number;
  place: number;
  sinceMs: number;
}
/** Offers a place, by its number, for some words; the answer is where on the screen that is. */
export type Places = (words: string, place: number) => readonly [x: number, y: number];

export class Berths {
  private readonly held = new Map<string, Berth>();

  /** `count`: how many of the places are good for these words. `write` says false where the words have no room. Returns where they stand now, or null. */
  put(id: string, words: readonly string[], count: (words: string) => number, places: Places, nowMs: number, write: (words: string, x: number, y: number) => boolean): readonly [x: number, y: number] | null {
    const attempt = (w: number, i: number): readonly [number, number] | null => {
      const at = places(words[w], i);
      return write(words[w], at[0], at[1]) ? at : null;
    };
    const was = this.held.get(id);
    if (was && was.words < words.length && was.place < count(words[was.words]) && nowMs - was.sinceMs < REST_MS) {
      const at = attempt(was.words, was.place);
      if (at) return at;
    }
    for (let w = 0; w < words.length; w++)
      for (let i = 0; i < count(words[w]); i++) {
        const at = attempt(w, i);
        if (!at) continue;
        this.held.set(id, { words: w, place: i, sinceMs: nowMs });
        return at;
      }
    this.held.delete(id);
    return null;
  }
}
