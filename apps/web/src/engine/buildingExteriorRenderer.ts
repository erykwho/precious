import { Container, Graphics, Text, TextStyle } from 'pixi.js';
import {
  BuildingFootprint,
  BuildingKind,
  CityId,
  EdgeKind,
  RoomKind,
  isResidentialBuildingKind,
  tileKey,
} from '@precious/core';
import type { FlatRoofVariant, WallMaterialKind } from '../assets/proceduralMaterials';
import {
  type CameraProjection,
  DEFAULT_PROJECTION,
  isNormalFacingCamera,
  tileDepth,
  tileToWorld,
} from './isoMath';
import { drawIsoPrism, isoLocal, shadeHex } from './streetscapeRenderer';

export function resolveBuildingWallMaterial(
  building: BuildingFootprint | null,
  cityId: CityId,
  isExterior: boolean,
): WallMaterialKind {
  if (!building || !isExterior) {
    return 'stucco';
  }
  switch (building.kind) {
    case 'civic_hall':
    case 'clinic':
    case 'office_plaza':
    case 'work_building':
    case 'gas_station':
      return 'stone';
    case 'market_building':
    case 'bookstore':
      return 'brick';
    case 'bakery':
    case 'cafe':
    case 'player_home':
      return 'stucco';
    case 'neighbor_house': {
      if (building.palette === 'brick') {
        return 'brick';
      }
      const h = Math.abs(building.minTx * 19 + building.minTy * 37) % 4;
      if (cityId === 'serra_verde') {
        return h === 0 ? 'stone' : 'clapboard';
      }
      if (cityId === 'porto_sol') {
        return h < 2 ? 'stone' : 'clapboard';
      }
      return h < 2 ? 'stucco' : h === 2 ? 'clapboard' : 'brick';
    }
  }
}

export function resolveFlatRoofVariant(kind: BuildingKind): FlatRoofVariant {
  if (
    kind === 'work_building' ||
    kind === 'office_plaza' ||
    kind === 'civic_hall' ||
    kind === 'gas_station'
  ) {
    return 'tar_dark';
  }
  return 'tar_warm';
}

export interface BuildingArchetypeTheme {
  badgeText: string;
  signBg: number;
  signBorder: number;
  signTextHex: string;
  awningColorA?: number;
  awningColorB?: number;
  roofType: 'pitched_residential' | 'flat_commercial' | 'civic_dome' | 'gas_canopy';
  mapColor: string;
  mapLabel: string;
}

export const BUILDING_ARCHETYPE_THEME: Record<BuildingKind, BuildingArchetypeTheme> = {
  player_home: {
    badgeText: 'SUA CASA',
    signBg: 0x0284c7,
    signBorder: 0x7dd3fc,
    signTextHex: '#f8fafc',
    roofType: 'pitched_residential',
    mapColor: '#38bdf8',
    mapLabel: 'Casa',
  },
  neighbor_house: {
    badgeText: 'CASA',
    signBg: 0x475569,
    signBorder: 0x94a3b8,
    signTextHex: '#f8fafc',
    roofType: 'pitched_residential',
    mapColor: '#94a3b8',
    mapLabel: 'Residência',
  },
  work_building: {
    badgeText: 'TRABALHO',
    signBg: 0xb45309,
    signBorder: 0xfbbf24,
    signTextHex: '#fffbeb',
    roofType: 'flat_commercial',
    mapColor: '#fbbf24',
    mapLabel: 'Trabalho',
  },
  market_building: {
    badgeText: 'MERCADO',
    signBg: 0x047857,
    signBorder: 0x34d399,
    signTextHex: '#ecfdf5',
    awningColorA: 0x059669,
    awningColorB: 0xf8fafc,
    roofType: 'flat_commercial',
    mapColor: '#34d399',
    mapLabel: 'Mercado',
  },
  cafe: {
    badgeText: 'CAFÉ',
    signBg: 0x78350f,
    signBorder: 0xf59e0b,
    signTextHex: '#fef3c7',
    awningColorA: 0xb45309,
    awningColorB: 0xfef3c7,
    roofType: 'flat_commercial',
    mapColor: '#f59e0b',
    mapLabel: 'Café',
  },
  bakery: {
    badgeText: 'PADARIA',
    signBg: 0x9a3412,
    signBorder: 0xfdba74,
    signTextHex: '#fff7ed',
    awningColorA: 0xd97706,
    awningColorB: 0xfffbeb,
    roofType: 'flat_commercial',
    mapColor: '#fb923c',
    mapLabel: 'Padaria',
  },
  clinic: {
    badgeText: 'CLÍNICA',
    signBg: 0x0f766e,
    signBorder: 0x5eead4,
    signTextHex: '#f0fdfa',
    awningColorA: 0x0ea5e9,
    awningColorB: 0xf8fafc,
    roofType: 'flat_commercial',
    mapColor: '#f43f5e',
    mapLabel: 'Clínica',
  },
  bookstore: {
    badgeText: 'LIVRARIA',
    signBg: 0x4c1d95,
    signBorder: 0xc4b5fd,
    signTextHex: '#f5f3ff',
    awningColorA: 0x6d28d9,
    awningColorB: 0xf5f3ff,
    roofType: 'flat_commercial',
    mapColor: '#a78bfa',
    mapLabel: 'Livraria',
  },
  civic_hall: {
    badgeText: 'CENTRO CÍVICO',
    signBg: 0x1e3a8a,
    signBorder: 0xfacc15,
    signTextHex: '#f8fafc',
    roofType: 'civic_dome',
    mapColor: '#60a5fa',
    mapLabel: 'Centro Cívico',
  },
  gas_station: {
    badgeText: 'POSTO SOL',
    signBg: 0xb91c1c,
    signBorder: 0xfacc15,
    signTextHex: '#fefce8',
    roofType: 'gas_canopy',
    mapColor: '#ef4444',
    mapLabel: 'Posto',
  },
  office_plaza: {
    badgeText: 'PORTO PLAZA',
    signBg: 0x1e293b,
    signBorder: 0x38bdf8,
    signTextHex: '#f8fafc',
    awningColorA: 0x334155,
    awningColorB: 0x94a3b8,
    roofType: 'flat_commercial',
    mapColor: '#818cf8',
    mapLabel: 'Escritórios',
  },
};

export function wallPoint(
  side: 'north' | 'west',
  along: number,
  out: number,
  z: number,
  proj: CameraProjection = DEFAULT_PROJECTION,
  outSign: 1 | -1 = 1,
): [number, number] {
  if (side === 'north') {
    return isoLocal(0, 0, along, -0.5 + out * outSign, z, proj);
  }
  return isoLocal(0, 0, -0.5 + out * outSign, along, z, proj);
}

/**
 * Returns the world-space 4-vertex polygon (8 numbers) for an exterior window pane
 * and the ground spill center right outside it, on any of the 4 cardinal exterior walls.
 */
export function getWindowLightWorldPos(
  side: 'north' | 'west',
  tx: number,
  ty: number,
  proj: CameraProjection = DEFAULT_PROJECTION,
  outSign: 1 | -1 = 1,
): { panePoly: number[]; spillX: number; spillY: number } {
  const pos = tileToWorld(tx, ty, 0, proj);
  const p0 = wallPoint(side, -0.28, 0.035, 14, proj, outSign);
  const p1 = wallPoint(side, 0.28, 0.035, 14, proj, outSign);
  const p2 = wallPoint(side, 0.28, 0.035, 32, proj, outSign);
  const p3 = wallPoint(side, -0.28, 0.035, 32, proj, outSign);
  const spill =
    side === 'north'
      ? isoLocal(pos.x, pos.y, 0, -0.5 + 0.75 * outSign, 0, proj)
      : isoLocal(pos.x, pos.y, -0.5 + 0.75 * outSign, 0, 0, proj);
  return {
    panePoly: [
      pos.x + p0[0],
      pos.y + p0[1],
      pos.x + p1[0],
      pos.y + p1[1],
      pos.x + p2[0],
      pos.y + p2[1],
      pos.x + p3[0],
      pos.y + p3[1],
    ],
    spillX: spill[0],
    spillY: spill[1],
  };
}

function drawWallQuad(
  g: Graphics,
  side: 'north' | 'west',
  a0: number,
  a1: number,
  z0: number,
  z1: number,
  out = 0.025,
  proj: CameraProjection = DEFAULT_PROJECTION,
  outSign: 1 | -1 = 1,
): Graphics {
  const p0 = wallPoint(side, a0, out, z0, proj, outSign);
  const p1 = wallPoint(side, a1, out, z0, proj, outSign);
  const p2 = wallPoint(side, a1, out, z1, proj, outSign);
  const p3 = wallPoint(side, a0, out, z1, proj, outSign);
  return g.poly([...p0, ...p1, ...p2, ...p3]);
}

function drawWallLine(
  g: Graphics,
  side: 'north' | 'west',
  a0: number,
  z0: number,
  a1: number,
  z1: number,
  out = 0.032,
  proj: CameraProjection = DEFAULT_PROJECTION,
  outSign: 1 | -1 = 1,
): Graphics {
  const p0 = wallPoint(side, a0, out, z0, proj, outSign);
  const p1 = wallPoint(side, a1, out, z1, proj, outSign);
  return g.moveTo(p0[0], p0[1]).lineTo(p1[0], p1[1]);
}

export interface EdgeStateOverlayParams {
  isLocked: boolean;
  isHomeLock: boolean;
  isWindowOpen: boolean;
  isCurtainClosed: boolean;
  /** Deterministic [-1, 1] breeze sway factor when window is open */
  breezeSway?: number;
}

/**
 * Draws dynamic M4/M5 visual state overlays on a reusable per-edge Graphics node
 * under the active CameraProjection across all 4 wall orientations:
 * - Locked door padlock badge (amber for player_home lock, red for locked neighbor door)
 * - Closed curtains (opaque pleated drape + curtain rod blocking window pane; gently billows if window is open)
 * - Open window (darkened lower aperture + raised sash + swaying sheer side curtains + animated airflow wisps)
 */
export function drawEdgeStateOverlay(
  g: Graphics,
  side: 'north' | 'west',
  state: EdgeStateOverlayParams,
  proj: CameraProjection = DEFAULT_PROJECTION,
  outSign: 1 | -1 = 1,
): void {
  g.clear();
  if (proj.zScale < 0.08) {
    return;
  }
  const sway = state.breezeSway ?? 0;

  if (state.isLocked) {
    const center = wallPoint(side, 0, 0.055, 17, proj, outSign);
    const badgeScale = Math.max(0.55, Math.min(1, proj.zScale));
    g.circle(center[0], center[1], 5.5 * badgeScale).fill({ color: 0x0f172a, alpha: 0.88 });
    const bodyColor = state.isHomeLock ? 0xf59e0b : 0xef4444;
    g.moveTo(center[0] - 2.2 * badgeScale, center[1] - 1.5 * badgeScale)
      .arc(center[0], center[1] - 1.5 * badgeScale, 2.2 * badgeScale, Math.PI, 0)
      .stroke({ color: 0xf8fafc, width: 1.3 });
    g.roundRect(
      center[0] - 2.8 * badgeScale,
      center[1] - 1.2 * badgeScale,
      5.6 * badgeScale,
      4.4 * badgeScale,
      1,
    ).fill(bodyColor);
    g.circle(center[0], center[1] + 1 * badgeScale, 0.9 * badgeScale).fill(0x0f172a);
    return;
  }

  if (state.isCurtainClosed) {
    if (state.isWindowOpen && Math.abs(sway) > 0.01) {
      const botOut = 0.045 + sway * 0.025;
      const lat = sway * 0.035;
      const tl = wallPoint(side, -0.28, 0.045, 32, proj, outSign);
      const tr = wallPoint(side, 0.28, 0.045, 32, proj, outSign);
      const br = wallPoint(side, 0.28 + lat, botOut, 14, proj, outSign);
      const bl = wallPoint(side, -0.28 + lat, botOut, 14, proj, outSign);
      g.poly([...tl, ...tr, ...br, ...bl])
        .fill(0xfef3c7)
        .stroke({ color: 0x92400e, width: 1.1 });
      for (const pleat of [-0.14, 0, 0.14]) {
        const pTop = wallPoint(side, pleat, 0.048, 31.5, proj, outSign);
        const pBot = wallPoint(side, pleat + lat, botOut + 0.003, 14.5, proj, outSign);
        g.moveTo(pTop[0], pTop[1]).lineTo(pBot[0], pBot[1]).stroke({ color: 0xd6d3d1, width: 1 });
      }
    } else {
      drawWallQuad(g, side, -0.28, 0.28, 14, 32, 0.045, proj, outSign)
        .fill(0xfef3c7)
        .stroke({ color: 0x92400e, width: 1.1 });
      for (const pleat of [-0.14, 0, 0.14]) {
        drawWallLine(g, side, pleat, 14.5, pleat, 31.5, 0.048, proj, outSign).stroke({
          color: 0xd6d3d1,
          width: 1,
        });
      }
    }
    drawWallLine(g, side, -0.32, 32.5, 0.32, 32.5, 0.052, proj, outSign).stroke({
      color: 0x78350f,
      width: 1.6,
    });
    return;
  }

  if (state.isWindowOpen) {
    drawWallQuad(g, side, -0.24, 0.24, 14, 22, 0.04, proj, outSign).fill({ color: 0x0f172a, alpha: 0.65 });
    drawWallLine(g, side, -0.26, 22.5, 0.26, 22.5, 0.046, proj, outSign).stroke({
      color: 0xf8fafc,
      width: 1.5,
    });
    const sheerOut = 0.048 + Math.abs(sway) * 0.018;
    const sheerLat = sway * 0.045;
    for (const [a0, a1] of [
      [-0.28, -0.18],
      [0.18, 0.28],
    ] as const) {
      const c0 = wallPoint(side, a0, 0.047, 31.5, proj, outSign);
      const c1 = wallPoint(side, a1, 0.047, 31.5, proj, outSign);
      const c2 = wallPoint(side, a1 + sheerLat, sheerOut, 15, proj, outSign);
      const c3 = wallPoint(side, a0 + sheerLat, sheerOut, 15, proj, outSign);
      g.poly([...c0, ...c1, ...c2, ...c3]).fill({ color: 0xfef3c7, alpha: 0.65 });
    }
    const wShift = sway * 0.05;
    const zLift = Math.abs(sway) * 0.7;
    const w0 = wallPoint(side, -0.14 + wShift, 0.052, 17 + zLift, proj, outSign);
    const w1 = wallPoint(side, 0.14 + wShift, 0.052, 18.5 + zLift, proj, outSign);
    g.moveTo(w0[0], w0[1]).lineTo(w1[0], w1[1]).stroke({ color: 0x7dd3fc, width: 1.2, alpha: 0.8 });
    const w2 = wallPoint(side, -0.1 - wShift * 0.7, 0.052, 19.5 - zLift * 0.4, proj, outSign);
    const w3 = wallPoint(side, 0.16 - wShift * 0.7, 0.052, 20.5 - zLift * 0.4, proj, outSign);
    g.moveTo(w2[0], w2[1]).lineTo(w3[0], w3[1]).stroke({ color: 0x7dd3fc, width: 1.1, alpha: 0.65 });
  }
}

