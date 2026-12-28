/** The ground of the battle that is likely next, surveyed while the menu is read. A survey takes about 130 MB until a battle takes it, so whoever asks says which others may stay. */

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
const waiting = new Map<string, Waiting>();
let begun = 0;
/** How many battles have asked for their ground: the menu surveys nothing for one that has. */
export const battlesBegun = () => begun;

export const surveyWorker = () => new Worker(new URL('./survey.worker.ts', import.meta.url), { type: 'module' });

/** `beside`: a second land that is as likely, whose survey stays. */
export function surveyAhead(mapId: string, beside: string | null = null): void {
  forgetSurveys(mapId, beside);
  if (waiting.has(mapId) || !isEarthMapId(mapId)) return;
  const job = surveyJob(mapId, loadMapDefinition(getMapDefinition(mapId)));
  const stop = new AbortController();
  const mine: Waiting = { job, stop, ground: inWorker<SurveyJob, Survey>(surveyWorker, job, stop.signal) };
  waiting.set(mapId, mine);
  mine.ground.catch(() => {
    // The battle surveys for itself, and says what is wrong.
    if (waiting.get(mapId) === mine) waiting.delete(mapId);
  });
}

/** Other lands are likely next, or none, or memory is wanted for something else: only the surveys of these stay. */
export function forgetSurveys(...but: readonly (string | null)[]): void {
  for (const [mapId, { stop, ground }] of waiting) {
    if (but.includes(mapId)) continue;
    waiting.delete(mapId);
    stop.abort();
    void ground.then(({ imagery }) => {
      imagery.satellite?.bitmap.close();
      imagery.around?.bitmap.close();
    }, () => {});
  }
}

const sameTiles = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((t, i) => t === b[i]);

/** The survey for this job, for its one battle; null when there is none. A match joined in the middle has other tiles than its map. */
export function takeSurvey({ mapId, map }: SurveyJob): Promise<Survey | null> {
  begun++;
  const mine = waiting.get(mapId);
  const fits = mine !== undefined && sameTiles(mine.job.map.tiles, map.tiles);
  if (fits) waiting.delete(mapId);
  forgetSurveys();
  return fits ? mine.ground.catch(() => null) : Promise.resolve(null);
}
