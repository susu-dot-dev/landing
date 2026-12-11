import { computeHouseLayout } from "./houseLayout";
import { HOUSE_PALETTES, type HousePalette } from "./palettes";
import { createRng, type Rng } from "./prng";
import type {
  HouseController,
  HouseLayout,
  HouseOptions,
  HouseRoomCounts,
  HouseRoomRect,
  HouseStructure,
  PaletteKey,
} from "./types";

interface InkLineOptions {
  color?: string;
  width?: number;
  wobble?: number;
  overshoot?: number;
  alpha?: number;
  doublePass?: boolean;
}

interface HatchingOptions {
  spacing?: number;
  angle?: number;
  color?: string;
  lineWidth?: number;
  cross?: boolean;
}

interface HouseLantern {
  x: number;
  y: number;
  r: number;
  glowR: number;
  phase: number;
  hangingLen: number;
  exterior: boolean;
}

interface ChimneyAnchor {
  x: number;
  y: number;
  phase: number;
}

interface Mote {
  x: number;
  y: number;
  r: number;
  vx: number;
  vy: number;
  phase: number;
}

const LANTERN_GLOW_SIZE = 64;

export class InkHouse implements HouseController {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D | null;
  private paletteKey: PaletteKey;
  private readonly seed: number;
  private reducedMotion: boolean;
  private sandboxCount: number;
  private showAttic: boolean;
  private roomCounts: HouseRoomCounts;
  private viewportHeight: number;
  private readonly frameInterval: number;

  private layout: HouseLayout;
  private dpr = 1;

  private readonly sceneCanvas: HTMLCanvasElement;
  private readonly sceneCtx: CanvasRenderingContext2D | null;
  private readonly lanternGlowCanvas: HTMLCanvasElement;
  private readonly lanternGlowCtx: CanvasRenderingContext2D | null;

  private lanterns: HouseLantern[] = [];
  private chimney: ChimneyAnchor | null = null;
  private motes: Mote[] = [];

  private readonly startTime: number;
  private lastFrameTime = 0;
  private rafId: number | null = null;
  private hidden: boolean;
  private disposed = false;

  private readonly onVisibilityChange: () => void;
  private readonly tick: (now: number) => void;

  constructor(canvas: HTMLCanvasElement, opts: HouseOptions = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d");
    this.paletteKey = opts.palette ?? "sumi";
    this.seed = opts.seed ?? 23;
    this.reducedMotion = opts.reducedMotion ?? false;
    this.sandboxCount = opts.sandboxCount ?? 0;
    this.showAttic = opts.showAttic ?? false;
    this.roomCounts = {
      studioAgentCount: opts.studioAgentCount,
      atticAgentCount: opts.atticAgentCount,
      sandboxMaxAgentCount: opts.sandboxMaxAgentCount,
    };
    this.viewportHeight = opts.viewportHeight ?? window.innerHeight;
    const targetFps = Math.max(1, opts.targetFps ?? 30);
    this.frameInterval = 1000 / targetFps;

    this.sceneCanvas = document.createElement("canvas");
    this.sceneCtx = this.sceneCanvas.getContext("2d");

    this.lanternGlowCanvas = document.createElement("canvas");
    this.lanternGlowCanvas.width = LANTERN_GLOW_SIZE;
    this.lanternGlowCanvas.height = LANTERN_GLOW_SIZE;
    this.lanternGlowCtx = this.lanternGlowCanvas.getContext("2d");

    this.layout = computeHouseLayout(
      window.innerWidth,
      this.viewportHeight,
      this.sandboxCount,
      this.showAttic,
      this.roomCounts,
    );

    this.startTime = performance.now();
    this.hidden = document.hidden;

    this.onVisibilityChange = () => {
      this.hidden = document.hidden;
      this.syncLoop();
    };

    this.tick = (now: number) => {
      this.rafId = null;
      if (!this.shouldRunLoop()) return;
      if (this.lastFrameTime === 0 || now - this.lastFrameTime >= this.frameInterval) {
        this.lastFrameTime = now;
        this.renderFrame(now);
      }
      this.rafId = requestAnimationFrame(this.tick);
    };

    document.addEventListener("visibilitychange", this.onVisibilityChange);

    if (this.ctx) {
      this.buildGlowSprite();
      this.resize(this.viewportHeight);
      this.syncLoop();
    }
  }

  private get palette(): HousePalette {
    return HOUSE_PALETTES[this.paletteKey];
  }

  private shouldRunLoop(): boolean {
    return this.ctx !== null && !this.disposed && !this.reducedMotion && !this.hidden;
  }