/**
 * Redraws an architectural windowStyle (4) or doorStyle (4) overlay into an existing Graphics node
 * under the active CameraProjection on any of the 4 exterior wall orientations.
 */
export function drawEdgeStyleOverlay(
  g: Graphics,
  edgeKind: EdgeKind,
  side: 'north' | 'west',
  building: BuildingFootprint,
  proj: CameraProjection = DEFAULT_PROJECTION,
  outSign: 1 | -1 = 1,
): void {
  g.clear();
  if (proj.zScale < 0.08) {
    return;
  }
  const isWindow = edgeKind === 'window';
  const isDoor =
    edgeKind === 'door_closed' || edgeKind === 'door_locked' || edgeKind === 'door_open';
  if (!isWindow && !isDoor) {
    return;
  }

  const isCommercial = !isResidentialBuildingKind(building.kind);
  const roofColor = building.style?.roofColor ?? 0x7c2d12;

  if (isWindow) {
    const windowStyle = building.style?.windowStyle ?? (isCommercial ? 'panoramic' : 'classic');

    if (windowStyle === 'classic') {
      drawWallQuad(g, side, -0.28, 0.28, 14, 32, 0.025, proj, outSign)
        .fill({ color: 0x7dd3fc, alpha: 0.55 })
        .stroke({ color: 0xf8fafc, width: 1.5 });
      drawWallLine(g, side, 0, 14, 0, 32, 0.032, proj, outSign).stroke({ color: 0xf1f5f9, width: 1.1 });
      drawWallLine(g, side, -0.28, 23, 0.28, 23, 0.032, proj, outSign).stroke({ color: 0xf1f5f9, width: 1.1 });
      drawWallQuad(g, side, -0.32, 0.32, 12.6, 14.3, 0.06, proj, outSign).fill(0xe2e8f0);
    } else if (windowStyle === 'arched') {
      const pts: number[] = [];
      pts.push(...wallPoint(side, -0.26, 0.025, 14, proj, outSign));
      pts.push(...wallPoint(side, 0.26, 0.025, 14, proj, outSign));
      pts.push(...wallPoint(side, 0.26, 0.025, 25, proj, outSign));
      pts.push(...wallPoint(side, 0.2, 0.025, 29.5, proj, outSign));
      pts.push(...wallPoint(side, 0.1, 0.025, 32.3, proj, outSign));
      pts.push(...wallPoint(side, 0, 0.025, 33.4, proj, outSign));
      pts.push(...wallPoint(side, -0.1, 0.025, 32.3, proj, outSign));
      pts.push(...wallPoint(side, -0.2, 0.025, 29.5, proj, outSign));
      pts.push(...wallPoint(side, -0.26, 0.025, 25, proj, outSign));
      g.poly(pts)
        .fill({ color: 0x93c5fd, alpha: 0.55 })
        .stroke({ color: 0xf8fafc, width: 1.5 });
      drawWallLine(g, side, 0, 14, 0, 33.2, 0.032, proj, outSign).stroke({ color: 0xf8fafc, width: 1 });
      drawWallLine(g, side, -0.26, 25, 0.26, 25, 0.032, proj, outSign).stroke({ color: 0xf8fafc, width: 1 });
      drawWallLine(g, side, 0, 25, -0.17, 30.5, 0.032, proj, outSign).stroke({ color: 0xf8fafc, width: 0.8 });
      drawWallLine(g, side, 0, 25, 0.17, 30.5, 0.032, proj, outSign).stroke({ color: 0xf8fafc, width: 0.8 });
      drawWallQuad(g, side, -0.3, 0.3, 12.6, 14.3, 0.06, proj, outSign).fill(0xd6d3d1);
    } else if (windowStyle === 'panoramic') {
      drawWallQuad(g, side, -0.42, 0.42, 12, 34, 0.025, proj, outSign)
        .fill({ color: 0x38bdf8, alpha: 0.48 })
        .stroke({ color: 0x1e293b, width: 1.7 });
      drawWallLine(g, side, -0.14, 12, -0.14, 34, 0.032, proj, outSign).stroke({ color: 0x334155, width: 1.1 });
      drawWallLine(g, side, 0.14, 12, 0.14, 34, 0.032, proj, outSign).stroke({ color: 0x334155, width: 1.1 });
      drawWallLine(g, side, -0.34, 17, -0.18, 31, 0.035, proj, outSign).stroke({
        color: 0xffffff,
        width: 1.6,
        alpha: 0.36,
      });
      drawWallLine(g, side, 0.04, 16, 0.2, 30, 0.035, proj, outSign).stroke({
        color: 0xffffff,
        width: 1.4,
        alpha: 0.32,
      });
    } else {
      const shutterColor = shadeHex(roofColor, 0.92);
      const louverColor = shadeHex(roofColor, 0.62);
      drawWallQuad(g, side, -0.22, 0.22, 14, 31, 0.025, proj, outSign)
        .fill({ color: 0x7dd3fc, alpha: 0.54 })
        .stroke({ color: 0xf8fafc, width: 1.3 });
      drawWallLine(g, side, 0, 14, 0, 31, 0.03, proj, outSign).stroke({ color: 0xf8fafc, width: 0.9 });
      drawWallLine(g, side, -0.22, 22.5, 0.22, 22.5, 0.03, proj, outSign).stroke({ color: 0xf8fafc, width: 0.9 });
      drawWallQuad(g, side, -0.4, -0.24, 14, 31, 0.034, proj, outSign)
        .fill(shutterColor)
        .stroke({ color: louverColor, width: 0.9 });
      drawWallQuad(g, side, 0.24, 0.4, 14, 31, 0.034, proj, outSign)
        .fill(shutterColor)
        .stroke({ color: louverColor, width: 0.9 });
      for (const lz of [18, 22.5, 27]) {
        drawWallLine(g, side, -0.38, lz, -0.26, lz, 0.04, proj, outSign).stroke({ color: louverColor, width: 0.8 });
        drawWallLine(g, side, 0.26, lz, 0.38, lz, 0.04, proj, outSign).stroke({ color: louverColor, width: 0.8 });
      }
      drawWallQuad(g, side, -0.26, 0.26, 12.6, 14.2, 0.06, proj, outSign).fill(0xe2e8f0);
    }
    return;
  }

  const doorStyle =
    building.style?.doorStyle ??
    (isCommercial
      ? building.kind === 'civic_hall' || building.kind === 'office_plaza'
        ? 'double'
        : 'glass'
      : 'wood');

  if (doorStyle === 'wood') {
    drawWallQuad(g, side, -0.24, 0.24, 0, 31, 0.03, proj, outSign)
      .fill(0xb45309)
      .stroke({ color: 0x78350f, width: 1.5 });
    drawWallQuad(g, side, -0.16, 0.16, 4, 13, 0.035, proj, outSign).fill(0x92400e);
    drawWallQuad(g, side, -0.16, 0.16, 17, 27, 0.035, proj, outSign).fill(0x92400e);
    const knob = wallPoint(side, 0.14, 0.045, 14, proj, outSign);
    g.circle(knob[0], knob[1], 1.5).fill(0xfacc15);
  } else if (doorStyle === 'painted') {
    const leafColor = shadeHex(roofColor, 0.88);
    drawWallQuad(g, side, -0.26, 0.26, 0, 32, 0.028, proj, outSign).fill(0xf8fafc);
    drawWallQuad(g, side, -0.21, 0.21, 0.5, 26.5, 0.034, proj, outSign)
      .fill(leafColor)
      .stroke({ color: shadeHex(leafColor, 0.65), width: 1 });
    drawWallQuad(g, side, -0.2, 0.2, 27.5, 31.2, 0.034, proj, outSign)
      .fill({ color: 0xbae6fd, alpha: 0.72 })
      .stroke({ color: 0xf8fafc, width: 0.8 });
    const knob = wallPoint(side, 0.13, 0.045, 13.5, proj, outSign);
    g.circle(knob[0], knob[1], 1.4).fill(0xfef08a);
  } else if (doorStyle === 'glass') {
    drawWallQuad(g, side, -0.26, 0.26, 0, 32, 0.03, proj, outSign)
      .fill(0x1e293b)
      .stroke({ color: 0x0f172a, width: 1.3 });
    drawWallQuad(g, side, -0.2, 0.2, 4, 29, 0.035, proj, outSign).fill({ color: 0x7dd3fc, alpha: 0.62 });
    drawWallLine(g, side, -0.14, 8, 0.12, 26, 0.04, proj, outSign).stroke({
      color: 0xffffff,
      width: 1.4,
      alpha: 0.4,
    });
    drawWallLine(g, side, -0.18, 14, 0.18, 14, 0.042, proj, outSign).stroke({ color: 0xe2e8f0, width: 1.8 });
  } else {
    drawWallQuad(g, side, -0.36, 0.36, 0, 33, 0.03, proj, outSign)
      .fill(0x334155)
      .stroke({ color: 0xf8fafc, width: 1.3 });
    drawWallQuad(g, side, -0.3, -0.04, 15, 29, 0.035, proj, outSign).fill({ color: 0x7dd3fc, alpha: 0.58 });
    drawWallQuad(g, side, 0.04, 0.3, 15, 29, 0.035, proj, outSign).fill({ color: 0x7dd3fc, alpha: 0.58 });
    drawWallLine(g, side, 0, 0, 0, 33, 0.038, proj, outSign).stroke({ color: 0x0f172a, width: 1.3 });
    drawWallLine(g, side, -0.06, 12, -0.06, 17, 0.042, proj, outSign).stroke({ color: 0xfacc15, width: 1.4 });
    drawWallLine(g, side, 0.06, 12, 0.06, 17, 0.042, proj, outSign).stroke({ color: 0xfacc15, width: 1.4 });
    drawWallQuad(g, side, -0.4, 0.4, 33, 36, 0.05, proj, outSign).fill(0xe2e8f0);
  }
}

/**
 * Creates a reusable architectural windowStyle (4) & doorStyle (4) overlay on any exterior facade.
 */
export function createEdgeStyleOverlay(
  edgeKind: EdgeKind,
  side: 'north' | 'west',
  building: BuildingFootprint,
  tx: number,
  ty: number,
  proj: CameraProjection = DEFAULT_PROJECTION,
  outSign: 1 | -1 = 1,
): Graphics | null {
  const isWindow = edgeKind === 'window';
  const isDoor =
    edgeKind === 'door_closed' || edgeKind === 'door_locked' || edgeKind === 'door_open';
  if (!isWindow && !isDoor) {
    return null;
  }

  const g = new Graphics();
  const pos = tileToWorld(tx, ty, 0, proj);
  g.position.set(pos.x, pos.y);
  const edgeMidTx = side === 'north' ? tx : tx - 0.5;
  const edgeMidTy = side === 'north' ? ty - 0.5 : ty;
  g.zIndex = tileDepth(edgeMidTx, edgeMidTy, proj, 6.01);
  drawEdgeStyleOverlay(g, edgeKind, side, building, proj, outSign);
  return g;
}

export interface BuildingGroundDetailsVisual {
  stoop: Graphics;
  downspout: Graphics;
  meter: Graphics;
}

/**
 * Updates O(1) depth-sorting zIndex for a building's stoop, SE downspout, and SW utility meter.
 */
export function updateBuildingGroundDetailsZIndex(
  details: BuildingGroundDetailsVisual,
  building: BuildingFootprint,
  proj: CameraProjection = DEFAULT_PROJECTION,
): void {
  details.stoop.zIndex = tileDepth(building.doorTile.tx, building.doorTile.ty, proj, 3.5);
  details.downspout.zIndex = Math.max(
    tileDepth(building.maxTx, building.maxTy + 0.5, proj, 6.2),
    tileDepth(building.maxTx + 0.5, building.maxTy, proj, 6.2),
    tileDepth(building.maxTx + 0.52, building.maxTy + 0.52, proj, 6.2),
  );
  details.meter.zIndex = tileDepth(building.minTx, building.maxTy + 0.5, proj, 6.2);
}

/**
 * Redraws ground-level building details (stoop, doormat, SE downspout, SW utility meter) in-place
 * under the active CameraProjection, each with its own corner/door zIndex so wall attachments
 * never sort behind building walls at any 360° yaw.
 */
