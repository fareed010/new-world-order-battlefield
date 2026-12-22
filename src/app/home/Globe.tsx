'use client';

import { useEffect, useRef } from 'react';
import { COUNTRY_IDS, getCountry, isPlayableCountryId } from '@/config/countries';
import { COUNTRY_FACTS, MAP_GLOBE_LOCATIONS } from '@/config/countryFacts';
import { theatreName } from './feedFormat';
import type { CountryId, FeedBattle } from '@/shared/types';
import { nationAccent } from '@/app/theme/nations';
import { angleDelta, pickNation, type Disc, type PickNation } from './globePick';
import { clipRing, limbSweep, type ClippedRing } from './globeClip';

type Ring = Array<[number, number]>;
interface GlobeData {
  land: Ring[];
  lakes?: Ring[];
  borders: Ring[];
  countries: Record<string, Ring[]>;
}

const D = Math.PI / 180;
/** Redraw cap (~30 fps): slow turns gain nothing from 60-120 fps redraws. */
const MIN_FRAME_MS = 33;

const NATIONS = COUNTRY_IDS.map((id) => ({
  id,
  iso3: COUNTRY_FACTS[id].iso3,
  name: getCountry(id).name,
  color: nationAccent(id),
  capital: COUNTRY_FACTS[id].capitalLonLat,
  /** The playable superpowers get a diamond capital pin; partner countries a small dot. */
  superpower: isPlayableCountryId(id),
  /** Where the globe turns when the nation is selected: the middle of its land. */
  centre: MAP_GLOBE_LOCATIONS[COUNTRY_FACTS[id].iso3.toLowerCase()] ?? COUNTRY_FACTS[id].capitalLonLat,
}));
/** How fast the globe turns toward the selected nation (fraction of the gap closed per second). */
const TURN_RATE = 3.2;
/** Once there it keeps swaying this many degrees either way, so it never looks frozen. */
const SWAY_DEG = 5;
/** Backing-store pixel ratio cap. */
const MAX_DPR = 2;
/** A press that moves less than this is a click on a nation, not a drag. */
const CLICK_SLOP_PX = 6;
/** The globe's radius as a share of the canvas (the rest is atmosphere). */
const RADIUS = 0.46;
const discOf = (size: number): Disc => ({ cx: size / 2, cy: size / 2, r: size * RADIUS });

/**
 * Geography and the view, kept for the page's life (polish loop 39): the hidden Home route's effects
 * re-run on every return, which refetched and reparsed the 123 KB globe.json (a frame with no land)
 * and snapped the spin back to its start.
 */
let geoPromise: Promise<GlobeData> | null = null;
let geoData: GlobeData | null = null;
function loadGeo(): Promise<GlobeData> {
  geoPromise ??= fetch('/geo/globe.json')
    .then((r) => {
      if (!r.ok) throw new Error(`globe.json ${r.status}`);
      return r.json() as Promise<GlobeData>;
    })
    .then((g) => (geoData = g))
    .catch((err: unknown) => {
      geoPromise = null; // the next mount retries
      throw err;
    });
  return geoPromise;
}
/** The globe's rotation [lon, lat] in degrees (one Globe at a time: GlobePicker on Home). */
const ROT = [-20, -22];

/**
 * The nation picker's globe: click a playable nation (its land, or its capital pin when it is small) to
 * select it, drag to turn. It turns to the selected nation and stays there. The canvas is a pointer
 * shortcut only: NationRow is the same choice for keyboards and screen readers.
 */
