import type {
  CarState,
  CardinalFacing,
  GameSpeed,
  ParkedVehicleKind,
  VehicleSurface,
  WeatherKind,
} from '@precious/core';
import {
  type CameraProjection,
  DEFAULT_PITCH,
  DEFAULT_PROJECTION,
  DEFAULT_YAW,
  HALF_TILE_W,
  createCameraProjection,
} from './isoMath';

export type VehicleVisualKind = 'player_sedan' | ParkedVehicleKind;
export type WheelSlot = 'FL' | 'FR' | 'RL' | 'RR';
export type VehicleParticleKind = 'exhaust' | 'dust' | 'spray' | 'drift';

export const VEHICLE_EFFECTS_POOL_SIZE = 64;
const TWO_PI = Math.PI * 2;
const LOCAL_PX_TO_TILE = 1 / HALF_TILE_W;

// Fixed world-space directional sun vector (normalized tile-space + vertical elevation)
const SUN_LEN = Math.hypot(-0.55, -0.75, 0.72);
const SUN_X = -0.55 / SUN_LEN;
const SUN_Y = -0.75 / SUN_LEN;
const SUN_Z = 0.72 / SUN_LEN;

export interface VehicleSpec {
  kind: VehicleVisualKind;
  halfL: number;
  halfW: number;
  bodyBottomZ: number;
  beltZ: number;
  hoodZ: number;
  roofZ: number;
  wheelBaseHalf: number;
  wheelTrackHalf: number;
  wheelRadius: number;
  wheelWidth: number;
  cabinFrontL: number;
  cabinRearL: number;
  roofFrontL: number;
  roofRearL: number;
  roofInsetW: number;
  shadowHeightScale: number;
  hasCargoBed: boolean;
  hasCargoBox: boolean;
  hasTaxiSign: boolean;
  hasVanWindowStrip: boolean;
}

export const VEHICLE_SPECS: Readonly<Record<VehicleVisualKind, VehicleSpec>> = {
  player_sedan: {
    kind: 'player_sedan',
    halfL: 21.5,
    halfW: 9.0,
    bodyBottomZ: 2.2,
    beltZ: 9.8,
    hoodZ: 9.2,
    roofZ: 17.6,
    wheelBaseHalf: 13.4,
    wheelTrackHalf: 8.6,
    wheelRadius: 4.1,
    wheelWidth: 2.3,
    cabinFrontL: 9.2,
    cabinRearL: -12.4,
    roofFrontL: 4.2,
    roofRearL: -8.6,
    roofInsetW: 1.8,
    shadowHeightScale: 0.36,
    hasCargoBed: false,
    hasCargoBox: false,
    hasTaxiSign: false,
    hasVanWindowStrip: false,
  },
  sedan: {
    kind: 'sedan',
    halfL: 19.5,
    halfW: 8.6,
    bodyBottomZ: 2.2,
    beltZ: 9.2,
    hoodZ: 8.7,
    roofZ: 16.8,
    wheelBaseHalf: 12.0,
    wheelTrackHalf: 8.2,
    wheelRadius: 3.9,
    wheelWidth: 2.2,
    cabinFrontL: 8.5,
    cabinRearL: -11.4,
    roofFrontL: 3.8,
    roofRearL: -7.8,
    roofInsetW: 1.7,
    shadowHeightScale: 0.34,
    hasCargoBed: false,
    hasCargoBox: false,
    hasTaxiSign: false,
    hasVanWindowStrip: false,
  },
  taxi: {
    kind: 'taxi',
    halfL: 19.5,
    halfW: 8.6,
    bodyBottomZ: 2.2,
    beltZ: 9.2,
    hoodZ: 8.7,
    roofZ: 16.8,
    wheelBaseHalf: 12.0,
    wheelTrackHalf: 8.2,
    wheelRadius: 3.9,
    wheelWidth: 2.2,
    cabinFrontL: 8.5,
    cabinRearL: -11.4,
    roofFrontL: 3.8,
    roofRearL: -7.8,
    roofInsetW: 1.7,
    shadowHeightScale: 0.35,
    hasCargoBed: false,
    hasCargoBox: false,
    hasTaxiSign: true,
    hasVanWindowStrip: false,
  },
  pickup: {
    kind: 'pickup',
    halfL: 21.0,
    halfW: 9.2,
    bodyBottomZ: 2.8,
    beltZ: 10.4,
    hoodZ: 10.0,
    roofZ: 18.2,
    wheelBaseHalf: 13.0,
    wheelTrackHalf: 8.8,
    wheelRadius: 4.3,
    wheelWidth: 2.5,
    cabinFrontL: 10.4,
    cabinRearL: -1.8,
    roofFrontL: 6.2,
    roofRearL: -1.0,
    roofInsetW: 1.4,
    shadowHeightScale: 0.39,
    hasCargoBed: true,
    hasCargoBox: false,
    hasTaxiSign: false,
    hasVanWindowStrip: false,
  },
  van: {
    kind: 'van',
    halfL: 21.0,
    halfW: 9.4,
    bodyBottomZ: 2.4,
    beltZ: 10.8,
    hoodZ: 10.4,
    roofZ: 19.8,
    wheelBaseHalf: 13.2,
    wheelTrackHalf: 9.0,
    wheelRadius: 4.2,
    wheelWidth: 2.4,
    cabinFrontL: 16.4,
    cabinRearL: -19.2,
    roofFrontL: 12.4,
    roofRearL: -18.2,
    roofInsetW: 1.1,
    shadowHeightScale: 0.43,
    hasCargoBed: false,
    hasCargoBox: false,
    hasTaxiSign: false,
    hasVanWindowStrip: true,
  },
  delivery_truck: {
    kind: 'delivery_truck',
    halfL: 23.0,
    halfW: 9.8,
    bodyBottomZ: 2.8,
    beltZ: 10.2,
    hoodZ: 9.8,
    roofZ: 22.8,
    wheelBaseHalf: 14.5,
    wheelTrackHalf: 9.4,
    wheelRadius: 4.4,
    wheelWidth: 2.6,
    cabinFrontL: 21.4,
    cabinRearL: 7.4,
    roofFrontL: 18.6,
    roofRearL: 8.0,
    roofInsetW: 1.2,
    shadowHeightScale: 0.48,
    hasCargoBed: false,
    hasCargoBox: true,
    hasTaxiSign: false,
    hasVanWindowStrip: false,
  },
};

