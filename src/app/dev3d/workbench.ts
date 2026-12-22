/** Builds the battle and the world for /dev3d, then draws until stopped. */

import { DirectionalLight, Group, HemisphereLight, MathUtils } from 'three';
import { facingYaw, type CameraRig, type ModuleContext, type ModuleExports, type ModuleName } from '../play/[matchId]/game3d/contract';
import { ALL_MODULES, World3D, type ModuleLoaders } from '../play/[matchId]/game3d/World3D';
import { DevBattle } from './battle';
import { parseParams, type Dev3DParams } from './params';

/** Frames drawn once everything has loaded before the page counts as ready (texture uploads, first shadows). */
const SETTLE_FRAMES = 3;

/** `eye` / `look`: a camera that stands still, heights measured from the ground. */
function fixedCamera({ eye, look }: NonNullable<Dev3DParams['fixedCamera']>): ModuleExports<'camera'> {
  return {
    create: (ctx: ModuleContext): CameraRig => ({
      object: new Group(),
      flying: false,
      snap: () => {},
      dispose: () => {},
      update: ({ camera, view }) => {
        const ground = ctx.terrain;
        camera.position.set(eye[0], ground.heightAt(eye[0], eye[2]) + eye[1], eye[2]);
        camera.lookAt(look[0], ground.heightAt(look[0], look[2]) + look[1], look[2]);
        camera.updateMatrixWorld();
        view.focusX = look[0];
        view.focusZ = look[2];
        view.altitude = camera.position.y - ground.heightAt(look[0], look[2]);
        view.globeBlend = ctx.modules.globe?.blendAt(view.altitude) ?? 0;
      },
    }),
  };
}

export async function runWorkbench(container: HTMLElement, search: string, say: (text: string) => void, cancelled: () => boolean): Promise<() => void> {
  const params = parseParams(search);
  const battle = new DevBattle(params);
  await battle.runTo(params.tick, (tick) => say(`stepping: tick ${tick} / ${params.tick}`), cancelled);
  if (cancelled()) return () => battle.dispose();

  const loaders: { [N in ModuleName]?: ModuleLoaders[N] } = {};
  for (const n of params.modules) (loaders as Record<ModuleName, unknown>)[n] = ALL_MODULES[n];
  const { fixedCamera: fixed } = params;
  if (fixed) loaders.camera = () => Promise.resolve(fixedCamera(fixed));

  const world = new World3D({
    container,
    mapId: params.mapId,
    seed: params.matchSky ? params.seed : undefined,
    state: battle.sim.state,
    quality: params.quality,
    reducedMotion: params.reducedMotion,
    modules: loaders,
    scenes: params.scenes,
    onContextLost: () => (window.__error = 'WebGL context lost'),
  });
  window.__world = world;
  window.__battle = battle;
  window.__stats = () => ({ ...world.stats, tick: battle.tick, failed: [...world.failures.keys()] });

  let raf = 0;
  const stop = () => {
    cancelAnimationFrame(raf);
    world.dispose();
    battle.dispose();
  };
  try {
    battle.aimCommandView(container.clientWidth, container.clientHeight);
    world.view.mode = params.view;
    if (params.view === 'third' || params.view === 'first') {
      const unit = battle.followed();
      if (!unit) throw new Error(`view=${params.view}: the local nation has no unit at tick ${battle.tick}`);
      world.view.followId = unit.id;
      world.view.lookYaw = params.yaw === null ? facingYaw(unit.facing) : MathUtils.degToRad(params.yaw);
      world.view.lookPitch = MathUtils.degToRad(params.pitch);
    }
  } catch (e) {
    stop();
    throw e;
  }

  let settled = -1;
  void world.ready.then(() => {
    if (cancelled()) return;
    if (!world.modules.sky) {
      const sun = new DirectionalLight(0xffffff, 3);
      sun.position.copy(world.env.sunDirection);
      world.scene.add(sun, new HemisphereLight(0xbcd4ee, 0x5a4a38, 1.4));
    }
    world.modules.camera?.snap();
    settled = 0;
  });

  const hud = params.hud ?? !navigator.webdriver;
  let saidMs = 0;
  const draw = (now: number) => {
    raf = requestAnimationFrame(draw);
    battle.cam.viewW = container.clientWidth;
    battle.cam.viewH = container.clientHeight;
    world.render(battle.frame(now));
    if (settled >= 0 && settled < SETTLE_FRAMES && ++settled === SETTLE_FRAMES) window.__ready = true;
    if (now - saidMs < 250) return;
    saidMs = now;
    const s = window.__stats!();
    say(hud ? `tick ${s.tick}  ${s.fps.toFixed(0)} fps  ${s.cpuMs.toFixed(1)} ms  ${s.drawCalls} calls  ${(s.triangles / 1000).toFixed(0)}k tris${s.failed.length ? `  OFF: ${s.failed.join(', ')}` : ''}` : '');
  };
  raf = requestAnimationFrame(draw);
  return stop;
}
