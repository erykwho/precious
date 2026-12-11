import { Container, Graphics } from 'pixi.js';
import {
  COMMERCIAL_PARKING_LOTS,
  FIXED_ROAD_SPLINES,
  RoadSplinePoint,
  WORLD_SIZE_TILES,
  getCityContainingTile,
  getFixedWorld,
  sampleRoadSpline,
} from '@precious/core';
import { DEFAULT_PROJECTION, tileToWorld } from './isoMath';

export interface RoadSegmentBounds {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

export interface SmoothRoadSegment {
  id: string;
  roadId: string;
  roadClass: 'highway' | 'urban';
  underlay: Graphics;
  surface: Graphics;
  bounds: RoadSegmentBounds;
}

export interface SmoothRoadNetwork {
  container: Container;
  segments: SmoothRoadSegment[];
  cullToBounds(viewBounds: RoadSegmentBounds): number;
}

interface SampledRoad {
  id: string;
  roadClass: 'highway' | 'urban';
  halfWidth: number;
  points: RoadSplinePoint[];
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

const TARGET_SAMPLE_SPACING_TILES = 1.25;
const MAX_SEGMENT_LENGTH_TILES = 32;

let cachedSampledRoads: SampledRoad[] | null = null;
let cachedCorridorMask: Uint8Array | null = null;
let cachedParkingMask: Uint8Array | null = null;

/**
 * Resamples a polyline by arc length to approximately `targetSpacingTiles` per step,
 * always preserving the exact start and end points.
 */
export function resamplePolylineArcLength(
  points: ReadonlyArray<RoadSplinePoint>,
  targetSpacingTiles = TARGET_SAMPLE_SPACING_TILES,
): RoadSplinePoint[] {
  if (points.length < 2) {
    return points.map((p) => ({ x: p.x, y: p.y }));
  }

  const spacing = Math.max(0.4, targetSpacingTiles);
  const out: RoadSplinePoint[] = [{ x: points[0]!.x, y: points[0]!.y }];
  let carry = 0;

  for (let i = 1; i < points.length; i += 1) {
    const p0 = points[i - 1]!;
    const p1 = points[i]!;
    const dx = p1.x - p0.x;
    const dy = p1.y - p0.y;
    const segLen = Math.hypot(dx, dy);
    if (segLen < 1e-6) {
      continue;
    }

    let distAlong = spacing - carry;
    while (distAlong <= segLen) {
      const t = distAlong / segLen;
      out.push({ x: p0.x + dx * t, y: p0.y + dy * t });
      distAlong += spacing;
    }
    carry = segLen - (distAlong - spacing);
  }

  const last = points[points.length - 1]!;
  const tail = out[out.length - 1]!;
  if (Math.hypot(last.x - tail.x, last.y - tail.y) > 0.05) {
    out.push({ x: last.x, y: last.y });
  } else {
    tail.x = last.x;
    tail.y = last.y;
  }

  return out;
}

/**
 * Splits a sampled road polyline into contiguous ~`maxSegmentLengthTiles` chunks,
 * overlapping by 1 shared endpoint so adjacent ribbon polygons meet seamlessly.
 */
export function splitRoadPointsIntoSegments(
  points: ReadonlyArray<RoadSplinePoint>,
  maxSegmentLengthTiles = MAX_SEGMENT_LENGTH_TILES,
): RoadSplinePoint[][] {
  if (points.length < 2) {
    return [];
  }
  const maxLen = Math.max(4, maxSegmentLengthTiles);
  const segments: RoadSplinePoint[][] = [];
  let current: RoadSplinePoint[] = [points[0]!];
  let accum = 0;

  for (let i = 1; i < points.length; i += 1) {
    const prev = points[i - 1]!;
    const curr = points[i]!;
    const step = Math.hypot(curr.x - prev.x, curr.y - prev.y);
    current.push(curr);
    accum += step;

    if (accum >= maxLen && i < points.length - 1) {
      segments.push(current);
      current = [curr];
      accum = 0;
    }
  }

  if (current.length >= 2) {
    segments.push(current);
  }
  return segments;
}

/**
 * Computes conservative `groundPlaneInner` (DEFAULT_PROJECTION) world bounds for a road segment
 * padded by `padTiles` in tile space for accurate frustum culling.
 */
export function computeRoadSegmentGroundBounds(
  points: ReadonlyArray<RoadSplinePoint>,
  padTiles: number,
): RoadSegmentBounds {
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;

  for (let i = 0; i < points.length; i += 1) {
    const pt = points[i]!;
    const w = tileToWorld(pt.x, pt.y, 0, DEFAULT_PROJECTION);
    if (w.x < minX) minX = w.x;
    if (w.x > maxX) maxX = w.x;
    if (w.y < minY) minY = w.y;
    if (w.y > maxY) maxY = w.y;
  }

  const padX = Math.max(0, padTiles) * 34;
  const padY = Math.max(0, padTiles) * 18;
  return {
    minX: minX - padX,
    maxX: maxX + padX,
    minY: minY - padY,
    maxY: maxY + padY,
  };
}

export function roadSegmentIntersectsBounds(
  seg: RoadSegmentBounds,
  view: RoadSegmentBounds,
): boolean {
  return (
    seg.maxX >= view.minX &&
    seg.minX <= view.maxX &&
    seg.maxY >= view.minY &&
    seg.minY <= view.maxY
  );
}

function getSampledRoads(): SampledRoad[] {
  if (cachedSampledRoads) {
    return cachedSampledRoads;
  }
  cachedSampledRoads = FIXED_ROAD_SPLINES.map((spec) => {
    // Compute max chord length so oversampling before arc-length resampling stays smooth even on long highways
    let maxChord = 8;
    for (let i = 1; i < spec.points.length; i += 1) {
      const a = spec.points[i - 1]!;
      const b = spec.points[i]!;
      const d = Math.hypot(b.x - a.x, b.y - a.y);
      if (d > maxChord) maxChord = d;
    }
    const rawSteps = Math.max(10, Math.min(96, Math.ceil(maxChord / 0.85)));
    const rawSampled = sampleRoadSpline(spec.points, rawSteps).map((p) => ({
      // Match paintCurvedRoad center offset (dx - 0.5, dy - 0.5)
      x: p.x + 0.5,
      y: p.y + 0.5,
    }));
    const points = resamplePolylineArcLength(rawSampled, TARGET_SAMPLE_SPACING_TILES);

    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const pt of points) {
      if (pt.x < minX) minX = pt.x;
      if (pt.x > maxX) maxX = pt.x;
      if (pt.y < minY) minY = pt.y;
      if (pt.y > maxY) maxY = pt.y;
    }

    return {
      id: spec.id,
      roadClass: spec.roadClass,
      halfWidth: spec.halfWidth,
      points,
      minX,
      maxX,
      minY,
      maxY,
    };
  });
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
      for (const pt of road.points) {
        const cx = Math.round(pt.x);
        const cy = Math.round(pt.y);
        const inCity = road.roadClass === 'urban' || getCityContainingTile(cx, cy) !== null;
        const r = inCity ? road.halfWidth + 3.8 : road.halfWidth + 2.2;
        const rInt = Math.ceil(r);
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
 * Deterministic multi-harmonic organic edge distortion in tile units so sidewalk and shoulder
 * edges have natural variety instead of rigid straight or overly uniform geometric lines.
 */
export function computeOrganicEdgeJitter(
  x: number,
  y: number,
  side: 1 | -1,
  amplitude: number,
): number {
  if (amplitude <= 0) {
    return 0;
  }
  const phase = side > 0 ? 0.0 : 2.17;
  const wave =
    Math.sin(x * 0.42 + y * 0.31 + phase) * 0.52 +
    Math.cos(x * 0.89 - y * 0.67 + phase * 1.3) * 0.3 +
    Math.sin((x + y) * 1.45 - phase * 0.7) * 0.18;
  return wave * amplitude;
}

interface RibbonOptions {
  organicAmp?: number;
  clipContext?: {
    roadId: string;
    roads: ReadonlyArray<SampledRoad>;
    minHalfWidth: number;
  };
}

/**
 * Builds a closed polygon ribbon along a smooth polyline, projected into DEFAULT_PROJECTION
 * groundPlaneInner coordinates, with optional organic edge variation and acute-intersection clipping.
 */
function buildRibbonPolygon(
  points: ReadonlyArray<RoadSplinePoint>,
  halfWidthTiles: number,
  capStart: boolean,
  capEnd: boolean,
  options?: RibbonOptions,
): number[] {
  const n = points.length;
  if (n < 2) {
    return [];
  }

  const organicAmp = options?.organicAmp ?? 0;
  const clipCtx = options?.clipContext;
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

    let leftW = halfWidthTiles + computeOrganicEdgeJitter(curr.x, curr.y, 1, organicAmp);
    let rightW = halfWidthTiles + computeOrganicEdgeJitter(curr.x, curr.y, -1, organicAmp);

    if (clipCtx) {
      const lProbe = { x: curr.x + nx * leftW, y: curr.y + ny * leftW };
      if (isInsideOtherRoad(lProbe, clipCtx.roadId, clipCtx.roads)) {
        leftW = Math.min(leftW, clipCtx.minHalfWidth);
      }
      const rProbe = { x: curr.x - nx * rightW, y: curr.y - ny * rightW };
      if (isInsideOtherRoad(rProbe, clipCtx.roadId, clipCtx.roads)) {
        rightW = Math.min(rightW, clipCtx.minHalfWidth);
      }
    }

    const lWorld = tileToWorld(
      curr.x + nx * leftW,
      curr.y + ny * leftW,
      0,
      DEFAULT_PROJECTION,
    );
    const rWorld = tileToWorld(
      curr.x - nx * rightW,
      curr.y - ny * rightW,
      0,
      DEFAULT_PROJECTION,
    );

    leftPts.push(lWorld.x, lWorld.y);
    rightPts.push(rWorld.x, rWorld.y);
  }

  const poly: number[] = [];
  const capSteps = 8;

  if (capStart) {
    const s0 = points[0]!;
    const s1 = points[1]!;
    const sAngle = Math.atan2(s1.y - s0.y, s1.x - s0.x);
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
  }

  // Left side forward
  for (let i = 0; i < leftPts.length; i += 2) {
    poly.push(leftPts[i]!, leftPts[i + 1]!);
  }

  if (capEnd) {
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
  }

  // Right side backward
  for (let i = rightPts.length - 2; i >= 0; i -= 2) {
    poly.push(rightPts[i]!, rightPts[i + 1]!);
  }

  return poly;
}

/**
 * Checks whether a point on `roadId` falls inside an intersection with any other road spline,
 * accelerated with a per-road AABB pre-check so startup stays fast on large worlds.
 */
function isInsideOtherRoad(
  pt: RoadSplinePoint,
  ownRoadId: string,
  roads: ReadonlyArray<SampledRoad>,
): boolean {
  for (let rIdx = 0; rIdx < roads.length; rIdx += 1) {
    const other = roads[rIdx]!;
    if (other.id === ownRoadId) continue;
    const threshold = other.halfWidth + 0.9;
    if (
      pt.x < other.minX - threshold ||
      pt.x > other.maxX + threshold ||
      pt.y < other.minY - threshold ||
      pt.y > other.maxY + threshold
    ) {
      continue;
    }
    const thresholdSq = threshold * threshold;
    for (let i = 0; i < other.points.length; i += 1) {
      const op = other.points[i]!;
      const dx = pt.x - op.x;
      const dy = pt.y - op.y;
      if (dx * dx + dy * dy <= thresholdSq) {
        return true;
      }
    }
  }
  return false;
}

function isBridgeOrWaterPoint(
  pt: RoadSplinePoint,
  worldTiles: ReadonlyArray<string>,
): boolean {
  const tx = Math.floor(pt.x);
  const ty = Math.floor(pt.y);
  if (tx < 0 || tx >= WORLD_SIZE_TILES || ty < 0 || ty >= WORLD_SIZE_TILES) {
    return false;
  }
  const kind = worldTiles[ty * WORLD_SIZE_TILES + tx];
  return kind === 'bridge' || kind === 'water';
}

/**
 * Extracts contiguous sub-polylines matching `wantBridge` (true = bridge deck spans,
 * false = regular ground spans) so shoulders never spill into rivers and bridges get crisp decks.
 */
function extractSubRuns(
  points: ReadonlyArray<RoadSplinePoint>,
  worldTiles: ReadonlyArray<string>,
  wantBridge: boolean,
): RoadSplinePoint[][] {
  const runs: RoadSplinePoint[][] = [];
  let current: RoadSplinePoint[] = [];

  for (let i = 0; i < points.length; i += 1) {
    const pt = points[i]!;
    const onBridge = isBridgeOrWaterPoint(pt, worldTiles);
    if (onBridge === wantBridge) {
      if (current.length === 0 && i > 0) {
        current.push(points[i - 1]!);
      }
      current.push(pt);
    } else if (current.length >= 2) {
      runs.push(current);
      current = [];
    } else {
      current = [];
    }
  }
  if (current.length >= 2) {
    runs.push(current);
  }
  return runs;
}

/**
 * Builds the spatially-segmented, frustum-culled smooth road network inside `groundPlaneInner`.
 *
 * Uses two stacked sub-containers (`underlayLayer` for sidewalks/shoulders/curbs/bridge coping,
 * `surfaceLayer` for asphalt/bridge decks/shoulder lines/centerlines) so intersections never
 * suffer from one road's sidewalk drawing over another road's asphalt, while still culling
 * every ~32-tile segment individually against `getGroundViewBounds(240)`.
 */
export function buildSmoothRoadNetwork(): SmoothRoadNetwork {
  const container = new Container();
  const underlayLayer = new Container();
  const surfaceLayer = new Container();
  container.addChild(underlayLayer, surfaceLayer);

  const roads = getSampledRoads();
  const worldTiles = getFixedWorld().tiles;
  const segments: SmoothRoadSegment[] = [];

  for (const road of roads) {
    const segPolylines = splitRoadPointsIntoSegments(road.points, MAX_SEGMENT_LENGTH_TILES);
    const isHighway = road.roadClass === 'highway';
    const boundsPadTiles = isHighway ? road.halfWidth + 2.0 : road.halfWidth + 2.8;

    // Track cumulative distance across segments so dashed centerlines stay continuous
    let roadDistOffset = 0;

    for (let segIdx = 0; segIdx < segPolylines.length; segIdx += 1) {
      const segPts = segPolylines[segIdx]!;
      const isFirst = segIdx === 0;
      const isLast = segIdx === segPolylines.length - 1;
      const underlay = new Graphics();
      const surface = new Graphics();

      // Helper to render urban concrete sidewalks with organic outer edge & intersection wedge clipping
      const clipContext = {
        roadId: road.id,
        roads,
        minHalfWidth: road.halfWidth + 0.35,
      };
      const renderUrbanSidewalkRun = (
        run: ReadonlyArray<RoadSplinePoint>,
        capS: boolean,
        capE: boolean,
      ): void => {
        const shadowPoly = buildRibbonPolygon(run, road.halfWidth + 2.34, capS, capE, {
          organicAmp: 0.22,
          clipContext,
        });
        if (shadowPoly.length >= 6) {
          underlay.poly(shadowPoly).fill({ color: 0x0f172a, alpha: 0.16 });
        }
        const sidewalkPoly = buildRibbonPolygon(run, road.halfWidth + 2.2, capS, capE, {
          organicAmp: 0.2,
          clipContext,
        });
        if (sidewalkPoly.length >= 6) {
          underlay.poly(sidewalkPoly).fill({ color: 0x8d9cad, alpha: 1 });
        }
        const innerWalkPoly = buildRibbonPolygon(run, road.halfWidth + 2.04, capS, capE, {
          organicAmp: 0.14,
          clipContext,
        });
        if (innerWalkPoly.length >= 6) {
          underlay.poly(innerWalkPoly).fill({ color: 0x9aa8b8, alpha: 0.55 });
        }

        // Perpendicular concrete sidewalk expansion joints
        let hasExpansionJoints = false;
        let accumDist = 0;
        const jointSpacing = 1.65;
        const innerR = road.halfWidth + 0.55;
        const outerR = road.halfWidth + 2.02;
        const midR = (innerR + outerR) * 0.5;
        for (let i = 1; i < run.length; i += 1) {
          const p0 = run[i - 1]!;
          const p1 = run[i]!;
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
                isBridgeOrWaterPoint(midPt, worldTiles) ||
                isInsideOtherRoad(innerPt, road.id, roads) ||
                isInsideOtherRoad(midPt, road.id, roads)
              ) {
                continue;
              }
              const jitteredOuter =
                outerR + computeOrganicEdgeJitter(p1.x, p1.y, side, 0.14);
              const a = tileToWorld(innerPt.x, innerPt.y, 0, DEFAULT_PROJECTION);
              const b = tileToWorld(
                p1.x + nx * jitteredOuter * side,
                p1.y + ny * jitteredOuter * side,
                0,
                DEFAULT_PROJECTION,
              );
              underlay.moveTo(a.x, a.y).lineTo(b.x, b.y);
              hasExpansionJoints = true;
            }
          }
        }
        if (hasExpansionJoints) {
          underlay.stroke({ color: 0x475569, width: 1, alpha: 0.24 });
        }

        const curbPoly = buildRibbonPolygon(run, road.halfWidth + 0.5, capS, capE, {
          organicAmp: 0.04,
          clipContext,
        });
        if (curbPoly.length >= 6) {
          underlay.poly(curbPoly).fill({ color: 0xcbd5e1, alpha: 0.94 });
        }
        const gutterPoly = buildRibbonPolygon(run, road.halfWidth + 0.36, capS, capE);
        if (gutterPoly.length >= 6) {
          underlay.poly(gutterPoly).fill({ color: 0x1e293b, alpha: 0.72 });
        }
      };

