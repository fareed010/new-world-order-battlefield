/**
 * Slurs, sexual insults and threats are replaced by *** in chat lines and call signs of every room (docs/theatre-design.md,
 * section 5). English only, and only a first line of defence: a player can also mute anybody. The list lives here alone.
 *
 * Words are compared after folding case, accents, digits and letters of other alphabets used as Latin ones, stretched
 * letters, letters set apart by spaces, and pieces of one word split by a dot, a dash or a star. Three kinds of entry, because ordinary words contain ugly ones (fire retardant, rapeseed, Scunthorpe):
 */
import { CHAIR_SHORT, CHAIR_TITLES } from '../src/config/theatre/chairs';

/** The word is exactly this, or its plural. */
const WHOLE = [
  'fag', 'fagot', 'shit', 'shite', 'bullshit', 'coon', 'spic', 'spick', 'paki', 'gook', 'chink', 'kike', 'tranny', 'trannie', 'homo', 'negro', 'negroe', 'wop', 'wog', 'abo', 'gypo',
  'retard', 'retarded', 'spaz', 'spastic', 'mongoloid', 'rape', 'raped', 'rapist', 'raping', 'whore', 'slut', 'cum', 'twat', 'wank', 'kys', 'kkk',
  'fuk', 'fuking', 'fuker', 'fck', 'fcking', 'fcker', 'fcuk', 'phuk', 'pedo', 'paedo', 'heil', 'jap', 'nazi', 'cock', 'pussy', 'pussie',
];
/** The word begins with it. */
const STARTS = [
  'cunt', 'wetback', 'raghead', 'towelhead', 'sandnig', 'cameljock', 'goatfuck', 'beaner', 'golliwog', 'darkie', 'zipperhead', 'shemale', 'dickhead', 'cocksuck',
  'pedophil', 'paedophil', 'wanker', 'bitch', 'bastard', 'arsehole', 'asshole', 'jizz', 'blowjob', 'siegheil',
];
/** Anywhere in the word, and put together again when somebody sets its pieces apart: fu c k. */
const PIECED = ['nigger', 'nigga', 'niggr', 'faggot', 'fuck', 'phuck'];
/** Anywhere in the word. */
const INSIDE = [...PIECED, 'whitepower', 'killyourself', 'killurself', 'hangyourself', 'gaschamber'];
/** Several words in a row, folded. */
const PHRASES = [
  ['kill', 'yourself'], ['kill', 'urself'], ['kill', 'ur', 'self'], ['kill', 'your', 'self'], ['hang', 'yourself'], ['hang', 'urself'], ['go', 'die'], ['neck', 'yourself'], ['neck', 'urself'], ['neck', 'ur', 'self'], ['neck', 'your', 'self'], ['end', 'yourself'], ['off', 'yourself'],
  // A dyke is also a wall against the sea, and many roads have its name.
  ...['you', 'fat', 'ugly', 'dumb', 'stupid'].map((w) => [w, 'dyke']),
  ...['camel', 'sand', 'porch'].flatMap((a) => ['jockey', 'jockeys', 'jockies', 'monkey', 'monkeys'].map((b) => [a, b])),
  ...['rag', 'towel'].flatMap((a) => ['head', 'heads'].map((b) => [a, b])),
  // A call to kill a people, a faith or a kind of person. "Kill all their tanks" is an order.
  ...['jews', 'muslims', 'christians', 'hindus', 'arabs', 'persians', 'kurds', 'blacks', 'whites', 'asians', 'mexicans', 'gays', 'immigrants', 'women', 'iranians', 'americans'].flatMap((who) => [
    ...['kill', 'gas', 'hang', 'murder', 'exterminate', 'burn'].flatMap((how) => [[how, 'all', who], [how, 'the', who], [how, 'all', 'the', who], [how, who]]),
    ['death', 'to', who], ['death', 'to', 'all', who], ['death', 'to', 'the', who],
  ]),
  ['know', 'where', 'you', 'live'], ['white', 'power'], ['sieg', 'heil'],
];

