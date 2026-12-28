/**
 * Riding a unit (game/viewControl.ts through the real controller), run by test:relay: a unit left in a paused
 * match or driven by a page that was reloaded is always handed back, an idle one looks after itself, the
 * view moves on when its unit falls, stale keys never reach the next unit, the ride offered first is one worth having,
 * the squad follows, attacks and holds, G goes to the unit in trouble, a building goes up from the seat, and the
 * choice after a loss is the player's.
 */

import { NEUTRAL_OWNER_ID, SUBTILES_PER_TILE as S, type Entity, type LocalCommand, type MapEvent } from '@/engine';
import type { MatchConfig } from '@/shared/types';
import { airliftRefusal } from '@/engine/airlift';
import { LandingGround, planAirlift } from '../airliftPlan';
import { afterLoss, frontRide } from '../rideChoice';
import { Squad } from '../squad';
import type { BattleView } from '../../game3d/BattleView';

const g = globalThis as unknown as Record<string, unknown>;
g.window ??= globalThis;
g.matchMedia = () => ({ matches: true, addEventListener() {} });
g.addEventListener ??= () => {};

let failures = 0;
function check(ok: unknown, what: string): void {
  if (ok) return;
  failures++;
  console.error(`FAIL: ${what}`);
}

const battle = {
  view: { mode: 'command', followId: null, lookYaw: 0, lookPitch: 0, sight: 0 },
  aim: { x: 0, y: 0, z: 0 },
  eye: { x: 0, y: 5, z: 0 },
  look: { x: 1, y: 0, z: 0 },
  overGlobe: false,
  flying: false,
  globeZoom: () => 0.01,
  snap: () => {},
  groundAhead: () => 2,
  heightAt: () => 0,
  unitSize: () => null,
  roofOf: () => 1,
  hasTurret: () => true,
  cabinOf: () => false,
  motionOf: () => 'wheeled',
  toScreen: () => ({ x: 0, y: 0 }),
  toGrid: () => ({ x: 0, y: 0 }),
  pxPerTile: () => 40,
} as unknown as BattleView;