      // --- UNDERLAY PASS: Sidewalks/curbs (urban & in-city highway spans) OR organic gravel shoulders + bridge coping (rural highway) ---
      if (isHighway) {
        const landRuns = extractSubRuns(segPts, worldTiles, false);
        const bridgeRuns = extractSubRuns(segPts, worldTiles, true);

        for (const run of landRuns) {
          // Split highway land runs into in-city (urban sidewalk) vs rural (organic gravel shoulder)
          let idx = 0;
          while (idx < run.length) {
            const firstPt = run[idx]!;
            const inCitySpan = getCityContainingTile(Math.round(firstPt.x), Math.round(firstPt.y)) !== null;
            const sub: RoadSplinePoint[] = [];
            if (idx > 0) {
              sub.push(run[idx - 1]!);
            }
            while (
              idx < run.length &&
              (getCityContainingTile(Math.round(run[idx]!.x), Math.round(run[idx]!.y)) !== null) === inCitySpan
            ) {
              sub.push(run[idx]!);
              idx += 1;
            }
            if (idx < run.length) {
              sub.push(run[idx]!);
            }
            if (sub.length < 2) {
              continue;
            }
            const capS = isFirst && sub[0] === segPts[0];
            const capE = isLast && sub[sub.length - 1] === segPts[segPts.length - 1];
            if (inCitySpan) {
              renderUrbanSidewalkRun(sub, capS, capE);
            } else {
              const embankShadow = buildRibbonPolygon(sub, road.halfWidth + 1.42, capS, capE, {
                organicAmp: 0.3,
                clipContext,
              });
              if (embankShadow.length >= 6) {
                underlay.poly(embankShadow).fill({ color: 0x0f172a, alpha: 0.14 });
              }
              const gravelOuter = buildRibbonPolygon(sub, road.halfWidth + 1.2, capS, capE, {
                organicAmp: 0.28,
                clipContext,
              });
              if (gravelOuter.length >= 6) {
                underlay.poly(gravelOuter).fill({ color: 0x7c7465, alpha: 0.92 });
              }
              const gravelInner = buildRibbonPolygon(sub, road.halfWidth + 0.74, capS, capE, {
                organicAmp: 0.16,
                clipContext,
              });
              if (gravelInner.length >= 6) {
                underlay.poly(gravelInner).fill({ color: 0x6b6355, alpha: 0.85 });
              }
            }
          }
        }

        // Crisp concrete bridge deck coping where the highway crosses a river
        for (const run of bridgeRuns) {
          const deckShadow = buildRibbonPolygon(run, road.halfWidth + 0.72, false, false);
          if (deckShadow.length >= 6) {
            underlay.poly(deckShadow).fill({ color: 0x0f172a, alpha: 0.32 });
          }
          const deckCoping = buildRibbonPolygon(run, road.halfWidth + 0.56, false, false);
          if (deckCoping.length >= 6) {
            underlay.poly(deckCoping).fill({ color: 0x94a3b8, alpha: 1 });
          }
          const deckInnerRim = buildRibbonPolygon(run, road.halfWidth + 0.42, false, false);
          if (deckInnerRim.length >= 6) {
            underlay.poly(deckInnerRim).fill({ color: 0x475569, alpha: 0.9 });
          }
        }
      } else {
        renderUrbanSidewalkRun(segPts, isFirst, isLast);
      }

