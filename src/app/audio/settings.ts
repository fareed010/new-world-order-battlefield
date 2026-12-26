/**
 * Audio settings (volumes + mutes per bus), persisted in localStorage. Framework-free store with a
 * subscribe/getSnapshot pair for useSyncExternalStore. Client-only, cosmetic.
 */

export type BusId = 'master' | 'music' | 'sfx' | 'voice' | 'ui';
export const BUS_IDS: readonly BusId[] = ['master', 'music', 'sfx', 'voice', 'ui'];

export interface BusSetting {
  /** 0..1 */
  volume: number;
  muted: boolean;
}

export type AudioSettings = Readonly<Record<BusId, BusSetting>>;

const KEY = 'fc:audio:v1';
/** Pre-existing in-match mute toggle (game/audio.ts); honoured once as the initial master mute. */
const LEGACY_MUTE_KEY = 'rts:sfx-muted';

/** Sound starts muted (master): a player turns it on from the speaker button or with M. */
export const DEFAULT_SETTINGS: AudioSettings = {
  master: { volume: 0.8, muted: true },
  music: { volume: 0.5, muted: false },
  sfx: { volume: 0.8, muted: false },
  voice: { volume: 0.9, muted: false },
  ui: { volume: 0.6, muted: false },
};

let settings: AudioSettings = DEFAULT_SETTINGS;
/** Keep playing while the game window is not the focused window (default: pause). */
let background = false;
const BG_KEY = 'fc:audio:background';
let loaded = false;
const listeners = new Set<() => void>();

function clamp01(v: unknown, fallback: number): number {
  return typeof v === 'number' && Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : fallback;
}

function load(): void {
  if (loaded || typeof window === 'undefined') return;
  loaded = true;
  // Another tab changed the settings: follow it.
  window.addEventListener('storage', (e) => {
    if (e.key !== KEY && e.key !== BG_KEY) return;
    read();
    for (const l of listeners) l();
  });
  read();
}

function read(): void {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<Record<BusId, Partial<BusSetting>>>;
      const next = { ...DEFAULT_SETTINGS } as Record<BusId, BusSetting>;
      for (const id of BUS_IDS) {
        const p = parsed?.[id];
        next[id] = {
          volume: clamp01(p?.volume, DEFAULT_SETTINGS[id].volume),
          muted: typeof p?.muted === 'boolean' ? p.muted : DEFAULT_SETTINGS[id].muted,
        };
      }
      settings = next;
    } else if (localStorage.getItem(LEGACY_MUTE_KEY) === '0') {
      settings = { ...DEFAULT_SETTINGS, master: { ...DEFAULT_SETTINGS.master, muted: false } };
    }
    background = localStorage.getItem(BG_KEY) === '1';
  } catch {
    // storage blocked or corrupt: defaults
  }
}

function save(): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(settings));
  } catch {
    // ignore
  }
}

export function getAudioSettings(): AudioSettings {
  load();
  return settings;
}

export function getServerAudioSettings(): AudioSettings {
  return DEFAULT_SETTINGS;
}

export function subscribeAudioSettings(fn: () => void): () => void {
  load();
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function updateBus(id: BusId, patch: Partial<BusSetting>): void {
  load();
  const cur = settings[id];
  const next: BusSetting = {
    volume: patch.volume === undefined ? cur.volume : clamp01(patch.volume, cur.volume),
    muted: patch.muted === undefined ? cur.muted : patch.muted,
  };
  if (next.volume === cur.volume && next.muted === cur.muted) return;
  settings = { ...settings, [id]: next };
  save();
  for (const l of listeners) l();
}

/** Flip the master mute (M key, speaker shortcut). Returns the new muted state. */
export function toggleMasterMute(): boolean {
  const muted = !getAudioSettings().master.muted;
  updateBus('master', { muted });
  return muted;
}

/**
 * One tap from the speaker button while sound is off (playtest 7: a phone player had to open the
 * mixer and find the small Master toggle): unmute master, and restore an audible level when it was
 * dragged to 0.
 */
export function turnSoundOn(): void {
  const m = getAudioSettings().master;
  updateBus('master', { muted: false, ...(m.volume === 0 ? { volume: DEFAULT_SETTINGS.master.volume } : {}) });
}

export function muteSound(): void {
  updateBus('master', { muted: true });
}

export function getPlayInBackground(): boolean {
  load();
  return background;
}

export function setPlayInBackground(on: boolean): void {
  load();
  if (background === on) return;
  background = on;
  try {
    localStorage.setItem(BG_KEY, on ? '1' : '0');
  } catch {
    // ignore
  }
  for (const l of listeners) l();
}

/** Levels back to their defaults; the master mute stays as it is (polish loop 64: Reset muted a playing match). */
export function resetAudioSettings(): void {
  load();
  const muted = settings.master.muted;
  settings = { ...DEFAULT_SETTINGS, master: { ...DEFAULT_SETTINGS.master, muted } };
  background = false;
  save();
  try {
    localStorage.removeItem(BG_KEY);
  } catch {
    // ignore
  }
  for (const l of listeners) l();
}

/** Effective linear gain of a bus (0 when muted). Master is applied separately. */
export function busGain(s: AudioSettings, id: BusId): number {
  const b = s[id];
  if (b.muted) return 0;
  // Perceptual curve: sliders feel linear in loudness.
  return b.volume * b.volume;
}
