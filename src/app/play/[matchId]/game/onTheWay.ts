import type { EntityId, GameCommand, UnitTypeId } from '@/shared/types';

/** An order for a queue that was given and has not run yet: `n` more of a kind, or one less. */
export interface QueueOrder {
  type: 'BUILD_UNIT' | 'CANCEL_QUEUE_ITEM';
  producerId: EntityId;
  unitTypeId: UnitTypeId;
  n: number;
  tick: number;
  /** How many of the kind stood in that queue after the last step. */
  had: number;
}

/** An order runs a few ticks after the press. One that never ran (the line broke) is forgotten after this many. */
const FORGET_TICKS = 200;

/**
 * Training orders on their way to the simulation, so that a card counts a press at once. For the screen alone:
 * nothing here goes back into the simulation.
 */
export class OnTheWay {
  private orders: QueueOrder[] = [];

  add(order: QueueOrder): void {
    this.orders.push(order);
  }

  /** How many more (or fewer) of a kind there will be. */
  more(unitTypeId: UnitTypeId): number {
    return this.orders.reduce((sum, o) => sum + (o.unitTypeId !== unitTypeId ? 0 : o.type === 'BUILD_UNIT' ? o.n : -1), 0);
  }

  /** Cancels among them, which can take away only what already stands in a queue. */
  cancels(unitTypeId: UnitTypeId): number {
    return this.orders.filter((o) => o.type === 'CANCEL_QUEUE_ITEM' && o.unitTypeId === unitTypeId).length;
  }

  /** Places of a queue that orders on their way will take. */
  room(producerId: EntityId): number {
    return this.orders.reduce((sum, o) => sum + (o.producerId === producerId && o.type === 'BUILD_UNIT' ? o.n : 0), 0);
  }

  /** After a step: takes out the orders of `seatId` that ran in it and returns them. `had` counts a kind in a queue as it stands now. */
  settle(commands: readonly GameCommand[], seatId: string, tick: number, had: (producerId: EntityId, unitTypeId: UnitTypeId) => number): QueueOrder[] {
    if (!this.orders.length) return [];
    const ran: QueueOrder[] = [];
    for (const c of commands) {
      if (c.playerId !== seatId || (c.type !== 'BUILD_UNIT' && c.type !== 'CANCEL_QUEUE_ITEM')) continue;
      const i = this.orders.findIndex((o) => o.type === c.type && o.producerId === c.producerId && o.unitTypeId === c.unitTypeId);
      if (i >= 0) ran.push(...this.orders.splice(i, 1));
    }
    this.orders = this.orders.filter((o) => tick - o.tick <= FORGET_TICKS);
    for (const o of this.orders) o.had = had(o.producerId, o.unitTypeId);
    return ran;
  }
}
