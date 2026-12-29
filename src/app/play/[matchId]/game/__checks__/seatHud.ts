/**
 * The picture over a ridden unit, written on a canvas that knows the lettering: for every unit of every nation, whatever is
 * happening to it, its name can be read and no word on its plate meets another, and on a phone the arrow at who shoots stays off the danger words.
 */

import { FINAL_RULES } from '@/config/finalRules';
import { COUNTRY_IDS, TECH_RULES, getCountryTechTree } from '@/config/countries';
import type { Entity } from '@/engine';
import { drawDriveHud, driveBoxes, type DriveHudInput } from '../driveHud';
import { DANGER, dangerPlace, drawThreats } from '../gunHud';
import { shortName } from '../seatWords';
import { paper, widthOf } from './lettering';

let failures = 0;
function check(ok: unknown, what: string): void {
  if (ok) return;
  failures++;
  console.error(`FAIL: ${what}`);
}

const TICK = 5000;
const NOW = 100_000;
const SIZES = [[844, 390], [667, 375], [640, 360], [390, 844], [360, 640], [1440, 900], [720, 450]] as const;

type Def = NonNullable<ReturnType<DriveHudInput['sim']['getUnitDef']>>;

/** Everything a seat can say about its unit. */
const STATES: Record<string, { unit?: object; saved?: boolean; left?: number }> = {
  quiet: {},
  'nearly gone': { left: 7 },
  'ranged in 0%': { unit: { lastHitTick: TICK - 1, drive: { ranged: 1 } } },
  'ranged in 100%': { unit: { lastHitTick: TICK - 1, drive: { ranged: FINAL_RULES.ranging.fullTicks } } },
  'waits for its crew': { unit: { hp: 5, lastHitTick: TICK - 20 } },
  'on a road': { unit: { drive: { road: true } } },
  'one kill': { unit: { kills: 1 } },
  elite: { unit: { kills: 100, rank: 2 } },
  'a rocket stopped': { saved: true },
};

function seat(w: number, h: number, touch: boolean, def: Def, { unit: own = {}, saved = false, left }: (typeof STATES)[string], more: Partial<DriveHudInput> = {}) {
  const { ctx, written, drawn } = paper();
  const unit = { id: 1, kind: 'unit', typeId: def.id, hp: left ?? def.hp, maxHp: def.hp, kills: 0, rank: 0, lastHitTick: -9999, lastFireTick: -9999, x: 0, y: 0, ...own } as unknown as Entity;
  const pilot = {
    unit, mode: 'third', sight: 0, lookYaw: 0, sighted: { entity: null, inRange: false, canHit: false, cover: null }, drive: { x: 0, z: 0 }, firedMs: -Infinity, firedForce: 0, blocked: null, barred: null,
    gunnery: { savedMs: saved ? NOW - 100 : -Infinity, threats: [], numbers: [], kills: [], hits: [] },
    weaponOf: () => null, ability: () => null, steadiness: () => 0,
  };
  const sim = { tick: TICK, config: { bigFights: true, tickRateHz: 20 }, getUnitDef: () => def };
  const lessons = { shown: () => 0 };
  drawDriveHud({
    ctx, w, h, touch, sim, pilot, nowMs: NOW, alpha: 1, dpr: 1, scale: 1, pad: false, marks: [], mapOpen: false, lessons, unitMarks: { draw() {} }, watch: { aiming: new Set(), aimers: [], shells: [], cover: null, ahead: 0, bare: false },
    killer: null, nationId: 'me', deed: null, nextName: null, course: null, sees: () => true, mayDrive: true, colorOf: () => '#fff', numbers: false, reducedMotion: true, ...more,
  } as unknown as DriveHudInput);
  const plate = driveBoxes(w, h, touch)[1];
  return { plate, words: written.filter((b) => b.x1 > plate.x0 && b.x0 < plate.x1 && b.y1 > plate.y0 && b.y0 < plate.y1), written, drawn };
}

const rules = Object.fromEntries(TECH_RULES.map((r) => [r, true])) as Parameters<typeof getCountryTechTree>[2];
const units: Def[] = [true, false].flatMap((nativeArms) => COUNTRY_IDS.flatMap((id) => Object.values(getCountryTechTree(id, null, { ...rules, nativeArms }).units)));
const each = [...new Map(units.map((d) => [`${d.name} ${d.hp}`, d])).values()];
check(each.length > 60, `setup: only ${each.length} units`);
let met = 0;
for (const [w, h] of SIZES)
  for (const def of each)
    for (const [what, state] of Object.entries(STATES)) {
      const { plate, words } = seat(w, h, w < 1000, def, state);
      const wrong = words.flatMap((a, i) => [
        ...(a.x0 < plate.x0 + 10 || a.x1 > plate.x1 - 6 ? [`'${a.text}' leaves the plate`] : []),
        ...words.slice(i + 1).flatMap((b) => (a.x0 < b.x1 - 0.5 && b.x0 < a.x1 - 0.5 && a.y0 < b.y1 && b.y0 < a.y1 ? [`'${a.text}' lies on '${b.text}'`] : [])),
      ]);
      if (wrong.length && met++ < 6) check(false, `${w}x${h}, ${def.name}, ${what}: ${wrong.join('; ')}`);
    }
