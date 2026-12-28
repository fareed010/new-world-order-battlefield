/**
 * When a commander who has never ridden is asked to. Three times a battle at most, each for a short while and at a quiet moment;
 * after that the view buttons say it. A fight ends the offer that is up.
 */
import { TICK_RATE_HZ } from '@/shared/types';

export const RIDE_OFFERS = 3;
export const RIDE_OFFER_S = 20;
/** The first whole tank is worth a word this soon after the last offer; the same again only much later. */
const TANK_AFTER_S = 40;
const AGAIN_AFTER_S = 180;

export class RideOffer {
  private made = 0;
  private endTick = -Infinity;
  private tankOffered = false;

  /** Nothing is up at this tick, and nothing more will be. */
  over(tick: number): boolean {
    return this.made >= RIDE_OFFERS && tick >= this.endTick;
  }

  /** Whether it is up at this tick; asked again at the same tick, the answer is the same. `tank`: what is offered is a whole tank. */
  up(tick: number, tank: boolean, quiet: boolean): boolean {
    if (tick < this.endTick) {
      if (!quiet) this.endTick = tick;
      else this.tankOffered ||= tank;
      return quiet;
    }
    if (!quiet || this.made >= RIDE_OFFERS) return false;
    const wait = tank && !this.tankOffered ? TANK_AFTER_S : AGAIN_AFTER_S;
    if (this.made > 0 && tick - this.endTick < wait * TICK_RATE_HZ) return false;
    this.made++;
    this.tankOffered ||= tank;
    this.endTick = tick + RIDE_OFFER_S * TICK_RATE_HZ;
    return true;
  }
}
