'use client';

import { useEffect, useRef } from 'react';
import { COUNTRY_IDS, getCountry, isPlayableCountryId } from '@/config/countries';
import { COUNTRY_FACTS, MAP_GLOBE_LOCATIONS } from '@/config/countryFacts';
import { getMapCatalogEntry } from '@/config/maps/catalog';
import type { FeedBattle } from '@/shared/types';
import { angleDelta, getGlobeFocus } from './globeFocus';
import { clipRing, limbSweep, type ClippedRing } from './globeClip';

type Ring = Array<[number, number]>;
interface GlobeData {
  land: Ring[];
  lakes?: Ring[];
  borders: Ring[];
  countries: Record<string, Ring[]>;
}

const D = Math.PI / 180;
const SPIN_DEG_PER_S = 6;
/** Redraw cap (~30 fps): a 6 deg/s spin gains nothing from 60-120 fps redraws. */
const MIN_FRAME_MS = 33;

const NATIONS = COUNTRY_IDS.map((id) => ({
  id,
  iso3: COUNTRY_FACTS[id].iso3,
  name: getCountry(id).name,
  color: getCountry(id).color,
  capital: COUNTRY_FACTS[id].capitalLonLat,
  /** The playable superpowers get a diamond capital pin; partner countries a small dot. */
  superpower: isPlayableCountryId(id),
}));
/** How fast the globe turns toward a focused nation (fraction of the gap closed per second). */
const FOCUS_RATE = 3.2;
/** Backing-store pixel ratio cap: a dimmed backdrop gains nothing from 2-3x (polish loop 39). */
const MAX_DPR = 1.5;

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
/** The globe's rotation [lon, lat] in degrees (one Globe at a time: the Home backdrop). */
const ROT = [-20, -22];

