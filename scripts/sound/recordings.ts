/**
 * Where every sound of the battlefield comes from and how it is cut. All sources are real recordings in the public domain or
 * under CC0; docs/loops/credits.md says so for people. Training and exercises only: no recording of a real attack.
 */

export interface Recording {
  /** 'pd-us' = work of the US government, 'pd' = given to the public domain by its author, 'cc0'. */
  licence: 'pd-us' | 'pd' | 'cc0';
  author: string;
  title: string;
  page: string;
  /** Use the left channel alone. */
  left?: true;
}

const commons = (file: string, author: string, licence: Recording['licence'] = 'pd-us'): Recording => ({ licence, author, title: file.replace(/\.\w+$/, ''), page: `https://commons.wikimedia.org/wiki/File:${encodeURIComponent(file.replaceAll(' ', '_'))}` });
const bigSoundBank = (n: string, slug: string, title: string): Recording => ({ licence: 'cc0', author: 'Joseph Sardin', title, page: `https://bigsoundbank.com/${slug}-s${n}.html` });
const nasa = (id: string, title: string): Recording => ({ licence: 'pd-us', author: 'NASA', title, page: `https://images.nasa.gov/details/${encodeURIComponent(id)}` });

export const RECORDINGS = {
  // Guns, on ranges and in exercises.
  m240: commons('M240 Machine Gun range (955234).webm', 'U.S. Army, Vincenzo Vitiello'),
  afar319: commons('4-319th AFAR 173rd Airborne Brigade LFX.webm', 'U.S. Army, Markus Rauchenberger'),
  caesar: commons('French soldiers conduct a live fire mission with CAESAR howitzers (2018-03-05).webm', 'U.S. Army, Christoph Koppers'),
  g2s1: commons('JMTG-U Ukrainian 2S1 Howitzer B-Roll.ogv', 'U.S. Army, Kayla Christopher'),
  m777: commons('M777A2 Howitzer Training (1000863).webm', 'U.S. Army Reserve, Vontrae Hampton'),
  rifle1: bigSoundBank('2853', 'rifle-shot-1', 'Rifle shot #1'),
  rifle2: bigSoundBank('2854', 'rifle-shot-2', 'Rifle shot #2'),
  // Rockets and missiles.
  ignatius: commons('USS Paul Ignatius (DDG 117) - At-Sea Demo-Formidable Shield 2021 launch.webm', 'U.S. Navy, Nathan T. Beard'),
  porter: commons('230520-N-NQ285-2004 - USS Porter SM-2 launch Formidable Shield 2023.webm', 'U.S. Navy, Sawyer Connally'),
  himars: commons('RD 25 - U S Marines conduct HIMARS Live-Fire alongside JGSDF MLRS (978403).webm', 'U.S. Marine Corps, Nevaeh Segura'),
  // Far explosions (fireworks of a festival between mountains), thunder, falling stones.
  rolls1: commons('Explosions-LS100150.ogg', 'Fg2', 'pd'),
  rolls2: commons('Explosions-LS100152.ogg', 'Fg2', 'pd'),
  rolls3: commons('Explosions-LS100155.ogg', 'Fg2', 'pd'),
  thunder8: bigSoundBank('3181', 'thunder-8', 'Thunder #8'),
  stones: bigSoundBank('1022', 'fall-of-stone', 'Fall of stones'),
  steel: bigSoundBank('1774', 'falling-sheet-steel-bar-4', 'Falling steel bar #4'),
  // Aircraft.
  flight: nasa('AFRC-2025-14544-X-59_First_Flight_4K_MEDIA_BROLL_v4_10-28-25', 'X-59 first flight, B-roll'),
  boom: nasa('AFRC-2024-14068-3-CarpetDIEM3_VF', 'CarpetDIEM 3: sonic booms at the ground recorders'),
  taxi: nasa('AFRC_2022_13854_CarpetDIEM_II_VIDEO_FILE', 'CarpetDIEM II: aircraft on the ground'),
  radio: nasa('AFRC-2026-14622-X-59_Flt17_FSS_B-ROLL_6-5-26_YT', 'X-59 flight 17, cockpit and control room'),
  helicopters: bigSoundBank('2732', '2-helicopters-start-and-takeoff-1', '2 helicopters, start and takeoff #1'),
  // Engines, sea, wind, signals.
  digger: bigSoundBank('2147', 'excavator-engine', 'Excavator, engine'),
  tracks: bigSoundBank('2149', 'excavator-displacement', 'Excavator driving on its tracks'),
  lorry: bigSoundBank('1145', 'truck-engine', 'Truck, engine'),
  motor: bigSoundBank('0966', 'small-gasoline-engine', 'Small petrol engine'),
  deck: bigSoundBank('0696', 'boat-lower-deck-in-rearward', 'Boat, lower deck at the stern'),
  surf: bigSoundBank('0915', 'slightly-agitated-sea', 'Slightly rough sea'),
  wind: bigSoundBank('0154', 'strong-wind-4', 'Strong wind #4'),
  siren: bigSoundBank('3259', 'national-alert-signal', 'National alert signal, siren'),
  horn1: bigSoundBank('0261', 'horn-of-a-ship-1', "Ship's horn #1"),
  horn3: bigSoundBank('3507', 'ocean-liner-horn-3', 'Ocean liner, horn #3'),
  horn4: bigSoundBank('3508', 'ocean-liner-horn-4', 'Ocean liner, horn #4'),
  keying: bigSoundBank('0591', 'walkie-talkie-conversation', 'Walkie-talkie being keyed'),
} as const satisfies Record<string, Recording>;
export type RecordingId = keyof typeof RECORDINGS;

