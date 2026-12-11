import { Graphics } from 'pixi.js';
import {
  COMMERCIAL_PARKING_LOTS,
  FIXED_ROAD_SPLINES,
  RoadSplinePoint,
  WORLD_SIZE_TILES,
  sampleRoadSpline,
} from '@precious/core';
import { DEFAULT_PROJECTION, tileToWorld } from './isoMath';

interface SampledRoad {
  id: string;
  halfWidth: number;
  points: RoadSplinePoint[];
}

let cachedSampledRoads: SampledRoad[] | null = null;
let cachedCorridorMask: Uint8Array | null = null;
let cachedParkingMask: Uint8Array | null = null;

function getSampledRoads(): SampledRoad[] {
  if (cachedSampledRoads) {
    return cachedSampledRoads;
  }
  cachedSampledRoads = FIXED_ROAD_SPLINES.map((spec) => ({
    id: spec.id,
    halfWidth: spec.halfWidth,
    points: sampleRoadSpline(spec.points, 28).map((p) => ({
      // Match paintCurvedRoad center offset (dx - 0.5, dy - 0.5)
      x: p.x + 0.5,
      y: p.y + 0.5,
    })),
  }));
  return cachedSampledRoads;
}

function getParkingMask(): Uint8Array {
  if (cachedParkingMask) {
    return cachedParkingMask;
  }
  const mask = new Uint8Array(WORLD_SIZE_TILES * WORLD_SIZE_TILES);
  for (const lot of COMMERCIAL_PARKING_LOTS) {
    for (let ty = lot.minTy; ty <= lot.maxTy; ty += 1) {
      for (let tx = lot.minTx; tx <= lot.maxTx; tx += 1) {
        if (tx >= 0 && tx < WORLD_SIZE_TILES && ty >= 0 && ty < WORLD_SIZE_TILES) {
          mask[ty * WORLD_SIZE_TILES + tx] = 1;
        }
      }
    }
  }
  cachedParkingMask = mask;
  return mask;
}

/**
 * Returns true when a tile lies inside the smooth vector road/sidewalk corridor
 * (and NOT inside a commercial parking lot), so its underlying square tile can render
 * as grass and let the smooth Catmull-Rom ribbons form natural curved edges.
 */
export function isTileInSmoothRoadCorridor(tx: number, ty: number): boolean {
  if (tx < 0 || tx >= WORLD_SIZE_TILES || ty < 0 || ty >= WORLD_SIZE_TILES) {
    return false;
  }
  if (getParkingMask()[ty * WORLD_SIZE_TILES + tx] === 1) {
    return false;
  }
  if (!cachedCorridorMask) {
    const mask = new Uint8Array(WORLD_SIZE_TILES * WORLD_SIZE_TILES);
    const roads = getSampledRoads();
    for (const road of roads) {
      const r = road.halfWidth + 2.9;
      const rInt = Math.ceil(r);
      for (const pt of road.points) {
        const cx = Math.round(pt.x);
        const cy = Math.round(pt.y);
        for (let dy = -rInt; dy <= rInt; dy += 1) {
          for (let dx = -rInt; dx <= rInt; dx += 1) {
            const x = cx + dx;
            const y = cy + dy;
            if (x >= 0 && x < WORLD_SIZE_TILES && y >= 0 && y < WORLD_SIZE_TILES) {
              if (Math.hypot(x - pt.x, y - pt.y) <= r) {
                mask[y * WORLD_SIZE_TILES + x] = 1;
              }
            }
          }
        }
      }
    }
    cachedCorridorMask = mask;
  }
  return cachedCorridorMask[ty * WORLD_SIZE_TILES + tx] === 1;
}

/**
 * Builds a closed polygon ribbon of constant tile-space halfWidth along a smooth polyline,
 * projected into DEFAULT_PROJECTION groundPlaneInner coordinates.
 */
