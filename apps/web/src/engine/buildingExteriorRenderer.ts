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
import { tileToWorld } from './isoMath';
import { drawIsoPrism, isoLocal, shadeHex } from './streetscapeRenderer';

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
): [number, number] {
  if (side === 'north') {
    return isoLocal(0, 0, along, -0.5 + out, z);
  }
  return isoLocal(0, 0, -0.5 + out, along, z);
}

/**
 * Returns the world-space 4-vertex polygon (8 numbers) for an exterior window pane
 * and the ground spill center right outside it.
 */
export function getWindowLightWorldPos(
  side: 'north' | 'west',
  tx: number,
  ty: number,
): { panePoly: number[]; spillX: number; spillY: number } {
  const pos = tileToWorld(tx, ty);
  const p0 = wallPoint(side, -0.28, 0.035, 14);
  const p1 = wallPoint(side, 0.28, 0.035, 14);
  const p2 = wallPoint(side, 0.28, 0.035, 32);
  const p3 = wallPoint(side, -0.28, 0.035, 32);
  const spill =
    side === 'north'
      ? isoLocal(pos.x, pos.y, 0, 0.25, 0)
      : isoLocal(pos.x, pos.y, 0.25, 0, 0);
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
): Graphics {
  const p0 = wallPoint(side, a0, out, z0);
  const p1 = wallPoint(side, a1, out, z0);
  const p2 = wallPoint(side, a1, out, z1);
  const p3 = wallPoint(side, a0, out, z1);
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
): Graphics {
  const p0 = wallPoint(side, a0, out, z0);
  const p1 = wallPoint(side, a1, out, z1);
  return g.moveTo(p0[0], p0[1]).lineTo(p1[0], p1[1]);
}

export interface EdgeStateOverlayParams {
  isLocked: boolean;
  isHomeLock: boolean;
  isWindowOpen: boolean;
  isCurtainClosed: boolean;
}

/**
 * Draws dynamic M4 visual state overlays on a reusable per-edge Graphics node:
 * - Locked door padlock badge (amber for player_home lock, red for locked neighbor door)
 * - Closed curtains (opaque pleated drape + curtain rod blocking window pane)
 * - Open window (darkened lower aperture + raised sash + subtle airflow wisps)
 */
export function drawEdgeStateOverlay(
  g: Graphics,
  side: 'north' | 'west',
  state: EdgeStateOverlayParams,
): void {
  g.clear();

  if (state.isLocked) {
    const center = wallPoint(side, 0, 0.055, 17);
    g.circle(center[0], center[1], 5.5).fill({ color: 0x0f172a, alpha: 0.88 });
    const bodyColor = state.isHomeLock ? 0xf59e0b : 0xef4444;
    // Shackle arc
    g.arc(center[0], center[1] - 1.5, 2.2, Math.PI, 0).stroke({ color: 0xf8fafc, width: 1.3 });
    // Lock body
    g.roundRect(center[0] - 2.8, center[1] - 1.2, 5.6, 4.4, 1).fill(bodyColor);
    g.circle(center[0], center[1] + 1, 0.9).fill(0x0f172a);
    return;
  }

  if (state.isCurtainClosed) {
    drawWallQuad(g, side, -0.28, 0.28, 14, 32, 0.045)
      .fill(0xfef3c7)
      .stroke({ color: 0x92400e, width: 1.1 });
    for (const pleat of [-0.14, 0, 0.14]) {
      drawWallLine(g, side, pleat, 14.5, pleat, 31.5, 0.048).stroke({
        color: 0xd6d3d1,
        width: 1,
      });
    }
    drawWallLine(g, side, -0.32, 32.5, 0.32, 32.5, 0.052).stroke({
      color: 0x78350f,
      width: 1.6,
    });
    return;
  }

  if (state.isWindowOpen) {
    // Darkened open lower sash aperture
    drawWallQuad(g, side, -0.24, 0.24, 14, 22, 0.04).fill({ color: 0x0f172a, alpha: 0.65 });
    // Raised sash bar
    drawWallLine(g, side, -0.26, 22.5, 0.26, 22.5, 0.046).stroke({
      color: 0xf8fafc,
      width: 1.5,
    });
    // Subtle cyan airflow wisps
    const w0 = wallPoint(side, -0.14, 0.052, 17);
    const w1 = wallPoint(side, 0.14, 0.052, 18.5);
    g.moveTo(w0[0], w0[1]).lineTo(w1[0], w1[1]).stroke({ color: 0x7dd3fc, width: 1.2, alpha: 0.8 });
    const w2 = wallPoint(side, -0.1, 0.052, 19.5);
    const w3 = wallPoint(side, 0.16, 0.052, 20.5);
    g.moveTo(w2[0], w2[1]).lineTo(w3[0], w3[1]).stroke({ color: 0x7dd3fc, width: 1.1, alpha: 0.65 });
  }
}

