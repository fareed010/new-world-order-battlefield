/**
 * The first enemy drone a player meets, on this device: one Field order that says what stops it, in the names of his own nation
 * (MatchConfig.drones). Told once, and never again. Pure words, and a watch on what his nation sees.
 */

import { AIR_GUARD } from '@/config/arsenal';
import type { CountryTechTree } from '@/config/countries';
import type { Simulation } from '@/engine';
import { isObject, localStore } from '@/lib/localStore';
import type { PlayerId } from '@/shared/types';
import { withArticle } from './hudText';
import { seenEntities } from './known';

/** It stands for so long once it is read. */
const STANDS_MS = 25_000;
const LOOK_MS = 500;

const learned = localStore<{ drones?: true }>('rts.droneLesson', () => ({}), (raw) => (isObject(raw) && (raw.drones === undefined || raw.drones === true) ? (raw as { drones?: true }) : null));

export interface DroneOrder {
  text: string;
  why: string;
  /** What he can train against them. */
  unitId: string;
}

/** `cable`: this one flies on a thread, which nothing jams. */
export function droneOrder({ units, structures }: Pick<CountryTechTree, 'units' | 'structures'>, cable: boolean): DroneOrder | null {
  const guard = units[AIR_GUARD.id];
  if (!guard?.droneGun) return null;
  const jams = !cable && guard.jamsTiles !== undefined;
  return {
    text: `Drones: keep ${withArticle(guard.name)} and riflemen beside your tanks`,
    why: [
      `${withArticle(guard.name).replace(/^a/, 'A')} shoots them down${jams ? ' and jams them close by' : ''}.`,
      cable ? 'This one flies on a thread: nothing jams it, only guns stop it.' : structures.radar?.jamsTiles ? 'A Radar with power jams them around it.' : '',
      'Riflemen and tanks shoot at them too: the more of them, the better.',
    ].filter(Boolean).join(' '),
    unitId: guard.id,
  };
}

/** A store for useSyncExternalStore: the order while it is to be shown. */
export class DroneLesson {
  private order: DroneOrder | null = null;
  private readAt: number | null = null;
  private over = learned.get().drones === true;

  constructor(
    private readonly sim: Simulation,
    private readonly nationId: PlayerId,
  ) {}

  readonly now = (): DroneOrder | null => this.order;

  readonly subscribe = (changed: () => void): (() => void) => {
    if (this.over || !this.sim.config.drones) return () => {};
    const timer = setInterval(() => {
      if (this.look(performance.now())) changed();
    }, LOOK_MS);
    return () => clearInterval(timer);
  };

  /** True when the order has come or gone. */
  look(nowMs: number): boolean {
    if (this.over) return false;
    if (this.order) {
      if (this.readAt === null || nowMs - this.readAt < STANDS_MS) return false;
      this.order = null;
      this.over = true;
      return true;
    }
    const { sim, nationId } = this;
    const drone = seenEntities(sim, sim.getVisibility(nationId), nationId).find((e) => e.flight && !e.flight.end && !sim.isAllied(e.ownerId, nationId) && e.ownerId !== nationId);
    if (!drone) return false;
    this.order = droneOrder(sim.getPlayer(nationId).techTree, sim.getUnitDef(drone)?.flight?.linkTicks === null);
    this.over = !this.order;
    return !!this.order;
  }

  /** It has been on the screen: this was the one time. */
  readonly read = (): void => {
    this.readAt ??= performance.now();
    learned.set({ drones: true });
  };
}