/** One recording in a take. Its blast is found near `at` and put at the start; `free`: cut exactly at `at`. */
export interface Layer {
  src: RecordingId;
  /** Seconds into the recording. */
  at: number;
  /** Seconds it lasts in the take, after `rate`. */
  len: number;
  free?: true;
  /** Peak against the other layers. */
  db?: number;
  /** Below 1: slower and deeper, a bigger thing. */
  rate?: number;
  /** Starts this much after the take does. */
  after?: number;
  hp?: number;
  lp?: number;
  in?: number;
  out?: number;
  /** Expands what is this far under the loudest moment: camera noise. */
  clean?: number;
  even?: true;
  garble?: number;
  away?: { hz: number; seconds: number; seed: number };
}
export type Take = readonly Layer[];

export interface Bank {
  near: readonly Take[];
  far?: readonly Take[];
  /** RMS (dBFS) of the loudest 120 ms of each take, and of the far ones where that differs. */
  level: number;
  farLevel?: number;
  /** Lift of the low end. */
  weight?: { hz: number; db: number };
  /** Rounds the peak off (1 = hardly). */
  drive?: number;
  kbps?: number;
}

export interface LoopTake {
  src: RecordingId;
  at: number;
  len: number;
  rate?: number;
  hp?: number;
  lp?: number;
  peak?: { hz: number; q?: number; db: number };
  /** Evens out swells longer than this (s). */
  even?: number;
  drive?: number;
  level?: number;
}

const shot = (src: RecordingId, at: number, len: number, o: Partial<Layer> = {}): Layer => ({ src, at, len, clean: 34, ...o });
/** `n` rounds of single shots in a row, `gap` seconds apart, never quite even, each at a slightly other pitch. */
const burst = (from: readonly Layer[], n: number, gap: number, seed: number): Take =>
  Array.from({ length: n }, (_, i) => {
    const w = Math.sin(seed * 12.9898 + i * 78.233);
    const l = from[(seed + i) % from.length];
    return { ...l, after: i * gap * (1 + 0.05 * w), db: (l.db ?? 0) - Math.abs(w) * 1.5, rate: (l.rate ?? 1) * (1 + 0.02 * w) };
  });
/** The same take heard from far off. */
const distant = (take: Take, hz: number, seconds: number, seed: number): Take => take.map((l, i) => ({ ...l, away: { hz, seconds, seed: seed * 31 + i + 1 } }));

const RIFLE: readonly Layer[] = [shot('rifle1', 0.01, 0.75, { rate: 1.12 }), shot('rifle2', 0.02, 0.75, { rate: 1.16 }), shot('rifle1', 0.01, 0.75, { rate: 1.2, hp: 60 }), shot('rifle2', 0.02, 0.75, { rate: 1.08 })];
const RIFLE_TAKES: readonly Take[] = [burst(RIFLE, 3, 0.082, 1), burst(RIFLE, 2, 0.085, 2), burst(RIFLE, 4, 0.08, 3), burst(RIFLE, 3, 0.09, 5), burst(RIFLE, 1, 0.1, 6), burst(RIFLE, 5, 0.081, 8)];

const mg = (at: number, len: number, o: Partial<Layer> = {}): Take => [{ src: 'm240', at, len, free: true, hp: 90, in: 0.004, out: 0.35, clean: 26, ...o }];
const MG_TAKES: readonly Take[] = [mg(18.33, 0.95), mg(20.22, 0.9), mg(21.14, 1.1), mg(24.88, 0.9), mg(27.88, 1.05), mg(31.58, 1.1)];

