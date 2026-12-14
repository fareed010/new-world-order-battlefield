/**
 * Call signs (docs/player-flows.md D3): generated, never asked for. Pure.
 */

/** 64 military-neutral words; a call sign is WORD-NN. */
export const CALL_SIGN_WORDS = [
  'VIPER', 'RAVEN', 'GHOST', 'ATLAS', 'BISON', 'COBRA', 'DELTA', 'EAGLE',
  'FALCON', 'GRANITE', 'HAWK', 'IRON', 'JACKAL', 'KESTREL', 'LANCER', 'MAMBA',
  'NOMAD', 'ONYX', 'PIKE', 'QUARRY', 'RANGER', 'SABRE', 'TALON', 'UMBRA',
  'VECTOR', 'WOLF', 'XRAY', 'YANKEE', 'ZULU', 'ANVIL', 'BADGER', 'CONDOR',
  'DAGGER', 'EMBER', 'FLINT', 'GRIFFIN', 'HARBOR', 'INDIGO', 'JAVELIN', 'KODIAK',
  'LYNX', 'MAVERICK', 'NORTH', 'OSPREY', 'PALADIN', 'QUASAR', 'RAPTOR', 'SPECTRE',
  'TEMPEST', 'URSA', 'VALOR', 'WARDEN', 'XENON', 'YUKON', 'ZEPHYR', 'ARROW',
  'BASTION', 'CINDER', 'DRIFT', 'ECHO', 'FROST', 'GALE', 'HUNTER', 'SUMMIT',
] as const;

/** Longest call sign the relay keeps (server/relay.ts sanitizeName). */
export const CALL_SIGN_MAX = 24;

/** Uniform [0, 1) from the platform CSPRNG (UI code; the engine's seeded-PRNG rule does not apply). */
export function cryptoRandom(): number {
  const a = new Uint32Array(1);
  crypto.getRandomValues(a);
  return a[0] / 2 ** 32;
}

export function generateCallSign(rand: () => number = cryptoRandom): string {
  const word = CALL_SIGN_WORDS[Math.floor(rand() * CALL_SIGN_WORDS.length) % CALL_SIGN_WORDS.length];
  const nn = String(Math.floor(rand() * 100) % 100).padStart(2, '0');
  return `${word}-${nn}`;
}

/**
 * The relay's name cleaning (control, zero-width and bidi characters removed, whitespace collapsed,
 * 24 characters), so the call sign shown is the one the relay sends to others. '' when nothing is left.
 */
export function sanitizeCallSign(name: unknown): string {
  if (typeof name !== 'string') return '';
  return name
    .replace(/[\u0000-\u001f\u007f-\u009f]/g, ' ')
    .replace(/[​-‏‪-‮⁠-⁩﻿]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, CALL_SIGN_MAX)
    .trim();
}
