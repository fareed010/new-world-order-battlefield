/**
 * Runs in the browser page of theatre.ts: the same stretch of a World Crisis, heard from one of the places its player looks from, through the
 * game's own audio code.
 */
import { PerspectiveCamera } from 'three';
import { CRISIS_PRELOAD, MATCH_PRELOAD, getAudio } from '@/app/audio/engine';
import { updateBus } from '@/app/audio/settings';
import { DevBattle } from '@/app/dev3d/battle';
import { parseParams } from '@/app/dev3d/params';
import type { ModuleTypes, UnitPose, ViewState } from '@/app/play/[matchId]/game3d/contract';
import { flightAt, lastLeg, newPoint, spent } from '@/app/play/[matchId]/game3d/flightPath';
import { FrameBuilder } from '@/app/play/[matchId]/game3d/frame';
import { Soundstage } from '@/app/play/[matchId]/game3d/soundstage';
import { SUBTILES_PER_TILE } from '@/engine';
import { HOP_S, levelsOf, lufs } from './loudness';
import { Clock, RATE, STEMS, breathe, drive, offline, tap } from './page';

/** From the war map; from above the place where something is about to fall; and an own strike watched to its end. */
export type From = 'orbit' | 'target' | 'watch';
export interface Listening {
  seconds: number;
  /** The battlefield as it leaves the speakers, effects alone, second by second (LUFS). */
  levels: number[];
  /** The same, every tenth of a second. */
  tenths: number[];
  /** Everything that began to sound: what, and when (s). */
  starts: { id: string; at: number }[];
  /** Share of the time in which a siren is heard. */
  siren: number;
  /** When a strike that was watched came down (s). */
  blows: number[];
}

async function listen(search: string, from: From, seconds: number): Promise<Listening> {
  const params = parseParams(search);
  const battle = new DevBattle(params);
  await battle.runTo(params.tick, () => undefined, () => false);
  const clock = new Clock();
  const ctx = offline(seconds);
  updateBus('master', { muted: false });
  updateBus('music', { volume: 0 });
  updateBus('voice', { volume: 0 });
  const audio = getAudio();
  audio.unlock();
  await Promise.all([...MATCH_PRELOAD, ...CRISIS_PRELOAD].map((id) => audio.load(id)));
  const heard = tap(ctx, audio);
  clock.install(params.seed);
  let wails = 0;
  let frames = 0;
  let wailing = false;
  const hold = audio.holdInWorld.bind(audio);
  audio.holdInWorld = (key, id, ...rest) => {
    if (id === 'siren') wailing = true;
    hold(key, id, ...rest);
  };

  const camera = new PerspectiveCamera(50, 16 / 9, 0.1, 2000);
  const view: ViewState = { mode: 'command', followId: null, lookYaw: 0, lookPitch: 0, sight: 0, focusX: battle.sim.state.width / 2, focusZ: battle.sim.state.height / 2, altitude: 20, globeBlend: 0 };
  const frame = new FrameBuilder(camera, view, 'high');
  const pose = (id: number, out: UnitPose) => {
    const e = battle.sim.getEntity(id);
    if (!e || e.hp <= 0) return false;
    Object.assign(out, { x: e.x / SUBTILES_PER_TILE, z: e.y / SUBTILES_PER_TILE, y: 0, yaw: (e.facing * Math.PI) / 4 });
    return true;
  };
  const stage = new Soundstage({ modules: { units: { pose } } as unknown as Partial<ModuleTypes>, groundAt: () => 0, wind: { windX: 0.8, windZ: 0.4 } });
  const point = newPoint();
  const blows: number[] = [];
  let watched: { id: number; x: number; z: number; until: number } | null = null;
  let movedAt = -Infinity;

  const aim = (t: number) => {
    const { theatre } = frame;
    const { tick } = battle.sim.state;
    const coming = (own: boolean) => theatre!.flights.filter((f) => (f.side === theatre!.side) === own && f.phase === 'out' && spent(f.kind) && lastLeg(f)).sort((a, b) => a.legEnd - b.legEnd);
    view.orbit = null;
    if (from === 'orbit') {
      [view.altitude, view.globeBlend] = [420, 1];
      camera.position.set(view.focusX, 420, view.focusZ + 1);
    } else {
      if (from === 'watch') {
        if (watched && t > watched.until) watched = null;
        const next = watched ? undefined : coming(true).find((f) => f.kind !== 'drone' && f.legEnd - tick > 80 && f.legEnd - tick < 200);
        if (next) watched = { id: next.id, x: next.target.x + 0.5, z: next.target.y + 0.5, until: Infinity };
        if (watched && watched.until === Infinity) {
          const f = theatre!.flights.find((o) => o.id === watched!.id);
          if (!f) {
            blows.push(t);
            watched.until = t + 4.8;
          } else flightAt(f, tick, Infinity, point);
        }
        if (watched) {
          [view.focusX, view.focusZ] = [watched.x, watched.z];
          view.orbit = { x: watched.x, z: watched.z, yaw: 0, reach: 9, rise: 5 };
        }
      } else if (t - movedAt > 8) {
        const next = coming(false)[0] ?? coming(true)[0];
        if (next) [view.focusX, view.focusZ, movedAt] = [next.target.x + 0.5, next.target.y + 0.5, t];
      }
      [view.altitude, view.globeBlend] = [14, 0];
      camera.position.set(view.focusX, 14, view.focusZ + 12);
    }
    camera.lookAt(view.focusX, 0, view.focusZ);
    camera.updateMatrixWorld();
  };

  const buffer = await drive(ctx, seconds, async (t) => {
    await clock.to(t);
    frame.fill(battle.frame(performance.now()), 1600, 900, 1, null);
    aim(t);
    wailing = false;
    stage.update(frame, false);
    frames++;
    if (wailing) wails++;
    await breathe();
  });
  const out = levelsOf([0, 1].map((c) => buffer.getChannelData(STEMS.indexOf('out') * 2 + c)), RATE).k;
  const every = (s: number) => {
    const n = Math.round(s / HOP_S);
    return Array.from({ length: Math.floor(out.length / n) }, (_, i) => lufs(out.subarray(i * n, (i + 1) * n).reduce((a, b) => a + b, 0) / n));
  };
  return { seconds, levels: every(1), tenths: every(0.1), starts: heard.map((h) => ({ id: h.id, at: h.from })).sort((a, b) => a.at - b.at), siren: wails / Math.max(1, frames), blows };
}

(window as unknown as { listen: typeof listen }).listen = listen;