      // --- SURFACE PASS: Asphalt, bridge deck wearing course, shoulder lines, dashed centerlines ---
      const asphaltPoly = buildRibbonPolygon(segPts, road.halfWidth + 0.28, isFirst, isLast);
      if (asphaltPoly.length >= 6) {
        surface.poly(asphaltPoly).fill({ color: isHighway ? 0x26303f : 0x2a3444, alpha: 1 });
      }
      const innerAsphalt = buildRibbonPolygon(segPts, road.halfWidth - 0.15, isFirst, isLast);
      if (innerAsphalt.length >= 6) {
        surface.poly(innerAsphalt).fill({ color: isHighway ? 0x1f2836 : 0x242e3d, alpha: 0.65 });
      }

      // Subtle concrete-deck wearing surface & expansion seams on bridge spans
      const bridgeSpans = extractSubRuns(segPts, worldTiles, true);
      for (const run of bridgeSpans) {
        const deckWear = buildRibbonPolygon(run, road.halfWidth + 0.18, false, false);
        if (deckWear.length >= 6) {
          surface.poly(deckWear).fill({ color: 0x334155, alpha: 0.62 });
        }
        let hasDeckSeams = false;
        let seamDist = 0;
        for (let i = 1; i < run.length; i += 1) {
          const p0 = run[i - 1]!;
          const p1 = run[i]!;
          const segLen = Math.hypot(p1.x - p0.x, p1.y - p0.y);
          seamDist += segLen;
          if (seamDist >= 2.2) {
            seamDist -= 2.2;
            const nx = -(p1.y - p0.y) / (segLen || 1);
            const ny = (p1.x - p0.x) / (segLen || 1);
            const spanR = road.halfWidth + 0.24;
            const a = tileToWorld(p1.x - nx * spanR, p1.y - ny * spanR, 0, DEFAULT_PROJECTION);
            const b = tileToWorld(p1.x + nx * spanR, p1.y + ny * spanR, 0, DEFAULT_PROJECTION);
            surface.moveTo(a.x, a.y).lineTo(b.x, b.y);
            hasDeckSeams = true;
          }
        }
        if (hasDeckSeams) {
          surface.stroke({ color: 0x94a3b8, width: 1.1, alpha: 0.26 });
        }
      }

