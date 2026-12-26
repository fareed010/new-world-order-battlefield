/** The signs of the bases, ships and launchers of World Crisis, on the war map and on the flat battlefield. */

/** What a base is for, in one plain shape; `r` is half its size. */
export function siteGlyph(ctx: CanvasRenderingContext2D, typeId: string, x: number, y: number, r: number): void {
  const shape = (...p: number[]) => {
    ctx.beginPath();
    for (let i = 0; i < p.length; i += 2) ctx.lineTo(x + p[i] * r, y + p[i + 1] * r);
    ctx.closePath();
    ctx.fill();
  };
  switch (typeId) {
    case 'air_base':
    case 'forward_base':
      return shape(0, -1.1, 0.24, -0.25, 1.1, 0.35, 1.1, 0.6, 0.22, 0.4, 0.18, 0.75, 0.5, 1, -0.5, 1, -0.18, 0.75, -0.22, 0.4, -1.1, 0.6, -1.1, 0.35, -0.24, -0.25);
    case 'missile_garrison':
    case 'ballistic_launcher':
    case 'cruise_launcher':
    case 'drone_launcher':
      return shape(0, -1.15, 0.34, -0.5, 0.34, 0.5, 0.8, 1.05, -0.8, 1.05, -0.34, 0.5, -0.34, -0.5);
    case 'naval_base':
    case 'fleet_anchorage':
    case 'carrier':
    case 'destroyer':
    case 'submarine':
    case 'missile_boat':
    case 'hover_transport':
      shape(-1.1, 0.15, 1.1, 0.15, 0.65, 0.85, -0.7, 0.85);
      return shape(-0.45, 0, -0.45, -0.45, -0.1, -0.45, -0.1, -1, 0.12, -1, 0.12, -0.45, 0.45, -0.45, 0.45, 0);
    case 'command_centre':
      return shape(...Array.from({ length: 10 }, (_, i) => [Math.cos((i * Math.PI) / 5 - Math.PI / 2) * (i % 2 ? 0.48 : 1.15), Math.sin((i * Math.PI) / 5 - Math.PI / 2) * (i % 2 ? 0.48 : 1.15)]).flat());
    case 'oil_terminal':
      ctx.beginPath();
      ctx.moveTo(x, y - r * 1.15);
      ctx.bezierCurveTo(x + r * 0.35, y - r * 0.4, x + r * 0.8, y, x + r * 0.8, y + r * 0.35);
      ctx.arc(x, y + r * 0.35, r * 0.8, 0, Math.PI);
      ctx.bezierCurveTo(x - r * 0.8, y, x - r * 0.35, y - r * 0.4, x, y - r * 1.15);
      return ctx.fill();
    case 'army_base':
      shape(-1.1, 0.1, 1.1, 0.1, 0.85, 0.8, -0.85, 0.8);
      return shape(-0.55, 0, -0.45, -0.6, 0.3, -0.6, 0.35, -0.4, 1.15, -0.4, 1.15, -0.2, 0.4, -0.2, 0.4, 0);
    case 'early_radar':
      return shape(-0.9, -0.7, 0.9, -0.7, 0, 0.9);
    case 'sea_post':
      return shape(-0.5, -0.9, 0.8, -0.5, -0.3, -0.1, -0.3, 0.9, -0.5, 0.9);
    default:
      return shape(0, -0.8, 0.8, 0, 0, 0.8, -0.8, 0);
  }
}
