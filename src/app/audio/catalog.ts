/**
 * Audio catalog. FIELD: the battlefield, banks of recorded takes built by scripts/sound/build.ts, which also writes
 * recorded.json (where each take lies in its file). The rest: every asset in public/audio/manifest.json (see docs/audio.md),
 * kept as a typed table so the client bundle does not carry the manifest prose. src/app/audio/__checks__/catalog.ts
 * verifies that all of it stays in sync.
 */
import recorded from './recorded.json';

export type AudioKind = 'sfx' | 'voice' | 'music';

export interface AudioAsset {
  kind: AudioKind;
  /** Served path under /public. */
  file: string;
  durationMs: number;
  /** 1 = most important. */
  priority: number;
  loop?: true;
  /** Played by World Crisis only: not fetched for other matches. */
  only?: 'crisis';
}

const field = <P extends number, O extends 'crisis' | undefined = undefined>(id: keyof typeof recorded, priority: P, only?: O) =>
  ({ kind: 'sfx', file: `/audio/field/${id}.mp3`, durationMs: recorded[id].ms, priority, ...(only ? { only } : {}) }) as const;

/** Banks and loops of the battlefield. */
const FIELD = {
  weapon_rifle: field('weapon_rifle', 4),
  weapon_vehicle_mg: field('weapon_vehicle_mg', 4),
  weapon_tank_cannon: field('weapon_tank_cannon', 3),
  explosion_small: field('explosion_small', 3),
  weapon_rocket: field('weapon_rocket', 4),
  weapon_artillery: field('weapon_artillery', 3),
  explosion_large: field('explosion_large', 2),
  weapon_heli_gun: field('weapon_heli_gun', 4),
  weapon_naval_gun: field('weapon_naval_gun', 3),
  run_tank: field('run_tank', 4),
  run_tracks: field('run_tracks', 4),
  run_truck: field('run_truck', 4),
  run_rotor: field('run_rotor', 4),
  run_jet: field('run_jet', 4),
  run_ship: field('run_ship', 4),
  run_wash: field('run_wash', 5),
  wind_open: field('wind_open', 5),
  debris: field('debris', 5),
  jet_pass: field('jet_pass', 3),
  barrage_far: field('barrage_far', 5),
  siren: field('siren', 1),
  missile_incoming: field('missile_incoming', 1, 'crisis'),
  impact_heavy: field('impact_heavy', 1),
  radio_chatter: field('radio_chatter', 5),
  launch_ballistic: field('launch_ballistic', 2, 'crisis'),
  launch_cruise: field('launch_cruise', 2, 'crisis'),
  launch_drone: field('launch_drone', 3, 'crisis'),
  drone_engine: field('drone_engine', 2, 'crisis'),
  jet_boom: field('jet_boom', 2, 'crisis'),
  interceptor_launch: field('interceptor_launch', 2, 'crisis'),
  intercept_burst: field('intercept_burst', 2, 'crisis'),
  mine_burst: field('mine_burst', 2, 'crisis'),
  ship_horn: field('ship_horn', 3, 'crisis'),
} as const satisfies Record<keyof typeof recorded, AudioAsset>;

