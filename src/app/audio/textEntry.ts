/** Inputs that never take typed text (sliders, switches, checkboxes...): M still toggles mute there. */
const NON_TEXT_INPUT = /^(range|checkbox|radio|button|submit|reset|color|file|image)$/i;

/** A focused element that takes typed text, where M must type an 'm' rather than toggle mute. */
export function isTextEntry(t: { tagName: string; isContentEditable?: boolean; type?: string }): boolean {
  if (t.isContentEditable) return true;
  if (t.tagName === 'TEXTAREA' || t.tagName === 'SELECT') return true;
  if (t.tagName === 'INPUT') return !NON_TEXT_INPUT.test(t.type ?? 'text');
  return false;
}
