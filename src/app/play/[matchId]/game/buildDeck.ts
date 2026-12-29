import type { HudSnapshot, HudStructureButton, HudUnitButton } from './controller';

/**
 * The desktop build deck: which card sits in which tab, and in what order. One source for the cards the
 * player sees and the card a number key picks.
 */
export type DeckTab = 'structures' | 'defence' | 'infantry' | 'armour' | 'air_sea';

export const DECK_TABS: readonly { id: DeckTab; label: string }[] = [
  { id: 'structures', label: 'Structures' },
  { id: 'defence', label: 'Defence' },
  { id: 'infantry', label: 'Infantry' },
  { id: 'armour', label: 'Armour' },
  { id: 'air_sea', label: 'Air & Sea' },
];

/** Number keys reach this many cards; no tab may hold more (checked in __checks__/buildDeck.ts). */
export const DECK_MAX_CARDS = 9;

const TAB_OF_PRODUCER: Readonly<Record<string, DeckTab>> = {
  construction_yard: 'structures',
  barracks: 'infantry',
  war_factory: 'armour',
  airfield: 'air_sea',
  naval_yard: 'air_sea',
};

export type DeckCard = { kind: 'structure'; item: HudStructureButton } | { kind: 'unit'; item: HudUnitButton };

type DeckSource = Pick<HudSnapshot, 'structures' | 'unitGroups'>;

/** The tab's cards: those this seat's roles may use first, otherwise the fixed build order. */
export function deckCards(hud: DeckSource, tab: DeckTab): DeckCard[] {
  const cards: DeckCard[] =
    tab === 'structures' || tab === 'defence'
      ? hud.structures.filter((s) => (s.defence !== null) === (tab === 'defence')).map((item) => ({ kind: 'structure', item }))
      : hud.unitGroups.filter((g) => (TAB_OF_PRODUCER[g.producerType] ?? 'armour') === tab).flatMap((g) => g.units.map((item): DeckCard => ({ kind: 'unit', item })));
  return [...cards.filter((c) => c.item.permitted), ...cards.filter((c) => !c.item.permitted)];
}

/** The tab with what this building makes, or null when it makes nothing or this seat may use none of it. */
export function deckTabOfProducer(hud: DeckSource, typeId: string): DeckTab | null {
  const tab = TAB_OF_PRODUCER[typeId];
  return tab && deckTabUsable(hud, tab) ? tab : null;
}

/** False when another seat's roles hold every card in the tab. */
export function deckTabUsable(hud: DeckSource, tab: DeckTab): boolean {
  return deckCards(hud, tab).some((c) => c.item.permitted);
}

/** The tab after `tab` (before it with `step` -1) that this seat can use, itself when it is the only one. */
export function nextDeckTab(hud: DeckSource, tab: DeckTab, step: 1 | -1 = 1): DeckTab {
  const at = DECK_TABS.findIndex((t) => t.id === tab);
  for (let i = 1; i <= DECK_TABS.length; i++) {
    const t = DECK_TABS[(at + i * step + DECK_TABS.length) % DECK_TABS.length].id;
    if (deckTabUsable(hud, t)) return t;
  }
  return tab;
}

export function deckTabOf(hud: DeckSource, id: string): DeckTab | null {
  return DECK_TABS.find((t) => deckCards(hud, t.id).some((c) => c.item.id === id))?.id ?? null;
}

/** What the tab shows of the work behind it: how far the thing that is ready first has come, and whether all of it waits for funds. Null: nothing is made. */
export function tabWork(hud: DeckSource, tab: DeckTab): { share: number; waiting: boolean } | null {
  const work = deckCards(hud, tab).flatMap((c) => {
    const share = c.kind === 'structure' ? c.item.constructing : c.item.progress;
    return share === null ? [] : [{ share, left: (1 - share) * (c.item.buildSeconds ?? 1), waiting: c.kind === 'unit' && c.item.waitingForFunds }];
  });
  const going = work.filter((w) => !w.waiting);
  const [first] = (going.length ? going : work).sort((a, b) => a.left - b.left);
  return first ? { share: first.share, waiting: first.waiting } : null;
}

/** Units queue while short of funds; anything else that is refused stays refused. */
export function cardUsable(c: DeckCard): boolean {
  if (!c.item.permitted) return false;
  if (c.item.available) return true;
  return c.kind === 'unit' && c.item.reason === 'Insufficient funds' && c.item.producerId !== null;
}

/**
 * The structure to build first for a locked card: the first missing one its reason names that is not
 * itself locked, else the first it names ("Requires War Factory, Radar Dome").
 */
export function missingStructure(hud: DeckSource, c: DeckCard): string | null {
  const m = /^Requires (.+)$/.exec(c.item.reason ?? '');
  if (!m) return null;
  const named = m[1].split(/,\s*/).map((n) => hud.structures.find((s) => s.name === n)).filter((s): s is HudStructureButton => !!s);
  return (named.find((s) => s.available || s.reason === 'Insufficient funds') ?? named[0])?.id ?? null;
}

export type CursorMove = 'left' | 'right' | 'up' | 'down';

/** The card a gamepad is on: the one it was moved to while that is in the tab, else the first that can be built. */
export function cursorCard(cards: readonly DeckCard[], id: string | null): DeckCard | null {
  return cards.find((c) => c.item.id === id) ?? cards.find(cardUsable) ?? cards[0] ?? null;
}

/** One step over `n` cards laid out in `columns`. The edges hold, and down onto a short last row takes its last card. */
export function moveCursor(at: number, n: number, columns: number, move: CursorMove): number {
  if (move === 'left') return Math.max(0, at - 1);
  if (move === 'right') return Math.min(n - 1, at + 1);
  if (move === 'up') return at >= columns ? at - columns : at;
  const lastRow = Math.floor((n - 1) / columns);
  return Math.floor(at / columns) < lastRow ? Math.min(n - 1, at + columns) : at;
}