const HOWITZERS: readonly (readonly [RecordingId, number])[] = [['afar319', 0.75], ['afar319', 17.9], ['afar319', 59.3], ['afar319', 164.12], ['afar319', 189.89], ['afar319', 210.72]];
const CLEAN_GUNS: readonly (readonly [RecordingId, number])[] = [['g2s1', 247.12], ['g2s1', 260.52], ['g2s1', 270.73], ['g2s1', 273.82], ['g2s1', 280.02], ['g2s1', 287.22], ['g2s1', 289.89], ['g2s1', 304.29]];
/** These have most of their weight under 50 Hz, where small loudspeakers have nothing: some of it is taken off. */
const clean = (i: number, len: number, o: Partial<Layer> = {}): Layer => shot(CLEAN_GUNS[i % CLEAN_GUNS.length][0], CLEAN_GUNS[i % CLEAN_GUNS.length][1], len, { hp: 58, ...o });
const howitzer = (i: number, len: number, o: Partial<Layer> = {}): Layer => shot(HOWITZERS[i % HOWITZERS.length][0], HOWITZERS[i % HOWITZERS.length][1], len, o);
/** What the hills of a real range gave back of a 155 mm shot. */
const hills = (at: number, len: number, o: Partial<Layer> = {}): Layer => ({ src: 'caesar', at, len, free: true, in: 0.25, out: len * 0.6, clean: 30, ...o });
const deep = (at: number, len: number, o: Partial<Layer> = {}): Layer => ({ src: 'thunder8', at, len, lp: 190, rate: 0.7, ...o });

