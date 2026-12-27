/**
 * Web Audio without a sound card, for checks of the engine: it plays nothing and writes down which sources started and
 * stopped, and what every gain was last told to become. Time stands still unless a check moves it.
 */

type Listener = () => void;

export class FakeParam {
  constructor(public value = 0) {}
  setValueAtTime = (v: number) => void (this.value = v);
  setTargetAtTime = (v: number) => void (this.value = v);
  linearRampToValueAtTime = (v: number) => void (this.value = v);
  exponentialRampToValueAtTime = (v: number) => void (this.value = v);
  cancelScheduledValues = () => undefined;
}

export class FakeSource {
  buffer: { file: string; duration: number } | null = null;
  playbackRate = new FakeParam();
  frequency = new FakeParam();
  loop = false;
  type = '';
  from = -1;
  /** When it stops, or never. */
  until = Infinity;
  onended: Listener | null = null;
  start = (when = 0) => void (this.from = when);
  stop = (when = 0) => void (this.until = when);
  connect = <T>(to: T) => to;
  disconnect = () => undefined;
}

const node = () => {
  const params = new Map<string, unknown>();
  const fields: Record<string, unknown> = { connect: <T>(to: T) => to, disconnect: () => undefined, reduction: 0, frequencyBinCount: 0, fftSize: 0 };
  return new Proxy(fields, {
    get: (t, key: string) => {
      if (key in t) return t[key];
      if (key.startsWith('get')) return () => undefined;
      if (!params.has(key)) params.set(key, new FakeParam(key === 'gain' ? 1 : 0));
      return params.get(key);
    },
  });
};

/** Every source and every oscillator that was made, in order. */
export const sources: FakeSource[] = [];
export const oscillators: FakeSource[] = [];
const contexts: { currentTime: number }[] = [];
export const setTime = (s: number) => contexts.forEach((c) => (c.currentTime = s));

const plain = {
  state: 'running',
  sampleRate: 48_000,
  addEventListener: () => undefined,
  resume: () => Promise.resolve(),
  suspend: () => Promise.resolve(),
  createBufferSource: () => (sources.push(new FakeSource()), sources[sources.length - 1]),
  createOscillator: () => (oscillators.push(new FakeSource()), oscillators[oscillators.length - 1]),
  createBuffer: (channels: number, length: number, rate: number) => ({ file: 'made', duration: length / rate, numberOfChannels: channels, copyToChannel: () => undefined, getChannelData: () => new Float32Array(length) }),
  decodeAudioData: (bytes: { file: string }, done: (b: unknown) => void) => done({ file: bytes.file, duration: 10 }),
};

function FakeAudioContext() {
  const own: Record<string, unknown> = { ...plain, currentTime: 0, destination: node() };
  contexts.push(own as { currentTime: number });
  return new Proxy(own, { get: (t, key: string) => (key in t ? t[key] : key.startsWith('create') ? node : undefined) });
}

/** What the page's fetch gives: 'down' is a lost connection, a number the server's answer. */
export const net: { answer: 'ok' | 'down' | number; asked: string[] } = { answer: 'ok', asked: [] };
const windowListeners = new Map<string, Listener[]>();
export const emit = (event: string) => windowListeners.get(event)?.forEach((f) => f());

const listen = (event: string, f: Listener) => void windowListeners.set(event, [...(windowListeners.get(event) ?? []), f]);
Object.assign(globalThis, {
  window: Object.assign(globalThis, { addEventListener: listen, removeEventListener: () => undefined, AudioContext: FakeAudioContext }),
  document: { visibilityState: 'visible', hasFocus: () => true, addEventListener: () => undefined },
  localStorage: { getItem: () => null, setItem: () => undefined, removeItem: () => undefined },
  fetch: (url: string) => {
    net.asked.push(url);
    if (net.answer === 'down') return Promise.reject(new TypeError('Failed to fetch'));
    const status = net.answer === 'ok' ? 200 : net.answer;
    return Promise.resolve({ ok: status === 200, status, arrayBuffer: () => Promise.resolve({ file: url }) });
  },
});

/** Lets everything that waits for a fetch or a decode go on. */
export const settle = () => new Promise<void>((done) => setImmediate(() => setImmediate(done)));
