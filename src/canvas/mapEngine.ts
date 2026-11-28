import { MAP_PALETTES, type MapPalette } from "./palettes";
import { createRng, type Rng } from "./prng";
import type { MapController, MapOptions, PaletteKey } from "./types";

export const HARBOR_ANCHOR = { x: 0.495, y: 0.61 } as const;

export type MapPoint = { x: number; y: number };

const DRAW_IN_DURATION_MS = 1050;

const CURATED_SLOTS: readonly MapPoint[] = [
  { x: 0.35, y: 0.54 },
  { x: 0.63, y: 0.54 },
  { x: 0.38, y: 0.42 },
  { x: 0.58, y: 0.41 },
  { x: 0.24, y: 0.49 },
  { x: 0.69, y: 0.45 },
  { x: 0.29, y: 0.31 },
  { x: 0.53, y: 0.3 },
  { x: 0.16, y: 0.58 },
  { x: 0.67, y: 0.32 },
  { x: 0.17, y: 0.38 },
  { x: 0.45, y: 0.25 },
];

interface MountainPeak {
  nx: number;
  ny: number;
  rx: number;
  ry: number;
  /** Off-center summit lean (-0.35..0.35 of rx). */
  skew: number;
  /** Secondary crag shoulder height factor on the opposite flank (0 for single spur). */
  shoulder: number;
  /** Slight vertical stagger of the right valley base relative to left. */
  tiltY: number;
}

// Ordered back-to-front (smaller ny first) so foothills naturally overlap tall peaks behind.
const MOUNTAIN_PEAKS: readonly MountainPeak[] = [
  // Ashpeak Spine (North-West curved range: tall jagged massifs + nestled foothills)
  { nx: 0.352, ny: 0.214, rx: 0.062, ry: 0.068, skew: -0.18, shoulder: 0.56, tiltY: 0.006 },
  { nx: 0.292, ny: 0.224, rx: 0.052, ry: 0.054, skew: 0.22, shoulder: 0, tiltY: -0.005 },
  { nx: 0.232, ny: 0.238, rx: 0.058, ry: 0.063, skew: -0.25, shoulder: 0.48, tiltY: 0.004 },
  { nx: 0.412, ny: 0.242, rx: 0.048, ry: 0.044, skew: 0.28, shoulder: 0, tiltY: 0.007 },
  { nx: 0.326, ny: 0.258, rx: 0.042, ry: 0.036, skew: 0.12, shoulder: 0, tiltY: -0.003 },
  { nx: 0.178, ny: 0.268, rx: 0.052, ry: 0.049, skew: 0.16, shoulder: 0.42, tiltY: 0.005 },
  { nx: 0.264, ny: 0.278, rx: 0.04, ry: 0.033, skew: -0.2, shoulder: 0, tiltY: 0.004 },
  { nx: 0.136, ny: 0.302, rx: 0.042, ry: 0.035, skew: -0.14, shoulder: 0, tiltY: -0.004 },
  { nx: 0.205, ny: 0.318, rx: 0.044, ry: 0.034, skew: 0.24, shoulder: 0.38, tiltY: 0.006 },

  // Eastwatch Crags (North-East range: sweeping ridge + eastern foothills)
  { nx: 0.625, ny: 0.214, rx: 0.062, ry: 0.064, skew: 0.2, shoulder: 0.52, tiltY: -0.005 },
  { nx: 0.568, ny: 0.232, rx: 0.05, ry: 0.048, skew: -0.24, shoulder: 0, tiltY: 0.006 },
  { nx: 0.688, ny: 0.236, rx: 0.054, ry: 0.05, skew: -0.15, shoulder: 0.44, tiltY: 0.004 },
  { nx: 0.648, ny: 0.262, rx: 0.04, ry: 0.032, skew: 0.18, shoulder: 0, tiltY: -0.004 },
  { nx: 0.745, ny: 0.264, rx: 0.048, ry: 0.042, skew: 0.26, shoulder: 0, tiltY: 0.005 },
  { nx: 0.794, ny: 0.292, rx: 0.042, ry: 0.033, skew: -0.18, shoulder: 0.36, tiltY: 0.004 },
];

interface ForestRegion {
  nx: number;
  ny: number;
  rx: number;
  ry: number;
  lobes: number;
  seedOffset: number;
}

const FOREST_REGIONS: readonly ForestRegion[] = [
  { nx: 0.185, ny: 0.44, rx: 0.068, ry: 0.048, lobes: 14, seedOffset: 11 },
  { nx: 0.145, ny: 0.525, rx: 0.044, ry: 0.034, lobes: 10, seedOffset: 23 },
  { nx: 0.685, ny: 0.385, rx: 0.066, ry: 0.046, lobes: 14, seedOffset: 37 },
  { nx: 0.755, ny: 0.465, rx: 0.048, ry: 0.036, lobes: 11, seedOffset: 53 },
  { nx: 0.585, ny: 0.295, rx: 0.044, ry: 0.03, lobes: 10, seedOffset: 71 },
];

interface IslandSpec {
  nx: number;
  ny: number;
  rx: number;
  ry: number;
  phase: number;
  hasHill: boolean;
}

const ISLANDS: readonly IslandSpec[] = [
  { nx: 0.235, ny: 0.785, rx: 0.042, ry: 0.022, phase: 0.5, hasHill: true },
  { nx: 0.305, ny: 0.825, rx: 0.022, ry: 0.012, phase: 1.7, hasHill: false },
  { nx: 0.705, ny: 0.77, rx: 0.028, ry: 0.015, phase: 2.6, hasHill: true },
];

const HARBOR_BUILDINGS: readonly {
  dx: number;
  dy: number;
  bw: number;
  bh: number;
  isSpire: boolean;
}[] = [
  { dx: -17, dy: -2, bw: 8.5, bh: 9.5, isSpire: false },
  { dx: -8.5, dy: -4, bw: 9.5, bh: 11.5, isSpire: false },
  { dx: 0, dy: -5.5, bw: 7.5, bh: 16, isSpire: true },
  { dx: 8, dy: -3, bw: 9.5, bh: 10.5, isSpire: false },
  { dx: 16.5, dy: -1.5, bw: 8, bh: 8.5, isSpire: false },
];

function coastlineYAt(nx: number): number {
  const base = 0.688 + Math.sin(nx * Math.PI * 2.2 + 0.3) * 0.024;
  const harborCove = Math.exp(-(((nx - HARBOR_ANCHOR.x) / 0.14) ** 2)) * 0.065;
  const westBay = Math.exp(-(((nx - 0.18) / 0.12) ** 2)) * -0.035;
  const eastCove = Math.exp(-(((nx - 0.81) / 0.13) ** 2)) * 0.03;
  return base - harborCove - westBay - eastCove;
}

/**
 * Computes deterministic `[0..1]` pin coordinates on land around Susu Harbor,
 * staying clear of top/bottom UI bars, the harbor itself, and the right-hand inspector edge.
 */
