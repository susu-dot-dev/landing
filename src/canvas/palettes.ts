import type { PaletteKey } from "./types";

export type RgbTuple = readonly [number, number, number];

export interface CityscapePalette {
  readonly name: string;
  readonly isDark: boolean;
  readonly skyTop: string;
  readonly skyMid: string;
  readonly skyHorizon: string;
  readonly cloudWash: string;
  readonly farHill: string;
  readonly farCity: string;
  readonly midCityFill: string;
  readonly midCityWash: string;
  readonly midCityInk: string;
  readonly heroFillLight: string;
  readonly heroFillMid: string;
  readonly heroFillDark: string;
  readonly heroRoof: string;
  readonly heroWash: string;
  readonly ink: string;
  readonly inkSoft: string;
  readonly hatch: string;
  readonly waterTop: string;
  readonly waterMid: string;
  readonly waterDeep: string;
  readonly waterShoreWash: string;
  readonly waterPoolWash: string;
  readonly waterInkStroke: string;
  readonly waterLightStroke: string;
  readonly windowWarm: string;
  readonly windowBright: string;
  readonly lantern: string;
  readonly smoke: string;
  readonly mote: string;
}

export interface LetteringPalette {
  readonly outline: string;
  readonly outlineGhost: string;
  readonly paperUnder: string;
  readonly markerTop: RgbTuple;
  readonly markerBot: RgbTuple;
  readonly hatchPrimary: string;
  readonly hatchShadow: string;
  readonly pencilTop: RgbTuple;
  readonly pencilBot: RgbTuple;
  readonly nibColor: string;
  readonly nibAccent: string;
}

export interface MapPalette {
  readonly paper: string;
  readonly parchmentEdge: string;
  readonly landWash: string;
  readonly hillWash: string;
  readonly mountainWash: string;
  readonly forestWash: string;
  readonly seaWash: string;
  readonly ink: string;
  readonly inkSoft: string;
  readonly inkFaint: string;
  readonly hatch: string;
  readonly waterLine: string;
  readonly river: string;
  readonly accent: string;
  readonly buildingFill: string;
  readonly buildingRoof: string;
}

export interface HousePalette {
  readonly isDark: boolean;
  readonly skyTop: string;
  readonly skyMid: string;
  readonly skyHorizon: string;
  readonly cloudWash: string;
  readonly farHill: string;
  readonly midHill: string;
  readonly neighborFill: string;
  readonly neighborWash: string;
  readonly foliageFill: string;
  readonly foliageShadow: string;
  readonly roofFill: string;
  readonly roofHighlight: string;
  readonly roofShadow: string;
  readonly wallCut: string;
  readonly timberDark: string;
  readonly timberMid: string;
  readonly studioWall: string;
  readonly sandboxWall: string;
  readonly atticWall: string;
  readonly interiorShade: string;
  readonly floorWood: string;
  readonly floorShadow: string;
  readonly propInk: string;
  readonly propFill: string;
  readonly windowSky: string;
  readonly stoneLight: string;
  readonly stoneDark: string;
  readonly groundWash: string;
  readonly waterTop: string;
  readonly waterStroke: string;
  readonly ink: string;
  readonly inkSoft: string;
  readonly hatch: string;
  readonly lanternCore: string;
  readonly lanternGlow: string;
  readonly lanternAccent: string;
  readonly smoke: string;
  readonly mote: string;
}