      // Outer white shoulder lines
      const edgeOffset = road.halfWidth + 0.08;
      for (const side of [-1, 1] as const) {
        let penDown = false;
        let hasLine = false;
        for (let i = 0; i < segPts.length; i += 1) {
          const prev = segPts[Math.max(0, i - 1)]!;
          const curr = segPts[i]!;
          const next = segPts[Math.min(segPts.length - 1, i + 1)]!;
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
            surface.moveTo(p.x, p.y);
            penDown = true;
          } else {
            surface.lineTo(p.x, p.y);
            hasLine = true;
          }
        }
        if (hasLine) {
          surface.stroke({
            color: 0xe2e8f0,
            width: isHighway ? 1.7 : 1.4,
            alpha: isHighway ? 0.48 : 0.22,
          });
        }
      }

      // Dashed yellow centerlines following exact spline tangents
      let dist = roadDistOffset;
      const dashLen = isHighway ? 1.45 : 1.15;
      const gapLen = isHighway ? 1.35 : 1.15;
      const period = dashLen + gapLen;
      let inDash = false;
      let hasCenterline = false;

      for (let i = 0; i < segPts.length; i += 1) {
        const curr = segPts[i]!;
        if (i > 0) {
          const prev = segPts[i - 1]!;
          dist += Math.hypot(curr.x - prev.x, curr.y - prev.y);
        }
        const insideIntersection = isInsideOtherRoad(curr, road.id, roads);
        const shouldDraw = !insideIntersection && dist % period < dashLen;
        const p = tileToWorld(curr.x, curr.y, 0, DEFAULT_PROJECTION);

        if (shouldDraw && !inDash) {
          surface.moveTo(p.x, p.y);
          inDash = true;
        } else if (shouldDraw && inDash) {
          surface.lineTo(p.x, p.y);
          hasCenterline = true;
        } else if (!shouldDraw && inDash) {
          inDash = false;
        }
      }
      if (hasCenterline) {
        surface.stroke({
          color: 0xfacc15,
          width: isHighway ? 2.4 : 2.2,
          alpha: isHighway ? 0.86 : 0.78,
        });
      }

