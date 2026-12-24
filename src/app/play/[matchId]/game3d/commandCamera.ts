/**
 * The logical 2D camera read as a 3D one: how far away and how steep the command view is at a zoom, and
 * the ground point under it. Shared by the 2D maths (game/iso.ts), the camera module and BattleView.
 */

export const TILE_W = 64;
export const TILE_H = 32;

/** Screen px per tile, facing the camera, at zoom 1 (a tile's diagonal is TILE_W px in the 2D view). */
export const PX_PER_TILE = TILE_W / Math.SQRT2;

const lerp = (a: number, b: number, t: number) => a + (b - a) * Math.max(0, Math.min(1, t));

/** How steeply the 3D command view looks down (radians) at a zoom: low and close, or high and flat. */
export function commandPitch(zoom: number): number {
  const steps = Math.log2(Math.max(zoom, 1e-3));
  const deg = steps >= 0 ? lerp(50, 40, steps) : steps > -1.5 ? lerp(50, 56, -steps / 1.5) : lerp(56, 89, (-steps - 1.5) / 2.2);
  return (deg * Math.PI) / 180;
}

/** Distance in tiles from the 3D command camera to the ground in mid-screen. */
export function commandDistance(cam: { readonly viewH: number; readonly zoom: number }, fovY: number): number {
  return cam.viewH / (2 * Math.tan(fovY / 2) * PX_PER_TILE * cam.zoom);
}

/** World-space isometric pixels to grid (tile) coordinates. */
export function worldToGrid(wx: number, wy: number): { x: number; y: number } {
  const a = wx / (TILE_W / 2);
  const b = wy / (TILE_H / 2);
  return { x: (a + b) / 2, y: (b - a) / 2 };
}