export const CITYSCAPE_PALETTES: Record<PaletteKey, CityscapePalette> = {
  sumi: {
    name: "Sumi & Vermilion",
    isDark: false,
    skyTop: "#f5efe4",
    skyMid: "#efe6d6",
    skyHorizon: "#e1d4be",
    cloudWash: "rgba(136, 124, 108, 0.085)",
    farHill: "rgba(124, 117, 108, 0.24)",
    farCity: "rgba(84, 80, 76, 0.34)",
    midCityFill: "#dfd5c4",
    midCityWash: "rgba(66, 63, 60, 0.24)",
    midCityInk: "rgba(38, 35, 33, 0.62)",
    heroFillLight: "#ece3d2",
    heroFillMid: "#d9ceb9",
    heroFillDark: "#c4b79f",
    heroRoof: "#2e2b29",
    heroWash: "rgba(32, 29, 27, 0.20)",
    ink: "#1a1816",
    inkSoft: "rgba(26, 24, 22, 0.56)",
    hatch: "rgba(26, 24, 22, 0.36)",
    waterTop: "#bcc1c5",
    waterMid: "#a5aeb5",
    waterDeep: "#8c97a1",
    waterShoreWash: "rgba(38, 42, 48, 0.22)",
    waterPoolWash: "rgba(56, 64, 74, 0.11)",
    waterInkStroke: "rgba(34, 38, 44, 0.32)",
    waterLightStroke: "rgba(248, 243, 234, 0.48)",
    windowWarm: "#f09446",
    windowBright: "#ffcf7d",
    lantern: "#d4492e",
    smoke: "rgba(72, 66, 60, 0.16)",
    mote: "rgba(230, 118, 62, 0.42)",
  },
  twilight: {
    name: "Indigo Dusk",
    isDark: false,
    skyTop: "#dfe5ee",
    skyMid: "#cdd7e5",
    skyHorizon: "#b4c2d6",
    cloudWash: "rgba(72, 92, 124, 0.11)",
    farHill: "rgba(78, 96, 124, 0.30)",
    farCity: "rgba(54, 69, 94, 0.42)",
    midCityFill: "#c3cddb",
    midCityWash: "rgba(38, 52, 78, 0.30)",
    midCityInk: "rgba(24, 34, 54, 0.68)",
    heroFillLight: "#d3dce8",
    heroFillMid: "#b5c3d6",
    heroFillDark: "#95a7c0",
    heroRoof: "#1c2638",
    heroWash: "rgba(20, 30, 48, 0.28)",
    ink: "#131a29",
    inkSoft: "rgba(19, 26, 41, 0.6)",
    hatch: "rgba(19, 26, 41, 0.38)",
    waterTop: "#a3b3c9",
    waterMid: "#8a9eb9",
    waterDeep: "#7187a6",
    waterShoreWash: "rgba(22, 34, 54, 0.26)",
    waterPoolWash: "rgba(36, 52, 78, 0.12)",
    waterInkStroke: "rgba(22, 34, 54, 0.32)",
    waterLightStroke: "rgba(242, 247, 253, 0.44)",
    windowWarm: "#eb9d3d",
    windowBright: "#ffe194",
    lantern: "#df8b2c",
    smoke: "rgba(42, 56, 82, 0.18)",
    mote: "rgba(245, 192, 98, 0.46)",
  },
  nocturne: {
    name: "Moonlit Ink",
    isDark: true,
    skyTop: "#16202c",
    skyMid: "#1e2b3b",
    skyHorizon: "#2e3e52",
    cloudWash: "rgba(176, 202, 224, 0.08)",
    farHill: "rgba(14, 21, 31, 0.65)",
    farCity: "rgba(14, 20, 30, 0.78)",
    midCityFill: "#1a2534",
    midCityWash: "rgba(8, 13, 20, 0.55)",
    midCityInk: "rgba(186, 204, 218, 0.34)",
    heroFillLight: "#212f41",
    heroFillMid: "#172230",
    heroFillDark: "#101824",
    heroRoof: "#0b1018",
    heroWash: "rgba(6, 10, 16, 0.48)",
    ink: "#c7d5de",
    inkSoft: "rgba(199, 213, 222, 0.44)",
    hatch: "rgba(199, 213, 222, 0.22)",
    waterTop: "#3c5066",
    waterMid: "#2e4054",
    waterDeep: "#223142",
    waterShoreWash: "rgba(8, 14, 22, 0.34)",
    waterPoolWash: "rgba(12, 20, 30, 0.16)",
    waterInkStroke: "rgba(14, 22, 32, 0.42)",
    waterLightStroke: "rgba(188, 224, 218, 0.28)",
    windowWarm: "#6bc7b7",
    windowBright: "#f4dfa2",
    lantern: "#78d4c3",
    smoke: "rgba(184, 204, 220, 0.12)",
    mote: "rgba(126, 222, 204, 0.45)",
  },
};

export const LETTERING_PALETTES: Record<PaletteKey, LetteringPalette> = {
  sumi: {
    outline: "#191715",
    outlineGhost: "rgba(25, 23, 21, 0.34)",
    paperUnder: "rgba(246, 240, 229, 0.72)",
    markerTop: [226, 86, 52],
    markerBot: [176, 46, 30],
    hatchPrimary: "rgba(201, 68, 42, 0.82)",
    hatchShadow: "rgba(28, 25, 23, 0.56)",
    pencilTop: [216, 76, 44],
    pencilBot: [162, 42, 28],
    nibColor: "#231e1c",
    nibAccent: "#d4492e",
  },
  twilight: {
    outline: "#131a29",
    outlineGhost: "rgba(19, 26, 41, 0.36)",
    paperUnder: "rgba(226, 232, 240, 0.72)",
    markerTop: [236, 168, 62],
    markerBot: [189, 108, 34],
    hatchPrimary: "rgba(210, 134, 42, 0.85)",
    hatchShadow: "rgba(20, 30, 50, 0.58)",
    pencilTop: [228, 152, 52],
    pencilBot: [174, 96, 28],
    nibColor: "#161e2e",
    nibAccent: "#d88a2e",
  },
  nocturne: {
    outline: "#e6e2d4",
    outlineGhost: "rgba(230, 226, 212, 0.36)",
    paperUnder: "rgba(24, 34, 46, 0.74)",
    markerTop: [142, 224, 206],
    markerBot: [74, 158, 148],
    hatchPrimary: "rgba(120, 212, 194, 0.86)",
    hatchShadow: "rgba(232, 228, 214, 0.45)",
    pencilTop: [134, 218, 200],
    pencilBot: [78, 162, 152],
    nibColor: "#efeae0",
    nibAccent: "#78d4c3",
  },
};