export function drawBuildingGroundDetails(
  details: BuildingGroundDetailsVisual,
  building: BuildingFootprint,
  proj: CameraProjection = DEFAULT_PROJECTION,
): void {
  const { stoop, downspout, meter } = details;
  stoop.clear();
  downspout.clear();
  meter.clear();
  updateBuildingGroundDetailsZIndex(details, building, proj);

  const isCommercial = !isResidentialBuildingKind(building.kind);
  const doorPos = tileToWorld(building.doorTile.tx, building.doorTile.ty, 0, proj);
  const halfW = isCommercial || building.exterior?.hasPorch ? 0.42 : 0.32;

  // 2-tier concrete/stone stoop
  drawIsoPrism(
    stoop,
    doorPos.x,
    doorPos.y,
    -halfW,
    -0.48,
    halfW,
    -0.14,
    0,
    2.1,
    0xcbd5e1,
    0x94a3b8,
    0x64748b,
    proj,
  );
  drawIsoPrism(
    stoop,
    doorPos.x,
    doorPos.y,
    -halfW * 0.82,
    -0.48,
    halfW * 0.82,
    -0.24,
    2.1,
    3.6,
    0xe2e8f0,
    0x94a3b8,
    0x64748b,
    proj,
  );

  // Welcome doormat on top step
  const dm0 = isoLocal(doorPos.x, doorPos.y, -0.18, -0.45, 3.8, proj);
  const dm1 = isoLocal(doorPos.x, doorPos.y, 0.18, -0.45, 3.8, proj);
  const dm2 = isoLocal(doorPos.x, doorPos.y, 0.18, -0.27, 3.8, proj);
  const dm3 = isoLocal(doorPos.x, doorPos.y, -0.18, -0.27, 3.8, proj);
  stoop.poly([...dm0, ...dm1, ...dm2, ...dm3]).fill(isCommercial ? 0x1e293b : 0x78350f);

  // SE front corner downspout pipe (visible when South or East faces camera)
  if (proj.zScale > 0.08 && (isNormalFacingCamera(0, 1, proj) || isNormalFacingCamera(1, 0, proj))) {
    const sePos = tileToWorld(building.maxTx + 1, building.maxTy + 1, 0, proj);
    const seBot = isoLocal(sePos.x, sePos.y, -0.48, -0.48, 0, proj);
    const seTop = isoLocal(sePos.x, sePos.y, -0.48, -0.48, 44, proj);
    downspout
      .moveTo(seBot[0], seBot[1])
      .lineTo(seTop[0], seTop[1])
      .stroke({ color: 0x475569, width: 1.9 });
  }

  // SW front corner utility meter box (visible when South faces camera)
  if (proj.zScale > 0.08 && isNormalFacingCamera(0, 1, proj)) {
    const swPos = tileToWorld(building.minTx, building.maxTy + 1, 0, proj);
    const m0 = isoLocal(swPos.x, swPos.y, -0.44, -0.46, 10, proj);
    const m1 = isoLocal(swPos.x, swPos.y, -0.26, -0.46, 10, proj);
    const m2 = isoLocal(swPos.x, swPos.y, -0.26, -0.46, 18, proj);
    const m3 = isoLocal(swPos.x, swPos.y, -0.44, -0.46, 18, proj);
    meter
      .poly([...m0, ...m1, ...m2, ...m3])
      .fill(0x64748b)
      .stroke({ color: 0x334155, width: 0.9 });
    const dial = isoLocal(swPos.x, swPos.y, -0.35, -0.45, 14.5, proj);
    meter.circle(dial[0], dial[1], 1.6).fill(0xe2e8f0);
  }
}

/**
 * Renders ground-level building details: front entry steps/stoop, doormat,
 * SE corner downspout pipe, and SW corner utility meter box.
 */
export function createBuildingGroundDetails(
  building: BuildingFootprint,
  proj: CameraProjection = DEFAULT_PROJECTION,
): BuildingGroundDetailsVisual {
  const details: BuildingGroundDetailsVisual = {
    stoop: new Graphics(),
    downspout: new Graphics(),
    meter: new Graphics(),
  };
  drawBuildingGroundDetails(details, building, proj);
  return details;
}

/**
 * Bakes static ground contact occlusion + directional SE drop shadows for all buildings
 * Bakes permanent 4-sided 2-tier soft contact AO bands around every building base
 * in a chunk into ONE Graphics object (zero per-frame allocations).
 * Respects L/U/T interior room silhouettes when `chunkRooms` is present.
 * Wide directional drop shadows are rendered dynamically in `shadowLayer` per clock hour.
 */
export function bakeBuildingShadows(
  buildings: ReadonlyArray<BuildingFootprint>,
  chunkRooms: Record<string, RoomKind>,
): Graphics {
  const g = new Graphics();

  for (const building of buildings) {
    let hasInteriorRooms = false;
    for (let ty = building.minTy; ty <= building.maxTy && !hasInteriorRooms; ty += 1) {
      for (let tx = building.minTx; tx <= building.maxTx; tx += 1) {
        if (chunkRooms[tileKey(tx, ty)] !== undefined) {
          hasInteriorRooms = true;
          break;
        }
      }
    }

    const isOccupied = (tx: number, ty: number): boolean =>
      tx >= building.minTx &&
      tx <= building.maxTx &&
      ty >= building.minTy &&
      ty <= building.maxTy &&
      (!hasInteriorRooms || chunkRooms[tileKey(tx, ty)] !== undefined);

    const drawQuad = (
      px: number,
      py: number,
      u0: number,
      v0: number,
      u1: number,
      v1: number,
      alpha: number,
    ): void => {
      const p0 = isoLocal(px, py, u0, v0, 0);
      const p1 = isoLocal(px, py, u1, v0, 0);
      const p2 = isoLocal(px, py, u1, v1, 0);
      const p3 = isoLocal(px, py, u0, v1, 0);
      g.poly([...p0, ...p1, ...p2, ...p3]).fill({ color: 0x020617, alpha });
    };

    for (let ty = building.minTy; ty <= building.maxTy; ty += 1) {
      for (let tx = building.minTx; tx <= building.maxTx; tx += 1) {
        if (!isOccupied(tx, ty)) {
          continue;
        }
        const pos = tileToWorld(tx, ty);
        const eastOpen = !isOccupied(tx + 1, ty);
        const southOpen = !isOccupied(tx, ty + 1);
        const westOpen = !isOccupied(tx - 1, ty);
        const northOpen = !isOccupied(tx, ty - 1);

        // 2-tier soft contact AO on all 4 open exterior sides
        if (eastOpen) {
          drawQuad(pos.x, pos.y, 0.5, -0.5, 0.68, 0.5, 0.08);
          drawQuad(pos.x, pos.y, 0.5, -0.5, 0.58, 0.5, 0.18);
        }
        if (southOpen) {
          drawQuad(pos.x, pos.y, -0.5, 0.5, 0.5, 0.68, 0.08);
          drawQuad(pos.x, pos.y, -0.5, 0.5, 0.5, 0.58, 0.18);
        }
        if (westOpen) {
          drawQuad(pos.x, pos.y, -0.68, -0.5, -0.5, 0.5, 0.06);
          drawQuad(pos.x, pos.y, -0.58, -0.5, -0.5, 0.5, 0.14);
        }
        if (northOpen) {
          drawQuad(pos.x, pos.y, -0.5, -0.68, 0.5, -0.5, 0.06);
          drawQuad(pos.x, pos.y, -0.5, -0.58, 0.5, -0.5, 0.14);
        }

        // Soft outer corner contact fills where two exterior faces meet
        if (eastOpen && southOpen) {
          drawQuad(pos.x, pos.y, 0.5, 0.5, 0.64, 0.64, 0.1);
        }
        if (westOpen && southOpen) {
          drawQuad(pos.x, pos.y, -0.64, 0.5, -0.5, 0.64, 0.08);
        }
        if (eastOpen && northOpen) {
          drawQuad(pos.x, pos.y, 0.5, -0.64, 0.64, -0.5, 0.08);
        }
        if (westOpen && northOpen) {
          drawQuad(pos.x, pos.y, -0.64, -0.64, -0.5, -0.5, 0.06);
        }
      }
    }
  }

  return g;
}

export interface PitchedRoofHandle {
  getRoofZAt(tx: number, ty: number): number;
}

const DEFAULT_ROOF_COLORS: Record<BuildingFootprint['palette'], number> = {
  terracotta: 0xa64b35,
  slate: 0x475569,
  brick: 0x8b3a2b,
};

const SUN_DIR_X = -0.55;
const SUN_DIR_Y = -0.35;
const SUN_DIR_Z = 0.76;

function computeTriShade(
  ax: number,
  ay: number,
  az: number,
  bx: number,
  by: number,
  bz: number,
  cx: number,
  cy: number,
  cz: number,
): number {
  const ux = bx - ax;
  const uy = by - ay;
  const uz = (bz - az) / 28;
  const vx = cx - ax;
  const vy = cy - ay;
  const vz = (cz - az) / 28;
  let nx = uy * vz - uz * vy;
  let ny = uz * vx - ux * vz;
  let nz = ux * vy - uy * vx;
  if (nz < 0) {
    nx = -nx;
    ny = -ny;
    nz = -nz;
  }
  const len = Math.hypot(nx, ny, nz) || 1;
  const ndotl = Math.max(-1, Math.min(1, (nx * SUN_DIR_X + ny * SUN_DIR_Y + nz * SUN_DIR_Z) / len));
  return 0.72 + 0.42 * (ndotl * 0.5 + 0.5);
}

/**
 * Builds 3D pitched residential roofs (true Gable on ~50% of pure-rectangular homes,
 * true 4-facet Hip on remaining pure-rectangular homes, and distance-field 3D Hip on L/U/T layouts)
 * under the active CameraProjection with full 360° depth sorting and dynamic gable-end/eave selection.
 */
