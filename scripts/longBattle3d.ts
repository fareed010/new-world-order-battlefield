/**
 * Fifteen minutes of a four-nation battle in 3D, judged by its frame rate.
 *
 *   npm run test:long              needs Chrome; about four minutes
 *     --costs                      also what each step of Auto (game3d/pacing.ts) and each part of the picture saves the
 *                                  graphics card, in the largest battle; the rate is not judged then
 *     --map=rus --seed=7 --minutes=15 --size=1440x810 --quality=auto
 *     --cpu=4                      a processor this many times slower (Chrome's throttle), as on a weak laptop
 *     --shots=dir                  a picture of every minute
 *
 * Four hard AIs fight; seed 7 lasts 17 minutes, most others 12 to 14, with up to 200 units (--seed=6 --minutes=13). Between the minutes of the match the simulation runs as fast as it can; at each full minute
 * the camera stands over the thickest of the player's own units and the match runs at its real speed for three seconds.
 * Fails when any of those comes below 45 frames a second, when a drawing program is built after the loading screen (warmup.ts), or on an error on the page.
 * Not part of check:all: other programs on the graphics card count against it, so it takes both browser slots.
 */
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { chromium, type Page } from 'playwright-core';
import { EFFORTS } from '../src/app/play/[matchId]/game3d/pacing';
import { GPU_ARGS, ORIGIN, ensureServer, ignoreHotUpdates, sleep } from './devServer';
import { installLongBattle, type LongBattle } from './longBattleProbe';
import { acquireLock } from './processLock';

const flag = (name: string) => process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
const MAP = flag('map') ?? 'rus';
const SEED = Number(flag('seed') ?? 7);
const MINUTES = Number(flag('minutes') ?? 15);
const [WIDTH, HEIGHT] = (flag('size') ?? '1440x810').split('x').map(Number);
const QUALITY = flag('quality') ?? 'auto';
const CPU = Number(flag('cpu') ?? 1);
const SHOTS = flag('shots');
const COSTS = process.argv.includes('--costs');
const TICKS_PER_MINUTE = 1200;
const LEAST_FPS = 45;
/** The armies are largest about here in the default match. */
const COSTS_AT_MINUTE = Math.min(6, MINUTES);

const ask = <T>(page: Page, run: string) => page.evaluate(`window.__long.${run}`) as Promise<T>;

async function main(): Promise<void> {
  if (SHOTS) mkdirSync(SHOTS, { recursive: true });
  // Both slots: a second browser on the same graphics card would be measured with the first.
  const waiting = (pids: readonly string[]) => console.log(`other browsers are running (pids ${pids.join(', ')}); waiting`);
  const slots = [await acquireLock('shot', waiting), await acquireLock('shot', waiting)];
  const faults: string[] = [];
  const t0 = performance.now();
  try {
    await ensureServer();
    const browser = await chromium.launch({ channel: 'chrome', headless: true, args: GPU_ARGS });
    try {
      const page = await browser.newPage({ viewport: { width: WIDTH, height: HEIGHT } });
      page.on('pageerror', (e) => faults.push(`on the page: ${e.message}`));
      await ignoreHotUpdates(page);
      await page.addInitScript('globalThis.__name = (f) => f');
      await page.addInitScript(`localStorage.setItem('rts.graphics', ${JSON.stringify(JSON.stringify(QUALITY))})`);
      await page.addInitScript(installLongBattle, SEED);
      await page.routeWebSocket(/^ws:\/\/localhost:8080/, () => undefined);
      await page.goto(`${ORIGIN}/skirmish?${new URLSearchParams({ country: 'usa', map: MAP, ai: 'russia:hard,china:hard,iran:hard', mode: 'ffa' })}`, { waitUntil: 'load' });
      await page.getByRole('button', { name: 'Start battle' }).click({ timeout: 30_000 });
      await page.waitForFunction('window.__long.landed()', undefined, { timeout: 60_000 });
      await sleep(3000);
      const quality = await ask<string>(page, 'begin()');
      let lowest = Infinity;
      let late: string[] = [];
      const cdp = await page.context().newCDPSession(page);
      const slowBy = (rate: number) => cdp.send('Emulation.setCPUThrottlingRate', { rate });
      for (let minute = 1; minute <= MINUTES; minute++) {
        const s = await ask<ReturnType<LongBattle['state']> & { finished: boolean }>(page, `skipTo(${minute * TICKS_PER_MINUTE})`);
        if (s.finished) throw new Error(`the match ended after ${(s.tick / TICKS_PER_MINUTE).toFixed(1)} minutes: choose another --seed`);
        await ask(page, 'stand()');
        await slowBy(CPU);
        // On a slow processor Auto needs a few windows to find its step.
        await sleep(CPU > 1 ? 6000 : 1200);
        const p = await ask<Awaited<ReturnType<LongBattle['watch']>>>(page, 'watch(3000)');
        await slowBy(1);
        lowest = Math.min(lowest, p.fps);
        console.log(`${String(minute).padStart(2)} min  ${String(p.fps).padStart(3)} fps (95% of frames within ${p.p95} ms, worst ${p.worst}), ${s.units} units, ${p.near} near the camera, step ${p.step} of Auto (${quality}), ${p.drawCalls} calls, ${(p.triangles / 1e6).toFixed(2)} M triangles, script ${p.cpuMs} ms`);
        if (!COSTS && p.fps < LEAST_FPS) faults.push(`minute ${minute}: ${p.fps} frames a second`);
        if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `minute-${minute}.jpg`), type: 'jpeg', quality: 75 });
        // Before the costs: hiding parts of the picture one by one builds programs that no battle needs.
        late = await ask<string[]>(page, 'late()');
        if (COSTS && minute === COSTS_AT_MINUTE) {
          for (const [name, ms] of await ask<[string, number][]>(page, `costs(${JSON.stringify(EFFORTS)})`)) console.log(`    ${ms.toFixed(2).padStart(6)} ms  ${name}`);
          break;
        }
      }
      console.log(`drawing programs built after the loading screen: ${late.length}`);
      if (late.length) faults.push(`built after the loading screen, where each may stop the picture: ${late.join(', ')} (game3d/warmup.ts)`);
      console.log(`lowest ${lowest} fps; ${((performance.now() - t0) / 1000).toFixed(0)} s`);
    } finally {
      await browser.close();
    }
  } catch (e) {
    faults.push(e instanceof Error ? e.message : String(e));
  } finally {
    await Promise.all(slots.map((release) => release()));
  }
  if (faults.length) console.error(`FAIL\n${[...new Set(faults)].map((f) => `  ${f}`).join('\n')}`);
  else console.log('PASS');
  process.exit(faults.length ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
