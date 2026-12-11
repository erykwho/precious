import { describe, expect, it } from 'vitest';
import {
  DEFAULT_PITCH,
  DEFAULT_PROJECTION,
  DEFAULT_YAW,
  HALF_TILE_H,
  HALF_TILE_W,
  MAX_PITCH,
  MIN_PITCH,
  TWO_FINGER_PITCH_DEADZONE_PX,
  TWO_FINGER_PITCH_SENSITIVITY,
  TWO_FINGER_TWIST_DEADZONE_RAD,
  clampPitch,
  computeTwoFingerDelta,
  computeWallAffineTransform,
  createCameraProjection,
  createTwoFingerMemory,
  isNormalFacingCamera,
  normalizeYaw,
  projectDeltaToMinimap,
  projectTileDelta,
  screenDeltaToTileDelta,
  screenVectorToTileDirection,
  shortestAngleDelta,
  tileDepth,
  tileToWorld,
  worldToTile,
  worldToTileFloat,
} from '../src/engine/isoMath';

describe('isoMath — Generalized Orthographic Camera Projection', () => {
  it('matches legacy 2:1 dimetric isometric formulas exactly at DEFAULT_YAW and DEFAULT_PITCH', () => {
    const freshDefault = createCameraProjection(DEFAULT_YAW, DEFAULT_PITCH);
    const sampleCoords: ReadonlyArray<[number, number, number]> = [
      [0, 0, 0],
      [6, 9, 0],
      [48, 23, 44],
      [95, 95, 12],
      [-5.5, 13.25, 28],
    ];

    for (const [tx, ty, z] of sampleCoords) {
      const legacyX = (tx - ty) * HALF_TILE_W;
      const legacyY = (tx + ty) * HALF_TILE_H - z;

      // Exact fast-path parity with DEFAULT_PROJECTION
      const pDefault = tileToWorld(tx, ty, z);
      expect(pDefault.x).toBe(legacyX);
      expect(pDefault.y).toBe(legacyY);

      // General trigonometric path parity
      const pFresh = tileToWorld(tx, ty, z, freshDefault);
      expect(pFresh.x).toBeCloseTo(legacyX, 9);
      expect(pFresh.y).toBeCloseTo(legacyY, 9);

      // Inverse parity
      const invDefault = worldToTileFloat(legacyX, (tx + ty) * HALF_TILE_H);
      expect(invDefault.x).toBeCloseTo(tx, 9);
      expect(invDefault.y).toBeCloseTo(ty, 9);

      const invFresh = worldToTileFloat(pFresh.x, tileToWorld(tx, ty, 0, freshDefault).y, freshDefault);
      expect(invFresh.x).toBeCloseTo(tx, 9);
      expect(invFresh.y).toBeCloseTo(ty, 9);
    }

    expect(DEFAULT_PROJECTION.zScale).toBeCloseTo(1, 10);
    expect(DEFAULT_PROJECTION.sinPitch).toBeCloseTo(0.5, 10);
    expect(DEFAULT_PROJECTION.deltaYaw).toBe(0);
  });

  it('round-trips worldToTileFloat(tileToWorld(tx, ty, 0, proj), proj) across full 360° yaw × pitch sweep', () => {
    const pitches = [
      MIN_PITCH,
      (25 * Math.PI) / 180,
      DEFAULT_PITCH,
      (45 * Math.PI) / 180,
      (65 * Math.PI) / 180,
      (82 * Math.PI) / 180,
      MAX_PITCH,
    ];
    const testPoints: ReadonlyArray<[number, number]> = [
      [0, 0],
      [6.5, 9.25],
      [48, 48],
      [95.75, 12.1],
      [-3.2, 77.8],
    ];

    for (const pitch of pitches) {
      for (let yawDeg = 0; yawDeg < 360; yawDeg += 15) {
        const proj = createCameraProjection((yawDeg * Math.PI) / 180, pitch);
        expect(Number.isFinite(proj.sinPitch)).toBe(true);
        expect(Number.isFinite(proj.cosPitch)).toBe(true);
        expect(Number.isFinite(proj.zScale)).toBe(true);

        for (const [tx, ty] of testPoints) {
          const w = tileToWorld(tx, ty, 0, proj);
          expect(Number.isFinite(w.x)).toBe(true);
          expect(Number.isFinite(w.y)).toBe(true);

          const back = worldToTileFloat(w.x, w.y, proj);
          expect(Number.isFinite(back.x)).toBe(true);
          expect(Number.isFinite(back.y)).toBe(true);
          expect(Math.abs(back.x - tx)).toBeLessThan(1e-6);
          expect(Math.abs(back.y - ty)).toBeLessThan(1e-6);
        }

        const intTile = worldToTile(tileToWorld(14, 27, 0, proj).x, tileToWorld(14, 27, 0, proj).y, proj);
        expect(intTile).toEqual({ tx: 14, ty: 27 });
      }
    }

    // Verify top-down pitch = 90° collapses zScale cleanly to 0
    const topDown = createCameraProjection(DEFAULT_YAW, MAX_PITCH);
    expect(topDown.zScale).toBe(0);
    expect(topDown.sinPitch).toBe(1);
    const groundPt = tileToWorld(10, 20, 0, topDown);
    const elevatedPt = tileToWorld(10, 20, 48, topDown);
    expect(elevatedPt.x).toBe(groundPt.x);
    expect(elevatedPt.y).toBe(groundPt.y);
  });

  it('maintains tileDepth ordering and wall-between-actors/cars invariant across all 360° yaws', () => {
    let northActorFailures = 0;
    let northSubTileFailures = 0;
    let northCarFailures = 0;
    let westActorFailures = 0;
    let westSubTileFailures = 0;
    let westCarFailures = 0;

    for (let yawDeg = 0; yawDeg < 360; yawDeg += 1) {
      const proj = createCameraProjection((yawDeg * Math.PI) / 180, DEFAULT_PITCH);

      // North edge at (10, 9.5) separates tile (10, 9) and tile (10, 10)
      if (Math.abs(proj.cosYaw) > 1e-3) {
        const zNorthWall = tileDepth(10, 9.5, proj, 6);
        const zNorthOverlay = zNorthWall + 0.02;

        // Tile-centered actors (±0.5 tile, bias = 6)
        const zActorA = tileDepth(10, 9, proj, 6);
        const zActorB = tileDepth(10, 10, proj, 6);
        if (!(zNorthWall > Math.min(zActorA, zActorB) && zNorthOverlay < Math.max(zActorA, zActorB))) {
          northActorFailures += 1;
        }

        // Sub-tile actors (±0.25 tile, bias = 6)
        const zSubA = tileDepth(10, 9.25, proj, 6);
        const zSubB = tileDepth(10, 9.75, proj, 6);
        if (!(zNorthWall > Math.min(zSubA, zSubB) && zNorthOverlay < Math.max(zSubA, zSubB))) {
          northSubTileFailures += 1;
        }

        // Tile-centered & sub-tile cars (bias = 6.05)
        const zCarA = tileDepth(10, 9, proj, 6.05);
        const zCarB = tileDepth(10, 10, proj, 6.05);
        const zSubCarA = tileDepth(10, 9.25, proj, 6.05);
        const zSubCarB = tileDepth(10, 9.75, proj, 6.05);
        if (
          !(zNorthWall > Math.min(zCarA, zCarB) && zNorthOverlay < Math.max(zCarA, zCarB)) ||
          !(zNorthWall > Math.min(zSubCarA, zSubCarB) && zNorthOverlay < Math.max(zSubCarA, zSubCarB))
        ) {
          northCarFailures += 1;
        }
      }

      // West edge at (9.5, 10) separates tile (9, 10) and tile (10, 10)
      if (Math.abs(proj.sinYaw) > 1e-3) {
        const zWestWall = tileDepth(9.5, 10, proj, 6);
        const zWestOverlay = zWestWall + 0.02;

        // Tile-centered actors (±0.5 tile, bias = 6)
        const zActorC = tileDepth(9, 10, proj, 6);
        const zActorD = tileDepth(10, 10, proj, 6);
        if (!(zWestWall > Math.min(zActorC, zActorD) && zWestOverlay < Math.max(zActorC, zActorD))) {
          westActorFailures += 1;
        }

        // Sub-tile actors (±0.25 tile, bias = 6)
        const zSubC = tileDepth(9.25, 10, proj, 6);
        const zSubD = tileDepth(9.75, 10, proj, 6);
        if (!(zWestWall > Math.min(zSubC, zSubD) && zWestOverlay < Math.max(zSubC, zSubD))) {
          westSubTileFailures += 1;
        }

        // Tile-centered & sub-tile cars (bias = 6.05)
        const zCarC = tileDepth(9, 10, proj, 6.05);
        const zCarD = tileDepth(10, 10, proj, 6.05);
        const zSubCarC = tileDepth(9.25, 10, proj, 6.05);
        const zSubCarD = tileDepth(9.75, 10, proj, 6.05);
        if (
          !(zWestWall > Math.min(zCarC, zCarD) && zWestOverlay < Math.max(zCarC, zCarD)) ||
          !(zWestWall > Math.min(zSubCarC, zSubCarD) && zWestOverlay < Math.max(zSubCarC, zSubCarD))
        ) {
          westCarFailures += 1;
        }
      }
    }

    expect(northActorFailures).toBe(0);
    expect(northSubTileFailures).toBe(0);
    expect(northCarFailures).toBe(0);
    expect(westActorFailures).toBe(0);
    expect(westSubTileFailures).toBe(0);
    expect(westCarFailures).toBe(0);

    // Deterministic tie-breaker separates adjacent tiles at exact cardinal yaw (0°)
    const cardinal = createCameraProjection(0, DEFAULT_PITCH);
    expect(tileDepth(10, 10, cardinal, 0)).not.toBe(tileDepth(11, 10, cardinal, 0));
  });

  it('selects exact camera-facing normals via isNormalFacingCamera in all 4 quadrants', () => {
    // 45° (looking from SE): South (0, +1) and East (+1, 0) face camera
    const q1 = createCameraProjection((45 * Math.PI) / 180);
    expect(isNormalFacingCamera(0, 1, q1)).toBe(true);
    expect(isNormalFacingCamera(1, 0, q1)).toBe(true);
    expect(isNormalFacingCamera(0, -1, q1)).toBe(false);
    expect(isNormalFacingCamera(-1, 0, q1)).toBe(false);

    // 135° (looking from NE): East (+1, 0) and North (0, -1) face camera
    const q2 = createCameraProjection((135 * Math.PI) / 180);
    expect(isNormalFacingCamera(1, 0, q2)).toBe(true);
    expect(isNormalFacingCamera(0, -1, q2)).toBe(true);
    expect(isNormalFacingCamera(0, 1, q2)).toBe(false);
    expect(isNormalFacingCamera(-1, 0, q2)).toBe(false);

    // 225° (looking from NW): North (0, -1) and West (-1, 0) face camera
    const q3 = createCameraProjection((225 * Math.PI) / 180);
    expect(isNormalFacingCamera(0, -1, q3)).toBe(true);
    expect(isNormalFacingCamera(-1, 0, q3)).toBe(true);
    expect(isNormalFacingCamera(0, 1, q3)).toBe(false);
    expect(isNormalFacingCamera(1, 0, q3)).toBe(false);

    // 315° (looking from SW): West (-1, 0) and South (0, +1) face camera
    const q4 = createCameraProjection((315 * Math.PI) / 180);
    expect(isNormalFacingCamera(-1, 0, q4)).toBe(true);
    expect(isNormalFacingCamera(0, 1, q4)).toBe(true);
    expect(isNormalFacingCamera(0, -1, q4)).toBe(false);
    expect(isNormalFacingCamera(1, 0, q4)).toBe(false);
  });

  it('proves 3-step GPU ground-plane affine hierarchy equals tileToWorld(tx, ty, 0, proj)', () => {
    const testCases: ReadonlyArray<[number, number]> = [
      [0, MIN_PITCH],
      [Math.PI / 4, DEFAULT_PITCH],
      [(112 * Math.PI) / 180, (42 * Math.PI) / 180],
      [(215 * Math.PI) / 180, (68 * Math.PI) / 180],
      [(330 * Math.PI) / 180, MAX_PITCH],
    ];

    for (const [yaw, pitch] of testCases) {
      const proj = createCameraProjection(yaw, pitch);
      const cosD = Math.cos(proj.deltaYaw);
      const sinD = Math.sin(proj.deltaYaw);

      for (const [tx, ty] of [
        [0, 0],
        [12, 34],
        [95, 7],
        [48.5, 61.25],
      ] as const) {
        // 1. Default isometric ground coordinates (inside groundPlaneInner)
        const x0 = (tx - ty) * HALF_TILE_W;
        const y0 = (tx + ty) * HALF_TILE_H;
        // 2. groundPlaneInner: scale.y = 2
        const x1 = x0;
        const y1 = y0 * 2;
        // 3. groundPlaneRotate: rotation = proj.deltaYaw
        const x2 = x1 * cosD - y1 * sinD;
        const y2 = x1 * sinD + y1 * cosD;
        // 4. groundPlaneOuter: scale.y = proj.sinPitch
        const gpuX = x2;
        const gpuY = y2 * proj.sinPitch;

        const direct = tileToWorld(tx, ty, 0, proj);
        expect(Math.abs(gpuX - direct.x)).toBeLessThan(1e-6);
        expect(Math.abs(gpuY - direct.y)).toBeLessThan(1e-6);
      }
    }
  });

  it('maps screenVectorToTileDirection and projectDeltaToMinimap consistently at arbitrary yaws', () => {
    for (let yawDeg = 0; yawDeg < 360; yawDeg += 30) {
      const proj = createCameraProjection((yawDeg * Math.PI) / 180, DEFAULT_PITCH);

      // Screen-up (0, -1) must project to pure negative screen Y (x ≈ 0, y < 0)
      const upDir = screenVectorToTileDirection(0, -1, proj);
      expect(Math.hypot(upDir.dx, upDir.dy)).toBeCloseTo(1, 9);
      const upProj = projectTileDelta(upDir.dx, upDir.dy, 0, proj);
      expect(Math.abs(upProj.x)).toBeLessThan(1e-6);
      expect(upProj.y).toBeLessThan(0);

      // Screen-right (1, 0) must project to pure positive screen X (x > 0, y ≈ 0)
      const rightDir = screenVectorToTileDirection(1, 0, proj);
      const rightProj = projectTileDelta(rightDir.dx, rightDir.dy, 0, proj);
      expect(rightProj.x).toBeGreaterThan(0);
      expect(Math.abs(rightProj.y)).toBeLessThan(1e-6);

      // Minimap projection matches ground-plane x/y rotation
      const mm = projectDeltaToMinimap(3, -5, proj.yaw);
      const ground = tileToWorld(3, -5, 0, createCameraProjection(proj.yaw, MAX_PITCH));
      expect(mm.x).toBeCloseTo(ground.x / (HALF_TILE_W * Math.SQRT2), 6);
      expect(mm.y).toBeCloseTo(ground.y / (HALF_TILE_W * Math.SQRT2), 6);
    }

    // screenDeltaToTileDelta round-trips with projectTileDelta
    const proj = createCameraProjection(1.9, 0.7);
    const delta = screenDeltaToTileDelta(120, -45, proj);
    const back = projectTileDelta(delta.dTx, delta.dTy, 0, proj);
    expect(back.x).toBeCloseTo(120, 6);
    expect(back.y).toBeCloseTo(-45, 6);

    // Zero and NaN guards
    expect(screenVectorToTileDirection(0, 0, proj)).toEqual({ dx: 0, dy: 0 });
    expect(screenVectorToTileDirection(Number.NaN, 1, proj)).toEqual({ dx: 0, dy: 0 });
  });

  it('handles normalizeYaw, shortestAngleDelta, and clampPitch edge cases and NaN/Infinity', () => {
    expect(normalizeYaw(0)).toBe(0);
    expect(normalizeYaw(-Math.PI / 2)).toBeCloseTo((3 * Math.PI) / 2, 10);
    expect(normalizeYaw(Math.PI * 4 + 0.5)).toBeCloseTo(0.5, 10);
    expect(normalizeYaw(Number.NaN)).toBe(DEFAULT_YAW);
    expect(normalizeYaw(Number.POSITIVE_INFINITY)).toBe(DEFAULT_YAW);

    // Shortest arc across 0 / 2π seam
    expect(shortestAngleDelta(0.1, Math.PI * 2 - 0.1)).toBeCloseTo(-0.2, 9);
    expect(shortestAngleDelta(Math.PI * 2 - 0.1, 0.1)).toBeCloseTo(0.2, 9);
    expect(shortestAngleDelta(Number.NaN, 1)).toBe(0);

    expect(clampPitch(-1)).toBe(MIN_PITCH);
    expect(clampPitch(Math.PI)).toBe(MAX_PITCH);
    expect(clampPitch(Number.NaN)).toBe(DEFAULT_PITCH);
    expect(clampPitch(Number.NEGATIVE_INFINITY)).toBe(DEFAULT_PITCH);
  });

  it('isolates pinch zoom, twist yaw deadzone, and parallel vertical pitch drag in computeTwoFingerDelta', () => {
    // 1. Pure pinch zoom should NOT trigger twist or pitch
    let mem = createTwoFingerMemory();
    const pinch = computeTwoFingerDelta(
      { p0: { x: 100, y: 200 }, p1: { x: 200, y: 200 } },
      { p0: { x: 75, y: 200 }, p1: { x: 225, y: 200 } },
      mem,
    );
    expect(pinch.zoomFactor).toBeCloseTo(1.5, 6);
    expect(pinch.deltaYaw).toBe(0);
    expect(pinch.deltaPitch).toBe(0);
    expect(pinch.memory.twistEngaged).toBe(false);
    expect(pinch.memory.pitchEngaged).toBe(false);

    // 2. Small twist below deadzone produces 0 deltaYaw; exceeding deadzone engages smoothly
    mem = createTwoFingerMemory();
    const smallAngle = TWO_FINGER_TWIST_DEADZONE_RAD * 0.5;
    const r = 100;
    const smallTwist = computeTwoFingerDelta(
      { p0: { x: 100, y: 200 }, p1: { x: 100 + r, y: 200 } },
      { p0: { x: 100, y: 200 }, p1: { x: 100 + r * Math.cos(smallAngle), y: 200 + r * Math.sin(smallAngle) } },
      mem,
    );
    expect(smallTwist.deltaYaw).toBe(0);
    expect(smallTwist.memory.twistEngaged).toBe(false);

    // Simultaneous two-finger twist engages immediately on a single event
    const largeAngle = TWO_FINGER_TWIST_DEADZONE_RAD + 0.15;
    const halfR = r * 0.5;
    const simultaneousTwist = computeTwoFingerDelta(
      { p0: { x: 150 - halfR, y: 200 }, p1: { x: 150 + halfR, y: 200 } },
      {
        p0: { x: 150 - halfR * Math.cos(largeAngle), y: 200 - halfR * Math.sin(largeAngle) },
        p1: { x: 150 + halfR * Math.cos(largeAngle), y: 200 + halfR * Math.sin(largeAngle) },
      },
      createTwoFingerMemory(),
    );
    expect(simultaneousTwist.memory.twistEngaged).toBe(true);
    expect(simultaneousTwist.deltaYaw).toBeCloseTo(0.15, 5);
    expect(simultaneousTwist.deltaPitch).toBe(0);
    expect(simultaneousTwist.memory.pitchEngaged).toBe(false);

    // Anchored-finger twist confirms on the second step with zero lost yaw and must NOT leak into pitch
    const midAngle = largeAngle * 0.5;
    const anchoredStep1 = computeTwoFingerDelta(
      { p0: { x: 100, y: 200 }, p1: { x: 100 + r, y: 200 } },
      { p0: { x: 100, y: 200 }, p1: { x: 100 + r * Math.cos(midAngle), y: 200 + r * Math.sin(midAngle) } },
      createTwoFingerMemory(),
    );
    expect(anchoredStep1.memory.twistEngaged).toBe(false);
    expect(anchoredStep1.deltaPitch).toBe(0);

    const anchoredStep2 = computeTwoFingerDelta(
      { p0: { x: 100, y: 200 }, p1: { x: 100 + r * Math.cos(midAngle), y: 200 + r * Math.sin(midAngle) } },
      { p0: { x: 100, y: 200 }, p1: { x: 100 + r * Math.cos(largeAngle), y: 200 + r * Math.sin(largeAngle) } },
      anchoredStep1.memory,
    );
    expect(anchoredStep2.memory.twistEngaged).toBe(true);
    expect(anchoredStep2.deltaYaw).toBeCloseTo(0.15, 5);
    expect(anchoredStep2.deltaPitch).toBe(0);
    expect(anchoredStep2.memory.pitchEngaged).toBe(false);

    // Asymmetric vertical pinch (one thumb anchored, other finger drags vertically) must NOT leak into pitch
    const asymmetricPinch = computeTwoFingerDelta(
      { p0: { x: 200, y: 300 }, p1: { x: 200, y: 400 } },
      { p0: { x: 200, y: 300 }, p1: { x: 200, y: 440 } },
      createTwoFingerMemory(),
    );
    expect(asymmetricPinch.zoomFactor).toBeCloseTo(1.4, 6);
    expect(asymmetricPinch.deltaPitch).toBe(0);
    expect(asymmetricPinch.memory.pitchEngaged).toBe(false);

    // 3. Two-finger parallel vertical drag below and above deadzone
    const smallDrag = computeTwoFingerDelta(
      { p0: { x: 100, y: 200 }, p1: { x: 200, y: 200 } },
      { p0: { x: 100, y: 200 + TWO_FINGER_PITCH_DEADZONE_PX * 0.5 }, p1: { x: 200, y: 200 + TWO_FINGER_PITCH_DEADZONE_PX * 0.5 } },
      createTwoFingerMemory(),
    );
    expect(smallDrag.deltaPitch).toBe(0);
    expect(smallDrag.memory.pitchEngaged).toBe(false);

    const engagedDrag = computeTwoFingerDelta(
      { p0: { x: 100, y: 200 }, p1: { x: 200, y: 200 } },
      { p0: { x: 100, y: 225 }, p1: { x: 200, y: 225 } },
      createTwoFingerMemory(),
    );
    expect(engagedDrag.memory.pitchEngaged).toBe(true);
    expect(engagedDrag.deltaPitch).toBeGreaterThan(0);
    expect(engagedDrag.zoomFactor).toBeCloseTo(1, 6);
  });

  it('handles interleaved single-pointer pointermove streams in computeTwoFingerDelta', () => {
    // 1. Interleaved parallel vertical drag (150px down in alternating 5px single-finger steps)
    let mem = createTwoFingerMemory();
    let last = { p0: { x: 100, y: 200 }, p1: { x: 250, y: 200 } };
    let totalPitch = 0;
    let totalYaw = 0;
    for (let i = 1; i <= 30; i++) {
      const currA = { p0: { x: 100, y: 200 + i * 5 }, p1: { ...last.p1 } };
      let res = computeTwoFingerDelta(last, currA, mem);
      mem = res.memory;
      totalPitch += res.deltaPitch;
      totalYaw += res.deltaYaw;
      last = currA;

      const currB = { p0: { ...last.p0 }, p1: { x: 250, y: 200 + i * 5 } };
      res = computeTwoFingerDelta(last, currB, mem);
      mem = res.memory;
      totalPitch += res.deltaPitch;
      totalYaw += res.deltaYaw;
      last = currB;
    }
    expect(mem.pitchEngaged).toBe(true);
    expect(totalPitch).toBeCloseTo((150 - TWO_FINGER_PITCH_DEADZONE_PX) * 0.006, 4);
    expect(Math.abs(totalYaw)).toBeLessThan(1e-6);

    // 2. Interleaved anchored-finger twist must stay deltaPitch === 0, pitchEngaged === false
    mem = createTwoFingerMemory();
    const radius = 100;
    last = { p0: { x: 100, y: 200 }, p1: { x: 100 + radius, y: 200 } };
    totalPitch = 0;
    totalYaw = 0;
    for (let i = 1; i <= 20; i++) {
      const angle = i * 0.04;
      const currA = { p0: { ...last.p0 }, p1: { ...last.p1 } }; // anchored finger micro-event
      let res = computeTwoFingerDelta(last, currA, mem);
      mem = res.memory;
      totalPitch += res.deltaPitch;
      totalYaw += res.deltaYaw;
      last = currA;

      const currB = {
        p0: { ...last.p0 },
        p1: { x: 100 + radius * Math.cos(angle), y: 200 + radius * Math.sin(angle) },
      };
      res = computeTwoFingerDelta(last, currB, mem);
      mem = res.memory;
      totalPitch += res.deltaPitch;
      totalYaw += res.deltaYaw;
      last = currB;
    }
    expect(mem.twistEngaged).toBe(true);
    expect(totalYaw).toBeGreaterThan(0.5);
    expect(totalPitch).toBe(0);
    expect(mem.pitchEngaged).toBe(false);

    // 3. Interleaved asymmetric vertical pinch (0%/100% and ~17%/83% drift) must stay blocked
    for (const [step0, step1] of [
      [0, 4],
      [1, 5],
    ] as const) {
      mem = createTwoFingerMemory();
      last = { p0: { x: 200, y: 300 }, p1: { x: 200, y: 400 } };
      totalPitch = 0;
      for (let i = 1; i <= 20; i++) {
        const currA = { p0: { x: 200, y: 300 + i * step0 }, p1: { ...last.p1 } };
        let res = computeTwoFingerDelta(last, currA, mem);
        mem = res.memory;
        totalPitch += res.deltaPitch;
        last = currA;

        const currB = { p0: { ...last.p0 }, p1: { x: 200, y: 400 + i * step1 } };
        res = computeTwoFingerDelta(last, currB, mem);
        mem = res.memory;
        totalPitch += res.deltaPitch;
        last = currB;
      }
      expect(totalPitch).toBe(0);
      expect(mem.pitchEngaged).toBe(false);
    }

    // 4. Interleaved pure symmetric pinch (horizontal & vertical) must stay deltaPitch === 0, deltaYaw === 0
    for (const axis of ['horizontal', 'vertical'] as const) {
      mem = createTwoFingerMemory();
      last =
        axis === 'horizontal'
          ? { p0: { x: 150, y: 200 }, p1: { x: 250, y: 200 } }
          : { p0: { x: 200, y: 150 }, p1: { x: 200, y: 250 } };
      totalPitch = 0;
      totalYaw = 0;
      let totalZoom = 1;
      for (let i = 1; i <= 20; i++) {
        const currA =
          axis === 'horizontal'
            ? { p0: { x: 150 - i * 2.5, y: 200 }, p1: { ...last.p1 } }
            : { p0: { x: 200, y: 150 - i * 2.5 }, p1: { ...last.p1 } };
        let res = computeTwoFingerDelta(last, currA, mem);
        mem = res.memory;
        totalPitch += res.deltaPitch;
        totalYaw += res.deltaYaw;
        totalZoom *= res.zoomFactor;
        last = currA;

        const currB =
          axis === 'horizontal'
            ? { p0: { ...last.p0 }, p1: { x: 250 + i * 2.5, y: 200 } }
            : { p0: { ...last.p0 }, p1: { x: 200, y: 250 + i * 2.5 } };
        res = computeTwoFingerDelta(last, currB, mem);
        mem = res.memory;
        totalPitch += res.deltaPitch;
        totalYaw += res.deltaYaw;
        totalZoom *= res.zoomFactor;
        last = currB;
      }
      expect(totalZoom).toBeCloseTo(2, 4);
      expect(totalPitch).toBe(0);
      expect(totalYaw).toBe(0);
      expect(mem.pitchEngaged).toBe(false);
      expect(mem.twistEngaged).toBe(false);
    }

    // 5. NaN / Infinity inputs return finite outputs and finite memory fields
    const nonFiniteRes = computeTwoFingerDelta(
      { p0: { x: Number.NaN, y: 200 }, p1: { x: 250, y: Number.POSITIVE_INFINITY } },
      { p0: { x: 100, y: Number.NEGATIVE_INFINITY }, p1: { x: 250, y: 220 } },
      createTwoFingerMemory(),
    );
    expect(Number.isFinite(nonFiniteRes.zoomFactor)).toBe(true);
    expect(Number.isFinite(nonFiniteRes.deltaYaw)).toBe(true);
    expect(Number.isFinite(nonFiniteRes.deltaPitch)).toBe(true);
    expect(Number.isFinite(nonFiniteRes.memory.accumulatedTwist)).toBe(true);
    expect(Number.isFinite(nonFiniteRes.memory.accumulatedMidY)).toBe(true);
    expect(Number.isFinite(nonFiniteRes.memory.accumulatedDy0)).toBe(true);
    expect(Number.isFinite(nonFiniteRes.memory.accumulatedDy1)).toBe(true);
    expect(Number.isFinite(nonFiniteRes.memory.accumulatedDist)).toBe(true);
    expect(Number.isFinite(nonFiniteRes.memory.twistPendingSign)).toBe(true);
  });

  it('prevents post-engagement pitch stall on diagonal/vertical fast interleaved drags and false twist latch on moderate-speed vertical drags', () => {
    // 1. Diagonal 45°, 60°, and vertical 90° fast interleaved vertical drags (10px/step & 12px/step)
    for (const deg of [45, 60, 90] as const) {
      const rad = (deg * Math.PI) / 180;
      const gap = 120;
      for (const step of [10, 12] as const) {
        let mem = createTwoFingerMemory();
        const p0x = 150;
        const p0y = 150;
        const p1x = p0x + gap * Math.cos(rad);
        const p1y = p0y + gap * Math.sin(rad);
        let last = { p0: { x: p0x, y: p0y }, p1: { x: p1x, y: p1y } };
        let totalPitch = 0;
        let totalYaw = 0;
        let droppedPitchFramesAfterEngage = 0;
        const steps = Math.round(150 / step);

        for (let i = 1; i <= steps; i++) {
          const currA = { p0: { x: p0x, y: p0y + i * step }, p1: { ...last.p1 } };
          let wasEngaged = mem.pitchEngaged;
          let res = computeTwoFingerDelta(last, currA, mem);
          if (wasEngaged && res.deltaPitch === 0) droppedPitchFramesAfterEngage += 1;
          mem = res.memory;
          totalPitch += res.deltaPitch;
          totalYaw += res.deltaYaw;
          last = currA;

          const currB = { p0: { ...last.p0 }, p1: { x: p1x, y: p1y + i * step } };
          wasEngaged = mem.pitchEngaged;
          res = computeTwoFingerDelta(last, currB, mem);
          if (wasEngaged && res.deltaPitch === 0) droppedPitchFramesAfterEngage += 1;
          mem = res.memory;
          totalPitch += res.deltaPitch;
          totalYaw += res.deltaYaw;
          last = currB;
        }

        const expectedPitch = (steps * step - TWO_FINGER_PITCH_DEADZONE_PX) * TWO_FINGER_PITCH_SENSITIVITY;
        expect(mem.pitchEngaged).toBe(true);
        expect(mem.twistEngaged).toBe(false);
        expect(totalPitch).toBeCloseTo(expectedPitch, 4);
        expect(totalYaw).toBe(0);
        expect(droppedPitchFramesAfterEngage).toBe(0);
      }
    }

    // 2. Moderate-speed pure vertical interleaved drags (8px@100px, 10px@100px, 12px@150px, 6px@80px)
    // must keep twistEngaged === false and totalYaw === 0 while accurately tracking pitch
    for (const { gap, step } of [
      { gap: 100, step: 8 },
      { gap: 100, step: 10 },
      { gap: 150, step: 12 },
      { gap: 80, step: 6 },
    ] as const) {
      let mem = createTwoFingerMemory();
      let last = { p0: { x: 100, y: 200 }, p1: { x: 100 + gap, y: 200 } };
      let totalPitch = 0;
      let totalYaw = 0;
      const steps = Math.round(150 / step);

      for (let i = 1; i <= steps; i++) {
        const currA = { p0: { x: 100, y: 200 + i * step }, p1: { ...last.p1 } };
        let res = computeTwoFingerDelta(last, currA, mem);
        mem = res.memory;
        totalPitch += res.deltaPitch;
        totalYaw += res.deltaYaw;
        last = currA;

        const currB = { p0: { ...last.p0 }, p1: { x: 100 + gap, y: 200 + i * step } };
        res = computeTwoFingerDelta(last, currB, mem);
        mem = res.memory;
        totalPitch += res.deltaPitch;
        totalYaw += res.deltaYaw;
        last = currB;
      }

      const expectedPitch = (steps * step - TWO_FINGER_PITCH_DEADZONE_PX) * TWO_FINGER_PITCH_SENSITIVITY;
      expect(mem.pitchEngaged).toBe(true);
      expect(mem.twistEngaged).toBe(false);
      expect(totalYaw).toBe(0);
      expect(totalPitch).toBeCloseTo(expectedPitch, 4);
    }

    // 3. Genuine interleaved two-finger symmetric twist (both CW and CCW) engages smoothly and accurately
    for (const dir of [1, -1] as const) {
      let mem = createTwoFingerMemory();
      const cx = 200;
      const cy = 200;
      const halfGap = 60;
      const stepAngle = 0.04 * dir;
      const totalSteps = 30; // 1.20 rad total
      let last = {
        p0: { x: cx - halfGap, y: cy },
        p1: { x: cx + halfGap, y: cy },
      };
      let totalYaw = 0;
      let totalPitch = 0;
      let totalZoom = 1;

      for (let i = 1; i <= totalSteps; i++) {
        const theta = i * stepAngle;
        const currA = {
          p0: { x: cx - halfGap * Math.cos(theta), y: cy - halfGap * Math.sin(theta) },
          p1: { ...last.p1 },
        };
        let res = computeTwoFingerDelta(last, currA, mem);
        mem = res.memory;
        totalYaw += res.deltaYaw;
        totalPitch += res.deltaPitch;
        totalZoom *= res.zoomFactor;
        last = currA;

        const currB = {
          p0: { ...last.p0 },
          p1: { x: cx + halfGap * Math.cos(theta), y: cy + halfGap * Math.sin(theta) },
        };
        res = computeTwoFingerDelta(last, currB, mem);
        mem = res.memory;
        totalYaw += res.deltaYaw;
        totalPitch += res.deltaPitch;
        totalZoom *= res.zoomFactor;
        last = currB;
      }

      const expectedYaw = dir * (totalSteps * 0.04 - TWO_FINGER_TWIST_DEADZONE_RAD);
      expect(mem.twistEngaged).toBe(true);
      expect(mem.pitchEngaged).toBe(false);
      expect(totalYaw).toBeCloseTo(expectedYaw, 4);
      expect(totalPitch).toBe(0);
      expect(totalZoom).toBeCloseTo(1, 4);
    }

    // 4. Genuine interleaved diagonal pinch-zoom scales zoomFactor cleanly with zero pitch/yaw leak
    {
      let mem = createTwoFingerMemory();
      const cx = 200;
      const cy = 200;
      const startHalf = 50;
      const invSqrt2 = Math.SQRT1_2;
      let last = {
        p0: { x: cx - startHalf * invSqrt2, y: cy - startHalf * invSqrt2 },
        p1: { x: cx + startHalf * invSqrt2, y: cy + startHalf * invSqrt2 },
      };
      let totalPitch = 0;
      let totalYaw = 0;
      let totalZoom = 1;

      for (let i = 1; i <= 20; i++) {
        const half = startHalf + i * 2.5;
        const currA = {
          p0: { x: cx - half * invSqrt2, y: cy - half * invSqrt2 },
          p1: { ...last.p1 },
        };
        let res = computeTwoFingerDelta(last, currA, mem);
        mem = res.memory;
        totalPitch += res.deltaPitch;
        totalYaw += res.deltaYaw;
        totalZoom *= res.zoomFactor;
        last = currA;

        const currB = {
          p0: { ...last.p0 },
          p1: { x: cx + half * invSqrt2, y: cy + half * invSqrt2 },
        };
        res = computeTwoFingerDelta(last, currB, mem);
        mem = res.memory;
        totalPitch += res.deltaPitch;
        totalYaw += res.deltaYaw;
        totalZoom *= res.zoomFactor;
        last = currB;
      }

      expect(totalZoom).toBeCloseTo(2, 4);
      expect(mem.pitchEngaged).toBe(false);
      expect(mem.twistEngaged).toBe(false);
      expect(totalPitch).toBe(0);
      expect(totalYaw).toBe(0);
    }
  });

  it('transitions smoothly from twist-then-pitch and pinch-then-pitch without deadlock or single-frame snap, and blocks fast interleaved vertical drag from latching twist', () => {
    // 1. Twist-then-pitch: 60° CW twist (r=50px, 12 steps) followed by straight vertical drag (+5px/step)
    {
      let mem = createTwoFingerMemory();
      const cx = 200;
      const cy = 200;
      const r = 50;
      let last = { p0: { x: cx - r, y: cy }, p1: { x: cx + r, y: cy } };

      for (let i = 1; i <= 12; i++) {
        const theta = (i * (Math.PI / 3)) / 12;
        const curr = {
          p0: { x: cx - r * Math.cos(theta), y: cy - r * Math.sin(theta) },
          p1: { x: cx + r * Math.cos(theta), y: cy + r * Math.sin(theta) },
        };
        const res = computeTwoFingerDelta(last, curr, mem);
        mem = res.memory;
        last = curr;
      }
      expect(mem.twistEngaged).toBe(true);
      expect(mem.pitchEngaged).toBe(false);

      let engageAtPx = -1;
      let maxStepPitch = 0;
      let totalPitch = 0;
      for (let i = 1; i <= 10; i++) {
        const curr = {
          p0: { x: last.p0.x, y: last.p0.y + 5 },
          p1: { x: last.p1.x, y: last.p1.y + 5 },
        };
        const res = computeTwoFingerDelta(last, curr, mem);
        if (!mem.pitchEngaged && res.memory.pitchEngaged) {
          engageAtPx = i * 5;
        }
        mem = res.memory;
        maxStepPitch = Math.max(maxStepPitch, Math.abs(res.deltaPitch));
        totalPitch += res.deltaPitch;
        last = curr;
      }

      expect(mem.pitchEngaged).toBe(true);
      expect(engageAtPx).toBeGreaterThanOrEqual(10);
      expect(engageAtPx).toBeLessThanOrEqual(15);
      expect(maxStepPitch).toBeLessThan(0.05);
      expect(totalPitch).toBeGreaterThan(0.15);
    }

    // 2. Pinch-then-pitch: +120px horizontal pinch-out followed by straight vertical drag (+5px/step)
    {
      let mem = createTwoFingerMemory();
      let last = { p0: { x: 150, y: 200 }, p1: { x: 250, y: 200 } };

      for (let i = 1; i <= 12; i++) {
        const curr = {
          p0: { x: last.p0.x - 5, y: last.p0.y },
          p1: { x: last.p1.x + 5, y: last.p1.y },
        };
        const res = computeTwoFingerDelta(last, curr, mem);
        mem = res.memory;
        last = curr;
      }
      expect(mem.twistEngaged).toBe(false);
      expect(mem.pitchEngaged).toBe(false);

      let engageAtPx = -1;
      let maxStepPitch = 0;
      let totalPitch = 0;
      for (let i = 1; i <= 10; i++) {
        const curr = {
          p0: { x: last.p0.x, y: last.p0.y + 5 },
          p1: { x: last.p1.x, y: last.p1.y + 5 },
        };
        const res = computeTwoFingerDelta(last, curr, mem);
        if (!mem.pitchEngaged && res.memory.pitchEngaged) {
          engageAtPx = i * 5;
        }
        mem = res.memory;
        maxStepPitch = Math.max(maxStepPitch, Math.abs(res.deltaPitch));
        totalPitch += res.deltaPitch;
        last = curr;
      }

      expect(mem.pitchEngaged).toBe(true);
      expect(engageAtPx).toBeGreaterThanOrEqual(10);
      expect(engageAtPx).toBeLessThanOrEqual(15);
      expect(maxStepPitch).toBeLessThan(0.05);
      expect(totalPitch).toBeGreaterThan(0.15);
    }

    // 3. Fast interleaved pure vertical drag (18px/step at 80px gap × 6 pairs) must NOT latch twist
    {
      let mem = createTwoFingerMemory();
      let last = { p0: { x: 100, y: 200 }, p1: { x: 180, y: 200 } };
      let totalPitch = 0;
      let totalYaw = 0;
      const step = 18;
      const pairs = 6;

      for (let i = 1; i <= pairs; i++) {
        const currA = { p0: { x: 100, y: 200 + i * step }, p1: { ...last.p1 } };
        let res = computeTwoFingerDelta(last, currA, mem);
        mem = res.memory;
        totalPitch += res.deltaPitch;
        totalYaw += res.deltaYaw;
        last = currA;

        const currB = { p0: { ...last.p0 }, p1: { x: 180, y: 200 + i * step } };
        res = computeTwoFingerDelta(last, currB, mem);
        mem = res.memory;
        totalPitch += res.deltaPitch;
        totalYaw += res.deltaYaw;
        last = currB;
      }

      const expectedPitch = (pairs * step - TWO_FINGER_PITCH_DEADZONE_PX) * TWO_FINGER_PITCH_SENSITIVITY;
      expect(mem.twistEngaged).toBe(false);
      expect(mem.pitchEngaged).toBe(true);
      expect(totalYaw).toBe(0);
      expect(totalPitch).toBeCloseTo(expectedPitch, 4);
    }
  });

  it('computes exact wall affine transforms without mirroring and collapses cleanly at top-down pitch', () => {
    // At DEFAULT_PROJECTION, north edge of tile (10, 10) spans (9.5, 9.5) -> (10.5, 9.5), height 48
    const tf = computeWallAffineTransform(9.5, 9.5, 10.5, 9.5, 48, 128, 192, DEFAULT_PROJECTION);
    expect(tf.visible).toBe(true);
    expect(tf.a).toBeGreaterThan(0); // never mirrored
    expect(tf.c).toBe(0);

    // Verify all 4 corners of [0..128]x[0..192] map to exact projected wall vertices
    const p0 = tileToWorld(9.5, 9.5, 0, DEFAULT_PROJECTION);
    const p1 = tileToWorld(10.5, 9.5, 0, DEFAULT_PROJECTION);
    const mapPt = (lx: number, ly: number) => ({
      x: tf.a * lx + tf.c * ly + tf.tx,
      y: tf.b * lx + tf.d * ly + tf.ty,
    });

    expect(mapPt(0, 192).x).toBeCloseTo(p0.x, 6);
    expect(mapPt(0, 192).y).toBeCloseTo(p0.y, 6);
    expect(mapPt(128, 192).x).toBeCloseTo(p1.x, 6);
    expect(mapPt(128, 192).y).toBeCloseTo(p1.y, 6);
    expect(mapPt(0, 0).y).toBeCloseTo(p0.y - 48, 6);
    expect(mapPt(128, 0).y).toBeCloseTo(p1.y - 48, 6);

    // At 180° rotated yaw, endpoints swap so a >= 0 (no horizontal mirroring)
    const flippedProj = createCameraProjection(DEFAULT_YAW + Math.PI, DEFAULT_PITCH);
    const tfFlipped = computeWallAffineTransform(9.5, 9.5, 10.5, 9.5, 48, 128, 192, flippedProj);
    expect(tfFlipped.visible).toBe(true);
    expect(tfFlipped.a).toBeGreaterThanOrEqual(0);
    expect(Number.isFinite(tfFlipped.skewY)).toBe(true);

    // At MAX_PITCH (90° top-down), zScale === 0 -> visible: false, zero NaNs
    const topDown = createCameraProjection(DEFAULT_YAW, MAX_PITCH);
    const tfTop = computeWallAffineTransform(9.5, 9.5, 10.5, 9.5, 48, 128, 192, topDown);
    expect(tfTop.visible).toBe(false);
    expect(Number.isFinite(tfTop.scaleX)).toBe(true);
    expect(Number.isFinite(tfTop.scaleY)).toBe(true);

    // Non-finite inputs (NaN / Infinity) return visible: false with all finite zeroed fields
    const nonFiniteCases = [
      computeWallAffineTransform(Number.NaN, 9.5, 10.5, 9.5, 48, 128, 192, DEFAULT_PROJECTION),
      computeWallAffineTransform(9.5, 9.5, 10.5, Number.POSITIVE_INFINITY, 48, 128, 192, DEFAULT_PROJECTION),
      computeWallAffineTransform(9.5, 9.5, 10.5, 9.5, Number.NaN, 128, 192, DEFAULT_PROJECTION),
      computeWallAffineTransform(9.5, 9.5, 10.5, 9.5, 48, Number.POSITIVE_INFINITY, 192, DEFAULT_PROJECTION),
    ];
    for (const nf of nonFiniteCases) {
      expect(nf).toEqual({
        visible: false,
        x: 0,
        y: 0,
        scaleX: 0,
        scaleY: 0,
        skewY: 0,
        a: 0,
        b: 0,
        c: 0,
        d: 0,
        tx: 0,
        ty: 0,
      });
    }
  });
});
