/**
 * Slurs, sexual insults and threats are replaced by *** in chat lines and call signs of every room (docs/theatre-design.md,
 * section 5). English only, and only a first line of defence: a player can also mute anybody. The list lives here alone.
 *
 * Words are compared after folding case, accents, digits used as letters, stretched letters and letters set apart by
 * spaces. Three kinds of entry, because ordinary words contain ugly ones (fire retardant, rapeseed, Scunthorpe):
 */
/** The word is exactly this, or its plural. */
const WHOLE = [
  'fag', 'coon', 'spic', 'spick', 'paki', 'gook', 'chink', 'kike', 'dyke', 'tranny', 'trannie', 'homo', 'negro', 'negroe', 'wop', 'wog', 'abo', 'gypo',
  'retard', 'retarded', 'spaz', 'spastic', 'mongoloid', 'rape', 'raped', 'rapist', 'raping', 'whore', 'slut', 'cum', 'twat', 'wank', 'kys', 'kkk',
  'pedo', 'paedo', 'heil', 'jap', 'nazi', 'cock', 'pussy', 'pussie',
];
/** The word begins with it. */
const STARTS = [
  'cunt', 'wetback', 'raghead', 'towelhead', 'sandnig', 'cameljock', 'goatfuck', 'beaner', 'golliwog', 'darkie', 'zipperhead', 'shemale', 'dickhead', 'cocksuck',
  'pedophil', 'paedophil', 'wanker', 'bitch', 'bastard', 'arsehole', 'asshole', 'jizz', 'blowjob', 'siegheil',
];
/** Anywhere in the word. */
const INSIDE = ['nigger', 'nigga', 'faggot', 'fuck', 'whitepower', 'killyourself', 'killurself', 'hangyourself', 'gaschamber'];
/** Several words in a row, folded. */
const PHRASES = [
  ['kill', 'yourself'], ['kill', 'urself'], ['kill', 'ur', 'self'], ['kill', 'your', 'self'], ['hang', 'yourself'], ['hang', 'urself'], ['go', 'die'],
  ['know', 'where', 'you', 'live'], ['white', 'power'], ['sieg', 'heil'],
];

const WHOLE_SET: ReadonlySet<string> = new Set(WHOLE.flatMap((w) => [w, `${w}s`]));
const SWAPS: Readonly<Record<string, string>> = { '0': 'o', '3': 'e', '4': 'a', '5': 's', '7': 't', '8': 'b', '9': 'g', '@': 'a', $: 's', '!': 'i', '+': 't' };
const WORD = /[\p{L}\p{M}\p{N}@$!+*]+/gu;

/** Lower-case plain letters; `one`: what a 1 or | stands for. */
function fold(word: string, one: 'i' | 'l'): string {
  const plain = word.normalize('NFKD').toLowerCase().replace(/!+$/, '');
  return plain.replace(/[^a-z]/g, (c) => (c === '1' ? one : (SWAPS[c] ?? '')));
}

/** Every reading of a word: 1 as i or l, and stretched letters as two or one. */
function readings(word: string): string[] {
  const out = new Set<string>();
  for (const one of ['i', 'l'] as const) {
    const w = fold(word, one);
    out.add(w);
    out.add(w.replace(/(.)\1{2,}/g, '$1$1'));
    out.add(w.replace(/(.)\1{2,}/g, '$1'));
  }
  return [...out];
}

function isBad(word: string): boolean {
  // Only digits and signs: a number or a mark, not a word.
  if (!/\p{L}/u.test(word)) return false;
  return readings(word).some((w) => WHOLE_SET.has(w) || STARTS.some((s) => w.startsWith(s)) || INSIDE.some((s) => w.includes(s)));
}

/** `text` with every bad word replaced by ***. */
export function filterWords(text: string): string {
  const words = [...text.matchAll(WORD)].map((m) => ({ at: m.index, end: m.index + m[0].length, text: m[0] }));
  const bad: { at: number; end: number }[] = words.filter((w) => isBad(w.text));
  const folded = words.map((w) => fold(w.text, 'i'));
  for (let i = 0; i < words.length; i++) {
    for (const p of PHRASES) if (p.every((w, k) => folded[i + k] === w)) bad.push({ at: words[i].at, end: words[i + p.length - 1].end });
    // Letters set apart: f u c k, f.u.c.k
    let end = i;
    while (end < words.length && words[end].text.length === 1) end++;
    if (end - i >= 3 && isBad(words.slice(i, end).map((w) => w.text).join(''))) bad.push({ at: words[i].at, end: words[end - 1].end });
    if (end > i) i = end - 1;
  }
  let out = '';
  let from = 0;
  for (const b of bad.sort((a, c) => a.at - c.at || c.end - a.end)) {
    if (b.at < from) continue;
    out += `${text.slice(from, b.at)}***`;
    from = b.end;
  }
  return out + text.slice(from);
}