      // Spline-aligned urban zebra crosswalks & stop lines strictly confined inside road asphalt
      // (never encroaching onto curbs or sidewalks and following the exact road curve tangent)
      const CROSSWALK_MIN_SPACING_TILES = 16;
      const CROSSWALK_PERIODIC_SPACING_TILES = 28;
      let segDist = roadDistOffset;
      let lastCrosswalkDist = -1000;
      for (let i = 1; i < segPts.length - 1; i += 1) {
        const prev = segPts[i - 1]!;
        const curr = segPts[i]!;
        const next = segPts[i + 1]!;
        segDist += Math.hypot(curr.x - prev.x, curr.y - prev.y);

        if (segDist - lastCrosswalkDist < CROSSWALK_MIN_SPACING_TILES) {
          continue;
        }
        if (
          getCityContainingTile(Math.round(curr.x), Math.round(curr.y)) === null ||
          isBridgeOrWaterPoint(curr, worldTiles) ||
          isInsideOtherRoad(curr, road.id, roads)
        ) {
          continue;
        }

        // Check if approaching/exiting a real intersection (2..3 samples ahead/behind)
        const aheadIdx = Math.min(segPts.length - 1, i + 2);
        const behindIdx = Math.max(0, i - 2);
        const nearInterAhead = isInsideOtherRoad(segPts[aheadIdx]!, road.id, roads);
        const nearInterBehind = isInsideOtherRoad(segPts[behindIdx]!, road.id, roads);
        const periodicHit =
          !nearInterAhead &&
          !nearInterBehind &&
          segDist - lastCrosswalkDist >= CROSSWALK_PERIODIC_SPACING_TILES &&
          Math.floor(segDist / CROSSWALK_PERIODIC_SPACING_TILES) !==
            Math.floor((segDist - Math.hypot(curr.x - prev.x, curr.y - prev.y)) / CROSSWALK_PERIODIC_SPACING_TILES);

        if (!nearInterAhead && !nearInterBehind && !periodicHit) {
          continue;
        }

        const tdx = next.x - prev.x;
        const tdy = next.y - prev.y;
        const tLen = Math.hypot(tdx, tdy);
        if (tLen < 1e-4) {
          continue;
        }
        const ux = tdx / tLen;
        const uy = tdy / tLen;
        const nx = -uy;
        const ny = ux;

        // Verify both asphalt edges stay clear of other intersecting roads
        const checkR = Math.max(0.5, road.halfWidth - 0.22);
        if (
          isInsideOtherRoad({ x: curr.x + nx * checkR, y: curr.y + ny * checkR }, road.id, roads) ||
          isInsideOtherRoad({ x: curr.x - nx * checkR, y: curr.y - ny * checkR }, road.id, roads)
        ) {
          continue;
        }

        const { stripes, stopLine } = computeCrosswalkStripeQuads(
          curr,
          { x: ux, y: uy },
          road.halfWidth,
          nearInterAhead ? -1 : nearInterBehind ? 1 : 0,
        );

        for (let s = 0; s < stripes.length; s += 1) {
          const quad = stripes[s]!;
          const p0 = tileToWorld(quad[0].x, quad[0].y, 0, DEFAULT_PROJECTION);
          const p1 = tileToWorld(quad[1].x, quad[1].y, 0, DEFAULT_PROJECTION);
          const p2 = tileToWorld(quad[2].x, quad[2].y, 0, DEFAULT_PROJECTION);
          const p3 = tileToWorld(quad[3].x, quad[3].y, 0, DEFAULT_PROJECTION);
          surface.poly([p0.x, p0.y, p1.x, p1.y, p2.x, p2.y, p3.x, p3.y]).fill({
            color: 0xf8fafc,
            alpha: 0.82,
          });
        }

        if (stopLine) {
          const p0 = tileToWorld(stopLine[0].x, stopLine[0].y, 0, DEFAULT_PROJECTION);
          const p1 = tileToWorld(stopLine[1].x, stopLine[1].y, 0, DEFAULT_PROJECTION);
          const p2 = tileToWorld(stopLine[2].x, stopLine[2].y, 0, DEFAULT_PROJECTION);
          const p3 = tileToWorld(stopLine[3].x, stopLine[3].y, 0, DEFAULT_PROJECTION);
          surface.poly([p0.x, p0.y, p1.x, p1.y, p2.x, p2.y, p3.x, p3.y]).fill({
            color: 0xf8fafc,
            alpha: 0.84,
          });
        }

        lastCrosswalkDist = segDist;
      }