export function buildPitchedResidentialRoof(
  roofContainer: Container,
  building: BuildingFootprint,
  cityId: CityId,
  chunkRooms: Record<string, RoomKind>,
  camProj: CameraProjection = DEFAULT_PROJECTION,
): PitchedRoofHandle {
  const W = building.maxTx - building.minTx + 1;
  const H = building.maxTy - building.minTy + 1;
  const baseZ = 44;
  const roofColor = building.style?.roofColor ?? DEFAULT_ROOF_COLORS[building.palette];
  const facadeColor = building.style?.facadeColor ?? 0xe7d8c5;

  let hasInteriorRooms = false;
  for (let ty = building.minTy; ty <= building.maxTy && !hasInteriorRooms; ty += 1) {
    for (let tx = building.minTx; tx <= building.maxTx; tx += 1) {
      if (chunkRooms[tileKey(tx, ty)] !== undefined) {
        hasInteriorRooms = true;
        break;
      }
    }
  }

  const isOcc = (rx: number, ry: number): boolean =>
    rx >= 0 &&
    rx < W &&
    ry >= 0 &&
    ry < H &&
    (!hasInteriorRooms || chunkRooms[tileKey(building.minTx + rx, building.minTy + ry)] !== undefined);

  let occupiedCount = 0;
  for (let ry = 0; ry < H; ry += 1) {
    for (let rx = 0; rx < W; rx += 1) {
      if (isOcc(rx, ry)) occupiedCount += 1;
    }
  }

  const isPureRect = occupiedCount === W * H;
  const useGable =
    isPureRect &&
    W >= 3 &&
    H >= 3 &&
    (building.kind === 'player_home' ||
      cityId === 'serra_verde' ||
      (building.minTx + building.minTy) % 2 === 1);

  const g = new Graphics();
  const originPos = tileToWorld(building.minTx, building.minTy, 0, camProj);
  const proj = (u: number, v: number, z: number): [number, number] =>
    isoLocal(originPos.x, originPos.y, u - 0.5, v - 0.5, z, camProj);
  const zs = camProj.zScale;
  const southVis = isNormalFacingCamera(0, 1, camProj);
  const northVis = isNormalFacingCamera(0, -1, camProj);
  const eastVis = isNormalFacingCamera(1, 0, camProj);
  const westVis = isNormalFacingCamera(-1, 0, camProj);

  if (useGable) {
    const ridgeAxis: 'x' | 'y' = W >= H ? 'x' : 'y';
    const span = ridgeAxis === 'x' ? H : W;
    const peakRise = Math.min(24, Math.max(14, span * 5.2));
    const over = 0.16;
    const eaveZ = baseZ - 1.8;

    const getGableZ = (u: number, v: number): number => {
      const distRatio =
        ridgeAxis === 'x'
          ? Math.abs(v - H / 2) / (H / 2)
          : Math.abs(u - W / 2) / (W / 2);
      return Math.max(eaveZ, baseZ + peakRise * (1 - distRatio));
    };

    const drawEaveFascia = (
      u0: number,
      v0: number,
      u1: number,
      v1: number,
      wallU0: number,
      wallV0: number,
      wallU1: number,
      wallV1: number,
      fasciaCol: number,
    ): void => {
      if (zs < 0.08) return;
      const e0 = proj(u0, v0, eaveZ);
      const e1 = proj(u1, v1, eaveZ);
      const e0Low = proj(u0, v0, eaveZ - 2.2);
      const e1Low = proj(u1, v1, eaveZ - 2.2);
      const sh0 = proj(wallU0, wallV0, baseZ);
      const sh1 = proj(wallU1, wallV1, baseZ);
      const sh1Low = proj(wallU1, wallV1, baseZ - 5.0);
      const sh0Low = proj(wallU0, wallV0, baseZ - 5.0);
      g.poly([...sh0, ...sh1, ...sh1Low, ...sh0Low]).fill({ color: 0x0f172a, alpha: 0.24 });
      g.poly([...e0, ...e1, ...e1Low, ...e0Low]).fill(fasciaCol);
      g.moveTo(e0[0], e0[1]).lineTo(e1[0], e1[1]).stroke({ color: 0x94a3b8, width: 1.2, alpha: 0.85 });
    };

    if (ridgeAxis === 'x') {
      const halfV = H / 2;
      const rW = proj(-over, halfV, baseZ + peakRise);
      const rE = proj(W + over, halfV, baseZ + peakRise);
      const nw = proj(-over, -over, eaveZ);
      const ne = proj(W + over, -over, eaveZ);
      const sw = proj(-over, H + over, eaveZ);
      const se = proj(W + over, H + over, eaveZ);

      const northShade = computeTriShade(0, 0, baseZ, W, 0, baseZ, W, halfV, baseZ + peakRise);
      const northCol = shadeHex(roofColor, northShade);
      const southShade = computeTriShade(0, H, baseZ, W, halfV, baseZ + peakRise, W, H, baseZ);
      const southCol = shadeHex(roofColor, southShade);

      const drawNorthSlope = (detailed: boolean): void => {
        g.poly([...nw, ...ne, ...rE, ...rW])
          .fill(northCol)
          .stroke({ color: shadeHex(roofColor, 0.55), width: 0.9 });
        const courses = detailed ? Math.max(5, Math.round(halfV * 3.6)) : 6;
        for (let s = 1; s < courses; s += 1) {
          const f = s / courses;
          const v = -over + (halfV + over) * f;
          const z = eaveZ + (baseZ + peakRise - eaveZ) * f;
          const a = proj(-over, v, z);
          const b = proj(W + over, v, z);
          g.moveTo(a[0], a[1]).lineTo(b[0], b[1]).stroke({
            color: shadeHex(northCol, 0.75),
            width: detailed ? 0.85 : 0.75,
            alpha: detailed ? 0.65 : 0.55,
          });
        }
      };

      const drawSouthSlope = (detailed: boolean): void => {
        g.poly([...rW, ...rE, ...se, ...sw])
          .fill(southCol)
          .stroke({ color: shadeHex(roofColor, 0.58), width: 0.9 });
        const courses = detailed ? Math.max(5, Math.round(halfV * 3.6)) : 6;
        for (let s = 1; s < courses; s += 1) {
          const f = s / courses;
          const fPrev = (s - 1) / courses;
          const v = halfV + (H + over - halfV) * f;
          const vPrev = halfV + (H + over - halfV) * fPrev;
          const z = baseZ + peakRise - (baseZ + peakRise - eaveZ) * f;
          const zPrev = baseZ + peakRise - (baseZ + peakRise - eaveZ) * fPrev;
          const a = proj(-over, v, z);
          const b = proj(W + over, v, z);
          g.moveTo(a[0], a[1]).lineTo(b[0], b[1]).stroke({
            color: shadeHex(southCol, 0.72),
            width: detailed ? 0.85 : 0.75,
            alpha: detailed ? 0.65 : 0.55,
          });
          if (detailed) {
            const tickCount = Math.max(4, Math.round(W * 2.5));
            const stagger = (s % 2) * 0.5;
            for (let t = 0; t < tickCount; t += 1) {
              const uTick = -over + ((t + 0.35 + stagger) / tickCount) * (W + over * 2);
              if (uTick <= -over + 0.05 || uTick >= W + over - 0.05) continue;
              const p0 = proj(uTick, vPrev, zPrev);
              const p1 = proj(uTick, v, z);
              g.moveTo(p0[0], p0[1]).lineTo(p1[0], p1[1]).stroke({
                color: shadeHex(southCol, 0.68),
                width: 0.65,
                alpha: 0.38,
              });
            }
          }
        }
      };

      // Sort slopes back-to-front by centroid depth
      if (tileDepth(W * 0.5, H * 0.25, camProj) <= tileDepth(W * 0.5, H * 0.75, camProj)) {
        drawNorthSlope(false);
        drawSouthSlope(true);
      } else {
        drawSouthSlope(false);
        drawNorthSlope(true);
      }

      // Dynamic camera-facing gable end triangle (East u=W or West u=0)
      if (eastVis && zs > 0.08) {
        const gTop = proj(W, halfV, baseZ + peakRise - 0.6);
        const gN = proj(W, 0, baseZ);
        const gS = proj(W, H, baseZ);
        g.poly([...gN, ...gTop, ...gS])
          .fill(shadeHex(facadeColor, 0.86))
          .stroke({ color: shadeHex(facadeColor, 0.55), width: 0.9 });
        const vent = proj(W + 0.02, halfV, baseZ + peakRise * 0.48);
        g.ellipse(vent[0], vent[1], 3.4, 4.2 * zs).fill(0x334155).stroke({ color: 0xe2e8f0, width: 0.8 });
        g.moveTo(ne[0], ne[1]).lineTo(rE[0], rE[1]).lineTo(se[0], se[1]).stroke({
          color: shadeHex(roofColor, 0.52),
          width: 2.2,
        });
      }
      if (westVis && zs > 0.08) {
        const gTop = proj(0, halfV, baseZ + peakRise - 0.6);
        const gN = proj(0, 0, baseZ);
        const gS = proj(0, H, baseZ);
        g.poly([...gN, ...gTop, ...gS])
          .fill(shadeHex(facadeColor, 0.92))
          .stroke({ color: shadeHex(facadeColor, 0.58), width: 0.9 });
        const vent = proj(-0.02, halfV, baseZ + peakRise * 0.48);
        g.ellipse(vent[0], vent[1], 3.4, 4.2 * zs).fill(0x334155).stroke({ color: 0xe2e8f0, width: 0.8 });
        g.moveTo(nw[0], nw[1]).lineTo(rW[0], rW[1]).lineTo(sw[0], sw[1]).stroke({
          color: shadeHex(roofColor, 0.52),
          width: 2.2,
        });
      }

      // Raised ridge cap beam
      g.moveTo(rW[0], rW[1] + 1 * zs)
        .lineTo(rE[0], rE[1] + 1 * zs)
        .stroke({ color: shadeHex(roofColor, 0.52), width: 3.4 });
      g.moveTo(rW[0], rW[1] - 0.6 * zs)
        .lineTo(rE[0], rE[1] - 0.6 * zs)
        .stroke({ color: shadeHex(roofColor, 1.18), width: 2.0 });

      // Camera-facing eave fascia + gutter + overhang shadow
      if (southVis) {
        drawEaveFascia(-over, H + over, W + over, H + over, 0, H, W, H, 0x475569);
      }
      if (northVis) {
        drawEaveFascia(-over, -over, W + over, -over, 0, 0, W, 0, 0x334155);
      }
    } else {
      const halfU = W / 2;
      const rN = proj(halfU, -over, baseZ + peakRise);
      const rS = proj(halfU, H + over, baseZ + peakRise);
      const nw = proj(-over, -over, eaveZ);
      const ne = proj(W + over, -over, eaveZ);
      const sw = proj(-over, H + over, eaveZ);
      const se = proj(W + over, H + over, eaveZ);

      const westShade = computeTriShade(0, 0, baseZ, halfU, 0, baseZ + peakRise, 0, H, baseZ);
      const westCol = shadeHex(roofColor, westShade);
      const eastShade = computeTriShade(halfU, 0, baseZ + peakRise, W, 0, baseZ, W, H, baseZ);
      const eastCol = shadeHex(roofColor, eastShade);

      const drawWestSlope = (detailed: boolean): void => {
        g.poly([...nw, ...rN, ...rS, ...sw])
          .fill(westCol)
          .stroke({ color: shadeHex(roofColor, 0.58), width: 0.9 });
        const courses = detailed ? Math.max(5, Math.round(halfU * 3.6)) : 5;
        for (let s = 1; s < courses; s += 1) {
          const f = s / courses;
          const uW = halfU - (halfU + over) * f;
          const z = baseZ + peakRise - (baseZ + peakRise - eaveZ) * f;
          const a = proj(uW, -over, z);
          const b = proj(uW, H + over, z);
          g.moveTo(a[0], a[1]).lineTo(b[0], b[1]).stroke({
            color: shadeHex(westCol, 0.74),
            width: detailed ? 0.85 : 0.75,
            alpha: detailed ? 0.65 : 0.5,
          });
        }
      };

      const drawEastSlope = (detailed: boolean): void => {
        g.poly([...rN, ...ne, ...se, ...rS])
          .fill(eastCol)
          .stroke({ color: shadeHex(roofColor, 0.55), width: 0.9 });
        const courses = detailed ? Math.max(5, Math.round(halfU * 3.6)) : 5;
        for (let s = 1; s < courses; s += 1) {
          const f = s / courses;
          const fPrev = (s - 1) / courses;
          const uE = halfU + (W + over - halfU) * f;
          const uPrev = halfU + (W + over - halfU) * fPrev;
          const z = baseZ + peakRise - (baseZ + peakRise - eaveZ) * f;
          const zPrev = baseZ + peakRise - (baseZ + peakRise - eaveZ) * fPrev;
          const a = proj(uE, -over, z);
          const b = proj(uE, H + over, z);
          g.moveTo(a[0], a[1]).lineTo(b[0], b[1]).stroke({
            color: shadeHex(eastCol, 0.72),
            width: detailed ? 0.85 : 0.75,
            alpha: detailed ? 0.65 : 0.5,
          });
          if (detailed) {
            const tickCount = Math.max(4, Math.round(H * 2.5));
            const stagger = (s % 2) * 0.5;
            for (let t = 0; t < tickCount; t += 1) {
              const vTick = -over + ((t + 0.35 + stagger) / tickCount) * (H + over * 2);
              if (vTick <= -over + 0.05 || vTick >= H + over - 0.05) continue;
              const p0 = proj(uPrev, vTick, zPrev);
              const p1 = proj(uE, vTick, z);
              g.moveTo(p0[0], p0[1]).lineTo(p1[0], p1[1]).stroke({
                color: shadeHex(eastCol, 0.68),
                width: 0.65,
                alpha: 0.38,
              });
            }
          }
        }
      };

      if (tileDepth(W * 0.25, H * 0.5, camProj) <= tileDepth(W * 0.75, H * 0.5, camProj)) {
        drawWestSlope(false);
        drawEastSlope(true);
      } else {
        drawEastSlope(false);
        drawWestSlope(true);
      }

      // Dynamic camera-facing gable end triangle (South v=H or North v=0)
      if (southVis && zs > 0.08) {
        const gTop = proj(halfU, H, baseZ + peakRise - 0.6);
        const gW = proj(0, H, baseZ);
        const gE = proj(W, H, baseZ);
        g.poly([...gW, ...gTop, ...gE])
          .fill(shadeHex(facadeColor, 0.78))
          .stroke({ color: shadeHex(facadeColor, 0.52), width: 0.9 });
        const vent = proj(halfU, H + 0.02, baseZ + peakRise * 0.48);
        g.ellipse(vent[0], vent[1], 3.4, 4.2 * zs).fill(0x334155).stroke({ color: 0xe2e8f0, width: 0.8 });
        g.moveTo(sw[0], sw[1]).lineTo(rS[0], rS[1]).lineTo(se[0], se[1]).stroke({
          color: shadeHex(roofColor, 0.52),
          width: 2.2,
        });
      }
      if (northVis && zs > 0.08) {
        const gTop = proj(halfU, 0, baseZ + peakRise - 0.6);
        const gW = proj(0, 0, baseZ);
        const gE = proj(W, 0, baseZ);
        g.poly([...gW, ...gTop, ...gE])
          .fill(shadeHex(facadeColor, 0.88))
          .stroke({ color: shadeHex(facadeColor, 0.55), width: 0.9 });
        const vent = proj(halfU, -0.02, baseZ + peakRise * 0.48);
        g.ellipse(vent[0], vent[1], 3.4, 4.2 * zs).fill(0x334155).stroke({ color: 0xe2e8f0, width: 0.8 });
        g.moveTo(nw[0], nw[1]).lineTo(rN[0], rN[1]).lineTo(ne[0], ne[1]).stroke({
          color: shadeHex(roofColor, 0.52),
          width: 2.2,
        });
      }

      // Raised ridge cap beam
      g.moveTo(rN[0], rN[1] + 1 * zs)
        .lineTo(rS[0], rS[1] + 1 * zs)
        .stroke({ color: shadeHex(roofColor, 0.52), width: 3.4 });
      g.moveTo(rN[0], rN[1] - 0.6 * zs)
        .lineTo(rS[0], rS[1] - 0.6 * zs)
        .stroke({ color: shadeHex(roofColor, 1.18), width: 2.0 });

      if (eastVis) {
        drawEaveFascia(W + over, -over, W + over, H + over, W, 0, W, H, 0x475569);
      }
      if (westVis) {
        drawEaveFascia(-over, -over, -over, H + over, 0, 0, 0, H, 0x334155);
      }
    }

    roofContainer.addChild(g);
    return {
      getRoofZAt(tx: number, ty: number): number {
        return getGableZ(tx - building.minTx + 0.5, ty - building.minTy + 0.5);
      },
    };
  }

  // True 4-Facet Architectural Hip Roof for rectangular footprints (depth-sorted facets)
  if (isPureRect) {
    const over = 0.16;
    const eaveZ = baseZ - 1.8;
    const halfSpan = Math.min(W, H) / 2;
    const peakRise = Math.min(26, halfSpan * 11.5 + 4);
    const peakZ = baseZ + peakRise;

    const nw = proj(-over, -over, eaveZ);
    const ne = proj(W + over, -over, eaveZ);
    const se = proj(W + over, H + over, eaveZ);
    const sw = proj(-over, H + over, eaveZ);

    const ridgeAlongU = W >= H;
    const r0u = ridgeAlongU ? halfSpan : W / 2;
    const r0v = ridgeAlongU ? H / 2 : halfSpan;
    const r1u = ridgeAlongU ? W - halfSpan : W / 2;
    const r1v = ridgeAlongU ? H / 2 : H - halfSpan;
    const r0 = proj(r0u, r0v, peakZ);
    const r1 = proj(r1u, r1v, peakZ);

    const drawSlopeShingles = (
      b0u: number,
      b0v: number,
      b1u: number,
      b1v: number,
      t0u: number,
      t0v: number,
      t1u: number,
      t1v: number,
      faceCol: number,
      courseCount: number,
      withTicks: boolean,
    ): void => {
      for (let s = 1; s < courseCount; s += 1) {
        const f = s / courseCount;
        const fPrev = (s - 1) / courseCount;
        const uA = t0u + (b0u - t0u) * f;
        const vA = t0v + (b0v - t0v) * f;
        const uB = t1u + (b1u - t1u) * f;
        const vB = t1v + (b1v - t1v) * f;
        const z = peakZ - (peakZ - eaveZ) * f;
        const pA = proj(uA, vA, z);
        const pB = proj(uB, vB, z);
        g.moveTo(pA[0], pA[1])
          .lineTo(pB[0], pB[1])
          .stroke({ color: shadeHex(faceCol, 0.74), width: 0.8, alpha: 0.56 });

        if (withTicks) {
          const spanLen = Math.hypot(uB - uA, vB - vA);
          const ticks = Math.max(2, Math.round(spanLen * 2.2));
          const stagger = (s % 2) * 0.5;
          const uAPrev = t0u + (b0u - t0u) * fPrev;
          const vAPrev = t0v + (b0v - t0v) * fPrev;
          const uBPrev = t1u + (b1u - t1u) * fPrev;
          const vBPrev = t1v + (b1v - t1v) * fPrev;
          const zPrev = peakZ - (peakZ - eaveZ) * fPrev;
          for (let ti = 0; ti < ticks; ti += 1) {
            const frac = (ti + 0.35 + stagger) / ticks;
            if (frac <= 0.05 || frac >= 0.95) continue;
            const p0 = proj(
              uAPrev + (uBPrev - uAPrev) * frac,
              vAPrev + (vBPrev - vAPrev) * frac,
              zPrev,
            );
            const p1 = proj(uA + (uB - uA) * frac, vA + (vB - vA) * frac, z);
            g.moveTo(p0[0], p0[1])
              .lineTo(p1[0], p1[1])
              .stroke({ color: shadeHex(faceCol, 0.68), width: 0.6, alpha: 0.35 });
          }
        }
      }
    };

    const courses = Math.max(4, Math.round(halfSpan * 3.2));

    interface HipFacet {
      depth: number;
      draw: () => void;
    }

    const facets: HipFacet[] = ridgeAlongU
      ? [
          {
            depth: tileDepth(W * 0.5, H * 0.2, camProj),
            draw: () => {
              const nCol = shadeHex(roofColor, computeTriShade(0, 0, baseZ, W, 0, baseZ, r1u, r1v, peakZ));
              g.poly([...nw, ...ne, ...r1, ...r0])
                .fill(nCol)
                .stroke({ color: shadeHex(roofColor, 0.58), width: 0.8 });
              drawSlopeShingles(-over, -over, W + over, -over, r0u, r0v, r1u, r1v, nCol, courses, northVis);
            },
          },
          {
            depth: tileDepth(W * 0.2, H * 0.5, camProj),
            draw: () => {
              const wCol = shadeHex(roofColor, computeTriShade(0, 0, baseZ, r0u, r0v, peakZ, 0, H, baseZ));
              g.poly([...nw, ...r0, ...sw])
                .fill(wCol)
                .stroke({ color: shadeHex(roofColor, 0.58), width: 0.8 });
              drawSlopeShingles(-over, -over, -over, H + over, r0u, r0v, r0u, r0v, wCol, courses, westVis);
            },
          },
          {
            depth: tileDepth(W * 0.8, H * 0.5, camProj),
            draw: () => {
              const eCol = shadeHex(roofColor, computeTriShade(r1u, r1v, peakZ, W, 0, baseZ, W, H, baseZ));
              g.poly([...ne, ...se, ...r1])
                .fill(eCol)
                .stroke({ color: shadeHex(roofColor, 0.55), width: 0.8 });
              drawSlopeShingles(W + over, -over, W + over, H + over, r1u, r1v, r1u, r1v, eCol, courses, eastVis);
            },
          },
          {
            depth: tileDepth(W * 0.5, H * 0.8, camProj),
            draw: () => {
              const sCol = shadeHex(roofColor, computeTriShade(0, H, baseZ, r0u, r0v, peakZ, W, H, baseZ));
              g.poly([...r0, ...r1, ...se, ...sw])
                .fill(sCol)
                .stroke({ color: shadeHex(roofColor, 0.55), width: 0.8 });
              drawSlopeShingles(-over, H + over, W + over, H + over, r0u, r0v, r1u, r1v, sCol, courses, southVis);
            },
          },
        ]
      : [
          {
            depth: tileDepth(W * 0.5, H * 0.2, camProj),
            draw: () => {
              const nCol = shadeHex(roofColor, computeTriShade(0, 0, baseZ, W, 0, baseZ, r0u, r0v, peakZ));
              g.poly([...nw, ...ne, ...r0])
                .fill(nCol)
                .stroke({ color: shadeHex(roofColor, 0.58), width: 0.8 });
              drawSlopeShingles(-over, -over, W + over, -over, r0u, r0v, r0u, r0v, nCol, courses, northVis);
            },
          },
          {
            depth: tileDepth(W * 0.2, H * 0.5, camProj),
            draw: () => {
              const wCol = shadeHex(roofColor, computeTriShade(0, 0, baseZ, r0u, r0v, peakZ, 0, H, baseZ));
              g.poly([...nw, ...r0, ...r1, ...sw])
                .fill(wCol)
                .stroke({ color: shadeHex(roofColor, 0.58), width: 0.8 });
              drawSlopeShingles(-over, -over, -over, H + over, r0u, r0v, r1u, r1v, wCol, courses, westVis);
            },
          },
          {
            depth: tileDepth(W * 0.8, H * 0.5, camProj),
            draw: () => {
              const eCol = shadeHex(roofColor, computeTriShade(r0u, r0v, peakZ, W, 0, baseZ, W, H, baseZ));
              g.poly([...r0, ...ne, ...se, ...r1])
                .fill(eCol)
                .stroke({ color: shadeHex(roofColor, 0.55), width: 0.8 });
              drawSlopeShingles(W + over, -over, W + over, H + over, r0u, r0v, r1u, r1v, eCol, courses, eastVis);
            },
          },
          {
            depth: tileDepth(W * 0.5, H * 0.8, camProj),
            draw: () => {
              const sCol = shadeHex(roofColor, computeTriShade(0, H, baseZ, r1u, r1v, peakZ, W, H, baseZ));
              g.poly([...sw, ...r1, ...se])
                .fill(sCol)
                .stroke({ color: shadeHex(roofColor, 0.55), width: 0.8 });
              drawSlopeShingles(-over, H + over, W + over, H + over, r1u, r1v, r1u, r1v, sCol, courses, southVis);
            },
          },
        ];

    facets.sort((a, b) => a.depth - b.depth);
    for (const f of facets) {
      f.draw();
    }

    // 4 hip-ridge cap lines
    const hipCap = shadeHex(roofColor, 0.62);
    if (ridgeAlongU) {
      g.moveTo(nw[0], nw[1]).lineTo(r0[0], r0[1]).stroke({ color: hipCap, width: 1.5 });
      g.moveTo(sw[0], sw[1]).lineTo(r0[0], r0[1]).stroke({ color: hipCap, width: 1.6 });
      g.moveTo(ne[0], ne[1]).lineTo(r1[0], r1[1]).stroke({ color: hipCap, width: 1.5 });
      g.moveTo(se[0], se[1]).lineTo(r1[0], r1[1]).stroke({ color: hipCap, width: 1.7 });
    } else {
      g.moveTo(nw[0], nw[1]).lineTo(r0[0], r0[1]).stroke({ color: hipCap, width: 1.5 });
      g.moveTo(ne[0], ne[1]).lineTo(r0[0], r0[1]).stroke({ color: hipCap, width: 1.5 });
      g.moveTo(sw[0], sw[1]).lineTo(r1[0], r1[1]).stroke({ color: hipCap, width: 1.6 });
      g.moveTo(se[0], se[1]).lineTo(r1[0], r1[1]).stroke({ color: hipCap, width: 1.7 });
    }

    // Raised ridge cap beam (or pyramid finial cap if W === H)
    if (Math.hypot(r1[0] - r0[0], r1[1] - r0[1]) > 1) {
      g.moveTo(r0[0], r0[1] + 0.9 * zs)
        .lineTo(r1[0], r1[1] + 0.9 * zs)
        .stroke({ color: shadeHex(roofColor, 0.5), width: 3.2 });
      g.moveTo(r0[0], r0[1] - 0.5 * zs)
        .lineTo(r1[0], r1[1] - 0.5 * zs)
        .stroke({ color: shadeHex(roofColor, 1.18), width: 1.9 });
    } else {
      g.circle(r0[0], r0[1], 2.2).fill(shadeHex(roofColor, 1.15));
    }

    // Dynamic camera-facing eave overhang shadows & fascia/gutters on all 4 sides
    if (zs > 0.08) {
      const drawHipEave = (
        ea: [number, number],
        eb: [number, number],
        eaLow: [number, number],
        ebLow: [number, number],
        wa: [number, number],
        wb: [number, number],
        waLow: [number, number],
        wbLow: [number, number],
        col: number,
      ): void => {
        g.poly([...wa, ...wb, ...wbLow, ...waLow]).fill({ color: 0x0f172a, alpha: 0.22 });
        g.poly([...ea, ...eb, ...ebLow, ...eaLow]).fill(col);
        g.moveTo(ea[0], ea[1]).lineTo(eb[0], eb[1]).stroke({ color: 0x94a3b8, width: 1.15, alpha: 0.82 });
      };
      const nwLow = proj(-over, -over, eaveZ - 2.1);
      const neLow = proj(W + over, -over, eaveZ - 2.1);
      const seLow = proj(W + over, H + over, eaveZ - 2.1);
      const swLow = proj(-over, H + over, eaveZ - 2.1);

      if (southVis) {
        drawHipEave(sw, se, swLow, seLow, proj(0, H, baseZ), proj(W, H, baseZ), proj(0, H, baseZ - 4.5), proj(W, H, baseZ - 4.5), 0x475569);
      }
      if (eastVis) {
        drawHipEave(se, ne, seLow, neLow, proj(W, H, baseZ), proj(W, 0, baseZ), proj(W, H, baseZ - 4.5), proj(W, 0, baseZ - 4.5), 0x334155);
      }
      if (northVis) {
        drawHipEave(nw, ne, nwLow, neLow, proj(0, 0, baseZ), proj(W, 0, baseZ), proj(0, 0, baseZ - 4.5), proj(W, 0, baseZ - 4.5), 0x475569);
      }
      if (westVis) {
        drawHipEave(nw, sw, nwLow, swLow, proj(0, 0, baseZ), proj(0, H, baseZ), proj(0, 0, baseZ - 4.5), proj(0, H, baseZ - 4.5), 0x334155);
      }
    }

    roofContainer.addChild(g);
    return {
      getRoofZAt(tx: number, ty: number): number {
        const u = Math.max(0, Math.min(W, tx - building.minTx + 0.5));
        const v = Math.max(0, Math.min(H, ty - building.minTy + 0.5));
        const d = Math.min(u, W - u, v, H - v);
        const frac = halfSpan > 0 ? Math.min(1, d / halfSpan) : 0;
        return baseZ + frac * peakRise;
      },
    };
  }

  // Universal Distance-Field 3D Hipped Roof (handles non-rectangular L/U/T/stepped/courtyard layouts)
  const vW = W + 1;
  const vH = H + 1;
  const dist: number[][] = Array.from({ length: vW }, () => Array(vH).fill(99));
  const queue: Array<[number, number]> = [];

  for (let vx = 0; vx < vW; vx += 1) {
    for (let vy = 0; vy < vH; vy += 1) {
      const allOcc =
        isOcc(vx - 1, vy - 1) && isOcc(vx, vy - 1) && isOcc(vx - 1, vy) && isOcc(vx, vy);
      if (!allOcc) {
        dist[vx]![vy] = 0;
        queue.push([vx, vy]);
      }
    }
  }

  let head = 0;
  const dirs: ReadonlyArray<[number, number]> = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ];
  while (head < queue.length) {
    const [cx, cy] = queue[head++]!;
    const nextD = dist[cx]![cy]! + 1;
    for (const [dx, dy] of dirs) {
      const nx = cx + dx;
      const ny = cy + dy;
      if (nx >= 0 && nx < vW && ny >= 0 && ny < vH && dist[nx]![ny]! > nextD) {
        dist[nx]![ny] = nextD;
        queue.push([nx, ny]);
      }
    }
  }

  const zVert = (vx: number, vy: number): number =>
    baseZ + Math.min(24, (dist[vx]?.[vy] ?? 0) * 12.5);

  const cellCenterZ = new Map<string, number>();

  // Draw occupied cells in back-to-front painter's order for the active camera yaw
  const cells: Array<[number, number]> = [];
  for (let ry = 0; ry < H; ry += 1) {
    for (let rx = 0; rx < W; rx += 1) {
      if (isOcc(rx, ry)) {
        cells.push([rx, ry]);
      }
    }
  }
  cells.sort((a, b) => tileDepth(a[0], a[1], camProj) - tileDepth(b[0], b[1], camProj));

  const eaveOver = 0.14;
  const eaveDropZ = baseZ - 1.8;

  for (const [rx, ry] of cells) {
    const dNW = dist[rx]![ry]!;
    const dNE = dist[rx + 1]![ry]!;
    const dSE = dist[rx + 1]![ry + 1]!;
    const dSW = dist[rx]![ry + 1]!;
    const zNW = zVert(rx, ry);
    const zNE = zVert(rx + 1, ry);
    const zSE = zVert(rx + 1, ry + 1);
    const zSW = zVert(rx, ry + 1);
    const minD = Math.min(dNW, dNE, dSE, dSW);
    const maxD = Math.max(dNW, dNE, dSE, dSW);
    const zC = (zNW + zNE + zSE + zSW) / 4 + (minD === maxD && maxD > 0 ? 1.5 : 0);
    cellCenterZ.set(`${rx},${ry}`, zC);

    const pNW = proj(rx, ry, zNW);
    const pNE = proj(rx + 1, ry, zNE);
    const pSE = proj(rx + 1, ry + 1, zSE);
    const pSW = proj(rx, ry + 1, zSW);
    const pC = proj(rx + 0.5, ry + 0.5, zC);

    // 4 pitched triangles sorted back-to-front by centroid camera depth
    const tris: Array<{
      pts: [[number, number], [number, number], [number, number]];
      coords: [number, number, number, number, number, number, number, number, number];
      depth: number;
    }> = [
      {
        pts: [pNW, pNE, pC],
        coords: [rx, ry, zNW, rx + 1, ry, zNE, rx + 0.5, ry + 0.5, zC],
        depth: tileDepth(rx + 0.5, ry + 0.2, camProj),
      },
      {
        pts: [pNW, pC, pSW],
        coords: [rx, ry, zNW, rx + 0.5, ry + 0.5, zC, rx, ry + 1, zSW],
        depth: tileDepth(rx + 0.2, ry + 0.5, camProj),
      },
      {
        pts: [pNE, pSE, pC],
        coords: [rx + 1, ry, zNE, rx + 1, ry + 1, zSE, rx + 0.5, ry + 0.5, zC],
        depth: tileDepth(rx + 0.8, ry + 0.5, camProj),
      },
      {
        pts: [pSW, pC, pSE],
        coords: [rx, ry + 1, zSW, rx + 0.5, ry + 0.5, zC, rx + 1, ry + 1, zSE],
        depth: tileDepth(rx + 0.5, ry + 0.8, camProj),
      },
    ];
    tris.sort((a, b) => a.depth - b.depth);

    for (const tri of tris) {
      const shade = computeTriShade(...tri.coords);
      const col = shadeHex(roofColor, shade);
      g.poly([...tri.pts[0], ...tri.pts[1], ...tri.pts[2]])
        .fill(col)
        .stroke({ color: col, width: 0.65 });
    }

    // Overhanging eaves & metallic gutters on all 4 camera-facing open boundaries
    if (!isOcc(rx, ry + 1) && (southVis || zs < 0.2)) {
      const eSW = proj(rx, ry + 1 + eaveOver, eaveDropZ);
      const eSE = proj(rx + 1, ry + 1 + eaveOver, eaveDropZ);
      g.poly([...pSW, ...pSE, ...eSE, ...eSW]).fill(shadeHex(roofColor, 0.78));
      if (zs > 0.08 && southVis) {
        const fSW = proj(rx, ry + 1 + eaveOver, eaveDropZ - 2.1);
        const fSE = proj(rx + 1, ry + 1 + eaveOver, eaveDropZ - 2.1);
        g.poly([...eSW, ...eSE, ...fSE, ...fSW]).fill(0x475569);
        g.moveTo(eSW[0], eSW[1]).lineTo(eSE[0], eSE[1]).stroke({ color: 0x94a3b8, width: 1.1, alpha: 0.8 });
      }
    }
    if (!isOcc(rx + 1, ry) && (eastVis || zs < 0.2)) {
      const eNE = proj(rx + 1 + eaveOver, ry, eaveDropZ);
      const eSE = proj(rx + 1 + eaveOver, ry + 1, eaveDropZ);
      g.poly([...pNE, ...eNE, ...eSE, ...pSE]).fill(shadeHex(roofColor, 0.70));
      if (zs > 0.08 && eastVis) {
        const fNE = proj(rx + 1 + eaveOver, ry, eaveDropZ - 2.1);
        const fSE = proj(rx + 1 + eaveOver, ry + 1, eaveDropZ - 2.1);
        g.poly([...eNE, ...eSE, ...fSE, ...fNE]).fill(0x334155);
        g.moveTo(eNE[0], eNE[1]).lineTo(eSE[0], eSE[1]).stroke({ color: 0x94a3b8, width: 1.1, alpha: 0.8 });
      }
    }
    if (!isOcc(rx, ry - 1) && (northVis || zs < 0.2)) {
      const eNW = proj(rx, ry - eaveOver, eaveDropZ);
      const eNE = proj(rx + 1, ry - eaveOver, eaveDropZ);
      g.poly([...pNW, ...pNE, ...eNE, ...eNW]).fill(shadeHex(roofColor, 0.82));
      if (zs > 0.08 && northVis) {
        const fNW = proj(rx, ry - eaveOver, eaveDropZ - 2.1);
        const fNE = proj(rx + 1, ry - eaveOver, eaveDropZ - 2.1);
        g.poly([...eNW, ...eNE, ...fNE, ...fNW]).fill(0x475569);
        g.moveTo(eNW[0], eNW[1]).lineTo(eNE[0], eNE[1]).stroke({ color: 0x94a3b8, width: 1.1, alpha: 0.8 });
      }
    }
    if (!isOcc(rx - 1, ry) && (westVis || zs < 0.2)) {
      const eNW = proj(rx - eaveOver, ry, eaveDropZ);
      const eSW = proj(rx - eaveOver, ry + 1, eaveDropZ);
      g.poly([...pNW, ...eNW, ...eSW, ...pSW]).fill(shadeHex(roofColor, 0.76));
      if (zs > 0.08 && westVis) {
        const fNW = proj(rx - eaveOver, ry, eaveDropZ - 2.1);
        const fSW = proj(rx - eaveOver, ry + 1, eaveDropZ - 2.1);
        g.poly([...eNW, ...eSW, ...fSW, ...fNW]).fill(0x334155);
        g.moveTo(eNW[0], eNW[1]).lineTo(eSW[0], eSW[1]).stroke({ color: 0x94a3b8, width: 1.1, alpha: 0.8 });
      }
    }

    // Ridge & hip cap lines where elevation peaks
    const edgePairs: ReadonlyArray<[[number, number], number, [number, number], number]> = [
      [pNW, zNW, pNE, zNE],
      [pNE, zNE, pSE, zSE],
      [pSE, zSE, pSW, zSW],
      [pSW, zSW, pNW, zNW],
    ];
    for (const [pa, za, pb, zb] of edgePairs) {
      if (za > baseZ && zb > baseZ) {
        g.moveTo(pa[0], pa[1] + 0.8 * zs)
          .lineTo(pb[0], pb[1] + 0.8 * zs)
          .stroke({ color: shadeHex(roofColor, 0.55), width: 2.2 });
        g.moveTo(pa[0], pa[1])
          .lineTo(pb[0], pb[1])
          .stroke({ color: shadeHex(roofColor, 1.16), width: 1.4 });
      }
    }
  }

  roofContainer.addChild(g);
  return {
    getRoofZAt(tx: number, ty: number): number {
      const rx = tx - building.minTx;
      const ry = ty - building.minTy;
      return cellCenterZ.get(`${rx},${ry}`) ?? baseZ + 8;
    },
  };
}

