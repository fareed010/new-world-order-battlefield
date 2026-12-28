/** The ground of the battle that is likely next, surveyed while the menu is read. One at a time: a survey takes about 130 MB until a battle takes it. */

import { getMapDefinition } from '@/config/maps';
import { isEarthMapId } from '@/config/maps/catalog';
import { loadMapDefinition } from '@/engine/map';
import { inWorker } from '../offthread';
import { surveyJob } from './job';
import type { Survey, SurveyJob } from './survey';

interface Waiting {
  readonly job: SurveyJob;
  readonly stop: AbortController;
  readonly ground: Promise<Survey>;
}
let waiting: Waiting | null = null;
let begun = 0;
/** How many battles have asked for their ground: the menu surveys nothing for one that has. */
export const battlesBegun = () => begun;

export const surveyWorker = () => new Worker(new URL('./survey.worker.ts', import.meta.url), { type: 'module' });

export function surveyAhead(mapId: string): void {
  if (waiting?.job.mapId === mapId || !isEarthMapId(mapId)) return;
  forgetSurvey();
  const job = surveyJob(mapId, loadMapDefinition(getMapDefinition(mapId)));
  const stop = new AbortController();
  const mine: Waiting = { job, stop, ground: inWorker<SurveyJob, Survey>(surveyWorker, job, stop.signal) };
  waiting = mine;
  mine.ground.catch(() => {
    // The battle surveys for itself, and says what is wrong.
    if (waiting === mine) waiting = null;
  });
}

/** Another land is likely next, or none, or memory is wanted for something else. */
export function forgetSurvey(): void {
  if (!waiting) return;
  const { stop, ground } = waiting;
  waiting = null;
  stop.abort();
  void ground.then(({ imagery }) => {
    imagery.satellite?.bitmap.close();
    imagery.around?.bitmap.close();
  }, () => {});
}

const sameTiles = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((t, i) => t === b[i]);

/** The survey for this job, for its one battle; null when there is none. A match joined in the middle has other tiles than its map. */
export function takeSurvey({ mapId, map }: SurveyJob): Promise<Survey | null> {
  begun++;
  if (waiting?.job.mapId !== mapId || !sameTiles(waiting.job.map.tiles, map.tiles)) {
    forgetSurvey();
    return Promise.resolve(null);
  }
  const { ground } = waiting;
  waiting = null;
  return ground.catch(() => null);
}