function buildRibbonPolygon(points: ReadonlyArray<RoadSplinePoint>, halfWidthTiles: number): number[] {
  const n = points.length;
  if (n < 2) {
    return [];
  }

  const leftPts: number[] = [];
  const rightPts: number[] = [];

  for (let i = 0; i < n; i += 1) {
    const prev = points[Math.max(0, i - 1)]!;
    const curr = points[i]!;
    const next = points[Math.min(n - 1, i + 1)]!;

    const tx = next.x - prev.x;
    const ty = next.y - prev.y;
    const len = Math.hypot(tx, ty) || 1;
    // Perpendicular unit normal in tile space
    const nx = -ty / len;
    const ny = tx / len;

    const lWorld = tileToWorld(
      curr.x + nx * halfWidthTiles,
      curr.y + ny * halfWidthTiles,
      0,
      DEFAULT_PROJECTION,
    );
    const rWorld = tileToWorld(
      curr.x - nx * halfWidthTiles,
      curr.y - ny * halfWidthTiles,
      0,
      DEFAULT_PROJECTION,
    );

    leftPts.push(lWorld.x, lWorld.y);
    rightPts.push(rWorld.x, rWorld.y);
  }

  // Build rounded endcaps at start & end so dead-end road tips curve smoothly too
  const poly: number[] = [];

  // Start cap (semicircle from right to left)
  const s0 = points[0]!;
  const s1 = points[1]!;
  const sAngle = Math.atan2(s1.y - s0.y, s1.x - s0.x);
  const capSteps = 8;
  for (let k = 1; k < capSteps; k += 1) {
    const a = sAngle - Math.PI / 2 - (k / capSteps) * Math.PI;
    const p = tileToWorld(
      s0.x + Math.cos(a) * halfWidthTiles,
      s0.y + Math.sin(a) * halfWidthTiles,
      0,
      DEFAULT_PROJECTION,
    );
    poly.push(p.x, p.y);
  }

  // Left side forward
  for (let i = 0; i < leftPts.length; i += 2) {
    poly.push(leftPts[i]!, leftPts[i + 1]!);
  }

  // End cap (semicircle from left to right)
  const e0 = points[n - 2]!;
  const e1 = points[n - 1]!;
  const eAngle = Math.atan2(e1.y - e0.y, e1.x - e0.x);
  for (let k = 1; k < capSteps; k += 1) {
    const a = eAngle + Math.PI / 2 - (k / capSteps) * Math.PI;
    const p = tileToWorld(
      e1.x + Math.cos(a) * halfWidthTiles,
      e1.y + Math.sin(a) * halfWidthTiles,
      0,
      DEFAULT_PROJECTION,
    );
    poly.push(p.x, p.y);
  }

  // Right side backward
  for (let i = rightPts.length - 2; i >= 0; i -= 2) {
    poly.push(rightPts[i]!, rightPts[i + 1]!);
  }

  return poly;
}

/**
 * Checks whether a point on `roadId` falls inside an intersection with any other road spline,
 * so dashed yellow centerlines cleanly stop before intersections.
 */
function isInsideOtherRoad(
  pt: RoadSplinePoint,
  ownRoadId: string,
  roads: ReadonlyArray<SampledRoad>,
): boolean {
  for (const other of roads) {
    if (other.id === ownRoadId) continue;
    const threshold = other.halfWidth + 0.9;
    // Stride by 3 for speed (sample spacing is ~0.5 tiles)
    for (let i = 0; i < other.points.length; i += 3) {
      const op = other.points[i]!;
      if (Math.hypot(pt.x - op.x, pt.y - op.y) <= threshold) {
        return true;
      }
    }
  }
  return false;
}

/**
 * Draws all 7 winding roads with smooth, continuous Catmull-Rom sidewalks, raised curbs,
 * asphalt ribbons, tire wear tracks, and curved dashed yellow centerlines inside groundPlaneInner.
 *
 * Automatically inherits 360° camera yaw and 18°–90° camera pitch via groundPlaneOuter/Rotate/Inner.
 */
