import { Container, Graphics, Sprite, Texture } from 'pixi.js';
import {
  roomKey,
  tileKey,
  type BuildingFootprint,
  type BuildingKind,
  type Chunk,
  type GameSnapshot,
  type ParkedVehicle,
  type RoomKind,
  type StreetProp,
  type WeatherKind,
} from '@precious/core';
import type { BakedLightingTextures } from '../assets/proceduralMaterials';
import { hash01 } from '../assets/proceduralMaterials';
import {
  DEFAULT_PROJECTION,
  isNormalFacingCamera,
  tileDepth,
  tileToWorld,
  type CameraProjection,
} from './isoMath';
import { isoLocal } from './streetscapeRenderer';
import {
  computeAtmosphericMist,
  computeCloudShadowAlpha,
  type CastShadowParams,
} from './lightingMath';
import {
  VEHICLE_SPECS,
  cardinalFacingToHeading,
  getVehicleFootprintCorners,
} from './vehicleMath';

export interface ViewBounds {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

// ---------------------------------------------------------------------------
// 1. Zero-Allocation Pooled Additive Light Sprite Manager
// ---------------------------------------------------------------------------

export class LightSpritePool {
  public readonly container = new Container();
  public readonly windowPaneGraphics = new Graphics();
  private readonly pool: Sprite[] = [];
  private activeCount = 0;
  private prevActiveCount = 0;

  constructor(initialCapacity = 160, includeWindowPanes = true) {
    if (includeWindowPanes) {
      this.windowPaneGraphics.blendMode = 'add';
      this.container.addChild(this.windowPaneGraphics);
    }
    for (let i = 0; i < initialCapacity; i += 1) {
      this.pool.push(this.createPooledSprite());
    }
  }

  private createPooledSprite(): Sprite {
    const s = new Sprite(Texture.WHITE);
    s.blendMode = 'add';
    s.visible = false;
    this.container.addChild(s);
    return s;
  }

  public beginFrame(): void {
    this.windowPaneGraphics.clear();
    this.activeCount = 0;
  }

  public emit(
    texture: Texture,
    x: number,
    y: number,
    width: number,
    height: number,
    tint: number,
    alpha: number,
    anchorX = 0.5,
    anchorY = 0.5,
    rotation = 0,
  ): void {
    if (alpha <= 0.004) {
      return;
    }
    let s = this.pool[this.activeCount];
    if (!s) {
      s = this.createPooledSprite();
      this.pool.push(s);
    }
    this.activeCount += 1;
    if (s.texture !== texture) {
      s.texture = texture;
    }
    s.anchor.set(anchorX, anchorY);
    s.position.set(x, y);
    s.width = width;
    s.height = height;
    s.tint = tint;
    s.alpha = alpha;
    s.rotation = rotation;
    s.visible = true;
  }

  public endFrame(): void {
    for (let i = this.activeCount; i < this.prevActiveCount; i += 1) {
      const s = this.pool[i];
      if (s) {
        s.visible = false;
      }
    }
    this.prevActiveCount = this.activeCount;
  }

  public clearReferences(): void {
    this.pool.length = 0;
    this.activeCount = 0;
    this.prevActiveCount = 0;
  }

  public destroy(): void {
    // Do NOT pass texture: true — textures belong to singleton SpriteAtlas
    this.clearReferences();
    this.container.destroy({ children: true });
  }
}

// ---------------------------------------------------------------------------
// 2. Drifting Cloud Shadows & Dawn/Rain Atmospheric Mist
// ---------------------------------------------------------------------------

interface CloudSeed {
  baseX: number;
  baseY: number;
  scaleX: number;
  scaleY: number;
  speedMul: number;
  alphaMul: number;
}

const CLOUD_COUNT = 16;
const CLOUD_SPAN_X = 6400;
const CLOUD_SPAN_Y = 3400;
const MIST_BAND_COUNT = 4;

export class AtmosphereSystem {
  public readonly cloudShadowLayer = new Container();
  public readonly mistLayer = new Container();
  private readonly cloudSprites: Sprite[] = [];
  private readonly cloudSeeds: CloudSeed[] = [];
  private readonly mistSprites: Sprite[] = [];
  private cloudTime = 0;
  private bound = false;

  public init(textures: BakedLightingTextures): void {
    if (this.bound) {
      return;
    }
    this.bound = true;

    for (let i = 0; i < CLOUD_COUNT; i += 1) {
      const s = new Sprite(textures.cloud_shadow_soft);
      s.anchor.set(0.5, 0.5);
      s.tint = 0x0f172a;
      s.visible = false;
      this.cloudShadowLayer.addChild(s);
      this.cloudSprites.push(s);

      const scaleBase = 2.2 + hash01(i, 17, 0x434c4431) * 1.65;
      this.cloudSeeds.push({
        baseX: hash01(i, 23, 0x434c4432) * CLOUD_SPAN_X,
        baseY: hash01(i, 37, 0x434c4433) * CLOUD_SPAN_Y,
        scaleX: scaleBase,
        scaleY: scaleBase * (0.82 + hash01(i, 41, 0x434c4434) * 0.28),
        speedMul: 0.78 + hash01(i, 53, 0x434c4435) * 0.44,
        alphaMul: 0.72 + hash01(i, 61, 0x434c4436) * 0.28,
      });
    }

    for (let i = 0; i < MIST_BAND_COUNT; i += 1) {
      const s = new Sprite(textures.mist_band_soft);
      s.anchor.set(0.5, 0.5);
      s.visible = false;
      this.mistLayer.addChild(s);
      this.mistSprites.push(s);
    }
  }