check(met <= 6, `... and ${met - 6} more plates on which words meet`);

// Its name is read at 14 px or more on every plate: 'Javelin and Stinger Trooper' had 12 px, a mobile yard 10.
for (const [w, h] of SIZES)
  for (const def of each) {
    const { words } = seat(w, h, w < 1000, def, {});
    const name = words.find((b) => b.text === def.name.toUpperCase() || b.text === shortName(def).toUpperCase());
    check(name && name.px >= 14, `${w}x${h}: the name of ${def.name} is written '${words[0].text}' at ${words[0].px} px`);
  }
// In the narrow column the call for help has two lines: no word of it is cut.
for (const def of each) {
  const rows = [''];
  for (const word of `HELP ${shortName(def).toUpperCase()}`.split(' ')) {
    const longer = `${rows.at(-1)} ${word}`.trim();
    // The letters of a button stand 0.04 of their size apart; the key and the ends of the plate take 69 px of its 196.
    if (widthOf(longer, '700 17px') + longer.length * 0.68 <= 127) rows[rows.length - 1] = longer;
    else rows.push(word);
  }
  check(rows.length <= 2, `Help ${shortName(def)} takes ${rows.length} lines`);
}
// Nobody drives a ship.
for (const [typeId, go, take] of [['rifleman', 'walk to the hill', 'take over'], ['light_tank', 'drive to the hill', 'take the wheel'], ['destroyer', 'sail to the hill', 'take the helm'], ['attack_helicopter', 'fly to the hill', 'take the stick']] as const)
  for (const on of [false, true]) {
    const { written } = seat(1440, 900, false, units.find((d) => d.id === typeId)!, {}, { course: { label: 'the hill', on }, lessons: { shown: () => 1 } as never });
    check(written.some((b) => b.text === (on ? take : go)), `${typeId}: the keys say ${written.map((b) => b.text).filter((s) => /hill|take/.test(s)).join(', ')}, not '${on ? take : go}'`);
  }

// The arrow at who shoots, wherever he stands, and the words over the crosshair.
for (const [w, h] of [[844, 390], [667, 375], [640, 360], [932, 430], [390, 844], [360, 640], [375, 667]] as const) {
  let crossed = '';
  for (let turn = -180; turn < 180 && !crossed; turn += 3) {
    const { ctx, drawn } = paper();
    const threat = { atMs: NOW - 10, hit: true, force: 1, exact: true, yaw: (turn * Math.PI) / 180 };
    drawThreats({ ctx, w, h, touch: true, nowMs: NOW, reducedMotion: true, pilot: { lookYaw: 0, gunnery: { threats: [threat] } } } as unknown as Parameters<typeof drawThreats>[0]);
    for (const wordings of [DANGER.bare(12), DANGER.aimed(12), DANGER.ahead(12), DANGER.shell('MOVE'), DANGER.shell('TURN')]) {
      const { box, lines } = dangerPlace(w, h, true, wordings, (s, px) => widthOf(s, `700 ${px}px`));
      if (drawn.some((p) => p.x > box.x0 && p.x < box.x1 && p.y > box.y0 && p.y < box.y1)) crossed = `${lines.join(' / ')}, shot at from ${turn} degrees`;
    }
  }
  check(!crossed, `${w}x${h}: the arrow lies on '${crossed}'`);
}

// The keys at the bottom name the button that the player has in his hand.
for (const [pad, what, key, words] of [[false, 'deploy', 'F', 'deploy'], [true, 'deploy', 'L3', 'deploy'], [false, 'unload', 'U', 'unload 3'], [true, 'unload', 'L3', 'unload 3']] as const) {
  const { written } = seat(1440, 900, false, each[0], {}, { pad, deed: { what, count: 3 }, lessons: { shown: () => 1 } as never });
  const i = written.findIndex((b) => b.text === words);
  check(i > 0 && written[i - 1].text === key, `${pad ? 'a gamepad' : 'the keyboard'}: '${words}' stands beside '${written[i - 1]?.text}', not '${key}'`);
}

if (failures) process.exit(1);
console.log(`the seat's picture: fine (${each.length} units, ${SIZES.length} windows)`);
