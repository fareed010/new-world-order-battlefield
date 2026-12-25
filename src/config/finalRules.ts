/**
 * The final rules (globe loop 113, SIM_VERSION 96; MatchConfig.finalRules): time to learn for whoever takes the controls,
 * a quick road back to the fight, and AI nations that finish what they have won. Pure integer data; percentages: 100 =
 * unchanged. Every nation and every player has all of it. `npm run fights` and `npm run balance` show what a change does.
 */

export const FINAL_RULES = {
  /**
   * Gunners on their own orders need time to find the range of a unit somebody drives: their hits do startPct of their damage
   * at first, and all of it after fullTicks under fire (a hit in the last underFireTicks). Standing still counts standingStep
   * times. Out of contact for quietTicks, it is lost again. Defences know the ground in front of them, and people aim for
   * themselves: neither needs any time.
   */
  ranging: { startPct: 15, fullTicks: 900, standingStep: 3, underFireTicks: 40, quietTicks: 160 },
  /** A driven unit on land or water with no enemy in sight within clearTiles, not hit and not firing for quietTicks, goes this fast. */
  road: { speedPct: 170, quietTicks: 100, clearTiles: 13, everyTicks: 5 },
  /**
   * A long war ends: from fromTick on every weapon does more damage to buildings, stepPct more each stepTicks, at most mostPct
   * more. It helps whoever wins a fight, also the side that was behind.
   */
  longWar: { fromTick: 20 * 60 * 14, stepTicks: 20 * 60, stepPct: 15, mostPct: 150 },
} as const;

/** What a weapon does to a building at `tick`, percent. */
export function siegePct(tick: number): number {
  const { fromTick, stepTicks, stepPct, mostPct } = FINAL_RULES.longWar;
  return tick < fromTick ? 100 : 100 + Math.min(mostPct, stepPct * (1 + Math.floor((tick - fromTick) / stepTicks)));
}
