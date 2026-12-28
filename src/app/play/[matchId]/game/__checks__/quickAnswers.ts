/**
 * Every key and card answers on the press itself, run by test:relay. The HUD is drawn when the controller calls its listener
 * and otherwise four times a second, so whatever a press changes on the screen has to come with a call.
 */
import type { MatchConfig } from '@/shared/types';
import type { Entity } from '@/engine/types';
import type { HudSnapshot } from '../controller';
import { ownEntities } from '../known';

const g = globalThis as unknown as Record<string, unknown>;
g.window ??= globalThis;
g.matchMedia = () => ({ matches: false, addEventListener() {} });
g.addEventListener ??= () => {};

let failures = 0;
function check(ok: unknown, what: string): void {
  if (ok) return;
  failures++;
  console.error(`FAIL: ${what}`);
}

async function main(): Promise<void> {
  const { GameController } = await import('../controller');
  const config: MatchConfig = {
    matchId: 'QUICK-ANSWERS', matchSeed: 7, tickRateHz: 20, inputDelayTicks: 3, mapId: 'random',
    players: [
      { id: 'me', name: 'Me', slot: 0, countryId: 'usa' },
      { id: 'ai', name: 'AI', slot: 1, countryId: 'russia' },
    ],
  };
  const c = new GameController(config, 'me', []);
  c.setViewSize(1280, 720);
  c.centerOnHome();
  const inner = c as unknown as {
    onKeyDown(e: unknown): void;
    hint: { text: string } | null;
    sim: { placeStructure(owner: unknown, def: unknown, x: number, y: number, complete: boolean): Entity };
    loop: { stepAvailable(n: number): number };
  };
  const run = (n: number) => {
    for (let i = 0; i < n; i++) inner.loop.stepAvailable(1);
  };
  const me = c.sim.state.players.find((p) => p.id === 'me')!;
  const home = ownEntities(c.sim, 'me')[0];
  const at = (dx: number, dy: number) => [Math.floor(home.x / 256) + dx, Math.floor(home.y / 256) + dy] as const;
  const built = (id: string, dx: number, dy: number) => inner.sim.placeStructure(me, me.techTree.structures[id], ...at(dx, dy), true);
  built('power_plant', -12, 0);
  const barracks = built('barracks', -12, 8);
  me.credits = 20_000;
  run(2);

  /** The HUD as it stands on the screen: only what the listener was called for. */
  let shown: HudSnapshot = c.buildHudSnapshot();
  let calls = 0;
  c.onUiChange(() => {
    calls++;
    shown = c.buildHudSnapshot();
  });
  const face = (h: HudSnapshot) => JSON.stringify([h.selection, h.moveArmed, h.attackMoveArmed, h.placing, h.powerTargeting, h.cursorMode, h.deck, h.roleHint, h.menuOpen, h.controlsOpen, h.paused]);

  // --- Keys ---
  const press = (key: string, mods: Record<string, boolean> = {}) => {
    inner.onKeyDown({ key, code: /^\d$/.test(key) ? `Digit${key}` : /^[a-z]$/.test(key) ? `Key${key.toUpperCase()}` : key === ' ' ? 'Space' : key, repeat: false, shiftKey: false, target: null, timeStamp: 1, preventDefault() {}, stopPropagation() {}, ...mods });
    check(face(shown) === face(c.buildHudSnapshot()), `${key === ' ' ? 'Space' : key}: the screen does not show at once what the key did`);
  };
  press('q');
  check(shown.selection.count > 1, 'setup: Q selects an army');
  press('1', { ctrlKey: true });
  press('Escape');
  press('1');
  check(shown.selection.count > 1, 'setup: 1 selects the group');
  for (const key of ['g', 'Escape', 'x', 'g', 'Escape', 'Escape', '1', '2', 'j', 'k', 'l', 'y', 't', 'r', 'Escape', 'n', 'Escape', 'z', '1', 'Escape', 'Escape', 'f', 'u', 'h', 'c', 'e', 'q', ' ', 'p', 'p', '?', '?', '3']) press(key);
  // Held to move the map, a key draws no HUD.
  c.buildHudSnapshot();
  press('ArrowLeft');
  calls = 0;
  for (let i = 0; i < 20; i++) press('ArrowLeft', { repeat: true });
  check(calls === 0, `moving the map by key draws the HUD ${calls} times`);
  c.selection.clear();

  // --- Cards ---
  const card = (h: HudSnapshot = shown) => h.unitGroups.flatMap((u) => u.units).find((u) => u.id === 'rifleman')!;
  const counts: number[] = [];
  for (let i = 1; i <= 5; i++) {
    c.pickDeckCard('rifleman');
    counts.push(card().queued);
    if (i % 2) run(1);
    counts.push(card(c.buildHudSnapshot()).queued);
  }
  check(counts.join() === '1,1,2,2,3,3,4,4,5,5', `five presses count ${counts.join(', ')}`);
  let most = 0;
  let least = 99;
  for (let i = 0; i < 12; i++) {
    run(1);
    const now = card(c.buildHudSnapshot()).queued;
    most = Math.max(most, now);
    least = Math.min(least, now);
  }
  check(most === 5 && least === 5 && barracks.productionQueue.length === 5, `the count moves between ${least} and ${most} while the orders run (${barracks.productionQueue.length} in the queue)`);
  check(card().progress !== null, 'the order ran and the card still does not say Training');

  c.cancelUnit('rifleman', barracks.id);
  check(card().queued === 4 && barracks.productionQueue.length === 5, `a cancel counts at once (${card().queued})`);
  run(6);
  check(card().queued === 4 && barracks.productionQueue.length === 4, `and only once (${card().queued}, ${barracks.productionQueue.length} in the queue)`);

  // More presses than the queue has room for: the count stops there and says so.
  inner.hint = null;
  for (let i = 0; i < 8; i++) c.pickDeckCard('rifleman', true);
  const full = card().queued;
  check(/full/i.test(inner.hint!.text), `the queue is full and nothing is said (${(inner.hint as { text: string } | null)?.text})`);
  run(6);
  check(card().queued === full && barracks.productionQueue.length === full, `the count promised ${full} and ${barracks.productionQueue.length} came`);

  // The factory falls while the order is on its way: the number goes, with the reason.
  barracks.productionQueue.length = 0;
  barracks.productionSeats.length = 0;
  run(1);
  inner.hint = null;
  c.pickDeckCard('rifleman');
  check(card().queued === 1, 'setup: the last order counts');
  barracks.hp = 0;
  run(6);
  check((card(c.buildHudSnapshot())?.queued ?? 0) === 0, 'a refused order leaves its number on the card');
  check(/Rifleman not queued: its Barracks is gone/.test((inner.hint as { text: string } | null)?.text ?? ''), `a refused order gives no reason (${(inner.hint as { text: string } | null)?.text})`);

  // A placed building takes its money in the same step in which the funds show it.
  c.startPlacement('power_plant', true);
  (c as unknown as { tryPlace(keep: boolean): void }).tryPlace(false);
  const before = me.credits;
  const drawn = calls;
  for (let i = 0; i < 10 && me.credits === before; i++) run(1);
  check(me.credits < before && calls > drawn, 'a building that was paid for shows only at the next beat');

  if (failures) process.exit(1);
  console.log('quick answers check passed (every key shows at once; a training order counts on the press and never jumps back)');
  process.exit(0);
}
void main();
