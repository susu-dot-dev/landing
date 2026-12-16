import { type ReactNode, useEffect, useRef } from "react";
import { InkCityscape } from "@/canvas";
import { type CityscapeFactory, PALETTE_KEYS, type PaletteKey } from "./types";

const defaultCreateCityscape: CityscapeFactory = (canvas, options) =>
  new InkCityscape(canvas, options);

const RESIZE_SETTLE_MS = 350;

export const PALETTE_STORAGE_KEY = "susu-palette";

function isPaletteKey(value: string | null | undefined): value is PaletteKey {
  return value === "sumi" || value === "twilight" || value === "nocturne";
}

export function pickNextPalette(random: () => number = Math.random): PaletteKey {
  let previous: string | null = null;
  try {
    previous = window.sessionStorage.getItem(PALETTE_STORAGE_KEY);
  } catch {
    previous = null;
  }

  const candidates = PALETTE_KEYS.filter((key) => key !== previous);
  const index = Math.floor(random() * candidates.length);
  const next = candidates[index] ?? "sumi";

  try {
    window.sessionStorage.setItem(PALETTE_STORAGE_KEY, next);
  } catch {
    // Ignore storage failures in restricted browsing contexts.
  }

  return next;
}

export function resolveSystemPalette(
  prefersDark: boolean = window.matchMedia("(prefers-color-scheme: dark)").matches,
): PaletteKey {
  return prefersDark ? "nocturne" : "sumi";
}

export function resolveInitialPalette(
  explicit?: PaletteKey,
  prefersDark?: boolean,
  search: string = window.location.search,
): PaletteKey {
  if (explicit) return explicit;
  const fromQuery = new URLSearchParams(search).get("theme");
  if (isPaletteKey(fromQuery)) {
    delete document.documentElement.dataset.palette;
    return fromQuery;
  }
  const bootPalette = document.documentElement.dataset.palette;
  if (isPaletteKey(bootPalette)) {
    delete document.documentElement.dataset.palette;
    return bootPalette;
  }
  return resolveSystemPalette(prefersDark);
}

/** The hidden SVG filter the hand-inked button frames use. Mounted once per stage. */
export function InkDefs() {
  return (
    <svg className="svg-defs" aria-hidden="true" focusable="false">
      <defs>
        <filter id="ink-button-wobble" x="-8%" y="-12%" width="116%" height="124%">
          <feTurbulence
            type="fractalNoise"
            baseFrequency="0.035"
            numOctaves="2"
            seed="5"
            result="noise"
          />
          <feDisplacementMap
            in="SourceGraphic"
            in2="noise"
            scale="1.6"
            xChannelSelector="R"
            yChannelSelector="G"
          />
        </filter>
      </defs>
    </svg>
  );
}

/**
 * The ink-and-paper backdrop shared by the landing page and the OAuth pages: poster sky, the
 * animated cityscape, and the paper grain, all in one palette. Children render above it.
 */
export function InkBackdrop({
  palette,
  createCityscape = defaultCreateCityscape,
}: {
  palette: PaletteKey;
  /** Where the cityscape engine is created. Tests pass a stub. */
  createCityscape?: CityscapeFactory;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current as HTMLCanvasElement;
    const reducedMotionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
    const cityscape = createCityscape(canvas, {
      palette,
      reducedMotion: reducedMotionQuery.matches,
    });

    const handleReducedMotionChange = (event: MediaQueryListEvent) =>
      cityscape.setReducedMotion(event.matches);
    reducedMotionQuery.addEventListener("change", handleReducedMotionChange);

    const handlePointerMove = (event: PointerEvent) =>
      cityscape.handlePointerMove(event.clientX, event.clientY);
    window.addEventListener("pointermove", handlePointerMove, { passive: true });

    cityscape.resize();

    // Leave the canvas alone while the window is being resized; repaint once it settles.
    let settleTimer: number | null = null;
    const handleResize = () => {
      if (settleTimer !== null) window.clearTimeout(settleTimer);
      settleTimer = window.setTimeout(() => {
        settleTimer = null;
        cityscape.resize();
      }, RESIZE_SETTLE_MS);
    };
    window.addEventListener("resize", handleResize);

    return () => {
      window.removeEventListener("resize", handleResize);
      if (settleTimer !== null) window.clearTimeout(settleTimer);
      window.removeEventListener("pointermove", handlePointerMove);
      reducedMotionQuery.removeEventListener("change", handleReducedMotionChange);
      cityscape.dispose();
    };
  }, [createCityscape, palette]);

  return (
    <>
      <InkDefs />
      <div className="landing-poster" aria-hidden="true" />
      <canvas ref={canvasRef} className="landing-cityscape" aria-hidden="true" tabIndex={-1} />
      <div className="landing-paper-overlay" aria-hidden="true" />
    </>
  );
}

