import type { VehicleTierId } from '../progression/upgrades.js';
import type {
  CardinalFacing,
  FurnitureKind,
  FurnitureProp,
  ParkedVehicle,
  ParkedVehicleKind,
  StreetProp,
  StreetPropKind,
} from '../world/types.js';

export interface CircleCollider {
  shape: 'circle';
  cx: number;
  cy: number;
  radius: number;
}

export interface AabbCollider {
  shape: 'aabb';
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

export interface CapsuleCollider {
  shape: 'capsule';
  ax: number;
  ay: number;
  bx: number;
  by: number;
  radius: number;
}

export type WorldObjectCollider = CircleCollider | AabbCollider | CapsuleCollider;

export interface VehicleObstacleCollider {
  x: number;
  y: number;
  heading: number;
  radius?: number;
  axleOffset?: number;
  kind?: ParkedVehicleKind | VehicleTierId;
}

export interface PersonObstacleCollider {
  x: number;
  y: number;
  radius?: number;
}

function isHorizontalFacing(facing: CardinalFacing | undefined): boolean {
  return facing === 'E' || facing === 'W';
}

function makeCenteredAabb(cx: number, cy: number, halfW: number, halfH: number): AabbCollider {
  return {
    shape: 'aabb',
    minX: cx - halfW,
    maxX: cx + halfW,
    minY: cy - halfH,
    maxY: cy + halfH,
  };
}

function curbCornerOffset(facing: CardinalFacing | undefined): { ox: number; oy: number } {
  // Place slender curb-edge props near the outer corner of their tile (dist ~0.48 from tile center)
  // so A* waypoints along tile centers never deadlock head-on, while actors still collide solidly with the prop.
  switch (facing) {
    case 'N':
      return { ox: 0.34, oy: -0.34 };
    case 'S':
      return { ox: -0.34, oy: 0.34 };
    case 'E':
      return { ox: 0.34, oy: 0.34 };
    case 'W':
    default:
      return { ox: -0.34, oy: -0.34 };
  }
}

/**
 * Returns the exact sub-tile physical collider for a streetscape prop.
 * Returns null only for purely walkable ground foliage (`bush_cluster`).
 * Slender curb-edge props (streetlamps, hydrants, mailboxes, trash bins, signs,
 * bollards, traffic lights) receive tight circular colliders offset to the curb
 * corner so actors cannot walk or drive through them while still comfortably
 * passing along the sidewalk corridor on the same tile.
 */
export function getStreetPropCollider(prop: StreetProp): WorldObjectCollider | null {
  const cx = prop.tx;
  const cy = prop.ty;
  const horiz = isHorizontalFacing(prop.facing);
  const curb = curbCornerOffset(prop.facing);

  switch (prop.kind) {
    // Walkable decorative ground foliage
    case 'bush_cluster':
      return null;

    // Slender vertical / curb-edge props (offset to curb corner so sidewalk corridor stays passable)
    case 'streetlamp':
    case 'lantern_post':
      return { shape: 'circle', cx: cx + curb.ox, cy: cy + curb.oy, radius: 0.13 };
    case 'bollard':
    case 'traffic_sign':
    case 'street_sign':
      return { shape: 'circle', cx: cx + curb.ox, cy: cy + curb.oy, radius: 0.12 };
    case 'fire_hydrant':
      return { shape: 'circle', cx: cx + curb.ox, cy: cy + curb.oy, radius: 0.13 };
    case 'traffic_light':
      return { shape: 'circle', cx: cx + curb.ox, cy: cy + curb.oy, radius: 0.14 };
    case 'mailbox':
      return { shape: 'circle', cx: cx + curb.ox, cy: cy + curb.oy, radius: 0.14 };
    case 'trash_bin':
    case 'power_pole':
    case 'welcome_sign':
      return { shape: 'circle', cx: cx + curb.ox, cy: cy + curb.oy, radius: 0.15 };
    case 'water_fountain':
      return { shape: 'circle', cx, cy, radius: 0.22 };
    case 'bike_rack':
      return makeCenteredAabb(cx + curb.ox * 0.5, cy + curb.oy * 0.5, horiz ? 0.16 : 0.24, horiz ? 0.24 : 0.16);

    // Trees: solid trunk footprint so characters can pass under outer canopy without clipping trunks
    case 'birch_tree':
      return { shape: 'circle', cx, cy, radius: 0.22 };
    case 'pine_tree':
    case 'flowering_tree':
      return { shape: 'circle', cx, cy, radius: 0.25 };
    case 'park_tree':
    case 'oak_tree':
      return { shape: 'circle', cx, cy, radius: 0.28 };

    // Urban furniture & service structures (fitted to visual footprint)
    case 'bench':
      return makeCenteredAabb(cx, cy, horiz ? 0.24 : 0.42, horiz ? 0.42 : 0.24);
    case 'notice_board':
      return makeCenteredAabb(cx, cy, horiz ? 0.18 : 0.36, horiz ? 0.36 : 0.18);
    case 'fuel_pump':
      return makeCenteredAabb(cx, cy, horiz ? 0.24 : 0.30, horiz ? 0.30 : 0.24);
    case 'atm':
      return makeCenteredAabb(cx, cy, 0.32, 0.28);
    case 'vending_machine':
      return makeCenteredAabb(cx, cy, 0.34, 0.28);
    case 'planter':
      return makeCenteredAabb(cx, cy, 0.34, 0.34);
    case 'dumpster':
      return makeCenteredAabb(cx, cy, 0.42, 0.34);
    case 'bus_stop':
      return makeCenteredAabb(cx, cy, horiz ? 0.34 : 0.44, horiz ? 0.44 : 0.34);

    // Park centerpieces
    case 'fountain':
      return { shape: 'circle', cx, cy, radius: 0.46 };
    case 'gazebo':
      return makeCenteredAabb(cx, cy, 0.46, 0.46);
    case 'pond':
      return makeCenteredAabb(cx, cy, 0.48, 0.48);

    // Fences, walls & hedges (tight enough to prevent corner diagonal leakage)
    case 'wood_fence':
    case 'iron_fence':
    case 'brick_wall':
    case 'hedge':
      return makeCenteredAabb(cx, cy, 0.46, 0.46);
  }
}

/**
 * Returns true if a street prop kind has a physical collider (even if it does not
 * block A* tile-level pathfinding as a full 1x1 tile).
 */
export function hasStreetPropCollider(kind: StreetPropKind): boolean {
  return kind !== 'bush_cluster';
}

/**
 * Returns the exact sub-tile physical collider for an interior furniture prop.
 * Returns null for walkable furniture (`rug`).
 */
export function getFurnitureCollider(furniture: FurnitureProp): WorldObjectCollider | null {
  if (furniture.kind === 'rug' || furniture.blocksMovement === false) {
    return null;
  }
  return getFurnitureKindCollider(furniture.kind, furniture.tx, furniture.ty, furniture.facing);
}

export function getFurnitureKindCollider(
  kind: FurnitureKind,
  cx: number,
  cy: number,
  facing?: CardinalFacing,
): WorldObjectCollider | null {
  const horiz = isHorizontalFacing(facing);

  switch (kind) {
    case 'rug':
      return null;

    // Small circular props
    case 'lamp':
    case 'radio':
    case 'plant_pot':
      return { shape: 'circle', cx, cy, radius: 0.22 };
    case 'chair':
      return { shape: 'circle', cx, cy, radius: 0.24 };

    // Medium appliances & fixtures
    case 'sink':
    case 'toilet':
    case 'tv':
    case 'cash_register':
    case 'coffee_machine':
      return makeCenteredAabb(cx, cy, 0.34, 0.30);

    // Larger furniture & counters
    case 'sofa':
    case 'table':
    case 'dining_table':
    case 'desk':
    case 'counter':
    case 'pastry_case':
    case 'display_shelf':
      return makeCenteredAabb(cx, cy, horiz ? 0.36 : 0.40, horiz ? 0.40 : 0.36);

    // Heavy / wall-aligned fixtures & beds
    case 'fridge':
    case 'stove':
    case 'cabinet':
    case 'bookshelf':
    case 'wardrobe':
    case 'shower':
      return makeCenteredAabb(cx, cy, 0.40, 0.38);
    case 'bed':
    case 'medical_bed':
      return makeCenteredAabb(cx, cy, 0.42, 0.42);
  }
}

export function cardinalFacingToHeading(facing: CardinalFacing): number {
  switch (facing) {
    case 'E':
      return 0;
    case 'S':
      return Math.PI / 2;
    case 'W':
      return Math.PI;
    case 'N':
      return -Math.PI / 2;
  }
}

export interface VehicleCapsuleDimensions {
  axleOffset: number;
  radius: number;
}

/**
 * Dual-circle capsule dimensions in tiles (1 tile = 2.0m) matched to 3D `VEHICLE_SPECS`
 * so bumpers, hoods, trunks, and fenders never overhang colliders into poles or walls.
 */
export function getVehicleDimensions(
  kindOrTier: ParkedVehicleKind | VehicleTierId | 'player_car' = 'compact_sedan',
): VehicleCapsuleDimensions {
  switch (kindOrTier) {
    case 'delivery_truck':
      // 5.76m x 2.18m
      return { axleOffset: 0.895, radius: 0.545 };
    case 'van':
      // 4.70m x 2.04m
      return { axleOffset: 0.665, radius: 0.51 };
    case 'utility_pickup':
      // 4.86m x 2.02m
      return { axleOffset: 0.71, radius: 0.505 };
    case 'pickup':
      // 4.82m x 2.00m
      return { axleOffset: 0.705, radius: 0.5 };
    case 'executive_sedan':
      // 4.78m x 1.92m
      return { axleOffset: 0.715, radius: 0.48 };
    case 'sport_coupe':
      // 4.46m x 1.94m
      return { axleOffset: 0.63, radius: 0.485 };
    case 'taxi':
      // 4.36m x 1.86m
      return { axleOffset: 0.625, radius: 0.465 };
    case 'sedan':
      // 4.34m x 1.86m
      return { axleOffset: 0.62, radius: 0.465 };
    case 'city_hatch':
      // 3.94m x 1.80m
      return { axleOffset: 0.535, radius: 0.45 };
    case 'compact_sedan':
    case 'player_car':
    default:
      // 4.26m x 1.84m
      return { axleOffset: 0.605, radius: 0.46 };
  }
}

function getParkedVehicleDimensions(kind: ParkedVehicleKind): VehicleCapsuleDimensions {
  return getVehicleDimensions(kind);
}

/**
 * Returns a dual-circle capsule collider aligned to a parked vehicle's facing direction.
 */
export function getParkedVehicleCollider(vehicle: ParkedVehicle): CapsuleCollider {
  const { axleOffset, radius } = getParkedVehicleDimensions(vehicle.kind);
  const heading = cardinalFacingToHeading(vehicle.facing);
  const cosH = Math.cos(heading);
  const sinH = Math.sin(heading);
  return {
    shape: 'capsule',
    ax: vehicle.tx + cosH * axleOffset,
    ay: vehicle.ty + sinH * axleOffset,
    bx: vehicle.tx - cosH * axleOffset,
    by: vehicle.ty - sinH * axleOffset,
    radius,
  };
}

export type ObstacleMaterial = 'rigid_structure' | 'deformable_prop' | 'vehicle';

const DEFORMABLE_PROP_KINDS: ReadonlySet<StreetPropKind> = new Set<StreetPropKind>([
  'street_sign',
  'traffic_sign',
  'welcome_sign',
  'mailbox',
  'trash_bin',
  'bollard',
  'wood_fence',
  'fire_hydrant',
]);

/**
 * Classifies street props for differentiated collision physics:
 * deformable props bend/break above impact threshold and absorb partial momentum.
 */
export function getStreetPropMaterial(kind: StreetPropKind): ObstacleMaterial {
  return DEFORMABLE_PROP_KINDS.has(kind) ? 'deformable_prop' : 'rigid_structure';
}

/**
 * Relative vehicle mass used in rigid-body impulse & momentum transfer resolution.
 */
export function getVehicleMass(
  kind: ParkedVehicleKind | VehicleTierId | 'player_car',
): number {
  switch (kind) {
    case 'delivery_truck':
      return 2.4;
    case 'van':
      return 1.5;
    case 'utility_pickup':
      return 1.45;
    case 'pickup':
      return 1.35;
    case 'executive_sedan':
      return 1.28;
    case 'sport_coupe':
      return 1.08;
    case 'taxi':
      return 1.05;
    case 'city_hatch':
      return 0.9;
    case 'sedan':
    case 'compact_sedan':
    case 'player_car':
    default:
      return 1.0;
  }
}

