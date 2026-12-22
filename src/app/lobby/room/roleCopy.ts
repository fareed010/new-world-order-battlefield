import { ROLE_MILITARY, ROLE_MINING, ROLE_PREMIER, ROLE_PRESIDENT } from '@/shared/roles';

/**
 * What each role does, in plain words (the same for every nation). It must match who may do what:
 * COMMAND_ROLE_MASK (src/shared/roles.ts) and the unit / structure duties (src/config/roles.ts).
 */
export const ROLE_JOBS: Readonly<Record<number, { icon: string; job: string; also: string }>> = {
  [ROLE_PRESIDENT]: { icon: 'role_president', job: 'Fires support powers and the superweapon.', also: 'Also decides alliances, hands out roles and places the superweapon site.' },
  [ROLE_PREMIER]: { icon: 'role_premier', job: 'Builds, repairs and sells the base.', also: 'Does not train the army.' },
  [ROLE_MINING]: { icon: 'role_mining', job: 'Runs the harvesters and the income.', also: 'Also places refineries and naval yards, and trains engineers.' },
  [ROLE_MILITARY]: { icon: 'role_military', job: 'Trains and commands the army.', also: 'Tanks, infantry, aircraft and ships.' },
};