export interface VehicleBasis {
  heading: number;
  cosH: number;
  sinH: number;
  camYaw: number;
  camPitch: number;
  sinPitch: number;
  zScale: number;
  alongX: number;
  alongY: number;
  rightX: number;
  rightY: number;
}

export interface VehicleWheelTransform {
  slot: WheelSlot;
  isFront: boolean;
  sideSign: -1 | 1;
  centerL: number;
  centerW: number;
  centerZ: number;
  screenX: number;
  screenY: number;
  wheelHeading: number;
  wheelBasis: VehicleBasis;
  spinPhase: number;
  isNearSide: boolean;
  depthY: number;
}

export interface VehicleLightAnchors {
  beamAngle: number;
  headlights: readonly [[number, number], [number, number]];
  taillights: readonly [[number, number], [number, number]];
  reverseLights: readonly [[number, number], [number, number]];
  tailpipe: readonly [number, number];
  frontRoad: readonly [number, number];
  rearRoad: readonly [number, number];
  rearWheelsWorld: readonly [[number, number], [number, number]];
}

export interface DepthSortableFace {
  depthY: number;
  tieBreaker: number;
}

export interface VehicleParticle {
  active: boolean;
  kind: VehicleParticleKind;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  /** World tile-space position & velocity for camera-independent re-projection */
  tx: number;
  ty: number;
  vtx: number;
  vty: number;
  age: number;
  maxAge: number;
  radius: number;
  color: number;
  alpha: number;
}

export interface VehicleEffectsState {
  particles: VehicleParticle[];
  nextSlot: number;
  prngState: number;
  exhaustAccum: number;
  dustAccum: number;
  sprayAccum: number;
  driftAccum: number;
}

export interface VehicleEffectsStepInput {
  car: CarState;
  carWorldX: number;
  carWorldY: number;
  carFuel: number;
  carHealth?: number;
  weatherKind: WeatherKind;
  simSpeed: GameSpeed;
  isAlive: boolean;
}

export function safeNum(v: number, fallback = 0): number {
  return Number.isFinite(v) ? v : fallback;
}

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

