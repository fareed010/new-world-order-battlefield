/**
 * The ground and the leaves at half their size, for phones and low quality: public/terrain/<name>-half.webp from
 * <name>.webp. Which files there are, and who gets them, is said once, in game3d/terrain/shading.ts.
 *
 *   npx tsx scripts/buildLightLand.ts
 */
import { stat } from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import { landPictures } from '../src/app/play/[matchId]/game3d/terrain/shading';

const PUBLIC = path.resolve(__dirname, '../public');
const QUALITY = 80;

/** Colour and alpha apart: the colour that runs on under the clear parts of a leaf keeps its edge from going dark in the distance. */
async function halve(from: string, to: string): Promise<void> {
  const { width, height, hasAlpha } = await sharp(from).metadata();
  const size = { width: width / 2, height: height / 2, kernel: 'lanczos3' } as const;
  const color = sharp(from).removeAlpha().resize(size);
  const picture = hasAlpha ? sharp(await color.png().toBuffer()).joinChannel(await sharp(from).extractChannel('alpha').resize(size).png().toBuffer()) : color;
  await picture.webp({ quality: QUALITY, alphaQuality: 90, exact: true, effort: 6 }).toFile(to);
}

async function main() {
  const whole = landPictures('full');
  const half = landPictures('half');
  let [before, after] = [0, 0];
  for (const [i, url] of whole.entries()) {
    const [from, to] = [path.join(PUBLIC, url), path.join(PUBLIC, half[i])];
    await halve(from, to);
    const [a, b] = [(await stat(from)).size, (await stat(to)).size];
    before += a;
    after += b;
    console.log(`${half[i]}  ${Math.round(a / 1024)} -> ${Math.round(b / 1024)} KB`);
  }
  console.log(`all  ${Math.round(before / 1024)} -> ${Math.round(after / 1024)} KB`);
}
void main();
