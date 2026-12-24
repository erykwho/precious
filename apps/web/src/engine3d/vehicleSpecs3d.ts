import type { ParkedVehicleKind, VehicleTierId } from '@precious/core';

export type VehicleModelId = VehicleTierId | ParkedVehicleKind;

export type VehicleBodyStyle = 'sedan' | 'hatch' | 'coupe' | 'executive' | 'taxi' | 'pickup' | 'van' | 'truck';

export interface VehicleSpec {
  id: VehicleModelId;
  bodyStyle: VehicleBodyStyle;
  len: number;
  width: number;
  wheelRadius: number;
  tireWidth: number;
  frontAxleX: number;
  rearAxleX: number;
  rideHeight: number;
  beltY: number;
  noseY: number;
  roofY: number;
  windshieldBotX: number;
  windshieldTopX: number;
  rearGlassTopX: number;
  rearGlassBotX: number;
  tumblehome: number;
  spokeCount: number;
  rimHex: number;
  caliperHex: number;
  exhaustStyle: 'single' | 'twin' | 'dual_rect';
  hasRoofSpoiler?: boolean;
  hasAeroWing?: boolean;
  hasSplitter?: boolean;
  hasRoofRails?: boolean;
  hasSunroof?: boolean;
  hasChromeBeltline?: boolean;
  hasRollBar?: boolean;
  hasStepBars?: boolean;
  hasTaxiSign?: boolean;
  hasCheckerStripe?: boolean;
  driverSeatX: number;
  driverSeatY: number;
  driverSeatZ: number;
}

export const ALL_VEHICLE_MODEL_IDS: ReadonlyArray<VehicleModelId> = [
  'compact_sedan',
  'city_hatch',
  'utility_pickup',
  'sport_coupe',
  'executive_sedan',
  'sedan',
  'taxi',
  'pickup',
  'van',
  'delivery_truck',
];