/**
 * Renders architectural windowStyle (4) & doorStyle (4) overlays on camera-facing exterior facades.
 * Baked once per chunk (zero per-frame allocations) and hidden cleanly during wall cutaway.
 */
export function createEdgeStyleOverlay(
  edgeKind: EdgeKind,
  side: 'north' | 'west',
  building: BuildingFootprint,
  tx: number,
  ty: number,
): Graphics | null {
  const isWindow = edgeKind === 'window';
  const isDoor =
    edgeKind === 'door_closed' || edgeKind === 'door_locked' || edgeKind === 'door_open';
  if (!isWindow && !isDoor) {
    return null;
  }

  const g = new Graphics();
  const pos = tileToWorld(tx, ty);
  g.position.set(pos.x, pos.y);
  g.zIndex = (tx + ty) * 10 - 1.6;

  const isCommercial = !isResidentialBuildingKind(building.kind);
  const roofColor = building.style?.roofColor ?? 0x7c2d12;

  if (isWindow) {
    const windowStyle = building.style?.windowStyle ?? (isCommercial ? 'panoramic' : 'classic');

    if (windowStyle === 'classic') {
      drawWallQuad(g, side, -0.28, 0.28, 14, 32, 0.025)
        .fill({ color: 0x7dd3fc, alpha: 0.55 })
        .stroke({ color: 0xf8fafc, width: 1.5 });
      drawWallLine(g, side, 0, 14, 0, 32, 0.032).stroke({ color: 0xf1f5f9, width: 1.1 });
      drawWallLine(g, side, -0.28, 23, 0.28, 23, 0.032).stroke({ color: 0xf1f5f9, width: 1.1 });
      // Protruding sill
      drawWallQuad(g, side, -0.32, 0.32, 12.6, 14.3, 0.06).fill(0xe2e8f0);
    } else if (windowStyle === 'arched') {
      // Lower rectangular pane + 5-segment arched top
      const pts: number[] = [];
      pts.push(...wallPoint(side, -0.26, 0.025, 14));
      pts.push(...wallPoint(side, 0.26, 0.025, 14));
      pts.push(...wallPoint(side, 0.26, 0.025, 25));
      pts.push(...wallPoint(side, 0.2, 0.025, 29.5));
      pts.push(...wallPoint(side, 0.1, 0.025, 32.3));
      pts.push(...wallPoint(side, 0, 0.025, 33.4));
      pts.push(...wallPoint(side, -0.1, 0.025, 32.3));
      pts.push(...wallPoint(side, -0.2, 0.025, 29.5));
      pts.push(...wallPoint(side, -0.26, 0.025, 25));
      g.poly(pts)
        .fill({ color: 0x93c5fd, alpha: 0.55 })
        .stroke({ color: 0xf8fafc, width: 1.5 });
      drawWallLine(g, side, 0, 14, 0, 33.2, 0.032).stroke({ color: 0xf8fafc, width: 1 });
      drawWallLine(g, side, -0.26, 25, 0.26, 25, 0.032).stroke({ color: 0xf8fafc, width: 1 });
      drawWallLine(g, side, 0, 25, -0.17, 30.5, 0.032).stroke({ color: 0xf8fafc, width: 0.8 });
      drawWallLine(g, side, 0, 25, 0.17, 30.5, 0.032).stroke({ color: 0xf8fafc, width: 0.8 });
      drawWallQuad(g, side, -0.3, 0.3, 12.6, 14.3, 0.06).fill(0xd6d3d1);
    } else if (windowStyle === 'panoramic') {
      drawWallQuad(g, side, -0.42, 0.42, 12, 34, 0.025)
        .fill({ color: 0x38bdf8, alpha: 0.48 })
        .stroke({ color: 0x1e293b, width: 1.7 });
      drawWallLine(g, side, -0.14, 12, -0.14, 34, 0.032).stroke({ color: 0x334155, width: 1.1 });
      drawWallLine(g, side, 0.14, 12, 0.14, 34, 0.032).stroke({ color: 0x334155, width: 1.1 });
      // Diagonal sky-reflection streaks
      drawWallLine(g, side, -0.34, 17, -0.18, 31, 0.035).stroke({
        color: 0xffffff,
        width: 1.6,
        alpha: 0.36,
      });
      drawWallLine(g, side, 0.04, 16, 0.2, 30, 0.035).stroke({
        color: 0xffffff,
        width: 1.4,
        alpha: 0.32,
      });
    } else {
      // 'shuttered'
      const shutterColor = shadeHex(roofColor, 0.92);
      const louverColor = shadeHex(roofColor, 0.62);
      drawWallQuad(g, side, -0.22, 0.22, 14, 31, 0.025)
        .fill({ color: 0x7dd3fc, alpha: 0.54 })
        .stroke({ color: 0xf8fafc, width: 1.3 });
      drawWallLine(g, side, 0, 14, 0, 31, 0.03).stroke({ color: 0xf8fafc, width: 0.9 });
      drawWallLine(g, side, -0.22, 22.5, 0.22, 22.5, 0.03).stroke({ color: 0xf8fafc, width: 0.9 });
      // Left & right shutters
      drawWallQuad(g, side, -0.4, -0.24, 14, 31, 0.034)
        .fill(shutterColor)
        .stroke({ color: louverColor, width: 0.9 });
      drawWallQuad(g, side, 0.24, 0.4, 14, 31, 0.034)
        .fill(shutterColor)
        .stroke({ color: louverColor, width: 0.9 });
      for (const lz of [18, 22.5, 27]) {
        drawWallLine(g, side, -0.38, lz, -0.26, lz, 0.04).stroke({ color: louverColor, width: 0.8 });
        drawWallLine(g, side, 0.26, lz, 0.38, lz, 0.04).stroke({ color: louverColor, width: 0.8 });
      }
      drawWallQuad(g, side, -0.26, 0.26, 12.6, 14.2, 0.06).fill(0xe2e8f0);
    }

    return g;
  }

  // Door styles (visibility while open is controlled dynamically in IsometricRenderer)
  const doorStyle =
    building.style?.doorStyle ??
    (isCommercial
      ? building.kind === 'civic_hall' || building.kind === 'office_plaza'
        ? 'double'
        : 'glass'
      : 'wood');

  if (doorStyle === 'wood') {
    drawWallQuad(g, side, -0.24, 0.24, 0, 31, 0.03)
      .fill(0xb45309)
      .stroke({ color: 0x78350f, width: 1.5 });
    drawWallQuad(g, side, -0.16, 0.16, 4, 13, 0.035).fill(0x92400e);
    drawWallQuad(g, side, -0.16, 0.16, 17, 27, 0.035).fill(0x92400e);
    const knob = wallPoint(side, 0.14, 0.045, 14);
    g.circle(knob[0], knob[1], 1.5).fill(0xfacc15);
  } else if (doorStyle === 'painted') {
    const leafColor = shadeHex(roofColor, 0.88);
    drawWallQuad(g, side, -0.26, 0.26, 0, 32, 0.028).fill(0xf8fafc);
    drawWallQuad(g, side, -0.21, 0.21, 0.5, 26.5, 0.034)
      .fill(leafColor)
      .stroke({ color: shadeHex(leafColor, 0.65), width: 1 });
    // Transom window above
    drawWallQuad(g, side, -0.2, 0.2, 27.5, 31.2, 0.034)
      .fill({ color: 0xbae6fd, alpha: 0.72 })
      .stroke({ color: 0xf8fafc, width: 0.8 });
    const knob = wallPoint(side, 0.13, 0.045, 13.5);
    g.circle(knob[0], knob[1], 1.4).fill(0xfef08a);
  } else if (doorStyle === 'glass') {
    drawWallQuad(g, side, -0.26, 0.26, 0, 32, 0.03)
      .fill(0x1e293b)
      .stroke({ color: 0x0f172a, width: 1.3 });
    drawWallQuad(g, side, -0.2, 0.2, 4, 29, 0.035).fill({ color: 0x7dd3fc, alpha: 0.62 });
    drawWallLine(g, side, -0.14, 8, 0.12, 26, 0.04).stroke({
      color: 0xffffff,
      width: 1.4,
      alpha: 0.4,
    });
    drawWallLine(g, side, -0.18, 14, 0.18, 14, 0.042).stroke({ color: 0xe2e8f0, width: 1.8 });
  } else {
    // 'double'
    drawWallQuad(g, side, -0.36, 0.36, 0, 33, 0.03)
      .fill(0x334155)
      .stroke({ color: 0xf8fafc, width: 1.3 });
    drawWallQuad(g, side, -0.3, -0.04, 15, 29, 0.035).fill({ color: 0x7dd3fc, alpha: 0.58 });
    drawWallQuad(g, side, 0.04, 0.3, 15, 29, 0.035).fill({ color: 0x7dd3fc, alpha: 0.58 });
    drawWallLine(g, side, 0, 0, 0, 33, 0.038).stroke({ color: 0x0f172a, width: 1.3 });
    drawWallLine(g, side, -0.06, 12, -0.06, 17, 0.042).stroke({ color: 0xfacc15, width: 1.4 });
    drawWallLine(g, side, 0.06, 12, 0.06, 17, 0.042).stroke({ color: 0xfacc15, width: 1.4 });
    // Decorative lintel/pediment bar
    drawWallQuad(g, side, -0.4, 0.4, 33, 36, 0.05).fill(0xe2e8f0);
  }

  return g;
}

