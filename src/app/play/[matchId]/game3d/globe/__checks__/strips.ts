/** A large picture goes to the graphics card in strips, one a frame: the 32 MB of the sharp Earth in one piece stop the flight up to it. */

import assert from 'node:assert/strict';
import { Texture, type Box2, type Vector2, type WebGLRenderer } from 'three';
import { upload } from '../assets';

/** Most of a picture that one frame may take: 2 MB. */
const MOST_PX = 2 ** 19;

let frame = 0;
Object.assign(globalThis, {
  requestAnimationFrame: (go: () => void) => setTimeout(() => (frame++, go()), 0),
  cancelAnimationFrame: (id: ReturnType<typeof setTimeout>) => clearTimeout(id),
});

async function send(width: number, height: number, over = () => false) {
  const picture = { width, height, closed: false };
  const t = new Texture(picture);
  t.needsUpdate = true;
  t.onUpdate = () => void (picture.closed = true);
  const pieces: { frame: number; px: number; from: number; to: number; at: number; mips: boolean }[] = [];
  const renderer = {
    // As three does it: the pixels only when they are ready, and then it tells.
    initTexture(got: Texture) {
      if (got.source.dataReady) pieces.push({ frame, px: width * height, from: 0, to: height, at: 0, mips: got.mipmapsAutoUpdate });
      got.onUpdate?.(got);
    },
    copyTextureToTexture(from: Texture, to: Texture, strip: Box2, at: Vector2) {
      assert.ok(!picture.closed, 'the picture is closed before its last strip');
      assert.equal(to, t);
      assert.notEqual(from, t);
      pieces.push({ frame, px: (strip.max.x - strip.min.x) * (strip.max.y - strip.min.y), from: strip.min.y, to: strip.max.y, at: at.y, mips: to.mipmapsAutoUpdate });
    },
  } as unknown as WebGLRenderer;
  await upload(renderer, t, over);
  return { pieces, picture };
}

async function main(): Promise<void> {
  for (const [w, h] of [[4096, 2048], [2048, 1024], [1024, 512], [3000, 1001]]) {
    const { pieces, picture } = await send(w, h);
    let row = 0;
    for (const p of pieces) {
      assert.ok(p.px <= MOST_PX, `${w} x ${h}: ${p.px} points in one frame`);
      assert.equal(p.from, row, `${w} x ${h}: a gap, or rows sent twice`);
      assert.equal(p.at, p.from, `${w} x ${h}: rows end up elsewhere`);
      row = p.to;
    }
    assert.equal(row, h, `${w} x ${h}: rows are missing`);
    assert.equal(new Set(pieces.map((p) => p.frame)).size, pieces.length, `${w} x ${h}: two pieces in one frame`);
    assert.deepEqual(pieces.map((p) => p.mips), pieces.map((_, i) => i === pieces.length - 1), `${w} x ${h}: its smaller copies are made once, from the whole picture`);
    assert.ok(picture.closed, `${w} x ${h}: the unpacked picture stays in memory`);
  }
  const left = frame;
  const { pieces, picture } = await send(4096, 2048, () => frame > left + 3);
  assert.equal(pieces.length, 3, 'a player who leaves pays for no more');
  assert.ok(picture.closed, 'and the picture is let go of');
  console.log('strips: ok');
  // A pause leaves its line open (breathe).
  process.exit(0);
}

void main().catch((e) => {
  console.error(e);
  process.exit(1);
});
