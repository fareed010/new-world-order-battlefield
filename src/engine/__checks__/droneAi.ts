/**
 * The computer players' Drone Teams (MatchConfig.drones, src/engine/ai/DroneForce.ts), each rule by the orders they give:
 * - Recruit has none, Regular one, Seasoned two, Ruthless three, each only with an army that goes first;
 * - drones go at every armed vehicle that the nation sees, from Seasoned on at harvesters too, never at a nation's last one in sight;
 * - none goes into a jammer the nation knows of, out of reach, among too many guns, or out of an empty bank;
 * - a team waits among those at home or well behind its army, gets away when it is found alone and cannot launch, and is never part of an
 *   attack, a raid or a cap;
 * - a drone in sight brings an air defence vehicle;
 * - in a whole match no order to a team breaks one of these.
 * All of it for each of the five nations with drones of their own, and for one with the common drone.
 * How many arrive and who wins: droneMatches.ts.
 */
import assert from 'node:assert/strict';
import { AI_AIR_GUARD_AGAIN_TICKS, AI_DRONES, AI_DRONE_ARMY, AI_DRONE_BANK, AI_DRONE_BEHIND_TILES, AI_DRONE_COMPANY, AI_DRONE_FOUND_TILES, AI_DRONE_FRONT_UNITS, aiProfiles, type AIDifficulty } from '@/config/ai';
import { AIR_GUARD, DRONE_ROWS, DRONE_TEAM, POSTS_AGAINST_DRONES, dronesOf } from '@/config/arsenal';
import { NEW_BATTLE, NEW_MATCH_RULES, getCountryTechTree, type PlayableCountryId } from '@/config/countries';
import { compareCommands, type GameCommand } from '@/shared/types';
import { AIController } from '../ai/AIController';
import { isOrphan } from '../drones';
import type { LocalCommand } from '../LockstepLoop';
import { Simulation } from '../Simulation';
import { SUBTILES_PER_TILE as S, type Entity } from '../types';
import { Field } from './directControl';

const TEAM = DRONE_TEAM.id;
const LEVELS: readonly AIDifficulty[] = ['easy', 'medium', 'normal', 'hard'];
const WITH: readonly AIDifficulty[] = LEVELS.filter((l) => AI_DRONES[l]);

/** Whose drones the computer player has. */
let nation: PlayableCountryId = 'japan';

/** An empty meadow; n-0 is the computer player, its yard at (30, 32), its enemy in the east. */
class Desk extends Field {
  readonly ai: AIController;
  constructor(readonly level: AIDifficulty, drones = true) {
    super(undefined, { ...NEW_BATTLE, raids: undefined, drones });
    this.a.techTree = { ...getCountryTechTree(nation, null, { ...NEW_MATCH_RULES, drones }), supportPowers: this.a.techTree.supportPowers };
    for (const p of [this.a, this.b]) p.spawn = { ...p.spawn, x: p === this.a ? 30 : 60, y: 32 };
    const before = this.sim.state.entities.filter((e) => e.kind === 'structure' && e.ownerId !== 'n-2');
    for (const [id, x, y] of [['construction_yard', 29, 31], ['refinery', 26, 38], ['barracks', 26, 26], ['war_factory', 34, 24], ['radar', 30, 38], ['tech_center', 34, 38]] as const) this.structure(this.a, id, x, y);
    this.structure(this.b, 'construction_yard', 60, 60);
    for (const e of before) e.hp = 0;
    this.step();
    for (let i = 0; i < 8; i++) this.unit(this.a, 'harvester', 20 + i, 50);
    // A war between two: among three it would spare an enemy with one building (AIController.worthAttacking).
    this.sim.state.players[2].defeated = true;
    this.a.credits = 20_000;
    this.a.powerProduced = 1000;
    this.ai = new AIController(this.sim, 'n-0', level, new Set());
  }
  /** Its orders in so many thoughts; `each` before every one of them. Nothing is carried out. */
  think(times = 1, each?: () => void): LocalCommand[] {
    const st = this.sim.state as { tick: number };
    const every = aiProfiles(this.sim.config)[this.level].thinkIntervalTicks;
    const out: LocalCommand[] = [];
    for (let i = 0; i < times; i++) {
      each?.();
      st.tick = every * (Math.floor(st.tick / every) + 1);
      out.push(...this.ai.update());
    }
    return out;
  }
  army(n: number): Entity[] {
    return Array.from({ length: n }, (_, i) => this.unit(this.a, 'rifleman', 12 + (i % 8), 10 + Math.floor(i / 8)));
  }
  /** A loaded team behind the yard. */
  team(x = 25, y = 32): Entity {
    const t = this.unit(this.a, TEAM, x, y);
    t.cooldown = 0;
    return t;
  }
  /** Something of the enemy's, with somebody beside it who sees it. */
  foe(type: string, x = 48, y = 32, seen = true): Entity {
    const t = this.unit(this.b, type, x, y);
    if (seen) this.unit(this.a, 'engineer', x + 3, y);
    return t;
  }
}
const sentAt = (cmds: readonly LocalCommand[]): number[] => cmds.flatMap((c) => (c.type === 'ATTACK' ? [c.targetId] : []));
const orders = (cmds: readonly LocalCommand[], id: string): number => cmds.filter((c) => c.type === 'BUILD_UNIT' && c.unitTypeId === id).length;
const naming = (cmds: readonly LocalCommand[], team: Entity): LocalCommand[] => cmds.filter((c) => 'unitIds' in c && c.unitIds.includes(team.id));

