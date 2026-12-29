/**
 * What a battle sounds like at the moment it happens: a real Simulation and MatchAudio on the real AudioEngine, with a fake
 * sound card (src/app/audio/__checks__/fakeContext.ts).
 */
import { settle, sources } from '@/app/audio/__checks__/fakeContext';
import { getAudio } from '@/app/audio/engine';
import { updateBus } from '@/app/audio/settings';
import { COUNTRY_IDS, OLD_MATCH_RULES, getCountryTechTree } from '@/config/countries';
import { Simulation, Visibility, type Entity } from '@/engine';
import type { MatchConfig } from '@/shared/types';
import { MatchAudio } from '../matchAudio';

let failures = 0;
let passed = 0;
function check(ok: boolean, what: string) {
  if (ok) passed++;
  else {
    failures++;
    console.error(`  FAIL ${what}`);
  }
}

const config: MatchConfig = {
  matchId: 'CUES',
  matchSeed: 4242,
  tickRateHz: 20,
  inputDelayTicks: 3,
  mapId: 'random',
  players: [
    { id: 'n-a', name: 'Alpha', slot: 0, countryId: 'usa' },
    { id: 'n-b', name: 'Bravo', slot: 1, countryId: 'germany' },
    { id: 'n-c', name: 'Charlie', slot: 2, countryId: 'iran' },
  ],
};
let ms = 1_000_000;
performance.now = () => ms;

/** A battle that has begun. `turn` plays one tick, or with `still` only its time. */
function begin() {
  const sim = new Simulation(config);
  const audio = new MatchAudio(sim, 'n-a', 'n-a', () => ({ x: 0, y: 0, viewW: 1, viewH: 1 }));
  const turn = async (change: () => void = () => undefined, still = false) => {
    if (!still) sim.step([]);
    change();
    audio.update();
    ms += 50;
    await settle();
  };
  return { sim, audio, turn };
}