export const AUDIO_ASSETS = {
  ...FIELD,
  building_collapse: { kind: 'sfx', file: '/audio/sfx/building_collapse.mp3', durationMs: 2235, priority: 2 },
  construction_place: { kind: 'sfx', file: '/audio/sfx/construction_place.mp3', durationMs: 611, priority: 3 },
  construction_complete: { kind: 'sfx', file: '/audio/sfx/construction_complete.mp3', durationMs: 592, priority: 2 },
  sell: { kind: 'sfx', file: '/audio/sfx/sell.mp3', durationMs: 1000, priority: 3 },
  repair: { kind: 'sfx', file: '/audio/sfx/repair.mp3', durationMs: 2000, priority: 4, loop: true },
  harvester_unload: { kind: 'sfx', file: '/audio/sfx/harvester_unload.mp3', durationMs: 2000, priority: 4 },
  ui_click: { kind: 'sfx', file: '/audio/sfx/ui_click.mp3', durationMs: 106, priority: 5 },
  ui_hover: { kind: 'sfx', file: '/audio/sfx/ui_hover.mp3', durationMs: 42, priority: 5 },
  ui_confirm: { kind: 'sfx', file: '/audio/sfx/ui_confirm.mp3', durationMs: 240, priority: 4 },
  ui_error: { kind: 'sfx', file: '/audio/sfx/ui_error.mp3', durationMs: 245, priority: 4 },
  ui_notify: { kind: 'sfx', file: '/audio/sfx/ui_notify.mp3', durationMs: 220, priority: 4 },
  ui_deploy: { kind: 'sfx', file: '/audio/sfx/ui_deploy.mp3', durationMs: 790, priority: 3 },
  ui_power_ready: { kind: 'sfx', file: '/audio/sfx/ui_power_ready.mp3', durationMs: 530, priority: 3 },
  ui_unready: { kind: 'sfx', file: '/audio/sfx/ui_unready.mp3', durationMs: 341, priority: 3 },
  ui_talk: { kind: 'sfx', file: '/audio/sfx/ui_talk.mp3', durationMs: 130, priority: 4 },
  ui_request: { kind: 'sfx', file: '/audio/sfx/ui_request.mp3', durationMs: 530, priority: 2 },
  ui_alliance_broken: { kind: 'sfx', file: '/audio/sfx/ui_alliance_broken.mp3', durationMs: 730, priority: 2 },
  money_tick: { kind: 'sfx', file: '/audio/sfx/money_tick.mp3', durationMs: 196, priority: 5 },
  radar_online: { kind: 'sfx', file: '/audio/sfx/radar_online.mp3', durationMs: 1235, priority: 3 },
  power_down: { kind: 'sfx', file: '/audio/sfx/power_down.mp3', durationMs: 1401, priority: 2 },
  alarm: { kind: 'sfx', file: '/audio/sfx/alarm.mp3', durationMs: 1538, priority: 2 },
  superweapon_launch: { kind: 'sfx', file: '/audio/sfx/superweapon_launch.mp3', durationMs: 4067, priority: 1 },
  dust_storm: { kind: 'sfx', file: '/audio/sfx/dust_storm.mp3', durationMs: 10000, priority: 5, loop: true },
  unit_ack: { kind: 'sfx', file: '/audio/sfx/unit_ack.mp3', durationMs: 331, priority: 4 },
  structure_online: { kind: 'voice', file: '/audio/voice/structure_online.mp3', durationMs: 1490, priority: 2 },
  unit_ready: { kind: 'voice', file: '/audio/voice/unit_ready.mp3', durationMs: 1611, priority: 3 },
  building: { kind: 'voice', file: '/audio/voice/building.mp3', durationMs: 1580, priority: 4 },
  insufficient_funds: { kind: 'voice', file: '/audio/voice/insufficient_funds.mp3', durationMs: 1428, priority: 3 },
  low_power: { kind: 'voice', file: '/audio/voice/low_power.mp3', durationMs: 2175, priority: 2 },
  base_under_attack: { kind: 'voice', file: '/audio/voice/base_under_attack.mp3', durationMs: 1658, priority: 1 },
  harvester_under_attack: { kind: 'voice', file: '/audio/voice/harvester_under_attack.mp3', durationMs: 1574, priority: 2 },
  unit_lost: { kind: 'voice', file: '/audio/voice/unit_lost.mp3', durationMs: 1240, priority: 3 },
  structure_lost: { kind: 'voice', file: '/audio/voice/structure_lost.mp3', durationMs: 1482, priority: 2 },
  superweapon_ready: { kind: 'voice', file: '/audio/voice/superweapon_ready.mp3', durationMs: 2730, priority: 1 },
  enemy_superweapon_detected: { kind: 'voice', file: '/audio/voice/enemy_superweapon_detected.mp3', durationMs: 3316, priority: 1 },
  alliance_formed: { kind: 'voice', file: '/audio/voice/alliance_formed.mp3', durationMs: 1300, priority: 2 },
  alliance_proposal: { kind: 'voice', file: '/audio/voice/alliance_proposal.mp3', durationMs: 1795, priority: 2 },
  ally_leaving: { kind: 'voice', file: '/audio/voice/ally_leaving.mp3', durationMs: 2953, priority: 2 },
  structure_captured: { kind: 'voice', file: '/audio/voice/structure_captured.mp3', durationMs: 1362, priority: 2 },
  reinforcements: { kind: 'voice', file: '/audio/voice/reinforcements.mp3', durationMs: 1675, priority: 2 },
  victory: { kind: 'voice', file: '/audio/voice/victory.mp3', durationMs: 3193, priority: 1 },
  defeat: { kind: 'voice', file: '/audio/voice/defeat.mp3', durationMs: 2956, priority: 1 },
  role_assigned: { kind: 'voice', file: '/audio/voice/role_assigned.mp3', durationMs: 1678, priority: 3 },
  select_target: { kind: 'voice', file: '/audio/voice/select_target.mp3', durationMs: 1786, priority: 3 },
  menu_lobby_loop: { kind: 'music', file: '/audio/music/menu_lobby_loop.mp3', durationMs: 90000, priority: 3, loop: true },
  battle_a: { kind: 'music', file: '/audio/music/battle_a.mp3', durationMs: 75000, priority: 3, loop: true },
  battle_b: { kind: 'music', file: '/audio/music/battle_b.mp3', durationMs: 75000, priority: 3, loop: true },
  victory_sting: { kind: 'music', file: '/audio/music/victory_sting.mp3', durationMs: 12000, priority: 1 },
  defeat_sting: { kind: 'music', file: '/audio/music/defeat_sting.mp3', durationMs: 12000, priority: 1 },
} as const satisfies Record<string, AudioAsset>;

