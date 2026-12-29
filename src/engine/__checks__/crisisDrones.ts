/**
 * Drones in World Crisis, and what a side may know: a hidden battery is never drawn as a jammer, a drone does not find a hidden
 * launcher sooner than its side does, and a drone in the air takes no place in the army.
 */
import assert from 'node:assert/strict';
import { CHAIR_GROUND, STEALTH_TILES, getTheatre, matchConfigFor } from '@/config/theatre';
import { SUBTILES_PER_TILE as S } from '@/config/units';
import { LocalAIDriver } from '../ai/LocalAIDriver';
import { Simulation } from '../Simulation';
import type { Entity, PlayerState } from '../types';

const crisis = (matchSeed: number, people: Parameters<typeof matchConfigFor>[0]['people'] = []): Simulation =>
  new Simulation(matchConfigFor({ def: getTheatre('gulf'), matchId: 'DRONES', matchSeed, tickRateHz: 20, inputDelayTicks: 1, people }));

// ---- A war of computers: every circle is of a battery that the side sees or has a contact of ----
{
  const sim = crisis(6_500_001);
  const bots = LocalAIDriver.forSim(sim)!;
  let [circles, hidden] = [0, 0];
  while (sim.state.phase === 'running' && sim.state.tick < 9_000) {
    const tick = sim.state.tick + 1;
    sim.step(bots.merge(tick, []));
    bots.afterStep(tick);
    if (tick % 20) continue;
    for (const p of sim.state.players) {
      const contacts = new Set(sim.theatreView(p.id)!.contacts.map((c) => c.id));
      const sites = sim.state.entities.filter((e) => e.kind === 'structure' && e.hp > 0 && sim.isHostile(p.id, e.ownerId) && sim.getStructureDef(e)?.jamsTiles !== undefined);
      const known = sim.knownJammers(p.id);
      const drawn = (e: Entity): boolean => known.some((j) => j.x === e.x + ((e.tileW * S) >> 1) && j.y === e.y + ((e.tileH * S) >> 1));
      circles += known.length;
      for (const e of sites) {
        const knows = contacts.has(e.id) || sim.canSee(p.id, e);
        if (!knows) hidden++;
        assert.ok(knows || !drawn(e), `tick ${tick}: ${p.id} is shown ${e.typeId} #${e.id}, which it never saw`);
        assert.ok(!contacts.has(e.id) || drawn(e) || !e.complete, `tick ${tick}: ${p.id} knows of ${e.typeId} #${e.id} and is not shown its circle`);
      }
    }
  }
  assert.ok(circles > 100 && hidden > 100, `too little to see: ${circles} circles, ${hidden} times a hidden battery`);
}

/** The USA's ground forces are a person's. */
class Gulf {
  readonly sim = crisis(5, [{ id: 'me', name: 'me', countryId: 'usa', chairs: CHAIR_GROUND }]);
  private seq = 0;
  constructor() {
    this.sim.step([]);
  }
  side(countryId: string): PlayerState {
    return this.sim.state.players.find((p) => p.countryId === countryId)!;
  }
  step(...orders: object[]): void {
    this.sim.step(orders.map((o) => ({ ...o, playerId: 'me', tick: this.sim.tick + 1, seq: this.seq++ })) as unknown as Parameters<Simulation['step']>[0]);
  }
  wait(ticks: number): void {
    for (let i = 0; i < ticks; i++) this.step();
  }
  unit(p: PlayerState, type: string, by: Entity): Entity {
    const inside = this.sim as unknown as { spawnUnitNear(p: PlayerState, def: unknown, by: Entity): Entity };
    return Object.assign(inside.spawnUnitNear(p, p.techTree.units[type], by), { holdPosition: true, cooldown: 1_000_000, hp: 1_000_000, maxHp: 1_000_000 });
  }
  /** An army base in the north of Iran, far from every battery that jams. */
  get base(): Entity {
    return this.sim.state.entities.filter((e) => e.typeId === 'army_base').at(-1)!;
  }
}
const place = (e: Entity, by: Entity, tiles: number): void => void Object.assign(e, { x: by.x + tiles * S, prevX: by.x + tiles * S, y: by.y, prevY: by.y });

// ---- A drone in the air takes no place among the 60 ----
{
  const g = new Gulf();
  const [usa, iran] = [g.side('usa'), g.side('iran')];
  const team = g.unit(usa, 'drone_team', g.base);
  const foe = g.unit(iran, 'light_tank', team);
  place(foe, team, 3);
  g.wait(12);
  place(foe, team, 3);
  team.cooldown = 0;
  const before = g.sim.unitsOf(usa.id);
  g.step({ type: 'ATTACK', unitIds: [team.id], targetId: foe.id });
  assert.equal(g.sim.state.entities.filter((e) => e.flight).length, 1, 'setup: no drone');
  assert.equal(g.sim.unitsOf(usa.id), before, 'a drone in the air counts as a unit of the army');
}

// ---- A launcher that hides: a pilot's box is not on it before his side sees it ----
{
  const g = new Gulf();
  const [usa, iran] = [g.side('usa'), g.side('iran')];
  const team = g.unit(usa, 'drone_team', g.base);
  const bait = g.unit(iran, 'light_tank', team);
  const launcher = g.unit(iran, 'ballistic_launcher', team);
  g.wait(12);
  for (const [e, tiles] of [[bait, 9], [launcher, 7]] as const) place(e, team, tiles);
  // Somebody lights the ground there from further away than a launcher is found.
  const eyes = g.unit(usa, 'recon_buggy', team);
  place(eyes, team, 7);
  eyes.y = eyes.prevY = team.y + (STEALTH_TILES + 2) * S;
  g.wait(12);
  assert.ok(g.sim.isHiddenFrom(usa.id, launcher) && g.sim.canSee(usa.id, bait), 'setup: hidden, and the bait in sight');
  team.cooldown = 0;
  g.step({ type: 'ATTACK', unitIds: [team.id], targetId: bait.id });
  const d = g.sim.state.entities.find((e) => e.flight)!;
  assert.ok(d, 'setup: no drone');
  // As if its pilot had it in his box: what the drone does with it is the question.
  d.targetId = launcher.id;
  let hiddenTicks = 0;
  for (let i = 0; i < 200 && !d.flight!.end; i++) {
    g.step();
    if (d.targetId !== launcher.id || !g.sim.isHiddenFrom(usa.id, launcher)) continue;
    hiddenTicks++;
    assert.ok(!d.flight!.sees && !d.flight!.committed, `tick ${i}: ${(Math.hypot(d.x - launcher.x, d.y - launcher.y) / S).toFixed(1)} tiles away it has a launcher that nobody sees`);
  }
  assert.ok(hiddenTicks > 3, `setup: hidden for ${hiddenTicks} ticks only`);
}
console.log('PASS crisisDrones: no hidden battery is shown, no hidden launcher is found by a drone alone, no drone counts in the army');
