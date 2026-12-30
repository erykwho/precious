import {
  type VehicleCapsuleDimensions,
  cardinalFacingToHeading,
  getVehicleDimensions,
} from '../physics/colliders.js';
import type { VehicleTierId } from '../progression/upgrades.js';
import type { WorldMap } from '../world/chunkGenerator.js';
import { isNearRoadIntersection } from '../world/fixedWorld.js';
import {
  type ParkedVehicle,
  type ParkedVehicleKind,
  WORLD_SIZE_TILES,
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
  vx?: number;
  vy?: number;
  /** Optional legacy field retained only for backwards compatibility with older unit tests. */
  bypassOffset?: number;
  brakeLightsOn: boolean;
}

export interface SafeOvertakePlan {
  laneShift: number;
  predictedLatGap: number;
}

function clampCoord(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

export function isWideTrafficVehicle(kind: ParkedVehicleKind): boolean {
  return kind === 'delivery_truck' || kind === 'van';
}

const drivableMaskCache = new WeakMap<ReadonlyArray<string>, Uint8Array>();

const OVERTAKE_CANDIDATES_LEFT: ReadonlyArray<number> = [-1.45, -1.75, -2.05];
const OVERTAKE_CANDIDATES_NUDGE: ReadonlyArray<number> = [-1.45, -1.75, -2.05, 0.35];
const OVERTAKE_STATIONS: ReadonlyArray<number> = [0.25, 0.5, 0.75, 1.0];

/**
 * Returns a cached 1-byte-per-tile bitmap (`1` for `'road' | 'bridge'`, `0` otherwise)
 * keyed weakly by `fixed.tiles` so hot OBB checks avoid repeated string comparisons.
 */
export function getDrivableTileMask(tiles: ReadonlyArray<string>): Uint8Array {
  let mask = drivableMaskCache.get(tiles);
  if (!mask) {
    const len = tiles.length;
    mask = new Uint8Array(len);
    for (let i = 0; i < len; i += 1) {
      const t = tiles[i];
      if (t === 'road' || t === 'bridge') {
        mask[i] = 1;
      }
    }
    drivableMaskCache.set(tiles, mask);
  }
  return mask;
}

function isMaskDrivableAt(
  mask: Uint8Array,
  w: number,
  h: number,
  px: number,
  py: number,
): boolean {
  const rx = Math.round(px);
  const ry = Math.round(py);
  if (rx < 0 || ry < 0 || rx >= w || ry >= h) return false;
  return mask[ry * w + rx] === 1;
}

/**
 * Zero-allocation fast OBB drivable check using precomputed mask, trig `(cosH, sinH)`, and `(halfL, halfW)`.
 * Checks center + 4 hull corners + 2 lateral midpoints identically to `isVehicleObbOnDrivableRoad`.
 */
export function isVehicleObbOnDrivableMask(
  mask: Uint8Array,
  w: number,
  h: number,
  x: number,
  y: number,
  cosH: number,
  sinH: number,
  halfL: number,
  halfW: number,
): boolean {
  if (!isMaskDrivableAt(mask, w, h, x, y)) {
    return false;
  }
  const flX = cosH * halfL;
  const flY = sinH * halfL;
  const rwX = -sinH * halfW;
  const rwY = cosH * halfW;

  return (
    isMaskDrivableAt(mask, w, h, x + flX + rwX, y + flY + rwY) &&
    isMaskDrivableAt(mask, w, h, x + flX - rwX, y + flY - rwY) &&
    isMaskDrivableAt(mask, w, h, x - flX + rwX, y - flY + rwY) &&
    isMaskDrivableAt(mask, w, h, x - flX - rwX, y - flY - rwY) &&
    isMaskDrivableAt(mask, w, h, x + rwX, y + rwY) &&
    isMaskDrivableAt(mask, w, h, x - rwX, y - rwY)
  );
}

/**
 * Checks whether a vehicle's oriented bounding box (center + 4 corners + lateral midpoints)
 * using its real hull dimensions stays strictly on drivable road/bridge tiles.
 * Envelopes the QA sidewalk audit footprint so traffic never clips curbs or climbs sidewalks.
 */
export function isVehicleObbOnDrivableRoad(
  world: WorldMap,
  x: number,
  y: number,
  heading: number,
  kind: ParkedVehicleKind | VehicleTierId,
  margin = 0,
): boolean {
  if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(heading)) {
    return false;
  }
  const fixed = world.getFixedWorldData();
  const mask = getDrivableTileMask(fixed.tiles);
  const w = fixed.width;
  const h = fixed.height;

  const dims = getVehicleDimensions(kind);
  const safeMargin = Number.isFinite(margin) && margin > 0 ? margin : 0;
  const halfL = Math.max(dims.axleOffset + dims.radius * 0.65, 0.85) + safeMargin * 0.75;
  const halfW = Math.max(dims.radius, 0.44) + safeMargin;

  return isVehicleObbOnDrivableMask(
    mask,
    w,
    h,
    x,
    y,
    Math.cos(heading),
    Math.sin(heading),
    halfL,
    halfW,
  );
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

/**
 * Verified opposing-lane overtake planner for Ackermann pure-pursuit traffic:
 * - Never overtakes inside or immediately next to an intersection (< 5.5 tiles)
 * - Strictly prefers opposing-lane (left) shifts and rejects any curb/sidewalk climb
 * - Verifies full 6-station vehicle-kind OBB corridor stays on drivable asphalt
 * - Verifies oncoming traffic closing distance and parked vehicles along opposing curb
 */
export function planSafeOvertakeOffset(params: {
  selfIndex: number;
  v: TrafficBypassBody;
  vehicles: ReadonlyArray<TrafficBypassBody>;
  laneCenterX: number;
  laneCenterY: number;
  obsX: number;
  obsY: number;
  forward: number;
  fx: number;
  fy: number;
  rx: number;
  ry: number;
  world: WorldMap;
  obsKind?: ParkedVehicleKind | VehicleTierId;
  parkedList?: ReadonlyArray<ParkedVehicle>;
  allowNearIntersection?: boolean;
}): SafeOvertakePlan | null {
  const {
    selfIndex,
    v,
    vehicles,
    laneCenterX,
    laneCenterY,
    obsX,
    obsY,
    forward,
    fx,
    fy,
    rx,
    ry,
    world,
    obsKind = 'compact_sedan',
    parkedList = [],
    allowNearIntersection = false,
  } = params;

  if (!allowNearIntersection && isNearRoadIntersection(obsX, obsY, 5.5)) {
    return null;
  }

  const fixed = world.getFixedWorldData();
  const mask = getDrivableTileMask(fixed.tiles);
  const mapW = fixed.width;
  const mapH = fixed.height;

  const selfDims = getVehicleDimensions(v.kind);
  const obsDims = getVehicleDimensions(obsKind);
  const minObsLatClearance = computeBypassObsLatClearance(selfDims, obsDims);

  const obsDx = obsX - laneCenterX;
  const obsDy = obsY - laneCenterY;
  const obsLaneLat = obsDx * rx + obsDy * ry;
  const obsFwdFromBase = obsDx * fx + obsDy * fy;

  // Strictly favor opposing lane (left: negative shift); only permit a mild right nudge
  // when the obstacle sits well left of lane center (and still verified by full OBB).
  const candidates = obsLaneLat < -0.4 ? OVERTAKE_CANDIDATES_NUDGE : OVERTAKE_CANDIDATES_LEFT;

  const selfHalfLen = selfDims.axleOffset + selfDims.radius;
  const selfObbHalfL = Math.max(selfDims.axleOffset + selfDims.radius * 0.65, 0.85);
  const selfObbHalfW = Math.max(selfDims.radius, 0.44);
  const obsHalfLen = obsDims.axleOffset + obsDims.radius;
  const minClearFwd = Math.max(0.5, obsFwdFromBase) + obsHalfLen + 0.5;
  const desiredExitFwd = Math.max(0, obsFwdFromBase) + obsHalfLen + selfHalfLen + 2.5;
  // Clamp exit lookahead to where the road continues with full front-bumper clearance
  let passExitFwd = minClearFwd;
  for (let probe = minClearFwd; probe <= desiredExitFwd; probe += 0.75) {
    const px = laneCenterX + fx * probe;
    const py = laneCenterY + fy * probe;
    const frontX = px + fx * selfHalfLen;
    const frontY = py + fy * selfHalfLen;
    if (
      frontX < 1.2 ||
      frontX > WORLD_SIZE_TILES - 2.2 ||
      frontY < 1.2 ||
      frontY > WORLD_SIZE_TILES - 2.2 ||
      !isMaskDrivableAt(mask, mapW, mapH, px, py) ||
      !isMaskDrivableAt(mask, mapW, mapH, frontX, frontY)
    ) {
      break;
    }
    passExitFwd = probe;
  }

  if (
    !allowNearIntersection &&
    isNearRoadIntersection(laneCenterX + fx * passExitFwd, laneCenterY + fy * passExitFwd, 5.5)
  ) {
    return null;
  }

  for (let cIdx = 0; cIdx < candidates.length; cIdx += 1) {
    const candidate = candidates[cIdx]!;
    const predictedLatGap = Math.abs(candidate - obsLaneLat);
    if (predictedLatGap < minObsLatClearance) {
      continue;
    }

    // 1. Verify full corridor OBB (beside obstacle + entry/mid/exit stations) stays on asphalt
    const besideX = laneCenterX + fx * obsFwdFromBase + rx * candidate;
    const besideY = laneCenterY + fy * obsFwdFromBase + ry * candidate;
    if (
      !isVehicleObbOnDrivableMask(
        mask,
        mapW,
        mapH,
        besideX,
        besideY,
        fx,
        fy,
        selfObbHalfL,
        selfObbHalfW,
      )
    ) {
      continue;
    }

    let corridorDrivable = true;
    for (let sIdx = 0; sIdx < OVERTAKE_STATIONS.length; sIdx += 1) {
      const frac = OVERTAKE_STATIONS[sIdx]!;
      const sFwd = passExitFwd * frac;
      const shiftAtStation = frac < 0.3 ? candidate * 0.55 : candidate;
      const sx = laneCenterX + fx * sFwd + rx * shiftAtStation;
      const sy = laneCenterY + fy * sFwd + ry * shiftAtStation;
      if (
        !isVehicleObbOnDrivableMask(
          mask,
          mapW,
          mapH,
          sx,
          sy,
          fx,
          fy,
          selfObbHalfL,
          selfObbHalfW,
        )
      ) {
        corridorDrivable = false;
        break;
      }
    }
    if (!corridorDrivable) {
      continue;
    }

    // 2. Verify oncoming & same-direction traffic clearance along opposing corridor
    let blocked = false;
    for (let j = 0; j < vehicles.length; j += 1) {
      if (j === selfIndex) continue;
      const other = vehicles[j]!;
      const oDims = getVehicleDimensions(other.kind);
      const odx = other.x - laneCenterX;
      const ody = other.y - laneCenterY;
      const oFwd = odx * fx + ody * fy;
      const oLat = odx * rx + ody * ry;
      const minOLat = Math.max(1.45, selfDims.radius + oDims.radius + 0.38);

      const oCos = Math.cos(other.heading);
      const oSin = Math.sin(other.heading);
      const oVx = other.vx ?? oCos * other.speed;
      const oVy = other.vy ?? oSin * other.speed;
      const headingDot = oCos * fx + oSin * fy;
      const isOncoming = oVx * fx + oVy * fy < -0.2 || headingDot < -0.25;

      if (isOncoming) {
        // Account for road-curve chord sagitta when scanning oncoming traffic up to 20+ tiles ahead
        const curveLatAllowance = minOLat + Math.max(0, oFwd) * 0.22;
        if (Math.abs(oLat - candidate) >= curveLatAllowance) {
          continue;
        }
        const otherHalfLen = oDims.axleOffset + oDims.radius;
        const estPassDist = passExitFwd + 1.0;
        const estPassTimeSec = estPassDist / 2.8;
        const oncomingSpeed = Math.max(2.8, Math.abs(other.speed));
        const movingClosingLimit = Math.min(
          28.0,
          Math.max(
            Math.max(0, forward) + 14.5 + Math.abs(other.speed) * 1.6,
            estPassDist + estPassTimeSec * oncomingSpeed,
          ),
        );
        // Stationary/yielding oncoming cars are not closing at cruise speed; ensure full pass + merge clearance before them
        const stoppedLimit = Math.max(
          Math.max(0, forward) + 5.0,
          passExitFwd + selfHalfLen + otherHalfLen + 1.0,
        );
        const closingLimit =
          Math.abs(other.speed) < 0.25
            ? stoppedLimit
            : other.brakeLightsOn && Math.abs(other.speed) < 2.4
              ? stoppedLimit + Math.abs(other.speed) * 0.55
              : movingClosingLimit;
        const minOncomingFwd = Math.abs(other.speed) > 1.0 ? 0.5 : -1.0;
        if (oFwd > minOncomingFwd && oFwd < closingLimit) {
          blocked = true;
          break;
        }
      } else {
        if (Math.abs(oLat - candidate) >= minOLat) {
          continue;
        }
        // Ignore the obstacle itself if it happens to be another traffic car we're overtaking
        const dObsX = other.x - obsX;
        const dObsY = other.y - obsY;
        if (dObsX * dObsX + dObsY * dObsY < 0.35 * 0.35) {
          continue;
        }
        const oHalfLen = oDims.axleOffset + oDims.radius;
        const rearOverlapLimit = -(selfHalfLen + oHalfLen + 0.25);
        const otherFwdSpeed = oVx * fx + oVy * fy;
        // Only block on a trailing same-direction vehicle strictly behind our rear bumper if it is
        // actively closing/overtaking from behind — never block on a stopped/queued follower behind us!
        const minTrailingFwd =
          otherFwdSpeed > Math.max(0.6, Math.abs(v.speed) + 0.4) ? -4.5 : rearOverlapLimit;
        if (oFwd > minTrailingFwd && oFwd < Math.max(0, forward) + 9.0) {
          blocked = true;
          break;
        }
      }
    }

    // 3. Verify no curb-parked vehicles occupy the opposing corridor
    if (!blocked) {
      for (let p = 0; p < parkedList.length; p += 1) {
        const pv = parkedList[p]!;
        const pdx = pv.tx - laneCenterX;
        const pdy = pv.ty - laneCenterY;
        if (Math.abs(pdx) > 18 || Math.abs(pdy) > 18) continue;
        const pFwd = pdx * fx + pdy * fy;
        if (pFwd <= -2.5 || pFwd >= Math.max(0, forward) + 6.5) continue;
        const pDims = getVehicleDimensions(pv.kind);
        const pHeading = cardinalFacingToHeading(pv.facing);
        const sinDiff = Math.abs(-Math.sin(pHeading) * fx + Math.cos(pHeading) * fy);
        const pvHalfLat = pDims.axleOffset * sinDiff + pDims.radius;
        const pLat = pdx * rx + pdy * ry;
        const minPLat = selfDims.radius + pvHalfLat + 0.28;
        if (Math.abs(pLat - candidate) < minPLat) {
          const dObsX = pv.tx - obsX;
          const dObsY = pv.ty - obsY;
          if (dObsX * dObsX + dObsY * dObsY < 0.25 * 0.25) continue;
          blocked = true;
          break;
        }
      }
    }

    if (!blocked) {
      return { laneShift: candidate, predictedLatGap };
    }
  }

  return null;
}

/**
 * Legacy bypass offset helper retained for backwards compatibility with existing unit tests.
 * Routes strictly through the road-OBB-validated overtake planner so curb climbs are impossible.
 */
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
  const laneShift = params.v.bypassOffset ?? 0;
  const baseX = params.v.x - params.rx * laneShift;
  const baseY = params.v.y - params.ry * laneShift;
  const plan = planSafeOvertakeOffset({
    selfIndex: params.selfIndex,
    v: params.v,
    vehicles: params.vehicles,
    laneCenterX: baseX,
    laneCenterY: baseY,
    obsX: params.obsX,
    obsY: params.obsY,
    forward: params.forward,
    fx: params.fx,
    fy: params.fy,
    rx: params.rx,
    ry: params.ry,
    world: params.world,
    obsKind: params.obsKind,
    parkedList: params.parkedList,
    allowNearIntersection: true,
  });
  return plan ? plan.laneShift : null;
}