/**
 * Exact cardinal-facing to continuous tile-space heading mapping:
 *   'E' -> 0 (SE down-right)
 *   'S' -> +PI/2 (SW down-left)
 *   'W' -> PI (NW up-left)
 *   'N' -> -PI/2 (NE up-right)
 */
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

function resolveVehicleProjection(
  camYaw?: number,
  camPitch?: number,
): CameraProjection {
  if (
    (camYaw === undefined || camYaw === DEFAULT_YAW) &&
    (camPitch === undefined || camPitch === DEFAULT_PITCH)
  ) {
    return DEFAULT_PROJECTION;
  }
  return createCameraProjection(camYaw ?? DEFAULT_YAW, camPitch ?? DEFAULT_PITCH);
}

/**
 * Creates an orthographic projection basis for any 360° vehicle heading and camera (camYaw, camPitch).
 * At (DEFAULT_YAW, DEFAULT_PITCH), produces exact 2:1 isometric parity.
 */
export function createVehicleBasis(
  heading: number,
  camYaw: number = DEFAULT_YAW,
  camPitch: number = DEFAULT_PITCH,
): VehicleBasis {
  const h = safeNum(heading, 0);
  const cosH = Math.cos(h);
  const sinH = Math.sin(h);
  const proj = resolveVehicleProjection(camYaw, camPitch);

  const alongX = Math.SQRT2 * (cosH * proj.cosYaw - sinH * proj.sinYaw);
  const alongY = Math.SQRT2 * (cosH * proj.sinYaw + sinH * proj.cosYaw) * proj.sinPitch;
  const rightX = Math.SQRT2 * (-sinH * proj.cosYaw - cosH * proj.sinYaw);
  const rightY = Math.SQRT2 * (-sinH * proj.sinYaw + cosH * proj.cosYaw) * proj.sinPitch;

  return {
    heading: h,
    cosH,
    sinH,
    camYaw: proj.yaw,
    camPitch: proj.pitch,
    sinPitch: proj.sinPitch,
    zScale: proj.zScale,
    alongX,
    alongY,
    rightX,
    rightY,
  };
}

/**
 * Projects a vehicle-local 3D point (l, w, z) into 2D orthographic screen coordinates,
 * incorporating suspension pitch/roll, camera pitch zScale, and optional idle vibration.
 */
export function projectLocal3D(
  basis: VehicleBasis,
  l: number,
  w: number,
  z: number,
  pitch: number,
  roll: number,
  halfL: number,
  halfW: number,
  idleJitterZ = 0,
): [number, number] {
  const sl = safeNum(l, 0);
  const sw = safeNum(w, 0);
  const sz = safeNum(z, 0);
  const sp = clamp(safeNum(pitch, 0), -1, 1);
  const sr = clamp(safeNum(roll, 0), -1, 1);
  const hL = Math.max(1, safeNum(halfL, 20));
  const hW = Math.max(1, safeNum(halfW, 9));
  const jitter = safeNum(idleJitterZ, 0);

  const zEff = (sz + (sl / hL) * sp * 1.6 + (sw / hW) * sr * 1.8 + jitter) * basis.zScale;
  return [
    sl * basis.alongX + sw * basis.rightX,
    sl * basis.alongY + sw * basis.rightY - zEff,
  ];
}

/**
 * Computes deterministic engine idle vibration vertical offset (px).
 * Strictly returns 0 when simulation is paused or car is not idling with driver inside.
 */
export function computeIdleVibrationZ(
  inCar: boolean,
  carSpeed: number,
  carFuel: number,
  simRunning: boolean,
  vehicleAnimTime: number,
): number {
  if (!simRunning || !inCar || safeNum(carFuel, 0) <= 0) {
    return 0;
  }
  if (Math.abs(safeNum(carSpeed, 0)) >= 0.08) {
    return 0;
  }
  const t = safeNum(vehicleAnimTime, 0);
  return Math.sin(t * 34) * 0.32;
}

/**
 * Continuous 3D directional metallic shading multiplier in [0.62, 1.24].
 * Rotates local outward normal (nl, nw, nz) by vehicle heading and dots against world sun.
 */
