import { createPrng, hashCoords, hashSeed } from '../rng/prng.js';
import { stampPlayerHome } from './houseBlueprint.js';
import {
  HOUSE_BLUEPRINTS,
  HOUSE_PALETTES,
  stampNeighborHouse,
} from './houseCatalog.js';
import {
  BuildingFootprint,
  CHUNK_SIZE,
  Chunk,
  EdgeKind,
  FurnitureProp,
  Poi,
  PoiKind,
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

const BLOCK_STRIDE = 8;

const POI_NAMES: Record<PoiKind, string[]> = {
  home: ['Casa', 'Kitnet', 'Sobrado', 'Apartamento'],
  work: ['Escritório', 'Oficina', 'Café Central', 'Estúdio'],
  market: ['Mercado', 'Padaria', 'Quitanda', 'Empório'],
};

function positiveMod(n: number, m: number): number {
  return ((n % m) + m) % m;
}

function generateBaseTile(tx: number, ty: number, rng: () => number): TileKind {
  const mx = positiveMod(tx, BLOCK_STRIDE);
  const my = positiveMod(ty, BLOCK_STRIDE);

  if (mx === 0 || my === 0) {
    return 'road';
  }
  if (mx === 1 || my === 1 || mx === BLOCK_STRIDE - 1 || my === BLOCK_STRIDE - 1) {
    return 'sidewalk';
  }
  const roll = rng();
  if (roll < 0.22) {
    return 'park';
  }
  return 'grass';
}

function makePoi(
  kind: PoiKind,
  tx: number,
  ty: number,
  rng: () => number,
  forcedName?: string,
): Poi {
  const names = POI_NAMES[kind];
  const name = forcedName ?? names[Math.floor(rng() * names.length)] ?? names[0]!;
  return {
    id: `${kind}:${tx},${ty}`,
    kind,
    name,
    tx,
    ty,
  };
}

/**
 * Deterministically generates a single chunk for (seed, cx, cy) (INV-ARCH-02).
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

  const placePoi = (lx: number, ly: number, kind: PoiKind, forcedName?: string) => {
    const tx = originTx + lx;
    const ty = originTy + ly;
    tiles[ly * CHUNK_SIZE + lx] = 'building';
    pois.push(makePoi(kind, tx, ty, rng, forcedName));
  };

  if (cx === 0 && cy === 0) {
    // Player's single real-sized 5x5 multi-room house (tiles x=2..6, y=2..6)
    stampPlayerHome(tiles, edges, furniture, buildings, rooms);

    // Single workplace and nearby corner market in adjacent blocks of chunk (0, 0)
    placePoi(11, 3, 'market', 'Mercado da Esquina');
    placePoi(3, 11, 'work', 'Seu Trabalho');

    // Real-sized neighbor house in south-east block of starter chunk
    stampNeighborHouse({
      originTx,
      originTy,
      blockLocalX: 10,
      blockLocalY: 10,
      blueprint: 'rect_5x4',
      palette: 'slate',
      tiles,
      edges,
      furniture,
      buildings,
      rooms,
    });
  } else {
    // Outer chunks: 4 city blocks (8x8 each, buildable 5x5 at local 2 or 10)
    // Never spawn player_home or work POIs; mix neighbor houses, occasional market, and open parks
    const blockOrigins: Array<[number, number]> = [
      [2, 2],
      [10, 2],
      [2, 10],
      [10, 10],
    ];
    let marketPlacedInChunk = false;

    for (const [bx, by] of blockOrigins) {
      const roll = rng();
      if (roll < 0.55) {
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
      } else if (!marketPlacedInChunk && roll < 0.72) {
        const offsetX = 1 + Math.floor(rng() * 3);
        const offsetY = 1 + Math.floor(rng() * 3);
        placePoi(bx + offsetX, by + offsetY, 'market');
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
