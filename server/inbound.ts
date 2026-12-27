/**
 * What a client sends, as it is: JSON of anybody. Only `type` is known to be a string. Every other field is `unknown` until it has
 * been looked at, so that the compiler refuses a field used on trust. (A number that was an object with a `toString` of its own
 * stopped the handler of PING once and the one of JOIN_ROOM later.)
 */
import type { ClientMessage } from '../src/shared/types';

type Unchecked<M> = M extends { type: infer T } ? { readonly type: T } & { readonly [K in Exclude<keyof M, 'type'>]?: unknown } : never;

export type Inbound = Unchecked<ClientMessage>;
export type InboundOf<T extends ClientMessage['type']> = Extract<Inbound, { type: T }>;

/** The message in a frame, or null when it is none. */
export function parseInbound(data: string): Inbound | null {
  let msg: unknown;
  try {
    msg = JSON.parse(data);
  } catch {
    return null;
  }
  return typeof msg === 'object' && msg !== null && 'type' in msg && typeof msg.type === 'string' ? (msg as Inbound) : null;
}

/** The fields of an object that is part of a message; none when it is no object. */
export const fieldsOf = <K extends string>(v: unknown): { readonly [P in K]?: unknown } => (typeof v === 'object' && v !== null ? (v as { [P in K]?: unknown }) : {});
export const textOf = (v: unknown): string => (typeof v === 'string' ? v : '');
export const isWhole = (v: unknown): v is number => Number.isInteger(v);
export const oneOf = <T>(list: readonly T[], v: unknown): v is T => (list as readonly unknown[]).includes(v);