export type AudioId = keyof typeof AUDIO_ASSETS;
export type FieldId = keyof typeof FIELD;
export type Range = 'near' | 'far';

type Takes = readonly (readonly [from: number, length: number])[];
const TAKES = new Map<string, Takes>(
  Object.entries(recorded as unknown as Record<string, Record<Range, Takes | undefined>>).flatMap(([id, e]) =>
    (['near', 'far'] as const).flatMap((range) => (e[range] ? [[`${id}~${range}`, e[range].map(([a, b]) => [a / 1000, b / 1000] as const)]] : [])),
  ),
);
/** Where the takes of a bank lie in its file (s), or null for a sound that is one take, or has none from that far. */
export function takesOf(id: AudioId, range: Range): Takes | null {
  return TAKES.get(`${id}~${range}`) ?? null;
}

/** Takes of the banks of bursts that are a single round (scripts/sound/recordings.ts, RIFLE_TAKES), near and far. */
const ONE_ROUND: Readonly<Record<string, Readonly<Record<Range, number>>>> = { weapon_rifle: { near: 4, far: 3 } };
/** Banks whose every take is one round. */
const SINGLE: ReadonlySet<string> = new Set<FieldId>(['weapon_tank_cannon', 'weapon_naval_gun', 'weapon_artillery', 'weapon_rocket']);
/** Where the one round of a bank of bursts lies, or null: any take will do. */
export const oneRoundOf = (id: AudioId, range: Range): Takes[number] | null => (ONE_ROUND[id] ? (takesOf(id, range)?.[ONE_ROUND[id][range]] ?? null) : null);
/** Whether a burst can be put together from it, round by round. */
export const hasRounds = (id: string): boolean => SINGLE.has(id) || id in ONE_ROUND;

type IdOfKind<K extends AudioKind> = { [I in AudioId]: (typeof AUDIO_ASSETS)[I]['kind'] extends K ? I : never }[AudioId];
export type SfxId = IdOfKind<'sfx'>;
export type VoiceId = IdOfKind<'voice'>;
export type MusicId = IdOfKind<'music'>;

export function audioAsset(id: AudioId): AudioAsset {
  return AUDIO_ASSETS[id];
}

/** The music, the announcer and the effects made with ElevenLabs, which .gitignore keeps out of the repository. */
export const isGenerated = (id: AudioId): boolean => !Object.hasOwn(recorded, id) && !id.startsWith('ui_');