async function main() {
  const engine = getAudio();
  updateBus('master', { muted: false });
  engine.unlock();

  // A pause: the workshop stops with everything else, and goes on with it.
  {
    const { sim, audio, turn } = begin();
    await turn();
    const yard = sim.state.entities.find((e) => e.ownerId === 'n-a' && e.kind === 'structure')!;
    const repair = () => (yard.repairing = true);
    const running = () => sources.filter((s) => s.buffer?.file.includes('repair') && s.until > 1).length;
    for (let i = 0; i < 4; i++) await turn(repair);
    check(running() === 1, `${running()} workshops are heard while a building is repaired`);
    for (let i = 0; i < 12; i++) await turn(undefined, true);
    check(running() === 0, 'the workshop goes on through a pause');
    await turn(repair);
    check(running() === 1, 'the workshop is silent after the pause');
    audio.dispose();
  }

  // Every weapon of every nation sounds like what the picture shows leaving it.
  {
    const FITS = { small_arms: /rifle|_mg|heli_gun/, ap_rocket: /rocket/, cannon: /gun|cannon|_mg|artillery|rifle/, he_shell: /naval_gun|artillery/ } as const;
    for (const country of COUNTRY_IDS)
      for (const def of Object.values(getCountryTechTree(country, null, OLD_MATCH_RULES).units)) {
        if (!def.weapon) continue;
        let heard = '';
        const ears = new MatchAudio({ getUnitDef: () => def, config: {} } as unknown as Simulation, 'n-a', 'n-a', () => ({ x: 0, y: 0, viewW: 1, viewH: 1 })) as unknown as { playAt(id: string): void; weapon(e: unknown, at: null): void };
        ears.playAt = (id) => void (heard ||= id);
        ears.weapon({ kind: 'unit', layer: 'ground', x: 0, y: 0, lastFireTargetId: null }, null);
        check(FITS[def.weapon.warhead].test(heard), `${country}: ${def.id} fires ${def.weapon.warhead} and sounds like ${heard}`);
      }
  }

  // A second gun is heard at what it is for, even when its shot leaves nothing of the target: a BMP-3's small one at a soldier.
  for (const [target, hp, gun] of [['rifleman', 1, 'small'], ['rifleman', 400, 'small'], ['heavy_tank', 1, 'big']] as const) {
    const sim = new Simulation({ ...config, nativeArms: true, players: config.players.map((p, i) => (i ? p : { ...p, countryId: 'russia' })) });
    const audio = new MatchAudio(sim, 'n-a', 'n-a', () => ({ x: 0, y: 0, viewW: 1, viewH: 1 }));
    const heard: string[] = [];
    // Both of its guns are made from the same recording: the small one's rounds are higher and cut short.
    (audio as unknown as { playAt(id: string, x: number, y: number, up?: number, opts?: { cutS?: number }): void }).playAt = (id, _x, _y, _up, opts) => void heard.push(id === 'weapon_tank_cannon' ? (opts?.cutS ? 'small' : 'big') : id);
    const make = sim as unknown as { spawnUnitNear(p: unknown, def: unknown, near: unknown): { id: number; hp: number } };
    const [me, foe] = ['n-a', 'n-c'].map((id) => sim.findPlayer(id)!);
    const yard = sim.state.entities.find((e) => e.ownerId === 'n-a' && e.kind === 'structure')!;
    make.spawnUnitNear(me, me.techTree.units.light_tank, yard);
    const victim = make.spawnUnitNear(foe, foe.techTree.units[target], yard);
    victim.hp = hp;
    for (const e of sim.state.entities) if (e.kind === 'unit' && e.ownerId === 'n-a' && e.typeId !== 'light_tank') e.hp = 0;
    for (let i = 0; i < 100 && !heard.some((id) => id === 'small' || id === 'big'); i++) {
      sim.step([]);
      audio.update();
    }
    const first = heard.find((id) => id === 'small' || id === 'big');
    check(first === gun, `a BMP-3 fires at a ${target} with ${hp} health left and its ${first} gun is heard`);
    check(hp > 1 || !sim.getEntity(victim.id), `setup: the ${target} outlived the shot`);
    audio.dispose();
  }

  // A rocket that active protection stops costs no health: the owner's alarm sounds all the same, and whoever fired it is told what to do.
  for (const mine of ['heavy_tank', 'rocket_trooper'] as const) {
    const sim = new Simulation({ ...config, nativeArms: true, players: config.players.map((p) => ({ ...p, countryId: 'usa' })) });
    const audio = new MatchAudio(sim, 'n-a', 'n-a', () => ({ x: 0, y: 0, viewW: 1, viewH: 1 }));
    const make = sim as unknown as { spawnUnitNear(p: unknown, def: unknown, near: unknown): Entity };
    const [me, foe] = ['n-a', 'n-c'].map((id) => sim.findPlayer(id)!);
    const yard = sim.state.entities.find((e) => e.ownerId === 'n-a' && e.kind === 'structure')!;
    for (const e of sim.state.entities) if (e.kind === 'unit') e.hp = 0;
    sim.step([]);
    audio.update();
    const own = make.spawnUnitNear(me, me.techTree.units[mine], yard);
    const other = make.spawnUnitNear(foe, foe.techTree.units[mine === 'heavy_tank' ? 'rocket_trooper' : 'heavy_tank'], yard);
    const [tank, trooper] = mine === 'heavy_tank' ? [own, other] : [other, own];
    tank.cooldown = 10_000;
    for (let i = 0; i < 60 && trooper.lastFireTick < 0; i++) {
      sim.step([]);
      audio.update();
    }
    const told = audio.alerts.map((a) => a.text);
    check(trooper.lastShotStopped === true && tank.hp === tank.maxHp, `setup: the rocket was not stopped (${tank.hp} of ${tank.maxHp})`);
    const want = mine === 'heavy_tank' ? 'Units under attack' : 'M1A2 Abrams stops rockets: use guns, or fire again';
    check(told.includes(want), `a stopped rocket, seen from the ${mine}: ${JSON.stringify(told)}`);
    audio.dispose();
  }

  // A dust storm blows as long as it lasts, for whoever can see it, and is no missile.
  for (const seen of [true, false]) {
    const { sim, audio, turn } = begin();
    await turn();
    const me = sim.findPlayer('n-a')!;
    const iran = sim.findPlayer('n-c')!;
    const inside = sim as unknown as { getVisibility(): Uint8Array; applyPowerEffect(...a: unknown[]): boolean; powerEvents: { tick: number }[] };
    const vis = new Uint8Array(sim.state.width * sim.state.height).fill(seen ? Visibility.Visible : Visibility.Explored);
    inside.getVisibility = () => vis;
    const { x, y } = me.spawn;
    engine.setEar({ x, y: 14, z: y + 14, rightX: 1, rightZ: 0, lookX: 0, lookY: -0.7, lookZ: -0.7, near: 20, back: 0, aloft: 0, orbit: 0 });
    await engine.load('wind_open');
    sources.length = 0;
    const storm = iran.techTree.superweapon;
    const lasts = 'durationTicks' in storm ? storm.durationTicks : 0;
    check(inside.applyPowerEffect(iran, storm, { x: x + 4, y }, true), 'the storm is refused');
    inside.powerEvents[inside.powerEvents.length - 1].tick = sim.tick + 1;
    const blows = () => sources.some((s) => s.loop && s.buffer?.file.includes('wind_open') && s.until === Infinity);
    let heardTicks = 0;
    for (let i = 0; i < lasts + 40; i++) {
      await turn();
      engine.setSurroundings(0, 1);
      if (blows()) heardTicks++;
    }
    check(seen ? heardTicks >= lasts * 0.95 && heardTicks <= lasts + 15 : heardTicks === 0, `a storm of ${lasts} ticks that is ${seen ? '' : 'not '}seen is heard for ${heardTicks}`);
    check(!seen || !sources.some((s) => s.buffer?.file.includes('impact_heavy')), 'a dust storm comes down like a missile');
    engine.setEar(null);
    audio.dispose();
  }

  // News that has to be heard: each has a sound that every copy of the game has, and it comes once.
  {
    const { sim, audio, turn } = begin();
    const heard: string[] = [];
    const { say, playUi, playSfx } = engine;
    engine.say = (id) => void heard.push(id);
    engine.playUi = (id) => void heard.push(id);
    engine.playSfx = (id) => (heard.push(id), true);
    const [me, germany, iran] = ['n-a', 'n-b', 'n-c'].map((id) => sim.findPlayer(id)!);
    const during = async (change: () => void) => {
      heard.length = 0;
      const before = audio.alerts.length;
      await turn(change);
      const sounds = heard.join();
      await turn();
      return { sounds, again: heard.join().slice(sounds.length), alerts: audio.alerts.slice(before).map((a) => `${a.tone}: ${a.text}`).join() };
    };
    await turn();
    await turn();
    const taken = sim.state.entities.find((e) => e.kind === 'structure' && sim.getStructureDef(e)?.tech)!;
    const name = sim.getStructureDef(taken)!.name;
    const ours = await during(() => (taken.ownerId = me.id));
    check(ours.sounds === 'structure_captured', `a building we take: ${ours.sounds}`);
    const lost = await during(() => (taken.ownerId = germany.id));
    check(lost.sounds === 'ui_alliance_broken,structure_lost' && lost.again === '' && lost.alerts === `danger: ${name} captured by Germany`, `a building taken from us: ${JSON.stringify(lost)}`);
    const passed = await during(() => (taken.ownerId = iran.id));
    check(passed.sounds === '' && passed.alerts === '', `a building that goes from one enemy to another: ${JSON.stringify(passed)}`);
    const enemy = await during(() => (iran.defeated = true));
    check(enemy.sounds.split(',').filter((s) => s === 'ui_notify').length === 1 && enemy.alerts.includes('Iran defeated'), `an enemy's fall: ${JSON.stringify(enemy)}`);
    germany.allianceId = me.allianceId;
    await turn();
    const ally = await during(() => (germany.defeated = true));
    check(ally.sounds.split(',').filter((s) => s === 'ui_alliance_broken').length === 1 && ally.alerts.includes('Ally Germany defeated'), `an ally's fall: ${JSON.stringify(ally)}`);
    Object.assign(engine, { say, playUi, playSfx });
    audio.dispose();
  }
}

void main().then(() => {
  console.log(`cues: ${passed} passed, ${failures} failed`);
  process.exit(failures ? 1 : 0);
});