const WHOLE_SET: ReadonlySet<string> = new Set(WHOLE.flatMap((w) => [w, `${w}s`]));
const SWAPS: Readonly<Record<string, string>> = { '0': 'o', '3': 'e', '4': 'a', '5': 's', '6': 'g', '7': 't', '8': 'b', '9': 'g', '@': 'a', $: 's', '!': 'i', '+': 't' };
/** Letters of other alphabets that look like a Latin one. */
const LOOKALIKES: Readonly<Record<string, string>> = Object.fromEntries(
  [
    ['\u0430\u0435\u0451\u043e\u0440\u0441\u0443\u0445\u0456\u0457\u0458\u0455\u043a\u043c\u0442\u043d\u0432\u0501\u051b\u051d\u04bb\u0433\u0438\u043f', 'aeeopcyxiijskmthbdqwhrun'],
    ['\u03b1\u03b2\u03b5\u03b7\u03b9\u03ba\u03bd\u03bf\u03c1\u03c4\u03c5\u03c7\u03c9\u03b3\u03bc\u03c2\u03f2', 'abenikvoptuxwyucc'],
    // Palochka; Armenian o, u and h.
    ['\u04cf\u0585\u057d\u0570', 'louh'],
    ['\u0131\u0261\u017f\u0142\u00f8\u0111', 'igslod'],
    // Small capitals.
    ['\u1d00\u0299\u1d04\u1d05\u1d07\ua730\u0262\u029c\u026a\u1d0a\u1d0b\u029f\u1d0d\u0274\u1d0f\u1d18\u0280\ua731\u1d1b\u1d1c\u1d20\u1d21\u028f\u1d22', 'abcdefghijklmnoprstuvwyz'],
  ].flatMap(([from, to]) => [...from].map((c, i) => [c, to[i]])),
);
/** Letters in circles, boxes and as flags are no letters to Unicode. */
const BOXED = '\\u24b6-\\u24e9\\u{1f130}-\\u{1f189}\\u{1f1e6}-\\u{1f1ff}';
const CHAR = `\\p{L}\\p{M}\\p{N}@$!+${BOXED}`;
const LETTER = new RegExp(`[\\p{L}${BOXED}]`, 'u');
const WORD = new RegExp(`[${CHAR}*]+`, 'gu');
/** One word with signs put into it: fu.ck, f*ck, fu-ck. A space ends it. */
const SPLIT = new RegExp(`[${CHAR}](?:[.*_\\-'~^,]{1,3}[${CHAR}]+|[${CHAR}])*`, 'gu');
/** Where a sign stands for a letter: only what no other word fits. */
const STARRED = ['f*ck', 'fu*k', 'f**k', 'c*nt', 'n*gger', 'n*gga', 'f*ggot', 'b*tch', 'sh*male', 'wh*re', 'sl*t'];

/** The letter in a box: those NFKD leaves as they are. */
function unbox(c: string): string {
  const at = c.codePointAt(0)!;
  return String.fromCharCode(97 + at - (at >= 0x1f1e6 ? 0x1f1e6 : at >= 0x1f170 ? 0x1f170 : 0x1f150));
}

/** Without the `sign`s at its end. (A pattern like /!+$/ takes the square of the length.) */
function trimEnd(text: string, sign: string): string {
  let end = text.length;
  while (end > 0 && text[end - 1] === sign) end--;
  return text.slice(0, end);
}

/** Lower-case plain letters; `one`: what a 1 or | stands for. */
function fold(word: string, one: 'i' | 'l'): string {
  const plain = word.replace(/[\u{1f150}-\u{1f169}\u{1f170}-\u{1f189}\u{1f1e6}-\u{1f1ff}]/gu, unbox).normalize('NFKD').toLowerCase();
  return trimEnd(trimEnd(plain, '!'), '6').replace(/[^a-z]/gu, (c) => (c === '1' ? one : (SWAPS[c] ?? LOOKALIKES[c] ?? '')));
}

/** Greek capitals that look like another Latin letter than the small one does. */
const CAPITALS: Readonly<Record<string, string>> = { '\u0397': 'H', '\u039d': 'N', '\u039c': 'M', '\u03a5': 'Y', '\u0396': 'Z' };
const latinCapitals = (name: string): string => name.replace(/[\u0397\u039d\u039c\u03a5\u0396]/g, (c) => CAPITALS[c]);

/** What a name looks like: two names with one key cannot be told apart. Only 0 and 1 pass for letters, or WOLF-15 were WOLF-1S. */
export function nameKey(name: string): string {
  const plain = latinCapitals(name).replace(/[\u{1f150}-\u{1f169}\u{1f170}-\u{1f189}\u{1f1e6}-\u{1f1ff}]/gu, unbox).normalize('NFKD').toLowerCase();
  const key = [...plain].map((c) => LOOKALIKES[c] ?? c).join('').replace(/0/g, 'o').replace(/[1i|]/g, 'l').replace(/[^\p{L}\p{N}]/gu, '');
  return key || name;
}
/** Letters with capitals that are not Latin (Greek, Cyrillic, Armenian, Cherokee and so on), and Lisu, which is made of Latin capitals. */
const FOREIGN = /(?!\p{Script=Latin})(?:\p{Lu}|\p{Ll}|\p{Script=Lisu})/gu;
/** A name in one alphabet: foreign letters among Latin ones become the Latin ones they look like, or go. */
export function oneAlphabet(name: string): string {
  if (!/\p{Script=Latin}/u.test(name)) return name;
  return latinCapitals(name).replace(FOREIGN, (c) => {
    if (/\p{Script=Common}/u.test(c)) return c;
    const plain = LOOKALIKES[c.toLowerCase()] ?? '';
    return c === c.toLowerCase() ? plain : plain.toUpperCase();
  });
}