export const BANKS = {
  weapon_rifle: { level: -13, weight: { hz: 130, db: 3 }, drive: 1.5, near: RIFLE_TAKES, far: [0, 2, 3, 4].map((i) => distant(RIFLE_TAKES[i], 900, 0.5, i + 1)), farLevel: -17 },
  weapon_vehicle_mg: { level: -12, weight: { hz: 110, db: 4 }, drive: 1.6, near: MG_TAKES, far: [0, 2, 4].map((i) => distant(MG_TAKES[i], 700, 0.55, i + 4)), farLevel: -17 },
  weapon_heli_gun: {
    level: -12, weight: { hz: 140, db: 4 }, drive: 1.3, farLevel: -17,
    near: [1, 4, 6, 7].map((seed, i) => burst([clean(i, 0.5, { rate: 1.9 }), clean(i + 3, 0.5, { rate: 1.8 })], 5 + (i % 3), 0.094, seed)),
    far: [2, 5, 9].map((seed, i) => distant(burst([clean(i, 0.5, { rate: 1.7 })], 6, 0.094, seed), 620, 0.7, seed)),
  },
  weapon_rocket: {
    level: -13, weight: { hz: 90, db: 3 }, drive: 1.4, farLevel: -18,
    near: [
      [shot('porter', 26.85, 1.5, { rate: 1.35, hp: 70 }), clean(0, 0.35, { rate: 1.7, db: -5 })],
      [shot('himars', 1.19, 1.6, { rate: 1.45, hp: 120 }), clean(2, 0.35, { rate: 1.8, db: -4 })],
      [shot('ignatius', 70.44, 1.3, { rate: 1.6, hp: 80 }), clean(5, 0.35, { rate: 1.6, db: -5 })],
      [shot('porter', 50.05, 1.5, { rate: 1.5, hp: 150 }), clean(6, 0.35, { rate: 1.75, db: -4 })],
    ],
    far: [
      [shot('himars', 1.19, 2.2, { rate: 1.2, hp: 90, away: { hz: 700, seconds: 0.8, seed: 21 } })],
      [shot('porter', 26.85, 2, { rate: 1.15, hp: 70, away: { hz: 640, seconds: 0.8, seed: 22 } })],
    ],
  },
  weapon_tank_cannon: {
    level: -9.5, weight: { hz: 100, db: 6 }, drive: 1.25, farLevel: -14,
    near: [
      [shot('caesar', 16.36, 0.9, { rate: 1.1 }), clean(5, 1.3, { rate: 0.98, db: -2 }), hills(16.95, 1.5, { after: 0.35, db: -15 })],
      [shot('caesar', 24.72, 0.9, { rate: 1.14 }), clean(3, 1.3, { rate: 1.02, db: -2 }), hills(25.4, 1.4, { after: 0.3, db: -16 })],
      [shot('m777', 52.45, 1.5, { rate: 1.18 }), clean(0, 1, { rate: 0.95, db: -5 })],
      [clean(2, 1.5, { rate: 1.06 }), shot('caesar', 16.36, 0.3, { rate: 1.3, db: -4 })],
      [clean(7, 1.6, { rate: 1.12 }), shot('caesar', 24.72, 0.3, { rate: 1.24, db: -4 })],
    ],
    far: [
      [hills(17.0, 2.6, { lp: 1500 }), clean(1, 1.2, { away: { hz: 420, seconds: 0.9, seed: 31 }, db: 1 })],
      [hills(25.4, 2.6, { lp: 1400 }), clean(4, 1.2, { away: { hz: 380, seconds: 0.9, seed: 32 }, db: 1 })],
      [shot('g2s1', 4.78, 1.4, { away: { hz: 520, seconds: 1, seed: 33 } })],
      [shot('g2s1', 12.86, 1.4, { away: { hz: 460, seconds: 1.1, seed: 34 } })],
    ],
  },
  weapon_artillery: {
    level: -9, weight: { hz: 85, db: 6 }, drive: 1.15, farLevel: -13,
    near: [0, 1, 2, 3, 4].map((i) => [howitzer(i, 2, { rate: 0.94 + 0.03 * (i % 3) }), hills(i % 2 ? 17.1 : 25.5, 2, { after: 0.4, db: -17 })]),
    far: [
      [hills(80.6, 3.4, { lp: 1100 }), howitzer(1, 1.4, { away: { hz: 300, seconds: 1.2, seed: 41 }, db: 0 })],
      [hills(17.2, 3.2, { lp: 900, rate: 0.85 }), clean(6, 1.4, { rate: 0.8, away: { hz: 280, seconds: 1.2, seed: 42 } })],
      [hills(25.6, 3.2, { lp: 900, rate: 0.9 }), clean(1, 1.4, { rate: 0.75, away: { hz: 320, seconds: 1.3, seed: 43 } })],
    ],
  },
  weapon_naval_gun: {
    level: -9.5, weight: { hz: 90, db: 6 }, drive: 1.2, farLevel: -14,
    near: [
      [howitzer(5, 1.8, { rate: 1.05 }), shot('caesar', 16.36, 0.4, { rate: 1.1, db: -3 })],
      [howitzer(2, 1.8, { rate: 1.12 }), clean(4, 1, { db: -4 })],
      [howitzer(3, 1.8, { rate: 1.02 }), shot('caesar', 24.72, 0.4, { rate: 1.05, db: -3 })],
      [howitzer(0, 1.8, { rate: 1.16 }), clean(7, 1, { db: -5 })],
    ],
    // Over open water nothing answers: one dull blow that rolls away.
    far: [0, 3, 5].map((i) => [howitzer(i, 1.6, { rate: 0.9, away: { hz: 360, seconds: 1.5, seed: 51 + i } })]),
  },
  explosion_small: {
    level: -10, weight: { hz: 130, db: 6 }, drive: 1.3, farLevel: -15,
    near: [
      [clean(0, 1.2, { rate: 0.92 }), { src: 'stones', at: 10.1, len: 0.7, free: true, after: 0.22, db: -19, rate: 0.8 }],
      [clean(1, 1.3, { rate: 0.84 }), shot('rifle1', 0.01, 0.2, { rate: 0.7, db: -4 })],
      [howitzer(4, 1.1, { rate: 1.3 }), { src: 'stones', at: 14.9, len: 0.8, free: true, after: 0.3, db: -20, rate: 0.75 }],
      [clean(4, 1.3, { rate: 0.9 }), shot('caesar', 24.72, 0.2, { rate: 0.9, db: -3 })],
      [howitzer(2, 1.2, { rate: 1.4 }), clean(6, 0.9, { rate: 0.8, db: -4 })],
      [clean(3, 1.3, { rate: 0.78 }), shot('rifle2', 0.02, 0.2, { rate: 0.6, db: -5 })],
    ],
    far: [0, 2, 5, 7].map((i) => [howitzer(i, 1.1, { rate: 1.15 + 0.05 * (i % 3), away: { hz: 430, seconds: 0.9, seed: 61 + i } }), clean(i, 0.9, { away: { hz: 430, seconds: 0.9, seed: 65 + i }, db: -5 })]),
  },
  explosion_large: {
    level: -8.5, weight: { hz: 75, db: 6 }, drive: 1.35, farLevel: -12,
    near: [
      [howitzer(0, 2.4, { rate: 0.62 }), deep(0.96, 2.2, { db: -7 }), { src: 'stones', at: 15, len: 1.4, free: true, after: 0.7, db: -18, rate: 0.6 }],
      [shot('m777', 52.45, 2.2, { rate: 0.58 }), howitzer(3, 1.8, { rate: 0.8, db: -4 }), { src: 'stones', at: 10, len: 1.5, free: true, after: 0.6, db: -19, rate: 0.65 }],
      [howitzer(1, 2.6, { rate: 0.55 }), shot('caesar', 16.36, 0.4, { rate: 0.7, db: -3 }), deep(5.93, 1.9, { db: -8 })],
      [howitzer(5, 2.4, { rate: 0.66 }), clean(3, 1.6, { rate: 0.55, db: -3 })],
    ],
    far: [
      [howitzer(0, 1.8, { rate: 0.55, away: { hz: 230, seconds: 1.8, seed: 71 } }), hills(80.6, 3.2, { rate: 0.8, lp: 700, db: -3 })],
      [howitzer(3, 1.8, { rate: 0.5, away: { hz: 210, seconds: 1.8, seed: 72 } }), hills(17, 3.2, { rate: 0.7, lp: 700, db: -3 })],
      [howitzer(4, 1.8, { rate: 0.6, away: { hz: 260, seconds: 1.8, seed: 73 } }), hills(25.4, 3, { rate: 0.75, lp: 700, db: -4 })],
    ],
  },
  impact_heavy: {
    level: -7.5, weight: { hz: 65, db: 7 }, drive: 1.5, farLevel: -11,
    near: [
      [howitzer(2, 3, { rate: 0.42 }), shot('caesar', 16.36, 0.5, { rate: 0.6, db: -2 }), deep(0.96, 3, { rate: 0.5, db: -5 }), { src: 'stones', at: 15, len: 2.2, free: true, after: 0.9, db: -17, rate: 0.5 }],
      [howitzer(4, 3, { rate: 0.45 }), shot('m777', 52.45, 1.8, { rate: 0.5, db: -2 }), deep(5.93, 3, { rate: 0.55, db: -6 }), { src: 'stones', at: 10, len: 2.2, free: true, after: 1, db: -18, rate: 0.55 }],
      [howitzer(0, 3, { rate: 0.4 }), clean(7, 1.8, { rate: 0.5, db: -2 }), hills(80.5, 3, { rate: 0.7, after: 0.4, db: -11 })],
    ],
    far: [
      [howitzer(2, 2.2, { rate: 0.42, away: { hz: 170, seconds: 2.2, seed: 81 } }), hills(80.6, 4, { rate: 0.62, lp: 480, db: -2 })],
      [howitzer(1, 2.2, { rate: 0.38, away: { hz: 160, seconds: 2.2, seed: 82 } }), deep(0.7, 4, { rate: 0.6, db: -2 })],
    ],
  },
  debris: {
    level: -17, kbps: 64,
    near: [
      [{ src: 'stones', at: 10, len: 1.7, free: true, rate: 0.72, lp: 5200 }],
      [{ src: 'stones', at: 14.9, len: 2, free: true, rate: 0.66, lp: 5200 }],
      [{ src: 'stones', at: 1.65, len: 1.6, free: true, rate: 0.7, lp: 5200 }, { src: 'steel', at: 0.02, len: 0.9, rate: 0.8, after: 0.5, db: -9 }],
      [{ src: 'stones', at: 21, len: 2, free: true, rate: 0.62, lp: 4800 }],
      [{ src: 'stones', at: 5.9, len: 1.8, free: true, rate: 0.75, lp: 5200 }, { src: 'steel', at: 0.02, len: 0.8, rate: 0.65, after: 0.9, db: -11 }],
    ],
  },
  barrage_far: {
    level: -16, farLevel: -18, kbps: 56,
    near: [
      [{ src: 'rolls1', at: 0.35, len: 4.6, free: true, lp: 900, in: 0.05, out: 1.6 }],
      [{ src: 'rolls2', at: 0.5, len: 5, free: true, lp: 700, in: 0.05, out: 2 }],
      [{ src: 'rolls3', at: 1.1, len: 6, free: true, lp: 620, in: 0.05, out: 2.6 }],
      [hills(80.4, 5, { lp: 800, rate: 0.8 }), { src: 'rolls1', at: 1.4, len: 3, free: true, lp: 600, after: 1.1, db: -3, out: 1.5 }],
    ],
    far: [
      [{ src: 'rolls3', at: 1.1, len: 6, free: true, lp: 230, rate: 0.8, in: 0.4, out: 3 }],
      [{ src: 'rolls2', at: 0.5, len: 5.5, free: true, lp: 200, rate: 0.75, in: 0.4, out: 3 }],
    ],
  },
  jet_pass: {
    level: -12, farLevel: -17, drive: 1.3, weight: { hz: 260, db: 9 },
    near: [
      [{ src: 'flight', at: 66.5, len: 4.6, free: true, rate: 2, hp: 60, lp: 5200, in: 0.9, out: 1.8 }],
      [{ src: 'boom', at: 113, len: 3.8, free: true, rate: 1.9, hp: 60, in: 0.7, out: 1.8 }, { src: 'taxi', at: 70, len: 2.6, free: true, rate: 1.4, after: 0.6, in: 0.9, out: 1.5, db: -8, hp: 200 }],
      [{ src: 'flight', at: 67.5, len: 3.6, free: true, rate: 2.5, hp: 70, lp: 5200, in: 0.6, out: 1.5 }],
    ],
    far: [
      [{ src: 'flight', at: 64, len: 6, free: true, rate: 1.9, hp: 50, lp: 800, in: 1.8, out: 3 }],
      [{ src: 'boom', at: 111, len: 5.5, free: true, rate: 1.6, hp: 50, lp: 700, in: 1.5, out: 3 }],
    ],
  },
  jet_boom: {
    level: -9, farLevel: -14, weight: { hz: 80, db: 6 }, drive: 1.3,
    // The bow and the tail of the aircraft: two bangs a tenth of a second apart.
    near: [
      [clean(3, 1.2, { rate: 0.8 }), clean(3, 1.6, { rate: 0.76, after: 0.115, db: -1 }), shot('boom', 170.15, 1.2, { db: -4 })],
      [howitzer(3, 1.2, { rate: 0.95 }), howitzer(3, 1.8, { rate: 0.9, after: 0.14, db: -1 }), shot('boom', 170.15, 1.2, { rate: 0.9, db: -4 })],
    ],
    far: [
      [shot('boom', 170.15, 1.6, { clean: 20 }), clean(3, 1.2, { rate: 0.7, away: { hz: 180, seconds: 1.4, seed: 91 }, db: -2 }), clean(3, 1.2, { rate: 0.7, after: 0.15, away: { hz: 180, seconds: 1.4, seed: 92 }, db: -3 })],
      [shot('boom', 170.15, 1.6, { rate: 0.85, clean: 20 }), deep(0.96, 2.6, { db: -5 })],
    ],
  },
  launch_ballistic: {
    level: -10, farLevel: -14, weight: { hz: 80, db: 5 }, drive: 1.4,
    near: [
      [shot('himars', 1.19, 4.4, { rate: 0.72 }), howitzer(2, 1.4, { rate: 0.6, db: -4 }), { src: 'taxi', at: 72, len: 4, free: true, rate: 0.8, in: 0.3, out: 3, after: 0.15, db: -9 }],
      [shot('ignatius', 70.44, 2.6, { rate: 0.62 }), shot('himars', 1.19, 4.2, { rate: 0.64, after: 0.2, db: -3 }), clean(4, 1.2, { rate: 0.55, db: -4 })],
      [shot('porter', 26.85, 2.6, { rate: 0.7 }), shot('himars', 1.19, 4.4, { rate: 0.8, after: 0.1, db: -1 }), howitzer(5, 1.4, { rate: 0.55, db: -5 })],
    ],
    far: [
      [shot('himars', 1.19, 5, { rate: 0.6, away: { hz: 330, seconds: 1.6, seed: 101 } }), hills(17, 3.6, { rate: 0.7, lp: 500, db: -6 })],
      [shot('ignatius', 193.2, 5, { rate: 0.75, away: { hz: 300, seconds: 1.6, seed: 102 } })],
    ],
  },
  launch_cruise: {
    level: -11.5, farLevel: -16, weight: { hz: 85, db: 4 }, drive: 1.3,
    near: [
      [clean(3, 0.7, { rate: 1, db: 3 }), shot('ignatius', 70.44, 2.3, { rate: 0.9, out: 2 }), { src: 'taxi', at: 68, len: 2.6, free: true, rate: 1.2, after: 0.9, in: 0.6, out: 1.8, db: -9, hp: 150 }],
      [shot('porter', 26.85, 2.8, { rate: 0.88 })],
      [shot('porter', 50.05, 2.8, { rate: 0.95, hp: 60 }), clean(1, 0.8, { rate: 0.9, db: -6 })],
    ],
    far: [
      [shot('ignatius', 193.2, 4, { hp: 40, away: { hz: 420, seconds: 1.2, seed: 111 } })],
      [shot('porter', 7.0, 3.6, { hp: 60, away: { hz: 380, seconds: 1.2, seed: 112 } })],
    ],
  },
  launch_drone: {
    level: -14, farLevel: -19, drive: 1.4,
    // A small booster throws it off the rail, then its engine is alone.
    near: [
      [shot('himars', 1.19, 1, { rate: 1.75, hp: 160 }), { src: 'motor', at: 12, len: 2.4, free: true, rate: 2, after: 0.25, in: 0.5, out: 1.5, db: -7 }],
      [shot('porter', 26.85, 1, { rate: 1.7, hp: 160 }), { src: 'motor', at: 20, len: 2.4, free: true, rate: 2.15, after: 0.2, in: 0.5, out: 1.5, db: -7 }],
      [shot('ignatius', 70.44, 1, { rate: 1.9, hp: 180 }), { src: 'motor', at: 30, len: 2.4, free: true, rate: 1.9, after: 0.3, in: 0.5, out: 1.5, db: -6 }],
    ],
    far: [
      [shot('himars', 1.19, 1.3, { rate: 1.5, hp: 120, away: { hz: 650, seconds: 0.8, seed: 121 } })],
      [shot('porter', 26.85, 1.3, { rate: 1.4, hp: 120, away: { hz: 600, seconds: 0.8, seed: 122 } })],
    ],
  },
  missile_incoming: {
    level: -12, farLevel: -17, drive: 1.3, weight: { hz: 420, db: 8 },
    // Rising until it is there: the blow itself is impact_heavy.
    near: [
      [{ src: 'flight', at: 68.4, len: 1.9, free: true, rate: 2.3, hp: 180, lp: 4600, in: 1.7, out: 0.09 }],
      [{ src: 'boom', at: 112.6, len: 1.8, free: true, rate: 2, hp: 180, in: 1.6, out: 0.09 }],
      [{ src: 'flight', at: 67.2, len: 2.3, free: true, rate: 2.6, hp: 220, lp: 4600, in: 2, out: 0.09 }, { src: 'himars', at: 2.2, len: 2.2, free: true, rate: 1.6, hp: 500, in: 2, out: 0.09, db: -9 }],
    ],
    far: [
      [{ src: 'flight', at: 67, len: 2.4, free: true, rate: 1.9, hp: 90, lp: 900, in: 2, out: 0.3 }],
      [{ src: 'boom', at: 111.6, len: 2.4, free: true, rate: 1.7, hp: 90, lp: 900, in: 2, out: 0.3 }],
    ],
  },
  interceptor_launch: {
    level: -11, farLevel: -16, weight: { hz: 75, db: 3 }, drive: 1.6,
    near: [
      [shot('porter', 26.85, 2, { rate: 1.12, hp: 50 }), clean(5, 0.5, { rate: 1.4, db: -4 })],
      [shot('ignatius', 70.44, 1.7, { rate: 1.22, hp: 50 }), clean(2, 0.5, { rate: 1.3, db: -5 })],
      [shot('porter', 6.9, 2.2, { rate: 1.2, hp: 200 }), howitzer(3, 0.6, { rate: 1.5, db: -3 })],
      [shot('himars', 1.19, 2.2, { rate: 1.15, hp: 90 }), clean(6, 0.5, { rate: 1.5, db: -4 })],
    ],
    far: [
      [shot('porter', 26.85, 2.4, { hp: 60, away: { hz: 560, seconds: 1.1, seed: 131 } })],
      [shot('ignatius', 193.2, 3, { rate: 1.3, hp: 50, away: { hz: 520, seconds: 1.1, seed: 132 } })],
      [shot('himars', 1.19, 2.6, { hp: 80, away: { hz: 600, seconds: 1.1, seed: 133 } })],
    ],
  },
  intercept_burst: {
    level: -11, farLevel: -15, drive: 1.8,
    // High up, with nothing around: a hard crack and a long answer from the ground.
    near: [
      [shot('caesar', 16.36, 0.7, { rate: 0.95 }), hills(16.9, 2.4, { after: 0.25, db: -10 }), clean(0, 0.8, { rate: 1.1, db: -3 })],
      [shot('caesar', 24.72, 0.7, { rate: 0.9 }), hills(25.3, 2.4, { after: 0.22, db: -10 }), clean(6, 0.8, { rate: 1.2, db: -3 })],
      [clean(2, 1, { rate: 1.25 }), hills(80.6, 2.4, { after: 0.2, db: -11 }), shot('m777', 52.45, 0.7, { rate: 1.4, db: -3 })],
      [clean(4, 1, { rate: 1.3 }), clean(1, 1, { rate: 1.2, after: 0.09, db: -4 }), hills(17.3, 2.4, { after: 0.3, db: -11 })],
    ],
    far: [
      [clean(0, 0.8, { away: { hz: 480, seconds: 1.3, seed: 141 } }), hills(17, 2.6, { lp: 900, db: -4 })],
      [clean(4, 0.8, { away: { hz: 440, seconds: 1.3, seed: 142 } }), hills(25.4, 2.6, { lp: 900, db: -4 })],
      [clean(7, 0.8, { away: { hz: 520, seconds: 1.3, seed: 143 } })],
    ],
  },
  mine_burst: {
    level: -9.5, farLevel: -14, weight: { hz: 80, db: 6 }, drive: 1.3,
    // Under water: a dull blow without a crack, then the column falls back.
    near: [
      [howitzer(1, 1.8, { rate: 0.5, lp: 420 }), { src: 'surf', at: 40, len: 3, free: true, rate: 1.3, after: 0.12, in: 0.35, out: 2.2, db: -9, hp: 300 }],
      [howitzer(4, 1.8, { rate: 0.55, lp: 480 }), { src: 'surf', at: 90, len: 3, free: true, rate: 1.4, after: 0.1, in: 0.3, out: 2.2, db: -9, hp: 300 }],
    ],
    far: [
      [howitzer(1, 1.8, { rate: 0.48, lp: 260, away: { hz: 170, seconds: 1.5, seed: 151 } })],
      [howitzer(5, 1.8, { rate: 0.44, lp: 240, away: { hz: 160, seconds: 1.5, seed: 152 } })],
    ],
  },
  ship_horn: {
    level: -13, farLevel: -18, kbps: 64,
    near: [
      [{ src: 'horn3', at: 0.05, len: 4.2, free: true, in: 0.08, out: 0.6 }],
      [{ src: 'horn4', at: 0.05, len: 4.2, free: true, in: 0.08, out: 0.6 }],
      [{ src: 'horn1', at: 0.05, len: 4.6, free: true, in: 0.08, out: 1 }],
    ],
    far: [
      [{ src: 'horn3', at: 0.05, len: 4, free: true, in: 0.2, out: 0.8, away: { hz: 200, seconds: 1.6, seed: 161 } }],
      [{ src: 'horn4', at: 0.05, len: 4, free: true, in: 0.2, out: 0.8, away: { hz: 180, seconds: 1.6, seed: 162 } }],
    ],
  },
  radio_chatter: {
    level: -17, kbps: 56, drive: 2.4,
    // Real calls, cut up so that no word is left; keyed on and off, with the hiss of the open channel.
    near: ([[223.6, 1.1, 0.2], [225.5, 1.0, 6.4], [237.3, 1.6, 9.6], [242.6, 2.1, 12.1], [229.4, 0.9, 14.9]] as const).map(([at, len, key], i) => [
      { src: 'keying', at: key, len: len + 0.35, free: true, hp: 380, lp: 3000, db: -17, in: 0.004, out: 0.02 },
      { src: 'radio', at, len, free: true, garble: 7 + i * 5, hp: 420, lp: 2700, after: 0.12 + 0.05 * (i % 3), in: 0.02, out: 0.06, rate: 0.94 + 0.045 * i },
    ] as const),
  },
} as const satisfies Record<string, Bank>;