export function computeMapPinPositions(count: number): MapPoint[] {
  if (count <= 0) return [];
  if (count <= CURATED_SLOTS.length) {
    return CURATED_SLOTS.slice(0, count);
  }

  const points: MapPoint[] = [...CURATED_SLOTS];
  const minSpacing = 0.046;

  for (let r = 0.105; r <= 0.48 && points.length < count; r += 0.052) {
    const steps = Math.max(8, Math.floor((Math.PI * 1.2 * r) / minSpacing));
    for (let i = 0; i <= steps && points.length < count; i++) {
      const angle = Math.PI * 0.9 + (i / steps) * Math.PI * 1.2;
      const x = HARBOR_ANCHOR.x + Math.cos(angle) * r;
      const y = HARBOR_ANCHOR.y + Math.sin(angle) * r * 0.88;
      const onLand = x >= 0.09 && x <= 0.72 && y >= 0.2 && y <= coastlineYAt(x) - 0.03;
      const clearOfOthers = points.every((pt) => Math.hypot(x - pt.x, y - pt.y) >= minSpacing);
      if (onLand && clearOfOthers) {
        points.push({ x, y });
      }
    }
  }

  // The land is finite. Past its capacity, stack extra pins on a deterministic grid across the
  // land band so callers always get exactly `count` positions (pins may overlap, but never vanish).
  const overflowCols = 12;
  for (let i = 0; points.length < count; i++) {
    const col = i % overflowCols;
    const row = Math.floor(i / overflowCols) % 6;
    points.push({
      x: 0.12 + (col / (overflowCols - 1)) * 0.58,
      y: 0.24 + (row / 5) * 0.32,
    });
  }

  return points;
}

function stageAlpha(progress: number, start: number, end: number): number {
  return Math.max(0, Math.min(1, (progress - start) / (end - start)));
}

/** Traces a smooth quadratic-Bezier spline through the given points. */
function traceSmoothCurve(
  ctx: CanvasRenderingContext2D,
  pts: readonly MapPoint[],
  closed: boolean,
): void {
  const n = pts.length;
  const first = pts[0] as MapPoint;
  const last = pts[n - 1] as MapPoint;

  if (closed) {
    const startX = (last.x + first.x) * 0.5;
    const startY = (last.y + first.y) * 0.5;
    ctx.moveTo(startX, startY);
    for (let i = 0; i < n; i++) {
      const curr = pts[i] as MapPoint;
      const next = pts[(i + 1) % n] as MapPoint;
      ctx.quadraticCurveTo(curr.x, curr.y, (curr.x + next.x) * 0.5, (curr.y + next.y) * 0.5);
    }
    ctx.closePath();
    return;
  }

  ctx.moveTo(first.x, first.y);
  for (let i = 1; i < n - 1; i++) {
    const curr = pts[i] as MapPoint;
    const next = pts[i + 1] as MapPoint;
    ctx.quadraticCurveTo(curr.x, curr.y, (curr.x + next.x) * 0.5, (curr.y + next.y) * 0.5);
  }
  ctx.lineTo(last.x, last.y);
}

/** Computes outward normal-offset points along an open polyline (positive = sea-side/south). */
function offsetPolylineNormal(pts: readonly MapPoint[], offset: number): MapPoint[] {
  return pts.map((pt, i) => {
    const prev = pts[Math.max(0, i - 1)] as MapPoint;
    const next = pts[Math.min(pts.length - 1, i + 1)] as MapPoint;
    const dx = next.x - prev.x;
    const dy = next.y - prev.y;
    const len = Math.max(1, Math.hypot(dx, dy));
    // Downward/southward normal for left-to-right coastline is (-dy, dx)
    const nx = -dy / len;
    const ny = dx / len;
    return { x: pt.x + nx * offset, y: pt.y + ny * offset };
  });
}

export class InkMap implements MapController {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D | null;
  private paletteKey: PaletteKey;
  private readonly seed: number;
  private reducedMotion: boolean;
  private readonly onDrawComplete?: () => void;

  private width = 1;
  private height = 1;
  private dpr = 1;
  private hasSized = false;
  private hasAnimatedIn = false;
  private disposed = false;
  private rafId: number | null = null;

  constructor(canvas: HTMLCanvasElement, opts: MapOptions = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d");
    this.paletteKey = opts.palette ?? "sumi";
    this.seed = opts.seed ?? 7;
    this.reducedMotion = opts.reducedMotion ?? false;
    this.onDrawComplete = opts.onDrawComplete;

    if (this.ctx) {
      this.resize();
    } else {
      this.onDrawComplete?.();
    }
  }

  setPalette(key: PaletteKey): void {
    this.paletteKey = key;
    if (this.disposed || !this.ctx) return;
    this.cancelDrawAnimation();
    this.hasAnimatedIn = true;
    this.draw(this.ctx, 1);
  }

  setReducedMotion(reduced: boolean): void {
    this.reducedMotion = reduced;
  }

  resize(): boolean {
    if (this.disposed || !this.ctx) return false;
    const rect = this.canvas.getBoundingClientRect();
    const nextWidth = Math.max(320, Math.round(rect.width || window.innerWidth));
    const nextHeight = Math.max(240, Math.round(rect.height || window.innerHeight));
    const nextDpr = Math.min(window.devicePixelRatio || 1, 2);

    if (
      this.hasSized &&
      nextWidth === this.width &&
      nextHeight === this.height &&
      nextDpr === this.dpr
    ) {
      return false;
    }

    this.hasSized = true;
    this.width = nextWidth;
    this.height = nextHeight;
    this.dpr = nextDpr;

    this.canvas.width = Math.round(this.width * this.dpr);
    this.canvas.height = Math.round(this.height * this.dpr);

    if (!this.hasAnimatedIn && !this.reducedMotion) {
      this.startDrawAnimation(this.ctx);
    } else {
      this.cancelDrawAnimation();
      this.hasAnimatedIn = true;
      this.draw(this.ctx, 1);
      this.onDrawComplete?.();
    }
    return true;
  }

  dispose(): void {
    this.disposed = true;
    this.cancelDrawAnimation();
  }

  private cancelDrawAnimation(): void {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  private startDrawAnimation(ctx: CanvasRenderingContext2D): void {
    this.cancelDrawAnimation();
    const startTime = performance.now();

    const step = (now: number) => {
      this.rafId = null;
      if (this.disposed) return;
      const elapsed = Math.max(0, now - startTime);
      const raw = Math.min(1, elapsed / DRAW_IN_DURATION_MS);
      const eased = 1 - (1 - raw) ** 3;
      this.draw(ctx, eased);

      if (raw < 1) {
        this.rafId = requestAnimationFrame(step);
      } else {
        this.hasAnimatedIn = true;
        this.onDrawComplete?.();
      }
    };

    this.draw(ctx, 0.04);
    this.rafId = requestAnimationFrame(step);
  }

  private draw(ctx: CanvasRenderingContext2D, progress: number): void {
    const p = MAP_PALETTES[this.paletteKey];
    const w = this.width;
    const h = this.height;
    const scale = Math.max(0.55, Math.min(w, h) / 720);
    const rng = createRng(this.seed * 7919 + 31);

    ctx.save();
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);

    // 1. Parchment & terrain watercolor washes (always first)
    this.drawParchment(ctx, w, h, p, progress);

    // 2. Organic coastline, capes, archipelago & curved water ripples
    const coastAlpha = stageAlpha(progress, 0.08, 0.5);
    if (coastAlpha > 0) {
      ctx.save();
      ctx.globalAlpha = coastAlpha;
      this.drawCoastAndIslands(ctx, w, h, scale, p, rng);
      ctx.restore();
    }

    // 3. River Sumi, rounded mountain ranges, rolling hills, marshes & billowing forests
    const terrainAlpha = stageAlpha(progress, 0.28, 0.72);
    if (terrainAlpha > 0) {
      ctx.save();
      ctx.globalAlpha = terrainAlpha;
      this.drawRiver(ctx, w, h, scale, p, rng);
      this.drawHillsAndMarshes(ctx, w, h, scale, p, rng);
      this.drawMountains(ctx, w, h, scale, p, rng);
      this.drawWoodlands(ctx, w, h, scale, p, rng);
      ctx.restore();
    }

    // 4. Curved caravan roads, Susu Harbor & hand-lettered cartographic labels
    const settlementAlpha = stageAlpha(progress, 0.52, 0.88);
    if (settlementAlpha > 0) {
      ctx.save();
      ctx.globalAlpha = settlementAlpha;
      this.drawRoads(ctx, w, h, scale, p);
      this.drawHarborAndLabels(ctx, w, h, scale, p, rng);
      ctx.restore();
    }

    // 5. Ornate compass rose, rhumb lines, scale bar & double-ruled border
    const ornamentAlpha = stageAlpha(progress, 0.7, 1);
    if (ornamentAlpha > 0) {
      ctx.save();
      ctx.globalAlpha = ornamentAlpha;
      this.drawCompassAndScale(ctx, w, h, scale, p);
      this.drawFrameBorder(ctx, w, h, scale, p);
      ctx.restore();
    }

    ctx.restore();
  }