/**
 * Renders ground-level building details: front entry steps/stoop, doormat,
 * SE corner downspout pipe, and SW corner utility meter box.
 */
export function createBuildingGroundDetails(building: BuildingFootprint): Graphics {
  const g = new Graphics();
  g.zIndex = (building.doorTile.tx + building.doorTile.ty) * 10 - 2.5;

  const isCommercial = !isResidentialBuildingKind(building.kind);
  const doorPos = tileToWorld(building.doorTile.tx, building.doorTile.ty);
  const halfW = isCommercial || building.exterior?.hasPorch ? 0.42 : 0.32;

  // 2-tier concrete/stone stoop
  drawIsoPrism(
    g,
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
  );
  drawIsoPrism(
    g,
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
  );

  // Welcome doormat on top step
  const dm0 = isoLocal(doorPos.x, doorPos.y, -0.18, -0.45, 3.8);
  const dm1 = isoLocal(doorPos.x, doorPos.y, 0.18, -0.45, 3.8);
  const dm2 = isoLocal(doorPos.x, doorPos.y, 0.18, -0.27, 3.8);
  const dm3 = isoLocal(doorPos.x, doorPos.y, -0.18, -0.27, 3.8);
  g.poly([...dm0, ...dm1, ...dm2, ...dm3]).fill(isCommercial ? 0x1e293b : 0x78350f);

  // SE front corner downspout pipe
  const sePos = tileToWorld(building.maxTx + 1, building.maxTy + 1);
  const seBot = isoLocal(sePos.x, sePos.y, -0.48, -0.48, 0);
  const seTop = isoLocal(sePos.x, sePos.y, -0.48, -0.48, 44);
  g.moveTo(seBot[0], seBot[1])
    .lineTo(seTop[0], seTop[1])
    .stroke({ color: 0x475569, width: 1.9 });

  // SW front corner utility meter box
  const swPos = tileToWorld(building.minTx, building.maxTy + 1);
  const m0 = isoLocal(swPos.x, swPos.y, -0.44, -0.46, 10);
  const m1 = isoLocal(swPos.x, swPos.y, -0.26, -0.46, 10);
  const m2 = isoLocal(swPos.x, swPos.y, -0.26, -0.46, 18);
  const m3 = isoLocal(swPos.x, swPos.y, -0.44, -0.46, 18);
  g.poly([...m0, ...m1, ...m2, ...m3])
    .fill(0x64748b)
    .stroke({ color: 0x334155, width: 0.9 });
  const dial = isoLocal(swPos.x, swPos.y, -0.35, -0.45, 14.5);
  g.circle(dial[0], dial[1], 1.6).fill(0xe2e8f0);

  return g;
}

