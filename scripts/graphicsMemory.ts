/**
 * Adds up what a page keeps on the graphics card. countGraphicsMemory is sent to the page as source before anything
 * else runs there, so it may use nothing outside itself; window.__graphicsMemory then answers in megabytes.
 */
export interface GraphicsMemory {
  now(): number;
  peak(): number;
  /** The biggest entries, for the message of a failed check. */
  largest(n: number): string[];
}

declare global {
  interface Window {
    __graphicsMemory: GraphicsMemory;
  }
}

/** Every format in use must be listed: an unknown one is counted as four bytes a texel. */
export function countGraphicsMemory(): void {
  const gl = WebGL2RenderingContext;
  const BYTES: Record<number, number> = {
    [gl.R8]: 1, [gl.RG8]: 2, [gl.R16F]: 2, [gl.DEPTH_COMPONENT16]: 2, [gl.RGBA16F]: 8, [gl.RG32F]: 8, [gl.RGBA32F]: 16,
  };
  const live = new Map<object, { bytes: number; what: string }>();
  let [total, peak] = [0, 0];
  const keep = (key: object | null | undefined, bytes: number, what: string) => {
    if (!key) return;
    total += bytes - (live.get(key)?.bytes ?? 0);
    peak = Math.max(peak, total);
    if (bytes) live.set(key, { bytes, what });
    else live.delete(key);
  };
  const sized = (w: number, h: number, layers: number, format: number, mips = false) => w * h * layers * (BYTES[format] ?? 4) * (mips ? 4 / 3 : 1);
  const p = gl.prototype;
  /** `see` runs before the call itself. */
  const watch = (name: keyof WebGL2RenderingContext, see: (c: WebGL2RenderingContext, a: never[]) => void) => {
    const own = p[name] as (...a: unknown[]) => unknown;
    (p as unknown as Record<string, unknown>)[name] = function (this: WebGL2RenderingContext, ...a: unknown[]) {
      see(this, a as never[]);
      return own.apply(this, a);
    };
  };
  const texture = (c: WebGL2RenderingContext, target: number) =>
    c.getParameter(target === gl.TEXTURE_2D ? gl.TEXTURE_BINDING_2D : target === gl.TEXTURE_3D ? gl.TEXTURE_BINDING_3D : target === gl.TEXTURE_2D_ARRAY ? gl.TEXTURE_BINDING_2D_ARRAY : gl.TEXTURE_BINDING_CUBE_MAP) as object | null;
  watch('texStorage2D', (c, [t, levels, format, w, h]) => keep(texture(c, t), sized(w, h, t === gl.TEXTURE_CUBE_MAP ? 6 : 1, format, levels > 1), `texture ${w}x${h}`));
  watch('texStorage3D', (c, [t, levels, format, w, h, d]) => keep(texture(c, t), sized(w, h, d, format, levels > 1), `texture ${w}x${h}x${d}`));
  watch('texImage2D', (c, [t, level, format, w, h, ...rest]) => {
    if (level === 0 && rest.length >= 3) keep(texture(c, t), sized(w, h, t === gl.TEXTURE_2D ? 1 : 6, format), `texture ${w}x${h}`);
  });
  watch('renderbufferStorage', (c, [, format, w, h]) => keep(c.getParameter(gl.RENDERBUFFER_BINDING), sized(w, h, 1, format), `render buffer ${w}x${h}`));
  watch('renderbufferStorageMultisample', (c, [, samples, format, w, h]) => keep(c.getParameter(gl.RENDERBUFFER_BINDING), sized(w, h, Math.max(1, samples), format), `render buffer ${w}x${h}, ${samples} samples`));
  watch('bufferData', (c, [t, data]) => {
    const bound = c.getParameter(t === gl.ARRAY_BUFFER ? gl.ARRAY_BUFFER_BINDING : t === gl.ELEMENT_ARRAY_BUFFER ? gl.ELEMENT_ARRAY_BUFFER_BINDING : t === gl.UNIFORM_BUFFER ? gl.UNIFORM_BUFFER_BINDING : t === gl.PIXEL_PACK_BUFFER ? gl.PIXEL_PACK_BUFFER_BINDING : gl.COPY_WRITE_BUFFER_BINDING) as object | null;
    keep(bound, typeof data === 'number' ? data : ((data as ArrayBufferView | null)?.byteLength ?? 0), 'buffer');
  });
  for (const gone of ['deleteTexture', 'deleteRenderbuffer', 'deleteBuffer'] as const) watch(gone, (_, [x]) => keep(x, 0, ''));
  const mb = (n: number) => Math.round(n / 1e6);
  window.__graphicsMemory = {
    now: () => mb(total),
    peak: () => mb(peak),
    largest: (n) => [...live.values()].sort((a, b) => b.bytes - a.bytes).slice(0, n).map((o) => `${mb(o.bytes)} MB ${o.what}`),
  };
}