  private inkCurve(
    ctx: CanvasRenderingContext2D,
    x1: number,
    y1: number,
    cx: number,
    cy: number,
    x2: number,
    y2: number,
    color: string,
    width: number,
  ): void {
    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.quadraticCurveTo(cx, cy, x2, y2);
    ctx.stroke();
    ctx.restore();
  }

  private drawSoftWash(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    rx: number,
    ry: number,
    color: string,
  ): void {
    ctx.save();
    const r = Math.max(rx, ry);
    ctx.translate(cx, cy);
    ctx.scale(rx / r, ry / r);
    const grad = ctx.createRadialGradient(0, 0, r * 0.15, 0, 0, r);
    grad.addColorStop(0, color);
    grad.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  private drawParchment(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    p: MapPalette,
    progress: number,
  ): void {
    ctx.fillStyle = p.paper;
    ctx.fillRect(0, 0, w, h);

    const cx = w * 0.5;
    const cy = h * 0.48;
    const radius = Math.max(w, h) * 0.78;
    const grad = ctx.createRadialGradient(cx, cy, radius * 0.26, cx, cy, radius);
    grad.addColorStop(0, "rgba(0,0,0,0)");
    grad.addColorStop(1, p.parchmentEdge);

    ctx.save();
    ctx.globalAlpha = 0.68;
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);
    ctx.restore();

    const washAlpha = stageAlpha(progress, 0.04, 0.34);
    if (washAlpha > 0) {
      ctx.save();
      ctx.globalAlpha = washAlpha;
      this.drawSoftWash(ctx, w * 0.34, h * 0.45, w * 0.25, h * 0.18, p.landWash);
      this.drawSoftWash(ctx, w * 0.62, h * 0.44, w * 0.22, h * 0.16, p.landWash);
      this.drawSoftWash(ctx, w * 0.28, h * 0.25, w * 0.19, h * 0.11, p.mountainWash);
      this.drawSoftWash(ctx, w * 0.67, h * 0.24, w * 0.16, h * 0.1, p.mountainWash);
      ctx.restore();
    }
  }

  private drawCoastAndIslands(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    scale: number,
    p: MapPalette,
    rng: Rng,
  ): void {
    const samples = 40;
    const coastPts: MapPoint[] = [];
    for (let i = 0; i <= samples; i++) {
      const nx = i / samples;
      const harborProximity = Math.exp(-(((nx - HARBOR_ANCHOR.x) / 0.05) ** 2));
      const organicWave =
        (Math.sin(nx * 29) * 0.004 + (rng() - 0.5) * 0.007) * (1 - harborProximity);
      coastPts.push({
        x: nx * w,
        y: (coastlineYAt(nx) + organicWave) * h,
      });
    }

    // Sea wash fill south of curved coastline
    ctx.save();
    ctx.fillStyle = p.seaWash;
    ctx.beginPath();
    traceSmoothCurve(ctx, coastPts, false);
    ctx.lineTo(w, h);
    ctx.lineTo(0, h);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    // Smooth curved coastal shoreline
    ctx.save();
    ctx.strokeStyle = p.ink;
    ctx.lineWidth = 1.65 * scale;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.beginPath();
    traceSmoothCurve(ctx, coastPts, false);
    ctx.stroke();
    ctx.restore();

    // 5 smooth normal-offset Tolkien-style coastal water ripples
    for (const [rIdx, dist] of [5.5, 11.5, 18.5, 26.5, 35.5].entries()) {
      const rippled = offsetPolylineNormal(coastPts, dist * scale);
      ctx.save();
      ctx.strokeStyle = p.waterLine;
      ctx.globalAlpha = 0.72 - rIdx * 0.13;
      ctx.lineWidth = (1.02 - rIdx * 0.11) * scale;
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      ctx.beginPath();
      traceSmoothCurve(ctx, rippled, false);
      ctx.stroke();
      ctx.restore();
    }

    // Offshore archipelago with rounded lobes, interior hills & smooth water echoes
    for (const isl of ISLANDS) {
      const ix = w * isl.nx;
      const iy = h * isl.ny;
      const irx = w * isl.rx;
      const iry = h * isl.ry;

      const makeIslandPoints = (expand: number): MapPoint[] => {
        const pts: MapPoint[] = [];
        const steps = 16;
        for (let i = 0; i < steps; i++) {
          const ang = (i / steps) * Math.PI * 2;
          const lobe = 1 + 0.15 * Math.sin(ang * 3 + isl.phase) + 0.08 * Math.cos(ang * 5);
          pts.push({
            x: ix + Math.cos(ang) * (irx * lobe + expand),
            y: iy + Math.sin(ang) * (iry * lobe + expand * 0.72),
          });
        }
        return pts;
      };

      const shorePts = makeIslandPoints(0);
      ctx.save();
      ctx.beginPath();
      traceSmoothCurve(ctx, shorePts, true);
      ctx.fillStyle = p.paper;
      ctx.fill();
      ctx.strokeStyle = p.ink;
      ctx.lineWidth = 1.35 * scale;
      ctx.stroke();
      ctx.restore();

      if (isl.hasHill) {
        this.inkCurve(
          ctx,
          ix - irx * 0.42,
          iy + iry * 0.06,
          ix,
          iy - iry * 0.55,
          ix + irx * 0.42,
          iy + iry * 0.08,
          p.inkSoft,
          0.95 * scale,
        );
      }

      for (const [rIdx, ripple] of [4.5, 9.5, 15.5, 22].entries()) {
        ctx.save();
        ctx.beginPath();
        traceSmoothCurve(ctx, makeIslandPoints(ripple * scale), true);
        ctx.strokeStyle = p.waterLine;
        ctx.globalAlpha = 0.68 - rIdx * 0.14;
        ctx.lineWidth = (0.9 - rIdx * 0.1) * scale;
        ctx.stroke();
        ctx.restore();
      }
    }
  }

