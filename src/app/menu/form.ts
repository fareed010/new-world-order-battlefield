/** Which machines get the live scene behind the menus and in what form, and how much of it each page wants. */

import type { GraphicsChoice } from '@/app/play/[matchId]/game/graphics';
import type { PanelId } from './boot';
import type { SceneForm } from './scene';

/** What a browser says of the machine it runs on. Safari and Firefox keep the memory to themselves. */
export interface Machine {
  /** Its main pointer is a finger. */
  touch: boolean;
  cores?: number;
  memoryGb?: number;
  saveData?: boolean;
  /** 'slow-2g', '2g', '3g' or '4g'. */
  network?: string;
  /** It could not keep the scene moving, or most of a battle, in the last week. */
  slow: boolean;
}

/** A phone that has a battle's graphics to spare for its front page. It still hands over to the still when it falls behind. */
const carriesLight = ({ cores = 0, memoryGb, network = '4g' }: Machine) => network === '4g' && (memoryGb === undefined ? cores >= 4 : memoryGb >= 4 && cores >= 8);

/**
 * The scene's form here; null = its still. On Auto a desktop battle is drawn on Medium, but the scene is one small picture, so there
 * it is live in full; a phone that can carry it has it in the light form.
 */
export function sceneForm(choice: GraphicsChoice, machine: Machine): SceneForm | null {
  if (machine.saveData) return null;
  if (choice !== 'auto') return choice === 'high' ? 'full' : null;
  if (machine.slow) return null;
  if (!machine.touch) return 'full';
  return carriesLight(machine) ? 'light' : null;
}

/** `live`: seen and moving. `beside`: a page stands before half of it. `covered`: something nearly hides it, so it holds still. `earth`: the Earth takes its place. */
export type SceneUse = 'live' | 'beside' | 'covered' | 'earth';

export function sceneUse(path: string, panel: PanelId | null): SceneUse {
  if (path === '/skirmish' || (path === '/' && (panel === 'battlefield' || panel === 'campaign'))) return 'earth';
  if (path === '/') return 'live';
  // A battle's own dead ends (/play/CODE), an invitation and the lobby want no more than a picture: the line is the room's.
  return path.startsWith('/play/') || path.startsWith('/join/') || path === '/lobby' ? 'covered' : 'beside';
}
