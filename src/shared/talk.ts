/** The ready phrases of the talk wheel. The relay fills in the words, so a phrase can never carry anything else. */
export const QUICK_TEXT = {
  yes: 'Yes.',
  no: 'No.',
  wait: 'Wait for me.',
  ready: 'I am ready.',
  help: 'I need help here.',
  attack: 'Attack here.',
  cover: 'Cover this place.',
  launching: 'Launching now.',
  money: 'I need money.',
  thanks: 'Thank you.',
  well_done: 'Well done.',
  enemy_here: 'Enemy here.',
  peace: 'Let us talk peace.',
  careful: 'Save interceptors.',
} as const;
/** What a mark on the map says (MAP_MARKS in shared/types). */
export const MARK_TEXT = { look: 'Look here', attack: 'Strike here', defend: 'Defend this', danger: 'Danger', land: 'Land here' } as const;
export type QuickId = keyof typeof QUICK_TEXT;

export function isQuickId(v: unknown): v is QuickId {
  return typeof v === 'string' && Object.prototype.hasOwnProperty.call(QUICK_TEXT, v);
}
