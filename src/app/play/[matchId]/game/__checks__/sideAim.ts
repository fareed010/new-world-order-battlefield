/** Part of the army goes for an event on the map with one press of Field orders, gets what it gives and comes home. Run by test:relay. */
import assert from 'node:assert/strict';
import { SUBTILES_PER_TILE as S, Simulation, type Entity, type LocalCommand } from '@/engine';
import { MAP_EVENTS } from '@/config/mapEvents';
import { TICK_RATE_HZ, compareCommands, type GameCommand } from '@/shared/types';
import { currentMapEvent } from '../mapEventMarks';
import { isEntityVisibleTo } from '../renderer';
import { PARTY_LEAST, SideParty, partyFor, sideAim } from '../sideAim';

const said: string[] = [];
for (let seed = 1; seed <= 6; seed++) {
  const sim = new Simulation({
    matchId: 'SIDE', matchSeed: seed, tickRateHz: TICK_RATE_HZ, inputDelayTicks: 1, mapId: 'usa',
    players: [{ id: 'me', name: 'Me', slot: 0, countryId: 'usa' }, { id: 'other', name: 'Other', slot: 1, countryId: 'russia' }],
    steadyWar: true, longGuns: true, spacing: true, lastingOre: true, bigFights: true, finalRules: true, mapEvents: true,
  });
  const me = sim.getPlayer('me');
  let out: LocalCommand[] = [];
  const step = () => {
    sim.step(out.map((c, seq) => ({ ...c, playerId: 'me', tick: sim.tick + 1, seq }) as GameCommand).sort(compareCommands));
    out = [];
  };
  const sees = (e: Entity) => isEntityVisibleTo(sim, sim.getVisibility('me'), 'me', e);
  const make = sim as unknown as { spawnUnitNear(p: typeof me, def: unknown, near: Entity): Entity };
  const home = sim.state.entities.find((e) => e.ownerId === 'me')!;
  const kinds = ['light_tank', 'rifleman', 'light_tank', 'artillery'];
  const army = Array.from({ length: 28 }, (_, k) => make.spawnUnitNear(me, me.techTree.units[kinds[k % 4]], home));
  let party: SideParty | null = null;
  let blind = null as SideParty | null;
  let sent: Entity[] = [];
  let kind = '';
  let before = 0;
  let skip = seed - 1;
  let passed = -1;
  while (sim.tick < 16 * 60 * TICK_RATE_HZ) {
    step();
    const event = currentMapEvent(sim);
    // The first events of a match are supply drops: each match goes for a later one.
    if (!party && event && event.id !== passed && skip > 0) {
      passed = event.id;
      skip--;
    }
    if (!party && event && event.id !== passed) {
      sent = partyFor(sim, event, army.filter((u) => u.hp > 0));
      if (!sent.length) continue;
      assert(sent.length >= PARTY_LEAST && sent.length * 3 <= army.length, `${sent.length} of ${army.length} are sent away`);
      assert(!sent.some((u) => u.typeId === 'artillery'), 'artillery goes to an event');
      assert(sideAim(event, sent.length, me.spawn).text.startsWith(MAP_EVENTS[event.kind].name), 'the order does not name the event');
      assert.equal(partyFor(sim, event, army.slice(0, 12)).length, 0, 'a small army is split');
      assert.equal(partyFor(sim, { ...event, endTick: sim.tick + 20 }, army).length, 0, 'they set off for an event that is over before they arrive');
      // Review 3: 'Send 7 units' was bright while the army was in battle.
      const orders = army.map((u) => u.order);
      army.forEach((u, i) => (u.order = i < 8 && u.hp > 0 ? 'attack' : u.order));
      assert.equal(partyFor(sim, event, army.filter((u) => u.hp > 0)).length, 0, 'units are sent away from a battle of eight');
      army.forEach((u, i) => (u.order = orders[i]));
      sent[0].order = 'attack';
      assert(!partyFor(sim, event, army.filter((u) => u.hp > 0)).includes(sent[0]), 'a unit that fights is sent to an event');
      sent[0].order = orders[army.indexOf(sent[0])];
      party = new SideParty(sim, (cmd) => (out.push(cmd), true), event.id, sent, sees);
      // The same party in the dark: it may go where the event is, never at a truck it does not see.
      blind = new SideParty(sim, (cmd) => (assert(cmd.type !== 'ATTACK', `units are sent at a truck in the fog (seed ${seed})`), true), event.id, sent, () => false);
      kind = event.kind;
      before = me.credits;
    } else if (party && (blind?.step(), !party.step())) {
      const won = me.credits - before;
      for (let i = 0; i < 90 * TICK_RATE_HZ; i++) step();
      const back = sent.filter((u) => u.hp > 0 && Math.hypot(u.x - home.x, u.y - home.y) <= 16 * S).length;
      assert(won > 0, `${sent.length} units bring nothing back from the ${kind} (seed ${seed})`);
      assert(back >= sent.length * 0.8, `${back} of ${sent.length} come home from the ${kind} (seed ${seed})`);
      said.push(`${kind} $${won}`);
      break;
    }
  }
}
assert(said.length >= 4, `only ${said.length} of 6 matches had an event to go for`);
console.log(`sideAim: ${said.join(', ')}`);