export const MAP_PALETTES: Record<PaletteKey, MapPalette> = {
  sumi: {
    paper: "#f5efe4",
    parchmentEdge: "#ddd0b8",
    landWash: "rgba(218, 204, 178, 0.28)",
    hillWash: "rgba(182, 166, 138, 0.22)",
    mountainWash: "rgba(128, 118, 104, 0.22)",
    forestWash: "rgba(132, 142, 114, 0.22)",
    seaWash: "rgba(155, 166, 174, 0.34)",
    ink: "#1a1816",
    inkSoft: "rgba(26, 24, 22, 0.58)",
    inkFaint: "rgba(26, 24, 22, 0.24)",
    hatch: "rgba(26, 24, 22, 0.34)",
    waterLine: "rgba(34, 38, 44, 0.34)",
    river: "rgba(108, 128, 142, 0.52)",
    accent: "#d4492e",
    buildingFill: "#ece3d2",
    buildingRoof: "#2e2b29",
  },
  twilight: {
    paper: "#dfe5ee",
    parchmentEdge: "#b4c2d6",
    landWash: "rgba(176, 190, 212, 0.26)",
    hillWash: "rgba(146, 162, 188, 0.24)",
    mountainWash: "rgba(92, 108, 136, 0.22)",
    forestWash: "rgba(104, 128, 148, 0.22)",
    seaWash: "rgba(124, 146, 176, 0.36)",
    ink: "#131a29",
    inkSoft: "rgba(19, 26, 41, 0.62)",
    inkFaint: "rgba(19, 26, 41, 0.25)",
    hatch: "rgba(19, 26, 41, 0.36)",
    waterLine: "rgba(22, 34, 54, 0.34)",
    river: "rgba(86, 114, 148, 0.52)",
    accent: "#df8b2c",
    buildingFill: "#d3dce8",
    buildingRoof: "#1c2638",
  },
  nocturne: {
    paper: "#16202c",
    parchmentEdge: "#0d141d",
    landWash: "rgba(34, 48, 66, 0.36)",
    hillWash: "rgba(42, 58, 78, 0.32)",
    mountainWash: "rgba(12, 18, 28, 0.42)",
    forestWash: "rgba(34, 62, 66, 0.34)",
    seaWash: "rgba(46, 64, 84, 0.52)",
    ink: "#c7d5de",
    inkSoft: "rgba(199, 213, 222, 0.48)",
    inkFaint: "rgba(199, 213, 222, 0.2)",
    hatch: "rgba(199, 213, 222, 0.24)",
    waterLine: "rgba(188, 224, 218, 0.28)",
    river: "rgba(98, 134, 154, 0.46)",
    accent: "#78d4c3",
    buildingFill: "#212f41",
    buildingRoof: "#0b1018",
  },
};