export const VEHICLE_SPECS: Record<VehicleModelId, VehicleSpec> = {
  compact_sedan: {
    id: 'compact_sedan',
    bodyStyle: 'sedan',
    len: 4.26,
    width: 1.84,
    wheelRadius: 0.33,
    tireWidth: 0.22,
    frontAxleX: 1.32,
    rearAxleX: -1.30,
    rideHeight: 0.23,
    beltY: 0.90,
    noseY: 0.72,
    roofY: 1.46,
    windshieldBotX: 0.62,
    windshieldTopX: 0.14,
    rearGlassTopX: -0.92,
    rearGlassBotX: -1.48,
    tumblehome: 0.14,
    spokeCount: 5,
    rimHex: 0xcbd5e1,
    caliperHex: 0x64748b,
    exhaustStyle: 'single',
    driverSeatX: -0.14,
    driverSeatY: 1.04,
    driverSeatZ: -0.35,
  },
  city_hatch: {
    id: 'city_hatch',
    bodyStyle: 'hatch',
    len: 3.94,
    width: 1.80,
    wheelRadius: 0.32,
    tireWidth: 0.21,
    frontAxleX: 1.24,
    rearAxleX: -1.24,
    rideHeight: 0.22,
    beltY: 0.90,
    noseY: 0.74,
    roofY: 1.49,
    windshieldBotX: 0.56,
    windshieldTopX: 0.08,
    rearGlassTopX: -1.38,
    rearGlassBotX: -1.80,
    tumblehome: 0.13,
    spokeCount: 5,
    rimHex: 0xd1dae6,
    caliperHex: 0x64748b,
    exhaustStyle: 'single',
    hasRoofSpoiler: true,
    hasRoofRails: true,
    driverSeatX: -0.16,
    driverSeatY: 1.05,
    driverSeatZ: -0.34,
  },
  utility_pickup: {
    id: 'utility_pickup',
    bodyStyle: 'pickup',
    len: 4.86,
    width: 2.02,
    wheelRadius: 0.39,
    tireWidth: 0.28,
    frontAxleX: 1.56,
    rearAxleX: -1.48,
    rideHeight: 0.34,
    beltY: 1.12,
    noseY: 1.00,
    roofY: 1.78,
    windshieldBotX: 0.90,
    windshieldTopX: 0.50,
    rearGlassTopX: -0.26,
    rearGlassBotX: -0.32,
    tumblehome: 0.12,
    spokeCount: 6,
    rimHex: 0xaab4c2,
    caliperHex: 0x475569,
    exhaustStyle: 'single',
    hasRollBar: true,
    hasStepBars: true,
    driverSeatX: 0.14,
    driverSeatY: 1.32,
    driverSeatZ: -0.40,
  },
  sport_coupe: {
    id: 'sport_coupe',
    bodyStyle: 'coupe',
    len: 4.46,
    width: 1.94,
    wheelRadius: 0.34,
    tireWidth: 0.26,
    frontAxleX: 1.38,
    rearAxleX: -1.36,
    rideHeight: 0.18,
    beltY: 0.84,
    noseY: 0.63,
    roofY: 1.32,
    windshieldBotX: 0.64,
    windshieldTopX: 0.04,
    rearGlassTopX: -0.66,
    rearGlassBotX: -1.62,
    tumblehome: 0.17,
    spokeCount: 10,
    rimHex: 0x3b424d,
    caliperHex: 0xdc2626,
    exhaustStyle: 'twin',
    hasAeroWing: true,
    hasSplitter: true,
    driverSeatX: -0.20,
    driverSeatY: 0.94,
    driverSeatZ: -0.36,
  },
  executive_sedan: {
    id: 'executive_sedan',
    bodyStyle: 'executive',
    len: 4.78,
    width: 1.92,
    wheelRadius: 0.35,
    tireWidth: 0.24,
    frontAxleX: 1.52,
    rearAxleX: -1.48,
    rideHeight: 0.22,
    beltY: 0.92,
    noseY: 0.78,
    roofY: 1.48,
    windshieldBotX: 0.72,
    windshieldTopX: 0.20,
    rearGlassTopX: -1.16,
    rearGlassBotX: -1.72,
    tumblehome: 0.14,
    spokeCount: 10,
    rimHex: 0xe2e8f0,
    caliperHex: 0x475569,
    exhaustStyle: 'dual_rect',
    hasSunroof: true,
    hasChromeBeltline: true,
    driverSeatX: -0.14,
    driverSeatY: 1.06,
    driverSeatZ: -0.37,
  },
  sedan: {
    id: 'sedan',
    bodyStyle: 'sedan',
    len: 4.34,
    width: 1.86,
    wheelRadius: 0.33,
    tireWidth: 0.22,
    frontAxleX: 1.34,
    rearAxleX: -1.32,
    rideHeight: 0.23,
    beltY: 0.90,
    noseY: 0.73,
    roofY: 1.47,
    windshieldBotX: 0.64,
    windshieldTopX: 0.14,
    rearGlassTopX: -0.96,
    rearGlassBotX: -1.52,
    tumblehome: 0.14,
    spokeCount: 5,
    rimHex: 0xcbd5e1,
    caliperHex: 0x64748b,
    exhaustStyle: 'single',
    driverSeatX: -0.14,
    driverSeatY: 1.04,
    driverSeatZ: -0.35,
  },
  taxi: {
    id: 'taxi',
    bodyStyle: 'taxi',
    len: 4.36,
    width: 1.86,
    wheelRadius: 0.33,
    tireWidth: 0.22,
    frontAxleX: 1.34,
    rearAxleX: -1.32,
    rideHeight: 0.23,
    beltY: 0.90,
    noseY: 0.73,
    roofY: 1.47,
    windshieldBotX: 0.64,
    windshieldTopX: 0.14,
    rearGlassTopX: -0.96,
    rearGlassBotX: -1.52,
    tumblehome: 0.14,
    spokeCount: 5,
    rimHex: 0xb8c2cf,
    caliperHex: 0x64748b,
    exhaustStyle: 'single',
    hasTaxiSign: true,
    hasCheckerStripe: true,
    driverSeatX: -0.14,
    driverSeatY: 1.04,
    driverSeatZ: -0.35,
  },
  pickup: {
    id: 'pickup',
    bodyStyle: 'pickup',
    len: 4.82,
    width: 2.00,
    wheelRadius: 0.38,
    tireWidth: 0.27,
    frontAxleX: 1.54,
    rearAxleX: -1.46,
    rideHeight: 0.33,
    beltY: 1.10,
    noseY: 0.98,
    roofY: 1.76,
    windshieldBotX: 0.88,
    windshieldTopX: 0.48,
    rearGlassTopX: -0.26,
    rearGlassBotX: -0.32,
    tumblehome: 0.12,
    spokeCount: 6,
    rimHex: 0x94a3b8,
    caliperHex: 0x475569,
    exhaustStyle: 'single',
    hasStepBars: true,
    driverSeatX: 0.12,
    driverSeatY: 1.30,
    driverSeatZ: -0.40,
  },
  van: {
    id: 'van',
    bodyStyle: 'van',
    len: 4.70,
    width: 2.04,
    wheelRadius: 0.35,
    tireWidth: 0.24,
    frontAxleX: 1.46,
    rearAxleX: -1.42,
    rideHeight: 0.26,
    beltY: 1.06,
    noseY: 0.86,
    roofY: 1.98,
    windshieldBotX: 1.56,
    windshieldTopX: 1.04,
    rearGlassTopX: -2.18,
    rearGlassBotX: -2.26,
    tumblehome: 0.08,
    spokeCount: 5,
    rimHex: 0xb0bac7,
    caliperHex: 0x475569,
    exhaustStyle: 'single',
    hasRoofRails: true,
    driverSeatX: 0.72,
    driverSeatY: 1.36,
    driverSeatZ: -0.44,
  },
  delivery_truck: {
    id: 'delivery_truck',
    bodyStyle: 'truck',
    len: 5.76,
    width: 2.18,
    wheelRadius: 0.39,
    tireWidth: 0.28,
    frontAxleX: 1.90,
    rearAxleX: -1.62,
    rideHeight: 0.30,
    beltY: 1.16,
    noseY: 1.02,
    roofY: 2.08,
    windshieldBotX: 2.66,
    windshieldTopX: 2.38,
    rearGlassTopX: 1.16,
    rearGlassBotX: 1.16,
    tumblehome: 0.06,
    spokeCount: 6,
    rimHex: 0xcbd5e1,
    caliperHex: 0x334155,
    exhaustStyle: 'single',
    driverSeatX: 1.88,
    driverSeatY: 1.46,
    driverSeatZ: -0.48,
  },
};

