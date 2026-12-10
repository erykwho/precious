import { createPrng, hashCoords, hashSeed } from '../rng/prng.js';
import { stampPlayerHome } from './houseBlueprint.js';
import {
  HOUSE_BLUEPRINTS,
  HOUSE_PALETTES,
  stampCommercialBuilding,
  stampNeighborHouse,
} from './houseCatalog.js';
import {
  BuildingFootprint,
  CHUNK_SIZE,
  Chunk,
  EdgeKind,
  FurnitureProp,
  Poi,
  RoomKind,
  TileEdges,
  TileKind,
  chunkKey,
  isEdgeBlockingMovement,
  isWalkableTileKind,
  tileKey,
  tileToChunkCoord,
  tileToLocalCoord,
} from './types.js';

const BLOCK_STRIDE = CHUNK_SIZE; // 24x24 large city blocks (1 block per chunk)

const MARKET_NAMES = ['Mercado da Esquina', 'Empório Central', 'Padaria & Mercado', 'Quitanda'];

const BLOCK_SLOTS: ReadonlyArray<[number, number]> = [
  [4, 4],
  [10, 4],
  [16, 4],
  [4, 16],
  [10, 16],
  [16, 16],
];

function positiveMod(n: number, m: number): number {
  return ((n % m) + m) % m;
}

function generateBaseTile(tx: number, ty: number, rng: () => number): TileKind {
  const mx = positiveMod(tx, BLOCK_STRIDE);
  const my = positiveMod(ty, BLOCK_STRIDE);

  // Wide 2-lane road along north & west edges of each block
  if (mx <= 1 || my <= 1) {
    return 'road';
  }
  // Wide 2-tile sidewalk framing the entire block
  if (mx <= 3 || my <= 3 || mx >= BLOCK_STRIDE - 2 || my >= BLOCK_STRIDE - 2) {
    return 'sidewalk';
  }
  // Internal pedestrian promenade for upper row of houses & front walkway for lower row
  if (my === 9 || my === 10 || my === 21) {
    return 'sidewalk';
  }
  const roll = rng();
  if (roll < 0.22) {
    return 'park';
  }
  return 'grass';
}

/**
 * Deterministically generates a single 24x24 large block chunk for (seed, cx, cy) (INV-ARCH-02).
 */
