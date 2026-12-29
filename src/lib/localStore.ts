/**
 * A typed, SSR-safe localStorage key with a cached snapshot and change listeners (also fired by the
 * `storage` event, so two tabs agree). Framework-free: React reads it with useSyncExternalStore.
 *
 * A missing key, malformed JSON or a value the validator rejects is (re)written with the default, so
 * a generated default (e.g. a call sign) stays stable; reads never throw and never notify listeners.
 * Nothing here ever leaves the device (docs/player-flows.md D2).
 */
export interface LocalStore<T> {
  get(): T;
  /** `raw` from outside as this store would keep it; null when it is something else. */
  parse(raw: unknown): T | null;
  set(next: T): void;
  update(fn: (prev: T) => T): void;
  reset(): void;
  subscribe(fn: () => void): () => void;
  /** The default (also the server snapshot). */
  readonly initial: T;
}

export function localStore<T>(key: string, fallback: () => T, validate: (raw: unknown) => T | null): LocalStore<T> {
  const initial = fallback();
  let cache: T | null = null;
  const listeners = new Set<() => void>();
  let wired = false;

  const read = (): T => {
    if (typeof window === 'undefined') return initial;
    try {
      const raw = window.localStorage.getItem(key);
      if (raw !== null) {
        const v = validate(JSON.parse(raw));
        if (v !== null) return v;
      }
    } catch {
      /* malformed: reset below */
    }
    const d = fallback();
    try {
      window.localStorage.setItem(key, JSON.stringify(d));
    } catch {
      /* storage unavailable */
    }
    return d;
  };

  const emit = () => {
    for (const l of listeners) l();
  };

  const store: LocalStore<T> = {
    initial,
    parse: validate,
    get() {
      if (typeof window === 'undefined') return initial;
      cache ??= read();
      return cache;
    },
    set(next) {
      cache = next;
      try {
        window.localStorage.setItem(key, JSON.stringify(next));
      } catch {
        /* storage unavailable: keep the in-memory value */
      }
      emit();
    },
    update(fn) {
      store.set(fn(store.get()));
    },
    reset() {
      try {
        window.localStorage.removeItem(key);
      } catch {
        /* ignore */
      }
      cache = null;
      emit();
    },
    subscribe(fn) {
      listeners.add(fn);
      if (!wired && typeof window !== 'undefined') {
        wired = true;
        window.addEventListener('storage', (e) => {
          if (e.key !== key && e.key !== null) return;
          cache = null;
          emit();
        });
      }
      return () => listeners.delete(fn);
    },
  };
  return store;
}

/** A point in time as Date.now() gives it; 0 for anything else. */
export const validTime = (v: unknown): number => (Number.isFinite(v) && (v as number) >= 0 && (v as number) <= 8.64e15 ? (v as number) : 0);

export const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

let blocked: boolean | null = null;
/**
 * The browser refuses localStorage (site data blocked, a SecurityError getter, a full quota): nothing
 * set through localStore survives a reload. Probed once per page; false on the server.
 */
export function storageBlocked(): boolean {
  if (typeof window === 'undefined') return false;
  if (blocked === null) {
    try {
      const probe = 'rts.storage-probe';
      window.localStorage.setItem(probe, '1');
      window.localStorage.removeItem(probe);
      blocked = false;
    } catch {
      blocked = true;
    }
  }
  return blocked;
}
