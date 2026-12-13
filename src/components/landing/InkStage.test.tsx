import { afterEach, expect, rs, test } from "@rstest/core";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { InkSheetPage } from "./InkStage";
import type { CityscapeController, CityscapeFactory } from "./types";

function stub() {
  const controller = {
    setPalette: rs.fn(),
    regenerate: rs.fn(),
    setReducedMotion: rs.fn(),
    setPaused: rs.fn(),
    handlePointerMove: rs.fn(),
    resize: rs.fn(),
    dispose: rs.fn(),
  } satisfies Record<keyof CityscapeController, unknown>;
  const create: CityscapeFactory = rs.fn(() => controller as unknown as CityscapeController);
  return { controller, create };
}

let restore: (() => void) | null = null;
const mockMotion = () => {
  const original = window.matchMedia;
  let listener: ((event: MediaQueryListEvent) => void) | null = null;
  window.matchMedia = rs.fn(() => ({
    matches: false,
    addEventListener: (_: string, l: (event: MediaQueryListEvent) => void) => {
      listener = l;
    },
    removeEventListener: () => {
      listener = null;
    },
  })) as unknown as typeof window.matchMedia;
  restore = () => {
    window.matchMedia = original;
  };
  return { fire: (matches: boolean) => listener?.({ matches } as MediaQueryListEvent) };
};

afterEach(() => {
  restore?.();
  restore = null;
  rs.useRealTimers();
  delete document.documentElement.dataset.palette;
  window.sessionStorage.clear();
});

test("the sheet page paints the landing backdrop in the requested palette, over children", () => {
  mockMotion();
  const { create } = stub();
  const { container } = render(
    <InkSheetPage createCityscape={create} initialPalette="nocturne">
      <p>hello</p>
    </InkSheetPage>,
  );
  expect(container.querySelector(".landing-stage")).toHaveAttribute("data-palette", "nocturne");
  expect(container.querySelector("canvas")).toHaveAttribute("aria-hidden", "true");
  expect(container.querySelector(".landing-poster")).toBeInTheDocument();
  expect(container.querySelector(".landing-paper-overlay")).toBeInTheDocument();
  expect(screen.getByText("hello")).toBeInTheDocument();
  expect(create).toHaveBeenCalledWith(expect.any(HTMLCanvasElement), {
    palette: "nocturne",
    reducedMotion: false,
  });
});

test("the palette is picked once per page, not on every render", () => {
  mockMotion();
  const { create } = stub();
  const { rerender, container } = render(
    <InkSheetPage createCityscape={create}>
      <p>a</p>
    </InkSheetPage>,
  );
  const first = container.querySelector(".landing-stage")?.getAttribute("data-palette");
  rerender(
    <InkSheetPage createCityscape={create}>
      <p>b</p>
    </InkSheetPage>,
  );
  expect(container.querySelector(".landing-stage")?.getAttribute("data-palette")).toBe(first);
  expect(create).toHaveBeenCalledTimes(1);
});

test("the backdrop follows pointer moves and motion changes, repaints once a resize settles, and disposes", () => {
  rs.useFakeTimers();
  const motion = mockMotion();
  const { controller, create } = stub();
  const { unmount } = render(
    <InkSheetPage createCityscape={create} initialPalette="sumi">
      <p>x</p>
    </InkSheetPage>,
  );
  expect(controller.resize).toHaveBeenCalledTimes(1);

  fireEvent.pointerMove(window, { clientX: 5, clientY: 6 });
  expect(controller.handlePointerMove).toHaveBeenCalledWith(5, 6);

  motion.fire(true);
  expect(controller.setReducedMotion).toHaveBeenCalledWith(true);

  // A burst of resizes repaints once, after the size settles.
  fireEvent(window, new Event("resize"));
  fireEvent(window, new Event("resize"));
  expect(controller.resize).toHaveBeenCalledTimes(1);
  act(() => rs.advanceTimersByTime(400));
  expect(controller.resize).toHaveBeenCalledTimes(2);

  // Unmounting mid-resize cancels the pending repaint.
  fireEvent(window, new Event("resize"));
  unmount();
  expect(controller.dispose).toHaveBeenCalledTimes(1);
  act(() => rs.advanceTimersByTime(400));
  expect(controller.resize).toHaveBeenCalledTimes(2);
});

test("it uses the real cityscape engine when none is injected", () => {
  mockMotion();
  const { container } = render(
    <InkSheetPage initialPalette="twilight">
      <p>x</p>
    </InkSheetPage>,
  );
  expect(container.querySelector("canvas")).toBeInTheDocument();
});

test("InkSheetPage renders a title without a soot when soot is omitted", () => {
  mockMotion();
  const { create } = stub();
  const { container } = render(
    <InkSheetPage createCityscape={create} initialPalette="sumi" title="Just a title">
      <p>body</p>
    </InkSheetPage>,
  );
  expect(screen.getByRole("heading", { name: "Just a title" })).toBeInTheDocument();
  expect(container.querySelector(".landing-dialog-hero")).not.toHaveAttribute("data-has-soot");
  expect(container.querySelector(".landing-dialog-soot-img")).toBeNull();
  expect(container.querySelector(".ink-sheet")).not.toHaveAttribute("data-wide");
});

test("InkSheetPage sets data-wide when wide is true and renders custom heroMedia", () => {
  mockMotion();
  const { create } = stub();
  const { container } = render(
    <InkSheetPage
      createCityscape={create}
      initialPalette="sumi"
      title="With media"
      heroMedia={<span data-testid="custom-hero">AK</span>}
      wide
    >
      <p>body</p>
    </InkSheetPage>,
  );
  expect(container.querySelector(".ink-sheet")).toHaveAttribute("data-wide", "true");
  expect(screen.getByTestId("custom-hero")).toBeInTheDocument();
});
