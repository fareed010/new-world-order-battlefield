/**
 * Menus show the nation as it is played: every page asks playedTree and never chooses the rules of a tree itself, and
 * playedTree is the very tree of a new skirmish and of an operation (server/__checks__/relay.ts: of an online match).
 */
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CAMPAIGN } from '@/config/campaign';
import { PLAYABLE_COUNTRY_IDS, playedTree } from '@/config/countries';
import { Simulation } from '@/engine';
import { campaignSetup } from '@/lib/campaign';
import { createSkirmish } from '@/lib/skirmish';

const APP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const pages = readdirSync(APP, { recursive: true, encoding: 'utf8' }).filter((f) => /\.tsx?$/.test(f) && !f.includes('__checks__'));
const read = (file: string) => readFileSync(path.join(APP, file), 'utf8');
const choosing = pages.filter((f) => /\b(getCountryTechTree|buildTechTree)\b/.test(read(f)));
assert.deepEqual(choosing, [], 'these choose the rules of a tree themselves: use playedTree (src/config/countries.ts)');
for (const menu of ['(hub)/skirmish/SkirmishClient.tsx', 'menu/NationPanel.tsx', 'lobby/room/NationIntel.tsx']) assert.match(read(menu), /\bplayedTree\(/, `${menu} shows no nation's tree`);

for (const countryId of PLAYABLE_COUNTRY_IDS) {
  const skirmish = createSkirmish({ playerName: 'Me', countryId, mapId: 'random', opponents: [{ countryId: 'random', difficulty: 'easy' }] });
  for (const { config } of [skirmish, createSkirmish(campaignSetup(CAMPAIGN[0], countryId, 'Me'))]) {
    for (const p of new Simulation(config).state.players) {
      const shown = playedTree(p.countryId);
      // The Airlift is added to a copy of the tree; everything in it is the same object.
      for (const part of ['country', 'units', 'structures', 'superweapon', 'startingUnits', 'economy'] as const) assert.equal(p.techTree[part], shown[part], `${p.countryId}: menus show other ${part} than ${config.matchId} plays`);
    }
  }
}
console.log(`playedTree: ${pages.length} files of the app choose no rules; ${PLAYABLE_COUNTRY_IDS.length} nations are shown as they are played`);