  private drawRiver(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    scale: number,
    p: MapPalette,
    rng: Rng,
  ): void {
    // Mirror Tarn: organic highland lake with delicate horizontal water wisps (no concentric rings)
    const lx = w * 0.485;
    const ly = h * 0.258;
    const lrx = w * 0.036;
    const lry = h * 0.022;
    const lakePts: MapPoint[] = [];
    for (let i = 0; i < 14; i++) {
      const ang = (i / 14) * Math.PI * 2;
      const mod = 1 + 0.14 * Math.sin(ang * 3 + 0.8) + 0.07 * Math.cos(ang * 2);
      lakePts.push({ x: lx + Math.cos(ang) * lrx * mod, y: ly + Math.sin(ang) * lry * mod });
    }
    ctx.save();
    ctx.beginPath();
    traceSmoothCurve(ctx, lakePts, true);
    ctx.fillStyle = p.seaWash;
    ctx.fill();
    ctx.strokeStyle = p.ink;
    ctx.lineWidth = 1.05 * scale;
    ctx.stroke();

    // Subtle horizontal water-shimmer strokes inside Mirror Tarn
    for (const [dx, dy, len] of [
      [-0.28, -0.22, 0.34],
      [0.12, 0.05, 0.38],
      [-0.18, 0.3, 0.28],
    ] as const) {
      const wx = lx + dx * lrx;
      const wy = ly + dy * lry;
      const hw = len * lrx;
      this.inkCurve(ctx, wx - hw, wy, wx, wy - 0.8 * scale, wx + hw, wy, p.waterLine, 0.75 * scale);
    }
    ctx.restore();

    // River Sumi: tapered twin-bank river widening organically from Mirror Tarn into Susu Bay
    const centerPts: MapPoint[] = [
      { x: lx - lrx * 0.12, y: ly + lry * 0.86 },
      { x: w * 0.478, y: h * 0.312 },
      { x: w * 0.488, y: h * 0.362 },
      { x: w * 0.454, y: h * 0.418 },
      { x: w * 0.43, y: h * 0.478 },
      { x: w * 0.464, y: h * 0.542 },
      { x: HARBOR_ANCHOR.x * w - 12 * scale, y: HARBOR_ANCHOR.y * h + 1 * scale },
    ];

    const leftBank: MapPoint[] = [];
    const rightBank: MapPoint[] = [];
    for (let i = 0; i < centerPts.length; i++) {
      const pt = centerPts[i] as MapPoint;
      const prev = centerPts[Math.max(0, i - 1)] as MapPoint;
      const next = centerPts[Math.min(centerPts.length - 1, i + 1)] as MapPoint;
      const dx = next.x - prev.x;
      const dy = next.y - prev.y;
      const len = Math.max(1, Math.hypot(dx, dy));
      const nx = -dy / len;
      const ny = dx / len;
      const t = i / (centerPts.length - 1);
      // Gradually tapers from slender mountain outlet to flaring estuary mouth
      const halfW = (0.7 + t ** 1.55 * 4.8) * scale;
      leftBank.push({ x: pt.x + nx * halfW, y: pt.y + ny * halfW });
      rightBank.push({ x: pt.x - nx * halfW, y: pt.y - ny * halfW });
    }

    // Two fine ink mountain streams feeding Mirror Tarn / upper River Sumi
    const westTrib: MapPoint[] = [
      { x: w * 0.365, y: h * 0.252 },
      { x: w * 0.41, y: h * 0.285 },
      { x: w * 0.476, y: h * 0.305 },
    ];
    const eastTrib: MapPoint[] = [
      { x: w * 0.548, y: h * 0.268 },
      { x: w * 0.515, y: h * 0.315 },
      { x: w * 0.488, y: h * 0.358 },
    ];

    ctx.save();
    ctx.lineCap = "round";
    ctx.lineJoin = "round";

    for (const trib of [westTrib, eastTrib]) {
      ctx.beginPath();
      traceSmoothCurve(ctx, trib, false);
      ctx.strokeStyle = p.inkSoft;
      ctx.lineWidth = 0.85 * scale;
      ctx.stroke();
    }

    // Fill tapered water channel with seaWash (blends naturally into lake & bay)
    const reversedRight = [...rightBank].reverse();
    ctx.beginPath();
    traceSmoothCurve(ctx, leftBank, false);
    for (const rp of reversedRight) {
      ctx.lineTo(rp.x, rp.y);
    }
    ctx.closePath();
    ctx.fillStyle = p.seaWash;
    ctx.fill();

    // Ink both outer riverbanks cleanly
    ctx.strokeStyle = p.inkSoft;
    ctx.lineWidth = 0.9 * scale;
    ctx.beginPath();
    traceSmoothCurve(ctx, leftBank, false);
    ctx.stroke();

    ctx.beginPath();
    traceSmoothCurve(ctx, rightBank, false);
    ctx.stroke();

    // Subtle curved water wisps inside the wider lower reach
    for (let i = 0; i < 3; i++) {
      const idx = 4 + i;
      const pt = centerPts[Math.min(centerPts.length - 1, idx)] as MapPoint;
      const jx = (rng() - 0.5) * 2.5 * scale;
      this.inkCurve(
        ctx,
        pt.x + jx - 1.5 * scale,
        pt.y - 3 * scale,
        pt.x + jx + 0.8 * scale,
        pt.y,
        pt.x + jx - 0.5 * scale,
        pt.y + 3.5 * scale,
        p.waterLine,
        0.65 * scale,
      );
    }

    // Arched stone bridge where the High Pass Road crosses River Sumi
    const bx = w * 0.454;
    const by = h * 0.42;
    this.inkCurve(
      ctx,
      bx - 7 * scale,
      by + 1 * scale,
      bx,
      by - 4.5 * scale,
      bx + 7 * scale,
      by + 1 * scale,
      p.ink,
      1.35 * scale,
    );
    this.inkCurve(
      ctx,
      bx - 6.5 * scale,
      by + 3.2 * scale,
      bx,
      by - 1.5 * scale,
      bx + 6.5 * scale,
      by + 3.2 * scale,
      p.inkSoft,
      0.95 * scale,
    );
    ctx.restore();
  }

