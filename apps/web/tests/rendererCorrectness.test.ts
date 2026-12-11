import { describe, expect, it, vi } from 'vitest';
import { Container, type Graphics } from 'pixi.js';
import type { BuildingFootprint, GameSnapshot } from '@precious/core';
import {
  createCameraProjection,
  DEFAULT_PITCH,
  DEFAULT_YAW,
  tileDepth,
  tileToWorld,
} from '../src/engine/isoMath';
import {
  computeBuildingRoofZIndex,
  computeBuildingWorldBounds,
  computeLightConeHeight,
  computeTrafficLightLensYs,
  computeVisibleChunkRadius,
  nextHadMultiTouchState,
  pruneSeenFeedbackIds,
  shouldAllowSinglePointerSteer,
  shouldRebuildBuildingNow,
} from '../src/engine/rendererHelpers';
import {
  computeAttachmentZIndex,
  decorateBuildingRoof,
  type BuildingDepthAttachment,
} from '../src/engine/buildingExteriorRenderer';
import {
  renderDynamicShadows,
  type ShadowChunkData,
  type ViewBounds,
} from '../src/engine/lightingSystem';
import type { CastShadowParams } from '../src/engine/lightingMath';
import {
  computeCrosswalkStripeQuads,
  computeOrganicEdgeJitter,
} from '../src/engine/smoothRoadRenderer';

vi.mock('pixi.js', () => {
  class MockContainer {
    public children: unknown[] = [];
    public zIndex = 0;
    public alpha = 1;
    public visible = true;
    public position = { x: 0, y: 0, set(x: number, y: number) { this.x = x; this.y = y; } };
    public addChild(...items: unknown[]) {
      this.children.push(...items);
      return items[0];
    }
  }
  class MockGraphics extends MockContainer {
    public clear() { return this; }
    public poly() { return this; }
    public rect() { return this; }
    public roundRect() { return this; }
    public ellipse() { return this; }
    public circle() { return this; }
    public moveTo() { return this; }
    public lineTo() { return this; }
    public fill() { return this; }
    public stroke() { return this; }
  }
  class MockTextStyle {}
  class MockText extends MockContainer {
    public width = 48;
    public height = 12;
    public anchor = { x: 0, y: 0, set(x: number, y: number) { this.x = x; this.y = y; } };
  }
  class MockSprite extends MockContainer {}
  class MockTexture {}
  return {
    Container: MockContainer,
    Graphics: MockGraphics,
    Text: MockText,
    TextStyle: MockTextStyle,
    Sprite: MockSprite,
    Texture: MockTexture,
  };
});

function createMockGraphics(): {
  g: Graphics;
  polyCount: () => number;
  ellipseCount: () => number;
  clearCount: () => number;
} {
  let polys = 0;
  let ellipses = 0;
  let clears = 0;
  const chain = {
    clear() {
      clears += 1;
      return chain;
    },
    poly() {
      polys += 1;
      return chain;
    },
    ellipse() {
      ellipses += 1;
      return chain;
    },
    circle() {
      return chain;
    },
    moveTo() {
      return chain;
    },
    lineTo() {
      return chain;
    },
    fill() {
      return chain;
    },
    stroke() {
      return chain;
    },
  };
  return {
    g: chain as unknown as Graphics,
    polyCount: () => polys,
    ellipseCount: () => ellipses,
    clearCount: () => clears,
  };
}

function createMinimalSnapshot(activeBuildingId: string | null): GameSnapshot {
  return {
    visibility: {
      currentBuildingId: activeBuildingId,
      visibleTiles: [],
      exploredTiles: [],
    },
    player: {
      x: 6,
      y: 6,
      tileX: 6,
      tileY: 6,
      insidePoiId: null,
      posture: 'standing',
    },
    car: {
      x: 500,
      y: 500,
      heading: 0,
      inCar: false,
    },
    npcs: [],
    activeEvent: null,
  } as unknown as GameSnapshot;
}

