export const CHUNK_SIZE = 24;
/** Fixed open-world size: 4x4 chunks = 96x96 tiles containing 3 distinct cities */
export const WORLD_CHUNKS = 4;
export const WORLD_SIZE_TILES = CHUNK_SIZE * WORLD_CHUNKS;

export type TileKind =
  | 'grass'
  | 'sidewalk'
  | 'road'
  | 'park'
  | 'building'
  | 'floor_wood'
  | 'floor_tile';

export type PoiKind = 'home' | 'work' | 'market';

export type EdgeKind = 'none' | 'wall' | 'window' | 'door_closed' | 'door_open' | 'door_locked';

export interface TileEdges {
  /** Edge between (tx, ty) and (tx, ty - 1) */
  north: EdgeKind;
  /** Edge between (tx, ty) and (tx - 1, ty) */
  west: EdgeKind;
}

export type RoomKind = 'bedroom' | 'bathroom' | 'kitchen' | 'living_room';

export type FurnitureKind = 'bed' | 'fridge' | 'sofa' | 'table' | 'shower';

export interface FurnitureProp {
  id: string;
  kind: FurnitureKind;
  name: string;
  tx: number;
  ty: number;
  buildingId: string;
  interactive: boolean;
}

export type BuildingKind = 'player_home' | 'neighbor_house' | 'work_building' | 'market_building';

export type BuildingPalette = 'terracotta' | 'slate' | 'brick';

export type WindowStyle = 'classic' | 'arched' | 'panoramic' | 'shuttered';
export type DoorStyle = 'wood' | 'painted' | 'glass' | 'double';
export type GardenStyle = 'lawn' | 'flowerbed' | 'hedges' | 'stone_path' | 'trees';

export interface HouseVisualStyle {
  facadeColor: number;
  roofColor: number;
  windowStyle: WindowStyle;
  doorStyle: DoorStyle;
  gardenStyle: GardenStyle;
}

export interface CityRegion {
  id: 'vila_aurora' | 'porto_sol' | 'serra_verde';
  name: string;
  description: string;
  centerTx: number;
  centerTy: number;
  minTx: number;
  minTy: number;
  maxTx: number;
  maxTy: number;
}

export interface BuildingFootprint {
  id: string;
  kind: BuildingKind;
  palette: BuildingPalette;
  name: string;
  minTx: number;
  minTy: number;
  maxTx: number;
  maxTy: number;
  /** Walkable sidewalk tile directly outside the front door */
  doorTile: TileCoord;
  /** Linked POI id for commercial buildings (work_building, market_building) */
  poiId?: string;
  /** House layout id from the 30-layout catalog */
  layoutId?: string;
  /** Rich visual customization (facade, roof, windows, door, garden) */
  style?: HouseVisualStyle;
}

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
  /** Sparse map keyed by "tx,ty" for tiles that have north/west walls, doors, or windows */
  edges: Record<string, TileEdges>;
  /** Furniture props placed inside buildings in this chunk */
  furniture: FurnitureProp[];
  /** Multi-tile building footprints in this chunk */
  buildings: BuildingFootprint[];
  /** Room kind keyed by "tx,ty" for interior tiles */
  rooms: Record<string, RoomKind>;
}

export function isWalkableTileKind(kind: TileKind): boolean {
  return kind !== 'building';
}

export function isEdgeBlockingMovement(edge: EdgeKind): boolean {
  return edge === 'wall' || edge === 'window' || edge === 'door_locked';
}

export function isEdgeBlockingVision(edge: EdgeKind): boolean {
  return edge === 'wall' || edge === 'door_closed' || edge === 'door_locked';
}

export function tileKey(tx: number, ty: number): string {
  return `${tx},${ty}`;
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
