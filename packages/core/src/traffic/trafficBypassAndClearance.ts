import {
  type VehicleCapsuleDimensions,
  cardinalFacingToHeading,
  getVehicleDimensions,
} from '../physics/colliders.js';
import type { VehicleTierId } from '../progression/upgrades.js';
import type { WorldMap } from '../world/chunkGenerator.js';
import {
  type ParkedVehicle,
  type ParkedVehicleKind,
  WORLD_SIZE_TILES,
  isDrivableRoadTile,
} from '../world/types.js';

export const WIDE_PASS_CLEARANCE_MARGIN = 0.72;
export const WIDE_PASS_MAX_SPEED = 2.2;
export const WIDE_BYPASS_MIN_LAT_CLEARANCE = 0.55;
export const PLAYER_CAR_BYPASS_LAT_MARGIN = 0.44;
export const WIDE_HOLD_FORWARD_MARGIN = 1.35;
export const STANDARD_HOLD_FORWARD_MARGIN = 0.85;
export const PARKED_PLAYER_SPEED_THRESHOLD = 0.35;

export interface TrafficBypassBody {
  kind: ParkedVehicleKind;
  x: number;
  y: number;
  heading: number;
  speed: number;
  bypassOffset: number;
  brakeLightsOn: boolean;
}

function clampCoord(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

export function isWideTrafficVehicle(kind: ParkedVehicleKind): boolean {
  return kind === 'delivery_truck' || kind === 'van';
}

export function computeBypassObsLatClearance(
  selfDims: VehicleCapsuleDimensions,
  obsDims: VehicleCapsuleDimensions,
): number {
  return Math.max(1.25, selfDims.radius + obsDims.radius + WIDE_BYPASS_MIN_LAT_CLEARANCE);
}

export function computePlayerCarLateralThreshold(
  selfDims: VehicleCapsuleDimensions,
  playerDims: VehicleCapsuleDimensions,
): number {
  return selfDims.radius + playerDims.radius + PLAYER_CAR_BYPASS_LAT_MARGIN;
}

export function computeWidePassLateralLimit(
  selfDims: VehicleCapsuleDimensions,
  obsDims: VehicleCapsuleDimensions,
): number {
  return selfDims.radius + obsDims.radius + WIDE_PASS_CLEARANCE_MARGIN;
}

export function computeWidePassSpeedCap(
  selfKind: ParkedVehicleKind,
  selfDims: VehicleCapsuleDimensions,
  obsDims: VehicleCapsuleDimensions,
  predictedLateralGap: number,
  currentTargetSpeed: number,
  isShiftingLaterally = false,
): number {
  if (!isWideTrafficVehicle(selfKind)) {
    return currentTargetSpeed;
  }
  const tightLimit = computeWidePassLateralLimit(selfDims, obsDims);
  if (isShiftingLaterally || predictedLateralGap < tightLimit) {
    return Math.min(currentTargetSpeed, WIDE_PASS_MAX_SPEED);
  }
  return currentTargetSpeed;
}

export function findClearBypassOffset(params: {
  selfIndex: number;
  v: TrafficBypassBody;
  vehicles: ReadonlyArray<TrafficBypassBody>;
  obsX: number;
  obsY: number;
  obsLatSigned: number;
  forward: number;
  fx: number;
  fy: number;
  rx: number;
  ry: number;
  world: WorldMap;
  obsKind?: ParkedVehicleKind | VehicleTierId;
  parkedList?: ReadonlyArray<ParkedVehicle>;
}): number | null {
  const {
    selfIndex,
    v,
    vehicles,
    obsX,
    obsY,
    obsLatSigned,
    forward,
    fx,
    fy,
    rx,
    ry,
    world,
    obsKind = 'compact_sedan',
    parkedList = [],
  } = params;

  const selfDims = getVehicleDimensions(v.kind);
  const obsDims = getVehicleDimensions(obsKind);
  const minObsLatClearance = computeBypassObsLatClearance(selfDims, obsDims);

  // Measure obstacle relative to the UNSHIFTED spline lane center to prevent oscillation mid-pass.
  const laneShift = v.bypassOffset;
  const baseX = v.x - rx * laneShift;
  const baseY = v.y - ry * laneShift;
  const obsLaneLat = obsLatSigned + laneShift;
  const candidates: ReadonlyArray<number> =
    obsLaneLat < -0.15 ? [0.95, -1.65, -2.05] : [-1.65, -2.05, 0.95];

  for (const candidate of candidates) {
    if (Math.abs(candidate - obsLaneLat) < minObsLatClearance) {
      continue;
    }
    const besideX = obsX + rx * (candidate - obsLaneLat);
    const besideY = obsY + ry * (candidate - obsLaneLat);
    const outerSide = candidate >= obsLaneLat ? 1 : -1;
    const outerMargin = selfDims.radius * 0.65 * outerSide;
    const besideOuterX = besideX + rx * outerMargin;
    const besideOuterY = besideY + ry * outerMargin;
    const midX = baseX + fx * Math.max(0.5, forward * 0.5) + rx * candidate;
    const midY = baseY + fy * Math.max(0.5, forward * 0.5) + ry * candidate;
    if (
      !isDrivableRoadTile(world.getTile(Math.round(besideX), Math.round(besideY))) ||
      !isDrivableRoadTile(world.getTile(Math.round(besideOuterX), Math.round(besideOuterY))) ||
      !isDrivableRoadTile(world.getTile(Math.round(midX), Math.round(midY)))
    ) {
      continue;
    }

    let blocked = false;
    for (let j = 0; j < vehicles.length; j += 1) {
      if (j === selfIndex) continue;
      const other = vehicles[j]!;
      const oDims = getVehicleDimensions(other.kind);
      const odx = other.x - baseX;
      const ody = other.y - baseY;
      const oFwd = odx * fx + ody * fy;
      const oLat = odx * rx + ody * ry;
      const minOLat = Math.max(1.45, selfDims.radius + oDims.radius + 0.35);
      if (
        oFwd > -4.0 &&
        oFwd < Math.max(0, forward) + 8.5 &&
        Math.abs(oLat - candidate) < minOLat
      ) {
        blocked = true;
        break;
      }
    }

    if (!blocked) {
      for (let p = 0; p < parkedList.length; p += 1) {
        const pv = parkedList[p]!;
        const pdx = pv.tx - baseX;
        const pdy = pv.ty - baseY;
        if (Math.abs(pdx) > 16 || Math.abs(pdy) > 16) continue;
        const pFwd = pdx * fx + pdy * fy;
        if (pFwd <= -2.5 || pFwd >= Math.max(0, forward) + 5.5) continue;
        const pDims = getVehicleDimensions(pv.kind);
        const pHeading = cardinalFacingToHeading(pv.facing);
        const sinDiff = Math.abs(-Math.sin(pHeading) * fx + Math.cos(pHeading) * fy);
        const pvHalfLat = pDims.axleOffset * sinDiff + pDims.radius;
        const pLat = pdx * rx + pdy * ry;
        const minPLat = selfDims.radius + pvHalfLat + 0.25;
        if (Math.abs(pLat - candidate) < minPLat) {
          if (Math.hypot(pv.tx - obsX, pv.ty - obsY) < 0.25) continue;
          blocked = true;
          break;
        }
      }
    }

    if (!blocked) {
      return candidate;
    }
  }

  return null;
}

/**
 * Enforces dual-circle capsule separation between moving traffic vehicles and a stationary
 * player car so wide trucks or cars never clip through a curb-parked player vehicle.
 * Only pushes the traffic vehicle outward — never teleports the player car.
 */
export function separateTrafficFromParkedPlayerCar(
  vehicles: ReadonlyArray<TrafficBypassBody>,
  carX: number,
  carY: number,
  carHeading: number,
  carSpeed: number,
  carTierId: VehicleTierId | 'compact_sedan' = 'compact_sedan',
): void {
  if (vehicles.length === 0 || Math.abs(carSpeed) >= PARKED_PLAYER_SPEED_THRESHOLD) {
    return;
  }
  const pDims = getVehicleDimensions(carTierId);
  const pCos = Math.cos(carHeading);
  const pSin = Math.sin(carHeading);
  const pCircles = [
    { cx: carX + pCos * pDims.axleOffset, cy: carY + pSin * pDims.axleOffset },
    { cx: carX - pCos * pDims.axleOffset, cy: carY - pSin * pDims.axleOffset },
  ];

  for (let i = 0; i < vehicles.length; i += 1) {
    const v = vehicles[i]!;
    if (Math.abs(v.x - carX) > 4.6 || Math.abs(v.y - carY) > 4.6) {
      continue;
    }
    const vDims = getVehicleDimensions(v.kind);
    const vCos = Math.cos(v.heading);
    const vSin = Math.sin(v.heading);
    const minDist = vDims.radius + pDims.radius + 0.04;
    const minDistSq = minDist * minDist;
    for (let iter = 0; iter < 2; iter += 1) {
      let pushed = false;
      for (const sV of [1, -1] as const) {
        for (const pc of pCircles) {
          const vcx = v.x + vCos * vDims.axleOffset * sV;
          const vcy = v.y + vSin * vDims.axleOffset * sV;
          const dx = vcx - pc.cx;
          const dy = vcy - pc.cy;
          const dSq = dx * dx + dy * dy;
          if (dSq < minDistSq) {
            let nx = 1;
            let ny = 0;
            let pen = minDist;
            if (dSq > 1e-8) {
              const dist = Math.sqrt(dSq);
              nx = dx / dist;
              ny = dy / dist;
              pen = minDist - dist;
            } else {
              const cDx = v.x - carX;
              const cDy = v.y - carY;
              const cLen = Math.hypot(cDx, cDy);
              if (cLen > 1e-6) {
                nx = cDx / cLen;
                ny = cDy / cLen;
              }
            }
            v.x = clampCoord(v.x + nx * pen, 1, WORLD_SIZE_TILES - 2);
            v.y = clampCoord(v.y + ny * pen, 1, WORLD_SIZE_TILES - 2);
            v.speed *= 0.25;
            v.brakeLightsOn = true;
            pushed = true;
          }
        }
      }
      if (!pushed) break;
    }
  }
}