export function computeFaceShade(
  basis: VehicleBasis,
  nl: number,
  nw: number,
  nz: number,
): number {
  const snl = safeNum(nl, 0);
  const snw = safeNum(nw, 0);
  const snz = safeNum(nz, 1);
  const len = Math.hypot(snl, snw, snz);
  const invLen = len > 1e-6 ? 1 / len : 1;
  const uL = snl * invLen;
  const uW = snw * invLen;
  const uZ = snz * invLen;

  // Rotate horizontal normal into tile-space
  const nx = uL * basis.cosH - uW * basis.sinH;
  const ny = uL * basis.sinH + uW * basis.cosH;
  const dot = nx * SUN_X + ny * SUN_Y + uZ * SUN_Z;
  // Map dot in [-1, 1] smoothly to [0.62, 1.24]
  return clamp(0.93 + dot * 0.31, 0.62, 1.24);
}

/**
 * Computes 3D transforms for all 4 wheels (FL, FR, RL, RR):
 * - Front wheels rotate by heading + steeringAngle
 * - Rear wheels stay aligned to heading
 * - Wheel spinPhase advances rim spoke rotation
 */
export function computeWheelTransforms(
  basis: VehicleBasis,
  spec: VehicleSpec,
  steeringAngle: number,
  wheelSpinPhase: number,
  pitch: number,
  roll: number,
): [VehicleWheelTransform, VehicleWheelTransform, VehicleWheelTransform, VehicleWheelTransform] {
  const steer = clamp(safeNum(steeringAngle, 0), -0.75, 0.75);
  const spin = ((safeNum(wheelSpinPhase, 0) % TWO_PI) + TWO_PI) % TWO_PI;
  const frontHeading = basis.heading + steer;
  const frontBasis = createVehicleBasis(frontHeading, basis.camYaw, basis.camPitch);
  const rearBasis = basis;

  const build = (
    slot: WheelSlot,
    isFront: boolean,
    sideSign: -1 | 1,
  ): VehicleWheelTransform => {
    const centerL = isFront ? spec.wheelBaseHalf : -spec.wheelBaseHalf;
    const centerW = sideSign * spec.wheelTrackHalf;
    const centerZ = spec.wheelRadius;
    // Wheels stay grounded on tires (no idle jitter, reduced suspension shift)
    const [screenX, screenY] = projectLocal3D(
      basis,
      centerL,
      centerW,
      centerZ,
      pitch * 0.2,
      roll * 0.2,
      spec.halfL,
      spec.halfW,
      0,
    );
    const depthY = centerL * basis.alongY + centerW * basis.rightY;
    // Side facing toward camera has positive rightY * sideSign
    const isNearSide = basis.rightY * sideSign >= -1e-6;
    return {
      slot,
      isFront,
      sideSign,
      centerL,
      centerW,
      centerZ,
      screenX,
      screenY,
      wheelHeading: isFront ? frontHeading : basis.heading,
      wheelBasis: isFront ? frontBasis : rearBasis,
      spinPhase: spin,
      isNearSide,
      depthY,
    };
  };

  return [
    build('FL', true, -1),
    build('FR', true, 1),
    build('RL', false, -1),
    build('RR', false, 1),
  ];
}

/**
 * Deterministic painter's algorithm sort (back-to-front by isometric depthY with tie-breaking).
 */
export function sortFacesBackToFront<T extends DepthSortableFace>(faces: T[]): T[] {
  return faces.sort((a, b) => {
    const diff = a.depthY - b.depthY;
    if (Math.abs(diff) > 1e-6) {
      return diff;
    }
    return a.tieBreaker - b.tieBreaker;
  });
}

/**
 * Returns the 4 world-space ground footprint corners [flX, flY, frX, frY, brX, brY, blX, blY]
 * matching the exact isotropic vehicle dimensions for M3 dynamic cast shadows.
 */
export function getVehicleFootprintCorners(
  worldX: number,
  worldY: number,
  heading: number,
  kind: VehicleVisualKind,
  camYaw: number = DEFAULT_YAW,
  camPitch: number = DEFAULT_PITCH,
): [number, number, number, number, number, number, number, number] {
  const spec = VEHICLE_SPECS[kind];
  const basis = createVehicleBasis(heading, camYaw, camPitch);
  const wx = safeNum(worldX, 0);
  const wy = safeNum(worldY, 0);
  const l = spec.halfL;
  const w = spec.halfW;

  const pt = (pl: number, pw: number): [number, number] => [
    wx + pl * basis.alongX + pw * basis.rightX,
    wy + pl * basis.alongY + pw * basis.rightY,
  ];

  const fl = pt(l, w);
  const fr = pt(l, -w);
  const br = pt(-l, -w);
  const bl = pt(-l, w);
  return [fl[0], fl[1], fr[0], fr[1], br[0], br[1], bl[0], bl[1]];
}

