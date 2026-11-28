import { afterEach, beforeEach, describe, expect, it, rstest } from "@rstest/core";
import { computeMapPinPositions, HARBOR_ANCHOR, InkMap, MAP_PALETTES } from "./index";

interface MockContext2D {
  save: ReturnType<typeof rstest.fn>;
  restore: ReturnType<typeof rstest.fn>;
  setTransform: ReturnType<typeof rstest.fn>;
  clearRect: ReturnType<typeof rstest.fn>;
  fillRect: ReturnType<typeof rstest.fn>;
  strokeRect: ReturnType<typeof rstest.fn>;
  beginPath: ReturnType<typeof rstest.fn>;
  closePath: ReturnType<typeof rstest.fn>;
  moveTo: ReturnType<typeof rstest.fn>;
  lineTo: ReturnType<typeof rstest.fn>;
  quadraticCurveTo: ReturnType<typeof rstest.fn>;
  arc: ReturnType<typeof rstest.fn>;
  rect: ReturnType<typeof rstest.fn>;
  fill: ReturnType<typeof rstest.fn>;
  stroke: ReturnType<typeof rstest.fn>;
  translate: ReturnType<typeof rstest.fn>;
  scale: ReturnType<typeof rstest.fn>;
  rotate: ReturnType<typeof rstest.fn>;
  setLineDash: ReturnType<typeof rstest.fn>;
  fillText: ReturnType<typeof rstest.fn>;
  strokeText: ReturnType<typeof rstest.fn>;
  createRadialGradient: ReturnType<typeof rstest.fn>;
  fillStyle: string | CanvasGradient;
  strokeStyle: string | CanvasGradient;
  lineWidth: number;
  lineCap: CanvasLineCap;
  lineJoin: CanvasLineJoin;
  globalAlpha: number;
  font: string;
  textAlign: CanvasTextAlign;
  textBaseline: CanvasTextBaseline;
}

function createMockCtx(): MockContext2D {
  const makeGradient = () => ({ addColorStop: rstest.fn() });
  return {
    save: rstest.fn(),
    restore: rstest.fn(),
    setTransform: rstest.fn(),
    clearRect: rstest.fn(),
    fillRect: rstest.fn(),
    strokeRect: rstest.fn(),
    beginPath: rstest.fn(),
    closePath: rstest.fn(),
    moveTo: rstest.fn(),
    lineTo: rstest.fn(),
    quadraticCurveTo: rstest.fn(),
    arc: rstest.fn(),
    rect: rstest.fn(),
    fill: rstest.fn(),
    stroke: rstest.fn(),
    translate: rstest.fn(),
    scale: rstest.fn(),
    rotate: rstest.fn(),
    setLineDash: rstest.fn(),
    fillText: rstest.fn(),
    strokeText: rstest.fn(),
    createRadialGradient: rstest.fn(makeGradient),
    fillStyle: "",
    strokeStyle: "",
    lineWidth: 1,
    lineCap: "butt",
    lineJoin: "miter",
    globalAlpha: 1,
    font: "",
    textAlign: "start",
    textBaseline: "alphabetic",
  };
}

describe("MAP_PALETTES", () => {
  it("exposes sumi, twilight, and nocturne palettes with all map tokens", () => {
    expect(Object.keys(MAP_PALETTES)).toEqual(["sumi", "twilight", "nocturne"]);
    for (const key of ["sumi", "twilight", "nocturne"] as const) {
      const p = MAP_PALETTES[key];
      expect(p.paper).toBeTruthy();
      expect(p.parchmentEdge).toBeTruthy();
      expect(p.landWash).toBeTruthy();
      expect(p.hillWash).toBeTruthy();
      expect(p.mountainWash).toBeTruthy();
      expect(p.forestWash).toBeTruthy();
      expect(p.seaWash).toBeTruthy();
      expect(p.ink).toBeTruthy();
      expect(p.inkSoft).toBeTruthy();
      expect(p.inkFaint).toBeTruthy();
      expect(p.hatch).toBeTruthy();
      expect(p.waterLine).toBeTruthy();
      expect(p.river).toBeTruthy();
      expect(p.accent).toBeTruthy();
      expect(p.buildingFill).toBeTruthy();
      expect(p.buildingRoof).toBeTruthy();
    }
  });
});

