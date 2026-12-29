/** The land fetched ahead of a battle (warm.ts): one survey for one battle, whether its files arrive before the battle asks for the ground or after; the sharp Earth last, for a World Crisis; a phone waits until its player means it. */
import assert from 'node:assert/strict';
import { getMapDefinition } from '@/config/maps';
import { loadMapDefinition } from '@/engine/map';

let surveys = 0;
class Survey {
  constructor() {
    surveys++;
  }
  postMessage(): void {}
  terminate(): void {}
}
/** The files of a land on their way, by land. */
const onTheWay = new Map<string, (() => void)[]>();
const arrived = { blob: async () => new Blob() };
/** Everything asked for, in order. */
const asked: string[] = [];
const sharpEarth = () => asked.filter((url) => /^\/geo\/earth\/(day-4k|night|clouds|normal|ocean)\.webp$/.test(url));
/** Lands that were called off while they came. */
const stopped = new Set<string>();
const slowly = (url: string, { signal }: { signal?: AbortSignal } = {}) => {
  asked.push(url);
  const land = /^\/geo\/maps\/(\w+)\//.exec(url)?.[1];
  if (!land) return Promise.resolve(arrived);
  signal?.addEventListener('abort', () => stopped.add(land));
  return new Promise((resolve) => onTheWay.set(land, [...(onTheWay.get(land) ?? []), () => resolve(arrived)]));
};
const canvas = { getContext: () => ({ getExtension: () => null, getParameter: () => 'a card' }) };
const nothing = () => {};
let phone = false;
const machine: { deviceMemory?: number; hardwareConcurrency: number } = { deviceMemory: 4, hardwareConcurrency: 8 };
Object.defineProperty(globalThis, 'navigator', { value: machine });
Object.assign(globalThis, {
  Worker: Survey,
  fetch: slowly,
  window: { matchMedia: () => ({ matches: phone }), addEventListener: nothing, localStorage: { getItem: () => null, setItem: nothing } },
  document: { addEventListener: nothing, removeEventListener: nothing, hidden: false, createElement: () => canvas },
});
/** What only a bundler can read. */
for (const kind of ['.css', '.webp', '.png', '.jpg']) require.extensions[kind] = (module, file) => void (module.exports = { src: file });

const wait = setTimeout;
/** Only the menu's own delays are skipped; the minute it keeps a survey for never ends here. */
globalThis.setTimeout = ((run: () => void, ms = 0) => wait(run, ms > 10_000 ? 2 ** 30 : 0).unref()) as unknown as typeof setTimeout;
async function until(what: string, ok: () => boolean): Promise<void> {
  for (let i = 0; !ok(); i++) {
    assert(i < 2000, `never: ${what}`);
    await new Promise((r) => wait(r, 10));
  }
}
const settled = () => new Promise((r) => wait(r, 100));

async function main(): Promise<void> {
  const { warmBattle } = await import('../warm');
  const { takeSurvey } = await import('@/app/play/[matchId]/game3d/terrain/ahead');
  const { surveyJob } = await import('@/app/play/[matchId]/game3d/terrain/job');
  // Its code is there, as in a menu that has been open for a moment: how long that takes is not what this looks at.
  await import('@/app/play/[matchId]/game3d/terrain');
  type Land = 'gulf' | 'gbr' | 'deu' | 'irn' | 'usa' | 'chn' | 'bra' | 'aus';
  /** The battle asks for its ground; true = the menu's survey is there for it. */
  const battleGetsIt = async (id: Land) => {
    const ground = takeSurvey(surveyJob(id, loadMapDefinition(getMapDefinition(id))));
    return (await Promise.race([ground, settled().then(() => 'on its way')])) !== null;
  };
  const menuThenPlay = async (id: Land) => {
    const leave = warmBattle(id);
    await until(`the files of ${id} are asked for`, () => onTheWay.get(id)?.length === 4);
    await settled();
    leave();
  };
  const arrive = async (id: Land) => {
    for (const come of onTheWay.get(id)!) come();
    await settled();
  };

  await menuThenPlay('gulf');
  assert.equal(await battleGetsIt('gulf'), false, 'setup: the files are still on their way');
  await arrive('gulf');
  assert.equal(surveys, 0, 'the battle has begun its own survey, and the menu makes a second one that nobody takes');

  await until('the sharp Earth of a World Crisis comes ahead of it', () => sharpEarth().length === 5);
  assert.deepEqual(asked.slice(-5), sharpEarth(), 'after all that its battle cannot open without');
  asked.length = 0;

  await menuThenPlay('gbr');
  await arrive('gbr');
  await until('the files arrive between Play and the battle: the survey begins at once', () => surveys > 0);
  assert.equal(surveys, 1, 'one survey, not two');
  assert.equal(sharpEarth().length, 0, 'a battle on one land shows the sharp Earth to few');
  assert.equal(await battleGetsIt('gbr'), true, 'and the battle gets it');

  warmBattle('gulf');
  await until('back in the menu, the next battle is surveyed', () => surveys === 2);

  // A machine with room prepares the other battle of the menu as well, but behind the first.
  machine.deviceMemory = 8;
  onTheWay.clear();
  surveys = 0;
  const off = warmBattle('deu', { next: 'irn' });
  await until('the first land is asked for', () => onTheWay.get('deu')?.length === 4);
  await settled();
  assert.equal(onTheWay.has('irn'), false, 'the second land takes the line from the first');
  await arrive('deu');
  await until('the second land follows', () => onTheWay.get('irn')?.length === 4);
  await arrive('irn');
  await until('both are surveyed', () => surveys === 2);
  off();
  warmBattle('irn', { next: 'deu' });
  await settled();
  assert.equal(surveys, 2, 'the light moves to the other one: nothing is done twice');
  assert.equal(await battleGetsIt('irn'), true, 'and its battle gets the survey');

  // Whoever presses Play needs the line for that battle alone.
  onTheWay.clear();
  const early = warmBattle('bra', { next: 'aus' });
  await until('the first land is asked for', () => onTheWay.get('bra')?.length === 4);
  early();
  await arrive('bra');
  assert.equal(onTheWay.has('aus'), false, 'the second land is not begun once the menu is left');
  const late = warmBattle('bra', { next: 'aus' });
  await until('the second land is on its way', () => onTheWay.get('aus')?.length === 4);
  late();
  assert.deepEqual([...stopped], ['aus'], 'and called off when it is');

  machine.deviceMemory = 4;
  onTheWay.clear();
  warmBattle('usa', { next: 'chn' });
  await until('the first land is asked for', () => onTheWay.get('usa')?.length === 4);
  await arrive('usa');
  assert.equal(onTheWay.has('chn'), false, 'with little memory one land has to do');
  assert.equal(await battleGetsIt('usa'), true);
  surveys = 0;
  warmBattle('usa', { afterBattle: true });
  await settled();
  assert.equal(surveys, 0, 'nor is there room beside a battle that still stands');
  machine.deviceMemory = 8;
  warmBattle('usa', { afterBattle: true });
  await until('on a larger machine the rematch is surveyed while the report is read', () => surveys === 1);

  phone = true;
  const leave = warmBattle('jpn');
  await settled();
  assert.equal(onTheWay.has('jpn'), false, 'a phone whose player only looks pays for no land');
  leave();
  warmBattle('jpn', { certain: true });
  await until('a player who has said Ready gets the land at once', () => onTheWay.get('jpn')?.length === 4);
  console.log('warm: ok');
  process.exit(0);
}

void main().catch((e) => {
  console.error(e);
  process.exit(1);
});