function drawAcUnit(
  g: Graphics,
  cx: number,
  cy: number,
  proj: CameraProjection = DEFAULT_PROJECTION,
): void {
  const ryScale = proj.sinPitch / 0.5;
  const s0 = isoLocal(cx, cy, -0.22, -0.22, 44.1, proj);
  const s1 = isoLocal(cx, cy, 0.34, -0.22, 44.1, proj);
  const s2 = isoLocal(cx, cy, 0.34, 0.32, 44.1, proj);
  const s3 = isoLocal(cx, cy, -0.22, 0.32, 44.1, proj);
  g.poly([...s0, ...s1, ...s2, ...s3]).fill({ color: 0x020617, alpha: 0.24 });

  drawIsoPrism(g, cx, cy, -0.24, -0.24, 0.24, 0.24, 44, 52.5, 0xdbe4ee, 0x94a3b8, 0x64748b, proj);
  if (proj.zScale > 0.1 && isNormalFacingCamera(0, 1, proj)) {
    for (let i = 0; i < 3; i += 1) {
      const z = 45.8 + i * 2.1;
      const a = isoLocal(cx, cy, -0.18, 0.245, z, proj);
      const b = isoLocal(cx, cy, 0.18, 0.245, z, proj);
      g.moveTo(a[0], a[1]).lineTo(b[0], b[1]).stroke({ color: 0x334155, width: 0.9 });
    }
  }
  const topCenter = isoLocal(cx, cy, 0, 0, 52.8, proj);
  g.ellipse(topCenter[0], topCenter[1], 6.4, 3.2 * ryScale).fill(0x1e293b);
  g.moveTo(topCenter[0] - 4.5, topCenter[1])
    .lineTo(topCenter[0] + 4.5, topCenter[1])
    .moveTo(topCenter[0], topCenter[1] - 2.2 * ryScale)
    .lineTo(topCenter[0], topCenter[1] + 2.2 * ryScale)
    .stroke({ color: 0x64748b, width: 1.1 });
  g.ellipse(topCenter[0], topCenter[1], 5.6, 2.8 * ryScale).stroke({ color: 0x94a3b8, width: 0.8 });
}

