export type PaletteKey = "sumi" | "twilight" | "nocturne";

export type ShadingMedium = "marker" | "hatch" | "pencil";

export interface CityscapeOptions {
  palette?: PaletteKey;
  seed?: number;
  reducedMotion?: boolean;
  targetFps?: number;
}

export interface CityscapeController {
  setPalette(key: PaletteKey): void;
  regenerate(newSeed?: number): void;
  setReducedMotion(reduced: boolean): void;
  setPaused(paused: boolean): void;
  handlePointerMove(clientX: number, clientY: number): void;
  /** Returns true when the scene was actually rebuilt. */
  resize(): boolean;
  dispose(): void;
}

export interface LetteringOptions {
  text?: string;
  palette?: PaletteKey;
  medium?: ShadingMedium;
  reducedMotion?: boolean;
}

export interface LetteringController {
  setPalette(key: PaletteKey): void;
  setMedium(medium: ShadingMedium): void;
  setText(text: string): void;
  setReducedMotion(reduced: boolean): void;
  replay(): void;
  /**
   * Returns true when the lettering was actually re-laid-out. With `replay: false` the
   * finished lettering is redrawn immediately instead of re-running the write-on animation.
   */
  resize(opts?: { replay?: boolean }): boolean;
  dispose(): void;
}

export interface MapOptions {
  palette?: PaletteKey;
  seed?: number;
  reducedMotion?: boolean;
  onDrawComplete?: () => void;
}

export interface MapController {
  setPalette(key: PaletteKey): void;
  setReducedMotion(reduced: boolean): void;
  /** Returns true when the map was actually redrawn at a new size. */
  resize(): boolean;
  dispose(): void;
}

export interface HouseRoomRect {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

export interface HouseRoomCounts {
  readonly studioAgentCount?: number;
  readonly atticAgentCount?: number;
  readonly sandboxMaxAgentCount?: number;
}

export interface HouseStructure extends HouseRoomCounts {
  readonly sandboxCount: number;
  readonly showAttic: boolean;
}

export interface HouseLayout {
  readonly width: number;
  readonly height: number;
  readonly isMobile: boolean;
  readonly houseX: number;
  readonly houseY: number;
  readonly houseW: number;
  readonly houseH: number;
  readonly roofTopY: number;
  readonly wallThickness: number;
  readonly beamThickness: number;
  readonly foundationY: number;
  readonly foundationH: number;
  readonly studioRows: number;
  readonly attic: HouseRoomRect | null;
  readonly studio: HouseRoomRect;
  readonly sandboxes: readonly HouseRoomRect[];
}

export interface HouseOptions extends HouseRoomCounts {
  palette?: PaletteKey;
  seed?: number;
  reducedMotion?: boolean;
  sandboxCount?: number;
  showAttic?: boolean;
  viewportHeight?: number;
  targetFps?: number;
}

export interface HouseController {
  setPalette(key: PaletteKey): void;
  setReducedMotion(reduced: boolean): void;
  setStructure(structure: HouseStructure, viewportHeight?: number): HouseLayout;
  resize(viewportHeight?: number): HouseLayout;
  getLayout(): HouseLayout;
  dispose(): void;
}