async function main(): Promise<void> {
  const { GameController } = await import('../controller');
  const config: MatchConfig = {
    matchId: 'RIDING', matchSeed: 5, tickRateHz: 20, inputDelayTicks: 1, mapId: 'random', airlift: true,
    players: [
      { id: 'me', name: 'Me', slot: 0, countryId: 'usa' },
      { id: 'ai', name: 'AI', slot: 1, countryId: 'russia' },
    ],
  };
  const c = new GameController(config, 'me', []);
  const { sim, views } = c;
  sim.state.tiles.fill(0);
  views.mount(battle);
  const loop = (c as unknown as { loop: { stepAvailable(n: number): number } }).loop;
  const keys = c as unknown as { onKeyDown(e: unknown): void; onKeyUp(e: unknown): void; issue(c: LocalCommand): boolean };
  const event = (key: string, repeat = false) => ({ key, code: key === ' ' ? 'Space' : /\d/.test(key) ? `Digit${key}` : `Key${key.toUpperCase()}`, repeat, target: null, preventDefault() {}, stopPropagation() {} });
  const press = (key: string, repeat = false) => keys.onKeyDown(event(key, repeat));
  const run = (n: number) => {
    for (let i = 0; i < n; i++) if (!c.isPaused) loop.stepAvailable(1);
  };
  run(2);
  const own = () => sim.state.entities.filter((e) => e.kind === 'unit' && e.ownerId === 'me' && e.hp > 0);
  const spawn = (typeId: string, tx: number, ty: number): Entity => {
    const p = sim.getPlayer('me');
    const u = (sim as unknown as { spawnUnitNear(a: unknown, b: unknown, near: Entity): Entity }).spawnUnitNear(p, p.techTree.units[typeId], own()[0]);
    u.x = u.prevX = tx * S + S / 2;
    u.y = u.prevY = ty * S + S / 2;
    return u;
  };
  const home = sim.getPlayer('me').spawn;
  for (const u of own()) if (u.typeId !== 'mcv') u.hp = 0;
  const [bx, by] = [Math.min(50, Math.max(14, home.x)), Math.min(50, Math.max(14, home.y))];
  spawn('rifleman', bx + 1, by + 1);
  const tank = spawn('light_tank', bx + 4, by);
  const buggy = spawn('recon_buggy', bx - 4, by);
  run(2);
  c.centerOnTile(bx, by);

  // Space goes to what an alert tells of, not to where something was a minute ago, nor to an event that has ended.
  {
    const audio = (c as unknown as { audio: { alert(kind: string, x: number, y: number, nowMs: number): void; alertLog: unknown[] } }).audio;
    const space = (kind: string, age: number) => {
      audio.alertLog.length = 0;
      audio.alert(kind, 20 * S, 20 * S, performance.now() - age);
      c.centerOnTile(bx, by);
      const { x, y } = (c as unknown as { cam: { x: number; y: number } }).cam;
      press(' ');
      const now = (c as unknown as { cam: { x: number; y: number } }).cam;
      return now.x !== x || now.y !== y;
    };
    check(space('unit_lost', 3000), 'Space does not go to where a unit was lost just now');
    check(!space('unit_lost', 60_000), 'Space goes to where a unit was lost a minute ago');
    check(!space('event_prize', 3000), 'Space goes to an event that is over');
    audio.alertLog.length = 0;
  }

  // V with nothing selected: something quick on wheels, not the soldier who happens to be nearest.
  press('v');
  check(views.pilot && ['light_tank', 'recon_buggy'].includes(views.pilot.unit?.typeId ?? ''), `V rides ${views.pilot?.unit?.typeId}`);
  press('v');
  check(views.pilot?.mode === 'first', 'V over the shoulder does not go to first person');
  press('v');
  check(views.pilot?.mode === 'third', 'V in first person does not go back to third person');
  check(c.cursorMode === 'normal', 'V armed the Sell tool');
  run(12);
  check(!sim.drivenUnitOf('me'), 'a unit nobody steers is taken from its own orders');

  // W drives; E goes on, and the W still held does not steer the next unit.
  press('w');
  run(6);
  const first = views.pilot!.unitId;
  check(sim.drivenUnitOf('me')?.id === first, 'W does not take the wheel');
  press('e');
  const second = views.pilot!.unitId;
  check(second !== first && second !== own().find((u) => u.typeId === 'mcv')?.id, 'E did not go to another armed unit');
  press('w', true);
  run(6);
  check(!sim.drivenUnitOf('me') && views.pilot!.ahead === 0, 'a key held since the last unit steers this one');
  keys.onKeyUp(event('w'));
  press('w');
  run(6);
  check(sim.drivenUnitOf('me')?.id === second, 'a fresh W does not steer');
  keys.onKeyUp(event('w'));
  run(5 * 20);
  check(!sim.drivenUnitOf('me') && views.pilot?.unitId === second, 'hands off for a while: the unit is not given back to itself');

  // Left while paused: handed back as soon as the match goes on, and it obeys again.
  press('w');
  run(6);
  c.togglePause(true);
  press('Escape');
  check(!views.pilot, 'Esc does not leave the unit while paused');
  c.togglePause(false);
  run(4);
  const u = sim.getEntity(second)!;
  check(!u.drive, 'a unit left in a paused match drives on by itself');
  keys.issue({ type: 'MOVE', unitIds: [second], target: { x: bx, y: by + 5 } });
  run(4);
  check(u.order === 'move', 'the unit left while paused ignores its orders');

  // A page reloaded with W held: the replay leaves the seat driving and nobody in the seat.
  keys.issue({ type: 'DRIVE', unitId: second, heading: 0, throttle: 1 });
  run(20);
  check(!sim.drivenUnitOf('me'), 'a unit driven before a reload is never handed back');

  // Hurt and out of the fight, the unit is mended with nobody at the keys (MatchConfig.bigFights).
  {
    const match = new GameController({ ...config, matchId: 'MENDS', bigFights: true }, 'me', []);
    match.views.mount(battle);
    const inner = (match as unknown as { loop: { stepAvailable(n: number): number } }).loop;
    const m = match.sim;
    const me = m.getPlayer('me');
    const hurt = (m as unknown as { spawnUnitNear(a: unknown, b: unknown, near: Entity): Entity }).spawnUnitNear(me, me.techTree.units['light_tank'], m.state.entities.find((e) => e.ownerId === 'me')!);
    inner.stepAvailable(1);
    hurt.hp = hurt.maxHp >> 1;
    hurt.lastHitTick = m.tick;
    match.views.enter(hurt);
    for (let i = 0; i < 30 * 20; i++) inner.stepAvailable(1);
    check(hurt.hp > hurt.maxHp * 0.6, `after 30 s without a key the hull is at ${Math.round((100 * hurt.hp) / hurt.maxHp)}% of the 50% it had`);
    for (let i = 0; i < 60 * 20 && hurt.hp < hurt.maxHp; i++) inner.stepAvailable(1);
    for (let i = 0; i < 20; i++) inner.stepAvailable(1);
    check(hurt.hp === hurt.maxHp && !m.drivenUnitOf('me'), 'a whole unit nobody steers is not given back to itself');
    match.dispose();
  }

  // The unit falls: the view stays a moment, then goes on to the next armed one; E and V do nothing silly.
  let attacks = 0;
  c.attackWithArmy = () => void attacks++;
  views.enter(tank);
  tank.hp = 0;
  run(1);
  check(views.pilot && views.mourning, 'the view is thrown out the moment its unit falls');
  check(/^Hit from out of sight/.test(views.fallen?.last.cause ?? '') && /^You lasted 0:0\d and destroyed nothing/.test(views.fallen?.last.ride ?? ''), `the loss screen says ${JSON.stringify(views.fallen?.last)}`);
  press('v');
  check(views.mourning && c.cursorMode === 'normal', 'V does something while the unit falls');
  press('e');
  check(views.pilot?.unitId === buggy.id || views.pilot?.unit?.typeId === 'rifleman', 'E does not take over the next unit');
  for (const e of own()) if (e.typeId !== 'mcv') e.hp = 0;
  run(1);
  views.afterStep(performance.now() + 5000);
  check(!views.pilot, 'the ride goes on without an armed unit');
  press('e');
  press('v');
  check(attacks === 0 && !views.pilot, 'E or V just after the loss gives an order');

  // A dialog frees the mouse and lets go of the keys, and the ride goes on after it.
  const last = spawn('light_tank', bx, by + 3);
  run(1);
  views.enter(last);
  press('w');
  run(3);
  views.suspend(true);
  run(3);
  check(views.pilot?.unitId === last.id && last.drive?.throttle === 0, 'a dialog leaves the unit driving, or ends the ride');

  views.suspend(false);
  press('Escape');

  // The squad: near armed units follow the leader, attack what it aims at and then fall in again, and hold.
  for (const e of own()) if (e.typeId !== 'mcv') e.hp = 0;
  const lead = spawn('recon_buggy', bx, by + 3);
  const mate = spawn('light_tank', bx + 2, by + 3);
  const distant = spawn('light_tank', bx + 2, by - 13);
  run(1);
  const place = (e: Entity, x: number, y: number) => {
    e.x = e.prevX = x * S;
    e.y = e.prevY = y * S;
  };
  const gap = () => Math.hypot(mate.x - lead.x, mate.y - lead.y) / S;
  views.enter(lead);
  press('1');
  run(30);
  check(views.squad.order === 'follow' && !views.squad.ids.has(distant.id), 'follow me reaches a unit far away, or nobody');
  place(lead, bx + 9, by + 3);
  views.pilot!.drive.x = bx + 9;
  const before = gap();
  run(120);
  check(gap() < 3 && gap() < before, `the squad does not keep up (${gap().toFixed(1)} tiles behind)`);
  const foe = (sim as unknown as { spawnUnitNear(a: unknown, b: unknown, near: Entity): Entity }).spawnUnitNear(sim.getPlayer('ai'), sim.getPlayer('ai').techTree.units['light_tank'], lead);
  place(foe, bx + 13, by + 3);
  views.pilot!.sighted.entity = foe;
  press('2');
  run(3);
  check(views.squad.order === 'attack' && mate.targetId === foe.id && !mate.autoTarget, 'attack my target does not name the target');
  foe.hp = 0;
  run(25);
  check(views.squad.order === 'follow', 'the squad does not fall in again after the attack');
  press('3');
  run(3);
  check(views.squad.order === 'hold' && mate.holdPosition, 'hold here does not hold');
  // Loop 100: told to follow once more, whoever stands idle far away comes too, and stays called on the whole road.
  place(distant, bx + 2, by - 13);
  const far = spawn('light_tank', bx + 40, by + 3);
  run(1);
  const away = (e: Entity) => Math.hypot(e.x - lead.x, e.y - lead.y) / S;
  const road = away(far);
  press('1');
  run(3);
  check(!views.squad.ids.has(far.id), 'the first follow me already calls the whole army');
  press('1');
  run(3);
  check(views.squad.ids.has(far.id) && views.squad.ids.has(distant.id) && views.squad.away(views.pilot!.drive).length === 0, 'follow me, told twice, does not call the idle army');
  run(500);
  check(away(far) < road - 10 && views.squad.ids.has(far.id), `a unit called from ${road.toFixed(0)} tiles away is still ${away(far).toFixed(0)} away`);
  far.hp = 0;
  press('3');
  run(3);
  views.squad.dismiss();
  {
    // A large squad gets several places to go to: sent to one or two, its tanks would drive into each other.
    const tanks = Array.from({ length: 36 }, (_, i) => ({ ...mate, id: 9000 + i, x: (20 + (i % 6)) * S, y: (20 + Math.floor(i / 6)) * S, hp: 1, transportId: null, drive: undefined }) as unknown as Entity);
    const sent: { to: string; units: number }[] = [];
    const squad = new Squad({
      sim: { getEntity: () => undefined, getUnitDef: () => ({ weapon: {} }), tick: 0, state: { width: 64, height: 64 } } as never,
      driveable: () => tanks,
      order: (cmd) => (cmd.type === 'MOVE' && sent.push({ to: `${cmd.target.x},${cmd.target.y}`, units: cmd.unitIds.length }), true),
      sees: () => true,
    });
    const told = squad.give('follow', { unitId: 1, x: 23, z: 23, yaw: 0 }, null, { x: 23, z: 23 });
    check(told === 36 && sent.reduce((n, o) => n + o.units, 0) === 36, `of 36 followers ${told} are told where to go, in orders for ${sent.map((o) => o.units).join(', ')}`);
    check(new Set(sent.map((o) => o.to)).size === sent.length && sent.every((o) => o.units <= 7), `too many followers are sent to one place: ${sent.map((o) => `${o.units} to ${o.to}`).join('; ')}`);
  }
  distant.order = 'idle';
  distant.path = [];
  place(distant, bx + 2, by - 13);
  place(lead, bx + 9, by + 3);
  views.pilot!.drive.x = bx + 9;
  run(1);

  // Whoever shoots at the leader is answered by the squad that follows him, which then falls in again.
  {
    place(lead, bx + 2, by + 3);
    place(mate, bx + 1, by + 5);
    views.pilot!.drive.x = bx + 2;
    views.pilot!.drive.z = by + 3;
    mate.hp = mate.maxHp;
    press('1');
    run(3);
    const sniper = (sim as unknown as { spawnUnitNear(a: unknown, b: unknown, near: Entity): Entity }).spawnUnitNear(sim.getPlayer('ai'), sim.getPlayer('ai').techTree.units['light_tank'], lead);
    place(sniper, bx + 8, by + 3);
    sniper.lastFireTargetId = lead.id;
    lead.lastHitTick = sniper.lastFireTick = sim.tick;
    run(3);
    check(mate.order === 'attack' && mate.targetId === sniper.id && !mate.autoTarget && views.squad.order === 'follow', `the squad leaves its leader alone under fire (${mate.order}, ${views.squad.order})`);
    sniper.hp = 0;
    run(25);
    check(mate.order !== 'attack' && gap() < 5, 'the squad does not fall in again after the answer');
    views.squad.dismiss();
    for (const e of [lead, mate]) Object.assign(e, { hp: e.maxHp, lastHitTick: -1 });
    run(2);
  }

  // R: the unit drives on by itself with its player in the seat, and gives the wheel back when steered.
  place(lead, bx + 2, by + 3);
  run(2);
  views.driveTo({ x: bx + 9.5, y: by + 3.5, label: 'the test', kind: 'place' });
  run(12);
  check(views.pilot?.unitId === lead.id && views.course !== null && lead.order === 'move', 'the unit does not drive on by itself');
  press('w');
  run(3);
  check(views.course === null && lead.drive?.throttle === 1, 'steering does not take the wheel back');
  keys.onKeyUp(event('w'));
  views.driveTo({ x: bx + 9.5, y: by + 3.5, label: 'the test', kind: 'place' });
  run(160);
  check(views.course === null && Math.hypot(lead.x / S - bx - 9.5, lead.y / S - by - 3.5) < 4, 'the unit does not arrive by itself, or never says so');

  // Driving itself with sense: alone it stops short of the enemy, with idle units about it waits for them and goes in
  // with them, stops to fire, pulls back when badly hit, and ends on the crate it was sent to.
  {
    // With a picture after every tick, as in play: the squad follows the unit as it is shown.
    const run = (n: number) => {
      for (let k = 0; k < n; k++) {
        loop.stepAvailable(1);
        views.frame(performance.now(), 50, 1);
      }
    };
    const said = () => (c as unknown as { hint: { text: string } | null }).hint?.text ?? '';
    const enemy = sim.getPlayer('ai');
    const west = bx + 30 < 62;
    const far = west ? bx + 30 : bx - 30;
    const at = { x: far + 0.5, y: by + 3.5, label: 'ENEMY', kind: 'enemy' as const };
    const toGo = (e: Entity) => Math.hypot(e.x / S - at.x, e.y / S - at.y);
    const clear = () => {
      for (const e of sim.state.entities) if (e.kind === 'unit' && e !== lead && e !== mate && e !== distant && e.typeId !== 'mcv') e.hp = 0;
      views.squad.dismiss();
      run(2);
    };
    const seat = () => {
      place(lead, bx + 0.5, by + 3.5);
      lead.hp = lead.maxHp;
      run(3);
    };
    const aside = [mate, distant].map((e) => ({ e, x: e.x / S, y: e.y / S }));
    for (const { e } of aside) place(e, bx < 32 ? 61.5 : 2.5, by < 32 ? 61.5 : 2.5);
    clear();
    seat();
    views.driveTo(at);
    check(/stopping short/.test(said()), `alone it sets off saying "${said()}"`);
    let closest = Infinity;
    for (let i = 0; i < 600 && views.course; i++) {
      run(1);
      closest = Math.min(closest, toGo(lead));
    }
    check(!views.course && closest > 11 && closest < 15 && /Stopped short/.test(said()), `alone it goes to ${closest.toFixed(1)} tiles from the enemy: "${said()}"`);

    // Review round 2: in the middle of an army that is busy with its own attack it goes on with it, near the enemy too.
    {
      const near = far + (west ? -10 : 10);
      place(lead, near + 0.5, by + 3.5);
      views.driveTo(at);
      check(!views.course && /tell units to follow/.test(said()), `10 tiles from the enemy and alone it says "${said()}"`);
      const army = [0, 1, 2].map((i) => spawn('light_tank', near, by + 1 + i * 2));
      for (const u of army) u.order = 'move';
      views.squad.dismiss();
      views.driveTo(at);
      check(!!views.course && /with the army around you/.test(said()), `with the army around it says "${said()}"`);
      run(40);
      check(toGo(lead) < 9.5, `with the army it stays ${toGo(lead).toFixed(1)} tiles off`);
      for (const u of army) u.hp = 0;
      clear();
    }
    seat();
    const mates = [0, 1, 2].map((i) => spawn('light_tank', bx + (west ? -11 : 11), by + 1 + i * 2));
    run(2);
    views.driveTo(at);
    check(/^Waiting for 3 units/.test(said()), `it does not wait for the squad: "${said()}"`);
    run(20);
    check(toGo(lead) > 28, 'it sets off before the squad is there');
    const foes = [0].map((i) => {
      const f = (sim as unknown as { spawnUnitNear(a: unknown, b: unknown, near: Entity): Entity }).spawnUnitNear(enemy, enemy.techTree.units['heavy_tank'] ?? enemy.techTree.units['main_battle_tank'] ?? enemy.techTree.units['light_tank'], lead);
      place(f, far + 0.5, by + 3.5 + i);
      return f;
    });
    for (let i = 0; i < 900 && lead.order !== 'attack' && views.course; i++) run(1);
    const beside = mates.filter((m) => m.hp > 0 && Math.hypot(m.x - lead.x, m.y - lead.y) / S < 10).length;
    check(lead.order === 'attack' && beside >= 2, `it meets the enemy with ${beside} of 3 beside it, on "${lead.order}"`);
    run(3);
    check(/Enemy in range/.test(said()), `it does not say it stopped to fire: "${said()}"`);
    const reach = sim.getUnitDef(lead)!.weapon!.rangeTiles;
    for (let i = 0; i < 60; i++) {
      lead.hp = lead.maxHp;
      foes[0].hp = foes[0].maxHp;
      run(1);
    }
    check(toGo(lead) > reach - 2, `it drives into the enemy (${toGo(lead).toFixed(1)} tiles, range ${reach})`);

    // Badly hit: home, without a stop to shoot. The yard is the base.
    if (!sim.state.entities.some((e) => e.ownerId === 'me' && e.kind === 'structure')) c.deployMcvNow();
    for (let i = 0; i < 30; i++) {
      lead.hp = lead.maxHp;
      foes[0].hp = foes[0].maxHp;
      run(1);
    }
    lead.hp = Math.floor(lead.maxHp * 0.3);
    lead.lastHitTick = sim.tick;
    foes[0].hp = 0;
    const from = toGo(lead);
    run(2);
    check(/^Hull at .*pulling back/.test(said()) && views.course?.kind === 'home', `badly hit it says "${said()}"`);
    run(60);
    check(toGo(lead) > from + 2, 'badly hit it does not turn back');
    if (views.course) views.toggleCourse();

    // Review 3: R drove on to an event that was over, and to an enemy base no army was ready for.
    {
      clear();
      seat();
      const events = sim.state.mapEvents as MapEvent[];
      const over = { id: 98, kind: 'satellite', x: Math.round(at.x), y: Math.round(at.y), announcedTick: sim.tick, startTick: sim.tick, endTick: sim.tick + 9999, overTick: -1, crates: [], route: [], truckIds: [], trucksSent: 0, holderId: null, progress: 0, contested: false } as unknown as MapEvent;
      events.push(over);
      views.driveTo({ x: at.x, y: at.y, label: 'the satellite', kind: 'place', eventId: 98 });
      run(10);
      check(!!views.course, 'it stops for an event that is still on');
      over.overTick = sim.tick;
      run(3);
      check(!views.course && /over/i.test(said()), `an event that is over leaves the unit driving there: "${said()}"`);
      events.pop();
      const marks = (c as unknown as { landmarkCache: { tick: number }; landmarks(): { x: number; y: number; kind: string; early?: boolean }[] });
      marks.landmarkCache.tick = -99;
      const base = marks.landmarks().find((l) => l.kind === 'enemy');
      check(base?.early, 'with one tank the enemy base is not marked as too strong');
      const { pilot } = views;
      // V starts with a look at the enemy: that is no wish to go there.
      pilot!.lookYaw = Math.atan2(base!.y - lead.y / S, base!.x - lead.x / S);
      const offer = views.courseAhead() as { label: string; kind: string } | null;
      check(offer && offer.kind !== 'enemy', `with one tank R offers ${offer?.label}`);
      const host = c as unknown as { outing(): unknown };
      const { outing } = host;
      host.outing = () => null;
      const last = views.courseAhead() as { kind: string; early?: boolean } | null;
      check(last && (last.kind !== 'enemy' || last.early), 'with nowhere else to go R does not name the danger');
      host.outing = outing;
    }

    // ... and an attack whose units its driver calls is his: its line went on about nobody.
    {
      clear();
      seat();
      const army = Array.from({ length: 12 }, (_, i) => spawn('light_tank', bx + (i % 4), by + 5 + Math.floor(i / 4)));
      run(3);
      (c as unknown as { startAttack(...a: unknown[]): unknown }).startAttack(army, { x: Math.round(at.x), y: Math.round(at.y) });
      run(4);
      const running = () => c.buildHudSnapshot().attackUnderway;
      check(!!running(), 'no attack to call units from');
      views.command('follow');
      run(4);
      check(!running() && /army follows you/.test(said()) && views.squad.ids.size >= army.length - 1, `called from the attack: ${JSON.stringify(running())}, ${views.squad.ids.size} follow, "${said()}"`);
      for (const u of army) u.hp = 0;
      clear();
    }

    // With the army round it: behind the army, out of the guns' reach, and R leads back to the attack.
    clear();
    seat();
    foes[0].hp = foes[0].maxHp;
    place(foes[0], far + 0.5, by + 3.5);
    lead.hp = lead.maxHp;
    const flank = lead.x / S + (west ? -2 : 2);
    const host = [0, 1, 2, 3].map((i) => spawn('light_tank', flank, by + 1 + i * 2));
    for (const u of host) u.order = 'move';
    views.driveTo(at);
    run(4);
    const line = toGo(lead);
    lead.hp = Math.floor(lead.maxHp * 0.3);
    lead.lastHitTick = sim.tick;
    run(1);
    check(/pulling back behind your army/.test(said()) && views.course?.kind === 'place', `in the middle of the army it says "${said()}"`);
    for (let i = 0; i < 900 && views.course; i++) run(1);
    const back = toGo(lead) - line;
    check(!views.course && back > 2 && back < 30 && /^Behind your army/.test(said()), `it stops ${back.toFixed(1)} tiles behind the line and says "${said()}"`);
    lead.hp = lead.maxHp;
    run(2);
    check(/^Hull mended\. R: back to/.test(said()), `with a whole hull it says "${said()}"`);
    views.toggleCourse();
    check(views.course?.kind === 'enemy', 'R does not lead back to the attack');
    if (views.course) views.toggleCourse();

    // Those who follow it fight on where it left them; and whoever takes another unit is not sent on the first one's way.
    seat();
    lead.hp = lead.maxHp;
    for (const u of host) u.hp = u.maxHp;
    views.command('follow');
    views.driveTo(at);
    run(4);
    check(views.squad.order === 'follow', 'nobody follows the unit that is to be hit');
    lead.hp = Math.floor(lead.maxHp * 0.3);
    lead.lastHitTick = sim.tick;
    run(1);
    check(/pulling back behind your army/.test(said()) && views.squad.order === 'attack', `it falls back and those who follow turn round with it (${views.squad.order}): "${said()}"`);
    for (let i = 0; i < 900 && views.course; i++) run(1);
    lead.hp = lead.maxHp;
    run(2);
    const kept = views as unknown as { selfDrive: { wayBack: unknown } };
    check(kept.selfDrive.wayBack, 'the way back is gone before anybody left the seat');
    views.leave();
    check(!kept.selfDrive.wayBack, 'the way back outlives the ride');
    views.enter(lead);
    for (const u of host) u.hp = 0;
    clear();

    // The crate it was sent to, not a spot beside it.
    clear();
    seat();
    const crate = { x: bx + 8, y: by + 3, takenBy: null as string | null, takenTick: 0 };
    const other = { x: bx + 9, y: by + 8, takenBy: null as string | null, takenTick: 0 };
    const events = sim.state.mapEvents as MapEvent[];
    events.push({ id: 99, kind: 'supply', x: bx + 8, y: by + 5, announcedTick: sim.tick, startTick: sim.tick, endTick: sim.tick + 9999, overTick: -1, crates: [crate, other], route: [], truckIds: [], trucksSent: 0, holderId: null, contested: false, progress: 0 });
    views.driveTo({ x: crate.x + 0.5, y: crate.y + 0.5, label: 'the Supply drop', kind: 'crate' });
    let taken = false;
    for (let i = 0; i < 400 && views.course; i++) {
      // The match has no events of its own, so the crate is taken here by the rule of mapEvents.ts.
      if (Math.hypot(lead.x / S - crate.x - 0.5, lead.y / S - crate.y - 0.5) <= 1.25) [crate.takenBy, taken] = ['me', true];
      run(1);
    }
    check(taken && /^Crate collected/.test(said()), `it does not finish on its crate: "${said()}"`);
    crate.takenBy = null;
    seat();
    views.driveTo({ x: crate.x + 0.5, y: crate.y + 0.5, label: 'the Supply drop', kind: 'crate' });
    run(5);
    crate.takenBy = 'ai';
    run(2);
    check(Math.floor(views.course?.y ?? 0) === other.y, 'a crate somebody else took does not send it on to the next');
    other.takenBy = 'ai';
    run(2);
    check(!views.course && /crates are gone/.test(said()), `with every crate gone it says "${said()}"`);
    events.length = 0;

    // G while the ridden unit is the one being shot at.
    lead.hp = lead.maxHp;
    lead.lastHitTick = sim.tick;
    press('g');
    check(!/^No /.test(said()), `under fire itself, G says "${said()}"`);
    seat();
    for (const { e, x, y } of aside) place(e, x, y);
    clear();
  }

  // Build from the seat: the card's number puts the building up at the base, and Esc closes the cards, not the ride.
  const plants = () => sim.state.entities.filter((e) => e.ownerId === 'me' && e.typeId === 'power_plant').length;
  if (!sim.state.entities.some((e) => e.ownerId === 'me' && e.kind === 'structure')) c.deployMcvNow();
  run(60);
  press('z');
  press('1');
  run(3);
  check(plants() === 1, 'a building ordered from a unit does not go up');
  press('Escape');
  check(views.pilot?.unitId === lead.id && !c.releaseDeck(), 'Esc with the build cards up leaves the unit');

  // The same from a gamepad, start to finish, without leaving the unit or firing its other buttons.
  const pad = { connected: true, mapping: 'standard', axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })) };
  g.document ??= { hasFocus: () => true, documentElement: { dataset: {} } };
  Object.defineProperty(globalThis.navigator, 'getGamepads', { configurable: true, value: () => [pad] });
  const tap = (button: number) => {
    for (const on of [true, false]) {
      pad.buttons[button] = { pressed: on, value: on ? 1 : 0 };
      views.frame(performance.now(), 16, 1);
    }
  };
  const deck = () => c.buildHudSnapshot().deck;
  const PAD_BUTTON = { a: 0, b: 1, x: 2, y: 3, rb: 5, back: 8, up: 12, down: 13, left: 14, right: 15 };
  const order = views.squad.order;
  tap(PAD_BUTTON.left);
  check(deck().armed, 'the pad does not open the build cards');
  c.setDeckTab('structures');
  tap(PAD_BUTTON.right);
  const card = deck().cursorId;
  tap(PAD_BUTTON.right);
  tap(PAD_BUTTON.left);
  check(card !== null && deck().cursorId === card, 'the pad does not move over the cards and back');
  c.setDeckColumns(3);
  tap(PAD_BUTTON.down);
  check(deck().cursorId !== card, 'the pad does not move down a row');
  tap(PAD_BUTTON.up);
  tap(PAD_BUTTON.left);
  const stood = plants();
  check(deck().cursorId === 'power_plant', `the pad is on ${deck().cursorId}, not the first card`);
  tap(PAD_BUTTON.a);
  run(3);
  check(plants() === stood + 1, 'A on a build card does not build it');
  tap(PAD_BUTTON.rb);
  check(deck().tab !== 'structures' && views.course === null, 'RB does not change the tab, or also sets the unit off');
  check(views.pilot?.unitId === lead.id && views.squad.order === order, 'the pad on the build cards also orders the squad or leaves the unit');
  tap(PAD_BUTTON.b);
  check(!deck().armed && views.pilot?.unitId === lead.id, 'B on the build cards does not close them, or leaves the unit');

  // The whole map needs a radar and says so; a tap on it sends the unit there.
  tap(PAD_BUTTON.back);
  check(!views.wholeMap, 'the whole map opens without a radar');
  (c as unknown as { minimapOpen(): boolean }).minimapOpen = () => true;
  tap(PAD_BUTTON.back);
  check(views.wholeMap, 'Back does not show the whole map');
  const { minimapLayout, minimapPoint } = await import('../renderer');
  const L = minimapLayout(sim.state, 360);
  const to = { x: bx + 4, y: by + 6 };
  const spot = minimapPoint(L, to.x + 0.5, to.y + 0.5);
  c.driveToMapPoint(spot.x, spot.y, 360);
  const heading = views.course as { x: number; y: number } | null;
  check(heading?.x === to.x + 0.5 && heading.y === to.y + 0.5 && !views.wholeMap, `a tap on the map sends the unit to ${JSON.stringify(heading)}, or leaves the map open`);
  views.toggleCourse();
  pad.connected = false;
  views.frame(performance.now(), 16, 1);

  // Esc with the Controls card up closes the card, not the ride.
  press('?');
  press('Escape');
  check(views.pilot?.unitId === lead.id && !(c as unknown as { controlsOpen: boolean }).controlsOpen, 'Esc with the controls card up leaves the unit, or leaves the card up');

  // G: into the own unit being shot at.
  distant.lastHitTick = sim.tick;
  run(1);
  check(views.trouble() === distant, 'a unit under fire is not noticed');
  press('g');
  check(views.pilot?.unitId === distant.id, 'G does not go to the unit in trouble');

  // The choice after a loss: a number takes that unit, but not one pressed as the unit fell.
  distant.hp = 0;
  run(1);
  const options = views.fallen?.options ?? [];
  check(options.length === 2 && new Set(options.map((o) => o.id)).size === 2, 'the choice after a loss is not the units left');
  check(options[0]?.id === mate.id && options[0].why === 'Fresh', `the way on by itself after a loss is ${options[0]?.name} (${options[0]?.why})`);
  press('2');
  check(views.mourning, 'a key pressed as the unit fell already chose');
  await new Promise((r) => setTimeout(r, 500));
  // P stops the battle there too, and the choice waits with it.
  {
    const left = () => c.buildHudSnapshot().view?.fallen?.inS;
    const clock = performance.now;
    const before = left();
    press('p');
    check(c.isPaused, 'P does not pause while the player chooses where to go next');
    c.togglePause(true);
    performance.now = () => clock.call(performance) + 20_000;
    check(left() === before && c.buildHudSnapshot().view?.fallen?.held, `20 s of pause leave ${left()} of ${before} s to choose`);
    press('p');
    check(!c.isPaused, 'P does not end the pause while the player chooses');
    c.togglePause(false);
    run(1);
    check(views.mourning, 'a pause uses up the time to choose');
    await new Promise((r) => setTimeout(r, 500));
    press('2');
    performance.now = clock;
  }
  check(views.pilot?.unitId === options[1]?.id, 'the second choice does not take the second unit');

  // Three rifles beside each other were three cards that said the same.
  {
    const [x, y] = [home.x, home.y];
    const kept = own().filter((e) => e.typeId === 'rifleman').map((e) => [e, e.hp] as const);
    for (const [e] of kept) e.hp = 0;
    const rifles = [0, 1, 2].map((i) => spawn('rifleman', x + i, y + 9));
    const cards = () => afterLoss(sim, rifles, x, y + 9, new Set()).map((o) => o.id);
    check(cards().length === 1, `three rifles side by side are ${cards().length} choices`);
    rifles[1].hp = Math.floor(rifles[1].maxHp / 3);
    rifles[2].y += 15 * S;
    check(cards().length === 3, `a whole, a badly hit and a distant rifle are ${cards().length} choices`);
    for (const e of rifles) e.hp = 0;
    for (const [e, hp] of kept) e.hp = hp;
  }

  // Y: the ridden unit flies back to where the last one fell, its player with it.
  {
    const ridden = views.pilot!.unit!;
    ridden.lastHitTick = -1;
    const me = sim.getPlayer('me');
    const land = sim.groundRegionAt(home.x, home.y + 4);
    const rows = Array.from({ length: sim.state.height }, (_, i) => i).filter((i) => Math.abs(i - home.y) >= 22 && sim.groundRegionAt(home.x, i) === land);
    const y = rows.sort((a, b) => Math.abs(a - home.y) - Math.abs(b - home.y))[0];
    [ridden.x, ridden.y] = [ridden.prevX, ridden.prevY] = [home.x * S + S / 2, (home.y + 4) * S + S / 2];
    sim.getVisibility('me').fill(1);
    me.powerCooldowns[me.techTree.supportPowers.findIndex((p) => p.kind === 'airlift')] = 0;
    (views as unknown as { fellAt: { ms: number; tile: { x: number; y: number } } }).fellAt = { ms: performance.now(), tile: { x: home.x, y } };
    const dearer = spawn('main_battle_tank' in me.techTree.units ? 'main_battle_tank' : 'heavy_tank', home.x + 3, home.y + 4);
    const before = me.credits;
    press('y');
    run(4);
    check(views.pilot?.unitId === ridden.id && Math.abs(ridden.y / S - y) <= 2, `Y does not fly the ridden unit to where the last one fell (${ridden.y / S} for ${y})`);
    check(Math.abs(dearer.y / S - home.y) < 8, 'a dearer unit flew instead of the ridden one');
    check(before - me.credits === 300, `the flight cost ${before - me.credits}`);
    {
      // Whoever lands looks at the enemy, and so does his unit.
      const foes = (c as unknown as { landmarks(): { x: number; y: number; kind: string }[] }).landmarks().filter((l) => l.kind === 'enemy');
      const { pilot } = views;
      const ways = foes.map((l) => Math.atan2(l.y - ridden.y / S, l.x - ridden.x / S));
      const off = (yaw: number) => Math.min(...ways.map((w) => Math.abs(Math.atan2(Math.sin(yaw - w), Math.cos(yaw - w)))));
      check(foes.length > 0 && off(pilot!.lookYaw) < 0.1, `after the flight the look is ${off(pilot!.lookYaw).toFixed(2)} radians off the enemy`);
      run(20);
      check(off((ridden.heading * Math.PI) / 128) < 0.2, `after the flight the unit faces ${off((ridden.heading * Math.PI) / 128).toFixed(2)} radians past the enemy`);
    }

    // The green ground while the Airlift is aimed is what the click is judged by, and an aim off it is shown the way.
    {
      const slot = me.techTree.supportPowers.findIndex((p) => p.kind === 'airlift');
      const wait = me.powerCooldowns[slot];
      me.powerCooldowns[slot] = 0;
      const field = new LandingGround(sim, 'me', 'me', { x: home.x, y });
      field.scan(Infinity);
      const wrong = [...field.tiles].findIndex((v, i) => (v === 1) !== (airliftRefusal(sim, 'me', 'me', { x: i % field.width, y: Math.floor(i / field.width) }) === null));
      check(wrong < 0 && field.tiles.includes(1) && field.tiles.includes(2), `the green ground is wrong at tile ${wrong}`);
      const near = field.nearest({ x: home.x, y: home.y });
      check(near && field.tiles[near.y * field.width + near.x] === 1, 'no way is shown from a refused spot to one that works');
      me.powerCooldowns[slot] = wait;
    }
    // 'not under fire', 'already near': the button's reasons were riddles. Each says what to do or to wait for.
    {
      const slot = me.techTree.supportPowers.findIndex((p) => p.kind === 'airlift');
      const [wait, hit, at] = [me.powerCooldowns[slot], ridden.lastHitTick, [ridden.x, ridden.y]];
      me.powerCooldowns[slot] = 0;
      [ridden.x, ridden.y] = [home.x * S + S / 2, (home.y + 4) * S + S / 2];
      const note = (near: { x: number; y: number }) => {
        const plan = planAirlift(sim, 'me', 'me', ridden.id, near);
        return plan.ok ? 'ok' : plan.note;
      };
      ridden.lastHitTick = sim.tick;
      check(note({ x: home.x, y }) === 'wait: under fire', `under fire the Airlift says ${note({ x: home.x, y })}`);
      ridden.lastHitTick = -1000;
      const beside = note({ x: home.x, y: home.y + 6 });
      check(beside === 'front is close: drive', `with the front beside it the Airlift says ${beside}`);
      [ridden.x, ridden.y] = at;
      ridden.lastHitTick = hit;
      me.powerCooldowns[slot] = wait;
    }
    // What R offers reads as a sentence, whatever the compass calls it.
    for (const l of (c as unknown as { landmarks(): { label: string; name: string }[] }).landmarks()) check(/^(the|your) /.test(l.name) && l.name !== `the ${l.label.toLowerCase()}` || l.label === 'ENEMY', `R says "drive to ${l.name}"`);

    // Lost again far from home: the choice offers a flight back there, and Y (or Start) flies another unit with its player.
    const airlift = () => c.buildHudSnapshot().view!.airlift;
    check(airlift()?.ready === false && airlift()!.wait > 0, 'the Airlift does not say when it is ready again');
    me.powerCooldowns[me.techTree.supportPowers.findIndex((p) => p.kind === 'airlift')] = 0;
    check(airlift()?.note === 'only from your land', `away from home the Airlift says ${airlift()?.note}`);
    views.frame(performance.now(), 16, 1);
    ridden.hp = 0;
    run(1);
    check(c.buildHudSnapshot().view!.fallen?.airlift === sim.getUnitDef(dearer)!.name, 'the choice after a loss does not offer the flight back');
    await new Promise((r) => setTimeout(r, 500));
    pad.connected = true;
    tap(11);
    run(4);
    check(views.pilot?.unitId === dearer.id && Math.abs(dearer.y / S - y) <= 3, `R3 after a loss does not fly the next unit back (${dearer.y / S} for ${y})`);
    pad.connected = false;
  }

  // What can never fly is not offered a flight.
  {
    views.leave();
    views.enter(own().find((e) => e.typeId === 'mcv') ?? spawn('mcv', home.x + 2, home.y + 5));
    check(views.pilot?.unit?.typeId === 'mcv' && c.buildHudSnapshot().view!.airlift === null, 'an MCV is offered the Airlift');
  }

  // An attack that cost most of the army is lost only while what stands against it is the stronger.
  {
    const all = [0, 1, 2, 3, 4].map((i) => spawn('light_tank', home.x + i - 2, home.y + 7));
    (c as unknown as { attackGroup: number[] }).attackGroup = all.map((e) => e.id);
    for (const e of all) e.order = 'move';
    for (const e of all.slice(2)) e.hp = 0;
    const now = () => (c as unknown as { attackUnderway(): { live: number; losing: boolean } | null }).attackUnderway();
    check(now()?.live === 2 && !now()!.losing, 'an attack with nothing left against it reads as lost');
    const foes = [0, 1, 2, 3].map((i) => spawn('light_tank', home.x + i - 2, home.y + 9));
    for (const e of foes) e.ownerId = 'ai';
    sim.getVisibility('me').fill(2);
    check(now()?.losing, 'two tanks against four do not read as lost');
    for (const e of foes.slice(1)) e.hp = 0;
    check(!now()?.losing, 'two tanks against the last one still read as lost');
    foes[0].hp = 0;
    all[0].lastHitTick = sim.tick;
    check(now()?.losing, 'the rest of an army shot at from out of sight does not read as lost');
    (c as unknown as { attackGroup: number[] }).attackGroup = [];
    for (const e of all) e.hp = 0;
  }

  // Review round 2: soldiers in front of the view and a tank farther off: V takes the tank.
  {
    if (views.pilot) views.leave();
    const others = own().filter((u) => u.typeId !== 'mcv').map((u) => ({ u, hp: u.hp }));
    for (const o of others) o.u.hp = 0;
    const crew = [spawn('rifleman', bx, by), spawn('rifleman', bx + 1, by), spawn('light_tank', bx + 24, by)];
    c.clearSelection();
    c.centerOnTile(bx, by);
    views.ride('third');
    check(views.pilot?.unit?.typeId === 'light_tank', `V beside two soldiers and with a tank 24 tiles off rides ${views.pilot?.unit?.typeId}`);
    views.leave();
    // Idle soldiers of the base are called to a building under fire a few tiles off; those that shoot are not.
    const site = sim.state.entities.find((e) => e.kind === 'structure' && e.ownerId === 'me' && e.hp > 0) ?? null;
    if (site) {
      const cc = c as unknown as { defenders(): number; calledHomeUntil: number };
      cc.calledHomeUntil = 0;
      const [hitTick, wasTick] = [sim.tick, site.lastHitTick];
      site.lastHitTick = hitTick;
      for (const u of crew) [u.x, u.y, u.order, u.targetId] = [site.x + 7 * S, site.y, 'idle', null];
      check(cc.defenders() === 3, `idle units 7 tiles from a building under fire: Defend offers ${cc.defenders()} of 3`);
      for (const u of crew) u.targetId = site.id;
      check(cc.defenders() === 0, 'units that shoot beside the building under fire are called to it');
      site.lastHitTick = wasTick;
    } else check(false, 'setup: a building for Defend');
    for (const u of crew) u.hp = 0;
    for (const o of others) o.u.hp = o.hp;
    views.ride('third');
  }

  // B builds what the order on screen asks for, not what the orders save for.
  c.setRepeatGoal('refinery', { build: 'power_plant', train: null });
  const [plantsNow, picked] = [plants(), views.pilot];
  sim.getPlayer('me').credits = 5000;
  press('b');
  run(3);
  check(!!picked && plants() === plantsNow + 1, 'B does not build what the order on screen asks for');
  // Loop 100: once the orders ask for units, B queues them.
  const me = sim.getPlayer('me');
  const barracks = (sim as unknown as { placeStructure(...args: unknown[]): Entity }).placeStructure(me, me.techTree.structures.barracks, home.x + 8, home.y + 8, true);
  run(1);
  c.setRepeatGoal('refinery', { build: null, train: { unitId: 'rifleman', count: 3 } });
  press('b');
  run(3);
  check(barracks.productionQueue.length === 3 && !!views.pilot, `B queues ${barracks.productionQueue.length} units where the order asks for 3`);
  // The base under fire and an army elsewhere: B calls it home.
  {
    const cc = c as unknown as { defendBase(): void };
    const real = cc.defendBase;
    let called = 0;
    cc.defendBase = () => void called++;
    c.setRepeatGoal(null, { build: 'power_plant', train: null, defend: 4 });
    press('b');
    cc.defendBase = real;
    check(called === 1, 'B with the base under fire does not call the army');
  }

  // With nothing asked for, B leaves the cards shut; opened in peace they fold at the first shot, opened in a fight they stay.
  {
    const deck = () => c.buildHudSnapshot().deck.armed;
    const seat = views.pilot!.unit!;
    [seat.lastHitTick, seat.lastFireTick] = [-1, -1];
    c.setRepeatGoal(null, { build: null, train: null });
    press('b');
    check(!deck(), 'B with nothing to order opens the build cards');
    const fold = () => (c as unknown as { foldDeckUnderFire(): void }).foldDeckUnderFire();
    press('z');
    fold();
    check(deck(), 'the build cards fold without a shot');
    run(2);
    seat.lastHitTick = sim.tick;
    fold();
    check(!deck(), 'the build cards stay open over a fight that starts');
    press('z');
    run(2);
    seat.lastHitTick = sim.tick;
    fold();
    check(deck(), 'build cards opened in a fight fold at the next shot');
    press('Escape');
    seat.lastHitTick = -1;
  }

  // V into an attack: a sound tank near its front, not the soldier or the wreck beside it.
  {
    const at = { x: home.x, y: home.y + 6 };
    const army = [spawn('rifleman', at.x, at.y), spawn('light_tank', at.x + 1, at.y), spawn('light_tank', at.x + 4, at.y), spawn('light_tank', at.x + 20, at.y)];
    army[1].hp = Math.round(army[1].maxHp * 0.2);
    check(frontRide(sim, army, at) === army[2], 'the seat in an attack is not the sound tank near its front');
    check(frontRide(sim, army.slice(0, 1), at) === army[0], 'an attack of soldiers has no seat');
    for (const e of army) e.hp = 0;
  }

  // Review 3: V with a dying soldier beside the view and whole tanks a few steps on.
  {
    views.leave();
    for (const e of own()) if (e.typeId !== 'mcv') e.hp = 0;
    const at = { x: home.x, y: home.y + 6 };
    const soldier = spawn('rifleman', at.x, at.y);
    (views as unknown as { offered: number | null }).offered = soldier.id;
    soldier.hp = Math.max(1, Math.round(soldier.maxHp * 0.1));
    const gun = spawn('artillery', at.x + 1, at.y);
    const whole = spawn('light_tank', at.x + 4, at.y);
    c.centerOnTile(at.x, at.y);
    run(2);
    // The keys rest for a moment after a loss, by the clock.
    (views as unknown as { deafUntil: number }).deafUntil = 0;
    press('v');
    check(views.pilot?.unitId === whole.id, `with a whole tank four tiles off V takes the ${views.pilot?.unit?.typeId}`);
    views.leave();
    whole.hp = 0;
    (views as unknown as { offered: number | null }).offered = null;
    press('v');
    check(views.pilot?.unitId === gun.id, `without a tank V takes the ${views.pilot?.unit?.typeId}, not the vehicle`);
    views.leave();
    for (const e of [soldier, gun]) e.hp = 0;
  }

  // Deploy and Unload were on the keyboard only: a thumb and a gamepad had no button for them (loop 334).
  {
    const pad = { connected: true, mapping: 'standard', axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })) };
    Object.defineProperty(globalThis.navigator, 'getGamepads', { configurable: true, value: () => [pad] });
    const doc = (g.document ??= {}) as { hasFocus?: () => boolean };
    doc.hasFocus ??= () => true;
    const push = (button: number) => {
      for (const on of [true, false]) {
        pad.buttons[button] = { pressed: on, value: on ? 1 : 0 };
        views.frame(performance.now(), 16, 1);
      }
      run(4);
    };
    const said = () => (c as unknown as { hint: { text: string } | null }).hint?.text ?? '';
    const near = (land: boolean) => {
      for (let y = 6; y < sim.state.height - 6; y++) for (let x = 6; x < sim.state.width - 6; x++) if (sim.canLandFrom({ x, y }) === land) return { x, y };
      return { x: 6, y: 6 };
    };
    const load = (at: { x: number; y: number }) => {
      const boat = spawn('hover_transport', at.x, at.y);
      for (let i = 0; i < 3; i++) spawn('rifleman', at.x, at.y).transportId = boat.id;
      views.enter(boat);
      return boat;
    };
    const aboard = (id: number) => sim.passengersOf(id).length;
    const by = near(true);
    for (const how of ['the button', 'L3'] as const) {
      const boat = load(by);
      const deed = c.buildHudSnapshot().view?.deed;
      check(deed?.what === 'unload' && deed.count === 3, `a transport with 3 aboard offers ${JSON.stringify(deed)}`);
      if (how === 'L3') push(10);
      else {
        views.doDeed();
        run(4);
      }
      check(aboard(boat.id) === 0, `${how} leaves ${aboard(boat.id)} of 3 aboard at the shore`);
      check(c.buildHudSnapshot().view?.deed === null, 'an empty transport still offers to unload');
      views.leave();
      boat.hp = 0;
      run(2);
    }
    // Out at sea nothing happened, and nobody said why.
    const { tiles } = sim.state;
    const kept = tiles.slice();
    tiles.fill(2);
    const boat = load({ x: 30, y: 30 });
    views.doDeed();
    check(aboard(boat.id) === 3 && /shore/.test(said()), `far from land the player is told "${said()}"`);
    tiles.set(kept);
    views.leave();
    boat.hp = 0;
    run(2);
    const tank = spawn('light_tank', home.x + 3, home.y + 8);
    views.enter(tank);
    check(c.buildHudSnapshot().view?.deed === null, 'a tank offers to deploy');
    views.leave();
    Object.defineProperty(globalThis.navigator, 'getGamepads', { configurable: true, value: () => [] });
    views.frame(performance.now(), 16, 1);
  }

  // Broke with a full queue: one press empties it.
  c.cancelQueues();
  run(3);
  check(barracks.productionQueue.length === 0, 'cancelling the queues leaves units in them');

  // A ridden MCV that set up a base, or an Engineer who took a derrick, was 'lost: hit from out of sight'.
  {
    const cc = c as unknown as { hint: { text: string } | null; cam: { x: number; y: number }; loop: { issue(cmd: LocalCommand): boolean } };
    const free = (r: number): { x: number; y: number } | null => {
      const taken = (tx: number, ty: number) => sim.state.entities.some((e) => e.hp > 0 && tx >= Math.floor(e.x / S) - r && tx <= Math.floor(e.x / S) + Math.max(1, e.tileW) + r && ty >= Math.floor(e.y / S) - r && ty <= Math.floor(e.y / S) + Math.max(1, e.tileH) + r);
      for (let y = 8; y < sim.state.height - 8; y++) for (let x = 8; x < sim.state.width - 8; x++) if (!taken(x, y)) return { x, y };
      return null;
    };
    const stand = (what: string, at: { x: number; y: number }, text: string, id: number) => {
      const { hint, cam } = cc;
      check(!views.mourning && views.pilot === null, `${what}: the ride ends as a loss`);
      check(hint?.text === text, `${what}: the player is told "${hint?.text}", not "${text}"`);
      check(sim.getEntity(id) === undefined, `${what}: setup: the unit is still there`);
      const off = { x: cam.x, y: cam.y };
      c.centerOnTile(at.x, at.y);
      check(Math.hypot(cam.x - off.x, cam.y - off.y) < 1, `${what}: the command view does not stand over the building`);
    };
    const yards = () => sim.state.entities.filter((e) => e.kind === 'structure' && e.ownerId === 'me' && e.hp > 0 && sim.getStructureDef(e)?.role === 'construction');
    const spot = free(4)!;
    views.leave();
    const mcv = spawn('mcv', spot.x, spot.y);
    views.enter(mcv);
    run(2);
    const before = yards().length;
    press('f');
    run(4);
    const base = yards().at(-1)!;
    check(yards().length === before + 1, 'setup: F does not deploy the ridden MCV');
    stand('an MCV deployed', { x: base.x / S + base.tileW / 2, y: base.y / S + base.tileH / 2 }, 'Base set up', mcv.id);

    const field = free(4)!;
    const tech = sim.getPlayer('me').techTree.structures.oil_derrick ?? { ...sim.getPlayer('me').techTree.structures.power_plant, id: 'oil_derrick' };
    const derrick = (sim as unknown as { placeStructure(...args: unknown[]): Entity }).placeStructure({ id: NEUTRAL_OWNER_ID }, tech, field.x, field.y, true);
    const engineer = spawn('engineer', field.x - 2, field.y);
    run(1);
    views.enter(engineer);
    cc.loop.issue({ type: 'ATTACK', unitIds: [engineer.id], targetId: derrick.id });
    run(60);
    check(derrick.ownerId === 'me', 'setup: the Engineer does not take the derrick');
    stand('a derrick taken', { x: derrick.x / S + derrick.tileW / 2, y: derrick.y / S + derrick.tileH / 2 }, `${sim.getStructureDef(derrick)?.name} captured`, engineer.id);

    // Shot on the way to it, or with a base going up elsewhere, he is lost all the same.
    const second = spawn('mcv', spot.x + 12, spot.y);
    views.enter(second);
    run(2);
    second.hp = 0;
    run(2);
    check(views.mourning, 'a ridden MCV that is shot is no loss');
    views.leave();
  }

  // 'You have the wheel' was said to a soldier on foot, and stood over the word DEFEAT.
  {
    const told = () => (c as unknown as { hint: { text: string } | null }).hint?.text ?? '';
    for (const [typeId, sent, back] of [['rifleman', /^Walking to/, 'You are in control'], ['light_tank', /^Driving to/, 'You have the wheel'], ['destroyer', /^Sailing to/, 'You have the helm'], ['attack_helicopter', /^Flying to/, 'You have the stick']] as const) {
      views.leave();
      const u = spawn(typeId, home.x + 3, home.y + 8);
      views.enter(u);
      run(2);
      views.driveTo({ x: u.x / S + 12, y: u.y / S, label: 'the test', kind: 'place' });
      check(sent.test(told()), `a ${typeId} sent on is told "${told()}"`);
      views.toggleCourse();
      check(told() === back, `a ${typeId} stopped is told "${told()}"`);
    }
    for (const e of sim.state.entities) if (e.ownerId === 'me') e.hp = 0;
    run(3);
    check(sim.state.phase === 'finished' && told() === '', `over the end of the match (${sim.state.phase}) stands "${told()}"`);
  }

  c.dispose();
  if (failures) process.exit(1);
  console.log('riding check passed (self-driving: alone, with a squad, badly hit, to a crate; hand-back after a pause and a reload, idle units, E and held keys, a lost unit and the choice after it, dialogs, the squad, building from the seat, a unit in trouble, the Airlift)');
  process.exit(0);
}

void main().catch((err) => {
  console.error(err);
  process.exit(1);
});