export function Globe({
  battles,
  selected,
  onSelect,
  reduceMotion = false,
}: {
  battles: readonly FeedBattle[];
  selected: string;
  onSelect: (id: CountryId) => void;
  reduceMotion?: boolean;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  // The animation loop reads the latest props without restarting.
  const live = useRef({ battles, selected, onSelect, reduceMotion });
  useEffect(() => {
    live.current = { battles, selected, onSelect, reduceMotion };
  }, [battles, selected, onSelect, reduceMotion]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let geo: GlobeData | null = geoData;
    /** Capital pins until the land arrives, so a drawn pin can always be clicked. */
    let picks: PickNation[] = NATIONS.filter((n) => n.superpower).map((n) => ({ id: n.id, capital: n.capital, rings: [] }));
    let cancelled = false;
    const takeGeo = (g: GlobeData) => {
      geo = g;
      picks = NATIONS.filter((n) => n.superpower).map((n) => ({ id: n.id, capital: n.capital, rings: g.countries[n.iso3] ?? [] }));
    };
    if (geo) takeGeo(geo);
    else
      loadGeo()
        .then((g) => {
          if (!cancelled) takeGeo(g);
        })
        .catch(() => {});

    const rot = ROT;
    let drag: { x: number; y: number; lon: number; lat: number; moved: boolean; id: number; wasParked: boolean } | null = null;
    let hover: string | null = null;
    /** The selection the globe last turned to; a drag parks it where the player left it until the next pick. */
    let turnedTo: string | null = null;
    let parked = false;
    let last = performance.now();
    let lastDraw = -Infinity;
    let raf = 0;
    let onScreen = true;
    /** Reduced motion (polish loop 36): what the last still frame showed; redraw only when it changes. */
    let stillKey = '';
    let stillGeo: GlobeData | null = null;
    let stillBattles: readonly FeedBattle[] | null = null;

    const under = (e: PointerEvent): string | null => {
      const box = canvas.getBoundingClientRect();
      return pickNation(e.clientX - box.left, e.clientY - box.top, rot, discOf(box.width), picks, e.pointerType === 'touch' ? 26 : 16);
    };
    const setHover = (id: string | null) => {
      hover = id;
      canvas.style.cursor = id ? 'pointer' : '';
    };
    const onDown = (e: PointerEvent) => {
      if (e.button !== 0 || !e.isPrimary) return;
      drag = { x: e.clientX, y: e.clientY, lon: rot[0], lat: rot[1], moved: false, id: e.pointerId, wasParked: parked };
      canvas.setPointerCapture(e.pointerId);
    };
    const onMove = (e: PointerEvent) => {
      if (!drag) {
        if (e.pointerType === 'mouse') setHover(under(e));
        return;
      }
      if (e.pointerId !== drag.id) return;
      if (!drag.moved && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < CLICK_SLOP_PX) return;
      drag.moved = true;
      parked = true;
      setHover(null);
      rot[0] = drag.lon + (e.clientX - drag.x) * 0.35;
      // Touch: horizontal spin only (vertical swipes scroll the page via touch-action: pan-y).
      if (e.pointerType !== 'touch') rot[1] = Math.max(-60, Math.min(60, drag.lat - (e.clientY - drag.y) * 0.35));
    };
    const onUp = (e: PointerEvent) => {
      if (drag && e.pointerId !== drag.id) return;
      const click = drag !== null && !drag.moved;
      drag = null;
      if (!click) return;
      const id = under(e);
      if (!id) return;
      parked = false;
      live.current.onSelect(id as CountryId);
    };
    const onCancel = (e: PointerEvent) => {
      if (!drag || e.pointerId !== drag.id) return;
      // The browser took the swipe to scroll the page: it was never a turn of the globe.
      if (drag.moved) {
        parked = drag.wasParked;
        rot[0] = drag.lon;
        rot[1] = drag.lat;
      }
      drag = null;
    };
    const onLeave = () => setHover(null);
    canvas.addEventListener('pointerdown', onDown);
    canvas.addEventListener('pointermove', onMove);
    canvas.addEventListener('pointerup', onUp);
    canvas.addEventListener('pointercancel', onCancel);
    canvas.addEventListener('pointerleave', onLeave);

    const frame = (now: number) => {
      raf = 0;
      if (!onScreen) return;
      raf = requestAnimationFrame(frame);
      if (now - lastDraw < MIN_FRAME_MS) return;
      lastDraw = now;
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const { battles: fights, selected: id, reduceMotion: still } = live.current;
      // The first frame opens on the selected nation; later picks turn to it.
      const opening = turnedTo === null;
      if (id !== turnedTo) {
        turnedTo = id;
        parked = false;
      }
      const target = NATIONS.find((n) => n.id === id);
      if (target && !drag && !parked) {
        // A jump with reduced motion.
        const k = still || opening ? 1 : Math.min(1, dt * TURN_RATE);
        const sway = still ? 0 : SWAY_DEG * Math.sin(now / 4000);
        rot[0] += angleDelta(rot[0], -target.centre[0] + sway) * k;
        // Not all the way to the latitude: the globe keeps its upright, northern-half view.
        rot[1] += (-target.centre[1] * 0.7 - rot[1]) * k;
      }
      if (still) {
        // A still frame: nothing moves, so draw only when the geography loads, the battles, the
        // selection or the hover change, the globe is dragged, or the canvas is resized.
        const key = `${rot[0].toFixed(2)},${rot[1].toFixed(2)},${id},${hover ?? ''},${canvas.clientWidth}`;
        if (key === stillKey && geo === stillGeo && fights === stillBattles) return;
        stillKey = key;
        stillGeo = geo;
        stillBattles = fights;
      } else stillKey = '';
      draw(canvas, geo, rot, fights, still ? 0 : now / 1000, id, hover);
    };
    raf = requestAnimationFrame(frame);
    // Scrolled out of view (the nation cards below the hero): no frames at all until it is back.
    const io =
      typeof IntersectionObserver === 'undefined'
        ? null
        : new IntersectionObserver((entries) => {
            const visible = entries.some((e) => e.isIntersecting);
            if (visible === onScreen) return;
            onScreen = visible;
            if (visible && !raf) {
              last = performance.now(); // no turn jump for the time off screen
              raf = requestAnimationFrame(frame);
            } else if (!visible && raf) {
              cancelAnimationFrame(raf);
              raf = 0;
            }
          });
    io?.observe(canvas);
    return () => {
      cancelled = true;
      io?.disconnect();
      cancelAnimationFrame(raf);
      canvas.removeEventListener('pointerdown', onDown);
      canvas.removeEventListener('pointermove', onMove);
      canvas.removeEventListener('pointerup', onUp);
      canvas.removeEventListener('pointercancel', onCancel);
      canvas.removeEventListener('pointerleave', onLeave);
    };
  }, []);

  // As large as its box allows (the box is a size container: GlobePicker).
  return <canvas ref={canvasRef} aria-hidden className="h-[min(100cqw,100cqh)] w-[min(100cqw,100cqh)] shrink-0 cursor-grab touch-pan-y touch-pinch-zoom active:cursor-grabbing" />;
}