function keepsTheRules(): void {
  // ---- Training: how many, and after the army ----
  for (const level of LEVELS) {
    const d = new Desk(level);
    const most = Math.min(AI_DRONES[level]?.teams ?? 0, d.a.techTree.units[TEAM].mostOwned!.with!.most);
    assert.equal(orders(d.think(5), TEAM), 0, `${level}: a team before there is an army`);
    d.army(AI_DRONE_ARMY * 4);
    for (let have = 0; have <= most; have++) {
      const n = orders(d.think(5), TEAM);
      assert.equal(n > 0, have < most, `${level}: ${n} ordered with ${have} teams`);
      if (have < most) d.team(20 + have, 32);
    }
    assert.equal(orders(new Desk(level, false).think(5), TEAM), 0, `${level}: a team without the setting`);
  }
  assert.deepEqual(LEVELS.map((l) => AI_DRONES[l]?.teams ?? 0), [0, 1, 2, 3], 'teams by level');
  {
    // AI_DRONE_ARMY units for the first, twice as many for the second: teams do not count among them.
    const d = new Desk('hard');
    d.army(AI_DRONE_ARMY - 1);
    assert.equal(orders(d.think(5), TEAM), 0, 'one too few');
    d.army(1);
    assert.ok(orders(d.think(5), TEAM) > 0, 'enough for one');
    d.team();
    assert.equal(orders(d.think(5), TEAM), 0, 'a second team for the same army');
    // The economy first: with a harvester short it buys that.
    const poor = new Desk('hard');
    poor.army(40);
    for (const e of poor.sim.state.entities) if (e.typeId === 'harvester') e.hp = 0;
    poor.step();
    assert.equal(orders(poor.think(5), TEAM), 0, 'a team before its harvesters');
  }

  // ---- Targets ----
  const wants = (level: AIDifficulty, type: string): boolean => {
    const d = new Desk(level);
    d.team();
    const t = d.foe(type);
    if (type === 'harvester') d.foe(type, 48, 36);
    const sent = sentAt(d.think());
    assert.ok(sent.every((id) => id === t.id || d.sim.getEntity(id)?.typeId === type), `${level}: sent at something else`);
    return sent.length > 0;
  };
  for (const level of LEVELS) {
    const has = !!AI_DRONES[level];
    assert.deepEqual(['light_tank', 'heavy_tank', 'volna_battery', 'harvester', 'rifleman', 'recon_buggy', 'drone_team'].map((t) => wants(level, t)), [has, has, has, has && level !== 'medium', false, has, false], `${level}: tank, main tank, artillery, harvester, riflemen, scout, team`);
  }
  for (const level of WITH) {
    const d = new Desk(level);
    d.team();
    const t = d.foe('heavy_tank', 48, 32, false);
    assert.deepEqual(sentAt(d.think(3)), [], `${level}: sent at a tank that nobody sees`);
    d.unit(d.a, 'engineer', 51, 32);
    assert.deepEqual(sentAt(d.think()), [t.id], `${level}: and not once it is seen`);
  }
  {
    // The last harvester in sight is left alone, also when the other is already hunted or belongs to somebody else.
    const d = new Desk('hard');
    const [one, two] = [d.team(), d.team(24, 32)];
    const first = d.foe('harvester');
    assert.deepEqual(sentAt(d.think(3)), [], 'at the last one in sight');
    d.foe('harvester', 48, 48, false);
    assert.deepEqual(sentAt(d.think(3)), [], 'the other one is out of sight: for all it knows it is gone');
    const second = d.foe('harvester', 48, 36);
    const sent = d.think();
    assert.equal(new Set(sentAt(sent)).size, 1, 'both hunted at once');
    // The hunted one is all that is left: the order is called off.
    Object.assign(one, { order: 'attack', targetId: first.id });
    second.hp = 0;
    assert.ok(naming(d.think(), one).some((c) => c.type === 'STOP'), 'goes on at what has become the last one');
    assert.equal(two.order, 'idle');
  }

  // ---- What would be wasted ----
  for (const level of WITH) {
    const jam = (known: boolean) => {
      const d = new Desk(level);
      d.team();
      const t = d.foe('heavy_tank', 48, 32);
      const radar = d.structure(d.b, 'radar', 48, 36);
      if (known) assert.ok(d.sim.canSee('n-0', radar), 'setup: the radar is in sight');
      else radar.hp = 0;
      const sent = sentAt(d.think(3));
      assert.ok(sent.every((id) => id === t.id));
      return sent.length > 0;
    };
    const cable = dronesOf(nation).drone.flight!.linkTicks === null;
    assert.deepEqual([jam(true), jam(false)], [cable, true], `${nation}, ${level}: into a circle it knows of (${POSTS_AGAINST_DRONES.radar.jamsTiles} tiles), and without one`);
    const d = new Desk(level);
    const team = d.team();
    const t = d.foe('light_tank');
    assert.deepEqual(sentAt(d.think()), [t.id], `${level}: a tank on its own`);
    for (let i = 0; i < 40; i++) d.unit(d.b, 'rifleman', 46 + (i % 5), 28 + Math.floor(i / 5));
    assert.deepEqual(sentAt(d.think()), [], `${level}: among 40 riflemen`);
    Object.assign(team, { order: 'attack', targetId: t.id });
    assert.ok(naming(d.think(), team).some((c) => c.type === 'STOP'), `${level}: goes on when the riflemen have come`);
  }
  {
    const d = new Desk('normal');
    d.team();
    d.foe('heavy_tank', 60, 4);
    assert.deepEqual(sentAt(d.think(3)), [], 'the team would have to leave its base');
  }
  {
    // The bank: with too little nothing is sent, and it is kept from the riflemen until there is enough.
    const d = new Desk('normal');
    Object.assign(d.ai, { reserve: () => ({ nextId: null, reserve: 0, harvester: 0 }) }); // nothing left to build
    const team = d.team();
    const t = d.foe('heavy_tank');
    const all = d.a.techTree.units[TEAM].weapon!.sends!.cost + AI_DRONE_BANK;
    const buys = (credits: number) => {
      const cmds = d.think(4, () => (d.a.credits = credits));
      return [sentAt(cmds).length > 0, cmds.some((c) => c.type === 'BUILD_UNIT')];
    };
    assert.deepEqual(buys(all - 1), [false, false], 'short of money');
    t.hp = 0;
    assert.deepEqual(buys(all - 1), [false, true], 'the same purse with nothing to send a drone at');
    t.hp = t.maxHp;
    assert.deepEqual(buys(all), [true, false], 'enough for one launch');
    Object.assign(team, { order: 'attack', targetId: t.id });
    assert.ok(naming(d.think(1, () => (d.a.credits = all - 1)), team).some((c) => c.type === 'STOP'), 'the next launch would empty the bank');
  }

  // ---- A launch of several is so many drones: they get past more guns, and fewer crews go ----
  {
    const { count } = dronesOf(nation).team.weapon!.sends!;
    const d = new Desk('hard');
    d.team();
    const t = d.foe('light_tank');
    for (let i = 0; i < 8; i++) d.unit(d.b, 'rifleman', 47 + (i % 3), 31 + Math.floor(i / 3));
    assert.deepEqual(sentAt(d.think()), count > 1 ? [t.id] : [], `${nation}: one crew, eight riflemen`);
    const e = new Desk('hard');
    for (const x of [24, 25]) e.team(x);
    const weak = e.foe('light_tank');
    weak.hp = Math.floor(1.5 * dronesOf(nation).drone.weapon!.damage);
    const crews = e.think().flatMap((c) => (c.type === 'ATTACK' && c.targetId === weak.id ? c.unitIds : [])).length;
    assert.equal(crews, count > 1 ? 1 : 2, `${nation}: ${crews} crews for a tank that takes two or three hits`);
  }

  {
    // Not at what others are about to destroy, however few drones it would take.
    const d = new Desk('normal');
    d.team();
    const dying = d.foe('light_tank');
    dying.hp = Math.floor(dying.maxHp / 3);
    dying.lastHitTick = d.sim.tick + 1;
    assert.deepEqual(sentAt(d.think()), [], `${nation}: at a tank that will be a wreck`);
    const fresh = d.foe('light_tank', 48, 36);
    assert.deepEqual(sentAt(d.think()), [fresh.id], `${nation}: and not at the one that nobody hits`);
  }
  {
    // A drone whose target is gone: its crew is ordered at the next one, without money for another, and never while the first stands.
    const d = new Desk('normal');
    const team = d.team();
    const [first, next] = [d.foe('heavy_tank'), d.foe('heavy_tank', 48, 38)];
    d.step(['n-0', { type: 'ATTACK', unitIds: [team.id], targetId: first.id }]);
    assert.ok(d.sim.state.entities.some((e) => e.flight), 'setup: no drone');
    d.a.credits = 0;
    assert.deepEqual(sentAt(d.think()), [], `${nation}: a drone is called off its target`);
    first.hp = 0;
    d.step();
    assert.deepEqual(sentAt(d.think()), [next.id], `${nation}: a drone without a target is left to fall`);
  }

  // ---- The team keeps out of it ----
  {
    const d = new Desk('normal');
    const team = d.team(44, 32);
    const back = naming(d.think(), team);
    assert.ok(back.length === 1 && back[0].type === 'MOVE' && !back[0].attackMove && back[0].target.x < 30, `it waits in front of its base: ${JSON.stringify(back)}`);
    const found = d.team(27, 32);
    d.foe('rifleman', 27 + AI_DRONE_FOUND_TILES - 1, 32);
    const away = naming(d.think(), found);
    assert.ok(away.length === 1 && away[0].type === 'MOVE' && away[0].target.x <= 26, `found, and it stays: ${JSON.stringify(away)}`);
    // Reloading, it runs also from what it could launch at; loaded, it launches.
    const e = new Desk('normal');
    const caught = e.team(27, 32);
    const tank = e.foe('light_tank', 27 + AI_DRONE_FOUND_TILES - 1, 32);
    assert.deepEqual(naming(e.think(), caught).map((c) => c.type), ['ATTACK'], `${nation}: loaded and found`);
    Object.assign(caught, { cooldown: 100, order: 'attack', targetId: tank.id });
    assert.deepEqual(naming(e.think(), caught).map((c) => c.type), ['MOVE'], `${nation}: reloading and found`);
    // Among friends it is safer than on its way: it stays, and goes on launching.
    for (let i = 0; i < AI_DRONE_COMPANY; i++) d.unit(d.a, 'rifleman', 26, 31 + i);
    assert.deepEqual(naming(d.think(), found).filter((c) => c.type === 'MOVE'), [], 'it leaves those who protect it');
  }
  {
    // With somebody at home it waits there, on the side away from the enemy.
    const d = new Desk('normal');
    const team = d.team(18, 32);
    for (let i = 0; i < AI_DRONE_COMPANY; i++) d.unit(d.a, 'light_tank', 36, 30 + i);
    const [to] = naming(d.think(), team);
    assert.ok(to?.type === 'MOVE' && to.target.x > 28 && to.target.x < 36, `it waits by itself: ${JSON.stringify(to)}`);
  }
  {
    // While an army is out it waits behind that, however far the army goes.
    const post = (at: number, units: number) => {
      const d = new Desk('normal');
      const team = d.team();
      const attackers = (d.ai as unknown as { attackers: Set<number> }).attackers;
      for (let i = 0; i < units; i++) attackers.add(Object.assign(d.unit(d.a, 'light_tank', at, 28 + i), { order: 'move', moveTarget: { x: 60, y: 32 } }).id);
      const [to] = naming(d.think(), team);
      return to?.type === 'MOVE' && !to.attackMove ? to.target.x : null;
    };
    assert.equal(post(56, AI_DRONE_FRONT_UNITS - 1), null, 'it follows a handful of units');
    const near = post(56, 8);
    assert.ok(near !== null && near > 30 && near <= 56 - AI_DRONE_BEHIND_TILES, `behind an army at 56 it waits at ${near}`);
    assert.equal(post(30 + AI_DRONE_BEHIND_TILES, 8), null, 'an army that has hardly left');
    const far = post(63, 8);
    assert.ok(far !== null && far > near && far <= 63 - AI_DRONE_BEHIND_TILES, `behind an army at 63 it waits at ${far}`);
  }
  {
    // The Airlift takes the dearest unit at home to the wave, but no team.
    const flies = (id: string) => {
      const d = new Desk('normal');
      d.sim.state.players[0].powerCooldowns.fill(0);
      d.sim.getTerritory().owners.fill(0).forEach((_, i, land) => (land[i] = i % d.sim.state.width < 40 ? 1 : 0));
      d.unit(d.a, id, 25, 32);
      const attackers = (d.ai as unknown as { attackers: Set<number> }).attackers;
      for (let i = 0; i < 4; i++) attackers.add(d.unit(d.a, 'light_tank', 52, 20 + i).id);
      return d.think(3).some((c) => c.type === 'USE_POWER' && c.powerId === 'airlift');
    };
    assert.deepEqual([flies('light_tank'), flies(TEAM)], [true, false], 'who is flown to the wave');
  }
  for (const level of WITH) {
    // Everything that marches: a wave, whoever defends, whoever steps aside. Not one order for a team, and it fills no place in the wave.
    const d = new Desk(level);
    const st = d.sim.state as { tick: number };
    const { firstWave } = aiProfiles(d.sim.config)[level];
    st.tick = 20 * 60 * 6;
    const teams = [d.team(25, 32), d.team(25, 32), d.team(25, 32)];
    d.army(firstWave - 1);
    const marches = (cmds: LocalCommand[]) => cmds.filter((c) => c.type === 'MOVE' && c.attackMove);
    assert.equal(marches(d.think(6)).length, 0, `${level}: teams make up for a missing unit of the wave`);
    d.army(1);
    const wave = d.think(6);
    assert.ok(marches(wave).length > 0, `${level}: setup: no wave`);
    assert.ok(teams.flatMap((t) => naming(wave, t)).every((c) => c.type === 'MOVE' && !c.attackMove && c.unitIds.length === 1), `${level}: a team marches`);
    d.foe('rifleman', 40, 40, false);
    const defence = d.think(3);
    assert.ok(marches(defence).length > 0 && teams.every((t) => !marches(defence).some((c) => 'unitIds' in c && c.unitIds.includes(t.id))), `${level}: a team defends the base with its body`);
  }

  // ---- And fears them ----
  for (const level of LEVELS) {
    const d = new Desk(level);
    d.army(10);
    assert.equal(orders(d.think(5), AIR_GUARD.id), 0, `${level}: an air defence vehicle before anything flew`);
    const enemy = d.unit(d.b, TEAM, 58, 32);
    const target = d.unit(d.a, 'light_tank', 40, 32);
    d.unit(d.b, 'engineer', 40, 35);
    d.b.credits = 10_000;
    enemy.cooldown = 0;
    d.step(['n-1', { type: 'ATTACK', unitIds: [enemy.id], targetId: target.id }]);
    const drone = d.sim.state.entities.find((e) => e.flight);
    assert.ok(drone, 'setup: no drone');
    for (let i = 0; i < 200 && !d.sim.canSee('n-0', drone); i++) d.step();
    assert.ok(d.sim.canSee('n-0', drone) && !drone.flight!.end, 'setup: the drone is not in sight');
    assert.ok(orders(d.think(5, () => (d.a.credits = 20_000)), AIR_GUARD.id) > 0, `${level}: has seen a drone and orders none`);
    // It is lost at once. A cheap drone must not cost its victim one vehicle after the other.
    const later = (ticks: number) => void ((d.sim.state as { tick: number }).tick += ticks);
    assert.equal(orders(d.think(5, () => (d.a.credits = 20_000)), AIR_GUARD.id), 0, `${level}: another one right after the last`);
    later(AI_AIR_GUARD_AGAIN_TICKS);
    assert.ok(orders(d.think(5, () => (d.a.credits = 20_000)), AIR_GUARD.id) > 0, `${level}: none in the place of a lost one`);
    later(AI_AIR_GUARD_AGAIN_TICKS);
    d.unit(d.a, AIR_GUARD.id, 32, 30);
    for (const e of d.sim.state.entities) if (e.typeId === 'light_tank') e.hp = 0;
    assert.equal(orders(d.think(5, () => (d.a.credits = 20_000)), AIR_GUARD.id), 0, `${level}: a second one for ten units`);
  }
}
for (nation of [...(Object.keys(DRONE_ROWS) as PlayableCountryId[]), 'japan'] as const) keepsTheRules();