describe("computeMapPinPositions", () => {
  it("returns empty array for count 0 and scales deterministically for 3, 12, and 50", () => {
    expect(computeMapPinPositions(0)).toEqual([]);
    expect(computeMapPinPositions(-2)).toEqual([]);

    const p3 = computeMapPinPositions(3);
    expect(p3).toHaveLength(3);

    const p12 = computeMapPinPositions(12);
    expect(p12).toHaveLength(12);
    expect(p12.slice(0, 3)).toEqual(p3);

    const p50 = computeMapPinPositions(50);
    expect(p50).toHaveLength(50);
    expect(p50.slice(0, 12)).toEqual(p12);
    expect(computeMapPinPositions(50)).toEqual(p50);

    for (const [i, pt] of p50.entries()) {
      expect(pt.x).toBeGreaterThanOrEqual(0.08);
      expect(pt.x).toBeLessThanOrEqual(0.75);
      expect(pt.y).toBeGreaterThanOrEqual(0.16);
      expect(pt.y).toBeLessThanOrEqual(0.84);
      expect(Math.hypot(pt.x - HARBOR_ANCHOR.x, pt.y - HARBOR_ANCHOR.y)).toBeGreaterThan(0.08);

      for (const other of p50.slice(i + 1)) {
        expect(Math.hypot(pt.x - other.x, pt.y - other.y)).toBeGreaterThanOrEqual(0.045);
      }
    }

    // Past the spiral's land capacity, callers must still receive exactly `count` positions.
    for (const n of [100, 200, 500]) {
      const maxed = computeMapPinPositions(n);
      expect(maxed).toHaveLength(n);
      expect(maxed.every((pt) => Number.isFinite(pt.x) && Number.isFinite(pt.y))).toBe(true);
      expect(maxed.slice(0, 50)).toEqual(p50);
    }
  });
});

