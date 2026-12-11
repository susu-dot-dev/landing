import type { HouseLayout, HouseRoomCounts, HouseRoomRect } from "./types";

/** Maximum sandbox chambers placed side-by-side on a single floor on desktop. */
export const SANDBOX_ROOMS_PER_FLOOR = 2;

/**
 * Pure deterministic layout engine shared by `InkHouse` (canvas) and `AgentHouse` (DOM overlays)
 * so interactive soot sprites and room headers sit pixel-aligned inside the hand-inked cutaway.
 *
 * Main studio, attic, and sandbox heights grow dynamically when a room holds multiple rows of
 * agents, and additional visible sandboxes stack onto new floors (up to 2 rooms per floor on
 * desktop, 1 per floor on mobile).
 */
export function computeHouseLayout(
  viewportWidth: number,
  viewportHeight: number,
  sandboxCount: number,
  showAttic: boolean,
  counts: HouseRoomCounts = {},
): HouseLayout {
  const width = Math.max(320, Math.round(viewportWidth));
  const minViewportH = Math.max(480, Math.round(viewportHeight));
  const isMobile = width < 720;

  const topClearance = isMobile ? 164 : 92;
  const roofH = isMobile ? 78 : 114;
  const wallThickness = isMobile ? 10 : 15;
  const beamThickness = isMobile ? 12 : 16;
  const foundationH = isMobile ? 28 : 36;
  const footerClearance = isMobile ? 76 : 64;

  const houseW = isMobile
    ? Math.max(296, width - 24)
    : Math.min(860, Math.max(620, Math.round(width * 0.78)));
  const houseX = Math.round((width - houseW) / 2);
  const innerW = houseW - wallThickness * 2;

  const studioCols = isMobile ? 2 : Math.max(3, Math.floor((innerW - 28) / 150));
  const studioRows = Math.max(1, Math.ceil((counts.studioAgentCount ?? 0) / studioCols));
  const studioRowStep = isMobile ? 126 : 132;
  const studioH = (isMobile ? 228 : 232) + (studioRows - 1) * studioRowStep;

  const atticRows = showAttic
    ? Math.max(1, Math.ceil((counts.atticAgentCount ?? 0) / studioCols))
    : 0;
  const atticH = showAttic ? (isMobile ? 174 : 172) + (atticRows - 1) * (isMobile ? 112 : 116) : 0;

  const visibleSandboxes = Math.max(0, sandboxCount);
  const cols = isMobile ? 1 : Math.max(1, Math.min(SANDBOX_ROOMS_PER_FLOOR, visibleSandboxes));
  const sandboxRows = visibleSandboxes > 0 ? Math.ceil(visibleSandboxes / cols) : 0;
  const sandboxRoomW = (innerW - wallThickness * (cols - 1)) / cols;
  const sandboxPerRow = Math.max(1, Math.floor((sandboxRoomW - 24) / 142));
  const sandboxAgentRows = Math.max(
    1,
    Math.ceil((counts.sandboxMaxAgentCount ?? 0) / sandboxPerRow),
  );
  const sandboxRowH = (isMobile ? 214 : 216) + (sandboxAgentRows - 1) * (isMobile ? 124 : 130);

  let bodyH = studioH;
  if (showAttic) bodyH += atticH + beamThickness;
  if (sandboxRows > 0) {
    bodyH += sandboxRows * (beamThickness + sandboxRowH);
  }
  // Bottom sill timber thickness
  bodyH += beamThickness;

  const contentTotalH = topClearance + roofH + bodyH + foundationH + footerClearance;
  const height = Math.max(minViewportH, contentTotalH);

  // Vertically center the house nicely when it fits comfortably inside the viewport.
  const extraY = Math.max(0, Math.round((height - contentTotalH) * 0.42));
  const roofTopY = topClearance + extraY;
  const houseY = roofTopY + roofH;

  let cursorY = houseY;
  let attic: HouseRoomRect | null = null;
  if (showAttic) {
    attic = {
      x: houseX + wallThickness,
      y: cursorY,
      w: innerW,
      h: atticH,
    };
    cursorY += atticH + beamThickness;
  }

  const studio: HouseRoomRect = {
    x: houseX + wallThickness,
    y: cursorY,
    w: innerW,
    h: studioH,
  };
  cursorY += studioH;

  const sandboxes: HouseRoomRect[] = [];
  if (visibleSandboxes > 0) {
    for (let row = 0; row < sandboxRows; row++) {
      cursorY += beamThickness;
      const startIdx = row * cols;
      const rowCount = Math.min(cols, visibleSandboxes - startIdx);
      const totalPartitionW = wallThickness * (rowCount - 1);
      const roomW = (innerW - totalPartitionW) / rowCount;

      for (let c = 0; c < rowCount; c++) {
        const rx = houseX + wallThickness + c * (roomW + wallThickness);
        const rw = c === rowCount - 1 ? houseX + houseW - wallThickness - rx : Math.round(roomW);
        sandboxes.push({
          x: Math.round(rx),
          y: cursorY,
          w: Math.round(rw),
          h: sandboxRowH,
        });
      }
      cursorY += sandboxRowH;
    }
  }

  const houseH = bodyH;
  const foundationY = houseY + houseH;

  return {
    width,
    height,
    isMobile,
    houseX,
    houseY,
    houseW,
    houseH,
    roofTopY,
    wallThickness,
    beamThickness,
    foundationY,
    foundationH,
    studioRows,
    attic,
    studio,
    sandboxes,
  };
}