/**
 * Enforces dual-circle capsule separation between moving traffic vehicles and a stationary
 * player car so wide trucks or cars never clip through a curb-parked player vehicle.
 * Only pushes the traffic vehicle outward — never teleports the player car.
 * When `world` is provided, clamps pushes strictly onto drivable road tiles, forbids
 * sideways displacement while stopped/crawling (`|v.speed| < 0.4`), and bounds moving
 * lateral nudge to `<= min(0.04, 0.008 * |speed|)`.
 */
export function separateTrafficFromParkedPlayerCar(
  vehicles: ReadonlyArray<TrafficBypassBody>,
  carX: number,
  carY: number,
  carHeading: number,
  carSpeed: number,
  carTierId: VehicleTierId | 'compact_sedan' = 'compact_sedan',
  world?: WorldMap,
): void {
  if (vehicles.length === 0 || Math.abs(carSpeed) >= PARKED_PLAYER_SPEED_THRESHOLD) {
    return;
  }
  const pDims = getVehicleDimensions(carTierId);
  const pCos = Math.cos(carHeading);
  const pSin = Math.sin(carHeading);
  const pAx = carX + pCos * pDims.axleOffset;
  const pAy = carY + pSin * pDims.axleOffset;
  const pBx = carX - pCos * pDims.axleOffset;
  const pBy = carY - pSin * pDims.axleOffset;

  let mask: Uint8Array | null = null;
  let mapW = 0;
  let mapH = 0;
  if (world) {
    const fixed = world.getFixedWorldData();
    mask = getDrivableTileMask(fixed.tiles);
    mapW = fixed.width;
    mapH = fixed.height;
  }

  for (let i = 0; i < vehicles.length; i += 1) {
    const v = vehicles[i]!;
    if (Math.abs(v.x - carX) > 4.6 || Math.abs(v.y - carY) > 4.6) {
      continue;
    }
    const vDims = getVehicleDimensions(v.kind);
    const vCos = Math.cos(v.heading);
    const vSin = Math.sin(v.heading);
    const vObbHalfL = Math.max(vDims.axleOffset + vDims.radius * 0.65, 0.85);
    const vObbHalfW = Math.max(vDims.radius, 0.44);
    const minDist = vDims.radius + pDims.radius + 0.04;
    const minDistSq = minDist * minDist;

    for (let iter = 0; iter < 2; iter += 1) {
      let pushed = false;
      for (let sVi = 0; sVi < 2; sVi += 1) {
        const sV = sVi === 0 ? 1 : -1;
        for (let pCi = 0; pCi < 2; pCi += 1) {
          const pcx = pCi === 0 ? pAx : pBx;
          const pcy = pCi === 0 ? pAy : pBy;
          const vcx = v.x + vCos * vDims.axleOffset * sV;
          const vcy = v.y + vSin * vDims.axleOffset * sV;
          const dx = vcx - pcx;
          const dy = vcy - pcy;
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
              const cLen = Math.sqrt(cDx * cDx + cDy * cDy);
              if (cLen > 1e-6) {
                nx = cDx / cLen;
                ny = cDy / cLen;
              }
            }

            let pushDx = nx * pen;
            let pushDy = ny * pen;
            if (mask) {
              const vRx = -vSin;
              const vRy = vCos;
              const longProj = pushDx * vCos + pushDy * vSin;
              const latProj = pushDx * vRx + pushDy * vRy;
              const absSpd = Math.abs(v.speed);
              const maxLatPush = absSpd < 0.4 ? 0 : Math.min(0.04, absSpd * 0.008);
              const clampedLat = clampCoord(latProj, -maxLatPush, maxLatPush);
              pushDx = vCos * longProj + vRx * clampedLat;
              pushDy = vSin * longProj + vRy * clampedLat;
              const tryApply = (dxTry: number, dyTry: number): boolean => {
                const candX = clampCoord(v.x + dxTry, 1, WORLD_SIZE_TILES - 2);
                const candY = clampCoord(v.y + dyTry, 1, WORLD_SIZE_TILES - 2);
                if (
                  isVehicleObbOnDrivableMask(
                    mask!,
                    mapW,
                    mapH,
                    candX,
                    candY,
                    vCos,
                    vSin,
                    vObbHalfL,
                    vObbHalfW,
                  )
                ) {
                  v.x = candX;
                  v.y = candY;
                  return true;
                }
                return false;
              };
              if (!tryApply(pushDx, pushDy)) {
                const lDx = vCos * longProj;
                const lDy = vSin * longProj;
                if (!tryApply(lDx, lDy)) {
                  if (!tryApply(pushDx * 0.5, pushDy * 0.5)) {
                    tryApply(pushDx * 0.25, pushDy * 0.25);
                  }
                }
              }
            } else {
              v.x = clampCoord(v.x + pushDx, 1, WORLD_SIZE_TILES - 2);
              v.y = clampCoord(v.y + pushDy, 1, WORLD_SIZE_TILES - 2);
            }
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
