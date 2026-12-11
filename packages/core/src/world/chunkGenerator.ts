import { cloneFixedChunk, getFixedWorld, isInsideFixedWorld } from './fixedWorld.js';
import {
  BuildingFootprint,
  Chunk,
  EdgeKind,
  FurnitureProp,
  GroundDecal,
  ParkedVehicle,
  Poi,
  RoomKind,
  StreetProp,
  TileCoord,
  TileEdges,
  TileKind,
  WORLD_SIZE_TILES,
  chunkKey,
  getEdgeKeyBetween,
  isDrivableRoadTile,
  isEdgeBlockingMovement,
  isFurnitureBlockingMovement,
  isInteriorFloorTile,
  parseEdgeKey,
  tileKey,
  tileToChunkCoord,
} from './types.js';

const CARDINAL_OFFSETS: ReadonlyArray<readonly [number, number]> = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];

const EMPTY_TILE_EDGES: Readonly<TileEdges> = Object.freeze({
  north: 'none',
  west: 'none',
});

/**
 * Returns a fresh copy of the fixed 3-city world chunk for (cx, cy).
 * The `_seed` parameter is retained for API compatibility.
 */
export function generateChunk(_seed: string, cx: number, cy: number): Chunk {
  return cloneFixedChunk(cx, cy);
}

/**
 * Fixed 3-city open-world map (Vila Aurora, Porto Sol, Serra Verde) sliced lazily into 24x24 chunks.
 */
export class WorldMap {
  public readonly seed: string;
  private readonly cache = new Map<string, Chunk>();
  private readonly edgeOverrides = new Map<string, TileEdges>();
  private readonly edgeOverridesByChunk = new Map<string, Set<string>>();
  private readonly fixed = getFixedWorld();

  constructor(seed: string) {
    this.seed = seed;
  }

  public getLoadedChunkCount(): number {
    return this.cache.size;
  }

  public getChunk(cx: number, cy: number): Chunk {
    const key = chunkKey(cx, cy);
    const existing = this.cache.get(key);
    if (existing) {
      return existing;
    }
    const generated = generateChunk(this.seed, cx, cy);
    const chunkOverrides = this.edgeOverridesByChunk.get(key);
    if (chunkOverrides) {
      for (const tKey of chunkOverrides) {
        const override = this.edgeOverrides.get(tKey);
        if (override) {
          generated.edges[tKey] = { ...override };
        }
      }
    }
    this.cache.set(key, generated);
    return generated;
  }

  public getTile(tx: number, ty: number): TileKind {
    if (!isInsideFixedWorld(tx, ty) || (tx | 0) !== tx || (ty | 0) !== ty) {
      return 'grass';
    }
    return this.fixed.tiles[ty * WORLD_SIZE_TILES + tx] ?? 'grass';
  }

  public getTileEdges(tx: number, ty: number): TileEdges {
    if (!isInsideFixedWorld(tx, ty) || (tx | 0) !== tx || (ty | 0) !== ty) {
      return EMPTY_TILE_EDGES as TileEdges;
    }
    const tKey = tileKey(tx, ty);
    const overridden = this.edgeOverrides.get(tKey);
    if (overridden) {
      return overridden;
    }
    return this.fixed.edges[tKey] ?? (EMPTY_TILE_EDGES as TileEdges);
  }

  /**
   * Returns the edge between two cardinally adjacent tiles.
   */
  public getEdgeBetween(fromTx: number, fromTy: number, toTx: number, toTy: number): EdgeKind {
    const dx = toTx - fromTx;
    const dy = toTy - fromTy;
    if (Math.abs(dx) + Math.abs(dy) !== 1) {
      return 'none';
    }
    if (dy === -1) {
      // Moving north: check north edge of (fromTx, fromTy)
      return this.getTileEdges(fromTx, fromTy).north;
    }
    if (dy === 1) {
      // Moving south: check north edge of (toTx, toTy)
      return this.getTileEdges(toTx, toTy).north;
    }
    if (dx === -1) {
      // Moving west: check west edge of (fromTx, fromTy)
      return this.getTileEdges(fromTx, fromTy).west;
    }
    // Moving east: check west edge of (toTx, toTy)
    return this.getTileEdges(toTx, toTy).west;
  }

