/** Requests from one chair to another (ASK_CHAIR). A person sees them as cards; a bot acts on them (src/engine/ai/cabinet). */
import { ASK_CHAIRS, ASK_IDS, MONEY_ASK_TICKS, REQUEST_TICKS, SERVICE_CHAIRS, chairIndex, type AskId } from '@/config/theatre';
import type { AskChairCommand, TilePos } from '@/shared/types';
import type { SeatState } from '../types';
import type { ChairRequest, TheatreState } from './state';

/** Why this request is refused, or null. The same rules for the screen and for the command. */
export function askRefusal(s: TheatreState, seat: SeatState, cmd: Pick<AskChairCommand, 'chair' | 'ask'>, tick: number): string | null {
  const ask = (ASK_IDS as readonly unknown[]).includes(cmd.ask) ? (cmd.ask as AskId) : null;
  if (!ask || chairIndex(cmd.chair) < 0 || (ASK_CHAIRS[ask] & cmd.chair) === 0) return 'This chair cannot do that';
  if (ask !== 'money') return null;
  const own = spendingChair(seat.roles);
  if (own === 0) return 'Your chairs have no purse';
  const last = s.sides[seat.nationIndex].moneyAskAt[chairIndex(own)];
  return last >= 0 && tick - last < MONEY_ASK_TICKS ? 'You had money from the treasury a moment ago' : null;
}

/** The first chair of these with a purse, or 0. */
export function spendingChair(roles: number): number {
  return SERVICE_CHAIRS.find((c) => (roles & c) !== 0) ?? 0;
}

/** The newest request to a chair replaces the one before. */
export function addRequest(s: TheatreState, seat: SeatState, fromSeat: number, cmd: AskChairCommand, target: TilePos, tick: number): ChairRequest {
  const request: ChairRequest = {
    id: s.nextId++,
    side: seat.nationIndex,
    chair: cmd.chair,
    ask: cmd.ask,
    target: { x: target.x, y: target.y },
    fromSeat,
    forChair: cmd.ask === 'money' ? spendingChair(seat.roles) : 0,
    tick,
  };
  s.requests = [...s.requests.filter((r) => r.side !== request.side || r.chair !== request.chair), request];
  return request;
}

export function dropOldRequests(s: TheatreState, tick: number): void {
  if (s.requests.some((r) => tick - r.tick >= REQUEST_TICKS)) s.requests = s.requests.filter((r) => tick - r.tick < REQUEST_TICKS);
}
