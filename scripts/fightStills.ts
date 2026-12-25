/**
 * The same scripted fight seen from the command view, in pictures and numbers: how large units are, how much of them trees
 * hide, how far they stand out from the ground, and what the picture costs.
 *
 *   npm run test:fight -- --out=dir             needs Chrome; about four minutes
 *     --only=noon,phone                           some of the scenes (SCENES below)
 *     --army=14                                   soldiers and vehicles of the player; a third as many allies join
 *
 * Every AI is silent; the armies are placed on open ground in the middle of the map and told to attack.
 */
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright-core';
import { seedFor, type Conditions } from '../src/lib/battleConditions';
import { GPU_ARGS, ORIGIN, ensureServer, ignoreHotUpdates, sleep } from './devServer';
import { installFight, type Reading } from './fightStillsProbe';
import { acquireLock } from './processLock';

const flag = (name: string) => process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
const OUT = flag('out');
const ARMY = Number(flag('army') ?? 14);
const GAP = 11;

interface Scene {
  size: readonly [number, number];
  map: string;
  when: Conditions;
  /** Ticks after the attack at which a picture is taken. */
  at: readonly number[];
  touch?: boolean;
  /** From this zoom instead of the one a battle opens at. */
  zoom?: number;
  /** Then once more after Space, which frames the whole fight. */
  framed?: boolean;
  /** From the seat of a tank in it. */
  seat?: boolean;
}
const SCENES: Readonly<Record<string, Scene>> = {
  noon: { size: [1440, 810], map: 'rus', when: { weather: 'clear', time: 'day' }, at: [60, 160, 300, 600], framed: true },
  large: { size: [1920, 1080], map: 'rus', when: { weather: 'clear', time: 'day' }, at: [160], framed: true },
  phone: { size: [390, 844], map: 'rus', when: { weather: 'clear', time: 'day' }, at: [160], touch: true, framed: true },
  dusk: { size: [1440, 810], map: 'rus', when: { weather: 'clear', time: 'evening' }, at: [160] },
  night: { size: [1440, 810], map: 'rus', when: { weather: 'clear', time: 'night' }, at: [160] },
  snow: { size: [1440, 810], map: 'rus', when: { weather: 'snow', time: 'day' }, at: [160] },
  desert: { size: [1440, 810], map: 'irn', when: { weather: 'clear', time: 'day' }, at: [160] },
  far: { size: [1440, 810], map: 'rus', when: { weather: 'clear', time: 'day' }, at: [600], zoom: 0.5 },
  seat: { size: [1440, 810], map: 'rus', when: { weather: 'clear', time: 'day' }, at: [100, 160, 240, 320], seat: true },
  upright: { size: [390, 844], map: 'rus', when: { weather: 'clear', time: 'day' }, at: [40, 100, 160, 240], touch: true, seat: true },
};

function rolls(): () => number {
  let a = 1;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return (t ^ (t >>> 14)) >>> 0;
  };
}

const say = (name: string, r: Reading) =>
  console.log(
    `${name.padEnd(12)} soldier ${r.footPx} px, vehicle ${r.machinePx} px (drawn x${r.drawn.foot}/x${r.drawn.machine}, picked x${r.boxed.foot}/x${r.boxed.machine}), camera ${r.height} up, ` +
      `${Math.round(r.shown * 100)}% not behind trees, contrast ${r.contrast}, ${Math.round(r.framed * 100)}% in the picture, ${r.own}+${r.allied} v ${r.enemy}, ${r.drawCalls} calls, ${(r.triangles / 1e6).toFixed(2)} M triangles, script ${r.cpuMs} ms`,
  );

async function main(): Promise<void> {
  if (OUT) mkdirSync(OUT, { recursive: true });
  const names = flag('only')?.split(',') ?? Object.keys(SCENES);
  const release = await acquireLock('shot', (pids) => console.log(`other browsers are running (pids ${pids.join(', ')}); waiting`));
  const faults: string[] = [];
  try {
    await ensureServer();
    const browser = await chromium.launch({ channel: 'chrome', headless: true, args: GPU_ARGS });
    try {
      for (const name of names) {
        const scene = SCENES[name];
        if (!scene) throw new Error(`no scene "${name}" (there are: ${Object.keys(SCENES).join(', ')})`);
        const [width, height] = scene.size;
        const context = await browser.newContext({ viewport: { width, height }, hasTouch: !!scene.touch, isMobile: !!scene.touch });
        const page = await context.newPage();
        page.on('pageerror', (e) => faults.push(`${name}: ${e.message}`));
        await ignoreHotUpdates(page);
        await page.addInitScript('globalThis.__name = (f) => f');
        await page.addInitScript(`localStorage.setItem('rts.graphics', '"high"')`);
        await page.addInitScript(installFight, seedFor(scene.map, scene.when, rolls()));
        await page.routeWebSocket(/^ws:\/\/localhost:8080/, () => undefined);
        const query = new URLSearchParams({ country: 'usa', map: scene.map, ai: 'russia:easy', partners: 'germany:easy', mode: 'locked', events: 'off' });
        await page.goto(`${ORIGIN}/skirmish?${query}`, { waitUntil: 'load' });
        await page.getByRole('button', { name: 'Start battle' }).click({ timeout: 60_000 });
        await page.waitForFunction('window.__fight.landed()', undefined, { timeout: 90_000 });
        await sleep(3500);
        await page.evaluate(`window.__fight.begin(${ARMY}, ${GAP})`);
        await page.evaluate(`window.__fight.look(${scene.zoom ?? null})`);
        await sleep(1200);
        await page.evaluate('window.__fight.charge()');
        if (scene.seat) {
          await page.evaluate('window.__fight.sit()');
          await sleep(2500);
          await page.evaluate('window.__fight.face()');
          // At the controls, so that shells take their time.
          await page.keyboard.press('KeyW', { delay: 250 });
        }
        for (const tick of scene.at) {
          await page.evaluate(`window.__fight.until(${tick})`);
          if (OUT) await page.screenshot({ path: path.join(OUT, `${name}-${tick}.jpg`), type: 'jpeg', quality: 82 });
          if (scene.seat) console.log(`${name} ${tick}: ${await page.evaluate('window.__fight.danger()')}`);
          else say(`${name} ${tick}`, (await page.evaluate('window.__fight.read()')) as Reading);
        }
        if (scene.framed) {
          // The key itself where there is one; a phone has only the alert to press.
          if (scene.touch) await page.evaluate('window.__fight.frame()');
          else await page.keyboard.press('Space');
          await sleep(1600);
          if (OUT) await page.screenshot({ path: path.join(OUT, `${name}-framed.jpg`), type: 'jpeg', quality: 82 });
          say(`${name} Space`, (await page.evaluate('window.__fight.read()')) as Reading);
        }
        await context.close();
      }
    } finally {
      await browser.close();
    }
  } catch (e) {
    faults.push(e instanceof Error ? e.message : String(e));
  } finally {
    await release();
  }
  if (faults.length) console.error(`FAIL\n${[...new Set(faults)].map((f) => `  ${f}`).join('\n')}`);
  process.exit(faults.length ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
