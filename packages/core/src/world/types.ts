export const CHUNK_SIZE = 24;
/** Fixed open-world size: 12x12 chunks = 288x288 tiles containing 3 well-separated cities, forests, and rivers */
export const WORLD_CHUNKS = 12;
export const WORLD_SIZE_TILES = CHUNK_SIZE * WORLD_CHUNKS;

export type TileKind =
  | 'grass'
  | 'sidewalk'
  | 'road'
  | 'park'
  | 'water'
  | 'bridge'
  | 'forest'
  | 'building'
  | 'floor_wood'
  | 'floor_tile'
  | 'floor_carpet'
  | 'floor_concrete'
  | 'floor_checkered'
  | 'floor_parquet';

export type PoiKind = 'home' | 'work' | 'market';

export type EdgeKind = 'none' | 'wall' | 'window' | 'door_closed' | 'door_open' | 'door_locked';

export interface TileEdges {
  /** Edge between (tx, ty) and (tx, ty - 1) */
  north: EdgeKind;
  /** Edge between (tx, ty) and (tx - 1, ty) */
  west: EdgeKind;
}

export type RoomKind =
  | 'bedroom'
  | 'bathroom'
  | 'kitchen'
  | 'living_room'
  | 'retail'
  | 'cafe_floor'
  | 'clinic_room'
  | 'office'
  | 'library'
  | 'civic_lobby'
  | 'hallway'
  | 'storage';

export type FurnitureKind =
  | 'bed'
  | 'fridge'
  | 'sofa'
  | 'table'
  | 'shower'
  | 'stove'
  | 'sink'
  | 'toilet'
  | 'counter'
  | 'cabinet'
  | 'bookshelf'
  | 'tv'
  | 'radio'
  | 'desk'
  | 'cash_register'
  | 'display_shelf'
  | 'chair'
  | 'lamp'
  | 'rug'
  | 'wardrobe'
  | 'medical_bed'
  | 'coffee_machine'
  | 'pastry_case'
  | 'dining_table'
  | 'plant_pot';

export interface FurnitureProp {
  id: string;
  kind: FurnitureKind;
  name: string;
  tx: number;
  ty: number;
  buildingId: string;
  interactive: boolean;
  /** Optional explicit override; defaults to isFurnitureBlockingMovement(kind) */
  blocksMovement?: boolean;
  /** Optional orientation for isometric rendering */
  facing?: CardinalFacing;
}

export type BuildingKind =
  | 'player_home'
  | 'neighbor_house'
  | 'work_building'
  | 'market_building'
  | 'cafe'
  | 'clinic'
  | 'civic_hall'
  | 'gas_station'
  | 'bookstore'
  | 'bakery'
  | 'office_plaza';

export type CommercialBuildingKind = Exclude<BuildingKind, 'player_home' | 'neighbor_house'>;

export function isResidentialBuildingKind(kind: BuildingKind): boolean {
  return kind === 'player_home' || kind === 'neighbor_house';
}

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

export type RooftopFeatureKind =
  | 'ac_unit'
  | 'vent'
  | 'chimney'
  | 'skylight'
  | 'solar_panel'
  | 'canopy_sign';

export interface BuildingExteriorMeta {
  /** Striped commercial awning accent color (hex) */
  awningColor?: number;
  /** Secondary awning stripe color (hex, defaults to warm white in renderer) */
  awningStripeColor?: number;
  /** Short signboard label displayed on the facade */
  signText?: string;
  /** Signboard background color (hex) */
  signColor?: number;
  /** Rooftop details (AC units, vents, chimneys, skylights, etc.) */
  rooftopFeatures?: ReadonlyArray<RooftopFeatureKind>;
  /** Renders front porch / entry steps on south facade */
  hasPorch?: boolean;
  /** Renders drive-through fuel canopy extending south over forecourt (gas_station) */
  hasCanopy?: boolean;
}

export type CityId = 'vila_aurora' | 'porto_sol' | 'serra_verde';

export type CardinalFacing = 'N' | 'S' | 'E' | 'W';