/**
 * Computes exact world-space light, reflection, tailpipe, and rear-wheel anchors for ANY
 * 360° vehicle archetype (`player_sedan`, `sedan`, `taxi`, `pickup`, `van`, `delivery_truck`)
 * so M3 lightPool beams/halos and M4 exhaust/tire effects align pixel-for-pixel across all camera angles.
 */
export function getVehicleLightAnchors(
  kind: VehicleVisualKind,
  heading: number,
  pitch: number,
  roll: number,
  worldX: number,
  worldY: number,
  idleJitterZ = 0,
  camYaw: number = DEFAULT_YAW,
  camPitch: number = DEFAULT_PITCH,
): VehicleLightAnchors {
  const spec = VEHICLE_SPECS[kind];
  const basis = createVehicleBasis(heading, camYaw, camPitch);
  const wx = safeNum(worldX, 0);
  const wy = safeNum(worldY, 0);
  const safePitch = safeNum(pitch, 0);
  const safeRoll = safeNum(roll, 0);

  const worldPt = (l: number, w: number, z: number, jitter = idleJitterZ): [number, number] => {
    const [dx, dy] = projectLocal3D(basis, l, w, z, safePitch, safeRoll, spec.halfL, spec.halfW, jitter);
    return [wx + dx, wy + dy];
  };

  const lampZ = spec.beltZ * 0.62;
  const hlRight = worldPt(spec.halfL + 0.5, spec.halfW * 0.58, lampZ);
  const hlLeft = worldPt(spec.halfL + 0.5, -spec.halfW * 0.58, lampZ);

  const tlRight = worldPt(-spec.halfL - 0.5, spec.halfW * 0.58, lampZ + 0.2);
  const tlLeft = worldPt(-spec.halfL - 0.5, -spec.halfW * 0.58, lampZ + 0.2);

  const rlRight = worldPt(-spec.halfL - 0.5, spec.halfW * 0.28, lampZ);
  const rlLeft = worldPt(-spec.halfL - 0.5, -spec.halfW * 0.28, lampZ);

  const tailpipe = worldPt(-spec.halfL - 1.2, -spec.halfW * 0.44, spec.bodyBottomZ + 0.8);
  const frontRoad = worldPt(spec.halfL + 22, 0, 0, 0);
  const rearRoad = worldPt(-spec.halfL - 10, 0, 0, 0);

  const rwLeft = worldPt(-spec.wheelBaseHalf, -spec.wheelTrackHalf, 0.5, 0);
  const rwRight = worldPt(-spec.wheelBaseHalf, spec.wheelTrackHalf, 0.5, 0);

  return {
    beamAngle: Math.atan2(basis.alongY, basis.alongX),
    headlights: [hlRight, hlLeft],
    taillights: [tlRight, tlLeft],
    reverseLights: [rlRight, rlLeft],
    tailpipe,
    frontRoad,
    rearRoad,
    rearWheelsWorld: [rwLeft, rwRight],
  };
}

/**
 * Backward-compatible wrapper computing world-space light anchors for the player's sedan.
 */
export function getPlayerCarLightAnchors(
  car: CarState,
  worldX: number,
  worldY: number,
  idleJitterZ = 0,
  camYaw: number = DEFAULT_YAW,
  camPitch: number = DEFAULT_PITCH,
): VehicleLightAnchors {
  return getVehicleLightAnchors(
    'player_sedan',
    car.heading,
    car.pitch,
    car.roll,
    worldX,
    worldY,
    idleJitterZ,
    camYaw,
    camPitch,
  );
}

// ---------------------------------------------------------------------------
// Deterministic Pooled Vehicle Particle System (zero Math.random / Date.now)
// ---------------------------------------------------------------------------

const DEFAULT_FX_SEED = 0x56454843; // 'VEHC'

