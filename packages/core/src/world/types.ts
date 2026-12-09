export const CHUNK_SIZE = 16;

export type TileKind = 'grass' | 'sidewalk' | 'road' | 'park' | 'building';

export type PoiKind = 'home' | 'work' | 'market';

export interface TileCoord {
  tx: number;
  ty: number;
}

export interface Poi {
  id: string;
  kind: PoiKind;
  name: string;
  tx: number;
  ty: number;
}

export interface Chunk {
  cx: number;
  cy: number;
  /** Row-major array of length CHUNK_SIZE * CHUNK_SIZE */
  tiles: TileKind[];
  pois: Poi[];
}

export function isWalkableTileKind(kind: TileKind): boolean {
  return kind !== 'building';
}

export function tileToChunkCoord(t: number): number {
  return Math.floor(t / CHUNK_SIZE);
}

export function tileToLocalCoord(t: number): number {
  return ((t % CHUNK_SIZE) + CHUNK_SIZE) % CHUNK_SIZE;
}

export function chunkKey(cx: number, cy: number): string {
  return `${cx},${cy}`;
}
