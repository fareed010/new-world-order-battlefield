/** Draws the loading screen off the page's own thread, which is busy building the battlefield. */

import { fall, type FallJob } from './earthfall';

let end: Promise<() => void> | null = null;
const port = self as unknown as { onmessage: ((e: MessageEvent<FallJob | 'end'>) => void) | null; close(): void };
port.onmessage = async ({ data }) => {
  if (data !== 'end') return void (end = fall(data));
  try {
    (await end)?.();
  } finally {
    port.close();
  }
};