function drawSkylight(
  g: Graphics,
  cx: number,
  cy: number,
  proj: CameraProjection = DEFAULT_PROJECTION,
): void {
  const f0 = isoLocal(cx, cy, -0.32, -0.26, 44.1, proj);
  const f1 = isoLocal(cx, cy, 0.36, -0.26, 44.1, proj);
  const f2 = isoLocal(cx, cy, 0.36, 0.30, 44.1, proj);
  const f3 = isoLocal(cx, cy, -0.32, 0.30, 44.1, proj);
  g.poly([...f0, ...f1, ...f2, ...f3]).fill({ color: 0x020617, alpha: 0.20 });

  drawIsoPrism(g, cx, cy, -0.3, -0.24, 0.3, 0.24, 44, 47.8, 0x7dd3fc, 0xe2e8f0, 0x94a3b8, proj);
  const r0 = isoLocal(cx, cy, -0.22, -0.18, 48, proj);
  const r1 = isoLocal(cx, cy, -0.02, -0.18, 48, proj);
  const r2 = isoLocal(cx, cy, -0.18, 0.18, 48, proj);
  const r3 = isoLocal(cx, cy, -0.26, 0.18, 48, proj);
  g.poly([...r0, ...r1, ...r2, ...r3]).fill({ color: 0xe0f2fe, alpha: 0.5 });

  const m0 = isoLocal(cx, cy, 0, -0.24, 48, proj);
  const m1 = isoLocal(cx, cy, 0, 0.24, 48, proj);
  const m2 = isoLocal(cx, cy, -0.3, 0, 48, proj);
  const m3 = isoLocal(cx, cy, 0.3, 0, 48, proj);
  g.moveTo(m0[0], m0[1])
    .lineTo(m1[0], m1[1])
    .moveTo(m2[0], m2[1])
    .lineTo(m3[0], m3[1])
    .stroke({ color: 0xf8fafc, width: 1.1 });
}

function drawChimney(
  g: Graphics,
  cx: number,
  cy: number,
  baseZ = 44,
  proj: CameraProjection = DEFAULT_PROJECTION,
): void {
  const topZ = baseZ + 14;
  const s0 = isoLocal(cx, cy, -0.16, -0.16, baseZ + 0.1, proj);
  const s1 = isoLocal(cx, cy, 0.28, -0.16, baseZ + 0.1, proj);
  const s2 = isoLocal(cx, cy, 0.28, 0.26, baseZ + 0.1, proj);
  const s3 = isoLocal(cx, cy, -0.16, 0.26, baseZ + 0.1, proj);
  g.poly([...s0, ...s1, ...s2, ...s3]).fill({ color: 0x020617, alpha: 0.22 });

  drawIsoPrism(g, cx, cy, -0.17, -0.17, 0.17, 0.17, baseZ, topZ, 0x78716c, 0x9a3412, 0x7c2d12, proj);
  if (proj.zScale > 0.1) {
    const sVis = isNormalFacingCamera(0, 1, proj);
    const eVis = isNormalFacingCamera(1, 0, proj);
    for (let z = baseZ + 3; z < topZ; z += 3.2) {
      if (sVis) {
        const a = isoLocal(cx, cy, -0.17, 0.175, z, proj);
        const b = isoLocal(cx, cy, 0.17, 0.175, z, proj);
        g.moveTo(a[0], a[1]).lineTo(b[0], b[1]).stroke({ color: 0x451a03, width: 0.65, alpha: 0.45 });
      }
      if (eVis) {
        const a = isoLocal(cx, cy, 0.175, -0.17, z, proj);
        const b = isoLocal(cx, cy, 0.175, 0.17, z, proj);
        g.moveTo(a[0], a[1]).lineTo(b[0], b[1]).stroke({ color: 0x451a03, width: 0.65, alpha: 0.45 });
      }
    }
  }
  drawIsoPrism(g, cx, cy, -0.2, -0.2, 0.2, 0.2, topZ, topZ + 1.8, 0xd6d3d1, 0xa8a29e, 0x78716c, proj);
  const flue0 = isoLocal(cx, cy, -0.1, -0.1, topZ + 2, proj);
  const flue1 = isoLocal(cx, cy, 0.1, -0.1, topZ + 2, proj);
  const flue2 = isoLocal(cx, cy, 0.1, 0.1, topZ + 2, proj);
  const flue3 = isoLocal(cx, cy, -0.1, 0.1, topZ + 2, proj);
  g.poly([...flue0, ...flue1, ...flue2, ...flue3]).fill(0x1c1917);
}

function drawRoofVent(
  g: Graphics,
  cx: number,
  cy: number,
  baseZ = 44,
  proj: CameraProjection = DEFAULT_PROJECTION,
): void {
  const ryScale = proj.sinPitch / 0.5;
  const zs = proj.zScale;
  const base = isoLocal(cx, cy, 0.16, -0.1, baseZ, proj);
  const h = 7.5 * zs;
  g.ellipse(base[0] + 1, base[1] + 0.5 * ryScale, 4.4, 2.2 * ryScale).fill({ color: 0x020617, alpha: 0.22 });
  g.ellipse(base[0], base[1], 3.8, 1.9 * ryScale).fill(0x475569);
  if (h > 0.5) {
    g.rect(base[0] - 2.2, base[1] - h, 4.4, h).fill(0x64748b);
    g.rect(base[0] - 2.2, base[1] - h, 1.5, h).fill(0x94a3b8);
  }
  g.ellipse(base[0], base[1] - h, 4.2, 2.1 * ryScale).fill(0xcbd5e1).stroke({ color: 0x475569, width: 0.8 });
}

function drawSolarPanel(
  g: Graphics,
  cx: number,
  cy: number,
  proj: CameraProjection = DEFAULT_PROJECTION,
): void {
  const s0 = isoLocal(cx, cy, -0.32, -0.22, 44.1, proj);
  const s1 = isoLocal(cx, cy, 0.38, -0.22, 44.1, proj);
  const s2 = isoLocal(cx, cy, 0.38, 0.30, 44.1, proj);
  const s3 = isoLocal(cx, cy, -0.32, 0.30, 44.1, proj);
  g.poly([...s0, ...s1, ...s2, ...s3]).fill({ color: 0x020617, alpha: 0.22 });

  if (proj.zScale > 0.08) {
    for (const u of [-0.24, 0.24]) {
      const a = isoLocal(cx, cy, u, -0.2, 44, proj);
      const b = isoLocal(cx, cy, u, -0.2, 46.5, proj);
      g.moveTo(a[0], a[1]).lineTo(b[0], b[1]).stroke({ color: 0x94a3b8, width: 1.5 });
    }
  }
  drawIsoPrism(g, cx, cy, -0.34, -0.24, 0.34, 0.24, 45.2, 47.4, 0x1d4ed8, 0x1e3a8a, 0x0f172a, proj);
  for (const u of [-0.16, 0, 0.16]) {
    const a = isoLocal(cx, cy, u, -0.24, 47.6, proj);
    const b = isoLocal(cx, cy, u, 0.24, 47.6, proj);
    g.moveTo(a[0], a[1]).lineTo(b[0], b[1]).stroke({ color: 0x93c5fd, width: 0.7, alpha: 0.72 });
  }
  const gl0 = isoLocal(cx, cy, -0.28, -0.18, 47.7, proj);
  const gl1 = isoLocal(cx, cy, 0.24, 0.16, 47.7, proj);
  g.moveTo(gl0[0], gl0[1]).lineTo(gl1[0], gl1[1]).stroke({ color: 0xe0f2fe, width: 1.2, alpha: 0.32 });
}