export const LOOPS: Readonly<Record<string, { near: LoopTake; far?: LoopTake; kbps?: number }>> = {
  run_tank: { near: { src: 'digger', at: 12, len: 4, rate: 0.8, peak: { hz: 75, db: 5 }, drive: 1.6 } },
  run_tracks: { near: { src: 'tracks', at: 42, len: 4.5, hp: 240, even: 0.6, drive: 1.3, level: -19 } },
  run_truck: { near: { src: 'lorry', at: 14, len: 4, drive: 1.4 } },
  run_rotor: { near: { src: 'helicopters', at: 172, len: 5, peak: { hz: 90, db: 5 }, even: 0.7, drive: 1.5 } },
  run_jet: { near: { src: 'taxi', at: 66, len: 4.5, hp: 60, even: 0.8, drive: 1.3 } },
  run_ship: { near: { src: 'deck', at: 22, len: 5, peak: { hz: 60, db: 3 }, lp: 1800, drive: 1.3 } },
  run_wash: { near: { src: 'surf', at: 30, len: 6, hp: 120, even: 1.2, level: -19 } },
  wind_open: { near: { src: 'wind', at: 30, len: 9, hp: 60, even: 2.5, level: -19 }, kbps: 56 },
  siren: {
    near: { src: 'siren', at: 11.4, len: 9, hp: 120, level: -17 },
    far: { src: 'siren', at: 11.4, len: 9, hp: 120, lp: 620, level: -20 },
  },
  drone_engine: {
    near: { src: 'motor', at: 14, len: 4, rate: 1.9, peak: { hz: 190, db: 7 }, hp: 70, lp: 2600, drive: 1.6 },
    far: { src: 'motor', at: 24, len: 4, rate: 1.9, peak: { hz: 170, db: 5 }, hp: 60, lp: 520, drive: 1.5, level: -20 },
  },
};