  private drawHillsAndMarshes(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    scale: number,
    p: MapPalette,
    rng: Rng,
  ): void {
    // Amber Downs: soft rolling hillock clusters in central & western plains
    this.drawSoftWash(ctx, w * 0.34, h * 0.47, w * 0.085, h * 0.055, p.hillWash);
    this.drawSoftWash(ctx, w * 0.59, h * 0.46, w * 0.075, h * 0.048, p.hillWash);

    const hillCenters: readonly MapPoint[] = [
      { x: 0.31, y: 0.455 },
      { x: 0.345, y: 0.472 },
      { x: 0.378, y: 0.46 },
      { x: 0.33, y: 0.495 },
      { x: 0.565, y: 0.455 },
      { x: 0.602, y: 0.472 },
      { x: 0.632, y: 0.458 },
      { x: 0.25, y: 0.365 },
      { x: 0.285, y: 0.378 },
    ];

    for (const hc of hillCenters) {
      const hx = hc.x * w;
      const hy = hc.y * h;
      const hw = (14 + rng() * 6) * scale;
      const hh = (6 + rng() * 3) * scale;

      this.inkCurve(
        ctx,
        hx - hw,
        hy,
        hx,
        hy - hh * 1.45,
        hx + hw,
        hy + 0.8 * scale,
        p.inkSoft,
        1.05 * scale,
      );
      // Soft lee-side shading curl
      this.inkCurve(
        ctx,
        hx + hw * 0.12,
        hy - hh * 0.35,
        hx + hw * 0.48,
        hy - hh * 0.08,
        hx + hw * 0.78,
        hy + 1.2 * scale,
        p.hatch,
        0.7 * scale,
      );
    }

    // Coastal marsh reed tufts east of Susu Harbor
    const marshPts: readonly MapPoint[] = [
      { x: 0.565, y: 0.59 },
      { x: 0.588, y: 0.578 },
      { x: 0.612, y: 0.592 },
      { x: 0.58, y: 0.606 },
    ];
    for (const mp of marshPts) {
      const mx = mp.x * w;
      const my = mp.y * h;
      this.inkCurve(
        ctx,
        mx - 6 * scale,
        my + 2 * scale,
        mx,
        my + 1.2 * scale,
        mx + 6 * scale,
        my + 2 * scale,
        p.waterLine,
        0.75 * scale,
      );
      this.inkCurve(
        ctx,
        mx - 2.5 * scale,
        my + 1.5 * scale,
        mx - 3 * scale,
        my - 2.5 * scale,
        mx - 4 * scale,
        my - 4.5 * scale,
        p.inkSoft,
        0.7 * scale,
      );
      this.inkCurve(
        ctx,
        mx + 1.5 * scale,
        my + 1.5 * scale,
        mx + 2.2 * scale,
        my - 2.8 * scale,
        mx + 3.2 * scale,
        my - 4.8 * scale,
        p.inkSoft,
        0.7 * scale,
      );
    }

    // Coastal sea cliffs along Cape Mist (west) and Lantern Point (east)
    for (const [startNx, endNx] of [
      [0.06, 0.14],
      [0.84, 0.93],
    ] as const) {
      const steps = 6;
      for (let i = 0; i <= steps; i++) {
        const nx = startNx + ((endNx - startNx) * i) / steps;
        const cx = nx * w;
        const cy = coastlineYAt(nx) * h;
        const drop = (5 + rng() * 4.5) * scale;
        this.inkCurve(
          ctx,
          cx,
          cy - 1 * scale,
          cx + (rng() - 0.5) * 2 * scale,
          cy + drop * 0.5,
          cx + (rng() - 0.5) * 1.5 * scale,
          cy + drop,
          p.hatch,
          0.85 * scale,
        );
      }
    }

    // Eastern rocky escarpment & scattered lone valley trees
    const scarpPts: MapPoint[] = [
      { x: w * 0.72, y: h * 0.545 },
      { x: w * 0.765, y: h * 0.528 },
      { x: w * 0.815, y: h * 0.54 },
      { x: w * 0.855, y: h * 0.525 },
    ];
    ctx.save();
    ctx.strokeStyle = p.inkSoft;
    ctx.lineWidth = 1.15 * scale;
    ctx.lineCap = "round";
    ctx.beginPath();
    this.traceWobblyPath(ctx, scarpPts, rng, 1.5 * scale);
    ctx.stroke();
    ctx.restore();
    for (let i = 0; i < scarpPts.length - 1; i++) {
      const s1 = scarpPts[i] as MapPoint;
      const s2 = scarpPts[i + 1] as MapPoint;
      const mx = (s1.x + s2.x) * 0.5;
      const my = (s1.y + s2.y) * 0.5;
      this.inkCurve(
        ctx,
        mx,
        my,
        mx + 1 * scale,
        my + 3.5 * scale,
        mx + 2 * scale,
        my + 6.5 * scale,
        p.hatch,
        0.75 * scale,
      );
    }

    // Lone valley trees bridging woods and open plains
    const loneTrees: readonly MapPoint[] = [
      { x: 0.275, y: 0.42 },
      { x: 0.395, y: 0.51 },
      { x: 0.535, y: 0.39 },
      { x: 0.655, y: 0.515 },
      { x: 0.83, y: 0.43 },
    ];
    for (const lt of loneTrees) {
      const tx = lt.x * w;
      const ty = lt.y * h;
      const tr = 4.2 * scale;
      this.inkCurve(ctx, tx - tr, ty, tx, ty - tr * 1.4, tx + tr, ty, p.inkSoft, 0.9 * scale);
      this.inkCurve(ctx, tx, ty, tx, ty + tr * 0.5, tx, ty + tr * 0.85, p.inkSoft, 0.8 * scale);
    }
  }

  private traceWobblyPath(
    ctx: CanvasRenderingContext2D,
    pts: readonly MapPoint[],
    rng: Rng,
    jitter: number,
  ): void {
    const first = pts[0] as MapPoint;
    ctx.moveTo(first.x, first.y);
    for (let i = 1; i < pts.length; i++) {
      const prev = pts[i - 1] as MapPoint;
      const curr = pts[i] as MapPoint;
      const midX = (prev.x + curr.x) * 0.5 + (rng() - 0.5) * jitter;
      const midY = (prev.y + curr.y) * 0.5 + (rng() - 0.5) * jitter;
      ctx.quadraticCurveTo(midX, midY, curr.x, curr.y);
    }
  }