export function generateChunk(seed: string, cx: number, cy: number): Chunk {
  const seedHash = hashSeed(seed);
  const chunkSeed = hashCoords(seedHash, cx, cy);
  const rng = createPrng(chunkSeed);

  const tiles: TileKind[] = new Array<TileKind>(CHUNK_SIZE * CHUNK_SIZE);
  const pois: Poi[] = [];
  const edges: Record<string, TileEdges> = {};
  const furniture: FurnitureProp[] = [];
  const buildings: BuildingFootprint[] = [];
  const rooms: Record<string, RoomKind> = {};

  const originTx = cx * CHUNK_SIZE;
  const originTy = cy * CHUNK_SIZE;

  for (let ly = 0; ly < CHUNK_SIZE; ly += 1) {
    for (let lx = 0; lx < CHUNK_SIZE; lx += 1) {
      const tx = originTx + lx;
      const ty = originTy + ly;
      tiles[ly * CHUNK_SIZE + lx] = generateBaseTile(tx, ty, rng);
    }
  }

  if (cx === 0 && cy === 0) {
    // Slot (4, 4): Player's single real-sized 5x5 multi-room house
    stampPlayerHome(tiles, edges, furniture, buildings, rooms);

    // Slot (10, 4): Neighbor house next door
    stampNeighborHouse({
      originTx,
      originTy,
      blockLocalX: 10,
      blockLocalY: 4,
      blueprint: 'rect_5x4',
      palette: 'slate',
      tiles,
      edges,
      furniture,
      buildings,
      rooms,
    });

    // Slot (16, 4): Corner Market (small multi-tile commercial building, no interior)
    stampCommercialBuilding({
      originTx,
      originTy,
      slotLocalX: 16,
      slotLocalY: 4,
      kind: 'market_building',
      name: 'Mercado da Esquina',
      tiles,
      edges,
      buildings,
      pois,
    });
    tiles[8 * CHUNK_SIZE + 18] = 'sidewalk';

    // Slot (4, 16): Single Workplace in the world (small multi-tile commercial building, no interior)
    stampCommercialBuilding({
      originTx,
      originTy,
      slotLocalX: 4,
      slotLocalY: 16,
      kind: 'work_building',
      name: 'Seu Trabalho',
      tiles,
      edges,
      buildings,
      pois,
    });
    tiles[20 * CHUNK_SIZE + 6] = 'sidewalk';

    // Slots (10, 16) & (16, 16): Two more neighbor houses sharing the same large block
    stampNeighborHouse({
      originTx,
      originTy,
      blockLocalX: 10,
      blockLocalY: 16,
      blueprint: 'standard_5x5',
      palette: 'brick',
      tiles,
      edges,
      furniture,
      buildings,
      rooms,
    });

    stampNeighborHouse({
      originTx,
      originTy,
      blockLocalX: 16,
      blockLocalY: 16,
      blueprint: 'compact_4x4',
      palette: 'terracotta',
      tiles,
      edges,
      furniture,
      buildings,
      rooms,
    });
  } else {
    // Outer large blocks: 6 lots per block, densely populated with neighbor houses + occasional market
    let marketPlacedInChunk = false;

    for (const [bx, by] of BLOCK_SLOTS) {
      const roll = rng();
      if (roll < 0.78) {
        const blueprint =
          HOUSE_BLUEPRINTS[Math.floor(rng() * HOUSE_BLUEPRINTS.length)] ?? 'standard_5x5';
        const palette =
          HOUSE_PALETTES[Math.floor(rng() * HOUSE_PALETTES.length)] ?? 'terracotta';
        stampNeighborHouse({
          originTx,
          originTy,
          blockLocalX: bx,
          blockLocalY: by,
          blueprint,
          palette,
          tiles,
          edges,
          furniture,
          buildings,
          rooms,
        });
      } else if (!marketPlacedInChunk && roll < 0.88) {
        const marketName =
          MARKET_NAMES[Math.floor(rng() * MARKET_NAMES.length)] ?? 'Mercado';
        stampCommercialBuilding({
          originTx,
          originTy,
          slotLocalX: bx,
          slotLocalY: by,
          kind: 'market_building',
          name: marketName,
          tiles,
          edges,
          buildings,
          pois,
        });
        const doorLy = by + 4;
        const doorLx = bx + 2;
        if (doorLy < CHUNK_SIZE && doorLx < CHUNK_SIZE) {
          tiles[doorLy * CHUNK_SIZE + doorLx] = 'sidewalk';
        }
        marketPlacedInChunk = true;
      }
    }
  }

  return { cx, cy, tiles, pois, edges, furniture, buildings, rooms };
}

/**
 * Lazy, deterministic chunk cache for an open isometric world with edge walls, doors, and buildings.
 */
export class WorldMap {
  public readonly seed: string;
  private readonly cache = new Map<string, Chunk>();

  constructor(seed: string) {
    this.seed = seed;
  }

  public getChunk(cx: number, cy: number): Chunk {
    const key = chunkKey(cx, cy);
    const existing = this.cache.get(key);
    if (existing) {
      return existing;
    }
    const generated = generateChunk(this.seed, cx, cy);
    this.cache.set(key, generated);
    return generated;
  }

  public getTile(tx: number, ty: number): TileKind {
    const cx = tileToChunkCoord(tx);
    const cy = tileToChunkCoord(ty);
    const lx = tileToLocalCoord(tx);
    const ly = tileToLocalCoord(ty);
    const chunk = this.getChunk(cx, cy);
    return chunk.tiles[ly * CHUNK_SIZE + lx] ?? 'grass';
  }