export interface CityRegion {
  id: CityId;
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
  /** Owning city region for architectural identity & UI badges */
  cityId?: CityId;
  /** Rich exterior architectural details (awnings, signboards, rooftop units, porches, canopies) */
  exterior?: BuildingExteriorMeta;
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

export type StreetPropKind =
  // Street furniture & civic props (12)
  | 'streetlamp'
  | 'fire_hydrant'
  | 'mailbox'
  | 'trash_bin'
  | 'dumpster'
  | 'bench'
  | 'bus_stop'
  | 'traffic_sign'
  | 'power_pole'
  | 'planter'
  | 'bike_rack'
  | 'bollard'
  // Fence & hedge lot perimeters (4)
  | 'wood_fence'
  | 'iron_fence'
  | 'brick_wall'
  | 'hedge'
  // Park centerpieces & flora (7)
  | 'fountain'
  | 'gazebo'
  | 'pond'
  | 'park_tree'
  | 'pine_tree'
  | 'flowering_tree'
  | 'lantern_post'
  // Signage, landmarks & station props (4)
  | 'welcome_sign'
  | 'street_sign'
  | 'notice_board'
  | 'fuel_pump'
  // Urban services (M4) (3)
  | 'vending_machine'
  | 'atm'
  | 'water_fountain'
  // Living streetscape (M5) (1)
  | 'traffic_light'
  // Forest & woodland flora (v2.4.0) (3)
  | 'oak_tree'
  | 'birch_tree'
  | 'bush_cluster';

export type TrafficLightAxis = 'ns' | 'ew';
export type TrafficLightPhase = 'green' | 'yellow' | 'red';

export interface StreetProp {
  id: string;
  kind: StreetPropKind;
  tx: number;
  ty: number;
  facing: CardinalFacing;
  cityId: CityId;
  /** Solid props block pedestrian movement; slender curb-edge props do not */
  blocksMovement: boolean;
  interactive: boolean;
  label: string;
  metadata?: Record<string, string | number | boolean>;
}

export type GroundDecalKind =
  // Road markings & paving (5)
  | 'dashed_centerline'
  | 'zebra_crosswalk'
  | 'stop_line'
  | 'curb_lip'
  | 'parking_stall'
  // Driveways, walkways & park paving (4)
  | 'driveway'
  | 'stone_path'
  | 'park_path'
  | 'plaza_paving'
  // Micro-details & urban wear (8)
  | 'manhole'
  | 'storm_drain'
  | 'asphalt_crack'
  | 'puddle'
  | 'fallen_leaves'
  | 'grass_tuft'
  | 'utility_box'
  | 'litter';

export interface GroundDecal {
  kind: GroundDecalKind;
  tx: number;
  ty: number;
  /** Orientation in degrees (0 = N/EW-horizontal, 90 = E/NS-vertical, 180 = S, 270 = W) */
  rotation?: number;
  variant?: number;
}

export type ParkedVehicleKind = 'sedan' | 'van' | 'pickup' | 'taxi' | 'delivery_truck';

export interface ParkedVehicle {
  id: string;
  kind: ParkedVehicleKind;
  tx: number;
  ty: number;
  facing: CardinalFacing;
  color: number;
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
  /** Street furniture, fences/hedges, and park landmarks in this chunk */
  streetProps: StreetProp[];
  /** Static ground markings, driveways, park paths, and micro-details in this chunk */
  decals: GroundDecal[];
  /** Ambient parked vehicles in this chunk */
  parkedVehicles: ParkedVehicle[];
}

export function isWalkableTileKind(kind: TileKind): boolean {
  return kind !== 'building' && kind !== 'water';
}

export function isDrivableRoadTile(kind: TileKind): boolean {
  return kind === 'road' || kind === 'bridge';
}

export function isInteriorFloorTile(kind: TileKind): boolean {
  return (
    kind === 'floor_wood' ||
    kind === 'floor_tile' ||
    kind === 'floor_carpet' ||
    kind === 'floor_concrete' ||
    kind === 'floor_checkered' ||
    kind === 'floor_parquet'
  );
}

export function isFurnitureBlockingMovement(kind: FurnitureKind): boolean {
  return kind !== 'rug';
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

export type EdgeSide = 'north' | 'west';

export function edgeKey(tx: number, ty: number, side: EdgeSide): string {
  return `${tx},${ty}:${side}`;
}

export function parseEdgeKey(key: string): { tx: number; ty: number; side: EdgeSide } | null {
  const match = /^(-?\d+),(-?\d+):(north|west)$/.exec(key);
  if (!match) {
    return null;
  }
  return {
    tx: Number(match[1]),
    ty: Number(match[2]),
    side: match[3] as EdgeSide,
  };
}

export function getEdgeKeyBetween(
  fromTx: number,
  fromTy: number,
  toTx: number,
  toTy: number,
): string | null {
  const dx = toTx - fromTx;
  const dy = toTy - fromTy;
  if (Math.abs(dx) + Math.abs(dy) !== 1) {
    return null;
  }
  if (dy === -1) return edgeKey(fromTx, fromTy, 'north');
  if (dy === 1) return edgeKey(toTx, toTy, 'north');
  if (dx === -1) return edgeKey(fromTx, fromTy, 'west');
  return edgeKey(toTx, toTy, 'west');
}

export function roomKey(buildingId: string, room: RoomKind): string {
  return `${buildingId}:${room}`;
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