  private mutateTileEdge(ownerTx: number, ownerTy: number, side: 'north' | 'west', kind: EdgeKind): string {
    const tKey = tileKey(ownerTx, ownerTy);
    const current = this.edgeOverrides.get(tKey) ?? this.fixed.edges[tKey];
    const updated: TileEdges = current
      ? { north: current.north, west: current.west }
      : { north: 'none', west: 'none' };
    updated[side] = kind;
    this.edgeOverrides.set(tKey, updated);

    const cKey = chunkKey(tileToChunkCoord(ownerTx), tileToChunkCoord(ownerTy));
    let bucket = this.edgeOverridesByChunk.get(cKey);
    if (!bucket) {
      bucket = new Set<string>();
      this.edgeOverridesByChunk.set(cKey, bucket);
    }
    bucket.add(tKey);

    const cachedChunk = this.cache.get(cKey);
    if (cachedChunk) {
      cachedChunk.edges[tKey] = { ...updated };
    }
    return `${tKey}:${side}`;
  }

  public setEdgeBetween(
    fromTx: number,
    fromTy: number,
    toTx: number,
    toTy: number,
    kind: EdgeKind,
  ): string | null {
    const dx = toTx - fromTx;
    const dy = toTy - fromTy;
    if (Math.abs(dx) + Math.abs(dy) !== 1) {
      return null;
    }

    let ownerTx = fromTx;
    let ownerTy = fromTy;
    let side: 'north' | 'west' = 'north';

    if (dy === -1) {
      ownerTx = fromTx;
      ownerTy = fromTy;
      side = 'north';
    } else if (dy === 1) {
      ownerTx = toTx;
      ownerTy = toTy;
      side = 'north';
    } else if (dx === -1) {
      ownerTx = fromTx;
      ownerTy = fromTy;
      side = 'west';
    } else {
      ownerTx = toTx;
      ownerTy = toTy;
      side = 'west';
    }

    return this.mutateTileEdge(ownerTx, ownerTy, side, kind);
  }

  public getEdgeByKey(key: string): EdgeKind {
    const parsed = parseEdgeKey(key);
    if (!parsed) {
      return 'none';
    }
    return this.getTileEdges(parsed.tx, parsed.ty)[parsed.side];
  }

  public setEdgeByKey(key: string, kind: EdgeKind): boolean {
    const parsed = parseEdgeKey(key);
    if (!parsed) {
      return false;
    }
    this.mutateTileEdge(parsed.tx, parsed.ty, parsed.side, kind);
    return true;
  }

  public applyOpenDoors(doorKeys: ReadonlyArray<string>): void {
    for (const key of doorKeys) {
      const current = this.getEdgeByKey(key);
      if (current === 'door_closed') {
        this.setEdgeByKey(key, 'door_open');
      }
    }
  }

  public applyLockedDoors(doorKeys: ReadonlyArray<string>): void {
    for (const key of doorKeys) {
      const current = this.getEdgeByKey(key);
      if (current === 'door_closed' || current === 'door_open') {
        this.setEdgeByKey(key, 'door_locked');
      }
    }
  }

  public getRoomAt(tx: number, ty: number): RoomKind | null {
    if (!isInsideFixedWorld(tx, ty)) {
      return null;
    }
    const chunk = this.getChunk(tileToChunkCoord(tx), tileToChunkCoord(ty));
    return chunk.rooms[tileKey(tx, ty)] ?? null;
  }

  public getFurnitureAt(tx: number, ty: number): FurnitureProp | null {
    const chunk = this.getChunk(tileToChunkCoord(tx), tileToChunkCoord(ty));
    return (
      chunk.furniture.find(
        (f) =>
          f.tx === tx &&
          f.ty === ty &&
          (f.interactive || (f.blocksMovement ?? isFurnitureBlockingMovement(f.kind))),
      ) ??
      chunk.furniture.find((f) => f.tx === tx && f.ty === ty) ??
      null
    );
  }

  public getFurnitureById(id: string): FurnitureProp | null {
    const match = /^furniture:[a-z_]+:(-?\d+),(-?\d+)$/.exec(id);
    if (!match) {
      return null;
    }
    const tx = Number(match[1]);
    const ty = Number(match[2]);
    const chunk = this.getChunk(tileToChunkCoord(tx), tileToChunkCoord(ty));
    return chunk.furniture.find((f) => f.id === id) ?? null;
  }

  public getFixedWorldData() {
    return this.fixed;
  }

  public getBuildingAt(tx: number, ty: number): BuildingFootprint | null {
    if (!isInsideFixedWorld(tx, ty) || (tx | 0) !== tx || (ty | 0) !== ty) {
      return null;
    }
    return this.fixed.buildingGrid[ty * WORLD_SIZE_TILES + tx] ?? null;
  }

  public isInteriorTile(tx: number, ty: number): boolean {
    if (!isInsideFixedWorld(tx, ty) || (tx | 0) !== tx || (ty | 0) !== ty) {
      return false;
    }
    return this.fixed.interiorGrid[ty * WORLD_SIZE_TILES + tx] === 1;
  }

