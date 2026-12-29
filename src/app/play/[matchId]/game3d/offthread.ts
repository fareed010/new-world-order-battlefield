/** Loading work that must not hold up the page: done in a worker, or in pieces with a pause between them. */

const waiting: (() => void)[] = [];
let channel: MessageChannel | null = null;

/** Opened with the first pause: an open one keeps a check from ever ending. */
function open(): MessageChannel | null {
  if (channel || typeof MessageChannel === 'undefined') return channel;
  channel = new MessageChannel();
  channel.port1.onmessage = () => waiting.shift()?.();
  return channel;
}

/** Lets the page draw and answer input before the next piece of work. Not slowed down in a hidden tab, as timers are. */
export function breathe(): Promise<void> {
  return new Promise((resolve) => {
    const line = open();
    if (!line) return void setTimeout(resolve);
    waiting.push(resolve);
    line.port2.postMessage(0);
  });
}

/** Once the page draws its next picture; in a hidden tab, which draws none, a moment later. */
export function nextFrame(): Promise<void> {
  return new Promise((resolve) => {
    const go = () => {
      cancelAnimationFrame(frame);
      clearTimeout(late);
      resolve();
    };
    const frame = requestAnimationFrame(go);
    const late = setTimeout(go, 100);
  });
}

/** Runs pieces of work in turn, pausing whenever `sliceMs` have passed since the last pause. */
export async function inSlices<T>(items: Iterable<T>, work: (item: T) => void, sliceMs = 12): Promise<void> {
  let since = performance.now();
  for (const item of items) {
    work(item);
    if (performance.now() - since < sliceMs) continue;
    await breathe();
    since = performance.now();
  }
}

/** One job for a worker of its own, which ends with it, or when it is called off. */
export function inWorker<Job, Result>(start: () => Worker, job: Job, stop?: AbortSignal): Promise<Result> {
  return new Promise<Result>((resolve, reject) => {
    const worker = start();
    const done = (settle: () => void) => {
      worker.terminate();
      settle();
    };
    stop?.addEventListener('abort', () => done(() => reject(stop.reason)), { once: true });
    worker.onmessage = (e: MessageEvent<{ result: Result } | { error: unknown }>) => done(() => ('error' in e.data ? reject(e.data.error) : resolve(e.data.result)));
    worker.onerror = (e) => done(() => reject(new Error(e.message || 'the worker did not start')));
    worker.postMessage(job);
  });
}

/** The same, for work that has to be done: where workers are not to be had, `here` does it on the page. */
export function offThread<Job, Result>(start: () => Worker, job: Job, here: (job: Job) => Result | Promise<Result>, stop?: AbortSignal): Promise<Result> {
  return inWorker<Job, Result>(start, job, stop).catch((e) => {
    if (stop?.aborted) throw e;
    console.error('[world3d] loading on the page instead of in a worker:', e);
    return here(job);
  });
}

/** The worker's side of offThread(). Big arrays and pictures in the result are handed over, not copied. */
export function answer<Job, Result>(work: (job: Job) => Result | Promise<Result>): void {
  const port = self as unknown as { onmessage: ((e: MessageEvent<Job>) => void) | null; postMessage(data: unknown, hand?: Transferable[]): void };
  port.onmessage = async (e) => {
    try {
      const result = await work(e.data);
      port.postMessage({ result }, [...handed(result)]);
    } catch (error) {
      port.postMessage({ error });
    }
  };
}

function handed(value: unknown, found = new Set<Transferable>()): Set<Transferable> {
  if (typeof value !== 'object' || value === null) return found;
  if (ArrayBuffer.isView(value)) found.add(value.buffer as ArrayBuffer);
  else if (value instanceof ArrayBuffer || (typeof ImageBitmap !== 'undefined' && value instanceof ImageBitmap)) found.add(value);
  else for (const v of Object.values(value)) handed(v, found);
  return found;
}