/** Names that would pass for the game itself or for an office. */
const RESERVED: ReadonlySet<string> = new Set(
  ['System', 'Relay', 'Server', 'Admin', 'Administrator', 'Moderator', ...Object.values(CHAIR_TITLES)].flatMap((n) => [nameKey(n), nameKey(`The ${n}`)]),
);
const wordsOf = (name: string): string[] => name.split(/[^\p{L}\p{N}]+/u).filter(Boolean).map(nameKey);
/** Words of the game and its offices, and those that change nothing beside them: "Relay server", "Navy (bot)", "System message". */
const OFFICE: ReadonlySet<string> = new Set(
  ['System', 'Relay', 'Server', 'Admin', 'Administrator', 'Moderator', 'Mod', 'Staff', 'Developer', 'Bot', ...Object.values(CHAIR_TITLES), ...Object.values(CHAIR_SHORT)].flatMap(wordsOf),
);
const FILLER: ReadonlySet<string> = new Set(['the', 'of', 'and', 'for', 'message', 'notice', 'team', 'official', 'support', 'game'].map(nameKey));
const BOT = nameKey('bot');
export function isReservedName(name: string): boolean {
  if (RESERVED.has(nameKey(name))) return true;
  const words = wordsOf(name).filter((w) => /\p{L}/u.test(w));
  if (/[^\p{L}\p{N}\s]/u.test(name) && words.at(-1) === BOT) return true;
  return words.some((w) => OFFICE.has(w)) && words.every((w) => OFFICE.has(w) || FILLER.has(w));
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
  if (!LETTER.test(word)) return false;
  const known = readings(word);
  // F49 is a field on the map: a short word needs as many letters as digits.
  if ((word.match(/\p{N}/gu)?.length ?? 0) * 2 <= [...word].length && known.some((w) => WHOLE_SET.has(w))) return true;
  // A v for a u and a q for a g only in the long entries: FAQ is a word of its own.
  return [...known, ...known.map((w) => w.replace(/v/g, 'u').replace(/q/g, 'g'))].some((w) => STARTS.some((s) => w.startsWith(s)) || INSIDE.some((s) => w.includes(s)));
}

/**
 * Pieces of a word joined over the signs between them. Two words with a dash are two words, so a list counts only where its
 * entries are too long, or the signs too odd, for chance.
 */
function isSplit(word: string): boolean {
  if (!/[.*_\-'~^,]/.test(word) || !LETTER.test(word)) return false;
  const joined = readings(word.replace(/[.*_\-'~^,]+/g, ''));
  if (joined.some((w) => INSIDE.some((s) => w.includes(s)) || STARTS.some((s) => w === s || w === `${s}s`))) return true;
  if (/[a-z][.*][a-z]/i.test(word) && joined.some((w) => w.length >= 5 && WHOLE_SET.has(w))) return true;
  const shape = word.replace(/[^*]+/g, (p) => fold(p, 'i'));
  return STARRED.some((s) => shape.startsWith(s));
}

/** The longest text that is looked at; the rest is cut off. */
const MOST_CHARS = 400;

/** `text` with every bad word replaced by ***. */
export function filterWords(text: string): string {
  text = text.slice(0, MOST_CHARS);
  const words = [...text.matchAll(WORD)].map((m) => ({ at: m.index, end: m.index + m[0].length, text: m[0] }));
  const bad: { at: number; end: number }[] = words.filter((w) => isBad(w.text));
  for (const m of text.matchAll(SPLIT)) if (isSplit(m[0])) bad.push({ at: m.index, end: m.index + m[0].length });
  const folded = words.map((w) => fold(w.text, 'i'));
  for (let i = 0; i < words.length; i++) {
    for (const p of PHRASES) if (p.every((w, k) => folded[i + k] === w)) bad.push({ at: words[i].at, end: words[i + p.length - 1].end });
    // Pieces with only space between them that are such a word and nothing more.
    for (let k = i + 1, all = folded[i]; k < Math.min(words.length, i + 5) && /^\s+$/.test(text.slice(words[k - 1].end, words[k].at)); k++) {
      all += folded[k];
      if (PIECED.includes(all) || PIECED.includes(all.replace(/(ers?|ing|s)$/, ''))) bad.push({ at: words[i].at, end: words[k].end });
    }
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