  public getStreetPropAt(tx: number, ty: number): StreetProp | null {
    if (!isInsideFixedWorld(tx, ty) || (tx | 0) !== tx || (ty | 0) !== ty) {
      return null;
    }
    return this.fixed.streetPropGrid[ty * WORLD_SIZE_TILES + tx] ?? null;
  }

  public getParkedVehicleAt(tx: number, ty: number): ParkedVehicle | null {
    if (!isInsideFixedWorld(tx, ty)) {
      return null;
    }
    const chunk = this.getChunk(tileToChunkCoord(tx), tileToChunkCoord(ty));
    return chunk.parkedVehicles.find((v) => v.tx === tx && v.ty === ty) ?? null;
  }

  public getDecalsAt(tx: number, ty: number): GroundDecal[] {
    if (!isInsideFixedWorld(tx, ty)) {
      return [];
    }
    const chunk = this.getChunk(tileToChunkCoord(tx), tileToChunkCoord(ty));
    return chunk.decals.filter((d) => d.tx === tx && d.ty === ty);
  }

  public getParkedVehicleTileKeys(): ReadonlySet<string> {
    return this.fixed.parkedVehicleTiles;
  }

  public isWalkable(tx: number, ty: number): boolean {
    if (!isInsideFixedWorld(tx, ty) || (tx | 0) !== tx || (ty | 0) !== ty) {
      return false;
    }
    return this.fixed.walkableGrid[ty * WORLD_SIZE_TILES + tx] === 1;
  }

  public canStepBetween(fromTx: number, fromTy: number, toTx: number, toTy: number): boolean {
    if (!this.isWalkable(toTx, toTy)) {
      return false;
    }
    const edge = this.getEdgeBetween(fromTx, fromTy, toTx, toTy);
    return !isEdgeBlockingMovement(edge);
  }

  public isTileEscapable(
    tx: number,
    ty: number,
    unlockableDoorKeys?: ReadonlySet<string>,
  ): boolean {
    if (!Number.isInteger(tx) || !Number.isInteger(ty)) {
      return false;
    }
    if (!isInsideFixedWorld(tx, ty) || !this.isWalkable(tx, ty)) {
      return false;
    }

    const canEscapeStep = (fx: number, fy: number, nx: number, ny: number): boolean => {
      if (this.canStepBetween(fx, fy, nx, ny)) {
        return true;
      }
      if (unlockableDoorKeys && unlockableDoorKeys.size > 0 && this.isWalkable(nx, ny)) {
        const eKey = getEdgeKeyBetween(fx, fy, nx, ny);
        if (eKey !== null && unlockableDoorKeys.has(eKey)) {
          return true;
        }
      }
      return false;
    };

    let hasStepNeighbor = false;
    for (const [dx, dy] of CARDINAL_OFFSETS) {
      if (canEscapeStep(tx, ty, tx + dx, ty + dy)) {
        hasStepNeighbor = true;
        break;
      }
    }
    if (!hasStepNeighbor) {
      return false;
    }

    const startsInside = this.isInteriorTile(tx, ty) || isInteriorFloorTile(this.getTile(tx, ty));
    const maxNodes = startsInside ? 256 : 16;
    const minOutdoorReachable = 4;

    const visited = new Set<string>([tileKey(tx, ty)]);
    const queue: Array<[number, number]> = [[tx, ty]];
    let head = 0;

    while (head < queue.length && visited.size < maxNodes) {
      const current = queue[head];
      head += 1;
      if (!current) {
        break;
      }
      const [cx, cy] = current;

      for (const [dx, dy] of CARDINAL_OFFSETS) {
        const nx = cx + dx;
        const ny = cy + dy;
        const nKey = tileKey(nx, ny);
        if (visited.has(nKey)) {
          continue;
        }
        if (!canEscapeStep(cx, cy, nx, ny)) {
          continue;
        }
        visited.add(nKey);
        if (startsInside) {
          if (!this.isInteriorTile(nx, ny) && !isInteriorFloorTile(this.getTile(nx, ny))) {
            return true;
          }
        } else if (visited.size >= minOutdoorReachable) {
          return true;
        }
        if (visited.size >= maxNodes) {
          break;
        }
        queue.push([nx, ny]);
      }
    }

    return startsInside ? false : visited.size >= minOutdoorReachable;
  }