  private drawMountains(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    scale: number,
    p: MapPalette,
    rng: Rng,
  ): void {
    for (const peak of MOUNTAIN_PEAKS) {
      const rxPx = peak.rx * w;
      const ryPx = peak.ry * h;
      const peakX = peak.nx * w + peak.skew * rxPx + (rng() - 0.5) * 3 * scale;
      const peakY = peak.ny * h - ryPx + (rng() - 0.5) * 2 * scale;
      const baseLeftX = peak.nx * w - rxPx;
      const baseRightX = peak.nx * w + rxPx;
      const baseLeftY = peak.ny * h - peak.tiltY * h * 0.5;
      const baseRightY = peak.ny * h + peak.tiltY * h;
      const baseMidY = (baseLeftY + baseRightY) * 0.5;

      // Concave sweeping hand-drawn flanks (steep near summit, flaring out into foothills)
      const leftPts: MapPoint[] = [
        { x: baseLeftX, y: baseLeftY },
        {
          x: baseLeftX + (peakX - baseLeftX) * 0.38,
          y: baseLeftY - ryPx * (0.2 + rng() * 0.08),
        },
        {
          x: baseLeftX + (peakX - baseLeftX) * 0.72,
          y: baseLeftY - ryPx * (0.58 + rng() * 0.08),
        },
        { x: peakX, y: peakY },
      ];

      const rightPts: MapPoint[] = [
        { x: peakX, y: peakY },
        {
          x: peakX + (baseRightX - peakX) * 0.3,
          y: peakY + ryPx * (0.4 + rng() * 0.07),
        },
        {
          x: peakX + (baseRightX - peakX) * 0.65,
          y: peakY + ryPx * (0.76 + rng() * 0.07),
        },
        { x: baseRightX, y: baseRightY },
      ];

      // Optional secondary shoulder crag tucked on the opposite slope
      if (peak.shoulder > 0) {
        const shDir = peak.skew > 0 ? -1 : 1;
        const shX = peakX + shDir * rxPx * 0.44;
        const shY = peakY + ryPx * (1 - peak.shoulder);
        const shOuterX = peakX + shDir * rxPx * 0.88;
        const shOuterY = baseMidY + 2 * scale;
        const shoulderPts: MapPoint[] = [
          { x: peakX + shDir * rxPx * 0.16, y: peakY + ryPx * 0.34 },
          { x: shX, y: shY },
          { x: (shX + shOuterX) * 0.5, y: shY + (shOuterY - shY) * 0.45 },
          { x: shOuterX, y: shOuterY },
        ];

        ctx.save();
        ctx.fillStyle = p.paper;
        ctx.beginPath();
        this.traceWobblyPath(ctx, shoulderPts, rng, 1.4 * scale);
        ctx.lineTo(peakX, baseMidY);
        ctx.closePath();
        ctx.fill();

        ctx.strokeStyle = p.inkSoft;
        ctx.lineWidth = 1.05 * scale;
        ctx.lineCap = "round";
        ctx.beginPath();
        this.traceWobblyPath(ctx, shoulderPts, rng, 1.6 * scale);
        ctx.stroke();
        ctx.restore();
      }

      // Irregular central ridge spine descending with nib wobble
      const spineEndX = peakX + (rng() - 0.5) * rxPx * 0.16;
      const spinePts: MapPoint[] = [
        { x: peakX, y: peakY },
        {
          x: peakX + (0.08 + rng() * 0.08) * rxPx,
          y: peakY + ryPx * 0.28,
        },
        {
          x: peakX + (rng() - 0.35) * rxPx * 0.14,
          y: peakY + ryPx * 0.62,
        },
        { x: spineEndX, y: baseMidY + 1 * scale },
      ];

      // Parchment occlusion fill so nearer ranges sit cleanly in front of distant ones
      ctx.save();
      ctx.fillStyle = p.paper;
      ctx.beginPath();
      this.traceWobblyPath(ctx, leftPts, rng, 1.8 * scale);
      this.traceWobblyPath(ctx, rightPts, rng, 1.8 * scale);
      ctx.closePath();
      ctx.fill();

      // Lee-side (east flank) watercolor shadow wash
      ctx.fillStyle = p.mountainWash;
      ctx.beginPath();
      this.traceWobblyPath(ctx, rightPts, rng, 1.4 * scale);
      for (let i = spinePts.length - 1; i >= 0; i--) {
        const sp = spinePts[i] as MapPoint;
        ctx.lineTo(sp.x, sp.y);
      }
      ctx.closePath();
      ctx.fill();
      ctx.restore();

      // Hand-inked outer flanks & craggy center ridge spine
      ctx.save();
      ctx.strokeStyle = p.ink;
      ctx.lineCap = "round";
      ctx.lineJoin = "round";

      ctx.lineWidth = 1.32 * scale;
      ctx.beginPath();
      this.traceWobblyPath(ctx, leftPts, rng, 2.2 * scale);
      ctx.stroke();

      ctx.beginPath();
      this.traceWobblyPath(ctx, rightPts, rng, 2.2 * scale);
      ctx.stroke();

      ctx.lineWidth = 1.05 * scale;
      ctx.beginPath();
      this.traceWobblyPath(ctx, spinePts, rng, 1.8 * scale);
      ctx.stroke();

      // Short branching crag line on sunlit west flank
      const cragStart = spinePts[1] as MapPoint;
      this.inkCurve(
        ctx,
        cragStart.x - 2 * scale,
        cragStart.y + 1 * scale,
        cragStart.x - rxPx * 0.22,
        cragStart.y + ryPx * 0.08,
        cragStart.x - rxPx * 0.38,
        cragStart.y + ryPx * 0.24,
        p.inkSoft,
        0.78 * scale,
      );

      // Organic pen-inked slope hatching: variable density, length, and curvature
      const hatchCount = Math.max(4, Math.round(peak.ry * 125));
      for (let i = 0; i < hatchCount; i++) {
        const t = 0.08 + ((i + rng() * 0.35) / (hatchCount + 0.5)) * 0.82;
        const spineIdx = Math.min(spinePts.length - 2, Math.floor(t * (spinePts.length - 1)));
        const sA = spinePts[spineIdx] as MapPoint;
        const sB = spinePts[spineIdx + 1] as MapPoint;
        const localT = t * (spinePts.length - 1) - spineIdx;
        const hx1 = sA.x + (sB.x - sA.x) * localT + rng() * 1.5 * scale;
        const hy1 = sA.y + (sB.y - sA.y) * localT;
        const reach = (0.35 + rng() * 0.45) * t;
        const hx2 = hx1 + (baseRightX - hx1) * reach;
        const hy2 = hy1 + (2.4 + rng() * 3.8) * scale;
        this.inkCurve(
          ctx,
          hx1,
          hy1,
          (hx1 + hx2) * 0.5 + (rng() - 0.3) * 2.2 * scale,
          (hy1 + hy2) * 0.5 - (0.6 + rng() * 1.4) * scale,
          hx2,
          hy2,
          p.hatch,
          (0.62 + rng() * 0.25) * scale,
        );
      }

      ctx.restore();
    }
  }

  private drawWoodlands(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    scale: number,
    p: MapPalette,
    rng: Rng,
  ): void {
    for (const region of FOREST_REGIONS) {
      const cx = region.nx * w;
      const cy = region.ny * h;
      const rx = region.rx * w;
      const ry = region.ry * h;
      const localRng = createRng(this.seed * 101 + region.seedOffset);

      // Soft forest watercolor under-wash
      this.drawSoftWash(ctx, cx, cy, rx * 1.22, ry * 1.28, p.forestWash);

      // Billowing scalloped woodland canopy perimeter (Tolkien-style forest border)
      const perimeterPts: MapPoint[] = [];
      for (let i = 0; i < region.lobes; i++) {
        const ang = (i / region.lobes) * Math.PI * 2;
        const radialMod = 0.88 + localRng() * 0.24;
        perimeterPts.push({
          x: cx + Math.cos(ang) * rx * radialMod,
          y: cy + Math.sin(ang) * ry * radialMod,
        });
      }

      ctx.save();
      ctx.fillStyle = p.forestWash;
      ctx.beginPath();
      traceSmoothCurve(ctx, perimeterPts, true);
      ctx.fill();

      // Draw outward-billowing rounded canopy puffs along the perimeter
      ctx.strokeStyle = p.ink;
      ctx.lineWidth = 1.05 * scale;
      ctx.lineCap = "round";
      for (let i = 0; i < perimeterPts.length; i++) {
        const p1 = perimeterPts[i] as MapPoint;
        const p2 = perimeterPts[(i + 1) % perimeterPts.length] as MapPoint;
        const mx = (p1.x + p2.x) * 0.5;
        const my = (p1.y + p2.y) * 0.5;
        const outX = mx - cx;
        const outY = my - cy;
        const outLen = Math.max(1, Math.hypot(outX, outY));
        const puff = (4.8 + localRng() * 2.5) * scale;
        ctx.beginPath();
        ctx.moveTo(p1.x, p1.y);
        ctx.quadraticCurveTo(mx + (outX / outLen) * puff, my + (outY / outLen) * puff, p2.x, p2.y);
        ctx.stroke();
      }

      // Interior rounded tree-crown curls
      for (let i = 0; i < 6; i++) {
        const ang = (i / 6) * Math.PI * 2 + localRng() * 0.6;
        const dist = 0.2 + localRng() * 0.42;
        const tx = cx + Math.cos(ang) * rx * dist;
        const ty = cy + Math.sin(ang) * ry * dist;
        const cr = (5 + rng() * 2.5) * scale;
        this.inkCurve(
          ctx,
          tx - cr,
          ty + cr * 0.2,
          tx,
          ty - cr * 0.85,
          tx + cr,
          ty + cr * 0.2,
          p.inkSoft,
          0.9 * scale,
        );
      }
      ctx.restore();
    }
  }

