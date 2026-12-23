import { describe, expect, it } from 'vitest';
import { Graphics } from 'pixi.js';
import { WORLD_SIZE_TILES, type CarState } from '@precious/core';
import {
  VEHICLE_SPECS,
  getPlayerCarLightAnchors,
  getVehicleLightAnchors,
  type VehicleVisualKind,
} from '../src/engine/vehicleMath';
import {
  computePlayerCarRenderKey,
  computeVehicleRenderKey,
  hashDriverAppearance,
  invalidatePlayerCarRenderCache,
  renderPlayerCar3D,
  renderVehicle3D,
} from '../src/engine/vehicleRenderer';
import {
  computeRoadSegmentGroundBounds,
  resamplePolylineArcLength,
  roadSegmentIntersectsBounds,
  splitRoadPointsIntoSegments,
} from '../src/engine/smoothRoadRenderer';
import {
  NPC_LABEL_MAX_CROWD,
  NPC_LABEL_MIN_ZOOM,
  acquirePooledVisual,
  computeShadowLayerDirtyKey,
  releasePooledVisual,
  shouldShowNpcNameLabel,
} from '../src/engine/rendererHelpers';
import {
  OUTDOOR_OPEN_SKY,
  OUTDOOR_WET_PAVED,
  computeOutdoorTileFlags,
} from '../src/engine/lightingMath';
import {
  WORLD_MAP_CANVAS_PX,
  computeWorldMapScale,
  tileToWorldMapPx,
} from '../src/ui/WorldMapModal';
import {
  getRadialBillboardScale,
  isRadialBillboardStreetProp,
} from '../src/engine/streetscapeRenderer';