  public findNearestSafeOutdoorTile(
    tx: number,
    ty: number,
    fallback: TileCoord = { tx: 6, ty: 9 },
  ): TileCoord {
    const hasFiniteCoords = Number.isFinite(tx) && Number.isFinite(ty);
    const startX = hasFiniteCoords
      ? Math.max(0, Math.min(WORLD_SIZE_TILES - 1, Math.round(tx)))
      : fallback.tx;
    const startY = hasFiniteCoords
      ? Math.max(0, Math.min(WORLD_SIZE_TILES - 1, Math.round(ty)))
      : fallback.ty;

    const isSafeOutdoor = (x: number, y: number): boolean =>
      isInsideFixedWorld(x, y) &&
      !this.isInteriorTile(x, y) &&
      !isInteriorFloorTile(this.getTile(x, y)) &&
      this.isTileEscapable(x, y);

    if (isSafeOutdoor(startX, startY)) {
      return { tx: startX, ty: startY };
    }

    const maxRadius = 48;
    for (let r = 1; r <= maxRadius; r += 1) {
      for (let dx = -r; dx <= r; dx += 1) {
        const nx = startX + dx;
        const topY = startY - r;
        if (isSafeOutdoor(nx, topY)) {
          return { tx: nx, ty: topY };
        }
        const botY = startY + r;
        if (isSafeOutdoor(nx, botY)) {
          return { tx: nx, ty: botY };
        }
      }
      for (let dy = -r + 1; dy <= r - 1; dy += 1) {
        const ny = startY + dy;
        const leftX = startX - r;
        if (isSafeOutdoor(leftX, ny)) {
          return { tx: leftX, ty: ny };
        }
        const rightX = startX + r;
        if (isSafeOutdoor(rightX, ny)) {
          return { tx: rightX, ty: ny };
        }
      }
    }

    if (isSafeOutdoor(fallback.tx, fallback.ty)) {
      return { tx: fallback.tx, ty: fallback.ty };
    }
    return { tx: 6, ty: 9 };
  }

  public isSafeRoadTile(tx: number, ty: number): boolean {
    return (
      Number.isInteger(tx) &&
      Number.isInteger(ty) &&
      isInsideFixedWorld(tx, ty) &&
      isDrivableRoadTile(this.getTile(tx, ty)) &&
      this.isWalkable(tx, ty)
    );
  }

  public findNearestSafeRoadTile(
    tx: number,
    ty: number,
    fallback: TileCoord = { tx: 6, ty: 12 },
  ): TileCoord {
    const hasFiniteCoords = Number.isFinite(tx) && Number.isFinite(ty);
    const startX = hasFiniteCoords
      ? Math.max(0, Math.min(WORLD_SIZE_TILES - 1, Math.round(tx)))
      : fallback.tx;
    const startY = hasFiniteCoords
      ? Math.max(0, Math.min(WORLD_SIZE_TILES - 1, Math.round(ty)))
      : fallback.ty;

    if (this.isSafeRoadTile(startX, startY)) {
      return { tx: startX, ty: startY };
    }

    const maxRadius = 48;
    for (let r = 1; r <= maxRadius; r += 1) {
      for (let dx = -r; dx <= r; dx += 1) {
        const nx = startX + dx;
        const topY = startY - r;
        if (this.isSafeRoadTile(nx, topY)) {
          return { tx: nx, ty: topY };
        }
        const botY = startY + r;
        if (this.isSafeRoadTile(nx, botY)) {
          return { tx: nx, ty: botY };
        }
      }
      for (let dy = -r + 1; dy <= r - 1; dy += 1) {
        const ny = startY + dy;
        const leftX = startX - r;
        if (this.isSafeRoadTile(leftX, ny)) {
          return { tx: leftX, ty: ny };
        }
        const rightX = startX + r;
        if (this.isSafeRoadTile(rightX, ny)) {
          return { tx: rightX, ty: ny };
        }
      }
    }

    if (this.isSafeRoadTile(fallback.tx, fallback.ty)) {
      return { tx: fallback.tx, ty: fallback.ty };
    }
    return { tx: 6, ty: 12 };
  }

  public getPoiAt(tx: number, ty: number): Poi | null {
    if (!isInsideFixedWorld(tx, ty)) {
      return null;
    }
    const fixed = getFixedWorld();
    return fixed.pois.find((p) => p.tx === tx && p.ty === ty) ?? null;
  }

  public getPoiById(id: string): Poi | null {
    const fixed = getFixedWorld();
    return fixed.pois.find((p) => p.id === id) ?? null;
  }

  public getBuildingByPoiId(poiId: string): BuildingFootprint | null {
    const fixed = getFixedWorld();
    return fixed.buildings.find((b) => b.poiId === poiId) ?? null;
  }

  public getChunksInRadius(centerTx: number, centerTy: number, radiusChunks = 1): Chunk[] {
    const centerCx = tileToChunkCoord(centerTx);
    const centerCy = tileToChunkCoord(centerTy);
    const result: Chunk[] = [];
    for (let dy = -radiusChunks; dy <= radiusChunks; dy += 1) {
      for (let dx = -radiusChunks; dx <= radiusChunks; dx += 1) {
        result.push(this.getChunk(centerCx + dx, centerCy + dy));
      }
    }
    return result;
  }
}
