/** The chosen level of the campaign (useCampaign.ts): a reload keeps it, "Reset everything" does not, junk in storage is not believed, and a restored record leaves it alone. */
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';

const kept = new Map<string, string>();
const localStorage = { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v), removeItem: (k: string) => void kept.delete(k) };
Object.assign(globalThis, { window: { localStorage, addEventListener: () => {} }, localStorage });

/* eslint-disable @typescript-eslint/no-require-imports */
type Campaign = typeof import('../useCampaign');
/** The module as a page that has just been loaded has it: only the storage is left of the page before. */
function reload(): Campaign {
  for (const file of Object.keys(require.cache)) if (/\/src\/(app|lib)\//.test(file) && file !== __filename) delete require.cache[file];
  // The server's markup shows the defaults; what a page shows after that is what its stores hold.
  const react = require('react') as { useSyncExternalStore: unknown };
  react.useSyncExternalStore = (_: unknown, get: () => unknown) => get();
  return require('../useCampaign') as Campaign;
}
function levelOf({ useCampaign }: Campaign): string {
  let level = '';
  const Panel = () => {
    level = useCampaign().level;
    return null;
  };
  renderToString(createElement(Panel));
  return level;
}

let page = reload();
assert.equal(levelOf(page), 'easy', 'a first visit: Recruit');
page.chooseLevel('medium');
assert.equal(levelOf(page), 'medium', 'chosen');
page = reload();
assert.equal(levelOf(page), 'medium', 'the chosen level is forgotten on a reload');

const { recordText, readRecord, replaceRecord } = require('@/lib/recordFile') as typeof import('@/lib/recordFile');
const saved = recordText();
page.chooseLevel('normal');
assert.equal(recordText(), saved, 'the level is no part of the record');
replaceRecord(readRecord(saved)!);
assert.equal(levelOf(page), 'normal', 'a restored record changes how the player likes to play');

const { campaignProgress, withWin } = require('@/lib/campaign') as typeof import('@/lib/campaign');
campaignProgress.update((p) => withWin(p, 'first-light', 300, 'normal'));
page.resetCampaign();
assert.deepEqual([levelOf(page), levelOf(reload()), kept.get('rts.campaign.v1')], ['easy', 'easy', '{}'], '"Reset everything" leaves the level or the progress');

const key = [...kept].find(([, v]) => v === '"easy"')![0];
for (const junk of ['"brutal"', '{', 'null', '3', '["medium"]']) {
  kept.set(key, junk);
  assert.equal(levelOf(reload()), 'easy', `junk in storage: ${junk}`);
}
console.log('campaign level: ok');