      roadDistOffset = dist;

      underlayLayer.addChild(underlay);
      surfaceLayer.addChild(surface);

      segments.push({
        id: `${road.id}_seg_${segIdx}`,
        roadId: road.id,
        roadClass: road.roadClass,
        underlay,
        surface,
        bounds: computeRoadSegmentGroundBounds(segPts, boundsPadTiles),
      });
    }
  }

  return {
    container,
    segments,
    cullToBounds(viewBounds: RoadSegmentBounds): number {
      let visibleCount = 0;
      for (let i = 0; i < segments.length; i += 1) {
        const seg = segments[i]!;
        const vis = roadSegmentIntersectsBounds(seg.bounds, viewBounds);
        seg.underlay.visible = vis;
        seg.surface.visible = vis;
        if (vis) {
          visibleCount += 1;
        }
      }
      return visibleCount;
    },
  };
}

export type TileQuad = readonly [RoadSplinePoint, RoadSplinePoint, RoadSplinePoint, RoadSplinePoint];

export interface CrosswalkGeometry {
  stripes: TileQuad[];
  stopLine: TileQuad | null;
}

/**
 * Computes tile-space polygons for a zebra crosswalk (and optional right-lane stop line)
 * aligned to the road spline tangent and strictly confined within `[-halfWidth + 0.22, +halfWidth - 0.22]`
 * so stripes never encroach onto curbs or sidewalks.
 */
