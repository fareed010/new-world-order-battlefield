/**
 * How far a battle is with loading, 0 to 1, for the bar that three screens draw one after the other: the menu, the picture over the
 * change of pages (earth/stage.ts) and the battle's own loading screen. It counts the steps every battle goes through and
 * never goes back. Framework-free.
 */
const STEPS = { pressed: 0.06, page: 0.18, code: 0.32, open: 1 } as const;
/** From the battle's code to its last part. */
const PARTS = [0.36, 0.96] as const;

let battle: string | null = null;
let share = 0;
const listeners = new Set<() => void>();

function rise(matchId: string, to: number): void {
  if (matchId === battle && to <= share) return;
  battle = matchId;
  share = to;
  for (const l of [...listeners]) l();
}

export const loadingShare = {
  get: () => share,
  /** The battle that is loading. */
  coming: () => (share < 1 ? battle : null),
  subscribe(fn: () => void): () => void {
    listeners.add(fn);
    return () => void listeners.delete(fn);
  },
  /** Another battle begins at its own first step. */
  reach: (matchId: string, step: keyof typeof STEPS) => rise(matchId, STEPS[step]),
  /** `done`: 0 to 1 of the battlefield's parts. */
  parts: (matchId: string, done: number) => rise(matchId, PARTS[0] + (PARTS[1] - PARTS[0]) * done),
  /** The same battle loads once more. */
  again(): void {
    battle = null;
  },
};