export type SootVariant = "nehru" | "blazer" | "courier" | "cape" | "coat" | "sari";

export function sootSrc(palette: PaletteKey, variant: SootVariant): string {
  return `/soots/${palette}/${variant}-160.webp`;
}

export function sootSrcSet(palette: PaletteKey, variant: SootVariant): string {
  return [64, 160, 384].map((w) => `/soots/${palette}/${variant}-${w}.webp ${w}w`).join(", ");
}

/**
 * A full-page stage for the OAuth pages: the same backdrop as the landing page with a centred
 * ink-and-paper sheet over it, in a palette picked the same way (never the same twice running).
 */
export function InkSheetPage({
  createCityscape,
  initialPalette,
  title,
  description,
  soot,
  heroMedia,
  topbarAction,
  wide,
  children,
}: {
  createCityscape?: CityscapeFactory;
  initialPalette?: PaletteKey;
  title?: string;
  description?: string;
  soot?: SootVariant;
  heroMedia?: ReactNode;
  topbarAction?: ReactNode;
  wide?: boolean;
  children: ReactNode;
}) {
  const paletteRef = useRef<PaletteKey | null>(null);
  paletteRef.current ??= resolveInitialPalette(initialPalette);
  const palette = paletteRef.current;

  return (
    <div className="landing-stage" data-palette={palette}>
      <InkBackdrop palette={palette} createCityscape={createCityscape} />
      <main className="landing-stage-content ink-sheet-layout">
        <div className="ink-sheet" data-wide={wide ? "true" : undefined}>
          <div className="landing-dialog-sheet">
            {title !== undefined ? (
              <>
                <div className="landing-dialog-topbar">
                  <span className="landing-dialog-brand" aria-hidden="true">
                    <span className="landing-dialog-seal" />
                    susu.dev
                  </span>
                  {topbarAction}
                </div>
                <div
                  className="landing-dialog-hero"
                  data-has-soot={heroMedia !== undefined || soot ? "true" : undefined}
                >
                  <div className="landing-dialog-heading">
                    <h1 className="landing-dialog-title">{title}</h1>
                    {description && <p className="landing-dialog-desc">{description}</p>}
                  </div>
                  {heroMedia !== undefined ? (
                    <div className="landing-dialog-soot" aria-hidden="true">
                      {heroMedia}
                    </div>
                  ) : (
                    soot && (
                      <div className="landing-dialog-soot" aria-hidden="true">
                        <img
                          key={soot}
                          className="landing-dialog-soot-img"
                          src={sootSrc(palette, soot)}
                          srcSet={sootSrcSet(palette, soot)}
                          sizes="(max-width: 480px) 84px, 112px"
                          alt=""
                          data-variant={soot}
                        />
                      </div>
                    )
                  )}
                </div>
                <div className="landing-dialog-body">{children}</div>
              </>
            ) : (
              <div className="landing-dialog-body">{children}</div>
            )}
          </div>
        </div>
      </main>
    </div>
  );
}