/**
 * Bakes static ground contact occlusion + directional SE drop shadows for all buildings
 * in a chunk into ONE Graphics object (zero per-frame allocations).
 * Respects L/U/T interior room silhouettes when `chunkRooms` is present.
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

    for (let ty = building.minTy; ty <= building.maxTy; ty += 1) {
      for (let tx = building.minTx; tx <= building.maxTx; tx += 1) {
        if (!isOccupied(tx, ty)) {
          continue;
        }
        const pos = tileToWorld(tx, ty);
        const eastOpen = !isOccupied(tx + 1, ty);
        const southOpen = !isOccupied(tx, ty + 1);

        if (eastOpen) {
          const d0 = isoLocal(pos.x, pos.y, 0.5, -0.42, 0);
          const d1 = isoLocal(pos.x, pos.y, 0.9, -0.42, 0);
          const d2 = isoLocal(pos.x, pos.y, 0.9, 0.56, 0);
          const d3 = isoLocal(pos.x, pos.y, 0.5, 0.56, 0);
          g.poly([...d0, ...d1, ...d2, ...d3]).fill({ color: 0x020617, alpha: 0.13 });

          const c0 = isoLocal(pos.x, pos.y, 0.5, -0.5, 0);
          const c1 = isoLocal(pos.x, pos.y, 0.62, -0.5, 0);
          const c2 = isoLocal(pos.x, pos.y, 0.62, 0.52, 0);
          const c3 = isoLocal(pos.x, pos.y, 0.5, 0.52, 0);
          g.poly([...c0, ...c1, ...c2, ...c3]).fill({ color: 0x020617, alpha: 0.22 });
        }

        if (southOpen) {
          const d0 = isoLocal(pos.x, pos.y, -0.42, 0.5, 0);
          const d1 = isoLocal(pos.x, pos.y, 0.56, 0.5, 0);
          const d2 = isoLocal(pos.x, pos.y, 0.56, 0.86, 0);
          const d3 = isoLocal(pos.x, pos.y, -0.42, 0.86, 0);
          g.poly([...d0, ...d1, ...d2, ...d3]).fill({ color: 0x020617, alpha: 0.13 });

          const c0 = isoLocal(pos.x, pos.y, -0.5, 0.5, 0);
          const c1 = isoLocal(pos.x, pos.y, 0.52, 0.5, 0);
          const c2 = isoLocal(pos.x, pos.y, 0.52, 0.62, 0);
          const c3 = isoLocal(pos.x, pos.y, -0.5, 0.62, 0);
          g.poly([...c0, ...c1, ...c2, ...c3]).fill({ color: 0x020617, alpha: 0.22 });
        }

        if (eastOpen && southOpen) {
          const k0 = isoLocal(pos.x, pos.y, 0.5, 0.5, 0);
          const k1 = isoLocal(pos.x, pos.y, 0.84, 0.5, 0);
          const k2 = isoLocal(pos.x, pos.y, 0.84, 0.82, 0);
          const k3 = isoLocal(pos.x, pos.y, 0.5, 0.82, 0);
          g.poly([...k0, ...k1, ...k2, ...k3]).fill({ color: 0x020617, alpha: 0.11 });
        }
      }
    }
  }

  return g;
}

function drawAcUnit(g: Graphics, cx: number, cy: number): void {
  drawIsoPrism(g, cx, cy, -0.24, -0.24, 0.24, 0.24, 44, 52, 0xcbd5e1, 0x94a3b8, 0x64748b);
  const topCenter = isoLocal(cx, cy, 0, 0, 52.3);
  g.ellipse(topCenter[0], topCenter[1], 6, 3).fill(0x334155);
  g.ellipse(topCenter[0], topCenter[1], 4.2, 2.1).stroke({ color: 0x94a3b8, width: 0.8 });
}

function drawSkylight(g: Graphics, cx: number, cy: number): void {
  drawIsoPrism(g, cx, cy, -0.3, -0.24, 0.3, 0.24, 44, 47.5, 0x7dd3fc, 0xe2e8f0, 0x94a3b8);
  const p0 = isoLocal(cx, cy, 0, -0.24, 47.7);
  const p1 = isoLocal(cx, cy, 0, 0.24, 47.7);
  g.moveTo(p0[0], p0[1]).lineTo(p1[0], p1[1]).stroke({ color: 0xf8fafc, width: 1 });
}

function drawChimney(g: Graphics, cx: number, cy: number): void {
  drawIsoPrism(g, cx, cy, -0.18, -0.18, 0.18, 0.18, 44, 59, 0x78716c, 0x9a3412, 0x7c2d12);
  const flue0 = isoLocal(cx, cy, -0.1, -0.1, 59.2);
  const flue1 = isoLocal(cx, cy, 0.1, -0.1, 59.2);
  const flue2 = isoLocal(cx, cy, 0.1, 0.1, 59.2);
  const flue3 = isoLocal(cx, cy, -0.1, 0.1, 59.2);
  g.poly([...flue0, ...flue1, ...flue2, ...flue3]).fill(0x1c1917);
}

function drawRoofVent(g: Graphics, cx: number, cy: number): void {
  const base = isoLocal(cx, cy, 0.18, -0.12, 44);
  g.rect(base[0] - 2.2, base[1] - 7, 4.4, 7).fill(0x64748b);
  g.ellipse(base[0], base[1] - 7, 3.6, 1.8).fill(0x94a3b8);
}

function drawSolarPanel(g: Graphics, cx: number, cy: number): void {
  drawIsoPrism(g, cx, cy, -0.34, -0.24, 0.34, 0.24, 44, 46.5, 0x1d4ed8, 0x1e3a8a, 0x0f172a);
  for (const u of [-0.12, 0.12]) {
    const a = isoLocal(cx, cy, u, -0.24, 46.8);
    const b = isoLocal(cx, cy, u, 0.24, 46.8);
    g.moveTo(a[0], a[1]).lineTo(b[0], b[1]).stroke({ color: 0x93c5fd, width: 0.7, alpha: 0.7 });
  }
}

/**
 * Adds awnings, framed fascia signboards, rooftop AC/vents/skylights/chimneys/cupola,
 * and gas station forecourt canopies directly into `roofContainer` (auto-fades on cutaway).
 */