  public update(
    dtSeconds: number,
    isRunning: boolean,
    speed: number,
    hour: number,
    nightFactor: number,
    weatherKind: WeatherKind,
    weatherIntensity: number,
    isIndoors: boolean,
    viewBounds: ViewBounds,
    screenW: number,
    screenH: number,
  ): void {
    if (!this.bound) {
      return;
    }

    // INV-SIM-01: drift strictly when simulation is running and player is alive
    if (isRunning && speed > 0) {
      this.cloudTime += dtSeconds * Math.min(speed, 2);
    }

    // 1. World-space drifting cloud shadows
    const cloudAlpha = computeCloudShadowAlpha(nightFactor, weatherKind, isIndoors);
    if (cloudAlpha <= 0.004) {
      this.cloudShadowLayer.visible = false;
    } else {
      this.cloudShadowLayer.visible = true;
      const pad = 420;
      const minX = viewBounds.minX - pad;
      const maxX = viewBounds.maxX + pad;
      const minY = viewBounds.minY - pad;
      const maxY = viewBounds.maxY + pad;

      for (let i = 0; i < CLOUD_COUNT; i += 1) {
        const seed = this.cloudSeeds[i]!;
        const sprite = this.cloudSprites[i]!;
        const wx =
          ((((seed.baseX + this.cloudTime * 14 * seed.speedMul) % CLOUD_SPAN_X) + CLOUD_SPAN_X) %
            CLOUD_SPAN_X) -
          CLOUD_SPAN_X * 0.5;
        const wy =
          (((seed.baseY + this.cloudTime * 5.2 * seed.speedMul) % CLOUD_SPAN_Y) + CLOUD_SPAN_Y) %
          CLOUD_SPAN_Y;

        if (wx < minX || wx > maxX || wy < minY || wy > maxY) {
          sprite.visible = false;
          continue;
        }
        sprite.visible = true;
        sprite.position.set(wx, wy);
        sprite.scale.set(seed.scaleX, seed.scaleY);
        sprite.alpha = cloudAlpha * seed.alphaMul;
      }
    }

    // 2. Screen-space soft dawn & rain/storm atmospheric mist bands
    const mist = computeAtmosphericMist(hour, weatherKind, weatherIntensity, isIndoors);
    if (!mist.active) {
      this.mistLayer.visible = false;
    } else {
      this.mistLayer.visible = true;
      const bandYs = [0.14, 0.30, 0.74, 0.90] as const;
      const bandAlphas = [0.92, 0.62, 0.68, 0.95] as const;
      for (let i = 0; i < MIST_BAND_COUNT; i += 1) {
        const s = this.mistSprites[i]!;
        const driftSpan = screenW + 320;
        const rawX = i * 0.27 * driftSpan + this.cloudTime * (8 + i * 3.2);
        const wrappedX = ((rawX % driftSpan) + driftSpan) % driftSpan;
        const sx = wrappedX - 160;
        const sy = screenH * bandYs[i]!;
        s.visible = true;
        s.position.set(sx, sy);
        s.width = Math.max(screenW * 1.15, 540);
        s.height = Math.max(screenH * 0.24, 140);
        s.tint = mist.color;
        s.alpha = mist.alpha * bandAlphas[i]!;
      }
    }
  }