function nextFxRand(state: VehicleEffectsState): number {
  state.prngState = (Math.imul(state.prngState, 1664525) + 1013904223) >>> 0;
  return state.prngState / 4294967296;
}

export function createVehicleEffectsState(seed = DEFAULT_FX_SEED): VehicleEffectsState {
  const particles: VehicleParticle[] = [];
  for (let i = 0; i < VEHICLE_EFFECTS_POOL_SIZE; i += 1) {
    particles.push({
      active: false,
      kind: 'exhaust',
      x: 0,
      y: 0,
      z: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      tx: 0,
      ty: 0,
      vtx: 0,
      vty: 0,
      age: 0,
      maxAge: 1,
      radius: 2,
      color: 0xcbd5e1,
      alpha: 0,
    });
  }
  return {
    particles,
    nextSlot: 0,
    prngState: seed >>> 0,
    exhaustAccum: 0,
    dustAccum: 0,
    sprayAccum: 0,
    driftAccum: 0,
  };
}

export function resetVehicleEffectsState(
  state: VehicleEffectsState,
  seed = DEFAULT_FX_SEED,
): void {
  for (let i = 0; i < state.particles.length; i += 1) {
    const p = state.particles[i]!;
    p.active = false;
    p.age = 0;
    p.alpha = 0;
  }
  state.nextSlot = 0;
  state.prngState = seed >>> 0;
  state.exhaustAccum = 0;
  state.dustAccum = 0;
  state.sprayAccum = 0;
  state.driftAccum = 0;
}

function spawnParticle(
  state: VehicleEffectsState,
  kind: VehicleParticleKind,
  x: number,
  y: number,
  z: number,
  vx: number,
  vy: number,
  vz: number,
  tx: number,
  ty: number,
  vtx: number,
  vty: number,
  maxAge: number,
  radius: number,
  color: number,
  alpha: number,
): void {
  const slot = state.particles[state.nextSlot]!;
  state.nextSlot = (state.nextSlot + 1) % state.particles.length;
  slot.active = true;
  slot.kind = kind;
  slot.x = x;
  slot.y = y;
  slot.z = z;
  slot.vx = vx;
  slot.vy = vy;
  slot.vz = vz;
  slot.tx = tx;
  slot.ty = ty;
  slot.vtx = vtx;
  slot.vty = vty;
  slot.age = 0;
  slot.maxAge = maxAge;
  slot.radius = radius;
  slot.color = color;
  slot.alpha = alpha;
}

function isOffRoadSurface(surface: VehicleSurface): boolean {
  return surface === 'grass' || surface === 'park' || surface === 'sidewalk';
}

/**
 * Advances deterministic pooled vehicle particles (exhaust, off-road dust, wet spray, drift smoke).
 * Tracks both legacy world-px and camera-independent tile-space (tx, ty, z) coordinates.
 * INV-SIM-01: strictly freezes when simSpeed === 0 or !isAlive or dtSeconds <= 0.
 */
