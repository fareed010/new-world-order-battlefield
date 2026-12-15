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
