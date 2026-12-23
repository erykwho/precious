import { describe, expect, it, vi } from 'vitest';
import { Container, Graphics, Text } from 'pixi.js';
import type { BuildingFootprint, CarState, StreetProp } from '@precious/core';
import {
  createCameraProjection,
  DEFAULT_PITCH,
  DEFAULT_YAW,
  MAX_PITCH,
  MIN_PITCH,
} from '../src/engine/isoMath';
import { computeCharacterPose, projectBodyPoint } from '../src/engine/characterMath';
import {
  computePlayerCarRenderKey,
  invalidatePlayerCarRenderCache,
  renderPlayerCar3D,
} from '../src/engine/vehicleRenderer';
import {
  computeAttachmentZIndex,
  decorateBuildingRoof,
  type BuildingDepthAttachment,
} from '../src/engine/buildingExteriorRenderer';
import {
  createStreetPropVisual,
  updateStreetPropVisualInPlace,
  type AnimatedWaterProp,
} from '../src/engine/streetscapeRenderer';
import {
  computeInteriorAoDirtyKey,
  computeShadowLayerDirtyKey,
  computeWaterLayerDirtyKey,
  computeWeatherOverlayDirtyKey,
  hashStringList,
  resolveChunkDepthCullingTransition,
  resolveChunkTier2Rebuild,
} from '../src/engine/rendererHelpers';