/** Spinning orthographic globe: the nations, live battles and arcs from each side's home. */
export function Globe({
  battles,
  reduceMotion = false,
  focusShiftDeg = 0,
}: {
  battles: readonly FeedBattle[];
  reduceMotion?: boolean;
  /** On wide screens, park a focused capital this many degrees left of centre (clear of panels on the right). */
  focusShiftDeg?: number;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const battlesRef = useRef(battles);
  useEffect(() => {
    battlesRef.current = battles;
  }, [battles]);
  // Decided by the caller (useReducedMotion: Settings, else the OS); a ref so the RAF loop sees changes.
  const reduceMotionRef = useRef(reduceMotion);
  useEffect(() => {
    reduceMotionRef.current = reduceMotion;
  }, [reduceMotion]);
  const focusShiftRef = useRef(focusShiftDeg);
  useEffect(() => {
    focusShiftRef.current = focusShiftDeg;
  }, [focusShiftDeg]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let geo: GlobeData | null = geoData;
    let cancelled = false;
    if (!geo)
      loadGeo()
        .then((g) => {
          if (!cancelled) geo = g;
        })
        .catch(() => {});

    const rot = ROT;
    let drag: [number, number, number, number] | null = null;
    let last = performance.now();
    let lastDraw = -Infinity;
    let raf = 0;
    let onScreen = true;
    /** Reduced motion (polish loop 36): what the last still frame showed; redraw only when it changes. */
    let stillKey = '';
    let stillGeo: GlobeData | null = null;
    let stillBattles: readonly FeedBattle[] | null = null;

    const onDown = (e: PointerEvent) => {
      drag = [e.clientX, e.clientY, rot[0], rot[1]];
      canvas.setPointerCapture(e.pointerId);
    };
    const onMove = (e: PointerEvent) => {
      if (!drag) return;
      rot[0] = drag[2] + (e.clientX - drag[0]) * 0.35;
      // Touch: horizontal spin only (vertical swipes scroll the page via touch-action: pan-y).
      if (e.pointerType !== 'touch') rot[1] = Math.max(-60, Math.min(60, drag[3] - (e.clientY - drag[1]) * 0.35));
    };
    const onUp = () => {
      drag = null;
    };
    canvas.addEventListener('pointerdown', onDown);
    canvas.addEventListener('pointermove', onMove);
    canvas.addEventListener('pointerup', onUp);
    canvas.addEventListener('pointercancel', onUp);

    const frame = (now: number) => {
      raf = 0;
      if (!onScreen) return;
      raf = requestAnimationFrame(frame);
      if (now - lastDraw < MIN_FRAME_MS) return;
      lastDraw = now;
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const still = reduceMotionRef.current;
      const focus = getGlobeFocus();
      const target = focus ? NATIONS.find((n) => n.id === focus) : undefined;
      if (target && !drag) {
        // Turn to the hovered nation's capital (a jump with reduced motion).
        const k = still ? 1 : Math.min(1, dt * FOCUS_RATE);
        const shift = window.innerWidth >= 768 ? focusShiftRef.current : 0;
        rot[0] += angleDelta(rot[0], -target.capital[0] - shift) * k;
        rot[1] += (Math.max(-60, Math.min(60, -target.capital[1])) - rot[1]) * k;
      } else if (!drag && !still) rot[0] += SPIN_DEG_PER_S * dt;
      if (still) {
        // A still frame: nothing moves, so draw only when the geography loads, the battles or the
        // focus change, the globe is dragged, or the canvas is resized.
        const key = `${rot[0].toFixed(2)},${rot[1].toFixed(2)},${focus ?? ''},${canvas.clientWidth}x${canvas.clientHeight}`;
        if (key === stillKey && geo === stillGeo && battlesRef.current === stillBattles) return;
        stillKey = key;
        stillGeo = geo;
        stillBattles = battlesRef.current;
      } else stillKey = '';
      draw(canvas, geo, rot, battlesRef.current, still ? 0 : now / 1000, focus);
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
              last = performance.now(); // no spin jump for the time off screen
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
      canvas.removeEventListener('pointercancel', onUp);
    };
  }, []);

  const live = battles.filter((b) => b.phase === 'in_game');
  const label =
    live.length === 0
      ? 'Globe of the nations at war. No battles in progress.'
      : `Globe of the nations at war. Battles in progress on: ${live.map((b) => getMapCatalogEntry(b.mapId).name).join(', ')}.`;

  return (
    <canvas
      ref={canvasRef}
      role="img"
      aria-label={label}
      className="aspect-square w-full max-w-[620px] cursor-grab touch-pan-y active:cursor-grabbing"
    />
  );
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

function draw(c: HTMLCanvasElement, g: GlobeData | null, rot: number[], battles: readonly FeedBattle[], t: number, focus: string | null) {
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
  const R = size * 0.42;
  const cx = size / 2;
  const cy = size / 2;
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

  // Atmosphere and ocean.
  const glow = ctx.createRadialGradient(cx, cy, R * 0.95, cx, cy, R * 1.18);
  glow.addColorStop(0, 'rgba(110,170,230,0.45)');
  glow.addColorStop(1, 'rgba(110,170,230,0)');
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(cx, cy, R * 1.18, 0, Math.PI * 2);
  ctx.fill();
  const sea = ctx.createRadialGradient(cx - R * 0.35, cy - R * 0.4, R * 0.1, cx, cy, R);
  sea.addColorStop(0, '#2D6A86');
  sea.addColorStop(0.6, '#123A55');
  sea.addColorStop(1, '#06182A');
  ctx.fillStyle = sea;
  ctx.beginPath();
  ctx.arc(cx, cy, R, 0, Math.PI * 2);
  ctx.fill();

  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, R, 0, Math.PI * 2);
  ctx.clip();

  ctx.strokeStyle = 'rgba(180,210,235,0.07)';
  ctx.lineWidth = 1;
  for (let lon = -180; lon < 180; lon += 30) {
    const pts: Array<[number, number, number]> = [];
    for (let lat = -80; lat <= 80; lat += 5) pts.push(proj(lon, lat));
    polyline(pts);
  }
  for (let lat = -60; lat <= 60; lat += 30) {
    const pts: Array<[number, number, number]> = [];
    for (let lon = -180; lon <= 180; lon += 5) pts.push(proj(lon, lat));
    polyline(pts);
  }

  if (g) {
    for (const r of g.land) {
      if (!projectRing(r)) continue;
      const lat = meanLat(r);
      // Ice sheets (Antarctica, Greenland, Arctic islands) pale; every other landmass vegetated olive.
      ctx.fillStyle = lat < -58 ? '#DCE3E6' : lat > 66 ? '#B9C3C0' : '#55683F';
      ringPath();
      ctx.fill(ringFillRule());
    }
    ctx.fillStyle = '#123A55';
    for (const r of g.lakes ?? []) {
      if (!projectRing(r)) continue;
      ringPath();
      ctx.fill(ringFillRule());
    }
    ctx.strokeStyle = 'rgba(20,30,24,0.45)';
    ctx.lineWidth = 0.6;
    for (const line of g.borders) polyline(line.map((pt) => proj(pt[0], pt[1])));
    for (const n of NATIONS) {
      for (const r of g.countries[n.iso3] ?? []) {
        if (!projectRing(r)) continue;
        ringPath();
        ctx.globalAlpha = 0.38;
        ctx.fillStyle = n.color;
        ctx.fill(ringFillRule());
        ctx.globalAlpha = 1;
        ctx.strokeStyle = n.color;
        ctx.lineWidth = 1.4;
        ctx.stroke();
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
  // fighting right now (any live battle in the feed) gets a pulsing ring; the focused one a label.
  const fighting = new Set<string>();
  for (const b of battles) if (b.phase === 'in_game') for (const p of b.players) if (p.countryId) fighting.add(p.countryId);
  for (const n of NATIONS) {
    const q = proj(n.capital[0], n.capital[1]);
    if (q[2] <= 0.05) continue;
    const focused = n.id === focus;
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
    if (focused) {
      ctx.font = '700 13px system-ui, sans-serif';
      // Label away from the centre (toward the limb), clear of the panels over the globe's middle,
      // unless the sphere would clip it there (playtest 8: 'ited States' at the left limb): then on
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
      ctx.fillStyle = 'rgba(0,0,0,0.7)';
      ctx.fillText(n.name, lx + 1, ly + 1);
      ctx.fillStyle = '#FFFFFF';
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
    ctx.strokeStyle = `rgba(240,82,90,${(1 - pulse).toFixed(2)})`;
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(q[0], q[1], 4.5, 0, Math.PI * 2);
    ctx.fillStyle = '#F0525A';
    ctx.fill();
    const name = getMapCatalogEntry(b.mapId).name;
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
