/**
 * The slice of a `ws` WebSocket the relay uses. A real `ws` socket satisfies it structurally;
 * server/__checks__/relay.ts implements it with in-process fakes.
 */
export interface RelaySocket {
  readonly readyState: number;
  send(data: string): void;
  ping(): void;
  terminate(): void;
}

/** `WebSocket.OPEN` (the readyState value is fixed by the WebSocket spec). */
export const SOCKET_OPEN = 1;