/** Mean latitude per land ring (fixed data: computed once). */
const latCache = new WeakMap<Ring, number>();
function meanLat(r: Ring): number {
  let lat = latCache.get(r);
  if (lat === undefined) {
    lat = 0;
    for (const pt of r) lat += pt[1];
    lat /= r.length || 1;
    latCache.set(r, lat);
  }
  return lat;
}

function draw(c: HTMLCanvasElement, g: GlobeData | null, rot: number[], battles: readonly FeedBattle[], t: number, selected: string, hover: string | null) {
  const dpr = Math.min(window.devicePixelRatio || 1, MAX_DPR);
  const size = c.clientWidth || 620;
  const px = Math.round(size * dpr);
  if (c.width !== px) {
    c.width = px;
    c.height = px;
  }
  const ctx = c.getContext('2d');
  if (!ctx) return;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, size, size);
  const { cx, cy, r: R } = discOf(size);
  /** Room for a name beside every playable capital; a small globe names only the selected nation. */
  const roomy = R > 170;
  const l0 = -rot[0] * D;
  const p0 = -rot[1] * D;
  const sp0 = Math.sin(p0);
  const cp0 = Math.cos(p0);

  /** Orthographic projection; back-side points are pushed to the horizon so fills stay closed. */
  const proj = (lon: number, lat: number, lift = 0): [number, number, number] => {
    const l = lon * D - l0;
    const p = lat * D;
    const k = R * (1 + lift);
    const cosc = sp0 * Math.sin(p) + cp0 * Math.cos(p) * Math.cos(l);
    let x = Math.cos(p) * Math.sin(l);
    let y = cp0 * Math.sin(p) - sp0 * Math.cos(p) * Math.cos(l);
    if (cosc < 0 && !lift) {
      const m = Math.hypot(x, y) || 1;
      x /= m;
      y /= m;
    }
    return [cx + x * k, cy - y * k, cosc];
  };
  /** Clips a ring to the visible hemisphere (see globeClip); true when any point faces the viewer. */
  let clipped: ClippedRing = { points: [], invert: false };
  const projectRing = (pts: Ring): boolean => {
    clipped = clipRing(pts, l0, p0);
    return clipped.points.length > 0;
  };
  /**
   * Path of the ring last clipped by projectRing: back-side runs follow the limb as arcs. Fill it with
   * ringFillRule() (a ring enclosing the far side adds the whole disc to fill the right side).
   */
  const ringPath = () => {
    const pts = clipped.points;
    ctx.beginPath();
    for (let i = 0; i <= pts.length; i++) {
      const q = pts[i % pts.length];
      const prev = i ? pts[i - 1] : null;
      if (!prev) ctx.moveTo(cx + q.x * R, cy - q.y * R);
      else if (prev.limb && q.limb) {
        // Screen y points down, so limb angles and sweeps are mirrored.
        const a = -Math.atan2(prev.y, prev.x);
        const d = -limbSweep(prev, q);
        ctx.arc(cx, cy, R, a, a + d, d < 0);
      } else ctx.lineTo(cx + q.x * R, cy - q.y * R);
    }
    ctx.closePath();
    if (clipped.invert) {
      ctx.moveTo(cx + R, cy);
      ctx.arc(cx, cy, R, 0, Math.PI * 2);
      ctx.closePath();
    }
  };
  const ringFillRule = (): CanvasFillRule => (clipped.invert ? 'evenodd' : 'nonzero');
  const polyline = (pts: Iterable<[number, number, number]>) => {
    ctx.beginPath();
    let on = false;
    for (const q of pts) {
      if (q[2] > 0) {
        if (on) ctx.lineTo(q[0], q[1]);
        else ctx.moveTo(q[0], q[1]);
        on = true;
      } else on = false;
    }
    ctx.stroke();
  };

  // Atmosphere and ocean: a dark display, so the nations carry the colour.
  const glow = ctx.createRadialGradient(cx, cy, R * 0.96, cx, cy, R * 1.08);
  glow.addColorStop(0, 'rgba(94,170,212,0.30)');
  glow.addColorStop(1, 'rgba(94,170,212,0)');
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(cx, cy, R * 1.08, 0, Math.PI * 2);
  ctx.fill();
  const sea = ctx.createRadialGradient(cx - R * 0.35, cy - R * 0.4, R * 0.1, cx, cy, R);
  sea.addColorStop(0, '#143246');
  sea.addColorStop(0.6, '#0c2030');
  sea.addColorStop(1, '#060e16');
  ctx.fillStyle = sea;
  ctx.beginPath();
  ctx.arc(cx, cy, R, 0, Math.PI * 2);
  ctx.fill();

  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, R, 0, Math.PI * 2);
  ctx.clip();

  ctx.strokeStyle = 'rgba(125,211,252,0.13)';
  ctx.lineWidth = 1;
  for (let lon = -180; lon < 180; lon += 15) {
    const pts: Array<[number, number, number]> = [];
    for (let lat = -80; lat <= 80; lat += 5) pts.push(proj(lon, lat));
    polyline(pts);
  }
  for (let lat = -75; lat <= 75; lat += 15) {
    const pts: Array<[number, number, number]> = [];
    for (let lon = -180; lon <= 180; lon += 5) pts.push(proj(lon, lat));
    polyline(pts);
  }

  if (g) {
    for (const r of g.land) {
      if (!projectRing(r)) continue;
      const lat = meanLat(r);
      // Ice sheets (Antarctica, Greenland, Arctic islands) a shade lighter than the other land.
      ctx.fillStyle = lat < -58 || lat > 66 ? '#46586a' : '#2c3c4b';
      ringPath();
      ctx.fill(ringFillRule());
    }
    ctx.fillStyle = '#0c2030';
    for (const r of g.lakes ?? []) {
      if (!projectRing(r)) continue;
      ringPath();
      ctx.fill(ringFillRule());
    }
    ctx.strokeStyle = 'rgba(6,12,18,0.7)';
    ctx.lineWidth = 0.6;
    for (const line of g.borders) polyline(line.map((pt) => proj(pt[0], pt[1])));
    for (const n of NATIONS) {
      const on = n.id === selected || n.id === hover;
      for (const r of g.countries[n.iso3] ?? []) {
        if (!projectRing(r)) continue;
        ringPath();
        ctx.globalAlpha = on ? 0.72 : n.superpower ? 0.34 : 0.1;
        ctx.fillStyle = n.color;
        ctx.fill(ringFillRule());
        ctx.globalAlpha = n.superpower ? 1 : 0.45;
        ctx.strokeStyle = n.color;
        ctx.lineWidth = on ? 2 : 1.1;
        ctx.stroke();
        ctx.globalAlpha = 1;
      }
    }
  }

  // Sunlit shading for a sphere look.
  const shade = ctx.createRadialGradient(cx - R * 0.4, cy - R * 0.45, R * 0.15, cx, cy, R * 1.05);
  shade.addColorStop(0, 'rgba(255,255,255,0.10)');
  shade.addColorStop(0.55, 'rgba(0,0,0,0)');
  shade.addColorStop(1, 'rgba(0,6,14,0.72)');
  ctx.fillStyle = shade;
  ctx.fillRect(cx - R, cy - R, R * 2, R * 2);

  // Capital pins for every nation: diamonds for the superpowers, dots for the partners. A nation
  // fighting right now (any live battle in the feed) gets a pulsing ring, and so does the selected one.
  const fighting = new Set<string>();
  for (const b of battles) if (b.phase === 'in_game') for (const p of b.players) if (p.countryId) fighting.add(p.countryId);
  /** Names already written: a second one never overprints it (the UK, Russia and Iran near the limb). */
  const written: Array<{ x0: number; x1: number; y: number }> = [];
  const byFocus = [...NATIONS].sort((a, b) => Number(b.id === selected || b.id === hover) - Number(a.id === selected || a.id === hover));
  for (const n of byFocus) {
    const q = proj(n.capital[0], n.capital[1]);
    if (q[2] <= 0.05) continue;
    const focused = n.id === selected || n.id === hover;
    if (fighting.has(n.id) || focused) {
      const pulse = (t * 0.6 + n.capital[0] / 360 + 1) % 1;
      ctx.beginPath();
      ctx.arc(q[0], q[1], focused ? 9 + pulse * 8 : 6 + pulse * 12, 0, Math.PI * 2);
      ctx.strokeStyle = n.color;
      ctx.globalAlpha = focused ? 0.9 : 1 - pulse;
      ctx.lineWidth = 1.6;
      ctx.stroke();
      ctx.globalAlpha = 1;
    }
    ctx.fillStyle = n.color;
    ctx.strokeStyle = 'rgba(6,12,18,0.9)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    if (n.superpower) {
      const r = focused ? 6.5 : 4.5;
      ctx.moveTo(q[0], q[1] - r);
      ctx.lineTo(q[0] + r, q[1]);
      ctx.lineTo(q[0], q[1] + r);
      ctx.lineTo(q[0] - r, q[1]);
      ctx.closePath();
    } else ctx.arc(q[0], q[1], focused ? 4 : 2.4, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    if (focused || (roomy && n.superpower)) {
      ctx.font = focused ? '700 14px system-ui, sans-serif' : '600 12px system-ui, sans-serif';
      // Label away from the centre (toward the limb), unless the sphere would clip it there (playtest 8: 'ited States' at the left limb): then on
      // the other side, else centred below the pin.
      const w = ctx.measureText(n.name).width;
      const half = (y: number) => Math.sqrt(Math.max(0, R * R - (y - cy) ** 2)) - 4;
      let ly = q[1] - 8;
      const fitsLeft = q[0] - 12 - w >= cx - half(ly);
      const fitsRight = q[0] + 12 + w <= cx + half(ly);
      const preferLeft = q[0] < cx;
      let lx: number;
      if (preferLeft ? fitsLeft : !fitsRight && fitsLeft) {
        ctx.textAlign = 'right';
        lx = q[0] - 12;
      } else if (fitsRight) {
        ctx.textAlign = 'left';
        lx = q[0] + 12;
      } else {
        ly = q[1] + 24;
        ctx.textAlign = 'center';
        lx = Math.min(Math.max(q[0], cx - half(ly) + w / 2), cx + half(ly) - w / 2);
      }
      const x0 = ctx.textAlign === 'right' ? lx - w : ctx.textAlign === 'center' ? lx - w / 2 : lx;
      if (written.some((b) => x0 < b.x1 + 6 && x0 + w > b.x0 - 6 && Math.abs(ly - b.y) < 16)) {
        ctx.textAlign = 'left';
        continue;
      }
      written.push({ x0, x1: x0 + w, y: ly });
      ctx.fillStyle = 'rgba(0,0,0,0.7)';
      ctx.fillText(n.name, lx + 1, ly + 1);
      ctx.fillStyle = focused ? '#FFFFFF' : 'rgba(226,232,240,0.85)';
      ctx.fillText(n.name, lx, ly);
      ctx.textAlign = 'left';
    }
  }

  // Live battles: arcs from each commander's home capital, then a pulse on the battlefield.
  const located = battles.filter((b) => b.phase === 'in_game' && MAP_GLOBE_LOCATIONS[b.mapId]);
  const unit = (p: readonly [number, number]) => [Math.cos(p[1] * D) * Math.cos(p[0] * D), Math.cos(p[1] * D) * Math.sin(p[0] * D), Math.sin(p[1] * D)];
  ctx.strokeStyle = 'rgba(242,181,68,0.85)';
  ctx.lineWidth = 1.6;
  for (const b of located) {
    const to = MAP_GLOBE_LOCATIONS[b.mapId];
    const vb = unit(to);
    const homes = new Set<string>();
    for (const p of b.players) {
      const facts = p.countryId ? (COUNTRY_FACTS as Record<string, { capitalLonLat: readonly [number, number] }>)[p.countryId] : undefined;
      if (!facts || homes.has(p.countryId!)) continue;
      homes.add(p.countryId!);
      const va = unit(facts.capitalLonLat);
      const om = Math.acos(Math.max(-1, Math.min(1, va[0] * vb[0] + va[1] * vb[1] + va[2] * vb[2])));
      if (om < 0.05) continue;
      const pts: Array<[number, number, number]> = [];
      for (let i = 0; i <= 48; i++) {
        const f = i / 48;
        const s1 = Math.sin((1 - f) * om) / Math.sin(om);
        const s2 = Math.sin(f * om) / Math.sin(om);
        const x = s1 * va[0] + s2 * vb[0];
        const y = s1 * va[1] + s2 * vb[1];
        const z = s1 * va[2] + s2 * vb[2];
        const q = proj(Math.atan2(y, x) / D, Math.asin(z) / D, 0.12 * Math.sin(f * Math.PI));
        pts.push([q[0], q[1], q[2] - 0.02]);
      }
      polyline(pts);
    }
  }
  located.forEach((b, i) => {
    const [lon, lat] = MAP_GLOBE_LOCATIONS[b.mapId];
    const q = proj(lon, lat);
    if (q[2] <= 0.05) return;
    const pulse = (t * 0.8 + i * 0.29) % 1;
    ctx.beginPath();
    ctx.arc(q[0], q[1], 5 + pulse * 18, 0, Math.PI * 2);
    ctx.strokeStyle = `rgba(248,113,113,${(1 - pulse).toFixed(2)})`;
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(q[0], q[1], 4.5, 0, Math.PI * 2);
    ctx.fillStyle = '#F87171';
    ctx.fill();
    const name = theatreName(b.mapId);
    ctx.font = '600 12px system-ui, sans-serif';
    // The sphere clips the label: put it right of the marker, else left, else centred below; on a
    // small globe where none fits, leave the pulsing marker unlabelled rather than show a stub.
    const w = ctx.measureText(name).width;
    const half = (y: number) => Math.sqrt(Math.max(0, R * R - (y - cy) ** 2)) - 4;
    let ly = q[1] + 4;
    let lx: number;
    if (q[0] + 10 + w <= cx + half(ly)) {
      ctx.textAlign = 'left';
      lx = q[0] + 10;
    } else if (q[0] - 10 - w >= cx - half(ly)) {
      ctx.textAlign = 'right';
      lx = q[0] - 10;
    } else {
      ly = q[1] + 22;
      ctx.textAlign = 'center';
      lx = Math.min(Math.max(q[0], cx - half(ly) + w / 2), cx + half(ly) - w / 2);
      if (w > 2 * half(ly)) lx = NaN;
    }
    if (!Number.isNaN(lx)) {
      ctx.fillStyle = 'rgba(0,0,0,0.6)';
      ctx.fillText(name, lx + 1, ly + 1);
      ctx.fillStyle = '#FFFFFF';
      ctx.fillText(name, lx, ly);
    }
    ctx.textAlign = 'left';
  });
  ctx.restore();

  ctx.strokeStyle = 'rgba(150,200,240,0.35)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.arc(cx, cy, R, 0, Math.PI * 2);
  ctx.stroke();
}
