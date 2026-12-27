/** The survey made in the menu: one at a time, for one battle on the very map it was made for, and gone when it is not wanted. */

import assert from 'node:assert/strict';
import { loadMapDefinition } from '@/engine/map';
import { getMapDefinition } from '@/config/maps';
import { forgetSurvey, surveyAhead, takeSurvey } from '../ahead';
import { surveyJob } from '../job';
import type { Survey } from '../survey';

/** Stands in for the browser's: answers when told to. */
class Idle {
  static readonly all: Idle[] = [];
  onmessage: ((e: { data: unknown }) => void) | null = null;
  onerror: ((e: { message: string }) => void) | null = null;
  ended = false;
  job: unknown = null;
  constructor() {
    Idle.all.push(this);
  }
  postMessage(job: unknown): void {
    this.job = job;
  }
  terminate(): void {
    this.ended = true;
  }
}
Object.assign(globalThis, { Worker: Idle });

const jobOf = (id: 'gulf' | 'gbr') => surveyJob(id, loadMapDefinition(getMapDefinition(id)));
const last = () => Idle.all[Idle.all.length - 1];
/** A survey, and how many of its pictures were let go of. */
function survey(): { ground: Survey; closed: () => number } {
  let closed = 0;
  const bitmap = { close: () => void closed++ };
  return { ground: { imagery: { satellite: { bitmap }, around: { bitmap } } } as unknown as Survey, closed: () => closed };
}
const settled = () => new Promise((r) => setTimeout(r));

async function main(): Promise<void> {
  assert.equal(await takeSurvey(jobOf('gulf')), null, 'a survey nobody asked for');

  surveyAhead('gulf');
  surveyAhead('gulf');
  assert.equal(Idle.all.length, 1, 'the same land is surveyed twice');
  assert.deepEqual(last().job, jobOf('gulf'), 'the menu surveys the ground with something else than the battle would');
  const first = survey();
  last().onmessage!({ data: { result: first.ground } });
  assert.equal(await takeSurvey(jobOf('gulf')), first.ground, 'the battle does not get the survey');
  assert.equal(await takeSurvey(jobOf('gulf')), null, 'a second battle gets the ground of the first, which it has dug up');
  assert.equal(first.closed(), 0, 'the battle gets pictures that are gone');

  surveyAhead('gulf');
  const running = last();
  surveyAhead('gbr');
  assert(running.ended, 'the survey of another land runs on');
  const second = survey();
  last().onmessage!({ data: { result: second.ground } });
  await settled();
  forgetSurvey();
  await settled();
  assert.equal(second.closed(), 2, 'pictures nobody wants stay in memory');

  surveyAhead('gbr');
  const dug = jobOf('gbr');
  dug.map.tiles[dug.map.tiles.indexOf(3)] = 0;
  assert.equal(await takeSurvey(dug), null, 'a battle joined in the middle gets the ground of its start');
  assert(last().ended, 'and that survey runs on');

  surveyAhead('gbr');
  const early = takeSurvey(jobOf('gbr'));
  last().onerror!({ message: 'no workers here' });
  assert.equal(await early, null, 'the battle does not survey for itself when the menu could not');
  console.log('ahead: ok');
}

void main().catch((e) => {
  console.error(e);
  process.exit(1);
});