  private drawRoads(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    scale: number,
    p: MapPalette,
  ): void {
    const hx = HARBOR_ANCHOR.x * w;
    const hy = HARBOR_ANCHOR.y * h;

    // Winding terrain-following roads navigating around downs, marshes, woods, and river bridge
    const primaryRoutes: readonly MapPoint[][] = [
      // Westward Road: arcs south around Amber Downs, threads below Sootwood to Cape Mist
      [
        { x: hx - 8 * scale, y: hy - 2 * scale },
        { x: w * 0.44, y: h * 0.6 },
        { x: w * 0.38, y: h * 0.565 },
        { x: w * 0.32, y: h * 0.535 },
        { x: w * 0.26, y: h * 0.57 },
        { x: w * 0.21, y: h * 0.595 },
        { x: w * 0.15, y: h * 0.58 },
        { x: w * 0.095, y: h * 0.615 },
      ],
      // High Pass Road: follows River Sumi, crosses the arched stone bridge, climbs Ashpeak saddle
      [
        { x: hx - 4 * scale, y: hy - 6 * scale },
        { x: w * 0.455, y: h * 0.56 },
        { x: w * 0.415, y: h * 0.51 },
        { x: w * 0.422, y: h * 0.46 },
        { x: w * 0.45, y: h * 0.425 },
        { x: w * 0.425, y: h * 0.38 },
        { x: w * 0.37, y: h * 0.345 },
        { x: w * 0.315, y: h * 0.305 },
        { x: w * 0.275, y: h * 0.265 },
      ],
      // Eastward Caravan Road: skirts north of Salt Marshes, weaves between Amber Downs & Elder Grove to Lantern Point
      [
        { x: hx + 10 * scale, y: hy - 3 * scale },
        { x: w * 0.545, y: h * 0.555 },
        { x: w * 0.575, y: h * 0.515 },
        { x: w * 0.625, y: h * 0.495 },
        { x: w * 0.675, y: h * 0.465 },
        { x: w * 0.72, y: h * 0.495 },
        { x: w * 0.78, y: h * 0.565 },
        { x: w * 0.84, y: h * 0.575 },
        { x: w * 0.885, y: h * 0.62 },
      ],
    ];

    // Fainter woodland footpath looping around the south-west rim of Sootwood
    const footpath: MapPoint[] = [
      { x: w * 0.32, y: h * 0.535 },
      { x: w * 0.285, y: h * 0.48 },
      { x: w * 0.265, y: h * 0.425 },
      { x: w * 0.24, y: h * 0.375 },
      { x: w * 0.21, y: h * 0.345 },
    ];

    ctx.save();
    ctx.strokeStyle = p.inkSoft;
    ctx.lineWidth = 1.05 * scale;
    ctx.setLineDash([4.5 * scale, 5 * scale]);
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    for (const route of primaryRoutes) {
      ctx.beginPath();
      traceSmoothCurve(ctx, route, false);
      ctx.stroke();
    }

    ctx.strokeStyle = p.inkFaint;
    ctx.lineWidth = 0.85 * scale;
    ctx.setLineDash([2.5 * scale, 4.5 * scale]);
    ctx.beginPath();
    traceSmoothCurve(ctx, footpath, false);
    ctx.stroke();
    ctx.restore();
  }

  private drawLabelWithHalo(
    ctx: CanvasRenderingContext2D,
    text: string,
    x: number,
    y: number,
    font: string,
    color: string,
    haloColor: string,
    scale: number,
  ): void {
    ctx.save();
    ctx.font = font;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.lineJoin = "round";
    ctx.strokeStyle = haloColor;
    ctx.lineWidth = 3.2 * scale;
    ctx.strokeText(text, x, y);
    ctx.fillStyle = color;
    ctx.fillText(text, x, y);
    ctx.restore();
  }