  public getTileEdges(tx: number, ty: number): TileEdges {
    const cx = tileToChunkCoord(tx);
    const cy = tileToChunkCoord(ty);
    const chunk = this.getChunk(cx, cy);
    return chunk.edges[tileKey(tx, ty)] ?? { north: 'none', west: 'none' };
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

    const cx = tileToChunkCoord(ownerTx);
    const cy = tileToChunkCoord(ownerTy);
    const chunk = this.getChunk(cx, cy);
    const tKey = tileKey(ownerTx, ownerTy);
    const existing = chunk.edges[tKey] ?? { north: 'none', west: 'none' };
    existing[side] = kind;
    chunk.edges[tKey] = existing;
    return `${tKey}:${side}`;
  }

  public applyOpenDoors(doorKeys: ReadonlyArray<string>): void {
    for (const key of doorKeys) {
      const match = /^(-?\d+),(-?\d+):(north|west)$/.exec(key);
      if (!match) {
        continue;
      }
      const tx = Number(match[1]);
      const ty = Number(match[2]);
      const side = match[3] as 'north' | 'west';
      const chunk = this.getChunk(tileToChunkCoord(tx), tileToChunkCoord(ty));
      const tKey = tileKey(tx, ty);
      const existing = chunk.edges[tKey];
      if (existing && existing[side] === 'door_closed') {
        existing[side] = 'door_open';
      }
    }
  }

  public getFurnitureAt(tx: number, ty: number): FurnitureProp | null {
    const chunk = this.getChunk(tileToChunkCoord(tx), tileToChunkCoord(ty));
    return chunk.furniture.find((f) => f.tx === tx && f.ty === ty) ?? null;
  }

  public getFurnitureById(id: string): FurnitureProp | null {
    const match = /^furniture:[a-z_]+:(-?\d+),(-?\d+)$/.exec(id);
    if (!match) {
      return null;
    }
    return this.getFurnitureAt(Number(match[1]), Number(match[2]));
  }

  public getBuildingAt(tx: number, ty: number): BuildingFootprint | null {
    const chunk = this.getChunk(tileToChunkCoord(tx), tileToChunkCoord(ty));
    return (
      chunk.buildings.find(
        (b) => tx >= b.minTx && tx <= b.maxTx && ty >= b.minTy && ty <= b.maxTy,
      ) ?? null
    );
  }

  public isInteriorTile(tx: number, ty: number): boolean {
    const chunk = this.getChunk(tileToChunkCoord(tx), tileToChunkCoord(ty));
    return chunk.rooms[tileKey(tx, ty)] !== undefined;
  }

  public isWalkable(tx: number, ty: number): boolean {
    if (!isWalkableTileKind(this.getTile(tx, ty))) {
      return false;
    }
    return this.getFurnitureAt(tx, ty) === null;
  }

  public canStepBetween(fromTx: number, fromTy: number, toTx: number, toTy: number): boolean {
    if (!this.isWalkable(toTx, toTy)) {
      return false;
    }
    const edge = this.getEdgeBetween(fromTx, fromTy, toTx, toTy);
    return !isEdgeBlockingMovement(edge);
  }

  public getPoiAt(tx: number, ty: number): Poi | null {
    const cx = tileToChunkCoord(tx);
    const cy = tileToChunkCoord(ty);
    const chunk = this.getChunk(cx, cy);
    return chunk.pois.find((p) => p.tx === tx && p.ty === ty) ?? null;
  }

  public getPoiById(id: string): Poi | null {
    const match = /^(home|work|market):(-?\d+),(-?\d+)$/.exec(id);
    if (!match) {
      return null;
    }
    const tx = Number(match[2]);
    const ty = Number(match[3]);
    return this.getPoiAt(tx, ty);
  }

  public getBuildingByPoiId(poiId: string): BuildingFootprint | null {
    const poi = this.getPoiById(poiId);
    if (!poi) {
      return null;
    }
    const chunk = this.getChunk(tileToChunkCoord(poi.tx), tileToChunkCoord(poi.ty));
    return chunk.buildings.find((b) => b.poiId === poiId) ?? null;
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
