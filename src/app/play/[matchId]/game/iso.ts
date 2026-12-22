/**
 * Isometric projection helpers for the renderer (NOT part of the deterministic engine;
 * floating point is fine here because nothing flows back into the simulation except
 * integer tile coordinates produced by screenToTile).
 *
 * Spaces:
 * - Grid space: continuous tile coordinates (tx, ty). Tile (x, y) covers [x, x+1) x [y, y+1).
 *   Subtile positions convert with tx = subtiles / SUBTILES_PER_TILE.
 * - World space: isometric pixels at zoom 1. Grid corner (tx, ty) maps to
 *   wx = (tx - ty) * TILE_W / 2,  wy = (tx + ty) * TILE_H / 2.
 *   Tile (x, y) is the diamond with top vertex at corner (x, y).
 * - Screen space: CSS pixels inside the canvas. sx = (wx - cam.x) * zoom + viewW / 2.
 *   cam is the world point at the centre of the viewport.
 *
 * screenToGrid is the exact inverse of gridToScreen, so screenToTile(gridToScreen(x+.5, y+.5))
 * is always (x, y), and any point inside tile (x, y)'s diamond floors back to (x, y).
 *
 * With a `projection` on the camera (the 3D battlefield) the same functions answer for the picture that
 * is really on screen, and `Camera` stays the logical view: its x, y is the ground point in the middle of
 * the screen and its zoom sets the distance (commandPitch and commandDistance below).
 */

export const TILE_W = 64;
export const TILE_H = 32;
const HW = TILE_W / 2;
const HH = TILE_H / 2;

