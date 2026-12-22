/**
 * Audio catalog: every asset in public/audio/manifest.json (generated for this project; see
 * docs/audio.md). Kept as a typed table so the client bundle does not carry the
 * manifest prose; src/app/audio/__checks__/catalog.ts verifies the two stay in sync.
 */

export type AudioKind = 'sfx' | 'voice' | 'music';

export interface AudioAsset {
  kind: AudioKind;
  /** Served path under /public. */
  file: string;
  durationMs: number;
  /** 1 = most important. */
  priority: number;
  loop?: true;
}

export const AUDIO_ASSETS = {
  weapon_rifle: { kind: 'sfx', file: '/audio/sfx/weapon_rifle.mp3', durationMs: 600, priority: 4 },
  weapon_rocket: { kind: 'sfx', file: '/audio/sfx/weapon_rocket.mp3', durationMs: 947, priority: 4 },
  weapon_vehicle_mg: { kind: 'sfx', file: '/audio/sfx/weapon_vehicle_mg.mp3', durationMs: 680, priority: 4 },
  weapon_tank_cannon: { kind: 'sfx', file: '/audio/sfx/weapon_tank_cannon.mp3', durationMs: 1096, priority: 3 },
  weapon_artillery: { kind: 'sfx', file: '/audio/sfx/weapon_artillery.mp3', durationMs: 1860, priority: 3 },
  weapon_heli_gun: { kind: 'sfx', file: '/audio/sfx/weapon_heli_gun.mp3', durationMs: 800, priority: 4 },
  weapon_naval_gun: { kind: 'sfx', file: '/audio/sfx/weapon_naval_gun.mp3', durationMs: 1071, priority: 3 },
  explosion_small: { kind: 'sfx', file: '/audio/sfx/explosion_small.mp3', durationMs: 808, priority: 3 },
  explosion_large: { kind: 'sfx', file: '/audio/sfx/explosion_large.mp3', durationMs: 2087, priority: 2 },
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
  ui_alliance_broken: { kind: 'sfx', file: '/audio/sfx/ui_alliance_broken.mp3', durationMs: 730, priority: 2 },
  money_tick: { kind: 'sfx', file: '/audio/sfx/money_tick.mp3', durationMs: 196, priority: 5 },
  radar_online: { kind: 'sfx', file: '/audio/sfx/radar_online.mp3', durationMs: 1235, priority: 3 },
  power_down: { kind: 'sfx', file: '/audio/sfx/power_down.mp3', durationMs: 1401, priority: 2 },
  alarm: { kind: 'sfx', file: '/audio/sfx/alarm.mp3', durationMs: 1538, priority: 2 },
  aircraft_flyby: { kind: 'sfx', file: '/audio/sfx/aircraft_flyby.mp3', durationMs: 3000, priority: 3 },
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
type IdOfKind<K extends AudioKind> = { [I in AudioId]: (typeof AUDIO_ASSETS)[I]['kind'] extends K ? I : never }[AudioId];
export type SfxId = IdOfKind<'sfx'>;
export type VoiceId = IdOfKind<'voice'>;
export type MusicId = IdOfKind<'music'>;

export function audioAsset(id: AudioId): AudioAsset {
  return AUDIO_ASSETS[id];
}