export function buildSmoothRoadNetworkGraphics(): Graphics {
  const g = new Graphics();
  const roads = getSampledRoads();

  // Pass 1: Soft outer grass-to-sidewalk bevel shadow + smooth concrete sidewalk ribbons
  for (const road of roads) {
    const shadowPoly = buildRibbonPolygon(road.points, road.halfWidth + 2.3);
    if (shadowPoly.length >= 6) {
      g.poly(shadowPoly).fill({ color: 0x0f172a, alpha: 0.16 });
    }
  }
  for (const road of roads) {
    const sidewalkPoly = buildRibbonPolygon(road.points, road.halfWidth + 2.18);
    if (sidewalkPoly.length >= 6) {
      g.poly(sidewalkPoly).fill({ color: 0x8d9cad, alpha: 1 });
    }
  }
  for (const road of roads) {
    const innerWalkPoly = buildRibbonPolygon(road.points, road.halfWidth + 2.06);
    if (innerWalkPoly.length >= 6) {
      g.poly(innerWalkPoly).fill({ color: 0x9aa8b8, alpha: 0.55 });
    }
  }

  // Subtle perpendicular concrete sidewalk expansion joints along each curve (batched into 1 stroke)
  let hasExpansionJoints = false;
  for (const road of roads) {
    let accumDist = 0;
    const jointSpacing = 1.6;
    const innerR = road.halfWidth + 0.55;
    const outerR = road.halfWidth + 2.12;
    const midR = (innerR + outerR) * 0.5;
    for (let i = 1; i < road.points.length; i += 1) {
      const p0 = road.points[i - 1]!;
      const p1 = road.points[i]!;
      const segLen = Math.hypot(p1.x - p0.x, p1.y - p0.y);
      accumDist += segLen;
      if (accumDist >= jointSpacing) {
        accumDist -= jointSpacing;
        const nx = -(p1.y - p0.y) / (segLen || 1);
        const ny = (p1.x - p0.x) / (segLen || 1);
        for (const side of [-1, 1] as const) {
          const innerPt = { x: p1.x + nx * innerR * side, y: p1.y + ny * innerR * side };
          const midPt = { x: p1.x + nx * midR * side, y: p1.y + ny * midR * side };
          if (
            isInsideOtherRoad(innerPt, road.id, roads) ||
            isInsideOtherRoad(midPt, road.id, roads)
          ) {
            continue;
          }
          const a = tileToWorld(innerPt.x, innerPt.y, 0, DEFAULT_PROJECTION);
          const b = tileToWorld(
            p1.x + nx * outerR * side,
            p1.y + ny * outerR * side,
            0,
            DEFAULT_PROJECTION,
          );
          g.moveTo(a.x, a.y).lineTo(b.x, b.y);
          hasExpansionJoints = true;
        }
      }
    }
  }
  if (hasExpansionJoints) {
    g.stroke({ color: 0x475569, width: 1, alpha: 0.24 });
  }

  // Pass 2: Crisp continuous raised concrete curbs & dark gutter rims
  for (const road of roads) {
    const curbPoly = buildRibbonPolygon(road.points, road.halfWidth + 0.5);
    if (curbPoly.length >= 6) {
      g.poly(curbPoly).fill({ color: 0xcbd5e1, alpha: 0.94 });
    }
  }
  for (const road of roads) {
    const gutterPoly = buildRibbonPolygon(road.points, road.halfWidth + 0.36);
    if (gutterPoly.length >= 6) {
      g.poly(gutterPoly).fill({ color: 0x1e293b, alpha: 0.72 });
    }
  }

  // Pass 3: Smooth continuous dark asphalt road ribbons + subtle shoulder lines & tire wear
  for (const road of roads) {
    const asphaltPoly = buildRibbonPolygon(road.points, road.halfWidth + 0.28);
    if (asphaltPoly.length >= 6) {
      g.poly(asphaltPoly).fill({ color: 0x2a3444, alpha: 1 });
    }
  }
  for (const road of roads) {
    const innerAsphalt = buildRibbonPolygon(road.points, road.halfWidth - 0.15);
    if (innerAsphalt.length >= 6) {
      g.poly(innerAsphalt).fill({ color: 0x242e3d, alpha: 0.65 });
    }
  }

  // Subtle curved outer white shoulder lines along road edges (skipping intersections at offset shoulder points)
  for (const road of roads) {
    const edgeOffset = road.halfWidth + 0.08;
    for (const side of [-1, 1] as const) {
      let penDown = false;
      for (let i = 0; i < road.points.length; i += 1) {
        const prev = road.points[Math.max(0, i - 1)]!;
        const curr = road.points[i]!;
        const next = road.points[Math.min(road.points.length - 1, i + 1)]!;
        const tx = next.x - prev.x;
        const ty = next.y - prev.y;
        const len = Math.hypot(tx, ty) || 1;
        const nx = (-ty / len) * edgeOffset * side;
        const ny = (tx / len) * edgeOffset * side;
        const shoulderPt = { x: curr.x + nx, y: curr.y + ny };
        if (isInsideOtherRoad(shoulderPt, road.id, roads)) {
          penDown = false;
          continue;
        }
        const p = tileToWorld(shoulderPt.x, shoulderPt.y, 0, DEFAULT_PROJECTION);
        if (!penDown) {
          g.moveTo(p.x, p.y);
          penDown = true;
        } else {
          g.lineTo(p.x, p.y);
        }
      }
      g.stroke({ color: 0xe2e8f0, width: 1.4, alpha: 0.22 });
    }
  }

  // Pass 4: Smooth curved dashed yellow centerlines following exact spline tangents
  for (const road of roads) {
    let dist = 0;
    const dashLen = 1.15;
    const gapLen = 1.15;
    const period = dashLen + gapLen;
    let inDash = false;

    for (let i = 0; i < road.points.length; i += 1) {
      const curr = road.points[i]!;
      if (i > 0) {
        const prev = road.points[i - 1]!;
        dist += Math.hypot(curr.x - prev.x, curr.y - prev.y);
      }
      const insideIntersection = isInsideOtherRoad(curr, road.id, roads);
      const shouldDraw = !insideIntersection && dist % period < dashLen;
      const p = tileToWorld(curr.x, curr.y, 0, DEFAULT_PROJECTION);

      if (shouldDraw && !inDash) {
        g.moveTo(p.x, p.y);
        inDash = true;
      } else if (shouldDraw && inDash) {
        g.lineTo(p.x, p.y);
      } else if (!shouldDraw && inDash) {
        inDash = false;
      }
    }
    g.stroke({ color: 0xfacc15, width: 2.2, alpha: 0.78 });
  }

  return g;
}
