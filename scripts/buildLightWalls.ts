/**
 * The surfaces of all buildings at half their size, for phones: game3d/structures/textures/*-half.* from the pictures beside
 * them. The colours are WebP; the other holds slopes and roughness in its three channels, which WebP would blur into each other.
 *
 *   npx tsx scripts/buildLightWalls.ts
 */
import { stat } from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';

const DIR = path.resolve(__dirname, '../src/app/play/[matchId]/game3d/structures/textures');

async function main() {
  const half = async (file: string) => {
    const { width, height } = await sharp(path.join(DIR, file)).metadata();
    return sharp(path.join(DIR, file)).resize(width / 2, height / 2, { kernel: 'lanczos3' });
  };
  await (await half('color.webp')).webp({ quality: 80, effort: 6 }).toFile(path.join(DIR, 'color-half.webp'));
  await (await half('surface.jpg')).jpeg({ quality: 78, chromaSubsampling: '4:4:4', mozjpeg: true }).toFile(path.join(DIR, 'surface-half.jpg'));
  for (const file of ['color.webp', 'color-half.webp', 'surface.jpg', 'surface-half.jpg']) console.log(file, Math.round((await stat(path.join(DIR, file))).size / 1024), 'KB');
}
void main();
