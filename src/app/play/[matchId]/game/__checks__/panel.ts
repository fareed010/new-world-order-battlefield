/** A panel looked at and pressed without a page: the stand-in player (standIn.ts) and the checks of the orders line use it. */
import * as React from 'react';

export type Props = Record<string, unknown>;
export interface Pressable {
  label: string;
  tone: string;
  press: () => void;
}

/** React's hooks for one component called as a function, kept from one call to the next. */
export class Panel {
  private cells: unknown[] = [];
  private at = 0;
  private dirty = false;
  /** Everything it said when it was last looked at. */
  words = '';
  /** What it said on screen: the line, unless the whole list is open. */
  line = '';
  /** Every button on screen, pressable or not. */
  shown: string[] = [];
  /** What it passes on to the seat of a unit, where it does. */
  told: Props | null = null;
  constructor(private readonly component: (props: never) => unknown, private readonly list: boolean) {}

  private cell<T>(make: () => T): { value: T } {
    const i = this.at++;
    return (this.cells[i] ??= { value: make() }) as { value: T };
  }

  private readonly hooks = {
    useState: (init: unknown) => {
      const c = this.cell(() => (typeof init === 'function' ? (init as () => unknown)() : init));
      return [c.value, (next: unknown) => {
        const v = typeof next === 'function' ? (next as (old: unknown) => unknown)(c.value) : next;
        if (!Object.is(v, c.value)) this.dirty = true;
        c.value = v;
      }];
    },
    useEffect: (run: () => void, deps?: unknown[]) => {
      const c = this.cell<unknown[] | null>(() => null);
      const old = c.value;
      c.value = deps ?? [];
      if (!old || !deps || deps.some((d, i) => !Object.is(d, old[i]))) this.after.push(run);
    },
  };
  private after: (() => void)[] = [];

  look(props: Props): Pressable[] {
    const internals = (React as unknown as Record<string, { H: unknown }>).__CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE;
    let tree: unknown;
    do {
      this.dirty = false;
      this.at = 0;
      this.after = [];
      const before = internals.H;
      internals.H = this.hooks;
      try {
        tree = this.component(props as never);
      } finally {
        internals.H = before;
      }
    } while (this.dirty);
    for (const run of this.after) run();
    const out: Pressable[] = [];
    const text = (n: unknown): string => (Array.isArray(n) ? n.map(text).join('') : typeof n === 'string' || typeof n === 'number' ? String(n) : text2(n));
    const text2 = (n: unknown): string => (React.isValidElement(n) ? text((n.props as Props).children) : '');
    this.line = '';
    this.shown = [];
    const walk = (n: unknown): void => {
      if (Array.isArray(n)) return n.forEach(walk);
      if (typeof n === 'string' || typeof n === 'number') this.line += n;
      if (!React.isValidElement(n)) return;
      const p = n.props as Props;
      if (typeof p.onOrder === 'function' && 'status' in p) this.told = p;
      if (!this.list && String(p.className ?? '').split(' ').includes('hidden')) return;
      const label = n.type === 'button' && p['data-tone'] ? text(p.children).replace(/\s+/g, ' ').trim() : null;
      if (label !== null) this.shown.push(label);
      if (label !== null && !p.disabled && typeof p.onClick === 'function') out.push({ label, tone: String(p['data-tone']), press: p.onClick as () => void });
      walk(p.children);
    };
    walk(tree);
    this.words = text(tree);
    return out;
  }
}