// ---- A whole match ----
{
  const sim = new Simulation({ matchId: 'DRONES', matchSeed: 7100, tickRateHz: 20, inputDelayTicks: 1, mapId: 'usa', ...NEW_BATTLE, drones: true, players: ['usa', 'russia'].map((countryId, i) => ({ id: `n-${i}`, name: `N${i}`, slot: i, countryId })) });
  const ais = (['hard', 'medium'] as const).map((level, i) => new AIController(sim, `n-${i}`, level, new Set()));
  const said = { ATTACK: 0, MOVE: 0, STOP: 0 };
  let launched = 0;
  while (sim.state.phase !== 'finished' && sim.tick < 20 * 60 * 16) {
    const cmds: GameCommand[] = [];
    for (const [i, ai] of ais.entries()) {
      const { credits } = sim.getPlayer(`n-${i}`);
      let spent = 0;
      ai.update().forEach((c, seq) => {
        cmds.push({ ...c, playerId: ai.playerId, tick: sim.tick + 1, seq } as GameCommand);
        const teams = 'unitIds' in c ? c.unitIds.filter((id) => sim.getEntity(id)?.typeId === TEAM).length : 0;
        if (!teams) return;
        const where = `tick ${sim.tick}, n-${i}: ${JSON.stringify(c)}`;
        assert.ok(c.type === 'ATTACK' || c.type === 'STOP' || (c.type === 'MOVE' && !c.attackMove), where);
        assert.ok('unitIds' in c && teams === c.unitIds.length, `a team among others: ${where}`);
        said[c.type]++;
        if (c.type === 'MOVE') {
          // Never in front of its nation's guns; it looks for open ground up to six tiles around.
          const his = sim.getPlayer(`n-${1 - i}`).spawn;
          const from = ({ x, y }: { x: number; y: number }) => Math.hypot(x - his.x, y - his.y);
          const first = Math.min(...sim.state.entities.filter((e) => e.ownerId === `n-${i}` && e.hp > 0 && !e.flight && e.typeId !== TEAM).map((e) => from({ x: e.x / S, y: e.y / S })));
          assert.ok(from(c.target) >= first - 6, `in front of everybody: ${where}`);
        }
        if (c.type !== 'ATTACK') return;
        const t = sim.getEntity(c.targetId)!;
        spent += sim.getUnitDef(sim.getEntity(c.unitIds[0])!)!.weapon!.sends!.cost * teams;
        const paid = sim.state.entities.some((e) => e.flight && (c.unitIds as number[]).includes(e.flight.teamId) && isOrphan(e, sim.getEntity(e.targetId!), (a, b) => sim.isHostile(a, b)));
        assert.ok(sim.canSee(`n-${i}`, t) && (paid || credits - spent >= AI_DRONE_BANK), `unseen, or out of an empty bank: ${where}`);
        assert.ok(c.unitIds.every((id) => sim.droneForecast(id, t.id)?.jammed === false), `it will be jammed: ${where}`);
        const harvesters = sim.state.entities.filter((e) => e.ownerId === t.ownerId && e.hp > 0 && e.cargoCapacity > 0).length;
        assert.ok(t.cargoCapacity === 0 || (i === 0 && harvesters > 1), `at a harvester: ${where}`);
      });
    }
    sim.step(cmds.sort(compareCommands));
    launched += sim.state.entities.filter((e) => e.flight?.launchedTick === sim.tick).length;
  }
  assert.ok(launched > 0, 'setup: nobody launched a drone in the whole match');
  console.log(`droneAi: teams, targets, jammers, guns, money, hiding and marching ok; one match of ${Math.round(sim.tick / 1200)} minutes: ${launched} launches, orders to teams: ${said.ATTACK} attack, ${said.MOVE} move, ${said.STOP} stop`);
}
