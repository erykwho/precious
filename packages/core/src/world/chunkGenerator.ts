import { createPrng, hashCoords, hashSeed } from '../rng/prng.js';
import {
  CHUNK_SIZE,
  Chunk,
  Poi,
  PoiKind,
  TileKind,
  chunkKey,
  isWalkableTileKind,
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
  // Interior of a city block: mostly grass/park with occasional decorative buildings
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
    // Player has strictly ONE home and ONE workplace in the entire world (INV-BIZ-03)
    placePoi(3, 3, 'home', 'Sua Casa');
    placePoi(5, 3, 'market', 'Mercado da Esquina');
    placePoi(3, 11, 'work', 'Seu Trabalho');
    // Extra decorative buildings inside starter blocks
    tiles[5 * CHUNK_SIZE + 5] = 'building';
    tiles[11 * CHUNK_SIZE + 11] = 'building';
  } else {
    // Outer chunks never spawn home or work POIs; only decorative buildings and occasional markets
    const blockOffsets: Array<[number, number]> = [
      [3, 3],
      [11, 3],
      [3, 11],
      [11, 11],
    ];
    let marketPlacedInChunk = false;

    for (const [bx, by] of blockOffsets) {
      const roll = rng();
      if (!marketPlacedInChunk && roll < 0.25) {
        const offsetX = Math.floor(rng() * 3);
        const offsetY = Math.floor(rng() * 3);
        placePoi(bx + offsetX, by + offsetY, 'market');
        marketPlacedInChunk = true;
      } else if (roll < 0.85) {
        const offsetX = Math.floor(rng() * 3);
        const offsetY = Math.floor(rng() * 3);
        tiles[(by + offsetY) * CHUNK_SIZE + (bx + offsetX)] = 'building';
      }
    }
  }

  return { cx, cy, tiles, pois };
}

/**
 * Lazy, deterministic chunk cache for an open isometric world.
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

  public isWalkable(tx: number, ty: number): boolean {
    return isWalkableTileKind(this.getTile(tx, ty));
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
