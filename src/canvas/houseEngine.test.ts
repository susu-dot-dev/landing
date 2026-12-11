import { afterEach, beforeEach, describe, expect, it, rstest } from "@rstest/core";
import { computeHouseLayout, HOUSE_PALETTES, InkHouse, SANDBOX_ROOMS_PER_FLOOR } from "./index";

function createMockCtx() {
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
    bezierCurveTo: rstest.fn(),
    arc: rstest.fn(),
    ellipse: rstest.fn(),
    rect: rstest.fn(),
    clip: rstest.fn(),
    fill: rstest.fn(),
    stroke: rstest.fn(),
    translate: rstest.fn(),
    scale: rstest.fn(),
    rotate: rstest.fn(),
    setLineDash: rstest.fn(),
    drawImage: rstest.fn(),
    createLinearGradient: rstest.fn(makeGradient),
    createRadialGradient: rstest.fn(makeGradient),
    fillStyle: "",
    strokeStyle: "",
    lineWidth: 1,
    lineCap: "butt",
    lineJoin: "miter",
    globalAlpha: 1,
  };
}

function attachMockCanvas(width = 1280, height = 800) {
  const parent = document.createElement("div");
  Object.defineProperty(parent, "clientWidth", { value: width, configurable: true });
  Object.defineProperty(parent, "clientHeight", { value: height, configurable: true });
  const canvas = document.createElement("canvas");
  parent.appendChild(canvas);

  const mainCtx = createMockCtx();
  const offscreenCtx = createMockCtx();
  const origCreateElement = document.createElement.bind(document);
  const spy = rstest.spyOn(document, "createElement").mockImplementation(((tag: string) => {
    const el = origCreateElement(tag);
    if (tag === "canvas") {
      rstest
        .spyOn(el as HTMLCanvasElement, "getContext")
        .mockReturnValue(offscreenCtx as unknown as CanvasRenderingContext2D);
    }
    return el;
  }) as typeof document.createElement);

  rstest
    .spyOn(canvas, "getContext")
    .mockReturnValue(mainCtx as unknown as CanvasRenderingContext2D);
  return { canvas, parent, mainCtx, offscreenCtx, restoreCreate: () => spy.mockRestore() };
}

describe("HOUSE_PALETTES and computeHouseLayout", () => {
  it("exposes sumi, twilight, and nocturne palettes", () => {
    expect(Object.keys(HOUSE_PALETTES)).toEqual(["sumi", "twilight", "nocturne"]);
    expect(HOUSE_PALETTES.nocturne.isDark).toBe(true);
    expect(HOUSE_PALETTES.sumi.isDark).toBe(false);
  });

  it("computes single-story studio, attic, multi-floor sandboxes (2 per floor), dynamic heights, and mobile layout", () => {
    const base = computeHouseLayout(1280, 800, 0, false);
    expect(base.isMobile).toBe(false);
    expect(base.attic).toBeNull();
    expect(base.sandboxes).toHaveLength(0);
    expect(base.studioRows).toBe(1);

    // Stacks 5 sandboxes across 3 floors (2 + 2 + 1) and grows studio height dynamically
    const expanded = computeHouseLayout(1280, 800, 5, true, {
      studioAgentCount: 12,
      atticAgentCount: 7,
      sandboxMaxAgentCount: 5,
    });
    expect(expanded.attic).not.toBeNull();
    expect(expanded.sandboxes).toHaveLength(5);
    expect(SANDBOX_ROOMS_PER_FLOOR).toBe(2);
    expect(expanded.sandboxes[0]?.y).toBe(expanded.sandboxes[1]?.y);
    expect(expanded.sandboxes[2]?.y).toBeGreaterThan(expanded.sandboxes[0]?.y ?? 0);
    expect(expanded.sandboxes[4]?.y).toBeGreaterThan(expanded.sandboxes[2]?.y ?? 0);
    expect(expanded.studioRows).toBeGreaterThan(1);
    expect(expanded.studio.h).toBeGreaterThan(base.studio.h);
    expect(expanded.height).toBeGreaterThan(800);

    // Mobile stacks sandboxes in 1 column and adjusts dimensions
    const mobile = computeHouseLayout(390, 844, 2, true, {
      studioAgentCount: 5,
      atticAgentCount: 3,
      sandboxMaxAgentCount: 3,
    });
    expect(mobile.isMobile).toBe(true);
    expect(mobile.sandboxes).toHaveLength(2);
    expect(mobile.sandboxes[1]?.y).toBeGreaterThan(mobile.sandboxes[0]?.y ?? 0);
  });
});