describe("InkMap", () => {
  let origDpr: number;
  let origRaf: typeof globalThis.requestAnimationFrame;
  let origCancelRaf: typeof globalThis.cancelAnimationFrame;
  let origNow: typeof performance.now;
  let rafQueue: Map<number, FrameRequestCallback>;
  let nextRafId: number;
  let nowMs: number;

  function mockCanvasRect(canvas: HTMLCanvasElement, width: number, height: number): void {
    canvas.getBoundingClientRect = () =>
      ({
        left: 0,
        top: 0,
        right: width,
        bottom: height,
        width,
        height,
        x: 0,
        y: 0,
        toJSON: () => ({}),
      }) as DOMRect;
  }

  function makeCanvas(
    width = 1280,
    height = 720,
    withCtx = true,
  ): { canvas: HTMLCanvasElement; ctx: MockContext2D } {
    const canvas = document.createElement("canvas");
    const ctx = createMockCtx();
    canvas.getContext = rstest.fn(() =>
      withCtx ? (ctx as unknown as CanvasRenderingContext2D) : null,
    ) as unknown as HTMLCanvasElement["getContext"];
    mockCanvasRect(canvas, width, height);
    return { canvas, ctx };
  }

  function flushFrame(advanceMs: number): void {
    nowMs += advanceMs;
    const entries = [...rafQueue.entries()];
    rafQueue.clear();
    for (const [, cb] of entries) {
      cb(nowMs);
    }
  }

  beforeEach(() => {
    origDpr = window.devicePixelRatio;
    origRaf = globalThis.requestAnimationFrame;
    origCancelRaf = globalThis.cancelAnimationFrame;
    origNow = performance.now.bind(performance);
    rafQueue = new Map();
    nextRafId = 1;
    nowMs = 1000;

    Object.defineProperty(window, "devicePixelRatio", {
      configurable: true,
      value: 2,
    });
    performance.now = () => nowMs;
    globalThis.requestAnimationFrame = rstest.fn((cb: FrameRequestCallback) => {
      const id = nextRafId++;
      rafQueue.set(id, cb);
      return id;
    });
    globalThis.cancelAnimationFrame = rstest.fn((id: number) => {
      rafQueue.delete(id);
    });
  });

  afterEach(() => {
    Object.defineProperty(window, "devicePixelRatio", {
      configurable: true,
      value: origDpr,
    });
    globalThis.requestAnimationFrame = origRaf;
    globalThis.cancelAnimationFrame = origCancelRaf;
    performance.now = origNow;
  });

  it("animates draw-in on mount, calls onDrawComplete, and switches palettes", () => {
    const { canvas, ctx } = makeCanvas(1280, 720);
    const onDrawComplete = rstest.fn();
    const map = new InkMap(canvas, { onDrawComplete });

    expect(canvas.width).toBe(2560);
    expect(canvas.height).toBe(1440);
    expect(onDrawComplete).not.toHaveBeenCalled();

    // Advance partway through the draw-in animation
    flushFrame(300);
    expect(onDrawComplete).not.toHaveBeenCalled();

    flushFrame(350);
    expect(onDrawComplete).not.toHaveBeenCalled();

    // Finish draw-in animation
    flushFrame(600);
    expect(onDrawComplete).toHaveBeenCalledTimes(1);
    expect(ctx.fillText).toHaveBeenCalledWith(
      "Susu Harbor",
      expect.any(Number),
      expect.any(Number),
    );
    expect(ctx.fillText).toHaveBeenCalledWith("Susu Bay", expect.any(Number), expect.any(Number));
    expect(ctx.fillText).toHaveBeenCalledWith(
      "Ashpeak Spine",
      expect.any(Number),
      expect.any(Number),
    );
    expect(ctx.quadraticCurveTo).toHaveBeenCalled();

    ctx.fillRect.mockClear();
    map.setPalette("twilight");
    expect(ctx.fillRect).toHaveBeenCalled();

    ctx.fillRect.mockClear();
    map.setPalette("nocturne");
    expect(ctx.fillRect).toHaveBeenCalled();

    map.dispose();
  });

  it("cancels an in-flight draw-in animation when disposed early", () => {
    const { canvas } = makeCanvas(1000, 650);
    const onDrawComplete = rstest.fn();
    const map = new InkMap(canvas, { onDrawComplete });

    const pendingCallbacks = [...rafQueue.values()];
    map.dispose();
    expect(globalThis.cancelAnimationFrame).toHaveBeenCalled();

    // Even if a queued rAF callback somehow fires after dispose, it is a no-op
    nowMs += 1500;
    for (const cb of pendingCallbacks) {
      cb(nowMs);
    }
    expect(onDrawComplete).not.toHaveBeenCalled();
  });

  it("handles reducedMotion immediate draw, resize() changes, and fallbacks", () => {
    const { canvas, ctx } = makeCanvas(1000, 700);
    const onDrawComplete = rstest.fn();
    const map = new InkMap(canvas, {
      palette: "twilight",
      seed: 42,
      reducedMotion: true,
      onDrawComplete,
    });

    expect(onDrawComplete).toHaveBeenCalledTimes(1);

    // Unchanged dimensions -> false
    expect(map.resize()).toBe(false);

    // Width change -> true
    mockCanvasRect(canvas, 900, 700);
    expect(map.resize()).toBe(true);
    expect(canvas.width).toBe(1800);

    // Height change -> true
    mockCanvasRect(canvas, 900, 620);
    expect(map.resize()).toBe(true);
    expect(canvas.height).toBe(1240);

    // DPR change -> true
    Object.defineProperty(window, "devicePixelRatio", {
      configurable: true,
      value: 0,
    });
    expect(map.resize()).toBe(true);
    expect(canvas.width).toBe(900);

    // 0x0 rect fallback
    mockCanvasRect(canvas, 0, 0);
    expect(map.resize()).toBe(true);
    expect(canvas.width).toBeGreaterThanOrEqual(320);
    expect(canvas.height).toBeGreaterThanOrEqual(240);

    // reducedMotion toggle
    map.setReducedMotion(false);
    ctx.fillRect.mockClear();
    map.setPalette("sumi");
    expect(ctx.fillRect).toHaveBeenCalled();

    // Disposed -> no-ops
    map.dispose();
    ctx.fillRect.mockClear();
    expect(map.resize()).toBe(false);
    map.setPalette("nocturne");
    expect(ctx.fillRect).not.toHaveBeenCalled();
  });

  it("handles null 2D context gracefully with default options and with onDrawComplete", () => {
    const first = makeCanvas(800, 600, false);
    const defaultMap = new InkMap(first.canvas);
    expect(defaultMap.resize()).toBe(false);
    defaultMap.dispose();

    const { canvas } = makeCanvas(800, 600, false);
    const onDrawComplete = rstest.fn();
    const map = new InkMap(canvas, { onDrawComplete });

    expect(onDrawComplete).toHaveBeenCalledTimes(1);
    expect(map.resize()).toBe(false);
    map.setPalette("nocturne");
    map.setReducedMotion(true);
    map.dispose();
  });
});