  private drawHarborAndLabels(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    scale: number,
    p: MapPalette,
    rng: Rng,
  ): void {
    const hx = HARBOR_ANCHOR.x * w;
    const hy = HARBOR_ANCHOR.y * h;

    // Curved stone harbor breakwater embracing the cove
    this.inkCurve(
      ctx,
      hx - 24 * scale,
      hy + 6 * scale,
      hx,
      hy + 17 * scale,
      hx + 24 * scale,
      hy + 5 * scale,
      p.ink,
      1.3 * scale,
    );

    // Organic hand-inked waterfront townhouses + spire
    for (const b of HARBOR_BUILDINGS) {
      const bx = hx + b.dx * scale - (b.bw * scale) / 2;
      const by = hy + b.dy * scale - b.bh * scale;
      const bw = b.bw * scale;
      const bh = b.bh * scale;
      const roofH = (b.isSpire ? 8.5 : 5) * scale;
      const wobble = (rng() - 0.5) * 0.8 * scale;

      ctx.save();
      ctx.fillStyle = p.buildingFill;
      ctx.strokeStyle = p.ink;
      ctx.lineWidth = 1.0 * scale;
      ctx.lineJoin = "round";
      ctx.beginPath();
      ctx.moveTo(bx, by + bh);
      ctx.lineTo(bx + wobble, by);
      ctx.lineTo(bx + bw, by);
      ctx.lineTo(bx + bw, by + bh);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = p.buildingRoof;
      ctx.beginPath();
      ctx.moveTo(bx - 1.5 * scale, by);
      ctx.quadraticCurveTo(bx + bw * 0.25, by - roofH * 0.65, bx + bw * 0.5, by - roofH);
      ctx.quadraticCurveTo(bx + bw * 0.75, by - roofH * 0.65, bx + bw + 1.5 * scale, by);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      if (b.isSpire) {
        ctx.fillStyle = p.accent;
        ctx.beginPath();
        ctx.arc(bx + bw * 0.5, by - roofH - 2.2 * scale, 1.9 * scale, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    // Miniature lighthouse on Lantern Point (east headland) with warm accent beacon
    const lhx = w * 0.892;
    const lhy = coastlineYAt(0.892) * h - 2 * scale;
    ctx.save();
    ctx.fillStyle = p.buildingFill;
    ctx.strokeStyle = p.ink;
    ctx.lineWidth = 1.0 * scale;
    ctx.beginPath();
    ctx.moveTo(lhx - 3.2 * scale, lhy);
    ctx.lineTo(lhx - 2 * scale, lhy - 13 * scale);
    ctx.lineTo(lhx + 2 * scale, lhy - 13 * scale);
    ctx.lineTo(lhx + 3.2 * scale, lhy);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = p.accent;
    ctx.beginPath();
    ctx.arc(lhx, lhy - 15 * scale, 2.1 * scale, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // Two miniature curved sailboats resting in Susu Bay
    for (const [bx, by, bs] of [
      [w * 0.42, h * 0.725, 1],
      [w * 0.615, h * 0.745, 0.8],
    ] as const) {
      const k = scale * bs;
      this.inkCurve(ctx, bx - 7 * k, by, bx, by + 4 * k, bx + 7 * k, by, p.inkSoft, 1.05 * k);
      this.inkCurve(
        ctx,
        bx,
        by,
        bx - 3 * k,
        by - 6 * k,
        bx + 1 * k,
        by - 11 * k,
        p.inkSoft,
        0.95 * k,
      );
      this.inkCurve(
        ctx,
        bx + 1 * k,
        by - 11 * k,
        bx + 5 * k,
        by - 5 * k,
        bx + 2 * k,
        by - 1 * k,
        p.inkSoft,
        0.85 * k,
      );
    }

    // Hand-lettered geographic labels with parchment halos
    const titleFont = `italic 600 ${Math.round(13.5 * scale)}px Georgia, "Times New Roman", serif`;
    const regionFont = `italic ${Math.round(11 * scale)}px Georgia, "Times New Roman", serif`;
    const minorFont = `italic ${Math.round(9.5 * scale)}px Georgia, "Times New Roman", serif`;

    this.drawLabelWithHalo(
      ctx,
      "Susu Harbor",
      hx,
      hy + 27 * scale,
      titleFont,
      p.ink,
      p.paper,
      scale,
    );
    this.drawLabelWithHalo(
      ctx,
      "Susu Bay",
      w * 0.5,
      h * 0.77,
      regionFont,
      p.inkSoft,
      p.paper,
      scale,
    );
    this.drawLabelWithHalo(
      ctx,
      "Ashpeak Spine",
      w * 0.28,
      h * 0.145,
      regionFont,
      p.inkSoft,
      p.paper,
      scale,
    );
    this.drawLabelWithHalo(
      ctx,
      "Eastwatch Crags",
      w * 0.66,
      h * 0.145,
      regionFont,
      p.inkSoft,
      p.paper,
      scale,
    );
    this.drawLabelWithHalo(
      ctx,
      "Mirror Tarn",
      w * 0.485,
      h * 0.218,
      minorFont,
      p.inkSoft,
      p.paper,
      scale,
    );
    this.drawLabelWithHalo(ctx, "Sootwood", w * 0.185, h * 0.44, minorFont, p.ink, p.paper, scale);
    this.drawLabelWithHalo(
      ctx,
      "Elder Grove",
      w * 0.685,
      h * 0.385,
      minorFont,
      p.ink,
      p.paper,
      scale,
    );
    this.drawLabelWithHalo(
      ctx,
      "Amber Downs",
      w * 0.315,
      h * 0.435,
      minorFont,
      p.inkSoft,
      p.paper,
      scale,
    );
    this.drawLabelWithHalo(
      ctx,
      "River Sumi",
      w * 0.488,
      h * 0.39,
      minorFont,
      p.inkSoft,
      p.paper,
      scale,
    );
    this.drawLabelWithHalo(
      ctx,
      "Salt Marshes",
      w * 0.59,
      h * 0.625,
      minorFont,
      p.inkSoft,
      p.paper,
      scale,
    );
    this.drawLabelWithHalo(
      ctx,
      "Cape Mist",
      w * 0.105,
      h * 0.715,
      minorFont,
      p.inkSoft,
      p.paper,
      scale,
    );
    this.drawLabelWithHalo(
      ctx,
      "Lantern Point",
      w * 0.89,
      h * 0.695,
      minorFont,
      p.inkSoft,
      p.paper,
      scale,
    );
    this.drawLabelWithHalo(
      ctx,
      "Lantern Isles",
      w * 0.255,
      h * 0.845,
      minorFont,
      p.inkSoft,
      p.paper,
      scale,
    );
  }

  private drawCompassAndScale(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    scale: number,
    p: MapPalette,
  ): void {
    const cx = w * 0.85;
    const cy = h * 0.745;
    const r = Math.max(20, Math.min(w, h) * 0.056);

    ctx.save();
    ctx.translate(cx, cy);

    // Faint cartographic rhumb lines radiating gently around the compass rose in the bay
    ctx.save();
    ctx.strokeStyle = p.inkFaint;
    ctx.lineWidth = 0.65 * scale;
    for (let i = 0; i < 8; i++) {
      const ang = (i / 8) * Math.PI * 2;
      ctx.beginPath();
      ctx.moveTo(Math.cos(ang) * r * 1.15, Math.sin(ang) * r * 1.15);
      ctx.lineTo(Math.cos(ang) * r * 2.55, Math.sin(ang) * r * 2.55);
      ctx.stroke();
    }
    ctx.restore();

    // Concentric outer degree rings
    ctx.strokeStyle = p.inkSoft;
    ctx.lineWidth = 0.9 * scale;
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.82, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.7, 0, Math.PI * 2);
    ctx.stroke();

    for (let i = 0; i < 16; i++) {
      const ang = (i / 16) * Math.PI * 2;
      ctx.beginPath();
      ctx.moveTo(Math.cos(ang) * r * 0.7, Math.sin(ang) * r * 0.7);
      ctx.lineTo(Math.cos(ang) * r * 0.82, Math.sin(ang) * r * 0.82);
      ctx.stroke();
    }

    for (let i = 0; i < 4; i++) {
      const ang = Math.PI * 0.25 + i * Math.PI * 0.5;
      ctx.save();
      ctx.rotate(ang);
      ctx.beginPath();
      ctx.moveTo(0, -r * 0.62);
      ctx.lineTo(r * 0.11, 0);
      ctx.lineTo(0, 0);
      ctx.closePath();
      ctx.fillStyle = p.inkSoft;
      ctx.fill();

      ctx.beginPath();
      ctx.moveTo(0, -r * 0.62);
      ctx.lineTo(-r * 0.11, 0);
      ctx.lineTo(0, 0);
      ctx.closePath();
      ctx.fillStyle = p.paper;
      ctx.fill();
      ctx.strokeStyle = p.ink;
      ctx.lineWidth = 0.75 * scale;
      ctx.stroke();
      ctx.restore();
    }

    for (let i = 0; i < 4; i++) {
      const isNorth = i === 0;
      const tip = isNorth ? r * 1.12 : r * 0.94;
      ctx.save();
      ctx.rotate(i * Math.PI * 0.5);

      ctx.beginPath();
      ctx.moveTo(0, -tip);
      ctx.lineTo(r * 0.16, 0);
      ctx.lineTo(0, 0);
      ctx.closePath();
      ctx.fillStyle = isNorth ? p.accent : p.inkSoft;
      ctx.fill();
      ctx.strokeStyle = p.ink;
      ctx.lineWidth = 0.9 * scale;
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(0, -tip);
      ctx.lineTo(-r * 0.16, 0);
      ctx.lineTo(0, 0);
      ctx.closePath();
      ctx.fillStyle = p.paper;
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    ctx.fillStyle = p.accent;
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.1, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = p.ink;
    ctx.font = `italic 600 ${Math.round(10 * scale)}px Georgia, "Times New Roman", serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "bottom";
    ctx.fillText("N", 0, -r * 1.18);
    ctx.restore();

    // Miniature cartographic scale bar in lower-left sea
    const sx = w * 0.1;
    const sy = h * 0.855;
    const barW = 54 * scale;
    ctx.save();
    ctx.strokeStyle = p.inkSoft;
    ctx.fillStyle = p.inkSoft;
    ctx.lineWidth = 1.0 * scale;
    ctx.beginPath();
    ctx.moveTo(sx, sy - 3 * scale);
    ctx.lineTo(sx, sy + 2 * scale);
    ctx.lineTo(sx + barW, sy + 2 * scale);
    ctx.lineTo(sx + barW, sy - 3 * scale);
    ctx.stroke();
    ctx.fillRect(sx, sy, barW * 0.5, 2 * scale);
    ctx.font = `italic ${Math.round(8.5 * scale)}px Georgia, "Times New Roman", serif`;
    ctx.textAlign = "center";
    ctx.fillText("10 leagues", sx + barW * 0.5, sy - 6 * scale);
    ctx.restore();
  }

  private drawFrameBorder(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    scale: number,
    p: MapPalette,
  ): void {
    const m = Math.max(8, Math.min(w, h) * 0.018);
    const inner = m + 4.5 * scale;

    ctx.save();
    ctx.strokeStyle = p.ink;
    ctx.lineWidth = 1.45 * scale;
    ctx.strokeRect(m, m, w - m * 2, h - m * 2);

    ctx.strokeStyle = p.inkSoft;
    ctx.lineWidth = 0.85 * scale;
    ctx.strokeRect(inner, inner, w - inner * 2, h - inner * 2);

    const cornerSize = inner - m;
    ctx.fillStyle = p.ink;
    ctx.fillRect(m, m, cornerSize, cornerSize);
    ctx.fillRect(w - inner, m, cornerSize, cornerSize);
    ctx.fillRect(m, h - inner, cornerSize, cornerSize);
    ctx.fillRect(w - inner, h - inner, cornerSize, cornerSize);
    ctx.restore();
  }
}