export const LICENSE_PLATE_POOL = [
  'AUR-1042',
  'PRT-2084',
  'SRV-3195',
  'TAX-0412',
  'ENT-7701',
  'BRS-4820',
] as const;

/**
 * Single source of truth for vehicle interior seat/headrest geometry offsets (relative to seatBaseY).
 * Tuned so rear-window sightlines from the 3P Chase Cam clearly reveal the driver's head and hair.
 */
export const VEHICLE_SEAT_LAYOUT = {
  frontBackHeight: 0.50,
  frontBackCenterOffsetY: 0.26,
  frontHeadrestOffsetX: -0.23,
  frontHeadrestOffsetY: 0.50,
  frontHeadrestRadiusTop: 0.048,
  frontHeadrestRadiusBottom: 0.052,
  frontHeadrestWidth: 0.15,
  rearBackHeight: 0.44,
  rearBackCenterOffsetY: 0.25,
  rearHeadrestOffsetX: -0.24,
  rearHeadrestOffsetY: 0.48,
  rearHeadrestRadiusTop: 0.046,
  rearHeadrestRadiusBottom: 0.050,
  rearHeadrestWidth: 0.15,
} as const;

/**
 * Pure geometric helper computing whether the 3P Chase Cam sightline through the rear window
 * clears both the front/rear headrests and the rear roof header to reveal the seated driver head.
 */