/** Screen px along each edge that HUD panels cover: the map is centred, clamped and framed in what is left. */
export interface Insets {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** How the 3D battlefield maps the ground to the screen (CSS px); null = that view cannot say. */
export interface GroundProjection {
  toScreen(tx: number, ty: number, up?: number): Point | null;
  toGrid(sx: number, sy: number): Point | null;
  /** Screen px that one tile, facing the camera, covers at this ground point. */
  pxPerTile(tx: number, ty: number): number;
  /** Bounding radius and height in tiles of a unit type's model; null = unknown. */
  unitSize(typeId: string): { radius: number; height: number } | null;
  /** Roof height in tiles of a structure type. */
  roofOf(typeId: string): number;
}

export interface Camera {
  /** World-space point at the viewport centre. */
  x: number;
  y: number;
  zoom: number;
  /** Viewport size in CSS pixels. */
  viewW: number;
  viewH: number;
  insets?: Readonly<Insets>;
  /** Set while the 3D battlefield is on screen. */
  projection?: GroundProjection;
}

/** Screen px per tile, facing the camera, at zoom 1 (a tile's diagonal is TILE_W px in the 2D view). */
export const PX_PER_TILE = TILE_W / Math.SQRT2;

const lerp = (a: number, b: number, t: number) => a + (b - a) * Math.max(0, Math.min(1, t));

/** How steeply the 3D command view looks down (radians) at a zoom: low and close, or high and flat. */
export function commandPitch(zoom: number): number {
  const steps = Math.log2(Math.max(zoom, 1e-3));
  const deg = steps >= 0 ? lerp(50, 38, steps) : steps > -1.5 ? lerp(50, 56, -steps / 1.5) : lerp(56, 89, (-steps - 1.5) / 2.2);
  return (deg * Math.PI) / 180;
}

/** Distance in tiles from the 3D command camera to the ground in mid-screen. */
export function commandDistance(cam: Pick<Camera, 'viewH' | 'zoom'>, fovY: number): number {
  return cam.viewH / (2 * Math.tan(fovY / 2) * PX_PER_TILE * cam.zoom);
}

/** Vertical stretch of the 3D command view against the 2D one, for moving the camera in screen px. */
export function stretchY(cam: Camera): number {
  return cam.projection ? 2 * Math.sin(commandPitch(cam.zoom)) : 1;
}

export interface Point {
  x: number;
  y: number;
}

/** The part of the view no HUD panel covers, in screen px. */
export function clearRect(cam: Camera): { x0: number; y0: number; x1: number; y1: number } {
  const i = cam.insets;
  if (!i) return { x0: 0, y0: 0, x1: cam.viewW, y1: cam.viewH };
  return { x0: i.left, y0: i.top, x1: Math.max(i.left + 1, cam.viewW - i.right), y1: Math.max(i.top + 1, cam.viewH - i.bottom) };
}

/** World-space vector from the camera centre to the middle of the clear part of the view. */
export function focusOffset(cam: Camera): Point {
  const r = clearRect(cam);
  // From orbit the whole Earth sits in mid-screen: no panel is worth moving it aside for.
  const k = cam.projection ? Math.max(0, Math.min(1, (cam.zoom - 0.12) / 0.2)) : 1;
  return { x: (((r.x0 + r.x1 - cam.viewW) / 2) / cam.zoom) * k, y: (((r.y0 + r.y1 - cam.viewH) / 2) / (cam.zoom * stretchY(cam))) * k };
}

export function gridToWorld(tx: number, ty: number): Point {
  return { x: (tx - ty) * HW, y: (tx + ty) * HH };
}

export function worldToGrid(wx: number, wy: number): Point {
  const a = wx / HW;
  const b = wy / HH;
  return { x: (a + b) / 2, y: (b - a) / 2 };
}

export function worldToScreen(cam: Camera, wx: number, wy: number): Point {
  return { x: (wx - cam.x) * cam.zoom + cam.viewW / 2, y: (wy - cam.y) * cam.zoom * stretchY(cam) + cam.viewH / 2 };
}

export function screenToWorld(cam: Camera, sx: number, sy: number): Point {
  return { x: (sx - cam.viewW / 2) / cam.zoom + cam.x, y: (sy - cam.viewH / 2) / (cam.zoom * stretchY(cam)) + cam.y };
}

/** Grid (continuous tile) coordinates -> screen pixels. */
export function gridToScreen(cam: Camera, tx: number, ty: number): Point {
  const p = cam.projection?.toScreen(tx, ty);
  if (p) return p;
  const w = gridToWorld(tx, ty);
  return worldToScreen(cam, w.x, w.y);
}

/** Screen pixels -> continuous grid coordinates (exact inverse of gridToScreen). */
export function screenToGrid(cam: Camera, sx: number, sy: number): Point {
  const p = cam.projection?.toGrid(sx, sy);
  if (p) return p;
  const w = screenToWorld(cam, sx, sy);
  return worldToGrid(w.x, w.y);
}

/** Screen pixels -> integer tile (may be outside the map; callers bounds-check). */
export function screenToTile(cam: Camera, sx: number, sy: number): Point {
  const g = screenToGrid(cam, sx, sy);
  return { x: Math.floor(g.x), y: Math.floor(g.y) };
}

/** World-space bounds of a width x height map diamond. */
export function mapWorldBounds(width: number, height: number): { minX: number; maxX: number; minY: number; maxY: number } {
  return { minX: -height * HW, maxX: width * HW, minY: 0, maxY: (width + height) * HH };
}

/**
 * Keep the middle of the clear view (the camera centre when no HUD insets are set) over the map diamond itself (not its bounding box, whose corners are
 * empty void): clamp in grid space, so the view can never drift into pure black off the map.
 * Playtest 9: centred on a corner tip the view was ~3/4 void (an arrow key held from mid-map got
 * there in under a second), so the centre keeps an inset of 30% of the half view height (world
 * px) from each edge; the corner tip itself stays on screen.
 */
export function clampCamera(cam: Camera, width: number, height: number): void {
  const off = focusOffset(cam);
  const r = clearRect(cam);
  const g = worldToGrid(cam.x + off.x, cam.y + off.y);
  const halfH = cam.viewH > 0 && cam.zoom > 0 ? (r.y1 - r.y0) / 2 / (cam.zoom * stretchY(cam)) : 0;
  const inset = Math.min(width / 2, height / 2, (0.3 * halfH) / HH);
  const gx = Math.min(width - inset, Math.max(inset, g.x));
  const gy = Math.min(height - inset, Math.max(inset, g.y));
  if (gx === g.x && gy === g.y) return;
  const w = gridToWorld(gx, gy);
  cam.x = w.x - off.x;
  cam.y = w.y - off.y;
}

/**
 * World y to put in the middle of the clear view when looking at a base at world y `baseY`: centred on it, but a base in the map's north or
 * south corner is moved off-centre (staying at least `keepPx` screen px inside the view) so the view
 * shows at most ~20% empty void beyond the map's tip instead of nearly half the screen.
 */
export function homeCameraY(baseY: number, cam: Camera, width: number, height: number, keepPx = 120): number {
  const r = clearRect(cam);
  const k = cam.zoom * stretchY(cam);
  const half = (r.y1 - r.y0) / 2 / k;
  const reach = Math.max(0, half - keepPx / k);
  const slack = 0.4 * half;
  const top = 0;
  const bottom = (width + height) * HH;
  let y = baseY;
  if (y - half < top - slack) y = Math.min(top - slack + half, baseY + reach);
  else if (y + half > bottom + slack) y = Math.max(bottom + slack - half, baseY - reach);
  return y;
}

/**
 * Canvas transform mapping grid space to device pixels, so ctx.fillRect(x, y, 1, 1)
 * draws tile (x, y)'s diamond. dpr = devicePixelRatio.
 */
export function gridTransform(cam: Camera, dpr: number): [number, number, number, number, number, number] {
  const s = cam.zoom * dpr;
  const ox = (cam.viewW / 2 - cam.x * cam.zoom) * dpr;
  const oy = (cam.viewH / 2 - cam.y * cam.zoom) * dpr;
  // x' = (tx - ty) * HW * s + ox ; y' = (tx + ty) * HH * s + oy
  return [HW * s, HH * s, -HW * s, HH * s, ox, oy];
}

/** Unit vector per engine facing (0 = east/+x, clockwise with y down) in grid space. */
export const FACING_DIRS: readonly Point[] = [
  { x: 1, y: 0 },
  { x: 1, y: 1 },
  { x: 0, y: 1 },
  { x: -1, y: 1 },
  { x: -1, y: 0 },
  { x: -1, y: -1 },
  { x: 0, y: -1 },
  { x: 1, y: -1 },
];

/** Screen-space angle (radians) of an engine facing after isometric projection. */
export function facingScreenAngle(facing: number): number {
  const d = FACING_DIRS[((facing % 8) + 8) % 8];
  return Math.atan2((d.x + d.y) * HH, (d.x - d.y) * HW);
}