  public clearReferences(): void {
    this.cloudSprites.length = 0;
    this.cloudSeeds.length = 0;
    this.mistSprites.length = 0;
    this.bound = false;
  }
}

// ---------------------------------------------------------------------------
// 3. Dynamic Shadow Casters & Extraction Helpers (Precomputed Once per Chunk)
// ---------------------------------------------------------------------------

export interface BuildingBoundarySegment {
  ax: number;
  ay: number;
  bx: number;
  by: number;
  nx: number;
  ny: number;
}

export interface BuildingShadowCaster {
  buildingId: string;
  heightScale: number;
  worldBounds: ViewBounds;
  isRectangular: boolean;
  /** World-space corners [NW, NE, SE, SW] for rectangular fast-path */
  corners: [number, number, number, number, number, number, number, number];
  /** Outer boundary segments for L/U/T non-rectangular footprints */
  segments: BuildingBoundarySegment[];
  /** Optional gas station canopy shadow corners [NW, NE, SE, SW] */
  canopyCorners: [number, number, number, number, number, number, number, number] | null;
}

export type PropShadowShape = 'canopy' | 'pine' | 'pole' | 'box';

export interface PropShadowCaster {
  x: number;
  y: number;
  heightScale: number;
  radiusX: number;
  radiusY: number;
  shape: PropShadowShape;
}

export interface ParkedVehicleShadowCaster {
  x: number;
  y: number;
  heightScale: number;
  /** Precomputed base corners [flX, flY, frX, frY, brX, brY, blX, blY] */
  corners: [number, number, number, number, number, number, number, number];
}

export interface InteriorAoEdge {
  tx: number;
  ty: number;
  side: 'north' | 'west';
  buildingId: string;
  ownKey: string;
  neighborKey: string;
  ownHasRoom: boolean;
  neighborHasRoom: boolean;
  ownRoomKey: string | null;
  neighborRoomKey: string | null;
  isExterior: boolean;
  outNx: number;
  outNy: number;
}

const BUILDING_HEIGHT_SCALE: Record<BuildingKind, number> = {
  player_home: 0.95,
  neighbor_house: 0.95,
  market_building: 1.05,
  cafe: 1.05,
  bakery: 1.05,
  clinic: 1.05,
  bookstore: 1.05,
  work_building: 1.22,
  office_plaza: 1.22,
  civic_hall: 1.32,
  gas_station: 0.92,
};

export function extractBuildingShadowCasters(
  buildings: ReadonlyArray<BuildingFootprint>,
  chunkRooms: Record<string, RoomKind>,
): BuildingShadowCaster[] {
  const casters: BuildingShadowCaster[] = [];

  for (const b of buildings) {
    let hasRooms = false;
    let occupiedCount = 0;
    const totalCells = (b.maxTx - b.minTx + 1) * (b.maxTy - b.minTy + 1);

    for (let ty = b.minTy; ty <= b.maxTy; ty += 1) {
      for (let tx = b.minTx; tx <= b.maxTx; tx += 1) {
        if (chunkRooms[tileKey(tx, ty)] !== undefined) {
          hasRooms = true;
          occupiedCount += 1;
        }
      }
    }

    const isOccupied = (tx: number, ty: number): boolean =>
      tx >= b.minTx &&
      tx <= b.maxTx &&
      ty >= b.minTy &&
      ty <= b.maxTy &&
      (!hasRooms || chunkRooms[tileKey(tx, ty)] !== undefined);

    const nw = tileToWorld(b.minTx - 0.5, b.minTy - 0.5);
    const ne = tileToWorld(b.maxTx + 0.5, b.minTy - 0.5);
    const se = tileToWorld(b.maxTx + 0.5, b.maxTy + 0.5);
    const sw = tileToWorld(b.minTx - 0.5, b.maxTy + 0.5);

    const isRectangular = !hasRooms || occupiedCount === totalCells;
    const segments: BuildingBoundarySegment[] = [];

    if (!isRectangular) {
      for (let ty = b.minTy; ty <= b.maxTy; ty += 1) {
        for (let tx = b.minTx; tx <= b.maxTx; tx += 1) {
          if (!isOccupied(tx, ty)) continue;
          const c = tileToWorld(tx, ty);
          if (!isOccupied(tx + 1, ty)) {
            const p0 = isoLocal(c.x, c.y, 0.5, -0.5, 0);
            const p1 = isoLocal(c.x, c.y, 0.5, 0.5, 0);
            segments.push({ ax: p0[0], ay: p0[1], bx: p1[0], by: p1[1], nx: 1, ny: 0 });
          }
          if (!isOccupied(tx - 1, ty)) {
            const p0 = isoLocal(c.x, c.y, -0.5, -0.5, 0);
            const p1 = isoLocal(c.x, c.y, -0.5, 0.5, 0);
            segments.push({ ax: p0[0], ay: p0[1], bx: p1[0], by: p1[1], nx: -1, ny: 0 });
          }
          if (!isOccupied(tx, ty + 1)) {
            const p0 = isoLocal(c.x, c.y, -0.5, 0.5, 0);
            const p1 = isoLocal(c.x, c.y, 0.5, 0.5, 0);
            segments.push({ ax: p0[0], ay: p0[1], bx: p1[0], by: p1[1], nx: 0, ny: 1 });
          }
          if (!isOccupied(tx, ty - 1)) {
            const p0 = isoLocal(c.x, c.y, -0.5, -0.5, 0);
            const p1 = isoLocal(c.x, c.y, 0.5, -0.5, 0);
            segments.push({ ax: p0[0], ay: p0[1], bx: p1[0], by: p1[1], nx: 0, ny: -1 });
          }
        }
      }
    }

    let canopyCorners: [number, number, number, number, number, number, number, number] | null =
      null;
    let maxYBound = se.y;
    if (b.kind === 'gas_station' && b.exterior?.hasCanopy) {
      const cnw = tileToWorld(b.minTx - 0.55, b.maxTy + 0.6);
      const cne = tileToWorld(b.maxTx + 0.55, b.maxTy + 0.6);
      const cse = tileToWorld(b.maxTx + 0.55, b.maxTy + 2.35);
      const csw = tileToWorld(b.minTx - 0.55, b.maxTy + 2.35);
      canopyCorners = [cnw.x, cnw.y, cne.x, cne.y, cse.x, cse.y, csw.x, csw.y];
      maxYBound = Math.max(maxYBound, cse.y);
    }

    casters.push({
      buildingId: b.id,
      heightScale: BUILDING_HEIGHT_SCALE[b.kind] ?? 1.0,
      worldBounds: {
        minX: sw.x - 16,
        maxX: ne.x + 16,
        minY: nw.y - 16,
        maxY: maxYBound + 16,
      },
      isRectangular,
      corners: [nw.x, nw.y, ne.x, ne.y, se.x, se.y, sw.x, sw.y],
      segments,
      canopyCorners,
    });
  }

  return casters;
}

export function extractPropShadowCasters(
  streetProps: ReadonlyArray<StreetProp> | undefined,
  buildings: ReadonlyArray<BuildingFootprint>,
): PropShadowCaster[] {
  const casters: PropShadowCaster[] = [];

  let treeCount = 0;
  for (const prop of streetProps ?? []) {
    if (
      prop.kind === 'park_tree' ||
      prop.kind === 'flowering_tree' ||
      prop.kind === 'pine_tree' ||
      prop.kind === 'oak_tree' ||
      prop.kind === 'birch_tree'
    ) {
      treeCount += 1;
    }
  }
  // In dense woodland chunks (> 32 trees), stride canopy shadow casters so mobile shadow pass stays fast
  const treeStride = treeCount > 64 ? 3 : treeCount > 32 ? 2 : 1;
  let treeSeen = 0;

  for (const prop of streetProps ?? []) {
    const pos = tileToWorld(prop.tx, prop.ty);
    switch (prop.kind) {
      case 'park_tree':
      case 'flowering_tree':
        if (treeSeen++ % treeStride === 0) {
          casters.push({ x: pos.x, y: pos.y, heightScale: 0.78, radiusX: 16, radiusY: 8, shape: 'canopy' });
        }
        break;
      case 'oak_tree':
        if (treeSeen++ % treeStride === 0) {
          casters.push({ x: pos.x, y: pos.y, heightScale: 0.86, radiusX: 19, radiusY: 9.5, shape: 'canopy' });
        }
        break;
      case 'birch_tree':
        if (treeSeen++ % treeStride === 0) {
          casters.push({ x: pos.x, y: pos.y, heightScale: 0.80, radiusX: 13, radiusY: 6.5, shape: 'canopy' });
        }
        break;
      case 'pine_tree':
        if (treeSeen++ % treeStride === 0) {
          casters.push({ x: pos.x, y: pos.y, heightScale: 0.88, radiusX: 11, radiusY: 6, shape: 'pine' });
        }
        break;
      case 'power_pole':
        casters.push({ x: pos.x, y: pos.y, heightScale: 1.05, radiusX: 4, radiusY: 2.2, shape: 'pole' });
        break;
      case 'streetlamp':
        casters.push({ x: pos.x, y: pos.y, heightScale: 0.85, radiusX: 3.5, radiusY: 2, shape: 'pole' });
        break;
      case 'lantern_post':
        casters.push({ x: pos.x, y: pos.y, heightScale: 0.68, radiusX: 3.2, radiusY: 1.8, shape: 'pole' });
        break;
      case 'street_sign':
        casters.push({ x: pos.x, y: pos.y, heightScale: 0.62, radiusX: 3, radiusY: 1.6, shape: 'pole' });
        break;
      case 'traffic_sign':
        casters.push({ x: pos.x, y: pos.y, heightScale: 0.52, radiusX: 2.6, radiusY: 1.5, shape: 'pole' });
        break;
      case 'traffic_light':
        casters.push({ x: pos.x, y: pos.y, heightScale: 0.9, radiusX: 3.8, radiusY: 2.0, shape: 'pole' });
        break;
      case 'gazebo':
        casters.push({ x: pos.x, y: pos.y, heightScale: 0.80, radiusX: 24, radiusY: 12, shape: 'box' });
        break;
      case 'bus_stop':
        casters.push({ x: pos.x, y: pos.y, heightScale: 0.60, radiusX: 18, radiusY: 9, shape: 'box' });
        break;
      case 'welcome_sign':
        casters.push({ x: pos.x, y: pos.y, heightScale: 0.65, radiusX: 14, radiusY: 6, shape: 'box' });
        break;
      case 'notice_board':
        casters.push({ x: pos.x, y: pos.y, heightScale: 0.55, radiusX: 10, radiusY: 5, shape: 'box' });
        break;
      case 'fuel_pump':
        casters.push({ x: pos.x, y: pos.y, heightScale: 0.52, radiusX: 8, radiusY: 4.5, shape: 'box' });
        break;
      case 'vending_machine':
        casters.push({ x: pos.x, y: pos.y, heightScale: 0.50, radiusX: 8, radiusY: 4.5, shape: 'box' });
        break;
      case 'atm':
        casters.push({ x: pos.x, y: pos.y, heightScale: 0.48, radiusX: 7, radiusY: 4, shape: 'box' });
        break;
      case 'fountain':
        casters.push({ x: pos.x, y: pos.y, heightScale: 0.45, radiusX: 18, radiusY: 9, shape: 'box' });
        break;
      case 'dumpster':
        casters.push({ x: pos.x, y: pos.y, heightScale: 0.34, radiusX: 13, radiusY: 6.5, shape: 'box' });
        break;
      default:
        break;
    }
  }

  // Also include ornamental front-yard trees on residential lots
  for (const b of buildings) {
    if (b.style?.gardenStyle === 'trees') {
      const leftYard = tileToWorld(b.minTx, b.maxTy + 1);
      casters.push({
        x: leftYard.x,
        y: leftYard.y,
        heightScale: 0.52,
        radiusX: 10,
        radiusY: 5,
        shape: 'canopy',
      });
    }
  }

  return casters;
}

export function extractParkedVehicleCasters(
  vehicles: ReadonlyArray<ParkedVehicle> | undefined,
): ParkedVehicleShadowCaster[] {
  const casters: ParkedVehicleShadowCaster[] = [];
  for (const v of vehicles ?? []) {
    const pos = tileToWorld(v.tx, v.ty);
    const spec = VEHICLE_SPECS[v.kind];
    const heading = cardinalFacingToHeading(v.facing);
    const corners = getVehicleFootprintCorners(pos.x, pos.y, heading, v.kind);

    casters.push({
      x: pos.x,
      y: pos.y,
      heightScale: spec.shadowHeightScale,
      corners,
    });
  }
  return casters;
}

export function extractInteriorAoEdges(
  edges: ReadonlyArray<{
    tx: number;
    ty: number;
    side: 'north' | 'west';
    buildingId: string | null;
    isExterior: boolean;
    outNx: number;
    outNy: number;
  }>,
  chunkRooms: Record<string, RoomKind>,
): InteriorAoEdge[] {
  const result: InteriorAoEdge[] = [];
  for (const e of edges) {
    if (!e.buildingId) continue;
    const ownKey = tileKey(e.tx, e.ty);
    const neighborKey =
      e.side === 'north' ? tileKey(e.tx, e.ty - 1) : tileKey(e.tx - 1, e.ty);
    const ownRoom = chunkRooms[ownKey];
    const neighborRoom = chunkRooms[neighborKey];
    if (ownRoom === undefined && neighborRoom === undefined) {
      continue;
    }
    result.push({
      tx: e.tx,
      ty: e.ty,
      side: e.side,
      buildingId: e.buildingId,
      ownKey,
      neighborKey,
      ownHasRoom: ownRoom !== undefined,
      neighborHasRoom: neighborRoom !== undefined,
      ownRoomKey: ownRoom !== undefined ? roomKey(e.buildingId, ownRoom) : null,
      neighborRoomKey: neighborRoom !== undefined ? roomKey(e.buildingId, neighborRoom) : null,
      isExterior: e.isExterior,
      outNx: e.outNx,
      outNy: e.outNy,
    });
  }
  return result;
}

// ---------------------------------------------------------------------------
// 4. Dynamic Shadow & Interior Contact AO Rendering
// ---------------------------------------------------------------------------

export interface ShadowChunkData {
  chunk: Chunk;
  worldBounds: ViewBounds;
  groundBounds?: ViewBounds;
  buildingShadowCasters: BuildingShadowCaster[];
  propShadowCasters: PropShadowCaster[];
  parkedVehicleCasters: ParkedVehicleShadowCaster[];
  interiorAoEdges: InteriorAoEdge[];
  hasBuilding(buildingId: string): boolean;
}

function boundsOverlap(a: ViewBounds, b: ViewBounds): boolean {
  return a.maxX >= b.minX && a.minX <= b.maxX && a.maxY >= b.minY && a.minY <= b.maxY;
}

function pointInBounds(x: number, y: number, b: ViewBounds | null): boolean {
  if (!b) return false;
  return x >= b.minX && x <= b.maxX && y >= b.minY && y <= b.maxY;
}

function drawExtrudedRectShadow(
  g: Graphics,
  corners: [number, number, number, number, number, number, number, number],
  dirU: number,
  dirV: number,
  dx: number,
  dy: number,
  color: number,
  alpha: number,
): void {
  const nwX = corners[0];
  const nwY = corners[1];
  const neX = corners[2];
  const neY = corners[3];
  const seX = corners[4];
  const seY = corners[5];
  const swX = corners[6];
  const swY = corners[7];

  // Single 6-vertex convex polygon per building: zero internal overlap seams
  if (dirU >= 0 && dirV >= 0) {
    g.poly([
      neX, neY,
      seX, seY,
      swX, swY,
      swX + dx, swY + dy,
      seX + dx, seY + dy,
      neX + dx, neY + dy,
    ]).fill({ color, alpha });
  } else if (dirU < 0 && dirV >= 0) {
    g.poly([
      seX, seY,
      swX, swY,
      nwX, nwY,
      nwX + dx, nwY + dy,
      swX + dx, swY + dy,
      seX + dx, seY + dy,
    ]).fill({ color, alpha });
  } else if (dirU < 0 && dirV < 0) {
    g.poly([
      swX, swY,
      nwX, nwY,
      neX, neY,
      neX + dx, neY + dy,
      nwX + dx, nwY + dy,
      swX + dx, swY + dy,
    ]).fill({ color, alpha });
  } else {
    g.poly([
      nwX, nwY,
      neX, neY,
      seX, seY,
      seX + dx, seY + dy,
      neX + dx, neY + dy,
      nwX + dx, nwY + dy,
    ]).fill({ color, alpha });
  }
}

function drawActorShadow(
  g: Graphics,
  x: number,
  y: number,
  dx: number,
  dy: number,
  heightScale: number,
  color: number,
  alpha: number,
): void {
  const sx = dx * heightScale;
  const sy = dy * heightScale;
  const len = Math.hypot(sx, sy);
  if (len < 1.5) return;
  const perpX = -sy / len;
  const perpY = sx / len;
  const shoulderX = x + sx * 0.78;
  const shoulderY = y + sy * 0.78;
  const tipX = x + sx;
  const tipY = y + sy;

  // Tapered feet -> slightly wider shoulders -> neck pinch
  g.poly([
    x - perpX * 2.8, y - perpY * 2.8,
    x + perpX * 2.8, y + perpY * 2.8,
    shoulderX + perpX * 3.8, shoulderY + perpY * 3.8,
    shoulderX - perpX * 3.8, shoulderY - perpY * 3.8,
  ]).fill({ color, alpha });
  // Head ovoid aligned with sun/moon direction
  g.ellipse(tipX, tipY, 2.35, 1.95).fill({ color, alpha });
}

export function renderDynamicShadows(
  g: Graphics,
  shadowParams: CastShadowParams,
  snapshot: GameSnapshot,
  chunks: ReadonlyArray<ShadowChunkData>,
  viewBounds: ViewBounds,
): void {
  g.clear();
  if (!shadowParams.active) {
    return;
  }

  const { dxPerUnit, dyPerUnit, dirU, dirV, color, alpha } = shadowParams;
  const activeBuildingId = snapshot.visibility.currentBuildingId;

  // Locate active building world bounds so external shadows never bleed over visible interior floors
  let activeBuildingBounds: ViewBounds | null = null;
  if (activeBuildingId !== null) {
    for (const chunkData of chunks) {
      if (!chunkData.hasBuilding(activeBuildingId)) continue;
      for (const b of chunkData.buildingShadowCasters) {
        if (b.buildingId === activeBuildingId) {
          activeBuildingBounds = b.worldBounds;
          break;
        }
      }
      if (activeBuildingBounds) break;
    }
  }

  for (const chunkData of chunks) {
    if (!boundsOverlap(chunkData.groundBounds ?? chunkData.worldBounds, viewBounds)) {
      continue;
    }

    // 1. Buildings (rectangular convex fast-path + L/U/T boundary extrusion + gas canopy)
    for (let i = 0; i < chunkData.buildingShadowCasters.length; i += 1) {
      const b = chunkData.buildingShadowCasters[i]!;
      if (activeBuildingId !== null && b.buildingId === activeBuildingId) {
        continue;
      }
      if (!boundsOverlap(b.worldBounds, viewBounds)) {
        continue;
      }

      const dx = dxPerUnit * b.heightScale;
      const dy = dyPerUnit * b.heightScale;

      if (b.isRectangular) {
        drawExtrudedRectShadow(g, b.corners, dirU, dirV, dx, dy, color, alpha);
      } else {
        for (let s = 0; s < b.segments.length; s += 1) {
          const seg = b.segments[s]!;
          if (seg.nx * dirU + seg.ny * dirV > 0.001) {
            g.poly([
              seg.ax, seg.ay,
              seg.bx, seg.by,
              seg.bx + dx, seg.by + dy,
              seg.ax + dx, seg.ay + dy,
            ]).fill({ color, alpha });
          }
        }
      }

      if (b.canopyCorners) {
        const cdx = dxPerUnit * 0.85;
        const cdy = dyPerUnit * 0.85;
        drawExtrudedRectShadow(g, b.canopyCorners, dirU, dirV, cdx, cdy, color, alpha * 0.85);
      }
    }

    // 2. Trees & tall street props
    for (let i = 0; i < chunkData.propShadowCasters.length; i += 1) {
      const p = chunkData.propShadowCasters[i]!;
      if (
        p.x < viewBounds.minX ||
        p.x > viewBounds.maxX ||
        p.y < viewBounds.minY ||
        p.y > viewBounds.maxY
      ) {
        continue;
      }
      const dx = dxPerUnit * p.heightScale;
      const dy = dyPerUnit * p.heightScale;
      if (pointInBounds(p.x + dx, p.y + dy, activeBuildingBounds)) {
        continue;
      }

      if (p.shape === 'canopy') {
        const cx = p.x + dx * 0.72;
        const cy = p.y + dy * 0.72;
        g.moveTo(p.x, p.y)
          .lineTo(p.x + dx * 0.45, p.y + dy * 0.45)
          .stroke({ color, width: 3.2, alpha: alpha * 0.9 });
        g.ellipse(
          cx,
          cy,
          p.radiusX + Math.abs(dx) * 0.14,
          p.radiusY + Math.abs(dy) * 0.14,
        ).fill({ color, alpha: alpha * 0.88 });
      } else if (p.shape === 'pine') {
        const len = Math.hypot(dx, dy) || 1;
        const perpX = (-dy / len) * p.radiusX;
        const perpY = (dx / len) * p.radiusX * 0.55;
        g.poly([
          p.x - perpX, p.y - perpY,
          p.x + perpX, p.y + perpY,
          p.x + dx * 0.92, p.y + dy * 0.92,
        ]).fill({ color, alpha: alpha * 0.9 });
      } else if (p.shape === 'pole') {
        g.moveTo(p.x, p.y)
          .lineTo(p.x + dx, p.y + dy)
          .stroke({ color, width: 2.5, alpha: alpha * 0.85 });
        g.ellipse(p.x + dx, p.y + dy, p.radiusX, p.radiusY).fill({ color, alpha: alpha * 0.8 });
      } else {
        g.ellipse(
          p.x + dx * 0.55,
          p.y + dy * 0.55,
          p.radiusX + Math.abs(dx) * 0.12,
          p.radiusY + Math.abs(dy) * 0.12,
        ).fill({ color, alpha: alpha * 0.85 });
      }
    }

    // 3. Parked vehicles
    for (let i = 0; i < chunkData.parkedVehicleCasters.length; i += 1) {
      const v = chunkData.parkedVehicleCasters[i]!;
      if (
        v.x < viewBounds.minX ||
        v.x > viewBounds.maxX ||
        v.y < viewBounds.minY ||
        v.y > viewBounds.maxY
      ) {
        continue;
      }
      const dx = dxPerUnit * v.heightScale;
      const dy = dyPerUnit * v.heightScale;
      if (pointInBounds(v.x + dx, v.y + dy, activeBuildingBounds)) {
        continue;
      }
      const c = v.corners;
      g.poly([
        c[0] + dx, c[1] + dy,
        c[2] + dx, c[3] + dy,
        c[4] + dx, c[5] + dy,
        c[6] + dx, c[7] + dy,
      ]).fill({ color, alpha: alpha * 0.9 });
    }
  }

  // 4. Player car dynamic cast shadow
  const car = snapshot.car;
  const carPos = tileToWorld(car.x, car.y);
  if (
    carPos.x >= viewBounds.minX &&
    carPos.x <= viewBounds.maxX &&
    carPos.y >= viewBounds.minY &&
    carPos.y <= viewBounds.maxY
  ) {
    const spec = VEHICLE_SPECS.player_sedan;
    const cdx = dxPerUnit * spec.shadowHeightScale;
    const cdy = dyPerUnit * spec.shadowHeightScale;
    const c = getVehicleFootprintCorners(carPos.x, carPos.y, car.heading, 'player_sedan');
    g.poly([
      c[0] + cdx, c[1] + cdy,
      c[2] + cdx, c[3] + cdy,
      c[4] + cdx, c[5] + cdy,
      c[6] + cdx, c[7] + cdy,
    ]).fill({ color, alpha: alpha * 0.92 });
  }

  // 4b. On-screen NPC traffic vehicles dynamic cast shadows
  const trafficVehicles = snapshot.trafficVehicles ?? [];
  for (let i = 0; i < trafficVehicles.length; i += 1) {
    const tv = trafficVehicles[i]!;
    const tvPos = tileToWorld(tv.x, tv.y);
    if (
      tvPos.x < viewBounds.minX ||
      tvPos.x > viewBounds.maxX ||
      tvPos.y < viewBounds.minY ||
      tvPos.y > viewBounds.maxY
    ) {
      continue;
    }
    const tvSpec = VEHICLE_SPECS[tv.kind];
    const tdx = dxPerUnit * tvSpec.shadowHeightScale;
    const tdy = dyPerUnit * tvSpec.shadowHeightScale;
    if (pointInBounds(tvPos.x + tdx, tvPos.y + tdy, activeBuildingBounds)) {
      continue;
    }
    const c = getVehicleFootprintCorners(tvPos.x, tvPos.y, tv.heading, tv.kind);
    g.poly([
      c[0] + tdx, c[1] + tdy,
      c[2] + tdx, c[3] + tdy,
      c[4] + tdx, c[5] + tdy,
      c[6] + tdx, c[7] + tdy,
    ]).fill({ color, alpha: alpha * 0.9 });
  }

  // 5. Outdoor Player shadow
  if (
    snapshot.player.insidePoiId === null &&
    !snapshot.car.inCar &&
    activeBuildingId === null
  ) {
    const pPos = tileToWorld(snapshot.player.x, snapshot.player.y);
    const pHeight = snapshot.player.posture === 'seated' ? 0.5 : 0.74;
    drawActorShadow(g, pPos.x, pPos.y, dxPerUnit, dyPerUnit, pHeight, color, alpha * 0.92);
  }

  // 6. Outdoor Resident NPC shadows
  for (let i = 0; i < snapshot.npcs.length; i += 1) {
    const npc = snapshot.npcs[i]!;
    if (npc.activity === 'at_home') continue;
    const nPos = tileToWorld(npc.x, npc.y);
    if (
      nPos.x < viewBounds.minX ||
      nPos.x > viewBounds.maxX ||
      nPos.y < viewBounds.minY ||
      nPos.y > viewBounds.maxY
    ) {
      continue;
    }
    if (pointInBounds(nPos.x, nPos.y, activeBuildingBounds)) {
      continue;
    }
    const hScale = npc.activity === 'sitting' ? 0.48 : 0.72;
    drawActorShadow(g, nPos.x, nPos.y, dxPerUnit, dyPerUnit, hScale, color, alpha * 0.88);
  }

  // 7. Active Event NPC shadow (always outdoors)
  const eventNpc = snapshot.activeEvent?.npc;
  if (eventNpc) {
    const ePos = tileToWorld(eventNpc.tx, eventNpc.ty);
    drawActorShadow(g, ePos.x, ePos.y, dxPerUnit, dyPerUnit, 0.74, color, alpha * 0.9);
  }
}

export function renderInteriorWallAo(
  g: Graphics,
  snapshot: GameSnapshot,
  chunks: ReadonlyArray<ShadowChunkData>,
  visibleTilesSet: ReadonlySet<string>,
  exploredTilesSet: ReadonlySet<string>,
  litRoomsSet: ReadonlySet<string>,
  proj: CameraProjection = DEFAULT_PROJECTION,
): void {
  g.clear();
  const activeBuildingId = snapshot.visibility.currentBuildingId;
  if (activeBuildingId === null) {
    return;
  }

  const playerDepth = tileDepth(snapshot.player.x, snapshot.player.y, proj, 0);
  const playerTx = snapshot.player.tileX;
  const playerTy = snapshot.player.tileY;

  const drawStrip = (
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

  for (const chunkData of chunks) {
    if (!chunkData.hasBuilding(activeBuildingId)) {
      continue;
    }

    for (let i = 0; i < chunkData.interiorAoEdges.length; i += 1) {
      const edge = chunkData.interiorAoEdges[i]!;
      if (edge.buildingId !== activeBuildingId) {
        continue;
      }

      const currentEdge = chunkData.chunk.edges[edge.ownKey]?.[edge.side] ?? 'none';
      if (currentEdge === 'none') {
        continue;
      }

      const midTx = edge.side === 'west' ? edge.tx - 0.5 : edge.tx;
      const midTy = edge.side === 'north' ? edge.ty - 0.5 : edge.ty;
      const edgeDepth = tileDepth(midTx, midTy, proj, 0);
      const isExteriorFacingCam =
        edge.isExterior && isNormalFacingCamera(edge.outNx, edge.outNy, proj, 0.05);
      const isInteriorFrontWall =
        !edge.isExterior &&
        edgeDepth > playerDepth &&
        Math.abs(edge.tx - playerTx) <= 2 &&
        Math.abs(edge.ty - playerTy) <= 2;
      const shouldCutaway = isExteriorFacingCam || isInteriorFrontWall;
      const isDoorOpen = currentEdge === 'door_open';

      const emitSideAo = (
        tileTx: number,
        tileTy: number,
        tKey: string,
        rKey: string | null,
        isOwnTile: boolean,
      ): void => {
        let baseAlpha = 0;
        if (visibleTilesSet.has(tKey)) {
          baseAlpha = rKey !== null && litRoomsSet.has(rKey) ? 0.85 : 1.0;
        } else if (exploredTilesSet.has(tKey)) {
          baseAlpha = 0.45;
        } else {
          return; // unseen -> skip completely
        }

        const pos = tileToWorld(tileTx, tileTy);
        const spans: ReadonlyArray<readonly [number, number]> = isDoorOpen
          ? [
              [-0.5, -0.32],
              [0.32, 0.5],
            ]
          : [[-0.5, 0.5]];

        for (let s = 0; s < spans.length; s += 1) {
          const [a0, a1] = spans[s]!;
          if (edge.side === 'north') {
            if (isOwnTile) {
              // South face of north edge -> inside (tx, ty) at v = -0.5 .. -0.5 + depth
              if (shouldCutaway) {
                drawStrip(pos.x, pos.y, a0, -0.5, a1, -0.42, 0.12 * baseAlpha);
              } else {
                drawStrip(pos.x, pos.y, a0, -0.5, a1, -0.28, 0.10 * baseAlpha);
                drawStrip(pos.x, pos.y, a0, -0.5, a1, -0.40, 0.22 * baseAlpha);
              }
            } else {
              // North face of north edge -> inside (tx, ty - 1) at v = 0.5 - depth .. 0.5
              if (shouldCutaway) {
                drawStrip(pos.x, pos.y, a0, 0.42, a1, 0.5, 0.12 * baseAlpha);
              } else {
                drawStrip(pos.x, pos.y, a0, 0.28, a1, 0.5, 0.10 * baseAlpha);
                drawStrip(pos.x, pos.y, a0, 0.40, a1, 0.5, 0.22 * baseAlpha);
              }
            }
          } else {
            if (isOwnTile) {
              // East face of west edge -> inside (tx, ty) at u = -0.5 .. -0.5 + depth
              if (shouldCutaway) {
                drawStrip(pos.x, pos.y, -0.5, a0, -0.42, a1, 0.12 * baseAlpha);
              } else {
                drawStrip(pos.x, pos.y, -0.5, a0, -0.28, a1, 0.10 * baseAlpha);
                drawStrip(pos.x, pos.y, -0.5, a0, -0.40, a1, 0.22 * baseAlpha);
              }
            } else {
              // West face of west edge -> inside (tx - 1, ty) at u = 0.5 - depth .. 0.5
              if (shouldCutaway) {
                drawStrip(pos.x, pos.y, 0.42, a0, 0.5, a1, 0.12 * baseAlpha);
              } else {
                drawStrip(pos.x, pos.y, 0.28, a0, 0.5, a1, 0.10 * baseAlpha);
                drawStrip(pos.x, pos.y, 0.40, a0, 0.5, a1, 0.22 * baseAlpha);
              }
            }
          }
        }
      };

      if (edge.ownHasRoom) {
        emitSideAo(edge.tx, edge.ty, edge.ownKey, edge.ownRoomKey, true);
      }
      if (edge.neighborHasRoom) {
        const nTx = edge.side === 'west' ? edge.tx - 1 : edge.tx;
        const nTy = edge.side === 'north' ? edge.ty - 1 : edge.ty;
        emitSideAo(nTx, nTy, edge.neighborKey, edge.neighborRoomKey, false);
      }
    }
  }
}