describe('M3 World Expansion, Nature & NPC Traffic — Web Renderer & UI', () => {
  describe('getVehicleLightAnchors (all 6 archetypes)', () => {
    const ALL_KINDS: VehicleVisualKind[] = [
      'player_sedan',
      'sedan',
      'taxi',
      'pickup',
      'van',
      'delivery_truck',
    ];

    it('computes finite, distinct front headlights and rear taillights for every vehicle archetype', () => {
      for (const kind of ALL_KINDS) {
        const anchors = getVehicleLightAnchors(kind, Math.PI / 4, 0.02, -0.01, 100, 200);
        expect(Number.isFinite(anchors.beamAngle)).toBe(true);
        const [hlR, hlL] = anchors.headlights;
        const [tlR, tlL] = anchors.taillights;
        // Left & right headlights and taillights should be separated laterally
        expect(Math.hypot(hlR[0] - hlL[0], hlR[1] - hlL[1])).toBeGreaterThan(2);
        expect(Math.hypot(tlR[0] - tlL[0], tlR[1] - tlL[1])).toBeGreaterThan(2);
        // Front headlights should be clearly separated from rear taillights
        expect(Math.hypot(hlR[0] - tlR[0], hlR[1] - tlR[1])).toBeGreaterThan(
          VEHICLE_SPECS[kind].halfL,
        );
      }
    });

    it('matches getPlayerCarLightAnchors wrapper identically for player_sedan', () => {
      const car: CarState = {
        x: 10,
        y: 12,
        tileX: 10,
        tileY: 12,
        facingDir: 'SE',
        heading: 1.25,
        steeringAngle: 0.1,
        speed: 4,
        lateralVelocity: 0,
        angularVelocity: 0,
        vx: 1,
        vy: 3,
        pitch: 0.03,
        roll: -0.02,
        brakeLightsOn: false,
        reverseLightsOn: false,
        headlightsOn: true,
        hornTimer: 0,
        wheelSpinPhase: 1.5,
        surface: 'road',
        controlMode: 'manual',
        inCar: true,
        seatbeltFastened: false,
        damageZones: { front: 100, rear: 100, left: 100, right: 100, engine: 100, windshield: 100 },
      };
      const direct = getVehicleLightAnchors(
        'player_sedan',
        car.heading,
        car.pitch,
        car.roll,
        320,
        180,
        0.1,
      );
      const wrapped = getPlayerCarLightAnchors(car, 320, 180, 0.1);
      expect(wrapped).toEqual(direct);
    });
  });

  describe('computeVehicleRenderKey & visible driver inside cabin', () => {
    it('invalidates cache key when kind, color, driver presence, or driver appearance changes', () => {
      const baseInput = {
        kind: 'sedan' as VehicleVisualKind,
        baseColor: 0x2563eb,
        heading: 0.5,
        steeringAngle: 0,
        wheelSpinPhase: 0,
        pitch: 0,
        roll: 0,
        idleJitterZ: 0,
        headlightsOn: false,
        brakeLightsOn: false,
        reverseLightsOn: false,
        hasDriver: true,
        driverHash: hashDriverAppearance({
          skinHex: 0xf1c27d,
          hairHex: 0x3b2f2f,
          shirtHex: 0xef4444,
        }),
      };

      const kBase = computeVehicleRenderKey(baseInput);
      const kNoDriver = computeVehicleRenderKey({ ...baseInput, hasDriver: false });
      const kOtherDriver = computeVehicleRenderKey({
        ...baseInput,
        driverHash: hashDriverAppearance({
          skinHex: 0x8d5524,
          hairHex: 0x111827,
          shirtHex: 0x10b981,
        }),
      });
      const kTaxi = computeVehicleRenderKey({ ...baseInput, kind: 'taxi' });
      const kRed = computeVehicleRenderKey({ ...baseInput, baseColor: 0xdc2626 });

      expect(kNoDriver).not.toBe(kBase);
      expect(kOtherDriver).not.toBe(kBase);
      expect(kTaxi).not.toBe(kBase);
      expect(kRed).not.toBe(kBase);
    });

    it('redraws player car when toggling inCar (driver enters/exits cabin) and renders NPC traffic vehicle with driver without throwing', () => {
      const g = new Graphics();
      invalidatePlayerCarRenderCache(g);

      const baseCar: CarState = {
        x: 6,
        y: 12,
        tileX: 6,
        tileY: 12,
        facingDir: 'SE',
        heading: 0,
        steeringAngle: 0,
        speed: 0,
        lateralVelocity: 0,
        angularVelocity: 0,
        vx: 0,
        vy: 0,
        pitch: 0,
        roll: 0,
        brakeLightsOn: false,
        reverseLightsOn: false,
        headlightsOn: false,
        hornTimer: 0,
        wheelSpinPhase: 0,
        surface: 'road',
        controlMode: 'autopilot',
        inCar: false,
        seatbeltFastened: false,
        damageZones: { front: 100, rear: 100, left: 100, right: 100, engine: 100, windshield: 100 },
      };

      // First draw (unoccupied)
      expect(renderPlayerCar3D(g, baseCar, { idleJitterZ: 0 })).toBe(true);
      // Cache hit when unchanged
      expect(renderPlayerCar3D(g, baseCar, { idleJitterZ: 0 })).toBe(false);
      // Entering car adds visible driver inside cabin -> must invalidate cache and redraw
      expect(renderPlayerCar3D(g, { ...baseCar, inCar: true }, { idleJitterZ: 0 })).toBe(true);
      // Cache hit while seated and stationary
      expect(renderPlayerCar3D(g, { ...baseCar, inCar: true }, { idleJitterZ: 0 })).toBe(false);

      // Verify computePlayerCarRenderKey stays distinct with/without driver
      const kOut = computePlayerCarRenderKey({
        heading: 0,
        steeringAngle: 0,
        wheelSpinPhase: 0,
        pitch: 0,
        roll: 0,
        idleJitterZ: 0,
        headlightsOn: false,
        brakeLightsOn: false,
        reverseLightsOn: false,
        hasDriver: false,
      });
      const kIn = computePlayerCarRenderKey({
        heading: 0,
        steeringAngle: 0,
        wheelSpinPhase: 0,
        pitch: 0,
        roll: 0,
        idleJitterZ: 0,
        headlightsOn: false,
        brakeLightsOn: false,
        reverseLightsOn: false,
        hasDriver: true,
        driverHash: 12345,
      });
      expect(kIn).not.toBe(kOut);

      // Render NPC traffic vehicle with driver bust at multiple yaw angles
      const npcG = new Graphics();
      for (const yaw of [0, Math.PI / 2, Math.PI, (3 * Math.PI) / 2]) {
        npcG.clear();
        expect(() =>
          renderVehicle3D(npcG, {
            kind: 'delivery_truck',
            heading: 0.7,
            baseColor: 0xf8fafc,
            camYaw: yaw,
            driver: { skinHex: 0xd2996c, hairHex: 0x1f2937, shirtHex: 0x0284c7 },
          }),
        ).not.toThrow();
      }
      g.destroy();
      npcG.destroy();
    });
  });

  describe('Segmented smooth road resampling & frustum culling bounds', () => {
    it('resamples long highways uniformly and splits into ~32-tile overlapping segments', () => {
      const longRoad = [
        { x: 10, y: 10 },
        { x: 110, y: 10 },
      ];
      const resampled = resamplePolylineArcLength(longRoad, 1.25);
      // 100 tiles at 1.25 spacing -> ~81 points, preserving exact endpoints
      expect(resampled.length).toBeGreaterThanOrEqual(78);
      expect(resampled.length).toBeLessThanOrEqual(84);
      expect(resampled[0]).toEqual({ x: 10, y: 10 });
      expect(resampled[resampled.length - 1]).toEqual({ x: 110, y: 10 });

      const segments = splitRoadPointsIntoSegments(resampled, 32);
      expect(segments.length).toBeGreaterThanOrEqual(3);
      // Adjacent segments share their seam vertex so ribbons connect with zero gap
      for (let i = 1; i < segments.length; i += 1) {
        const prevTail = segments[i - 1]![segments[i - 1]!.length - 1];
        const currHead = segments[i]![0];
        expect(currHead).toEqual(prevTail);
      }

      const firstBounds = computeRoadSegmentGroundBounds(segments[0]!, 4);
      const lastBounds = computeRoadSegmentGroundBounds(segments[segments.length - 1]!, 4);
      expect(roadSegmentIntersectsBounds(firstBounds, firstBounds)).toBe(true);
      expect(roadSegmentIntersectsBounds(firstBounds, lastBounds)).toBe(false);
    });
  });

  describe('NPC visual pooling, label LOD & traffic shadow dirty key', () => {
    it('hides NPC labels when zoomed out or when crowd exceeds threshold', () => {
      expect(shouldShowNpcNameLabel(NPC_LABEL_MIN_ZOOM, 5)).toBe(true);
      expect(shouldShowNpcNameLabel(NPC_LABEL_MIN_ZOOM - 0.05, 5)).toBe(false);
      expect(shouldShowNpcNameLabel(1.2, NPC_LABEL_MAX_CROWD)).toBe(true);
      expect(shouldShowNpcNameLabel(1.2, NPC_LABEL_MAX_CROWD + 1)).toBe(false);
    });

    it('reuses pooled visual slots and respects pool capacity cap', () => {
      const pool: Array<{ id: number }> = [];
      let created = 0;
      let discarded = 0;

      const s1 = acquirePooledVisual(pool, () => ({ id: ++created }));
      const s2 = acquirePooledVisual(pool, () => ({ id: ++created }));
      expect(created).toBe(2);

      // Release with cap 1: first enters pool, second triggers discard
      expect(releasePooledVisual(pool, s1, 1, () => { discarded += 1; })).toBe(true);
      expect(releasePooledVisual(pool, s2, 1, () => { discarded += 1; })).toBe(false);
      expect(pool.length).toBe(1);
      expect(discarded).toBe(1);

      // Next acquire reuses s1 with zero new allocations
      const reused = acquirePooledVisual(pool, () => ({ id: ++created }));
      expect(reused).toBe(s1);
      expect(created).toBe(2);
    });

    it('invalidates shadow layer dirty key when trafficCarsHash changes', () => {
      const base = {
        active: true,
        dxPerUnit: 12,
        dyPerUnit: 8,
        alpha: 0.25,
        color: 0x0f172a,
        activeBuildingId: null,
        chunksVersion: 1,
        viewMinX: -500,
        viewMaxX: 500,
        viewMinY: -500,
        viewMaxY: 500,
        playerX: 10,
        playerY: 10,
        playerInCar: false,
        carX: 6,
        carY: 12,
        carHeading: 0,
        npcsHash: 42,
        trafficCarsHash: 100,
        eventNpcKey: '',
      };
      expect(computeShadowLayerDirtyKey(base)).not.toBe(
        computeShadowLayerDirtyKey({ ...base, trafficCarsHash: 200 }),
      );
    });
  });

  describe('Nature tile flags, foliage billboards & WorldMapModal scaling', () => {
    it('marks bridge as OUTDOOR_OPEN_SKY | OUTDOOR_WET_PAVED and water as OUTDOOR_OPEN_SKY only', () => {
      expect(computeOutdoorTileFlags('bridge', false, false, false)).toBe(
        OUTDOOR_OPEN_SKY | OUTDOOR_WET_PAVED,
      );
      expect(computeOutdoorTileFlags('water', false, false, false)).toBe(OUTDOOR_OPEN_SKY);
      expect(computeOutdoorTileFlags('forest', false, false, false)).toBe(OUTDOOR_OPEN_SKY);
    });

    it('treats oak_tree, birch_tree, and bush_cluster as radial billboards with deterministic scale variation', () => {
      expect(isRadialBillboardStreetProp('oak_tree')).toBe(true);
      expect(isRadialBillboardStreetProp('birch_tree')).toBe(true);
      expect(isRadialBillboardStreetProp('bush_cluster')).toBe(true);

      const sA = getRadialBillboardScale({ kind: 'oak_tree', tx: 42, ty: 88 });
      const sA2 = getRadialBillboardScale({ kind: 'oak_tree', tx: 42, ty: 88 });
      expect(sA).toBe(sA2);
      expect(sA).toBeGreaterThanOrEqual(0.86);
      expect(sA).toBeLessThanOrEqual(1.16);
      expect(getRadialBillboardScale({ kind: 'fire_hydrant', tx: 42, ty: 88 })).toBe(1.0);
    });

    it('scales WorldMapModal coordinates into fixed 384px canvas for any world size', () => {
      expect(WORLD_MAP_CANVAS_PX).toBe(384);
      const scale288 = computeWorldMapScale(WORLD_SIZE_TILES);
      expect(scale288).toBeCloseTo(384 / WORLD_SIZE_TILES, 6);
      expect(tileToWorldMapPx(0, 288)).toBeCloseTo(0.5 * (384 / 288), 5);
      expect(tileToWorldMapPx(287, 288)).toBeLessThan(384);
      expect(tileToWorldMapPx(287, 288)).toBeGreaterThan(380);
    });
  });
});