describe("InkHouse controller", () => {
  let rafQueue: Array<(time: number) => void> = [];
  let origRaf: typeof window.requestAnimationFrame;
  let origCancelRaf: typeof window.cancelAnimationFrame;

  beforeEach(() => {
    rafQueue = [];
    origRaf = window.requestAnimationFrame;
    origCancelRaf = window.cancelAnimationFrame;
    window.requestAnimationFrame = rstest.fn((cb: FrameRequestCallback) => {
      rafQueue.push(cb);
      return rafQueue.length;
    }) as unknown as typeof window.requestAnimationFrame;
    window.cancelAnimationFrame = rstest.fn() as unknown as typeof window.cancelAnimationFrame;
  });

  afterEach(() => {
    window.requestAnimationFrame = origRaf;
    window.cancelAnimationFrame = origCancelRaf;
    rstest.restoreAllMocks();
  });

  it("renders across all palettes, structures, mobile widths, animation frames, visibility, and reduced motion", () => {
    const { canvas, mainCtx, restoreCreate } = attachMockCanvas(1280, 800);
    const house = new InkHouse(canvas, {
      palette: "sumi",
      sandboxCount: 2,
      showAttic: true,
      studioAgentCount: 3,
      atticAgentCount: 1,
      sandboxMaxAgentCount: 2,
      viewportHeight: 800,
    });

    expect(house.getLayout().sandboxes).toHaveLength(2);
    expect(mainCtx.drawImage).toHaveBeenCalled();

    // Advance animation frames (both throttled and rendered)
    const firstTick = rafQueue.shift();
    firstTick?.(100);
    const secondTick = rafQueue.shift();
    secondTick?.(110); // skipped by frameInterval throttle
    const thirdTick = rafQueue.shift();
    thirdTick?.(200);

    // Switch palettes (twilight + nocturne dark mode with moon)
    house.setPalette("twilight");
    house.setPalette("nocturne");

    // Update structure to 1 sandbox, 0 sandboxes, narrow desktop (no side garden space), and mobile width
    house.setStructure({ sandboxCount: 1, showAttic: false }, 800);
    expect(house.getLayout().sandboxes).toHaveLength(1);
    house.setStructure({ sandboxCount: 0, showAttic: false });
    expect(house.getLayout().sandboxes).toHaveLength(0);

    Object.defineProperty(canvas.parentElement, "clientWidth", { value: 730, configurable: true });
    house.setStructure({ sandboxCount: 2, showAttic: true }, 800);

    Object.defineProperty(canvas.parentElement, "clientWidth", { value: 320, configurable: true });
    house.resize(844);
    expect(house.getLayout().isMobile).toBe(true);

    // Fallback width (parent clientWidth = 0) and devicePixelRatio = 0
    const origDpr = window.devicePixelRatio;
    Object.defineProperty(canvas.parentElement, "clientWidth", { value: 0, configurable: true });
    Object.defineProperty(window, "devicePixelRatio", { value: 0, configurable: true });
    house.resize(844);
    Object.defineProperty(window, "devicePixelRatio", { value: origDpr, configurable: true });
    Object.defineProperty(canvas.parentElement, "clientWidth", { value: 390, configurable: true });
    house.resize(844);

    // Visibility pause/resume (including redundant visible event while running) and reduced motion toggle
    document.dispatchEvent(new Event("visibilitychange"));
    Object.defineProperty(document, "hidden", { value: true, configurable: true });
    document.dispatchEvent(new Event("visibilitychange"));
    Object.defineProperty(document, "hidden", { value: false, configurable: true });
    document.dispatchEvent(new Event("visibilitychange"));

    house.setReducedMotion(true);
    house.setReducedMotion(true);
    house.setPalette("sumi");
    house.resize(844);
    house.setReducedMotion(false);

    // Capture pending raf callback before dispose to exercise post-dispose tick guard
    const staleTick = rafQueue.pop();

    // Dispose stops loop and makes subsequent calls safe no-ops
    house.dispose();
    staleTick?.(300);
    house.dispose();
    house.setPalette("nocturne");
    house.setReducedMotion(true);
    const layoutAfterDispose = house.resize();
    expect(layoutAfterDispose.isMobile).toBe(true);
    restoreCreate();
  });

  it("handles missing 2D context gracefully", () => {
    const canvas = document.createElement("canvas");
    rstest.spyOn(canvas, "getContext").mockReturnValue(null);
    const house = new InkHouse(canvas);
    house.setPalette("nocturne");
    house.setReducedMotion(true);
    expect(house.getLayout().width).toBeGreaterThanOrEqual(320);
    house.dispose();
  });
});