  private syncLoop(): void {
    if (this.shouldRunLoop()) {
      if (this.rafId === null) {
        this.lastFrameTime = 0;
        this.rafId = requestAnimationFrame(this.tick);
      }
    } else if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  getLayout(): HouseLayout {
    return this.layout;
  }

  setPalette(key: PaletteKey): void {
    if (this.disposed || !this.ctx) return;
    this.paletteKey = key;
    this.buildGlowSprite();
    this.rebuildScene();
    this.renderFrame(this.reducedMotion ? this.startTime : performance.now());
  }

  setReducedMotion(reduced: boolean): void {
    if (this.disposed || !this.ctx) return;
    this.reducedMotion = reduced;
    this.syncLoop();
    if (reduced) {
      this.renderFrame(this.startTime);
    }
  }

  setStructure(structure: HouseStructure, viewportHeight?: number): HouseLayout {
    this.sandboxCount = structure.sandboxCount;
    this.showAttic = structure.showAttic;
    this.roomCounts = {
      studioAgentCount: structure.studioAgentCount,
      atticAgentCount: structure.atticAgentCount,
      sandboxMaxAgentCount: structure.sandboxMaxAgentCount,
    };
    if (viewportHeight !== undefined) {
      this.viewportHeight = viewportHeight;
    }
    return this.resize(this.viewportHeight);
  }

  resize(viewportHeight?: number): HouseLayout {
    if (viewportHeight !== undefined) {
      this.viewportHeight = viewportHeight;
    }
    const parent = this.canvas.parentElement;
    const measuredW = parent?.clientWidth || window.innerWidth;
    const measuredVh = this.viewportHeight;

    const nextLayout = computeHouseLayout(
      measuredW,
      measuredVh,
      this.sandboxCount,
      this.showAttic,
      this.roomCounts,
    );
    const nextDpr = Math.min(window.devicePixelRatio || 1, 2);

    this.layout = nextLayout;
    this.dpr = nextDpr;

    if (this.disposed || !this.ctx) {
      return this.layout;
    }

    const pxW = Math.round(nextLayout.width * nextDpr);
    const pxH = Math.round(nextLayout.height * nextDpr);

    if (this.canvas.width !== pxW || this.canvas.height !== pxH) {
      this.canvas.width = pxW;
      this.canvas.height = pxH;
      this.canvas.style.width = `${nextLayout.width}px`;
      this.canvas.style.height = `${nextLayout.height}px`;
    }

    if (this.sceneCanvas.width !== pxW || this.sceneCanvas.height !== pxH) {
      this.sceneCanvas.width = pxW;
      this.sceneCanvas.height = pxH;
    }

    this.rebuildScene();
    this.renderFrame(this.reducedMotion ? this.startTime : performance.now());
    return this.layout;
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    document.removeEventListener("visibilitychange", this.onVisibilityChange);
    this.sceneCanvas.width = 0;
    this.sceneCanvas.height = 0;
    this.lanternGlowCanvas.width = 0;
    this.lanternGlowCanvas.height = 0;
  }

  private buildGlowSprite(): void {
    const ctx = this.lanternGlowCtx as CanvasRenderingContext2D;
    const p = this.palette;
    const half = LANTERN_GLOW_SIZE / 2;
    ctx.clearRect(0, 0, LANTERN_GLOW_SIZE, LANTERN_GLOW_SIZE);
    const g = ctx.createRadialGradient(half, half, 1, half, half, half - 1);
    g.addColorStop(0, p.lanternCore);
    g.addColorStop(0.28, p.lanternGlow);
    g.addColorStop(0.62, p.isDark ? "rgba(107, 199, 183, 0.14)" : "rgba(240, 148, 70, 0.14)");
    g.addColorStop(1, "rgba(0, 0, 0, 0)");
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(half, half, half - 1, 0, Math.PI * 2);
    ctx.fill();
  }

  /* ── Hand-inked drawing primitives (same idiom as InkCityscape & InkMap) ── */

  private inkLine(
    ctx: CanvasRenderingContext2D,
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    rng: Rng,
    opts: InkLineOptions,
  ): void {
    const {
      color = this.palette.ink,
      width = 1.35,
      wobble = 0.85,
      overshoot = 1.8,
      alpha = 1,
      doublePass = false,
    } = opts;

    const dx = x2 - x1;
    const dy = y2 - y1;
    const dist = Math.max(0.5, Math.hypot(dx, dy));
    const ux = dx / dist;
    const uy = dy / dist;
    const nx = -uy;
    const ny = ux;

    const sx = x1 - ux * overshoot * (0.4 + rng() * 0.6);
    const sy = y1 - uy * overshoot * (0.4 + rng() * 0.6);
    const ex = x2 + ux * overshoot * (0.4 + rng() * 0.6);
    const ey = y2 + uy * overshoot * (0.4 + rng() * 0.6);
    const steps = Math.max(2, Math.min(26, Math.ceil(dist / 18)));

    const strokeOnce = (wScale: number, aScale: number, wobbleScale: number) => {
      ctx.save();
      ctx.globalAlpha = alpha * aScale;
      ctx.strokeStyle = color;
      ctx.lineWidth = width * wScale;
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      ctx.beginPath();
      ctx.moveTo(sx, sy);
      for (let i = 1; i < steps; i++) {
        const t = i / steps;
        const jitter = (rng() - 0.5) * 2 * wobble * wobbleScale;
        ctx.lineTo(sx + (ex - sx) * t + nx * jitter, sy + (ey - sy) * t + ny * jitter);
      }
      ctx.lineTo(ex, ey);
      ctx.stroke();
      ctx.restore();
    };

    strokeOnce(1, 1, 1);
    if (doublePass) {
      strokeOnce(0.55, 0.42, 1.5);
    }
  }

  private drawHatching(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    w: number,
    h: number,
    rng: Rng,
    opts: HatchingOptions,
  ): void {
    const { spacing = 5.2, angle = 0.68, color = this.palette.hatch, lineWidth = 0.7 } = opts;

    ctx.save();
    ctx.beginPath();
    ctx.rect(x, y, w, h);
    ctx.clip();

    const drawPass = (ang: number, sp: number) => {
      const diag = Math.hypot(w, h);
      const cx = x + w * 0.5;
      const cy = y + h * 0.5;
      const cos = Math.cos(ang);
      const sin = Math.sin(ang);
      const px = -sin;
      const py = cos;

      ctx.strokeStyle = color;
      ctx.lineWidth = lineWidth;
      ctx.lineCap = "round";

      for (let d = -diag * 0.65; d <= diag * 0.65; d += sp) {
        const ox = cx + px * d;
        const oy = cy + py * d;
        const len = diag * 0.6;
        const j1 = (rng() - 0.5) * 1.4;
        const j2 = (rng() - 0.5) * 1.4;
        ctx.beginPath();
        ctx.moveTo(ox - cos * len + j1, oy - sin * len + j2);
        ctx.lineTo(ox + cos * len - j2, oy + sin * len + j1);
        ctx.stroke();
      }
    };

    drawPass(angle, spacing);
    ctx.restore();
  }

  private drawWashCloud(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    rx: number,
    ry: number,
    color: string,
    rng: Rng,
  ): void {
    ctx.save();
    for (let layer = 0; layer < 4; layer++) {
      const ox = (rng() - 0.5) * rx * 0.55;
      const oy = (rng() - 0.5) * ry * 0.45;
      const rrx = rx * (0.55 + rng() * 0.5);
      const rry = ry * (0.45 + rng() * 0.55);
      const grad = ctx.createRadialGradient(cx + ox, cy + oy, rrx * 0.08, cx + ox, cy + oy, rrx);
      grad.addColorStop(0, color);
      grad.addColorStop(0.68, color);
      grad.addColorStop(1, "rgba(0,0,0,0)");
      ctx.save();
      ctx.translate(cx + ox, cy + oy);
      ctx.scale(1, rry / rrx);
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(0, 0, rrx, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
    ctx.restore();
  }

  /* ── Full Scene Construction ── */

  private rebuildScene(): void {
    const ctx = this.sceneCtx as CanvasRenderingContext2D;

    const p = this.palette;
    const L = this.layout;
    const rng = createRng(this.seed * 7919 + 41);

    this.lanterns = [];
    this.chimney = null;
    this.motes = [];

    ctx.save();
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, L.width, L.height);

    // 1. Sky Paper Gradient & Atmospheric Washes
    this.drawSkyAndAtmosphere(ctx, L, p, rng);

    // 2. Distant Misty Mountain Ridges & Neighboring Harbor Roofs
    this.drawDistantLandscape(ctx, L, p, rng);

    // 3. Garden Pine Tree & Side Foliage framing the house
    if (!L.isMobile) {
      this.drawGardenTrees(ctx, L, p, rng);
    }

    // 4. Ground Terrace & Harbor Water Edge below the house
    this.drawGroundAndWater(ctx, L, p, rng);

    // 5. Cutaway House Interior Rooms (Plaster washes, windows, furniture, floorboards)
    this.drawHouseInteriors(ctx, L, p, rng);

    // 6. Cutaway Structural Shell (Thick cross-section walls, timber beams, rafters, knee braces)
    this.drawCutawayTimberFrame(ctx, L, p, rng);

    // 7. Sweeping Hand-Inked Tiled Roof, Upturned Eaves, Chimney & Ridge Ornament
    this.drawTiledRoof(ctx, L, p, rng);

    // 8. Irregular Hand-Inked Stone Foundation Plinth, Steps & Moss Tufts
    this.drawStoneFoundation(ctx, L, p, rng);

    // 9. Atmospheric floating motes in sky & rooms
    for (let i = 0; i < 18; i++) {
      this.motes.push({
        x: rng() * L.width,
        y: L.roofTopY * 0.4 + rng() * (L.foundationY - L.roofTopY * 0.4),
        r: 0.9 + rng() * 1.5,
        vx: (rng() - 0.5) * 5,
        vy: -(2 + rng() * 5),
        phase: rng() * Math.PI * 2,
      });
    }

    ctx.restore();
  }

  private drawSkyAndAtmosphere(
    ctx: CanvasRenderingContext2D,
    L: HouseLayout,
    p: HousePalette,
    rng: Rng,
  ): void {
    const horizonY = L.foundationY + L.foundationH;
    const skyGrad = ctx.createLinearGradient(0, 0, 0, horizonY);
    skyGrad.addColorStop(0, p.skyTop);
    skyGrad.addColorStop(0.55, p.skyMid);
    skyGrad.addColorStop(1, p.skyHorizon);
    ctx.fillStyle = skyGrad;
    ctx.fillRect(0, 0, L.width, L.height);

    // Soft layered ink-wash clouds
    for (let i = 0; i < 9; i++) {
      const cx = rng() * L.width;
      const cy = 40 + rng() * Math.max(220, L.houseY + 120);
      const rx = L.width * (0.11 + rng() * 0.16);
      const ry = 28 + rng() * 44;
      this.drawWashCloud(ctx, cx, cy, rx, ry, p.cloudWash, rng);
    }

    // Subtle moon disc in nocturne
    if (p.isDark && !L.isMobile) {
      const mx = L.width * 0.87;
      const my = Math.max(106, L.roofTopY + 14);
      const halo = ctx.createRadialGradient(mx, my, 4, mx, my, 68);
      halo.addColorStop(0, "rgba(244, 223, 162, 0.24)");
      halo.addColorStop(0.5, "rgba(176, 202, 224, 0.08)");
      halo.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = halo;
      ctx.beginPath();
      ctx.arc(mx, my, 68, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = "rgba(244, 228, 186, 0.72)";
      ctx.beginPath();
      ctx.arc(mx, my, 13, 0, Math.PI * 2);
      ctx.fill();
    }

    // Ink-splatter speckles in outer margins
    ctx.fillStyle = p.inkSoft;
    for (let i = 0; i < 24; i++) {
      const sx = rng() * L.width;
      const sy = rng() * L.foundationY;
      if (sx > L.houseX - 20 && sx < L.houseX + L.houseW + 20) continue;
      ctx.globalAlpha = 0.08 + rng() * 0.12;
      ctx.beginPath();
      ctx.arc(sx, sy, 0.5 + rng() * 1.1, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    // Tiny distant ink birds in upper left or right sky
    if (!L.isMobile) {
      const baseX = L.width * 0.12;
      const baseY = Math.max(104, L.roofTopY + 12);
      ctx.save();
      ctx.strokeStyle = p.inkSoft;
      ctx.lineWidth = 1.05;
      ctx.lineCap = "round";
      for (let i = 0; i < 4; i++) {
        const bx = baseX + (rng() - 0.5) * 76;
        const by = baseY + (rng() - 0.5) * 34;
        const span = 4.5 + rng() * 4;
        ctx.globalAlpha = 0.34 + rng() * 0.28;
        ctx.beginPath();
        ctx.moveTo(bx - span, by + 1.5);
        ctx.quadraticCurveTo(bx - span * 0.4, by - span * 0.45, bx, by);
        ctx.quadraticCurveTo(bx + span * 0.4, by - span * 0.45, bx + span, by + 1.2);
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  private drawDistantLandscape(
    ctx: CanvasRenderingContext2D,
    L: HouseLayout,
    p: HousePalette,
    rng: Rng,
  ): void {
    const baseY = L.foundationY + 6;

    // Far misty ridge (organic multi-sine contour, never jagged triangles)
    ctx.save();
    ctx.fillStyle = p.farHill;
    ctx.beginPath();
    ctx.moveTo(0, baseY);
    const steps = 22;
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const x = t * L.width;
      const ridge =
        Math.sin(t * Math.PI * 2.3 + 0.4) * 34 +
        Math.cos(t * Math.PI * 5.1 + 1.1) * 14 +
        Math.sin(t * Math.PI * 1.1) * 24;
      const y = baseY - 128 - ridge;
      ctx.lineTo(x, y);
    }
    ctx.lineTo(L.width, baseY);
    ctx.closePath();
    ctx.fill();

    // Closer rolling hillside wash
    ctx.fillStyle = p.midHill;
    ctx.beginPath();
    ctx.moveTo(0, baseY);
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const x = t * L.width;
      const hill = Math.cos(t * Math.PI * 2.8 - 0.3) * 20 + Math.sin(t * Math.PI * 6.0 + 0.5) * 8;
      const y = baseY - 66 - hill;
      ctx.lineTo(x, y);
    }
    ctx.lineTo(L.width, baseY);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    // Faint neighboring harbor townhouses peeking on left & right flanks (desktop)
    if (!L.isMobile) {
      const drawNeighborRoof = (nx: number, nw: number, nh: number) => {
        const ny = baseY - nh;
        ctx.save();
        ctx.fillStyle = p.neighborFill;
        ctx.fillRect(nx, ny, nw, nh);
        ctx.fillStyle = p.neighborWash;
        ctx.fillRect(nx + nw * 0.55, ny, nw * 0.45, nh);

        // Curved eave silhouette
        ctx.fillStyle = p.neighborWash;
        ctx.beginPath();
        ctx.moveTo(nx - 8, ny + 2);
        ctx.quadraticCurveTo(nx + nw * 0.5, ny - 22, nx + nw + 8, ny + 2);
        ctx.closePath();
        ctx.fill();

        this.inkLine(ctx, nx - 8, ny + 2, nx + nw * 0.5, ny - 14, rng, {
          color: p.inkSoft,
          width: 1.0,
          alpha: 0.45,
        });
        this.inkLine(ctx, nx + nw * 0.5, ny - 14, nx + nw + 8, ny + 2, rng, {
          color: p.inkSoft,
          width: 1.0,
          alpha: 0.45,
        });
        this.inkLine(ctx, nx, ny, nx, baseY, rng, {
          color: p.inkSoft,
          width: 0.85,
          alpha: 0.36,
        });
        this.inkLine(ctx, nx + nw, ny, nx + nw, baseY, rng, {
          color: p.inkSoft,
          width: 0.85,
          alpha: 0.36,
        });
        ctx.restore();
      };

      if (L.houseX > 70) {
        drawNeighborRoof(Math.max(-10, L.houseX - 132), 72, 118);
        drawNeighborRoof(Math.max(-18, L.houseX - 78), 58, 86);
      }
      const rightStart = L.houseX + L.houseW + 24;
      if (L.width - rightStart > 55) {
        drawNeighborRoof(rightStart + 18, 66, 98);
        drawNeighborRoof(rightStart + 68, 76, 134);
      }
    }
  }

  private drawGardenTrees(
    ctx: CanvasRenderingContext2D,
    L: HouseLayout,
    p: HousePalette,
    rng: Rng,
  ): void {
    const baseY = L.foundationY + 4;
    // Gnarled pine/camphor tree on left flank if there's breathing room
    if (L.houseX > 65) {
      const tx = L.houseX - 38;
      const trunkTopY = baseY - 126;

      ctx.save();
      // Organic curved trunk
      ctx.strokeStyle = p.timberDark;
      ctx.lineWidth = 7;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(tx - 6, baseY);
      ctx.quadraticCurveTo(tx + 4, baseY - 52, tx - 8, trunkTopY + 18);
      ctx.quadraticCurveTo(tx - 14, trunkTopY, tx - 2, trunkTopY - 12);
      ctx.stroke();

      // Secondary reaching bough toward house eaves
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(tx - 2, baseY - 76);
      ctx.quadraticCurveTo(tx + 18, baseY - 94, tx + 34, baseY - 98);
      ctx.stroke();

      // Ink contour on trunk
      this.inkLine(ctx, tx - 9, baseY, tx - 11, trunkTopY + 14, rng, {
        width: 1.15,
        alpha: 0.72,
      });

      // Billowing layered sumi-e foliage pads
      const pads = [
        { cx: tx - 22, cy: trunkTopY + 10, rx: 38, ry: 17 },
        { cx: tx + 10, cy: trunkTopY - 8, rx: 34, ry: 15 },
        { cx: tx - 8, cy: trunkTopY - 22, rx: 28, ry: 13 },
        { cx: tx + 26, cy: baseY - 96, rx: 26, ry: 12 },
      ];
      for (const pad of pads) {
        ctx.fillStyle = p.foliageFill;
        ctx.beginPath();
        ctx.ellipse(pad.cx, pad.cy, pad.rx, pad.ry, -0.06, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = p.foliageShadow;
        ctx.beginPath();
        ctx.ellipse(
          pad.cx + 4,
          pad.cy + pad.ry * 0.32,
          pad.rx * 0.82,
          pad.ry * 0.56,
          0,
          0,
          Math.PI * 2,
        );
        ctx.fill();

        // Hand-inked scalloped upper canopy contour
        ctx.strokeStyle = p.inkSoft;
        ctx.lineWidth = 1.05;
        ctx.beginPath();
        ctx.arc(pad.cx, pad.cy, pad.rx * 0.92, Math.PI * 1.12, Math.PI * 1.88);
        ctx.stroke();
      }
      ctx.restore();
    }

    // Small bamboo/garden shrub on right flank
    const rightSpace = L.width - (L.houseX + L.houseW);
    if (rightSpace > 60) {
      const bx = L.houseX + L.houseW + 28;
      ctx.save();
      for (let i = 0; i < 3; i++) {
        const sx = bx + i * 9;
        const sh = 74 + rng() * 44;
        this.inkLine(ctx, sx, baseY, sx + (rng() - 0.5) * 10, baseY - sh, rng, {
          color: p.inkSoft,
          width: 1.8,
          alpha: 0.6,
        });
        // Leaf cluster
        ctx.fillStyle = p.foliageFill;
        ctx.beginPath();
        ctx.ellipse(sx + 4, baseY - sh + 12, 16, 8, -0.25, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
  }

  private drawGroundAndWater(
    ctx: CanvasRenderingContext2D,
    L: HouseLayout,
    p: HousePalette,
    rng: Rng,
  ): void {
    const groundY = L.foundationY + L.foundationH - 4;

    // Ground ink wash band
    const groundGrad = ctx.createLinearGradient(0, groundY - 12, 0, L.height);
    groundGrad.addColorStop(0, p.groundWash);
    groundGrad.addColorStop(0.45, p.waterTop);
    groundGrad.addColorStop(1, p.waterTop);
    ctx.fillStyle = groundGrad;
    ctx.fillRect(0, groundY - 8, L.width, L.height - groundY + 8);

    // Subtle hand-inked horizon / terrace line extending beyond foundation
    this.inkLine(ctx, 0, groundY, L.houseX - 18, groundY + 2, rng, {
      color: p.inkSoft,
      width: 1.25,
      alpha: 0.55,
    });
    this.inkLine(ctx, L.houseX + L.houseW + 18, groundY + 2, L.width, groundY, rng, {
      color: p.inkSoft,
      width: 1.25,
      alpha: 0.55,
    });

    // Gentle still-water ink ripple strokes at very bottom
    const rippleY = groundY + 22;
    for (let i = 0; i < 14; i++) {
      const rx = rng() * (L.width - 80) + 20;
      const ry = rippleY + rng() * Math.max(12, L.height - rippleY - 10);
      const rw = 24 + rng() * 58;
      this.inkLine(ctx, rx, ry, rx + rw, ry, rng, {
        color: p.waterStroke,
        width: 0.9,
        wobble: 0.5,
        overshoot: 0.5,
        alpha: 0.45,
      });
    }
  }

  private drawHouseInteriors(
    ctx: CanvasRenderingContext2D,
    L: HouseLayout,
    p: HousePalette,
    rng: Rng,
  ): void {
    // Soft exterior drop shadow behind the whole house mass
    ctx.save();
    ctx.fillStyle = p.roofShadow;
    ctx.globalAlpha = 0.22;
    ctx.fillRect(L.houseX + 7, L.houseY + 6, L.houseW, L.houseH);
    ctx.restore();

    if (L.attic) {
      this.drawAtticInterior(ctx, L.attic, p, rng);
    }

    this.drawStudioInterior(ctx, L.studio, L.isMobile, p, rng);

    L.sandboxes.forEach((rect, idx) => {
      this.drawSandboxInterior(ctx, rect, idx, L.isMobile, p, rng);
    });
  }

  private drawRoomBackdrop(
    ctx: CanvasRenderingContext2D,
    rect: HouseRoomRect,
    wallColor: string,
    p: HousePalette,
    rng: Rng,
  ): void {
    // Base plaster watercolor wash
    ctx.fillStyle = wallColor;
    ctx.fillRect(rect.x, rect.y, rect.w, rect.h);

    // Top ceiling shadow cast by floor beam above
    const topShade = ctx.createLinearGradient(0, rect.y, 0, rect.y + 34);
    topShade.addColorStop(0, p.interiorShade);
    topShade.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = topShade;
    ctx.fillRect(rect.x, rect.y, rect.w, 34);

    // Subtle side corner shadow washes
    const leftShade = ctx.createLinearGradient(rect.x, 0, rect.x + 28, 0);
    leftShade.addColorStop(0, p.interiorShade);
    leftShade.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = leftShade;
    ctx.fillRect(rect.x, rect.y, 28, rect.h);

    const rightShade = ctx.createLinearGradient(rect.x + rect.w, 0, rect.x + rect.w - 28, 0);
    rightShade.addColorStop(0, p.interiorShade);
    rightShade.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = rightShade;
    ctx.fillRect(rect.x + rect.w - 28, rect.y, 28, rect.h);

    // Corner hatching for authentic ink depth
    this.drawHatching(ctx, rect.x + 1, rect.y + 1, 14, rect.h - 24, rng, {
      spacing: 6.5,
      color: p.hatch,
      lineWidth: 0.45,
    });
    this.drawHatching(ctx, rect.x + rect.w - 15, rect.y + 1, 14, rect.h - 24, rng, {
      spacing: 6.5,
      angle: -0.68,
      color: p.hatch,
      lineWidth: 0.45,
    });

    // Subtle lower-wall timber wainscoting (chair rail + vertical tongue-and-groove hints)
    const floorH = 26;
    const floorY = rect.y + rect.h - floorH;
    const wainscotH = Math.min(48, Math.round(rect.h * 0.24));
    const wainscotY = floorY - wainscotH;
    ctx.fillStyle = p.interiorShade;
    ctx.globalAlpha = 0.42;
    ctx.fillRect(rect.x, wainscotY, rect.w, wainscotH);
    ctx.globalAlpha = 1;
    this.inkLine(ctx, rect.x, wainscotY, rect.x + rect.w, wainscotY, rng, {
      color: p.propInk,
      width: 0.9,
      alpha: 0.55,
      overshoot: 0.2,
    });
    const panelStep = 28;
    for (let px = rect.x + panelStep; px < rect.x + rect.w - 10; px += panelStep) {
      this.inkLine(ctx, px, wainscotY + 1, px, floorY - 1, rng, {
        color: p.propInk,
        width: 0.5,
        alpha: 0.26,
        overshoot: 0,
      });
    }

    // Warm wooden floorboard deck at bottom of room
    ctx.fillStyle = p.floorWood;
    ctx.fillRect(rect.x, floorY, rect.w, floorH);

    // Shadow right along baseboard where wall meets floor
    const baseShade = ctx.createLinearGradient(0, floorY, 0, floorY + 12);
    baseShade.addColorStop(0, p.floorShadow);
    baseShade.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = baseShade;
    ctx.fillRect(rect.x, floorY, rect.w, 12);

    // Baseboard line
    this.inkLine(ctx, rect.x, floorY, rect.x + rect.w, floorY, rng, {
      color: p.propInk,
      width: 1.15,
      overshoot: 0.4,
    });

    // Perspective floorboard plank lines
    const plankCount = Math.max(5, Math.floor(rect.w / 54));
    const midX = rect.x + rect.w * 0.5;
    for (let i = 1; i < plankCount; i++) {
      const px = rect.x + (rect.w * i) / plankCount;
      const spread = (px - midX) * 0.14;
      this.inkLine(ctx, px, floorY, px + spread, rect.y + rect.h, rng, {
        color: p.propInk,
        width: 0.7,
        alpha: 0.5,
        overshoot: 0.2,
      });
    }
  }

  /** Hand-inked arched timber sash window with subtle sky wash & hillside silhouette. */
  private drawArchedWindow(
    ctx: CanvasRenderingContext2D,
    wx: number,
    wy: number,
    ww: number,
    wh: number,
    cols: number,
    p: HousePalette,
    rng: Rng,
  ): void {
    const archR = Math.min(ww * 0.5, wh * 0.28);
    const springY = wy + archR;

    ctx.save();
    ctx.beginPath();
    ctx.moveTo(wx, wy + wh);
    ctx.lineTo(wx, springY);
    ctx.quadraticCurveTo(wx, wy, wx + ww * 0.5, wy);
    ctx.quadraticCurveTo(wx + ww, wy, wx + ww, springY);
    ctx.lineTo(wx + ww, wy + wh);
    ctx.closePath();

    // Sky fill + faint distant hill inside pane
    ctx.fillStyle = p.windowSky;
    ctx.fill();

    ctx.save();
    ctx.clip();
    ctx.fillStyle = p.farHill;
    ctx.beginPath();
    ctx.moveTo(wx, wy + wh);
    ctx.quadraticCurveTo(wx + ww * 0.42, wy + wh * 0.58, wx + ww, wy + wh * 0.78);
    ctx.lineTo(wx + ww, wy + wh);
    ctx.closePath();
    ctx.fill();

    // Subtle interior shadow under the arch reveal
    this.drawHatching(ctx, wx, wy, ww, archR * 0.65, rng, {
      spacing: 6,
      color: p.hatch,
      lineWidth: 0.45,
    });

    // Mullions
    for (let c = 1; c < cols; c++) {
      const lx = wx + (ww * c) / cols;
      this.inkLine(ctx, lx, wy, lx, wy + wh, rng, {
        color: p.propInk,
        width: 0.85,
        overshoot: 0.2,
      });
    }
    this.inkLine(
      ctx,
      wx,
      springY + (wh - archR) * 0.45,
      wx + ww,
      springY + (wh - archR) * 0.45,
      rng,
      {
        color: p.propInk,
        width: 0.85,
        overshoot: 0.2,
      },
    );
    ctx.restore();

    // Hand-inked outer arch & frame
    ctx.strokeStyle = p.propInk;
    ctx.lineWidth = 1.45;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(wx, wy + wh);
    ctx.lineTo(wx, springY);
    ctx.quadraticCurveTo(wx, wy, wx + ww * 0.5, wy);
    ctx.quadraticCurveTo(wx + ww, wy, wx + ww, springY);
    ctx.lineTo(wx + ww, wy + wh);
    ctx.stroke();

    // Protruding wooden windowsill
    this.inkLine(ctx, wx - 4, wy + wh, wx + ww + 4, wy + wh, rng, {
      color: p.propInk,
      width: 1.9,
      overshoot: 1.5,
    });
    this.inkLine(ctx, wx - 3, wy + wh + 3, wx + ww + 3, wy + wh + 3, rng, {
      color: p.propInk,
      width: 0.85,
      alpha: 0.6,
      overshoot: 0.5,
    });
    ctx.restore();
  }

  private drawAtticInterior(
    ctx: CanvasRenderingContext2D,
    rect: HouseRoomRect,
    p: HousePalette,
    rng: Rng,
  ): void {
    this.drawRoomBackdrop(ctx, rect, p.atticWall, p, rng);

    // Sloped attic timber rafters from upper corners
    const rafterInset = Math.min(86, rect.w * 0.16);
    this.inkLine(ctx, rect.x, rect.y + 44, rect.x + rafterInset, rect.y, rng, {
      color: p.propInk,
      width: 1.7,
    });
    this.inkLine(ctx, rect.x + rect.w, rect.y + 44, rect.x + rect.w - rafterInset, rect.y, rng, {
      color: p.propInk,
      width: 1.7,
    });

    // Small arched gable dormer window in center
    const winW = 48;
    const winH = 54;
    this.drawArchedWindow(
      ctx,
      rect.x + rect.w * 0.5 - winW * 0.5,
      rect.y + 42,
      winW,
      winH,
      2,
      p,
      rng,
    );

    // Stacked archive crates on far right
    const floorY = rect.y + rect.h - 26;
    if (rect.w > 340) {
      const drawCrate = (x: number, y: number, w: number, h: number) => {
        ctx.fillStyle = p.propFill;
        ctx.fillRect(x, y, w, h);
        this.inkLine(ctx, x, y, x + w, y, rng, { color: p.propInk, width: 1 });
        this.inkLine(ctx, x + w, y, x + w, y + h, rng, { color: p.propInk, width: 1 });
        this.inkLine(ctx, x, y, x, y + h, rng, { color: p.propInk, width: 1 });
        this.inkLine(ctx, x + 3, y + 3, x + w - 3, y + h - 3, rng, {
          color: p.propInk,
          width: 0.7,
          alpha: 0.55,
        });
      };
      drawCrate(rect.x + rect.w - 64, floorY - 28, 36, 28);
      drawCrate(rect.x + rect.w - 58, floorY - 48, 24, 20);
    }

    // Dim single hanging lantern tucked clear of header
    this.lanterns.push({
      x: rect.x + rect.w * 0.72,
      y: rect.y + 52,
      r: 3.4,
      glowR: 50,
      phase: rng() * Math.PI * 2,
      hangingLen: 36,
      exterior: false,
    });
  }

  private drawStudioInterior(
    ctx: CanvasRenderingContext2D,
    rect: HouseRoomRect,
    isMobile: boolean,
    p: HousePalette,
    rng: Rng,
  ): void {
    this.drawRoomBackdrop(ctx, rect, p.studioWall, p, rng);

    const floorY = rect.y + rect.h - 26;

    // Two wide arched timber studio windows on left and right
    const winW = isMobile ? 64 : 104;
    const winH = isMobile ? 74 : 92;
    const winY = rect.y + 58;
    const winPositions = isMobile
      ? [rect.x + 16, rect.x + rect.w - winW - 16]
      : [rect.x + 42, rect.x + rect.w - winW - 72];

    for (const wx of winPositions) {
      this.drawArchedWindow(ctx, wx, winY, winW, winH, isMobile ? 2 : 3, p, rng);
    }

    // Center studio props: bookshelf, hanging ink scroll, drafting table, and wooden stairs
    const centerX = rect.x + rect.w * 0.5;
    if (!isMobile) {
      // Wooden bookshelf left of center
      const shelfX = centerX - 156;
      const shelfW = 56;
      const shelfH = 88;
      const shelfY = floorY - shelfH;
      ctx.fillStyle = p.propFill;
      ctx.fillRect(shelfX, shelfY, shelfW, shelfH);
      this.inkLine(ctx, shelfX, shelfY, shelfX + shelfW, shelfY, rng, {
        color: p.propInk,
        width: 1.25,
      });
      this.inkLine(ctx, shelfX, shelfY, shelfX, floorY, rng, { color: p.propInk, width: 1.2 });
      this.inkLine(ctx, shelfX + shelfW, shelfY, shelfX + shelfW, floorY, rng, {
        color: p.propInk,
        width: 1.2,
      });
      for (let s = 1; s <= 3; s++) {
        const sy = shelfY + (shelfH * s) / 4;
        this.inkLine(ctx, shelfX, sy, shelfX + shelfW, sy, rng, {
          color: p.propInk,
          width: 0.95,
          overshoot: 0.2,
        });
        for (let b = 0; b < 5; b++) {
          const bx = shelfX + 6 + b * 9;
          const bh = 11 + rng() * 6;
          this.inkLine(ctx, bx, sy - 1, bx + (rng() - 0.5) * 2, sy - bh, rng, {
            color: p.propInk,
            width: 1.5,
            alpha: 0.5,
            overshoot: 0,
          });
        }
      }

      // Hanging wall scroll in center
      const scrollX = centerX - 24;
      const scrollY = rect.y + 58;
      ctx.fillStyle = p.propFill;
      ctx.fillRect(scrollX, scrollY, 48, 60);
      this.inkLine(ctx, scrollX - 4, scrollY, scrollX + 52, scrollY, rng, {
        color: p.propInk,
        width: 1.8,
      });
      this.inkLine(ctx, scrollX - 4, scrollY + 60, scrollX + 52, scrollY + 60, rng, {
        color: p.propInk,
        width: 1.8,
      });
      this.inkLine(ctx, scrollX, scrollY, scrollX, scrollY + 60, rng, {
        color: p.propInk,
        width: 0.8,
      });
      this.inkLine(ctx, scrollX + 48, scrollY, scrollX + 48, scrollY + 60, rng, {
        color: p.propInk,
        width: 0.8,
      });
      // Delicate brush mountain silhouette inside scroll
      ctx.save();
      ctx.strokeStyle = p.propInk;
      ctx.globalAlpha = 0.5;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(scrollX + 10, scrollY + 46);
      ctx.quadraticCurveTo(scrollX + 20, scrollY + 20, scrollX + 30, scrollY + 38);
      ctx.quadraticCurveTo(scrollX + 35, scrollY + 28, scrollX + 40, scrollY + 44);
      ctx.stroke();
      ctx.restore();

      // Drafting table right of center
      const deskX = centerX + 58;
      const deskW = 94;
      const deskY = floorY - 38;
      ctx.fillStyle = p.propFill;
      ctx.fillRect(deskX, deskY, deskW, 8);
      this.inkLine(ctx, deskX - 3, deskY, deskX + deskW + 3, deskY, rng, {
        color: p.propInk,
        width: 1.5,
      });
      this.inkLine(ctx, deskX + 8, deskY + 8, deskX + 8, floorY, rng, {
        color: p.propInk,
        width: 1.3,
      });
      this.inkLine(ctx, deskX + deskW - 8, deskY + 8, deskX + deskW - 8, floorY, rng, {
        color: p.propInk,
        width: 1.3,
      });
      this.inkLine(ctx, deskX + 8, floorY - 12, deskX + deskW - 8, floorY - 12, rng, {
        color: p.propInk,
        width: 0.9,
      });

      // Wooden workshop ladder on far right connecting stories
      const ladX = rect.x + rect.w - 42;
      const ladTopY = rect.y + 62;
      this.inkLine(ctx, ladX, ladTopY, ladX - 8, floorY, rng, { color: p.propInk, width: 1.5 });
      this.inkLine(ctx, ladX + 18, ladTopY, ladX + 10, floorY, rng, {
        color: p.propInk,
        width: 1.5,
      });
      for (let r = 0; r < 6; r++) {
        const t = (r + 0.6) / 6.5;
        const ry = ladTopY + (floorY - ladTopY) * t;
        const rx = ladX - 8 * t;
        this.inkLine(ctx, rx, ry, rx + 18, ry, rng, {
          color: p.propInk,
          width: 1.15,
          overshoot: 0.3,
        });
      }
    }

    // Warm hanging studio lanterns positioned cleanly below the room header
    const lanternPositions = isMobile
      ? [rect.x + rect.w * 0.5]
      : [rect.x + rect.w * 0.35, rect.x + rect.w * 0.68];
    for (const lx of lanternPositions) {
      this.lanterns.push({
        x: lx,
        y: rect.y + 56,
        r: 4.3,
        glowR: isMobile ? 60 : 80,
        phase: rng() * Math.PI * 2,
        hangingLen: 42,
        exterior: false,
      });
    }
  }

  private drawSandboxInterior(
    ctx: CanvasRenderingContext2D,
    rect: HouseRoomRect,
    index: number,
    isMobile: boolean,
    p: HousePalette,
    rng: Rng,
  ): void {
    this.drawRoomBackdrop(ctx, rect, p.sandboxWall, p, rng);

    const floorY = rect.y + rect.h - 26;

    // Arched enclosed chamber window (visually distinct from studio windows)
    const winW = isMobile ? 48 : 56;
    const winH = isMobile ? 60 : 66;
    const winX = index % 2 === 0 ? rect.x + rect.w - winW - 28 : rect.x + 28;
    const winY = rect.y + 60;
    this.drawArchedWindow(ctx, winX, winY, winW, winH, 2, p, rng);

    // Sturdy workshop bench & wall shelf on the opposite side of the window
    const benchOnLeft = index % 2 === 0;
    const benchW = Math.min(88, rect.w * 0.3);
    const benchX = benchOnLeft ? rect.x + 22 : rect.x + rect.w - benchW - 22;
    const benchY = floorY - 34;

    ctx.fillStyle = p.propFill;
    ctx.fillRect(benchX, benchY, benchW, 7);
    this.inkLine(ctx, benchX - 2, benchY, benchX + benchW + 2, benchY, rng, {
      color: p.propInk,
      width: 1.4,
    });
    this.inkLine(ctx, benchX + 6, benchY + 7, benchX + 6, floorY, rng, {
      color: p.propInk,
      width: 1.2,
    });
    this.inkLine(ctx, benchX + benchW - 6, benchY + 7, benchX + benchW - 6, floorY, rng, {
      color: p.propInk,
      width: 1.2,
    });

    // Hanging wall shelf above bench
    const shelfY = benchY - 36;
    this.inkLine(ctx, benchX + 4, shelfY, benchX + benchW - 4, shelfY, rng, {
      color: p.propInk,
      width: 1.2,
    });
    ctx.fillStyle = p.propFill;
    ctx.fillRect(benchX + 12, shelfY - 12, 8, 12);
    ctx.fillRect(benchX + 26, shelfY - 9, 10, 9);

    // Warm chamber lantern hanging cleanly below the room header
    this.lanterns.push({
      x: rect.x + rect.w * 0.5,
      y: rect.y + 56,
      r: 3.9,
      glowR: 68,
      phase: rng() * Math.PI * 2,
      hangingLen: 40,
      exterior: false,
    });
  }

  private drawCutawayTimberFrame(
    ctx: CanvasRenderingContext2D,
    L: HouseLayout,
    p: HousePalette,
    rng: Rng,
  ): void {
    const wt = L.wallThickness;
    const bt = L.beamThickness;

    const drawSolidTimberRect = (
      x: number,
      y: number,
      w: number,
      h: number,
      isHorizontal: boolean,
    ) => {
      ctx.fillStyle = isHorizontal ? p.timberDark : p.wallCut;
      ctx.fillRect(x, y, w, h);

      if (isHorizontal) {
        // Subtle timber highlight edge on top
        ctx.fillStyle = p.timberMid;
        ctx.fillRect(x, y, w, Math.max(3, h * 0.3));
      } else {
        // Cutaway plaster/masonry cross-hatching
        this.drawHatching(ctx, x + 1, y + 1, w - 2, h - 2, rng, {
          spacing: 5.5,
          angle: 0.72,
          color: p.hatch,
          lineWidth: 0.65,
        });
      }

      this.inkLine(ctx, x, y, x + w, y, rng, { width: 1.5, doublePass: isHorizontal });
      this.inkLine(ctx, x, y + h, x + w, y + h, rng, { width: 1.5 });
      this.inkLine(ctx, x, y, x, y + h, rng, { width: 1.5, doublePass: !isHorizontal });
      this.inkLine(ctx, x + w, y, x + w, y + h, rng, { width: 1.5 });
    };

    // Left & right thick outer cutaway walls
    drawSolidTimberRect(L.houseX, L.houseY, wt, L.houseH, false);
    drawSolidTimberRect(L.houseX + L.houseW - wt, L.houseY, wt, L.houseH, false);

    // Horizontal story beams between floors
    const beamYs: number[] = [];
    if (L.attic) {
      beamYs.push(L.attic.y + L.attic.h);
    }
    beamYs.push(L.studio.y + L.studio.h);

    // Track distinct ground-floor row bottoms
    const seenRowBottoms = new Set<number>();
    for (const sbx of L.sandboxes) {
      const bottom = sbx.y + sbx.h;
      if (!seenRowBottoms.has(bottom)) {
        seenRowBottoms.add(bottom);
        beamYs.push(bottom);
      }
    }

    for (const by of beamYs) {
      // Beams protrude slightly past the outer walls like traditional timber beam ends
      const protrude = L.isMobile ? 4 : 8;
      drawSolidTimberRect(L.houseX - protrude, by, L.houseW + protrude * 2, bt, true);

      // Small mortise beam-end detail on left & right protrusions
      if (!L.isMobile) {
        this.inkLine(ctx, L.houseX - protrude + 2, by + bt * 0.5, L.houseX, by + bt * 0.5, rng, {
          width: 1.0,
          alpha: 0.7,
        });
        this.inkLine(
          ctx,
          L.houseX + L.houseW,
          by + bt * 0.5,
          L.houseX + L.houseW + protrude - 2,
          by + bt * 0.5,
          rng,
          { width: 1.0, alpha: 0.7 },
        );
      }
    }

    // Vertical partition walls between adjacent sandboxes in the same row
    for (let i = 0; i < L.sandboxes.length - 1; i++) {
      const curr = L.sandboxes[i] as HouseRoomRect;
      const next = L.sandboxes[i + 1] as HouseRoomRect;
      if (curr.y === next.y) {
        const px = curr.x + curr.w;
        const pw = next.x - px;
        drawSolidTimberRect(px, curr.y, pw, curr.h, false);
      }
    }

    // Diagonal timber knee-braces in upper corners of every room (signature Ghibli/Japanese timber craft)
    const drawCornerBraces = (rect: HouseRoomRect) => {
      const brace = L.isMobile ? 14 : 20;
      const drawBrace = (x1: number, y1: number, x2: number, y2: number) => {
        ctx.save();
        ctx.strokeStyle = p.timberDark;
        ctx.lineWidth = L.isMobile ? 3.5 : 4.5;
        ctx.lineCap = "round";
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.stroke();
        ctx.restore();
        this.inkLine(ctx, x1, y1, x2, y2, rng, { width: 1.1, overshoot: 0.3 });
      };
      drawBrace(rect.x, rect.y + brace, rect.x + brace, rect.y);
      drawBrace(rect.x + rect.w - brace, rect.y, rect.x + rect.w, rect.y + brace);
    };

    if (L.attic) drawCornerBraces(L.attic);
    drawCornerBraces(L.studio);
    for (const sbx of L.sandboxes) {
      drawCornerBraces(sbx);
    }
  }

  private drawTiledRoof(
    ctx: CanvasRenderingContext2D,
    L: HouseLayout,
    p: HousePalette,
    rng: Rng,
  ): void {
    const overhang = L.isMobile ? 18 : 42;
    const leftX = L.houseX - overhang;
    const rightX = L.houseX + L.houseW + overhang;
    const eaveY = L.houseY + 4;
    const ridgeY = L.roofTopY + 14;
    const midX = L.houseX + L.houseW * 0.5;
    const ridgeHalfW = L.houseW * 0.24;

    // 1. Brick & Plaster Chimney on the right roof slope
    const chimW = L.isMobile ? 22 : 30;
    const chimH = L.isMobile ? 42 : 56;
    const chimX = L.houseX + L.houseW * 0.76;
    const chimTopY = ridgeY - 6;

    ctx.save();
    ctx.fillStyle = p.wallCut;
    ctx.fillRect(chimX, chimTopY, chimW, chimH);
    ctx.fillStyle = p.roofShadow;
    ctx.fillRect(chimX + chimW * 0.58, chimTopY, chimW * 0.42, chimH);
    this.drawHatching(ctx, chimX + chimW * 0.54, chimTopY + 4, chimW * 0.44, chimH - 6, rng, {
      spacing: 4.5,
      color: p.hatch,
      lineWidth: 0.65,
    });
    // Chimney cap
    ctx.fillStyle = p.roofFill;
    ctx.fillRect(chimX - 4, chimTopY - 5, chimW + 8, 7);
    this.inkLine(ctx, chimX - 4, chimTopY - 5, chimX + chimW + 4, chimTopY - 5, rng, {
      width: 1.6,
      doublePass: true,
    });
    this.inkLine(ctx, chimX - 4, chimTopY + 2, chimX + chimW + 4, chimTopY + 2, rng, {
      width: 1.3,
    });
    this.inkLine(ctx, chimX, chimTopY + 2, chimX, chimTopY + chimH, rng, { width: 1.4 });
    this.inkLine(ctx, chimX + chimW, chimTopY + 2, chimX + chimW, chimTopY + chimH, rng, {
      width: 1.4,
    });
    ctx.restore();

    this.chimney = {
      x: chimX + chimW * 0.5,
      y: chimTopY - 8,
      phase: rng() * Math.PI * 2,
    };

    // 2. Main Sweeping Concave Japanese/Ghibli Tiled Roof Silhouette
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(leftX, eaveY - 4);
    // Upturned left eave sweeping smoothly up to ridge
    ctx.quadraticCurveTo(
      L.houseX + L.houseW * 0.14,
      eaveY - (eaveY - ridgeY) * 0.34,
      midX - ridgeHalfW,
      ridgeY,
    );
    // Slightly sagging organic ridge beam
    ctx.quadraticCurveTo(midX, ridgeY + 3, midX + ridgeHalfW, ridgeY);
    // Sweeping right slope down to upturned right eave
    ctx.quadraticCurveTo(
      L.houseX + L.houseW * 0.86,
      eaveY - (eaveY - ridgeY) * 0.34,
      rightX,
      eaveY - 4,
    );
    // Underside of eaves returning to house top plate
    ctx.lineTo(rightX - 10, eaveY + 6);
    ctx.lineTo(leftX + 10, eaveY + 6);
    ctx.closePath();

    ctx.fillStyle = p.roofFill;
    ctx.fill();

    // Soft upper highlight wash along left/top roof slope
    const roofGrad = ctx.createLinearGradient(leftX, ridgeY, rightX, eaveY);
    roofGrad.addColorStop(0, p.roofHighlight);
    roofGrad.addColorStop(0.55, "rgba(0,0,0,0)");
    roofGrad.addColorStop(1, p.roofShadow);
    ctx.fillStyle = roofGrad;
    ctx.fill();

    // Hand-inked curved tile courses (kawara ribs) across the roof slope
    ctx.save();
    ctx.clip();
    const ribCount = L.isMobile ? 14 : 26;
    for (let i = 1; i < ribCount; i++) {
      const t = i / ribCount;
      const topX = midX - ridgeHalfW + t * ridgeHalfW * 2;
      const botX = leftX + 14 + t * (rightX - leftX - 28);
      ctx.strokeStyle = p.isDark ? "rgba(199, 213, 222, 0.16)" : "rgba(245, 239, 228, 0.16)";
      ctx.lineWidth = 0.9;
      ctx.beginPath();
      ctx.moveTo(topX, ridgeY);
      ctx.quadraticCurveTo((topX + botX) * 0.5, (ridgeY + eaveY) * 0.54, botX, eaveY + 4);
      ctx.stroke();
    }
    // Horizontal tile overlap shadow lines
    for (let r = 1; r <= 4; r++) {
      const ry = ridgeY + ((eaveY - ridgeY) * r) / 5;
      ctx.strokeStyle = p.isDark ? "rgba(199, 213, 222, 0.12)" : "rgba(0, 0, 0, 0.25)";
      ctx.lineWidth = 0.85;
      ctx.beginPath();
      ctx.moveTo(leftX, ry);
      ctx.lineTo(rightX, ry);
      ctx.stroke();
    }
    ctx.restore();

    // Bold hand-inked roof outline strokes
    ctx.strokeStyle = p.ink;
    ctx.lineWidth = 2.1;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.beginPath();
    ctx.moveTo(leftX, eaveY - 4);
    ctx.quadraticCurveTo(
      L.houseX + L.houseW * 0.14,
      eaveY - (eaveY - ridgeY) * 0.34,
      midX - ridgeHalfW,
      ridgeY,
    );
    ctx.quadraticCurveTo(midX, ridgeY + 3, midX + ridgeHalfW, ridgeY);
    ctx.quadraticCurveTo(
      L.houseX + L.houseW * 0.86,
      eaveY - (eaveY - ridgeY) * 0.34,
      rightX,
      eaveY - 4,
    );
    ctx.stroke();

    // Ridge cap tiles & upturned ornamental end finials (onigawara)
    this.inkLine(ctx, midX - ridgeHalfW - 6, ridgeY - 3, midX + ridgeHalfW + 6, ridgeY - 3, rng, {
      width: 2.3,
      doublePass: true,
    });
    const drawFinial = (fx: number, dir: -1 | 1) => {
      ctx.fillStyle = p.roofFill;
      ctx.beginPath();
      ctx.moveTo(fx, ridgeY + 2);
      ctx.quadraticCurveTo(fx + dir * 7, ridgeY - 4, fx + dir * 9, ridgeY - 12);
      ctx.quadraticCurveTo(fx + dir * 2, ridgeY - 9, fx - dir * 3, ridgeY - 2);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = p.ink;
      ctx.lineWidth = 1.3;
      ctx.stroke();
    };
    drawFinial(midX - ridgeHalfW - 4, -1);
    drawFinial(midX + ridgeHalfW + 4, 1);

    // Bottom eave fascia timber beam
    this.inkLine(ctx, leftX + 8, eaveY + 6, rightX - 8, eaveY + 6, rng, {
      width: 2.0,
      doublePass: true,
    });

    // Curved Japanese karahafu dormer arch in center of roof with warm glowing attic oculus
    const dormerW = L.isMobile ? 42 : 58;
    const dormerH = L.isMobile ? 22 : 30;
    ctx.fillStyle = p.timberDark;
    ctx.beginPath();
    ctx.moveTo(midX - dormerW, eaveY + 5);
    ctx.bezierCurveTo(
      midX - dormerW * 0.52,
      eaveY + 2,
      midX - dormerW * 0.38,
      eaveY - dormerH,
      midX,
      eaveY - dormerH,
    );
    ctx.bezierCurveTo(
      midX + dormerW * 0.38,
      eaveY - dormerH,
      midX + dormerW * 0.52,
      eaveY + 2,
      midX + dormerW,
      eaveY + 5,
    );
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = p.ink;
    ctx.lineWidth = 1.8;
    ctx.stroke();

    // Small warm lantern glow tucked inside the curved dormer gable
    ctx.fillStyle = p.lanternCore;
    ctx.beginPath();
    ctx.arc(midX, eaveY - dormerH * 0.42, L.isMobile ? 4 : 5.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = p.ink;
    ctx.lineWidth = 1.0;
    ctx.stroke();

    // Hanging exterior porch lanterns under the left & right eaves
    if (!L.isMobile) {
      this.lanterns.push({
        x: leftX + 20,
        y: eaveY + 22,
        r: 4.5,
        glowR: 54,
        phase: rng() * Math.PI * 2,
        hangingLen: 15,
        exterior: true,
      });
      this.lanterns.push({
        x: rightX - 20,
        y: eaveY + 22,
        r: 4.5,
        glowR: 54,
        phase: rng() * Math.PI * 2,
        hangingLen: 15,
        exterior: true,
      });
    }
    ctx.restore();
  }

  private drawStoneFoundation(
    ctx: CanvasRenderingContext2D,
    L: HouseLayout,
    p: HousePalette,
    rng: Rng,
  ): void {
    const fx = L.houseX - (L.isMobile ? 8 : 16);
    const fw = L.houseW + (L.isMobile ? 16 : 32);
    const fy = L.foundationY;
    const fh = L.foundationH;

    // Base stone fill
    ctx.fillStyle = p.stoneLight;
    ctx.fillRect(fx, fy, fw, fh);

    // Bottom shadow band
    ctx.fillStyle = p.stoneDark;
    ctx.fillRect(fx, fy + fh * 0.52, fw, fh * 0.48);

    // Individual irregular hand-inked stone masonry courses
    const rows = 2;
    const rowH = fh / rows;
    for (let r = 0; r < rows; r++) {
      const ry = fy + r * rowH;
      let sx = fx;
      let col = 0;
      while (sx < fx + fw - 8) {
        const bw = Math.min(fx + fw - sx, (r === 0 ? 44 : 36) + rng() * 32);
        if ((col + r) % 3 === 0) {
          ctx.fillStyle = p.stoneDark;
          ctx.fillRect(sx + 1, ry + 1, bw - 2, rowH - 2);
          this.drawHatching(ctx, sx + 2, ry + 2, bw - 4, rowH - 4, rng, {
            spacing: 5,
            color: p.hatch,
            lineWidth: 0.55,
          });
        }
        this.inkLine(ctx, sx, ry, sx, ry + rowH, rng, {
          width: 1.1,
          wobble: 0.7,
          overshoot: 0.3,
        });
        sx += bw;
        col++;
      }
      if (r > 0) {
        this.inkLine(ctx, fx, ry, fx + fw, ry, rng, { width: 1.05, wobble: 0.6 });
      }
    }

    // Outer foundation frame
    this.inkLine(ctx, fx, fy, fx + fw, fy, rng, { width: 1.8, doublePass: true });
    this.inkLine(ctx, fx, fy + fh, fx + fw, fy + fh, rng, { width: 1.7 });
    this.inkLine(ctx, fx, fy, fx, fy + fh, rng, { width: 1.6 });
    this.inkLine(ctx, fx + fw, fy, fx + fw, fy + fh, rng, { width: 1.6 });

    // Little hand-inked grass tufts tucking into the foundation corners
    const drawTuft = (gx: number, gy: number) => {
      for (let i = -2; i <= 2; i++) {
        this.inkLine(ctx, gx + i * 3, gy, gx + i * 4.5, gy - 6 - rng() * 6, rng, {
          color: p.inkSoft,
          width: 1.0,
          overshoot: 0.2,
          alpha: 0.7,
        });
      }
    };
    drawTuft(fx + 10, fy + fh);
    drawTuft(fx + fw - 12, fy + fh);
    drawTuft(fx + fw * 0.24, fy + fh);
    drawTuft(fx + fw * 0.78, fy + fh);
  }

  /* ── Animated Per-Frame Overlay (Lantern Glows, Smoke, Motes) ── */

  private renderFrame(now: number): void {
    const ctx = this.ctx as CanvasRenderingContext2D;

    const p = this.palette;
    const L = this.layout;
    const t = (now - this.startTime) * 0.001;

    ctx.save();
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);

    // 1. Blit pre-rendered static architectural ink scene
    ctx.drawImage(this.sceneCanvas, 0, 0, L.width, L.height);

    // 2. Hanging lanterns & breathing warm light pools
    for (const lantern of this.lanterns) {
      const pulse = this.reducedMotion ? 0.88 : 0.82 + 0.18 * Math.sin(t * 2.1 + lantern.phase);
      const sway = this.reducedMotion
        ? 0
        : Math.sin(t * 1.15 + lantern.phase) * (lantern.exterior ? 2.2 : 0.8);
      const lx = lantern.x + sway;
      const ly = lantern.y;

      // Soft radial glow halo
      const gr = lantern.glowR * (0.94 + pulse * 0.1);
      ctx.save();
      ctx.globalAlpha = (p.isDark ? 0.56 : 0.34) * pulse;
      ctx.drawImage(this.lanternGlowCanvas, lx - gr, ly - gr, gr * 2, gr * 2);
      ctx.restore();

      // Cord (exterior eave lanterns) or delicate curved iron wall-sconce bracket (interior)
      ctx.save();
      ctx.strokeStyle = p.ink;
      ctx.lineWidth = 1.05;
      ctx.lineCap = "round";
      if (lantern.exterior) {
        ctx.beginPath();
        ctx.moveTo(lantern.x, ly - lantern.hangingLen);
        ctx.lineTo(lx, ly - lantern.r - 1);
        ctx.stroke();
      } else {
        // Wall-mounted iron sconce arm curving gently above the lantern (never crosses headers)
        ctx.beginPath();
        ctx.moveTo(lantern.x - 10, ly - 10);
        ctx.quadraticCurveTo(lantern.x - 1, ly - 16, lantern.x, ly - lantern.r - 2);
        ctx.stroke();
        // Tiny wall backplate pin
        ctx.fillStyle = p.ink;
        ctx.beginPath();
        ctx.arc(lantern.x - 10, ly - 10, 1.4, 0, Math.PI * 2);
        ctx.fill();
      }

      // Paper lantern body (oval chochin silhouette)
      ctx.fillStyle = lantern.exterior ? p.lanternAccent : p.lanternGlow;
      ctx.beginPath();
      ctx.ellipse(lx, ly, lantern.r * 0.9, lantern.r * 1.2, 0, 0, Math.PI * 2);
      ctx.fill();

      // Bright inner candle core
      ctx.fillStyle = p.lanternCore;
      ctx.beginPath();
      ctx.arc(lx, ly, lantern.r * 0.45, 0, Math.PI * 2);
      ctx.fill();

      // Lantern ink rim & cap
      ctx.strokeStyle = p.ink;
      ctx.lineWidth = 0.9;
      ctx.stroke();
      ctx.restore();
    }

    // 3. Gentle curling chimney smoke puffs
    const ch = this.chimney as ChimneyAnchor;
    ctx.save();
    ctx.fillStyle = p.smoke;
    for (let i = 0; i < 6; i++) {
      const life = (((t * 0.16 + i / 6 + ch.phase * 0.1) % 1) + 1) % 1;
      const driftX = ch.x + Math.sin(life * Math.PI * 2.2 + ch.phase) * 14 + life * 28;
      const driftY = ch.y - life * 74;
      const r = 5 + life * 16;
      ctx.globalAlpha = Math.sin(life * Math.PI) * 0.72;
      ctx.beginPath();
      ctx.arc(driftX, driftY, r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    // 4. Drifting warm atmospheric motes
    if (!this.reducedMotion) {
      ctx.save();
      ctx.fillStyle = p.mote;
      for (const m of this.motes) {
        const mx = (((m.x + t * m.vx) % L.width) + L.width) % L.width;
        const rangeH = Math.max(120, L.foundationY - 40);
        const my = 40 + ((((m.y - 40 + t * m.vy) % rangeH) + rangeH) % rangeH);
        const a = 0.35 + 0.45 * Math.sin(t * 1.9 + m.phase);
        ctx.globalAlpha = a * (p.isDark ? 0.75 : 0.45);
        ctx.beginPath();
        ctx.arc(mx, my, m.r, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    ctx.restore();
  }
}