describe('M2 Renderer Correctness Regression Suite', () => {
  describe('RND-01: renderDynamicShadows across multiple chunks when indoors', () => {
    it('draws outdoor building & prop shadows in all chunks when activeBuildingId !== null', () => {
      const mock = createMockGraphics();
      const viewBounds: ViewBounds = { minX: -1000, maxX: 1000, minY: -1000, maxY: 1000 };
      const shadowParams: CastShadowParams = {
        active: true,
        dxPerUnit: 18,
        dyPerUnit: 9,
        dirU: 1,
        dirV: 0.5,
        lengthScale: 1,
        isMoonlight: false,
        color: 0x020617,
        alpha: 0.24,
      };
      const stubChunk = { cx: 0, cy: 0, tiles: [], rooms: {}, edges: {}, buildings: [], pois: [] } as unknown as ShadowChunkData['chunk'];

      const chunkWithActiveBuilding: ShadowChunkData = {
        chunk: stubChunk,
        groundBounds: viewBounds,
        worldBounds: viewBounds,
        hasBuilding: (id) => id === 'home_1' || id === 'neighbor_1',
        buildingShadowCasters: [
          {
            buildingId: 'home_1',
            isRectangular: true,
            corners: [0, 0, 64, 32, 0, 64, -64, 32],
            segments: [],
            worldBounds: { minX: -64, maxX: 64, minY: 0, maxY: 64 },
            heightScale: 1,
            canopyCorners: null,
          },
          {
            buildingId: 'neighbor_1',
            isRectangular: true,
            corners: [200, 200, 264, 232, 200, 264, 136, 232],
            segments: [],
            worldBounds: { minX: 136, maxX: 264, minY: 200, maxY: 264 },
            heightScale: 1,
            canopyCorners: null,
          },
        ],
        propShadowCasters: [
          {
            x: 300,
            y: 300,
            radiusX: 14,
            radiusY: 7,
            heightScale: 0.8,
            shape: 'canopy',
          },
        ],
        parkedVehicleCasters: [],
        interiorAoEdges: [],
      };

      const secondChunk: ShadowChunkData = {
        chunk: stubChunk,
        groundBounds: viewBounds,
        worldBounds: viewBounds,
        hasBuilding: (id) => id === 'market_1',
        buildingShadowCasters: [
          {
            buildingId: 'market_1',
            isRectangular: true,
            corners: [-300, -300, -236, -268, -300, -236, -364, -268],
            segments: [],
            worldBounds: { minX: -364, maxX: -236, minY: -300, maxY: -236 },
            heightScale: 1.1,
            canopyCorners: null,
          },
        ],
        propShadowCasters: [],
        parkedVehicleCasters: [],
        interiorAoEdges: [],
      };

      // Active building is in chunk 1; both chunk 1's neighbor_1 + tree AND chunk 2's market_1 must cast shadows
      const chunks: ReadonlyArray<ShadowChunkData> = [chunkWithActiveBuilding, secondChunk];
      renderDynamicShadows(mock.g, shadowParams, createMinimalSnapshot('home_1'), chunks, viewBounds);

      expect(mock.clearCount()).toBe(1);
      // neighbor_1 (chunk 1) + market_1 (chunk 2) each extrude >= 1 shadow quad
      expect(mock.polyCount()).toBeGreaterThanOrEqual(2);
      // tree canopy in chunk 1 casts its ellipse shadow
      expect(mock.ellipseCount()).toBeGreaterThanOrEqual(1);
    });
  });

  describe('RND-02: Building roof & south-side facade attachment depth ordering across 360° yaw', () => {
    it('places roof strictly above its own 4 exterior walls and behind foreground buildings at any yaw', () => {
      const yaws = [0, Math.PI * 0.25, Math.PI * 0.5, Math.PI, Math.PI * 1.25, Math.PI * 1.75];
      for (const yaw of yaws) {
        const proj = createCameraProjection(yaw, DEFAULT_PITCH);
        const roofZ = computeBuildingRoofZIndex(4, 8, 4, 8, proj);
        const wallDepths = [
          tileDepth(6, 3.5, proj, 6.02),
          tileDepth(6, 8.5, proj, 6.02),
          tileDepth(3.5, 6, proj, 6.02),
          tileDepth(8.5, 6, proj, 6.02),
        ];
        for (const wz of wallDepths) {
          expect(roofZ).toBeGreaterThan(wz);
        }
      }
    });

    it('sorts south-side awning behind north wall when viewing from North (yaw = 225°) and in front of south wall from South (yaw = 45°)', () => {
      const southProj = createCameraProjection(DEFAULT_YAW, DEFAULT_PITCH);
      const northProj = createCameraProjection(DEFAULT_YAW + Math.PI, DEFAULT_PITCH);

      // Building footprint [4..8, 4..8]: south wall at ty=8.5, north wall at ty=3.5, south awning at ty=8.73
      const southWallZAtSouth = tileDepth(6, 8.5, southProj, 6);
      const awningZAtSouth = Math.max(
        tileDepth(3.55, 8.73, southProj, 6.2),
        tileDepth(8.45, 8.73, southProj, 6.2),
      );
      expect(awningZAtSouth).toBeGreaterThan(southWallZAtSouth);

      const northWallZAtNorth = tileDepth(6, 3.5, northProj, 6);
      const roofZAtNorth = computeBuildingRoofZIndex(4, 8, 4, 8, northProj);
      const awningZAtNorth = Math.max(
        tileDepth(3.55, 8.73, northProj, 6.2),
        tileDepth(8.45, 8.73, northProj, 6.2),
      );
      expect(awningZAtNorth).toBeLessThan(northWallZAtNorth);
      expect(awningZAtNorth).toBeLessThan(roofZAtNorth);
    });

    it('sorts gas_station canopy ground shadow below columns & actors and canopy slab above columns across all 24 yaws and 5 pitches', () => {
      const gasStation: BuildingFootprint = {
        id: 'gas_station_1',
        kind: 'gas_station',
        palette: 'slate',
        name: 'Posto Sol',
        minTx: 40,
        maxTx: 45,
        minTy: 12,
        maxTy: 15,
        doorTile: { tx: 42, ty: 15 },
        cityId: 'vila_aurora',
      };
      const pitchesDeg = [18, 30, 45, 60, 90];

      for (let yawDeg = 0; yawDeg < 360; yawDeg += 15) {
        const yawRad = (yawDeg * Math.PI) / 180;
        for (const pitchDeg of pitchesDeg) {
          const pitchRad = (pitchDeg * Math.PI) / 180;
          const proj = createCameraProjection(yawRad, pitchRad);
          const roofContainer = new Container();
          const attachments: BuildingDepthAttachment[] = [];

          decorateBuildingRoof(
            roofContainer,
            gasStation,
            'vila_aurora',
            {},
            undefined,
            undefined,
            proj,
            attachments,
          );

          expect(attachments).toHaveLength(4);
          const [shadowAtt, col1Att, col2Att, canopySlabAtt] = attachments as [
            BuildingDepthAttachment,
            BuildingDepthAttachment,
            BuildingDepthAttachment,
            BuildingDepthAttachment,
          ];

          const actorUnderCanopyZ = tileDepth(
            (gasStation.minTx + gasStation.maxTx) * 0.5,
            gasStation.maxTy + 1.5,
            proj,
            6,
          );

          expect(shadowAtt.sortMode).toBe('min');
          expect(computeAttachmentZIndex(shadowAtt, proj)).toBe(shadowAtt.container.zIndex);
          expect(shadowAtt.container.zIndex).toBeLessThan(
            Math.min(col1Att.container.zIndex, col2Att.container.zIndex, actorUnderCanopyZ),
          );
          expect(canopySlabAtt.container.zIndex).toBeGreaterThan(
            Math.max(col1Att.container.zIndex, col2Att.container.zIndex),
          );
        }
      }
    });
  });

  describe('RND-06: Streetlamp & lantern volumetric cone height scaling', () => {
    it('scales linearly with zScale without double-scaling by zScale^2', () => {
      // Streetlamp headHeight = 46: baseY - headY = 46 * zScale
      const hAt1 = computeLightConeHeight(100, 100 - 46 * 1.0, 1.0, 'streetlamp');
      const hAt05 = computeLightConeHeight(100, 100 - 46 * 0.5, 0.5, 'streetlamp');
      const hAt025 = computeLightConeHeight(100, 100 - 46 * 0.25, 0.25, 'streetlamp');
      const hAt115 = computeLightConeHeight(100, 100 - 46 * 1.15, 1.15, 'streetlamp');

      expect(hAt1).toBeCloseTo(58, 5);
      expect(hAt05).toBeCloseTo(29, 5);
      expect(hAt025).toBeCloseTo(14.5, 5);
      expect(hAt115).toBeCloseTo(58 * 1.15, 5);

      // Lantern post headHeight = 34: baseY - headY = 34 * zScale
      const lAt1 = computeLightConeHeight(100, 100 - 34 * 1.0, 1.0, 'lantern_post');
      const lAt05 = computeLightConeHeight(100, 100 - 34 * 0.5, 0.5, 'lantern_post');
      expect(lAt1).toBeCloseTo(44, 5);
      expect(lAt05).toBeCloseTo(22, 5);

      // Zero zScale collapses cleanly to 0
      expect(computeLightConeHeight(100, 100, 0, 'streetlamp')).toBe(0);
    });
  });

  describe('RND-07: seenFeedbackIds pruning preserves active events', () => {
    it('retains active event IDs while pruning stale IDs when size > 64', () => {
      const seen = new Set<string>();
      for (let i = 1; i <= 70; i += 1) {
        seen.add(String(i));
      }
      const activeIds = [68, 69, 70, 71];
      pruneSeenFeedbackIds(seen, activeIds, 64);

      expect(seen.has('68')).toBe(true);
      expect(seen.has('69')).toBe(true);
      expect(seen.has('70')).toBe(true);
      expect(seen.has('1')).toBe(false);
      expect(seen.has('67')).toBe(false);
      expect(seen.size).toBe(3);
    });

    it('does not prune when seen size is within limit', () => {
      const seen = new Set<string>(['1', '2', '3']);
      pruneSeenFeedbackIds(seen, ['3'], 64);
      expect(seen.size).toBe(3);
    });
  });

  describe('RND-11: computeTrafficLightLensYs alignment across camera pitches', () => {
    it('keeps red, yellow, and green lenses inside housing bounds at zScale = 1.0, 0.3, and 0.0', () => {
      for (const zScale of [1.0, 0.3, 0.0]) {
        const headY = 200 - 46 * zScale;
        const lens = computeTrafficLightLensYs(headY, zScale);

        expect(lens.boxHeight).toBe(Math.max(6, 16 * zScale));
        expect(lens.redY).toBeLessThan(lens.yellowY);
        expect(lens.yellowY).toBeLessThan(lens.greenY);
        expect(lens.redY).toBeGreaterThan(lens.boxTopY);
        expect(lens.greenY).toBeLessThan(lens.boxTopY + lens.boxHeight);
      }

      // At zScale = 1.0, matches classic isometric offsets
      const classic = computeTrafficLightLensYs(-46, 1.0);
      expect(classic.boxHeight).toBe(16);
      expect(classic.redY).toBeCloseTo(-45.48, 2);
      expect(classic.yellowY).toBeCloseTo(-41.0, 2);
      expect(classic.greenY).toBeCloseTo(-36.52, 2);

      // At zScale = 0.3 (< 0.375 clamp threshold), boxHeight clamps to 6 and lenses stay centered in housing
      const steep = computeTrafficLightLensYs(-13.8, 0.3);
      expect(steep.boxHeight).toBe(6);
      expect(steep.yellowY).toBeCloseTo(steep.boxTopY + 3, 5);
    });
  });

  describe('RND-13: Multi-touch 2-finger-to-1-finger transition suppresses accidental steering', () => {
    it('suppresses single-finger steering after 2-finger pinch/orbit until all pointers lift', () => {
      let hadMultiTouch = false;

      // 1 finger down -> steering allowed
      hadMultiTouch = nextHadMultiTouchState(hadMultiTouch, 1);
      expect(hadMultiTouch).toBe(false);
      expect(shouldAllowSinglePointerSteer(1, hadMultiTouch, false, false)).toBe(true);

      // 2nd finger down -> multi-touch engaged, steering blocked
      hadMultiTouch = nextHadMultiTouchState(hadMultiTouch, 2);
      expect(hadMultiTouch).toBe(true);
      expect(shouldAllowSinglePointerSteer(2, hadMultiTouch, false, false)).toBe(false);

      // 1 finger lifted (2 -> 1) -> hadMultiTouch MUST remain true, steering MUST remain blocked
      hadMultiTouch = nextHadMultiTouchState(hadMultiTouch, 1);
      expect(hadMultiTouch).toBe(true);
      expect(shouldAllowSinglePointerSteer(1, hadMultiTouch, false, false)).toBe(false);

      // Last finger lifted (1 -> 0) -> resets hadMultiTouch
      hadMultiTouch = nextHadMultiTouchState(hadMultiTouch, 0);
      expect(hadMultiTouch).toBe(false);

      // Fresh 1-finger gesture -> steering allowed again
      hadMultiTouch = nextHadMultiTouchState(hadMultiTouch, 1);
      expect(hadMultiTouch).toBe(false);
      expect(shouldAllowSinglePointerSteer(1, hadMultiTouch, false, false)).toBe(true);

      // Orbit dragging or map navigation mode always blocks single-finger player steering
      expect(shouldAllowSinglePointerSteer(1, false, true, false)).toBe(false);
      expect(shouldAllowSinglePointerSteer(1, false, false, true)).toBe(false);
    });
  });

  describe('Building rotation stability: exact-angle re-projection for visible buildings', () => {
    it('rebuilds visible buildings on any sub-5° yaw or pitch change to eliminate roof/wall drift', () => {
      const tinyYawDelta = (0.5 * Math.PI) / 180; // 0.5° (well below the 5° Tier-2 bin)
      const tinyPitchDelta = (0.4 * Math.PI) / 180;

      // Visible building immediately rebuilds on tiny yaw or pitch rotation
      expect(
        shouldRebuildBuildingNow(
          true,
          false,
          DEFAULT_YAW,
          DEFAULT_PITCH,
          DEFAULT_YAW + tinyYawDelta,
          DEFAULT_PITCH,
        ),
      ).toBe(true);
      expect(
        shouldRebuildBuildingNow(
          true,
          false,
          DEFAULT_YAW,
          DEFAULT_PITCH,
          DEFAULT_YAW,
          DEFAULT_PITCH + tinyPitchDelta,
        ),
      ).toBe(true);

      // No rebuild when already at exact camera angles
      expect(
        shouldRebuildBuildingNow(true, false, DEFAULT_YAW, DEFAULT_PITCH, DEFAULT_YAW, DEFAULT_PITCH),
      ).toBe(false);

      // Off-screen inactive building defers rebuild until entering view
      expect(
        shouldRebuildBuildingNow(
          false,
          false,
          DEFAULT_YAW,
          DEFAULT_PITCH,
          DEFAULT_YAW + tinyYawDelta,
          DEFAULT_PITCH,
        ),
      ).toBe(false);

      // Active building always rebuilds even if flagged out-of-view
      expect(
        shouldRebuildBuildingNow(
          false,
          true,
          DEFAULT_YAW,
          DEFAULT_PITCH,
          DEFAULT_YAW + tinyYawDelta,
          DEFAULT_PITCH,
        ),
      ).toBe(true);
    });

    it('computes world bounds enclosing all 4 corners and roof elevation across 360° yaw and pitch', () => {
      const yaws = [0, Math.PI * 0.25, Math.PI * 0.75, Math.PI * 1.35, Math.PI * 1.9];
      const pitches = [(20 * Math.PI) / 180, DEFAULT_PITCH, (75 * Math.PI) / 180];
      for (const yaw of yaws) {
        for (const pitch of pitches) {
          const proj = createCameraProjection(yaw, pitch);
          const bounds = computeBuildingWorldBounds(4, 8, 4, 8, proj);
          const corners = [
            tileToWorld(3.5, 3.5, 0, proj),
            tileToWorld(8.5, 3.5, 0, proj),
            tileToWorld(8.5, 8.5, 0, proj),
            tileToWorld(3.5, 8.5, 0, proj),
            tileToWorld(6, 6, 70, proj), // roof ridge peak
          ];
          for (const pt of corners) {
            expect(pt.x).toBeGreaterThanOrEqual(bounds.minX);
            expect(pt.x).toBeLessThanOrEqual(bounds.maxX);
            expect(pt.y).toBeGreaterThanOrEqual(bounds.minY);
            expect(pt.y).toBeLessThanOrEqual(bounds.maxY);
          }
        }
      }
    });
  });

  describe('Spline-aligned urban crosswalks: tangent alignment & sidewalk clearance', () => {
    it('keeps every crosswalk stripe and stop-line vertex strictly inside road asphalt across any curve angle', () => {
      const center = { x: 42, y: 24 };
      const halfWidth = 2.0;
      const maxAllowedLateral = halfWidth - 0.22 + 1e-6;
      const angles = [0, Math.PI / 6, Math.PI / 4, Math.PI / 2, (135 * Math.PI) / 180];

      for (const ang of angles) {
        const ux = Math.cos(ang);
        const uy = Math.sin(ang);
        const nx = -uy;
        const ny = ux;
        const { stripes, stopLine } = computeCrosswalkStripeQuads(
          center,
          { x: ux, y: uy },
          halfWidth,
          -1,
        );

        expect(stripes.length).toBe(6);
        expect(stopLine).not.toBeNull();

        for (const quad of [...stripes, stopLine!]) {
          for (const pt of quad) {
            const dx = pt.x - center.x;
            const dy = pt.y - center.y;
            const lateralDist = Math.abs(dx * nx + dy * ny);
            // Strictly inside road asphalt (never encroaching onto curb at halfWidth + 0.36 or sidewalk at +0.50)
            expect(lateralDist).toBeLessThanOrEqual(maxAllowedLateral);
          }
        }

        // Stripe long edge must be parallel to road tangent (ux, uy)
        const firstStripe = stripes[0]!;
        const edgeDx = firstStripe[1].x - firstStripe[0].x;
        const edgeDy = firstStripe[1].y - firstStripe[0].y;
        const edgeLen = Math.hypot(edgeDx, edgeDy);
        const dotWithTangent = Math.abs((edgeDx / edgeLen) * ux + (edgeDy / edgeLen) * uy);
        expect(dotWithTangent).toBeCloseTo(1, 5);
      }
    });

    it('produces deterministic, bounded, non-uniform organic edge distortion for sidewalks and shoulders', () => {
      const amp = 0.24;
      const samples = new Set<number>();
      for (let i = 0; i < 20; i += 1) {
        const left = computeOrganicEdgeJitter(10 + i * 1.5, 22 + i * 0.7, 1, amp);
        const right = computeOrganicEdgeJitter(10 + i * 1.5, 22 + i * 0.7, -1, amp);
        // Deterministic repeat
        expect(computeOrganicEdgeJitter(10 + i * 1.5, 22 + i * 0.7, 1, amp)).toBe(left);
        // Strictly bounded within [-amp, +amp]
        expect(Math.abs(left)).toBeLessThanOrEqual(amp + 1e-9);
        expect(Math.abs(right)).toBeLessThanOrEqual(amp + 1e-9);
        // Left and right sides have independent organic variety
        expect(left).not.toBe(right);
        samples.add(Math.round(left * 1000));
      }
      expect(samples.size).toBeGreaterThan(10);
      expect(computeOrganicEdgeJitter(5, 5, 1, 0)).toBe(0);
    });

    it('expands visible chunk radius dynamically on zoom-out or shallow pitch while clamping to [1, 3]', () => {
      // Standard mobile close-up view
      expect(computeVisibleChunkRadius(1.1, DEFAULT_PITCH, 390, 844)).toBe(1);
      // Wide desktop zoomed-out or low-pitch view loads wider chunk rings
      expect(computeVisibleChunkRadius(0.55, DEFAULT_PITCH, 1920, 1080)).toBeGreaterThanOrEqual(2);
      expect(computeVisibleChunkRadius(0.45, (18 * Math.PI) / 180, 1920, 1080)).toBe(3);
      // Never exceeds safe cap of 3 or drops below 1, even on malformed inputs
      expect(computeVisibleChunkRadius(0.05, (18 * Math.PI) / 180, 4000, 3000)).toBe(3);
      expect(computeVisibleChunkRadius(Number.NaN, Number.NaN, 800, 600)).toBeGreaterThanOrEqual(1);
    });
  });
});