function drawCommercialParapet(
  g: Graphics,
  building: BuildingFootprint,
  camProj: CameraProjection = DEFAULT_PROJECTION,
): void {
  const facadeColor = building.style?.facadeColor ?? 0xd6d3d1;
  const minPos = tileToWorld(building.minTx, building.minTy, 0, camProj);
  const W = building.maxTx - building.minTx + 1;
  const H = building.maxTy - building.minTy + 1;
  const p = (u: number, v: number, z: number): [number, number] =>
    isoLocal(minPos.x, minPos.y, u - 0.5, v - 0.5, z, camProj);

  const zBase = 44;
  const zTop = 49.2;
  const thick = 0.13;

  // Flat tar roof deck surface (drawn beneath parapet walls so it rotates seamlessly in 360° & top-down)
  const deckVariant = resolveFlatRoofVariant(building.kind);
  const deckCol = deckVariant === 'tar_dark' ? 0x334155 : 0x57534e;
  const deckAccent = deckVariant === 'tar_dark' ? 0x1e293b : 0x44403c;
  g.poly([...p(0, 0, zBase), ...p(W, 0, zBase), ...p(W, H, zBase), ...p(0, H, zBase)]).fill(deckCol);
  // Subtle tar membrane seams
  for (let u = 1; u < W; u += 1) {
    const a = p(u, thick, zBase + 0.05);
    const b = p(u, H - thick, zBase + 0.05);
    g.moveTo(a[0], a[1]).lineTo(b[0], b[1]).stroke({ color: deckAccent, width: 0.9, alpha: 0.45 });
  }

  // Soft inner parapet drop-shadow strips along North & West roof interiors
  g.poly([
    ...p(thick, thick, zBase + 0.1),
    ...p(W - thick, thick, zBase + 0.1),
    ...p(W - thick, thick + 0.22, zBase + 0.1),
    ...p(thick, thick + 0.22, zBase + 0.1),
  ]).fill({ color: 0x020617, alpha: 0.24 });
  g.poly([
    ...p(thick, thick, zBase + 0.1),
    ...p(thick + 0.22, thick, zBase + 0.1),
    ...p(thick + 0.22, H - thick, zBase + 0.1),
    ...p(thick, H - thick, zBase + 0.1),
  ]).fill({ color: 0x020617, alpha: 0.22 });

  // 4 parapet rim walls rendered as true 3D prisms sorted back-to-front by camera depth
  const outerS = shadeHex(facadeColor, 0.84);
  const outerE = shadeHex(facadeColor, 0.72);
  const wallDefs: Array<{ depth: number; draw: () => void }> = [
    {
      depth: tileDepth(W * 0.5, thick * 0.5, camProj),
      draw: () =>
        drawIsoPrism(g, minPos.x, minPos.y, -0.5, -0.5, W - 0.5, thick - 0.5, zBase, zTop, 0xcbd5e1, 0x64748b, outerE, camProj),
    },
    {
      depth: tileDepth(thick * 0.5, H * 0.5, camProj),
      draw: () =>
        drawIsoPrism(g, minPos.x, minPos.y, -0.5, -0.5, thick - 0.5, H - 0.5, zBase, zTop, 0xe2e8f0, outerS, 0x94a3b8, camProj),
    },
    {
      depth: tileDepth(W * 0.5, H - thick * 0.5, camProj),
      draw: () =>
        drawIsoPrism(g, minPos.x, minPos.y, -0.5, H - thick - 0.5, W - 0.5, H - 0.5, zBase, zTop, 0xe2e8f0, outerS, outerE, camProj),
    },
    {
      depth: tileDepth(W - thick * 0.5, H * 0.5, camProj),
      draw: () =>
        drawIsoPrism(g, minPos.x, minPos.y, W - thick - 0.5, -0.5, W - 0.5, H - 0.5, zBase, zTop, 0xcbd5e1, outerS, outerE, camProj),
    },
  ];
  wallDefs.sort((a, b) => a.depth - b.depth);
  for (const wd of wallDefs) {
    wd.draw();
  }

  // Coping stone joint ticks along South & East rims
  for (let u = 0.5; u < W; u += 0.5) {
    const a = p(u, H - thick, zTop + 0.05);
    const b = p(u, H, zTop + 0.05);
    g.moveTo(a[0], a[1]).lineTo(b[0], b[1]).stroke({ color: 0x64748b, width: 0.7, alpha: 0.5 });
  }
  for (let v = 0.5; v < H; v += 0.5) {
    const a = p(W - thick, v, zTop + 0.05);
    const b = p(W, v, zTop + 0.05);
    g.moveTo(a[0], a[1]).lineTo(b[0], b[1]).stroke({ color: 0x64748b, width: 0.7, alpha: 0.5 });
  }
}

export interface RooftopFlagAnchor {
  graphics: Graphics;
  x: number;
  y: number;
  phase: number;
  lastFlagKey?: string;
}

const SIGN_TEXT_STYLE_CACHE = new Map<string, TextStyle>();

function getSignTextStyle(fillHex: string): TextStyle {
  let style = SIGN_TEXT_STYLE_CACHE.get(fillHex);
  if (!style) {
    style = new TextStyle({
      fontFamily: 'system-ui, -apple-system, sans-serif',
      fontSize: 9.5,
      fontWeight: '800',
      fill: fillHex,
      letterSpacing: 0.4,
    });
    SIGN_TEXT_STYLE_CACHE.set(fillHex, style);
  }
  return style;
}

/**
 * Draws a deterministic 2-segment billowing civic rooftop pennant driven by `simTime`
 * and weather `windScale` (freezes cleanly when paused, INV-SIM-01).
 */
export function drawRooftopFlag(
  g: Graphics,
  x: number,
  y: number,
  simTime: number,
  windScale: number,
  phase = 0,
  camProj: CameraProjection = DEFAULT_PROJECTION,
): void {
  g.clear();
  const hScale = Math.max(0.35, camProj.zScale);
  const w1 = Math.sin(simTime * (3.2 * windScale) + phase) * (1.2 + windScale * 0.7);
  const w2 = Math.sin(simTime * (3.2 * windScale) + phase - 1.2) * (1.8 + windScale * 1.1);
  // First segment attached to pole
  g.poly([
    x,
    y,
    x + 5.2,
    y + (0.8 + w1 * 0.6) * hScale,
    x + 5.2,
    y + (4.4 + w1 * 0.6) * hScale,
    x,
    y + 5.0 * hScale,
  ]).fill(0x2563eb);
  // Trailing pennant tip
  g.poly([
    x + 5.2,
    y + (0.8 + w1 * 0.6) * hScale,
    x + 10.6,
    y + (2.4 + w2 * 0.8) * hScale,
    x + 5.2,
    y + (4.4 + w1 * 0.6) * hScale,
  ]).fill(0x3b82f6);
  // Gold stripe accent
  g.moveTo(x + 0.6, y + 2.5 * hScale)
    .lineTo(x + 5.2, y + (2.6 + w1 * 0.6) * hScale)
    .stroke({ color: 0xfacc15, width: 1.0 });
}

export interface BuildingDepthAttachment {
  container: Container;
  sortPoints: ReadonlyArray<{ tx: number; ty: number }>;
  bias: number;
  fadesWithRoof: boolean;
  sortMode?: 'max' | 'min';
}

export function computeAttachmentZIndex(
  attachment: BuildingDepthAttachment,
  proj: CameraProjection = DEFAULT_PROJECTION,
): number {
  if (attachment.sortPoints.length === 0) {
    return attachment.bias;
  }
  const useMin = attachment.sortMode === 'min';
  let depth = useMin ? Infinity : -Infinity;
  for (let i = 0; i < attachment.sortPoints.length; i += 1) {
    const pt = attachment.sortPoints[i]!;
    const d = tileDepth(pt.tx, pt.ty, proj, attachment.bias);
    if (useMin ? d < depth : d > depth) {
      depth = d;
    }
  }
  return depth;
}

/**
 * Adds awnings, framed fascia signboards, 3D parapets, rooftop AC/vents/skylights/chimneys/cupola,
 * and gas station forecourt canopies under CameraProjection.
 * South-side awnings and gas station canopy/columns are emitted as depth-sorted attachments
 * when `outAttachments` is provided so they sort accurately against walls & actors at all 360° yaws.
 */