export function stepVehicleEffects(
  state: VehicleEffectsState,
  input: VehicleEffectsStepInput,
  dtSeconds: number,
): void {
  if (input.simSpeed === 0 || !input.isAlive || !Number.isFinite(dtSeconds) || dtSeconds <= 0) {
    return;
  }

  const dt = Math.min(dtSeconds, 0.25) * Math.min(input.simSpeed, 2);

  // 1. Advance active particles
  for (let i = 0; i < state.particles.length; i += 1) {
    const p = state.particles[i]!;
    if (!p.active) continue;
    p.age += dt;
    if (p.age >= p.maxAge) {
      p.active = false;
      continue;
    }
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.tx += p.vtx * dt;
    p.ty += p.vty * dt;
    p.z = Math.max(0, p.z + p.vz * dt);
    // Gentle air drag
    const drag = Math.max(0, 1 - dt * 1.8);
    p.vx *= drag;
    p.vy *= drag;
    p.vtx *= drag;
    p.vty *= drag;
  }

  const { car } = input;
  const spec = VEHICLE_SPECS.player_sedan;
  const absSpeed = Math.abs(safeNum(car.speed, 0));
  const absLat = Math.abs(safeNum(car.lateralVelocity, 0));
  const basis = createVehicleBasis(car.heading);
  const anchors = getPlayerCarLightAnchors(car, input.carWorldX, input.carWorldY, 0);

  const carTx = safeNum(car.x, 0);
  const carTy = safeNum(car.y, 0);
  const localToTile = (l: number, w: number): [number, number] => [
    carTx + (l * basis.cosH - w * basis.sinH) * LOCAL_PX_TO_TILE,
    carTy + (l * basis.sinH + w * basis.cosH) * LOCAL_PX_TO_TILE,
  ];
  const tailpipeTile = localToTile(-spec.halfL - 1.2, -spec.halfW * 0.44);
  const rearWheelTiles: readonly [[number, number], [number, number]] = [
    localToTile(-spec.wheelBaseHalf, -spec.wheelTrackHalf),
    localToTile(-spec.wheelBaseHalf, spec.wheelTrackHalf),
  ];

  const hoodTile = localToTile(spec.halfL * 0.65, 0);
  const carHealthVal = safeNum(input.carHealth ?? 100, 100);

  // 2. Exhaust puffs when engine running (driver inside & fuel > 0 & carHealth > 0)
  if (car.inCar && safeNum(input.carFuel, 0) > 0 && carHealthVal > 0) {
    const exhaustRate = absSpeed < 0.5 ? 3.5 : 7.0;
    state.exhaustAccum += dt * exhaustRate;
    while (state.exhaustAccum >= 1) {
      state.exhaustAccum -= 1;
      const j0 = nextFxRand(state) - 0.5;
      const j1 = nextFxRand(state) - 0.5;
      const jitterX = j0 * 3.5;
      const jitterY = j1 * 2.0;
      const push = 9 + nextFxRand(state) * 7;
      const vtx = (-basis.cosH * push + j0 * 3.0) * LOCAL_PX_TO_TILE;
      const vty = (-basis.sinH * push + j1 * 3.0) * LOCAL_PX_TO_TILE;
      spawnParticle(
        state,
        'exhaust',
        anchors.tailpipe[0],
        anchors.tailpipe[1],
        2.5,
        -basis.alongX * push + jitterX,
        -basis.alongY * push + jitterY,
        7 + nextFxRand(state) * 4,
        tailpipeTile[0],
        tailpipeTile[1],
        vtx,
        vty,
        0.75 + nextFxRand(state) * 0.45,
        2.4 + nextFxRand(state) * 1.4,
        0xcbd5e1,
        0.34,
      );
    }
  }

  // 2b. Hood smoke when car condition is worn (< 50%), critical (< 35%), or broken (0%)
  if (carHealthVal < 50) {
    const isCritical = carHealthVal < 35;
    const smokeRate = carHealthVal <= 0 ? 7.5 : isCritical ? 5.2 : 2.6;
    state.exhaustAccum += dt * smokeRate;
    while (state.exhaustAccum >= 1) {
      state.exhaustAccum -= 1;
      const j0 = nextFxRand(state) - 0.5;
      const j1 = nextFxRand(state) - 0.5;
      spawnParticle(
        state,
        'exhaust',
        input.carWorldX + basis.alongX * spec.halfL * 0.65,
        input.carWorldY + basis.alongY * spec.halfL * 0.65,
        8.5,
        j0 * 6,
        j1 * 4,
        14 + nextFxRand(state) * 6,
        hoodTile[0],
        hoodTile[1],
        j0 * 0.2,
        j1 * 0.2,
        0.95 + nextFxRand(state) * 0.55,
        isCritical ? 3.8 + nextFxRand(state) * 2.0 : 2.6 + nextFxRand(state) * 1.4,
        carHealthVal <= 0 ? 0x1e293b : isCritical ? 0x475569 : 0x94a3b8,
        carHealthVal <= 0 ? 0.58 : isCritical ? 0.46 : 0.3,
      );
    }
  }

  // 3. Off-road dust (grass / park / sidewalk)
  if (absSpeed > 1.2 && isOffRoadSurface(car.surface)) {
    state.dustAccum += dt * Math.min(14, absSpeed * 2.2);
    while (state.dustAccum >= 1) {
      state.dustAccum -= 1;
      const wi = nextFxRand(state) < 0.5 ? 0 : 1;
      const wheel = anchors.rearWheelsWorld[wi]!;
      const wheelTile = rearWheelTiles[wi]!;
      const color = car.surface === 'sidewalk' ? 0xa8a29e : 0x92826c;
      const pOff0 = nextFxRand(state) - 0.5;
      const pOff1 = nextFxRand(state) - 0.5;
      const push = 8 + nextFxRand(state) * 8;
      const jv0 = nextFxRand(state) - 0.5;
      const jv1 = nextFxRand(state) - 0.5;
      spawnParticle(
        state,
        'dust',
        wheel[0] + pOff0 * 4,
        wheel[1] + pOff1 * 2,
        1.0,
        -basis.alongX * push + jv0 * 6,
        -basis.alongY * push + jv1 * 3,
        4 + nextFxRand(state) * 4,
        wheelTile[0] + pOff0 * 0.1,
        wheelTile[1] + pOff1 * 0.1,
        (-basis.cosH * push + jv0 * 5) * LOCAL_PX_TO_TILE,
        (-basis.sinH * push + jv1 * 5) * LOCAL_PX_TO_TILE,
        0.55 + nextFxRand(state) * 0.35,
        2.6 + nextFxRand(state) * 1.8,
        color,
        0.38,
      );
    }
  }

  // 4. Wet road spray (rain / storm)
  if (absSpeed > 2.2 && (input.weatherKind === 'rain' || input.weatherKind === 'storm')) {
    state.sprayAccum += dt * Math.min(18, absSpeed * 2.6);
    while (state.sprayAccum >= 1) {
      state.sprayAccum -= 1;
      const wi = nextFxRand(state) < 0.5 ? 0 : 1;
      const wheel = anchors.rearWheelsWorld[wi]!;
      const wheelTile = rearWheelTiles[wi]!;
      const pOff0 = nextFxRand(state) - 0.5;
      const pOff1 = nextFxRand(state) - 0.5;
      const push = 12 + nextFxRand(state) * 10;
      const jv0 = nextFxRand(state) - 0.5;
      const jv1 = nextFxRand(state) - 0.5;
      spawnParticle(
        state,
        'spray',
        wheel[0] + pOff0 * 3,
        wheel[1] + pOff1 * 2,
        1.2,
        -basis.alongX * push + jv0 * 8,
        -basis.alongY * push + jv1 * 4,
        5 + nextFxRand(state) * 5,
        wheelTile[0] + pOff0 * 0.08,
        wheelTile[1] + pOff1 * 0.08,
        (-basis.cosH * push + jv0 * 6) * LOCAL_PX_TO_TILE,
        (-basis.sinH * push + jv1 * 6) * LOCAL_PX_TO_TILE,
        0.38 + nextFxRand(state) * 0.24,
        2.0 + nextFxRand(state) * 1.4,
        0xbae6fd,
        0.36,
      );
    }
  }

  // 5. Tire drift / hard-brake smoke
  if (absLat > 0.65 || (car.brakeLightsOn && absSpeed > 3.5)) {
    state.driftAccum += dt * 16;
    while (state.driftAccum >= 1) {
      state.driftAccum -= 1;
      for (let wi = 0; wi < 2; wi += 1) {
        const wheel = anchors.rearWheelsWorld[wi]!;
        const wheelTile = rearWheelTiles[wi]!;
        const pOff0 = nextFxRand(state) - 0.5;
        const pOff1 = nextFxRand(state) - 0.5;
        const push = 5 + nextFxRand(state) * 6;
        const jv0 = nextFxRand(state) - 0.5;
        const jv1 = nextFxRand(state) - 0.5;
        spawnParticle(
          state,
          'drift',
          wheel[0] + pOff0 * 3,
          wheel[1] + pOff1 * 2,
          1.2,
          -basis.alongX * push + jv0 * 7,
          -basis.alongY * push + jv1 * 3.5,
          6 + nextFxRand(state) * 4,
          wheelTile[0] + pOff0 * 0.08,
          wheelTile[1] + pOff1 * 0.08,
          (-basis.cosH * push + jv0 * 5) * LOCAL_PX_TO_TILE,
          (-basis.sinH * push + jv1 * 5) * LOCAL_PX_TO_TILE,
          0.65 + nextFxRand(state) * 0.35,
          3.0 + nextFxRand(state) * 1.8,
          0xe2e8f0,
          0.44,
        );
      }
    }
  }
}