export const HOUSE_PALETTES: Record<PaletteKey, HousePalette> = {
  sumi: {
    isDark: false,
    skyTop: "#f5efe4",
    skyMid: "#efe6d6",
    skyHorizon: "#e1d4be",
    cloudWash: "rgba(136, 124, 108, 0.09)",
    farHill: "rgba(124, 117, 108, 0.22)",
    midHill: "rgba(96, 90, 82, 0.20)",
    neighborFill: "#dfd5c4",
    neighborWash: "rgba(66, 63, 60, 0.20)",
    foliageFill: "rgba(94, 106, 82, 0.34)",
    foliageShadow: "rgba(42, 48, 36, 0.28)",
    roofFill: "#2f2b28",
    roofHighlight: "rgba(245, 239, 228, 0.14)",
    roofShadow: "rgba(18, 16, 14, 0.38)",
    wallCut: "#d6cab4",
    timberDark: "#4b3c2f",
    timberMid: "#7c6550",
    studioWall: "#f4ecdc",
    sandboxWall: "#eae0cc",
    atticWall: "#e0d5bf",
    interiorShade: "rgba(46, 36, 26, 0.11)",
    floorWood: "#cbb698",
    floorShadow: "rgba(42, 32, 22, 0.22)",
    propInk: "rgba(26, 24, 22, 0.42)",
    propFill: "rgba(182, 162, 134, 0.24)",
    windowSky: "#eae2d2",
    stoneLight: "#cec2ad",
    stoneDark: "#b4a68f",
    groundWash: "rgba(116, 108, 92, 0.26)",
    waterTop: "rgba(155, 166, 174, 0.36)",
    waterStroke: "rgba(34, 38, 44, 0.26)",
    ink: "#1a1816",
    inkSoft: "rgba(26, 24, 22, 0.56)",
    hatch: "rgba(26, 24, 22, 0.32)",
    lanternCore: "#ffcf7d",
    lanternGlow: "#f09446",
    lanternAccent: "#d4492e",
    smoke: "rgba(72, 66, 60, 0.18)",
    mote: "rgba(230, 118, 62, 0.42)",
  },
  twilight: {
    isDark: false,
    skyTop: "#dfe5ee",
    skyMid: "#cdd7e5",
    skyHorizon: "#b4c2d6",
    cloudWash: "rgba(72, 92, 124, 0.11)",
    farHill: "rgba(78, 96, 124, 0.28)",
    midHill: "rgba(56, 72, 98, 0.24)",
    neighborFill: "#c3cddb",
    neighborWash: "rgba(38, 52, 78, 0.24)",
    foliageFill: "rgba(64, 86, 104, 0.34)",
    foliageShadow: "rgba(28, 40, 58, 0.30)",
    roofFill: "#1c2638",
    roofHighlight: "rgba(223, 229, 238, 0.14)",
    roofShadow: "rgba(10, 16, 28, 0.40)",
    wallCut: "#b5c3d6",
    timberDark: "#2a374f",
    timberMid: "#4d607e",
    studioWall: "#e4eaf3",
    sandboxWall: "#d5dfec",
    atticWall: "#c6d3e3",
    interiorShade: "rgba(24, 36, 58, 0.13)",
    floorWood: "#a4b6ce",
    floorShadow: "rgba(20, 30, 48, 0.24)",
    propInk: "rgba(19, 26, 41, 0.44)",
    propFill: "rgba(126, 146, 174, 0.24)",
    windowSky: "#cfd9e7",
    stoneLight: "#a7b8cf",
    stoneDark: "#8c9fb8",
    groundWash: "rgba(68, 86, 112, 0.28)",
    waterTop: "rgba(124, 146, 176, 0.38)",
    waterStroke: "rgba(22, 34, 54, 0.28)",
    ink: "#131a29",
    inkSoft: "rgba(19, 26, 41, 0.60)",
    hatch: "rgba(19, 26, 41, 0.34)",
    lanternCore: "#ffe194",
    lanternGlow: "#eb9d3d",
    lanternAccent: "#df8b2c",
    smoke: "rgba(42, 56, 82, 0.20)",
    mote: "rgba(245, 192, 98, 0.46)",
  },
  nocturne: {
    isDark: true,
    skyTop: "#16202c",
    skyMid: "#1e2b3b",
    skyHorizon: "#2e3e52",
    cloudWash: "rgba(176, 202, 224, 0.08)",
    farHill: "rgba(14, 21, 31, 0.64)",
    midHill: "rgba(10, 16, 25, 0.72)",
    neighborFill: "#182332",
    neighborWash: "rgba(8, 13, 20, 0.55)",
    foliageFill: "rgba(24, 48, 52, 0.52)",
    foliageShadow: "rgba(8, 16, 22, 0.58)",
    roofFill: "#0b1018",
    roofHighlight: "rgba(199, 213, 222, 0.14)",
    roofShadow: "rgba(4, 7, 12, 0.55)",
    wallCut: "#192433",
    timberDark: "#0d141e",
    timberMid: "#1d2b3e",
    studioWall: "#233245",
    sandboxWall: "#1c2939",
    atticWall: "#162130",
    interiorShade: "rgba(6, 10, 16, 0.36)",
    floorWood: "#1a2736",
    floorShadow: "rgba(6, 10, 16, 0.48)",
    propInk: "rgba(199, 213, 222, 0.32)",
    propFill: "rgba(14, 22, 32, 0.36)",
    windowSky: "#172332",
    stoneLight: "#1e2b3c",
    stoneDark: "#141e2b",
    groundWash: "rgba(10, 16, 24, 0.56)",
    waterTop: "rgba(46, 64, 84, 0.52)",
    waterStroke: "rgba(188, 224, 218, 0.24)",
    ink: "#c7d5de",
    inkSoft: "rgba(199, 213, 222, 0.44)",
    hatch: "rgba(199, 213, 222, 0.20)",
    lanternCore: "#f4dfa2",
    lanternGlow: "#6bc7b7",
    lanternAccent: "#78d4c3",
    smoke: "rgba(184, 204, 220, 0.14)",
    mote: "rgba(126, 222, 204, 0.45)",
  },
};
