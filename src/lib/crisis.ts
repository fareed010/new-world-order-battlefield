/**
 * World Crisis outside the match (docs/theatre-design.md, section 17): what is offered, the side and the chair chosen last, and the
 * ways into a match: alone with bots, with people, or with friends. Its texts are read by the tone checks.
 */
import { getCountry } from '@/config/countries';
import { CHAIR_AIR, CHAIR_ORDER, THEATRES, matchConfigFor, type TheatreDefinition } from '@/config/theatre';
import { TICK_RATE_HZ, type TheatreId } from '@/shared/types';
import { localStore, isObject } from './localStore';
import { loadProfile, saveProfile } from './profile';
import { getRelay } from './relayClient';
import { showToast } from '@/app/toasts/toastStore';
import { HUMAN_PLAYER_ID, SKIRMISH_INPUT_DELAY_TICKS, keepSkirmish, newSkirmishId, randomU32, type SkirmishSession } from './skirmish';

/** The crises a player can choose: all but the test field. */
export const CRISES: readonly TheatreDefinition[] = Object.values(THEATRES).filter((d) => d.id !== 'proving');

export interface CrisisChoice {
  theatre: TheatreId;
  side: 0 | 1;
  /** One chair (CHAIR_ORDER). */
  chair: number;
}

/** Kept on this device. */
export const crisisChoice = localStore<CrisisChoice>(
  'rts.crisis',
  () => ({ theatre: CRISES[0]?.id ?? 'gulf', side: 0, chair: CHAIR_AIR }),
  (raw) =>
    isObject(raw) && CRISES.some((d) => d.id === raw.theatre) && (raw.side === 0 || raw.side === 1) && CHAIR_ORDER.includes(raw.chair as number)
      ? { theatre: raw.theatre as TheatreId, side: raw.side, chair: raw.chair as number }
      : null,
);

export function crisisOf(choice: Pick<CrisisChoice, 'theatre'>): TheatreDefinition {
  return CRISES.find((d) => d.id === choice.theatre) ?? CRISES[0];
}

export const crisisCountry = (choice: CrisisChoice) => crisisOf(choice).sides[choice.side].countryId;

export function crisisSession(choice: CrisisChoice, name: string): SkirmishSession {
  const config = matchConfigFor({
    def: crisisOf(choice),
    matchId: newSkirmishId(),
    matchSeed: randomU32(),
    tickRateHz: TICK_RATE_HZ,
    inputDelayTicks: SKIRMISH_INPUT_DELAY_TICKS,
    people: [{ id: HUMAN_PLAYER_ID, name, countryId: crisisCountry(choice), chairs: choice.chair }],
  });
  return { config, playerId: HUMAN_PLAYER_ID, bots: [] };
}

/** Starts at once with bots in the other chairs; returns the match's address. */
export function startCrisis(choice: CrisisChoice = crisisChoice.get()): string {
  const relay = getRelay();
  const lobby = relay.getSnapshot().lobby;
  if (lobby?.phase === 'waiting') {
    relay.leaveRoom();
    showToast({ title: `Left room ${lobby.matchId} to play alone`, tone: 'info' });
  }
  saveProfile({ prefs: { skirmishSpeedPct: 100 } });
  const s = crisisSession(choice, loadProfile().callSign);
  keepSkirmish(s);
  return `/play/${encodeURIComponent(s.config.matchId)}`;
}

/** How it is won, for the controls card. */
export const CRISIS_WIN = 'Bring their will to fight down to zero, or have more of it when the time is up';
/** The first sentence of the choosing screen. */
export const CRISIS_LINE = 'An invented war between real countries. Break the other side’s will to fight.';

/** What each chair is for, in one line: on its card before the match, and once when somebody takes it. */
export const CHAIR_LINES: Readonly<Record<number, { does: string; first: string }>> = {
  1: { does: 'Sets the war aim, wins over neighbours, makes peace.', first: 'Choose what this war is for, then win a neighbour over.' },
  2: { does: 'Air defence, repairs and new bases.', first: 'Cover what they will strike, and keep the batteries loaded.' },
  4: { does: 'Budget, trade and aid.', first: 'Give money to whoever needs it now.' },
  8: { does: 'Tanks, infantry and landings.', first: 'Hold the coast, then land where they are thin.' },
  16: { does: 'Fleet, sea lanes and mines.', first: 'Keep your sea lane open: your money comes through it.' },
  32: { does: 'Drones, missiles and jets.', first: 'Find a target, send enough to get through.' },
  64: { does: 'Raids behind their lines, rescue of crews.', first: 'Pick a target your missiles cannot reach.' },
  128: { does: 'Satellites, tracking and spies.', first: 'Find their launchers before they fire.' },
};

/** A chair's short name, for cards and seals. */
export const CHAIR_SHORT: Readonly<Record<number, string>> = { 1: 'President', 2: 'Defence', 4: 'Finance', 8: 'Ground', 16: 'Navy', 32: 'Air', 64: 'Special', 128: 'Intel' };

export const sideName = (choice: CrisisChoice): string => getCountry(crisisCountry(choice)).name;
