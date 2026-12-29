/**
 * Player-facing names of the AI difficulty levels (polish loop 28). The ids stay 'easy' < 'medium' <
 * 'normal' < 'hard'; the labels rank on their own ("Medium" read as harder than "Normal"). They are
 * kept apart from the unit veterancy ranks (Rookie / Veteran / Elite). Display only: not hashed.
 */
import type { AIDifficultyId } from '@/shared/types';

export const AI_DIFFICULTY_LABEL: Readonly<Record<AIDifficultyId, string>> = {
  easy: 'Recruit',
  medium: 'Regular',
  normal: 'Seasoned',
  hard: 'Ruthless',
};

/** The label of a difficulty id; unknown values pass through capitalised. */
export function aiDifficultyLabel(id: string): string {
  if (Object.prototype.hasOwnProperty.call(AI_DIFFICULTY_LABEL, id)) return AI_DIFFICULTY_LABEL[id as AIDifficultyId];
  return id ? id[0].toUpperCase() + id.slice(1) : '';
}

/** The distinct labels of a roster's levels, in roster order: 'Seasoned', 'Recruit/Ruthless' (polish loop 62). */
export function difficultyLevels(ids: readonly string[]): string {
  return [...new Set(ids.map(aiDifficultyLabel))].join('/');
}

/**
 * One line of help per level for the skirmish setup, when the AI is an enemy. The minute figures are
 * checked against AI_DIFFICULTIES (aiRules.ts checkDifficultyHintsMatchProfiles): polish loop 58 found
 * Ruthless still promising the 2½-minute rush that loop 57 retuned away.
 */
export const AI_DIFFICULTY_HINT: Readonly<Record<AIDifficultyId, string>> = {
  easy: 'Two raiders at about 3 minutes. Slow decisions, a small probe of infantry and light vehicles after about 4½ minutes, then small waves (tanks only from about 7 minutes) and one big attack at about 9 minutes. No support powers.',
  medium: 'A gentle level: whoever follows Field orders usually wins. Two raiders at about 3 minutes, first attack around 4½ minutes, then waves every 2 minutes that grow slowly, with a few artillery pieces from about 7 minutes, no support powers. With partners, waves take turns between you and them.',
  normal: 'A real step up from Regular. Three raiders at about 3 minutes, first attack around 4 minutes, then bigger waves every 2½ minutes, uses support powers, superweapon strikes from about 12 minutes.',
  hard: 'Four raiders at about 3 minutes, first attack around 4 minutes, much bigger waves every 2½ minutes, quicker decisions, more harvesters, spends its bank on its best units, uses powers and superweapon.',
};

/** The level's help for an AI that starts on the player's side (playtest 5: a partner ally read as an attacker). */
export const AI_ALLY_HINT: Readonly<Record<AIDifficultyId, string>> = {
  easy: 'Your ally: builds slowly, keeps a small army, no support powers. Defends allied bases near its own and joins your attacks: you lead the push.',
  medium: 'Your ally: steady build, sends waves at your enemies every 2 minutes, no support powers.',
  normal: 'Your ally: sends growing waves at your enemies from about 4 minutes, uses support powers, superweapon strikes from about 12 minutes.',
  hard: 'Your ally: attacks your enemies from about 4 minutes with big waves, more harvesters, uses powers and superweapon.',
};

/** The same in a few words, for a row of the menus. */
export const AI_DIFFICULTY_BRIEF: Readonly<Record<AIDifficultyId, string>> = {
  easy: 'Slow to act, with small attacks',
  medium: 'A gentle rival: Field orders usually beat it',
  normal: 'A real step up: big waves and a superweapon',
  hard: 'Early raids, big armies, no mercy',
};
export const AI_ALLY_BRIEF: Readonly<Record<AIDifficultyId, string>> = {
  easy: 'Holds its base and follows your attacks',
  medium: 'Sends steady waves at your enemies',
  normal: 'Growing waves, powers and a superweapon',
  hard: 'Attacks early, with everything it has',
};