export function decorateBuildingRoof(
  roofContainer: Container,
  building: BuildingFootprint,
  cityId: CityId,
  chunkRooms: Record<string, RoomKind>,
): void {
  const theme = BUILDING_ARCHETYPE_THEME[building.kind];
  const g = new Graphics();
  const isResidential = isResidentialBuildingKind(building.kind);
  const features = building.exterior?.rooftopFeatures ?? [];

  // 1. Striped commercial awnings along south facade
  const awningA = building.exterior?.awningColor ?? theme.awningColorA;
  const awningB = building.exterior?.awningStripeColor ?? theme.awningColorB ?? 0xf8fafc;
  if (awningA !== undefined && building.kind !== 'gas_station') {
    const span = building.maxTx - building.minTx + 1;
    const stripeCount = Math.max(6, span * 2);
    const startX = building.minTx - 0.45;
    const endX = building.maxTx + 0.45;
    const step = (endX - startX) / stripeCount;
    const frontY = building.maxTy + 1;

    for (let i = 0; i < stripeCount; i += 1) {
      const a0 = startX + i * step;
      const a1 = a0 + step;
      const basePos = tileToWorld(0, frontY);
      const p0 = isoLocal(basePos.x, basePos.y, a0, -0.5, 35);
      const p1 = isoLocal(basePos.x, basePos.y, a1, -0.5, 35);
      const p2 = isoLocal(basePos.x, basePos.y, a1, -0.04, 27);
      const p3 = isoLocal(basePos.x, basePos.y, a0, -0.04, 27);
      const stripeColor = i % 2 === 0 ? awningA : awningB;
      g.poly([...p0, ...p1, ...p2, ...p3]).fill(stripeColor);

      // Front valance
      const v0 = p3;
      const v1 = p2;
      const v2 = isoLocal(basePos.x, basePos.y, a1, -0.04, 23.5);
      const v3 = isoLocal(basePos.x, basePos.y, a0, -0.04, 23.5);
      g.poly([...v0, ...v1, ...v2, ...v3]).fill(shadeHex(stripeColor, 0.85));
    }
  }

  // 2. Rooftop architectural details
  if (theme.roofType === 'flat_commercial') {
    // Subtle parapet trim along south & east eaves
    const sw = isoLocal(tileToWorld(building.minTx, building.maxTy).x, tileToWorld(building.minTx, building.maxTy).y, -0.48, 0.48, 46);
    const se = isoLocal(tileToWorld(building.maxTx, building.maxTy).x, tileToWorld(building.maxTx, building.maxTy).y, 0.48, 0.48, 46);
    const ne = isoLocal(tileToWorld(building.maxTx, building.minTy).x, tileToWorld(building.maxTx, building.minTy).y, 0.48, -0.48, 46);
    g.moveTo(sw[0], sw[1])
      .lineTo(se[0], se[1])
      .lineTo(ne[0], ne[1])
      .stroke({ color: 0xe2e8f0, width: 2.2, alpha: 0.7 });

    const backLeft = tileToWorld(building.minTx + 1, building.minTy + 1);
    const backRight = tileToWorld(Math.max(building.minTx + 1, building.maxTx - 1), building.minTy + 1);
    const centerTile = tileToWorld(
      Math.floor((building.minTx + building.maxTx) / 2),
      Math.floor((building.minTy + building.maxTy) / 2),
    );

    if (features.includes('ac_unit')) {
      drawAcUnit(g, backLeft.x, backLeft.y);
      if (features.filter((f) => f === 'ac_unit').length >= 2) {
        drawAcUnit(g, backRight.x, backRight.y);
      }
    }
    if (features.includes('skylight')) {
      drawSkylight(g, centerTile.x, centerTile.y);
    }
    if (features.includes('solar_panel')) {
      drawSolarPanel(g, centerTile.x, centerTile.y);
    }
    if (features.includes('chimney')) {
      drawChimney(g, backLeft.x, backLeft.y);
    }
    if (features.includes('vent')) {
      drawRoofVent(g, backRight.x, backRight.y);
    }
  } else if (theme.roofType === 'pitched_residential') {
    // Find an actual interior roof tile for chimney/vent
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
      const anchorPos = tileToWorld(anchorTx, anchorTy);
      const hasChimney =
        features.includes('chimney') ||
        cityId === 'serra_verde' ||
        (building.minTx * 7 + building.minTy * 13) % 2 === 0;
      if (hasChimney) {
        drawChimney(g, anchorPos.x, anchorPos.y);
      } else {
        drawRoofVent(g, anchorPos.x, anchorPos.y);
      }
    }
  } else if (theme.roofType === 'civic_dome') {
    const midTx = (building.minTx + building.maxTx) / 2;
    const midTy = (building.minTy + building.maxTy) / 2;
    const center = tileToWorld(midTx, midTy);
    // Decorative raised cupola / clock pediment
    drawIsoPrism(g, center.x, center.y, -0.55, -0.45, 0.55, 0.45, 44, 54, 0xf1f5f9, 0xcbd5e1, 0x94a3b8);
    drawIsoPrism(g, center.x, center.y, -0.35, -0.3, 0.35, 0.3, 54, 62, 0x1e3a8a, 0x1e40af, 0x172554);
    const finial = isoLocal(center.x, center.y, 0, 0, 62);
    g.moveTo(finial[0], finial[1])
      .lineTo(finial[0], finial[1] - 11)
      .stroke({ color: 0xe2e8f0, width: 1.6 });
    g.circle(finial[0], finial[1] - 12, 2.2).fill(0xfacc15);
    g.poly([finial[0] + 1, finial[1] - 11, finial[0] + 10, finial[1] - 8.5, finial[0] + 1, finial[1] - 6]).fill(0x2563eb);
  } else if (theme.roofType === 'gas_canopy' || building.exterior?.hasCanopy) {
    // Cantilevered forecourt canopy extending 1.5 tiles south over the pumps
    const basePos = tileToWorld(0, building.maxTy + 1);
    const leftX = building.minTx - 0.55;
    const rightX = building.maxTx + 0.55;

    // 2 steel support columns extending down to ground
    for (const colX of [building.minTx + 0.2, building.maxTx - 0.2]) {
      const cBot = isoLocal(basePos.x, basePos.y, colX, 0.85, 0);
      const cTop = isoLocal(basePos.x, basePos.y, colX, 0.85, 38);
      g.moveTo(cBot[0], cBot[1])
        .lineTo(cTop[0], cTop[1])
        .stroke({ color: 0x475569, width: 4.2 });
    }

    // Bright canopy top slab
    const t0 = isoLocal(basePos.x, basePos.y, leftX, -0.4, 44);
    const t1 = isoLocal(basePos.x, basePos.y, rightX, -0.4, 44);
    const t2 = isoLocal(basePos.x, basePos.y, rightX, 1.35, 44);
    const t3 = isoLocal(basePos.x, basePos.y, leftX, 1.35, 44);
    g.poly([...t0, ...t1, ...t2, ...t3]).fill(0xf8fafc);

    // Front dual-stripe fascia (red + yellow)
    const f0 = t3;
    const f1 = t2;
    const f2 = isoLocal(basePos.x, basePos.y, rightX, 1.35, 38);
    const f3 = isoLocal(basePos.x, basePos.y, leftX, 1.35, 38);
    g.poly([...f0, ...f1, ...f2, ...f3]).fill(0xdc2626);

    const s0 = isoLocal(basePos.x, basePos.y, leftX, 1.35, 40.5);
    const s1 = isoLocal(basePos.x, basePos.y, rightX, 1.35, 40.5);
    g.moveTo(s0[0], s0[1]).lineTo(s1[0], s1[1]).stroke({ color: 0xfacc15, width: 2.2 });

    // East fascia side
    const e0 = t1;
    const e1 = t2;
    const e2 = f2;
    const e3 = isoLocal(basePos.x, basePos.y, rightX, -0.4, 38);
    g.poly([...e0, ...e1, ...e2, ...e3]).fill(0x991b1b);
  }

  roofContainer.addChild(g);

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
    );
    const signY = frontCenter.y - 46;

    const textStyle = new TextStyle({
      fontFamily: 'system-ui, -apple-system, sans-serif',
      fontSize: 9.5,
      fontWeight: '800',
      fill: theme.signTextHex,
      letterSpacing: 0.4,
    });
    const textNode = new Text({ text: signLabel, style: textStyle });
    textNode.anchor.set(0.5, 0.5);

    const extraIconW = isClinic ? 13 : 0;
    const padX = 8;
    const boxW = Math.max(46, textNode.width + padX * 2 + extraIconW);
    const boxH = 17;
    const signBg = building.exterior?.signColor ?? theme.signBg;

    const signG = new Graphics();
    // Drop shadow + mounting brackets
    signG
      .roundRect(frontCenter.x - boxW / 2 + 1.5, signY - boxH / 2 + 2, boxW, boxH, 3.5)
      .fill({ color: 0x020617, alpha: 0.45 });
    signG
      .moveTo(frontCenter.x - boxW * 0.28, signY + boxH / 2)
      .lineTo(frontCenter.x - boxW * 0.28, signY + boxH / 2 + 4)
      .moveTo(frontCenter.x + boxW * 0.28, signY + boxH / 2)
      .lineTo(frontCenter.x + boxW * 0.28, signY + boxH / 2 + 4)
      .stroke({ color: 0x334155, width: 1.8 });

    // Plaque body & border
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
    roofContainer.addChild(signG);
    roofContainer.addChild(textNode);
  }
}
