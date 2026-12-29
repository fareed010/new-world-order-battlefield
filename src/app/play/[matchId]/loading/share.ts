/**
 * How far a battle is with loading, 0 to 1, for the bar that three screens draw one after the other: the menu, the picture over the
 * change of pages (earth/stage.ts) and the battle's own loading screen. It counts the steps every battle goes through and, as far as
 * there is something to bring over the line, what has come of it. It never goes back. Framework-free.
 */
import { battleLoads, filesHere, groundStands, watchFiles, weigh } from './haul';

const STEPS = { pressed: 0.06, page: 0.18, code: 0.32, open: 1 } as const;
/** From the battle's code to its last part. */
const PARTS = [0.36, 0.96] as const;
/** So much on the line takes about as long as the steps themselves. */
const EVEN_BYTES = 2_000_000;
/** The last of the bar is for the battle itself. */
const MOST_BY_LINE = 0.96;

interface Haul {
  readonly loads: NonNullable<ReturnType<typeof battleLoads>>;
  /** Bytes there were at the press. */
  readonly before: number;
  /** How much of the bar the line decides. */
  readonly part: number;
}

let battle: string | null = null;
let since = 0;
let step = 0;
let share = 0;
let haul: Haul | null = null;
const listeners = new Set<() => void>();

/** Bytes since the press, and all that this battle needs; null when that is not known. */
function brought(): { came: number; total: number } | null {
  if (!haul) return null;
  const { here, left } = weigh(haul.loads, filesHere);
  const came = Math.max(0, here - haul.before);
  return { came, total: came + left };
}

function rise(): void {
  const line = brought();
  const part = haul && line && step < 1 ? haul.part : 0;
  const to = (1 - part) * step + part * MOST_BY_LINE * (line && line.total > 0 ? line.came / line.total : 1);
  if (to <= share) return;
  share = to;
  for (const l of [...listeners]) l();
}

/** Another battle begins at its own first step. */
function reach(matchId: string, to: number, mapId?: string): void {
  if (matchId !== battle) {
    battle = matchId;
    since = performance.now();
    step = share = 0;
    haul = null;
  }
  if (mapId && !haul) {
    const loads = battleLoads(mapId);
    if (loads) {
      const { here, left } = weigh(loads, filesHere);
      haul = { loads, before: here, part: left / (left + EVEN_BYTES) };
    }
  }
  step = Math.max(step, to);
  rise();
}

watchFiles(() => share < 1 && battle !== null && rise());

export const loadingShare = {
  get: () => share,
  /** The battle that is loading. */
  coming: () => (share < 1 ? battle : null),
  subscribe(fn: () => void): () => void {
    listeners.add(fn);
    return () => void listeners.delete(fn);
  },
  /** `mapId`, as soon as it is known: what the battle needs is counted from then on. */
  reach: (matchId: string, at: keyof typeof STEPS, mapId?: string) => reach(matchId, STEPS[at], mapId),
  /** `done`: 0 to 1 of the battlefield's parts. */
  parts(matchId: string, done: number): void {
    // The ground is the first of them.
    if (matchId === battle && done > 0 && haul) groundStands(haul.loads);
    reach(matchId, PARTS[0] + (PARTS[1] - PARTS[0]) * done);
  },
  brought,
  /** How long the player has waited. */
  waitedMs: () => (battle === null || share >= 1 ? 0 : performance.now() - since),
  /** The same battle loads once more. */
  again(): void {
    battle = null;
  },
};