export function computeThirdPersonDriverSightline(
  modelId: VehicleModelId,
  chaseDistM = 6.6,
  chaseHeightM = 2.65,
): {
  headCenterY: number;
  headBottomY: number;
  headTopY: number;
  frontHeadrestTopY: number;
  rearHeadrestTopY: number;
  rayYAtFrontHeadrest: number;
  rayYAtRearHeadrest: number;
  rearGlassHitX: number;
  rearGlassHitY: number;
  frontHeadrestClearanceM: number;
  rearHeadrestClearanceM: number;
  roofHeaderClearanceM: number;
  isDriverHeadVisible: boolean;
} {
  const spec = VEHICLE_SPECS[modelId];
  const seatBaseY = spec.rideHeight + 0.34;
  // Mirrors characterBuilder3d.ts buildDriverBust: head.position = (0.01, 0.16, 0), radius ~0.116m
  const headX = spec.driverSeatX + 0.01;
  const headCenterY = spec.driverSeatY + 0.16;
  const headRadiusY = 0.116;
  const headBottomY = headCenterY - headRadiusY;
  const headTopY = headCenterY + headRadiusY;

  const frontHeadrestX = spec.driverSeatX + VEHICLE_SEAT_LAYOUT.frontHeadrestOffsetX;
  const frontHeadrestTopY =
    seatBaseY +
    VEHICLE_SEAT_LAYOUT.frontHeadrestOffsetY +
    VEHICLE_SEAT_LAYOUT.frontHeadrestRadiusBottom;

  const rearBenchX = spec.driverSeatX - 0.78;
  const rearHeadrestX = rearBenchX + VEHICLE_SEAT_LAYOUT.rearHeadrestOffsetX;
  const rearHeadrestTopY =
    seatBaseY +
    VEHICLE_SEAT_LAYOUT.rearHeadrestOffsetY +
    VEHICLE_SEAT_LAYOUT.rearHeadrestRadiusBottom;

  const slope = (headCenterY - chaseHeightM) / (headX - -chaseDistM);
  const rayYAtFrontHeadrest = headCenterY + slope * (frontHeadrestX - headX);
  const rayYAtRearHeadrest = headCenterY + slope * (rearHeadrestX - headX);

  // Intersect Chase Cam ray with sloped rear glass segment (rearGlassTopX, roofY) -> (rearGlassBotX, beltY)
  const glassSlope =
    (spec.beltY - spec.roofY) / Math.min(-0.01, spec.rearGlassBotX - spec.rearGlassTopX);
  const glassIntercept = spec.roofY - glassSlope * spec.rearGlassTopX;
  const rayIntercept = headCenterY - slope * headX;
  const rearGlassHitX = (glassIntercept - rayIntercept) / (slope - glassSlope);
  const rearGlassHitY = slope * rearGlassHitX + rayIntercept;

  const frontHeadrestClearanceM = rayYAtFrontHeadrest - frontHeadrestTopY;
  const rearHeadrestClearanceM = rayYAtRearHeadrest - rearHeadrestTopY;
  const roofHeaderClearanceM = spec.roofY - rearGlassHitY;

  return {
    headCenterY,
    headBottomY,
    headTopY,
    frontHeadrestTopY,
    rearHeadrestTopY,
    rayYAtFrontHeadrest,
    rayYAtRearHeadrest,
    rearGlassHitX,
    rearGlassHitY,
    frontHeadrestClearanceM,
    rearHeadrestClearanceM,
    roofHeaderClearanceM,
    isDriverHeadVisible:
      frontHeadrestClearanceM > 0.04 &&
      rearHeadrestClearanceM > 0.08 &&
      roofHeaderClearanceM > 0.0,
  };
}
