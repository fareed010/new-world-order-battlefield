/** Runs in the page of check.ts --arms: every nation's own weapons fired one by one through the game's audio code, close by, and measured. */
import { firedAt, soundsOf, type Fired } from '@/app/arsenal';
import type { SlotId } from '@/app/arsenal/arms';
import { ROLES } from '@/app/arsenal/roles';
import { MATCH_PRELOAD, getAudio } from '@/app/audio/engine';
import type { Ear } from '@/app/audio/space';
import { updateBus } from '@/app/audio/settings';
import { ARSENALS, hasOwnArms } from '@/config/arsenal';
import { NEW_MATCH_RULES, getCountryTechTree, type PlayableCountryId } from '@/config/countries';
import type { DamageClass } from '@/config/units';
import { db, levelsOf, loudest } from './loudness';
import { Clock, RATE, breathe, centreOf, drive, offline, wav } from './page';

export interface ArmsSound {
  role: string;
  /** 'shared': what every nation without weapons of its own has. */
  nation: string;
  /** Of the loudest 0.4 s (LUFS). */
  loudness: number;
  centre: number;
  /** Level (dB) of each octave, in steps of 50 ms. */
  bands: number[][];
}

/** Seconds for each shot, and how much of them is compared. */
const EACH_S = 4;
const COMPARED_HOPS = 40;
const PREY: Partial<Record<SlotId, DamageClass>> = { rocket_trooper: 'heavy', heavy_tank: 'heavy', air_guard: 'air', attack_helicopter: 'heavy' };
const EAR: Ear = { x: 0, y: 1, z: 0, rightX: 0, rightZ: 1, lookX: 1, lookY: 0, lookZ: 0, near: 6, back: 0, aloft: 0, orbit: 0 };

async function renderArms(): Promise<{ rows: ArmsSound[]; pcm: string }> {
  const list: { role: string; nation: string; fired: Fired }[] = [];
  const nations = (Object.keys(ARSENALS) as PlayableCountryId[]).filter(hasOwnArms);
  for (const role of new Set(Object.values(ROLES)))
    for (const nation of nations) {
      const of = (nativeArms: boolean) => Object.values(getCountryTechTree(nation, null, { ...NEW_MATCH_RULES, nativeArms }).units).find((u) => ROLES[u.id as SlotId] === role && u.weapon);
      const unit = of(true);
      if (!unit?.weapon || !unit.native) continue;
      const at = PREY[unit.id as SlotId] ?? null;
      const shared = of(false);
      if (!list.some((l) => l.role === role) && shared?.weapon) list.push({ role, nation: 'shared', fired: firedAt(shared, shared.weapon, at) });
      list.push({ role, nation, fired: firedAt(unit, unit.weapon, at) });
    }
  const ctx = offline(list.length * EACH_S);
  updateBus('master', { muted: false });
  const audio = getAudio();
  audio.unlock();
  await Promise.all(MATCH_PRELOAD.map((id) => audio.load(id)));
  const clock = new Clock();
  clock.install(7);
  audio.setEar(EAR);
  let next = 0;
  const buffer = await drive(ctx, list.length * EACH_S, async (t) => {
    await clock.to(t);
    audio.setSurroundings(0, 1);
    if (next < list.length && t >= next * EACH_S + 0.1) for (const [sound, how] of soundsOf(list[next++].fired)) audio.playInWorld(sound, 4, 0, 0.3, how);
    await breathe();
  });
  const rows = list.map(({ role, nation }, i) => {
    const cut = [0, 1].map((c) => buffer.getChannelData(c).slice(i * EACH_S * RATE, (i + 1) * EACH_S * RATE));
    const levels = levelsOf(cut, RATE);
    return { role, nation, loudness: loudest(levels.k, 8), centre: centreOf(cut[0], RATE), bands: levels.bands.map((b) => Array.from(b.subarray(0, COMPARED_HOPS), db)) };
  });
  return { rows, pcm: wav([buffer.getChannelData(0), buffer.getChannelData(1)]) };
}

(window as unknown as { renderArms: typeof renderArms }).renderArms = renderArms;