export function computeCrosswalkStripeQuads(
  center: RoadSplinePoint,
  tangent: RoadSplinePoint,
  halfWidth: number,
  stopLineDirection: -1 | 0 | 1 = 0,
): CrosswalkGeometry {
  const tLen = Math.hypot(tangent.x, tangent.y) || 1;
  const ux = tangent.x / tLen;
  const uy = tangent.y / tLen;
  const nx = -uy;
  const ny = ux;

  const usableHalfW = Math.max(0.5, halfWidth - 0.22);
  const stripeCount = 6;
  const halfLenAlong = 0.52;
  const slotWidth = (usableHalfW * 2) / stripeCount;
  const stripeHalfW = slotWidth * 0.28;

  const makeQuad = (alongMin: number, alongMax: number, latMin: number, latMax: number): TileQuad => [
    {
      x: center.x + ux * alongMin + nx * latMin,
      y: center.y + uy * alongMin + ny * latMin,
    },
    {
      x: center.x + ux * alongMax + nx * latMin,
      y: center.y + uy * alongMax + ny * latMin,
    },
    {
      x: center.x + ux * alongMax + nx * latMax,
      y: center.y + uy * alongMax + ny * latMax,
    },
    {
      x: center.x + ux * alongMin + nx * latMax,
      y: center.y + uy * alongMin + ny * latMax,
    },
  ];

  const stripes: TileQuad[] = [];
  for (let i = 0; i < stripeCount; i += 1) {
    const latCenter = -usableHalfW + slotWidth * (i + 0.5);
    stripes.push(makeQuad(-halfLenAlong, halfLenAlong, latCenter - stripeHalfW, latCenter + stripeHalfW));
  }

  let stopLine: TileQuad | null = null;
  if (stopLineDirection !== 0) {
    const alongCenter = stopLineDirection * (halfLenAlong + 0.45);
    const laneSign = stopLineDirection === -1 ? 1 : -1;
    const latA = laneSign * 0.14;
    const latB = laneSign * usableHalfW;
    stopLine = makeQuad(
      alongCenter - 0.1,
      alongCenter + 0.1,
      Math.min(latA, latB),
      Math.max(latA, latB),
    );
  }

  return { stripes, stopLine };
}