vi.mock('pixi.js', () => {
  class MockContainer {
    public children: unknown[] = [];
    public parent: MockContainer | null = null;
    public zIndex = 0;
    public alpha = 1;
    public visible = true;
    public position = {
      x: 0,
      y: 0,
      set(x: number, y: number) {
        this.x = x;
        this.y = y;
      },
    };
    public addChild(...items: unknown[]) {
      for (const item of items) {
        if (item && typeof item === 'object' && 'parent' in item) {
          (item as { parent: MockContainer | null }).parent = this;
        }
        this.children.push(item);
      }
      return items[0];
    }
    public removeChild(item: unknown) {
      const idx = this.children.indexOf(item);
      if (idx >= 0) {
        this.children.splice(idx, 1);
      }
      if (item && typeof item === 'object' && 'parent' in item) {
        (item as { parent: MockContainer | null }).parent = null;
      }
      return item;
    }
  }
  class MockGraphics extends MockContainer {
    public clearCalls = 0;
    public clear() {
      this.clearCalls += 1;
      return this;
    }
    public poly() {
      return this;
    }
    public rect() {
      return this;
    }
    public roundRect() {
      return this;
    }
    public ellipse() {
      return this;
    }
    public circle() {
      return this;
    }
    public moveTo() {
      return this;
    }
    public lineTo() {
      return this;
    }
    public quadraticCurveTo() {
      return this;
    }
    public bezierCurveTo() {
      return this;
    }
    public arc() {
      return this;
    }
    public fill() {
      return this;
    }
    public stroke() {
      return this;
    }
  }
  class MockTextStyle {}
  class MockText extends MockContainer {
    public text: string;
    public width = 48;
    public height = 12;
    public anchor = {
      x: 0,
      y: 0,
      set(x: number, y: number) {
        this.x = x;
        this.y = y;
      },
    };
    constructor(opts?: { text?: string }) {
      super();
      this.text = opts?.text ?? '';
    }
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

function createBaseCar(overrides?: Partial<CarState>): CarState {
  return {
    tileX: 6,
    tileY: 12,
    x: 6,
    y: 12,
    inCar: false,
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
    wheelSpinPhase: 0,
    surface: 'road',
    controlMode: 'autopilot',
    headlightsOn: false,
    hornTimer: 0,
    seatbeltFastened: false,
    damageZones: { front: 100, rear: 100, left: 100, right: 100, engine: 100, windshield: 100 },
    ...overrides,
  };
}

describe('M3 Renderer Mobile 60fps Performance & Polish', () => {
  describe('RND-08a: Player car dirty-key cache (vehicleRenderer.ts)', () => {
    it('produces identical keys for identical car/camera state and changes on state transitions', () => {
      const base = {
        heading: 0.5,
        steeringAngle: 0,
        wheelSpinPhase: 0,
        pitch: 0,
        roll: 0,
        idleJitterZ: 0,
        headlightsOn: false,
        brakeLightsOn: false,
        reverseLightsOn: false,
        camYaw: DEFAULT_YAW,
        camPitch: DEFAULT_PITCH,
      };
      expect(computePlayerCarRenderKey(base)).toBe(computePlayerCarRenderKey({ ...base }));
      expect(computePlayerCarRenderKey({ ...base, headlightsOn: true })).not.toBe(
        computePlayerCarRenderKey(base),
      );
      expect(computePlayerCarRenderKey({ ...base, brakeLightsOn: true })).not.toBe(
        computePlayerCarRenderKey(base),
      );
      expect(computePlayerCarRenderKey({ ...base, reverseLightsOn: true })).not.toBe(
        computePlayerCarRenderKey(base),
      );
      expect(computePlayerCarRenderKey({ ...base, heading: 1.2 })).not.toBe(
        computePlayerCarRenderKey(base),
      );
      expect(computePlayerCarRenderKey({ ...base, camYaw: DEFAULT_YAW + 0.25 })).not.toBe(
        computePlayerCarRenderKey(base),
      );
      expect(computePlayerCarRenderKey({ ...base, camPitch: DEFAULT_PITCH + 0.2 })).not.toBe(
        computePlayerCarRenderKey(base),
      );
      // NaN safety
      expect(
        computePlayerCarRenderKey({
          ...base,
          heading: Number.NaN,
          pitch: Number.POSITIVE_INFINITY,
          camPitch: Number.NaN,
        }),
      ).not.toContain('NaN');
    });

    it('skips Graphics.clear() on stationary cache hits and redraws on change or invalidation', () => {
      const g = new Graphics() as Graphics & { clearCalls: number };
      const car = createBaseCar();
      const opts = { headlightsOn: false, idleJitterZ: 0, camYaw: DEFAULT_YAW, camPitch: DEFAULT_PITCH };

      // First render: cache miss -> draws
      expect(renderPlayerCar3D(g, car, opts)).toBe(true);
      expect(g.clearCalls).toBe(1);

      // Repeated stationary frames: cache hits -> zero clear() calls
      expect(renderPlayerCar3D(g, car, opts)).toBe(false);
      expect(renderPlayerCar3D(g, car, opts)).toBe(false);
      expect(g.clearCalls).toBe(1);

      // Headlights toggle -> cache miss -> redraws
      expect(renderPlayerCar3D(g, car, { ...opts, headlightsOn: true })).toBe(true);
      expect(g.clearCalls).toBe(2);

      // Camera orbit -> cache miss -> redraws
      expect(
        renderPlayerCar3D(g, car, { ...opts, headlightsOn: true, camYaw: DEFAULT_YAW + 0.5 }),
      ).toBe(true);
      expect(g.clearCalls).toBe(3);

      // Explicit cache invalidation forces redraw on same state
      invalidatePlayerCarRenderCache(g);
      expect(
        renderPlayerCar3D(g, car, { ...opts, headlightsOn: true, camYaw: DEFAULT_YAW + 0.5 }),
      ).toBe(true);
      expect(g.clearCalls).toBe(4);

      // forceRedraw bypasses cache hit
      expect(
        renderPlayerCar3D(g, car, {
          ...opts,
          headlightsOn: true,
          camYaw: DEFAULT_YAW + 0.5,
          forceRedraw: true,
        }),
      ).toBe(true);
      expect(g.clearCalls).toBe(5);
    });
  });

  describe('RND-14: characterMath single CameraProjection pose equivalence', () => {
    it('produces identical projected joint positions to projectBodyPoint across arbitrary yaw/pitch and postures', () => {
      const angles: Array<[number, number]> = [
        [DEFAULT_YAW, DEFAULT_PITCH],
        [Math.PI * 0.75, Math.PI / 4],
        [Math.PI * 1.3, MIN_PITCH],
        [Math.PI * 1.85, MAX_PITCH],
      ];

      for (const [camYaw, camPitch] of angles) {
        const facingAngle = 0.85;
        const lookAngle = 1.1;

        // Standing idle pose
        const standing = computeCharacterPose({
          facingAngle,
          lookAngle,
          gait: 'idle',
          stridePhase: 0,
          bodyLean: 0.25,
          isSeated: false,
          isDead: false,
          hasUmbrella: false,
          hasShoppingBag: false,
          speechMode: 'none',
          castShadowActive: true,
          camYaw,
          camPitch,
        });
        const expectedHead = projectBodyPoint(0.25 * 3.6, 0, 42.2, facingAngle, camYaw, camPitch);
        expect(standing.headCenter.sx).toBeCloseTo(expectedHead.sx, 10);
        expect(standing.headCenter.sy).toBeCloseTo(expectedHead.sy, 10);
        expect(standing.headCenter.depth).toBeCloseTo(expectedHead.depth, 10);

        const expectedEyeDelta = projectBodyPoint(2.5, -1.0, 0.35, lookAngle, camYaw, camPitch);
        expect(standing.leftEye.sx).toBeCloseTo(standing.headCenter.sx + expectedEyeDelta.sx, 10);
        expect(standing.leftEye.sy).toBeCloseTo(standing.headCenter.sy + expectedEyeDelta.sy, 10);

        // Lying posture
        const lying = computeCharacterPose({
          facingAngle,
          lookAngle,
          gait: 'idle',
          stridePhase: 0,
          bodyLean: 0,
          isSeated: false,
          posture: 'lying',
          isDead: false,
          hasUmbrella: false,
          hasShoppingBag: false,
          speechMode: 'none',
          castShadowActive: false,
          camYaw,
          camPitch,
        });
        const expectedLyingHead = projectBodyPoint(17.6, 0, 12.6, facingAngle, camYaw, camPitch);
        expect(lying.headCenter.sx).toBeCloseTo(expectedLyingHead.sx, 10);
        expect(lying.headCenter.sy).toBeCloseTo(expectedLyingHead.sy, 10);
      }
    });
  });

  describe('M2 Polish: computeAttachmentZIndex empty sortPoints guard & signboard Text reuse', () => {
    it('returns attachment.bias when sortPoints is empty instead of +/-Infinity', () => {
      const proj = createCameraProjection(DEFAULT_YAW, DEFAULT_PITCH);
      const maxAtt: BuildingDepthAttachment = {
        container: new Container(),
        sortPoints: [],
        bias: 7.5,
        fadesWithRoof: true,
        sortMode: 'max',
      };
      const minAtt: BuildingDepthAttachment = {
        container: new Container(),
        sortPoints: [],
        bias: 3.25,
        fadesWithRoof: false,
        sortMode: 'min',
      };
      expect(computeAttachmentZIndex(maxAtt, proj)).toBe(7.5);
      expect(computeAttachmentZIndex(minAtt, proj)).toBe(3.25);
    });

    it('reuses existing signboard Text node in decorateBuildingRoof across camera orbits', () => {
      const building: BuildingFootprint = {
        id: 'market_test',
        kind: 'market_building',
        name: 'Mercado',
        cityId: 'vila_aurora',
        minTx: 10,
        maxTx: 13,
        minTy: 10,
        maxTy: 13,
        doorTile: { tx: 11, ty: 14 },
        palette: 'terracotta',
      };
      const proj1 = createCameraProjection(DEFAULT_YAW, DEFAULT_PITCH);
      const proj2 = createCameraProjection(DEFAULT_YAW + 0.5, DEFAULT_PITCH + 0.2);

      const roof1 = new Container();
      const firstSign = decorateBuildingRoof(
        roof1,
        building,
        'vila_aurora',
        {},
        undefined,
        undefined,
        proj1,
        [],
      );
      expect(firstSign).toBeInstanceOf(Text);

      const roof2 = new Container();
      const secondSign = decorateBuildingRoof(
        roof2,
        building,
        'vila_aurora',
        {},
        undefined,
        undefined,
        proj2,
        [],
        firstSign,
      );
      expect(secondSign).toBe(firstSign);
    });
  });

  describe('RND-03: Off-screen chunk depthItems culling transitions', () => {
    it('transitions cleanly between hide, show, and noop while protecting chunks with activeBuilding', () => {
      expect(resolveChunkDepthCullingTransition(true, false, false)).toBe('hide');
      expect(resolveChunkDepthCullingTransition(false, false, false)).toBe('noop');
      expect(resolveChunkDepthCullingTransition(false, true, false)).toBe('show');
      expect(resolveChunkDepthCullingTransition(true, true, false)).toBe('noop');
      // Active building protects chunk even when bounds are out of view
      expect(resolveChunkDepthCullingTransition(true, false, true)).toBe('noop');
      expect(resolveChunkDepthCullingTransition(false, false, true)).toBe('show');
    });
  });

  describe('RND-04: Tier-2 off-screen deferral & in-place street prop updates', () => {
    it('defers Tier-2 rebuilds for off-screen chunks and flushes immediately when entering view', () => {
      // Off-screen chunk crossing 5° bin -> defers and marks tier2Dirty
      expect(resolveChunkTier2Rebuild(false, false, true, false)).toEqual({
        runNow: false,
        nextTier2Dirty: true,
      });
      // Still off-screen on subsequent frames -> stays deferred
      expect(resolveChunkTier2Rebuild(false, true, false, false)).toEqual({
        runNow: false,
        nextTier2Dirty: true,
      });
      // Enters view later with camera already settled -> runs immediately and clears dirty
      expect(resolveChunkTier2Rebuild(true, true, false, false)).toEqual({
        runNow: true,
        nextTier2Dirty: false,
      });
      // On-screen chunk with no bin change / no settle flush / not dirty -> skips
      expect(resolveChunkTier2Rebuild(true, false, false, false)).toEqual({
        runNow: false,
        nextTier2Dirty: false,
      });
    });

    it('updates directional 3D props, welcome_sign, pond, and fountain in-place without recreating nodes', () => {
      const proj1 = createCameraProjection(DEFAULT_YAW, DEFAULT_PITCH);
      const proj2 = createCameraProjection(DEFAULT_YAW + 0.6, DEFAULT_PITCH + 0.15);

      // 1. Directional Graphics prop (bench)
      const benchProp: StreetProp = {
        id: 'bench_1',
        kind: 'bench',
        tx: 12,
        ty: 14,
        facing: 'S',
        blocksMovement: true,
        interactive: true,
        label: 'Banco',
        cityId: 'vila_aurora',
      };
      const benchVisual = createStreetPropVisual(benchProp, undefined, undefined, proj1) as Graphics & {
        clearCalls: number;
      };
      expect(benchVisual).toBeInstanceOf(Graphics);
      expect(updateStreetPropVisualInPlace(benchVisual, benchProp, undefined, proj2)).toBe(true);
      expect(benchVisual.clearCalls).toBe(1);

      // 2. welcome_sign reuses Container, Graphics, and both Text children without re-creating Text
      const signProp: StreetProp = {
        id: 'sign_1',
        kind: 'welcome_sign',
        tx: 20,
        ty: 10,
        facing: 'S',
        blocksMovement: false,
        interactive: false,
        label: 'Placa',
        cityId: 'porto_sol',
      };
      const signVisual = createStreetPropVisual(signProp, undefined, undefined, proj1) as Container;
      const origSubText = signVisual.children[1];
      const origTitleText = signVisual.children[2];
      expect(origSubText).toBeInstanceOf(Text);
      expect(origTitleText).toBeInstanceOf(Text);
      expect(updateStreetPropVisualInPlace(signVisual, signProp, undefined, proj2)).toBe(true);
      expect(signVisual.children[1]).toBe(origSubText);
      expect(signVisual.children[2]).toBe(origTitleText);

      // 3. pond & fountain reuse layers and register AnimatedWaterProp descriptors
      const pondProp: StreetProp = {
        id: 'pond_1',
        kind: 'pond',
        tx: 30,
        ty: 30,
        facing: 'S',
        blocksMovement: true,
        interactive: false,
        label: 'Lago',
        cityId: 'serra_verde',
      };
      const waterProps: AnimatedWaterProp[] = [];
      const pondVisual = createStreetPropVisual(pondProp, undefined, waterProps, proj1) as Container;
      expect(waterProps.length).toBe(1);
      waterProps.length = 0;
      expect(updateStreetPropVisualInPlace(pondVisual, pondProp, waterProps, proj2)).toBe(true);
      expect(waterProps.length).toBe(1);
      expect(waterProps[0]!.overlay).toBe(pondVisual.children[1]);

      // 4. fountain reuses baseG and waterOverlay in-place
      const fountainProp: StreetProp = {
        id: 'fountain_1',
        kind: 'fountain',
        tx: 16,
        ty: 16,
        facing: 'S',
        blocksMovement: true,
        interactive: false,
        label: 'Fonte',
        cityId: 'vila_aurora',
      };
      waterProps.length = 0;
      const fountainVisual = createStreetPropVisual(
        fountainProp,
        undefined,
        waterProps,
        proj1,
      ) as Container;
      expect(waterProps.length).toBe(1);
      waterProps.length = 0;
      expect(updateStreetPropVisualInPlace(fountainVisual, fountainProp, waterProps, proj2)).toBe(
        true,
      );
      expect(waterProps.length).toBe(1);
      expect(waterProps[0]!.overlay).toBe(fountainVisual.children[1]);
    });
  });

  describe('RND-08b: Overlay dirty-key helpers (weather, shadows, interior AO, water)', () => {
    it('produces stable keys when paused/idle and invalidates on relevant state changes', () => {
      // Weather
      expect(computeWeatherOverlayDirtyKey('clear', 0, 800, 600, false)).toBe('clear');
      expect(computeWeatherOverlayDirtyKey('overcast', 12, 800, 600, true)).toBe('clear');
      const rain1 = computeWeatherOverlayDirtyKey('rain', 1.5, 800, 600, false);
      const rain2 = computeWeatherOverlayDirtyKey('rain', 1.5, 800, 600, false);
      const rainMoved = computeWeatherOverlayDirtyKey('rain', 1.6, 800, 600, false);
      const rainIndoor = computeWeatherOverlayDirtyKey('rain', 1.5, 800, 600, true);
      expect(rain1).toBe(rain2);
      expect(rain1).not.toBe(rainMoved);
      expect(rain1).not.toBe(rainIndoor);

      // Shadows
      const shadowBase = {
        active: true,
        dxPerUnit: 0.4,
        dyPerUnit: 0.2,
        alpha: 0.32,
        color: 0x0f172a,
        activeBuildingId: null,
        chunksVersion: 1,
        viewMinX: -400,
        viewMaxX: 400,
        viewMinY: -300,
        viewMaxY: 300,
        playerX: 6,
        playerY: 9,
        playerInCar: false,
        carX: 6,
        carY: 12,
        carHeading: 0,
        npcsHash: 12345,
        eventNpcKey: '',
      };
      expect(computeShadowLayerDirtyKey({ ...shadowBase, active: false })).toBe('inactive');
      expect(computeShadowLayerDirtyKey(shadowBase)).toBe(
        computeShadowLayerDirtyKey({ ...shadowBase }),
      );
      expect(computeShadowLayerDirtyKey({ ...shadowBase, playerX: 6.2 })).not.toBe(
        computeShadowLayerDirtyKey(shadowBase),
      );
      expect(computeShadowLayerDirtyKey({ ...shadowBase, chunksVersion: 2 })).not.toBe(
        computeShadowLayerDirtyKey(shadowBase),
      );

      // Interior AO
      const aoBase = {
        activeBuildingId: 'player_home',
        chunksVersion: 1,
        playerX: 6,
        playerY: 6,
        playerTileX: 6,
        playerTileY: 6,
        camYaw: DEFAULT_YAW,
        camPitch: DEFAULT_PITCH,
        visibleHash: hashStringList(['6,6', '6,7']),
        exploredCount: 10,
        litRoomsHash: hashStringList(['player_home:bedroom']),
        openDoorsHash: hashStringList(['6,8:north']),
      };
      expect(computeInteriorAoDirtyKey({ ...aoBase, activeBuildingId: null })).toBe('none');
      expect(computeInteriorAoDirtyKey(aoBase)).toBe(computeInteriorAoDirtyKey({ ...aoBase }));
      expect(
        computeInteriorAoDirtyKey({ ...aoBase, openDoorsHash: hashStringList([]) }),
      ).not.toBe(computeInteriorAoDirtyKey(aoBase));
      expect(computeInteriorAoDirtyKey({ ...aoBase, camYaw: DEFAULT_YAW + 0.1 })).not.toBe(
        computeInteriorAoDirtyKey(aoBase),
      );

      // Water
      const waterBase = {
        waterTime: 3.5,
        weatherKind: 'clear',
        weatherIntensity: 0,
        weatherTime: 0,
        wetness: 0,
        paletteBase: 0x0ea5e9,
        paletteHighlight: 0xe0f2fe,
        chunksVersion: 1,
        gMinX: -300,
        gMaxX: 300,
        gMinY: -300,
        gMaxY: 300,
        vMinX: -300,
        vMaxX: 300,
        vMinY: -300,
        vMaxY: 300,
        camYaw: DEFAULT_YAW,
        camPitch: DEFAULT_PITCH,
      };
      expect(computeWaterLayerDirtyKey(waterBase)).toBe(
        computeWaterLayerDirtyKey({ ...waterBase }),
      );
      expect(computeWaterLayerDirtyKey({ ...waterBase, waterTime: 3.6 })).not.toBe(
        computeWaterLayerDirtyKey(waterBase),
      );
      expect(computeWaterLayerDirtyKey({ ...waterBase, camPitch: DEFAULT_PITCH + 0.1 })).not.toBe(
        computeWaterLayerDirtyKey(waterBase),
      );
    });
  });
});
