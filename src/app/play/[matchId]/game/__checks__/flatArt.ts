/** The pictures of the 2D battlefield are asked for when a frame is drawn in 2D: a battle in 3D has no use for them. */

import assert from 'node:assert/strict';
import type { MatchConfig } from '@/shared/types';

const g = globalThis as unknown as Record<string, unknown>;
const asked: string[] = [];
g.window ??= globalThis;
(g.window as { addEventListener?: unknown }).addEventListener ??= () => {};
g.document = { createElement: () => ({ getContext: () => null }), addEventListener: () => {}, removeEventListener: () => {} };
g.fetch = (url: string) => {
  asked.push(url);
  return new Promise(() => {});
};

const config: MatchConfig = {
  matchId: 'SKIRMISH-FLATART',
  matchSeed: 7,
  tickRateHz: 20,
  inputDelayTicks: 3,
  mapId: 'random',
  players: [
    { id: 'me', name: 'Me', slot: 0, countryId: 'china' },
    { id: 'ai', name: 'AI', slot: 1, countryId: 'russia' },
  ],
};

async function main(): Promise<void> {
  const { GameController } = await import('../controller');
  const c = new GameController(config, 'me', [{ playerId: 'ai', difficulty: 'easy' }]);
  const early = asked.filter((url) => url.startsWith('/sprites/'));
  assert.deepEqual(early, [], 'the 2D pictures are loaded before anything is drawn in 2D');
  (c as unknown as { prewarmUnitColours(): void }).prewarmUnitColours();
  assert(asked.some((url) => url.startsWith('/sprites/')), 'the first frame in 2D does not ask for them');
  console.log('flat art: ok');
  process.exit(0);
}

void main().catch((e) => {
  console.error(e);
  process.exit(1);
});