export function decorateBuildingRoof(
  roofContainer: Container,
  building: BuildingFootprint,
  cityId: CityId,
  chunkRooms: Record<string, RoomKind>,
  pitchedHandle?: PitchedRoofHandle,
  outFlags?: RooftopFlagAnchor[],
  camProj: CameraProjection = DEFAULT_PROJECTION,
  outAttachments?: BuildingDepthAttachment[],
  existingSignText?: Text | null,
): Text | null {
  const theme = BUILDING_ARCHETYPE_THEME[building.kind];
  const g = new Graphics();
  const isResidential = isResidentialBuildingKind(building.kind);
  const features = building.exterior?.rooftopFeatures ?? [];
  const zs = camProj.zScale;
  const ryScale = camProj.sinPitch / 0.5;

  // 1. Striped commercial awnings along south facade (emitted as depth-sorted attachment when available)
  const awningA = building.exterior?.awningColor ?? theme.awningColorA;
  const awningB = building.exterior?.awningStripeColor ?? theme.awningColorB ?? 0xf8fafc;
  if (awningA !== undefined && building.kind !== 'gas_station') {
    const span = building.maxTx - building.minTx + 1;
    const stripeCount = Math.max(6, span * 2);
    const startX = building.minTx - 0.45;
    const endX = building.maxTx + 0.45;
    const step = (endX - startX) / stripeCount;
    const frontY = building.maxTy + 1;
    const basePos = tileToWorld(0, frontY, 0, camProj);
    const awningTarget = outAttachments ? new Graphics() : g;

    for (let i = 0; i < stripeCount; i += 1) {
      const a0 = startX + i * step;
      const a1 = a0 + step;
      const p0 = isoLocal(basePos.x, basePos.y, a0, -0.5, 35, camProj);
      const p1 = isoLocal(basePos.x, basePos.y, a1, -0.5, 35, camProj);
      const p2 = isoLocal(basePos.x, basePos.y, a1, -0.04, 27, camProj);
      const p3 = isoLocal(basePos.x, basePos.y, a0, -0.04, 27, camProj);
      const stripeColor = i % 2 === 0 ? awningA : awningB;
      awningTarget.poly([...p0, ...p1, ...p2, ...p3]).fill(stripeColor);

      if (zs > 0.08 && isNormalFacingCamera(0, 1, camProj)) {
        const v2 = isoLocal(basePos.x, basePos.y, a1, -0.04, 23.5, camProj);
        const v3 = isoLocal(basePos.x, basePos.y, a0, -0.04, 23.5, camProj);
        awningTarget.poly([...p3, ...p2, ...v2, ...v3]).fill(shadeHex(stripeColor, 0.82));
      }
    }

    // Soft cast shadow directly beneath commercial awning onto storefront facade
    if (zs > 0.08 && isNormalFacingCamera(0, 1, camProj)) {
      const sh0 = isoLocal(basePos.x, basePos.y, startX, -0.49, 27, camProj);
      const sh1 = isoLocal(basePos.x, basePos.y, endX, -0.49, 27, camProj);
      const sh2 = isoLocal(basePos.x, basePos.y, endX, -0.49, 20.5, camProj);
      const sh3 = isoLocal(basePos.x, basePos.y, startX, -0.49, 20.5, camProj);
      awningTarget.poly([...sh0, ...sh1, ...sh2, ...sh3]).fill({ color: 0x020617, alpha: 0.22 });
    }

    if (outAttachments && awningTarget !== g) {
      const attachment: BuildingDepthAttachment = {
        container: awningTarget,
        sortPoints: [
          { tx: startX, ty: building.maxTy + 0.73 },
          { tx: endX, ty: building.maxTy + 0.73 },
        ],
        bias: 6.2,
        fadesWithRoof: true,
      };
      awningTarget.zIndex = computeAttachmentZIndex(attachment, camProj);
      outAttachments.push(attachment);
    }
  }

  // 2. Rooftop architectural details
  let civicFlagG: Graphics | null = null;
  let gasCanopyRoofContainer: Container | null = null;
  if (theme.roofType === 'flat_commercial') {
    drawCommercialParapet(g, building, camProj);

    // Porto Sol coastal identity: crisp slate-blue upper cornice molding trim
    if (cityId === 'porto_sol' && zs > 0.1) {
      const minPos = tileToWorld(building.minTx, building.minTy, 0, camProj);
      const W = building.maxTx - building.minTx + 1;
      const H = building.maxTy - building.minTy + 1;
      const p = (u: number, v: number, z: number): [number, number] =>
        isoLocal(minPos.x, minPos.y, u - 0.5, v - 0.5, z, camProj);
      if (isNormalFacingCamera(0, 1, camProj)) {
        g.poly([...p(-0.04, H + 0.04, 49.0), ...p(W + 0.04, H + 0.04, 49.0), ...p(W + 0.04, H + 0.04, 50.2), ...p(-0.04, H + 0.04, 50.2)]).fill(0x94a3b8);
      }
      if (isNormalFacingCamera(1, 0, camProj)) {
        g.poly([...p(W + 0.04, -0.04, 49.0), ...p(W + 0.04, H + 0.04, 49.0), ...p(W + 0.04, H + 0.04, 50.2), ...p(W + 0.04, -0.04, 50.2)]).fill(0x64748b);
      }
    }

    const backLeft = tileToWorld(building.minTx + 1, building.minTy + 1, 0, camProj);
    const backRight = tileToWorld(
      Math.max(building.minTx + 1, building.maxTx - 1),
      building.minTy + 1,
      0,
      camProj,
    );
    const centerTile = tileToWorld(
      Math.floor((building.minTx + building.maxTx) / 2),
      Math.floor((building.minTy + building.maxTy) / 2),
      0,
      camProj,
    );

    if (features.includes('ac_unit')) {
      drawAcUnit(g, backLeft.x, backLeft.y, camProj);
      if (features.filter((f) => f === 'ac_unit').length >= 2) {
        drawAcUnit(g, backRight.x, backRight.y, camProj);
      }
    }
    if (features.includes('skylight')) {
      drawSkylight(g, centerTile.x, centerTile.y, camProj);
    }
    if (features.includes('solar_panel')) {
      drawSolarPanel(g, centerTile.x, centerTile.y, camProj);
    }
    if (features.includes('chimney')) {
      drawChimney(g, backLeft.x, backLeft.y, 44, camProj);
    }
    if (features.includes('vent')) {
      drawRoofVent(g, backRight.x, backRight.y, 44, camProj);
    }
  } else if (theme.roofType === 'pitched_residential') {
    let anchorTx = building.minTx;
    let anchorTy = building.minTy;
    let found = false;
    for (let ty = building.minTy; ty <= building.maxTy && !found; ty += 1) {
      for (let tx = building.minTx; tx <= building.maxTx && !found; tx += 1) {
        if (!isResidential || chunkRooms[tileKey(tx, ty)] !== undefined) {
          anchorTx = tx;
          anchorTy = ty;
          found = true;
        }
      }
    }
    if (found) {
      const anchorPos = tileToWorld(anchorTx, anchorTy, 0, camProj);
      const slopeZ = pitchedHandle ? pitchedHandle.getRoofZAt(anchorTx, anchorTy) : 44;
      const hasChimney =
        features.includes('chimney') ||
        cityId === 'serra_verde' ||
        (building.minTx * 7 + building.minTy * 13) % 2 === 0;
      if (hasChimney) {
        drawChimney(g, anchorPos.x, anchorPos.y, slopeZ - 2, camProj);
      } else {
        drawRoofVent(g, anchorPos.x, anchorPos.y, slopeZ, camProj);
      }
    }

    // Vila Aurora cozy identity: wooden flower box planter beneath front facade
    if (cityId === 'vila_aurora' && zs > 0.12 && isNormalFacingCamera(0, 1, camProj)) {
      const fx = building.minTx + 0.35;
      const fy = building.maxTy + 0.56;
      const fPos = tileToWorld(fx, fy, 0, camProj);
      drawIsoPrism(g, fPos.x, fPos.y, -0.34, -0.09, 0.34, 0.09, 10.5, 13.5, 0x92400e, 0x78350f, 0x451a03, camProj);
      const b0 = isoLocal(fPos.x, fPos.y, -0.22, 0, 14.5, camProj);
      const b1 = isoLocal(fPos.x, fPos.y, 0.0, 0, 15.0, camProj);
      const b2 = isoLocal(fPos.x, fPos.y, 0.22, 0, 14.3, camProj);
      g.circle(b0[0], b0[1], 1.8).fill(0x22c55e);
      g.circle(b1[0], b1[1], 1.6).fill(0xf43f5e);
      g.circle(b2[0], b2[1], 1.7).fill(0xfbbf24);
    }

    // Serra Verde mountain identity: warm cedar dormer-trim peak cap accent
    if (cityId === 'serra_verde' && zs > 0.12 && isNormalFacingCamera(0, 1, camProj)) {
      const midX = (building.minTx + building.maxTx) * 0.5;
      const fy = building.maxTy + 0.5;
      const fPos = tileToWorld(midX, fy, 0, camProj);
      drawIsoPrism(g, fPos.x, fPos.y, -0.45, -0.08, 0.45, 0.08, 39.5, 42.5, 0x92400e, 0x78350f, 0x451a03, camProj);
    }
  } else if (theme.roofType === 'civic_dome') {
    drawCommercialParapet(g, building, camProj);
    const midTx = (building.minTx + building.maxTx) / 2;
    const midTy = (building.minTy + building.maxTy) / 2;
    const center = tileToWorld(midTx, midTy, 0, camProj);

    drawIsoPrism(g, center.x, center.y, -0.58, -0.48, 0.58, 0.48, 44, 54, 0xf1f5f9, 0xcbd5e1, 0x94a3b8, camProj);
    if (zs > 0.1) {
      if (isNormalFacingCamera(0, 1, camProj)) {
        const cl = isoLocal(center.x, center.y, 0, 0.49, 49.5, camProj);
        g.circle(cl[0], cl[1], 3.2).fill(0x1e3a8a).stroke({ color: 0xfacc15, width: 0.9 });
      }
      if (isNormalFacingCamera(0, -1, camProj)) {
        const cl = isoLocal(center.x, center.y, 0, -0.49, 49.5, camProj);
        g.circle(cl[0], cl[1], 3.2).fill(0x1e3a8a).stroke({ color: 0xfacc15, width: 0.9 });
      }
      if (isNormalFacingCamera(1, 0, camProj)) {
        const cl = isoLocal(center.x, center.y, 0.59, 0, 49.5, camProj);
        g.circle(cl[0], cl[1], 3.0).fill(0x172554).stroke({ color: 0xfacc15, width: 0.9 });
      }
      if (isNormalFacingCamera(-1, 0, camProj)) {
        const cl = isoLocal(center.x, center.y, -0.59, 0, 49.5, camProj);
        g.circle(cl[0], cl[1], 3.0).fill(0x172554).stroke({ color: 0xfacc15, width: 0.9 });
      }
    }

    drawIsoPrism(g, center.x, center.y, -0.62, -0.52, 0.62, 0.52, 54, 55.6, 0xe2e8f0, 0x94a3b8, 0x64748b, camProj);
    drawIsoPrism(g, center.x, center.y, -0.38, -0.32, 0.38, 0.32, 55.6, 63.5, 0x2563eb, 0x1e40af, 0x172554, camProj);
    const finial = isoLocal(center.x, center.y, 0, 0, 63.5, camProj);
    const poleH = 11 * zs;
    if (poleH > 0.5) {
      g.moveTo(finial[0], finial[1])
        .lineTo(finial[0], finial[1] - poleH)
        .stroke({ color: 0xe2e8f0, width: 1.6 });
    }
    g.circle(finial[0], finial[1] - 12 * zs, 2.3).fill(0xfacc15);
    const flagG = new Graphics();
    const flagX = finial[0] + 1;
    const flagY = finial[1] - poleH;
    const flagPhase = ((building.minTx * 19 + building.minTy * 31) % 628) / 100;
    drawRooftopFlag(flagG, flagX, flagY, 0, 1.0, flagPhase, camProj);
    civicFlagG = flagG;
    outFlags?.push({ graphics: flagG, x: flagX, y: flagY, phase: flagPhase });
  } else if (theme.roofType === 'gas_canopy' || building.exterior?.hasCanopy) {
    drawCommercialParapet(g, building, camProj);

    const basePos = tileToWorld(0, building.maxTy + 1, 0, camProj);
    const leftX = building.minTx - 0.55;
    const rightX = building.maxTx + 0.55;

    // Ground underside shadow under canopy (sorted below actors & columns when using outAttachments)
    const shadowTarget = outAttachments ? new Graphics() : g;
    const sh0 = isoLocal(basePos.x, basePos.y, leftX, -0.2, 0, camProj);
    const sh1 = isoLocal(basePos.x, basePos.y, rightX, -0.2, 0, camProj);
    const sh2 = isoLocal(basePos.x, basePos.y, rightX, 1.45, 0, camProj);
    const sh3 = isoLocal(basePos.x, basePos.y, leftX, 1.45, 0, camProj);
    shadowTarget.poly([...sh0, ...sh1, ...sh2, ...sh3]).fill({ color: 0x020617, alpha: 0.16 });
    if (outAttachments && shadowTarget !== g) {
      const shadowAtt: BuildingDepthAttachment = {
        container: shadowTarget,
        sortPoints: [
          { tx: leftX, ty: building.maxTy + 0.8 },
          { tx: rightX, ty: building.maxTy + 0.8 },
          { tx: leftX, ty: building.maxTy + 2.45 },
          { tx: rightX, ty: building.maxTy + 2.45 },
        ],
        bias: -1,
        sortMode: 'min',
        fadesWithRoof: true,
      };
      shadowTarget.zIndex = computeAttachmentZIndex(shadowAtt, camProj);
      outAttachments.push(shadowAtt);
    }

    // 2 steel support columns with yellow safety base bumpers (each independently depth-sorted!)
    for (const colX of [building.minTx + 0.2, building.maxTx - 0.2]) {
      const colTarget = outAttachments ? new Graphics() : g;
      const cBot = isoLocal(basePos.x, basePos.y, colX, 0.85, 0, camProj);
      const cTop = isoLocal(basePos.x, basePos.y, colX, 0.85, 38, camProj);
      if (zs > 0.05) {
        colTarget
          .moveTo(cBot[0], cBot[1])
          .lineTo(cTop[0], cTop[1])
          .stroke({ color: 0x475569, width: 4.4 });
      }
      colTarget
        .ellipse(cBot[0], cBot[1], 4.2, 2.1 * ryScale)
        .fill(0xfacc15)
        .stroke({ color: 0x1e293b, width: 0.8 });
      if (outAttachments && colTarget !== g) {
        const colAtt: BuildingDepthAttachment = {
          container: colTarget,
          sortPoints: [{ tx: colX, ty: building.maxTy + 1.85 }],
          bias: 6.1,
          fadesWithRoof: true,
        };
        colTarget.zIndex = computeAttachmentZIndex(colAtt, camProj);
        outAttachments.push(colAtt);
      }
    }

    // Full 3D canopy slab (sorted independently in depthLayer so north walls occlude it when viewing from North)
    const canopySlabG = outAttachments ? new Graphics() : g;
    drawIsoPrism(
      canopySlabG,
      basePos.x,
      basePos.y,
      leftX,
      -0.4,
      rightX,
      1.35,
      38,
      44,
      0xf8fafc,
      0xdc2626,
      0x991b1b,
      camProj,
    );

    // Yellow brand stripe on visible fascia sides
    if (zs > 0.1) {
      if (isNormalFacingCamera(0, 1, camProj)) {
        const s0 = isoLocal(basePos.x, basePos.y, leftX, 1.35, 40.5, camProj);
        const s1 = isoLocal(basePos.x, basePos.y, rightX, 1.35, 40.5, camProj);
        canopySlabG.moveTo(s0[0], s0[1]).lineTo(s1[0], s1[1]).stroke({ color: 0xfacc15, width: 2.2 });
      }
      if (isNormalFacingCamera(0, -1, camProj)) {
        const s0 = isoLocal(basePos.x, basePos.y, leftX, -0.4, 40.5, camProj);
        const s1 = isoLocal(basePos.x, basePos.y, rightX, -0.4, 40.5, camProj);
        canopySlabG.moveTo(s0[0], s0[1]).lineTo(s1[0], s1[1]).stroke({ color: 0xfacc15, width: 2.2 });
      }
      if (isNormalFacingCamera(1, 0, camProj)) {
        const s0 = isoLocal(basePos.x, basePos.y, rightX, -0.4, 40.5, camProj);
        const s1 = isoLocal(basePos.x, basePos.y, rightX, 1.35, 40.5, camProj);
        canopySlabG.moveTo(s0[0], s0[1]).lineTo(s1[0], s1[1]).stroke({ color: 0xfacc15, width: 2.0 });
      }
      if (isNormalFacingCamera(-1, 0, camProj)) {
        const s0 = isoLocal(basePos.x, basePos.y, leftX, -0.4, 40.5, camProj);
        const s1 = isoLocal(basePos.x, basePos.y, leftX, 1.35, 40.5, camProj);
        canopySlabG.moveTo(s0[0], s0[1]).lineTo(s1[0], s1[1]).stroke({ color: 0xfacc15, width: 2.0 });
      }
    }

    if (outAttachments && canopySlabG !== g) {
      gasCanopyRoofContainer = new Container();
      gasCanopyRoofContainer.addChild(canopySlabG);
      const canopyAtt: BuildingDepthAttachment = {
        container: gasCanopyRoofContainer,
        sortPoints: [
          { tx: leftX, ty: building.maxTy + 0.6 },
          { tx: rightX, ty: building.maxTy + 0.6 },
          { tx: rightX, ty: building.maxTy + 2.35 },
          { tx: leftX, ty: building.maxTy + 2.35 },
        ],
        bias: 12,
        fadesWithRoof: true,
      };
      gasCanopyRoofContainer.zIndex = computeAttachmentZIndex(canopyAtt, camProj);
      outAttachments.push(canopyAtt);
    }
  }

  roofContainer.addChild(g);
  if (civicFlagG) {
    roofContainer.addChild(civicFlagG);
  }

  // 3. Framed in-world fascia signboard (all commercial/civic buildings + player_home)
  if (building.kind !== 'neighbor_house') {
    const rawLabel =
      building.kind === 'player_home'
        ? building.name
        : building.exterior?.signText ?? theme.badgeText;
    const signLabel = rawLabel.toUpperCase();
    const isClinic = building.kind === 'clinic';

    const frontCenter = tileToWorld(
      (building.minTx + building.maxTx) / 2,
      building.kind === 'gas_station' ? building.maxTy + 1.55 : building.maxTy + 0.45,
      46,
      camProj,
    );
    const signY = frontCenter.y;

    let textNode: Text;
    if (existingSignText) {
      textNode = existingSignText;
      if (textNode.text !== signLabel) {
        textNode.text = signLabel;
      }
    } else {
      textNode = new Text({ text: signLabel, style: getSignTextStyle(theme.signTextHex) });
      textNode.anchor.set(0.5, 0.5);
    }

    const extraIconW = isClinic ? 13 : 0;
    const padX = 8;
    const boxW = Math.max(46, textNode.width + padX * 2 + extraIconW);
    const boxH = 17;
    const signBg = building.exterior?.signColor ?? theme.signBg;

    const signG = new Graphics();
    signG
      .roundRect(frontCenter.x - boxW / 2 + 1.5, signY - boxH / 2 + 2, boxW, boxH, 3.5)
      .fill({ color: 0x020617, alpha: 0.45 });
    if (zs > 0.15) {
      signG
        .moveTo(frontCenter.x - boxW * 0.28, signY + boxH / 2)
        .lineTo(frontCenter.x - boxW * 0.28, signY + boxH / 2 + 4 * zs)
        .moveTo(frontCenter.x + boxW * 0.28, signY + boxH / 2)
        .lineTo(frontCenter.x + boxW * 0.28, signY + boxH / 2 + 4 * zs)
        .stroke({ color: 0x334155, width: 1.8 });
    }

    signG
      .roundRect(frontCenter.x - boxW / 2, signY - boxH / 2, boxW, boxH, 3.5)
      .fill(signBg)
      .stroke({ color: theme.signBorder, width: 1.4 });

    if (isClinic) {
      const iconX = frontCenter.x - boxW / 2 + 9;
      signG.circle(iconX, signY, 5).fill(0xffffff);
      signG.rect(iconX - 3, signY - 1.1, 6, 2.2).fill(0xef4444);
      signG.rect(iconX - 1.1, signY - 3, 2.2, 6).fill(0xef4444);
    }

    textNode.position.set(frontCenter.x + (isClinic ? 5 : 0), signY);
    const signParent =
      building.kind === 'gas_station' && gasCanopyRoofContainer
        ? gasCanopyRoofContainer
        : roofContainer;
    signParent.addChild(signG);
    signParent.addChild(textNode);
    return textNode;
  }
  return null;
}
