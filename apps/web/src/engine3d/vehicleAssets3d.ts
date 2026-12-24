import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { CityId, ParkedVehicleKind, VehicleTierId } from '@precious/core';
import { heightToNormalCanvas, makeWindshieldCrackTexture } from './worldTextures';
import { makeBrokenLensTexture, makeScuffScratchTexture } from './vehicleDamage3d';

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

export const PLAYER_LICENSE_PLATE = 'AUR-1042';
export type MercosulCityPrefix = 'AUR' | 'PSL' | 'SVR';
const MERCOSUL_PREFIXES: ReadonlyArray<MercosulCityPrefix> = ['AUR', 'PSL', 'SVR'];
const MERCOSUL_LETTERS = 'ABCDEFGHJKLMNPRSTUVWXYZ';

export function cityIdToPlatePrefix(cityId: CityId): MercosulCityPrefix {
  if (cityId === 'porto_sol') return 'PSL';
  if (cityId === 'serra_verde') return 'SVR';
  return 'AUR';
}

function hashPlateKey(key: string | number): number {
  const s = String(key);
  let h = 2166136261 >>> 0;
  for (let i = 0; i < s.length; i += 1) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  // Avalanche mix for clean distribution across sequential IDs like traffic_1..traffic_20
  h ^= h >>> 16;
  h = Math.imul(h, 0x7feb352d) >>> 0;
  h ^= h >>> 15;
  h = Math.imul(h, 0x846ca68b) >>> 0;
  h ^= h >>> 16;
  return h >>> 0;
}

/**
 * Generates deterministic Brazilian Mercosul license plates (`AAA0A00`) for NPC/parked vehicles
 * while keeping the player's iconic `'AUR-1042'` strictly unique.
 */
export function formatMercosulPlate(
  vehicleKey: string | number,
  options?: { isPlayer?: boolean; cityPrefix?: MercosulCityPrefix },
): string {
  if (options?.isPlayer) {
    return PLAYER_LICENSE_PLATE;
  }
  const h = hashPlateKey(vehicleKey);
  const prefix = options?.cityPrefix ?? MERCOSUL_PREFIXES[h % MERCOSUL_PREFIXES.length]!;
  const digit1 = (h >>> 4) % 10;
  const letter = MERCOSUL_LETTERS[(h >>> 8) % MERCOSUL_LETTERS.length]!;
  const num2 = String((h >>> 14) % 100).padStart(2, '0');
  return `${prefix}${digit1}${letter}${num2}`;
}

function tagShared<T extends { userData: Record<string, unknown> }>(obj: T): T {
  obj.userData.shared = true;
  return obj;
}

function mergeNormalized(inputs: THREE.BufferGeometry[], disposeInputs = true): THREE.BufferGeometry {
  if (inputs.length === 0) {
    return new THREE.BufferGeometry();
  }
  const normalized: THREE.BufferGeometry[] = [];
  for (const raw of inputs) {
    const g = raw.index ? raw.toNonIndexed() : raw.clone();
    if (!g.getAttribute('normal')) {
      g.computeVertexNormals();
    }
    if (!g.getAttribute('uv')) {
      const count = g.getAttribute('position').count;
      g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(count * 2), 2));
    }
    for (const key of Object.keys(g.attributes)) {
      if (key !== 'position' && key !== 'normal' && key !== 'uv') {
        g.deleteAttribute(key);
      }
    }
    normalized.push(g);
    if (disposeInputs) raw.dispose();
  }
  const merged = mergeGeometries(normalized, false);
  for (const g of normalized) g.dispose();
  if (!merged) {
    throw new Error('Failed to merge normalized vehicle geometries');
  }
  merged.computeBoundingBox();
  merged.computeBoundingSphere();
  return merged;
}

function makeStrut(
  a: THREE.Vector3,
  b: THREE.Vector3,
  thickX: number,
  thickZ: number,
): THREE.BufferGeometry {
  const dir = new THREE.Vector3().subVectors(b, a);
  const len = Math.max(0.01, dir.length());
  const g = new THREE.BoxGeometry(thickX, len, thickZ);
  const quat = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
  g.applyQuaternion(quat);
  const mid = new THREE.Vector3().addVectors(a, b).multiplyScalar(0.5);
  g.translate(mid.x, mid.y, mid.z);
  return g;
}

function makeQuad(
  p0: THREE.Vector3,
  p1: THREE.Vector3,
  p2: THREE.Vector3,
  p3: THREE.Vector3,
): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  const pos = new Float32Array([
    p0.x, p0.y, p0.z,
    p1.x, p1.y, p1.z,
    p2.x, p2.y, p2.z,
    p0.x, p0.y, p0.z,
    p2.x, p2.y, p2.z,
    p3.x, p3.y, p3.z,
  ]);
  const uv = new Float32Array([0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1]);
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.computeVertexNormals();
  return g;
}

function addWheelArchPoints(
  pts: THREE.Vector2[],
  axleX: number,
  wheelR: number,
  archR: number,
  rideY: number,
  steps = 12,
): void {
  const sinMin = Math.max(-0.98, Math.min(0.95, (rideY - wheelR) / archR));
  const startA = Math.PI - Math.asin(sinMin); // rear lip (left side)
  const endA = Math.asin(sinMin); // front lip (right side)
  for (let i = 0; i <= steps; i += 1) {
    const t = i / steps;
    const a = startA + (endA - startA) * t;
    pts.push(new THREE.Vector2(axleX + Math.cos(a) * archR, Math.max(rideY, wheelR + Math.sin(a) * archR)));
  }
}

function buildExtrudedProfile(
  pts: THREE.Vector2[],
  totalWidth: number,
  bevelThickness = 0.075,
  bevelSize = 0.045,
  bevelSegments = 3,
): THREE.BufferGeometry {
  const shape = new THREE.Shape(pts);
  const depth = Math.max(0.08, totalWidth - bevelThickness * 2);
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelThickness,
    bevelSize,
    bevelSegments,
    curveSegments: 8,
  });
  geo.translate(0, 0, -depth * 0.5);
  return geo;
}

function makeTireTreadTextures(): { map: THREE.CanvasTexture; normal: THREE.CanvasTexture } | null {
  if (typeof document === 'undefined') return null;
  const size = 256;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  if (!ctx) return null;

  const heights = new Float32Array(size * size);
  const img = ctx.createImageData(size, size);
  const data = img.data;

  for (let y = 0; y < size; y += 1) {
    const v = y / size;
    for (let x = 0; x < size; x += 1) {
      const u = x / size;
      // Circumferential rain grooves along U (tire width) + diagonal block sipes along V (roll)
      const groove =
        Math.abs(u - 0.25) < 0.03 ||
        Math.abs(u - 0.5) < 0.035 ||
        Math.abs(u - 0.75) < 0.03;
      const edgeBand = u < 0.1 || u > 0.9;
      const sipePhase = (v * 20 + (u < 0.5 ? u : 1 - u) * 3.5) % 1;
      const sipe = sipePhase < 0.14 && !edgeBand;
      const grain = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453;
      const gFrac = grain - Math.floor(grain);

      const h = edgeBand ? 0.55 : groove ? 0.08 : sipe ? 0.22 : 0.92 - gFrac * 0.1;
      heights[y * size + x] = h;
      const lum = Math.round(24 + h * 18 + gFrac * 6);
      const idx = (y * size + x) * 4;
      data[idx] = lum;
      data[idx + 1] = lum + 1;
      data[idx + 2] = lum + 3;
      data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);

  const normCanvas = heightToNormalCanvas(heights, size, 3.2);
  const map = new THREE.CanvasTexture(c);
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.colorSpace = THREE.SRGBColorSpace;
  tagShared(map);

  const normal = new THREE.CanvasTexture(normCanvas);
  normal.wrapS = THREE.RepeatWrapping;
  normal.wrapT = THREE.RepeatWrapping;
  normal.colorSpace = THREE.NoColorSpace;
  tagShared(normal);

  return { map, normal };
}

function makeCargoRibTextures(): { map: THREE.CanvasTexture; normal: THREE.CanvasTexture } | null {
  if (typeof document === 'undefined') return null;
  const size = 256;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  if (!ctx) return null;

  const heights = new Float32Array(size * size);
  const img = ctx.createImageData(size, size);
  const data = img.data;

  for (let y = 0; y < size; y += 1) {
    const v = y / size;
    const grime = Math.max(0, 1 - v * 3.8) * 28; // subtle road grime near bottom skirt
    const stripe = v > 0.36 && v < 0.44;
    const accent = v > 0.44 && v < 0.465;
    for (let x = 0; x < size; x += 1) {
      const u = x / size;
      const ribWave = Math.sin(u * Math.PI * 2 * 16);
      const h = 0.5 + ribWave * 0.45;
      heights[y * size + x] = h;
      const shade = ribWave * 10;
      const idx = (y * size + x) * 4;
      if (stripe) {
        data[idx] = Math.max(0, Math.min(255, Math.round(19 + shade)));
        data[idx + 1] = Math.max(0, Math.min(255, Math.round(78 + shade)));
        data[idx + 2] = Math.max(0, Math.min(255, Math.round(98 + shade)));
      } else if (accent) {
        data[idx] = Math.max(0, Math.min(255, Math.round(234 + shade)));
        data[idx + 1] = Math.max(0, Math.min(255, Math.round(179 + shade)));
        data[idx + 2] = Math.max(0, Math.min(255, Math.round(8 + shade)));
      } else {
        const base = 232 - grime + shade;
        data[idx] = Math.max(0, Math.min(255, Math.round(base)));
        data[idx + 1] = Math.max(0, Math.min(255, Math.round(base + 2)));
        data[idx + 2] = Math.max(0, Math.min(255, Math.round(base + 5)));
      }
      data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);

  const normCanvas = heightToNormalCanvas(heights, size, 2.6);
  const map = new THREE.CanvasTexture(c);
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.ClampToEdgeWrapping;
  map.colorSpace = THREE.SRGBColorSpace;
  tagShared(map);

  const normal = new THREE.CanvasTexture(normCanvas);
  normal.wrapS = THREE.RepeatWrapping;
  normal.wrapT = THREE.ClampToEdgeWrapping;
  normal.colorSpace = THREE.NoColorSpace;
  tagShared(normal);

  return { map, normal };
}

function makeTaxiSignTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 96;
  const ctx = c.getContext('2d');
  if (!ctx) return null;

  ctx.fillStyle = '#fbbf24';
  ctx.fillRect(0, 0, 256, 96);
  ctx.strokeStyle = '#78350f';
  ctx.lineWidth = 8;
  ctx.strokeRect(4, 4, 248, 88);
  ctx.fillStyle = '#111827';
  ctx.font = 'bold 62px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('TAXI', 128, 52);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tagShared(tex);
  return tex;
}

function makeTaxiCheckerTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 32;
  const ctx = c.getContext('2d');
  if (!ctx) return null;
  const cell = 16;
  for (let row = 0; row < 2; row += 1) {
    for (let col = 0; col < 16; col += 1) {
      ctx.fillStyle = (row + col) % 2 === 0 ? '#111827' : '#f8fafc';
      ctx.fillRect(col * cell, row * cell, cell, cell);
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.repeat.set(1.5, 1);
  tex.colorSpace = THREE.SRGBColorSpace;
  tagShared(tex);
  return tex;
}

function makeLicensePlateTexture(plateText: string): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 160;
  c.height = 56;
  const ctx = c.getContext('2d');
  if (!ctx) return null;

  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(0, 0, 160, 56);
  // Mercosul-inspired blue header strip
  ctx.fillStyle = '#1d4ed8';
  ctx.fillRect(0, 0, 160, 16);
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 10px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(plateText.includes('-') ? 'AURORA' : 'BRASIL', 80, 9);

  ctx.strokeStyle = '#1e293b';
  ctx.lineWidth = 4;
  ctx.strokeRect(2, 2, 156, 52);

  ctx.fillStyle = '#0f172a';
  ctx.font = 'bold 28px monospace';
  ctx.fillText(plateText, 80, 38);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tagShared(tex);
  return tex;
}

export interface VehiclePrototypeGeos {
  lowerShell: THREE.BufferGeometry;
  hoodGeo: THREE.BufferGeometry;
  hoodPivotPos: THREE.Vector3;
  trunkGeo: THREE.BufferGeometry | null;
  trunkPivotPos: THREE.Vector3 | null;
  trunkIsTailgate: boolean;
  roofPillars: THREE.BufferGeometry;
  trim: THREE.BufferGeometry;
  chrome: THREE.BufferGeometry;
  interior: THREE.BufferGeometry;
  glassSideRear: THREE.BufferGeometry;
  windshieldGlass: THREE.BufferGeometry;
  windshieldCrackPlane: THREE.BufferGeometry;
  frontBumper: THREE.BufferGeometry;
  rearBumper: THREE.BufferGeometry;
  leftMirror: THREE.BufferGeometry;
  rightMirror: THREE.BufferGeometry;
  plateFront: THREE.BufferGeometry;
  plateRear: THREE.BufferGeometry;
  headlightLeft: THREE.BufferGeometry;
  headlightRight: THREE.BufferGeometry;
  turnSignalFront: THREE.BufferGeometry;
  turnSignalFrontLeft: THREE.BufferGeometry;
  turnSignalFrontRight: THREE.BufferGeometry;
  turnSignalRearLeft: THREE.BufferGeometry;
  turnSignalRearRight: THREE.BufferGeometry;
  taillightLeft: THREE.BufferGeometry;
  taillightRight: THREE.BufferGeometry;
  reverseLeft: THREE.BufferGeometry;
  reverseRight: THREE.BufferGeometry;
  scuffLeft: THREE.BufferGeometry;
  scuffRight: THREE.BufferGeometry;
  scuffFront: THREE.BufferGeometry;
  scuffRear: THREE.BufferGeometry;
  scuffHood: THREE.BufferGeometry;
  scuffRoof: THREE.BufferGeometry;
  cargoBox?: THREE.BufferGeometry;
  cargoTrim?: THREE.BufferGeometry;
  cargoShutter?: THREE.BufferGeometry;
  cargoReflectors?: THREE.BufferGeometry;
  taxiSignBox?: THREE.BufferGeometry;
  taxiSignFace?: THREE.BufferGeometry;
  taxiChecker?: THREE.BufferGeometry;
  tireGeo: THREE.BufferGeometry;
  rimGeo: THREE.BufferGeometry;
  brakeDiscGeo: THREE.BufferGeometry;
  brakeCaliperGeo: THREE.BufferGeometry;
  wheelPositions: Array<{ x: number; y: number; z: number; isFront: boolean; isLeft: boolean }>;
  lod1: VehicleLod1Geos;
}

export interface VehicleLod1Geos {
  bodyPaint: THREE.BufferGeometry;
  glass: THREE.BufferGeometry;
  dark: THREE.BufferGeometry;
  chrome: THREE.BufferGeometry;
  lights: THREE.BufferGeometry;
  cargo?: THREE.BufferGeometry;
}

/**
 * Builds contoured lower body shell with REAL semicircular wheel arch cutouts.
 * Hood panel is sculpted separately on a cowl pivot so damage visibly pops the hood!
 */
function buildLowerShellGeometry(spec: VehicleSpec): {
  lowerShell: THREE.BufferGeometry;
  hoodGeo: THREE.BufferGeometry;
  hoodPivotPos: THREE.Vector3;
} {
  const halfL = spec.len * 0.5;
  const bevelS = 0.04;
  const bevelT = 0.075;
  const rearX = -halfL + bevelS;
  const frontX = halfL - bevelS;
  const rideY = spec.rideHeight + bevelS;
  const archR = spec.wheelRadius + 0.075;

  const isPickup = spec.bodyStyle === 'pickup';
  const isVan = spec.bodyStyle === 'van';
  const isTruck = spec.bodyStyle === 'truck';

  const pts: THREE.Vector2[] = [];
  if (isTruck) {
    // Cab-over chassis lower frame + forward cab lower shell (rear cargo sits on chassis)
    const cabBackX = 1.08;
    pts.push(new THREE.Vector2(cabBackX + bevelS, rideY + 0.08));
    addWheelArchPoints(pts, spec.frontAxleX, spec.wheelRadius, archR, rideY + 0.06, 12);
    pts.push(new THREE.Vector2(frontX - 0.04, rideY + 0.08));
    pts.push(new THREE.Vector2(frontX, rideY + 0.24));
    pts.push(new THREE.Vector2(frontX, spec.noseY - bevelS));
    pts.push(new THREE.Vector2(spec.windshieldBotX, spec.beltY - bevelS));
    pts.push(new THREE.Vector2(cabBackX + bevelS, spec.beltY - bevelS));
    const cabShell = buildExtrudedProfile(pts, spec.width, bevelT, bevelS, 3);

    // Steel ladder-frame flatbed supporting cargo box & rear axle
    const frame = new THREE.BoxGeometry(3.85, 0.26, spec.width * 0.62);
    frame.translate(-0.78, 0.58, 0);
    const fenderL = new THREE.BoxGeometry(1.12, 0.14, 0.36);
    fenderL.translate(spec.rearAxleX, spec.wheelRadius + archR + 0.06, -(spec.width * 0.5 - 0.2));
    const fenderR = fenderL.clone();
    fenderR.translate(0, 0, spec.width - 0.4);
    const lowerShell = mergeNormalized([cabShell, frame, fenderL, fenderR]);

    const hoodGeo = new THREE.BoxGeometry(0.18, 0.08, spec.width * 0.72);
    hoodGeo.translate(0.09, 0.02, 0);
    return {
      lowerShell,
      hoodGeo,
      hoodPivotPos: new THREE.Vector3(frontX - 0.14, spec.noseY - 0.02, 0),
    };
  }

  // Standard car / hatch / coupe / executive / pickup / van side profile with real wheel arches
  pts.push(new THREE.Vector2(rearX, rideY + 0.08));
  addWheelArchPoints(pts, spec.rearAxleX, spec.wheelRadius, archR, rideY, 12);
  addWheelArchPoints(pts, spec.frontAxleX, spec.wheelRadius, archR, rideY, 12);
  pts.push(new THREE.Vector2(frontX - 0.05, rideY + 0.05));
  pts.push(new THREE.Vector2(frontX, rideY + 0.20));
  pts.push(new THREE.Vector2(frontX, spec.noseY - bevelS));
  // Smooth front hood-fender shoulder sweep up to windshield cowl
  const midHoodX = (frontX + spec.windshieldBotX) * 0.5;
  const midHoodY = (spec.noseY + spec.beltY) * 0.5 + 0.025;
  pts.push(new THREE.Vector2(midHoodX, midHoodY - bevelS));
  pts.push(new THREE.Vector2(spec.windshieldBotX, spec.beltY - bevelS));

  if (isVan) {
    pts.push(new THREE.Vector2(rearX + 0.04, spec.beltY - bevelS + 0.02));
  } else if (isPickup) {
    // Open bed top rail height matches cab beltline
    pts.push(new THREE.Vector2(rearX, spec.beltY - bevelS - 0.02));
  } else if (spec.bodyStyle === 'hatch') {
    pts.push(new THREE.Vector2(rearX + 0.04, spec.beltY - bevelS + 0.04));
  } else if (spec.bodyStyle === 'coupe') {
    pts.push(new THREE.Vector2(spec.rearGlassBotX, spec.beltY - bevelS + 0.04));
    pts.push(new THREE.Vector2(rearX + 0.05, spec.beltY - bevelS - 0.06));
  } else {
    // Classic 3-box sedan/executive trunk deck
    pts.push(new THREE.Vector2(spec.rearGlassBotX, spec.beltY - bevelS + 0.02));
    pts.push(new THREE.Vector2(rearX + 0.04, spec.beltY - bevelS - 0.07));
  }
  pts.push(new THREE.Vector2(rearX, rideY + 0.34));

  const shellParts: THREE.BufferGeometry[] = [];
  if (isPickup) {
    // For pickup, carve hollow open cargo bed behind cab (-0.34 to rearX)
    const cabEndX = -0.28;
    const wallThick = 0.14;

    // Front cab lower body (-0.36 to front)
    const frontPts: THREE.Vector2[] = [];
    frontPts.push(new THREE.Vector2(cabEndX - 0.08, rideY));
    addWheelArchPoints(frontPts, spec.frontAxleX, spec.wheelRadius, archR, rideY, 12);
    frontPts.push(new THREE.Vector2(frontX - 0.05, rideY + 0.05));
    frontPts.push(new THREE.Vector2(frontX, rideY + 0.22));
    frontPts.push(new THREE.Vector2(frontX, spec.noseY - bevelS));
    frontPts.push(new THREE.Vector2(midHoodX, midHoodY - bevelS));
    frontPts.push(new THREE.Vector2(spec.windshieldBotX, spec.beltY - bevelS));
    frontPts.push(new THREE.Vector2(cabEndX - 0.08, spec.beltY - bevelS));
    shellParts.push(buildExtrudedProfile(frontPts, spec.width, bevelT, bevelS, 3));

    // Left & right sculpted bedside walls with real rear wheel arch cutouts!
    const sidePts: THREE.Vector2[] = [];
    sidePts.push(new THREE.Vector2(rearX, rideY + 0.08));
    addWheelArchPoints(sidePts, spec.rearAxleX, spec.wheelRadius, archR, rideY, 12);
    sidePts.push(new THREE.Vector2(cabEndX, rideY));
    sidePts.push(new THREE.Vector2(cabEndX, spec.beltY - bevelS - 0.02));
    sidePts.push(new THREE.Vector2(rearX, spec.beltY - bevelS - 0.02));
    sidePts.push(new THREE.Vector2(rearX, rideY + 0.34));
    for (const side of [-1, 1]) {
      const wall = buildExtrudedProfile(sidePts, wallThick, 0.035, 0.03, 2);
      wall.translate(0, 0, side * (spec.width * 0.5 - wallThick * 0.5));
      shellParts.push(wall);
    }

    // Rear painted tailgate + bed front bulkhead
    const tailgate = new THREE.BoxGeometry(0.11, spec.beltY - rideY - 0.28, spec.width - wallThick * 1.6);
    tailgate.translate(rearX + 0.05, (spec.beltY + rideY + 0.22) * 0.5, 0);
    shellParts.push(tailgate);

    const bulkhead = new THREE.BoxGeometry(0.12, spec.beltY - rideY - 0.14, spec.width - wallThick * 1.2);
    bulkhead.translate(cabEndX - 0.05, (spec.beltY + rideY + 0.08) * 0.5, 0);
    shellParts.push(bulkhead);
  } else {
    shellParts.push(buildExtrudedProfile(pts, spec.width, bevelT, bevelS, 3));
  }

  // Subtle muscular side fender flare lips framing front & rear wheel arches
  const flareZ = spec.width * 0.5 - 0.015;
  for (const ax of [spec.frontAxleX, spec.rearAxleX]) {
    for (const side of [-1, 1]) {
      const flare = new THREE.TorusGeometry(archR + 0.015, 0.045, 6, 16, Math.PI * 0.96);
      flare.rotateZ(Math.PI * 0.02);
      flare.scale(1.0, 0.96, 0.85);
      flare.translate(ax, spec.wheelRadius + 0.01, side * flareZ);
      shellParts.push(flare);
    }
  }

  // Sculpted subdivided hinged hood panel pivoted at the cowl (pops upward & bends smoothly on front/engine damage!)
  const hoodPivotPos = new THREE.Vector3(spec.windshieldBotX - 0.02, spec.beltY + 0.004, 0);
  const hoodLen = Math.max(0.32, frontX - hoodPivotPos.x - 0.04);
  const hoodDropY = spec.noseY - hoodPivotPos.y + 0.005;
  const hoodW = spec.width * (isVan ? 0.72 : 0.76);
  const hoodGeo = new THREE.BoxGeometry(hoodLen, 0.055, hoodW, 5, 1, 4);
  const hPos = hoodGeo.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < hPos.count; i += 1) {
    const u = (hPos.getX(i) + hoodLen * 0.5) / hoodLen; // 0 = cowl, 1 = nose
    const v = Math.abs(hPos.getZ(i)) / (hoodW * 0.5);
    const slopeY = hoodDropY * u + Math.sin(u * Math.PI) * 0.042;
    const crownZ = (1 - v * v) * 0.018;
    hPos.setX(i, u * hoodLen);
    hPos.setY(i, hPos.getY(i) + slopeY + crownZ);
  }
  hoodGeo.computeVertexNormals();

  return { lowerShell: mergeNormalized(shellParts), hoodGeo, hoodPivotPos };
}

/**
 * Builds tapered cabin roof cap + sculpted angled A/B/C pillars (zero flat shoebox!).
 */
function buildRoofAndPillars(spec: VehicleSpec): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const halfBeltZ = spec.width * 0.5 - 0.055;
  const halfRoofZ = halfBeltZ - spec.tumblehome;
  const beltY = spec.beltY - 0.02;
  const roofY = spec.roofY;
  const roofThick = 0.075;

  const isTruck = spec.bodyStyle === 'truck';
  const isVan = spec.bodyStyle === 'van';
  const isPickup = spec.bodyStyle === 'pickup';

  // Sculpted curved roof panel (tapered width for automotive tumblehome, smooth 9-point arc)
  const rBackX = spec.rearGlassTopX;
  const rFrontX = spec.windshieldTopX;
  const rSpan = rFrontX - rBackX;
  const crownBoost = isTruck || isVan ? 0.025 : spec.bodyStyle === 'coupe' ? 0.052 : 0.046;
  const rPts: THREE.Vector2[] = [
    new THREE.Vector2(rBackX - 0.09, roofY - 0.068),
    new THREE.Vector2(rFrontX + 0.08, roofY - 0.068),
  ];
  for (let i = 0; i <= 6; i += 1) {
    const t = i / 6;
    const x = rFrontX + 0.04 - (rSpan + 0.08) * t;
    const arc = Math.sin(t * Math.PI) * crownBoost;
    rPts.push(new THREE.Vector2(x, roofY - 0.012 + arc));
  }
  const roofPanel = buildExtrudedProfile(rPts, halfRoofZ * 2 + 0.08, 0.06, 0.032, 3);
  parts.push(roofPanel);

  // If van, build opaque rear side van walls behind front cab doors
  if (isVan) {
    const vanWallPts: THREE.Vector2[] = [
      new THREE.Vector2(spec.rearGlassBotX + 0.04, beltY - 0.02),
      new THREE.Vector2(0.08, beltY - 0.02),
      new THREE.Vector2(0.08, roofY - 0.04),
      new THREE.Vector2(rBackX - 0.03, roofY - 0.04),
    ];
    for (const side of [-1, 1]) {
      const sidePanel = buildExtrudedProfile(vanWallPts, 0.10, 0.02, 0.015, 1);
      // Slight inward cant via vertex shear
      const pos = sidePanel.getAttribute('position') as THREE.BufferAttribute;
      for (let i = 0; i < pos.count; i += 1) {
        const y = pos.getY(i);
        const frac = Math.max(0, Math.min(1, (y - beltY) / Math.max(0.1, roofY - beltY)));
        const zTarget = side * (halfBeltZ - frac * spec.tumblehome);
        pos.setZ(i, pos.getZ(i) + zTarget);
      }
      sidePanel.computeVertexNormals();
      parts.push(sidePanel);
    }
    // Solid rear header above rear doors
    const rearHdr = new THREE.BoxGeometry(0.10, 0.14, halfRoofZ * 2 + 0.04);
    rearHdr.translate(spec.rearGlassTopX, roofY - 0.09, 0);
    parts.push(rearHdr);
  }

  // Angled A, B, C pillars on both sides
  const aThick = isTruck ? 0.095 : 0.082;
  const bX = isTruck
    ? 1.18
    : isVan
      ? 0.08
      : isPickup
        ? -0.28
        : (spec.windshieldTopX + spec.rearGlassTopX) * 0.52;
  for (const side of [-1, 1]) {
    // A-pillar (front windshield rake)
    parts.push(
      makeStrut(
        new THREE.Vector3(spec.windshieldBotX, beltY - 0.02, side * halfBeltZ),
        new THREE.Vector3(spec.windshieldTopX, roofY - roofThick * 0.5, side * halfRoofZ),
        aThick,
        0.072,
      ),
    );
    // B-pillar (or rear cab pillar for pickup/truck)
    parts.push(
      makeStrut(
        new THREE.Vector3(bX, beltY - 0.02, side * halfBeltZ),
        new THREE.Vector3(isPickup || isTruck ? spec.rearGlassTopX : bX - 0.04, roofY - roofThick * 0.5, side * halfRoofZ),
        isPickup || isTruck ? 0.14 : 0.085,
        0.068,
      ),
    );
    // C-pillar for sedans, hatch, coupe, executive, taxi, van
    if (!isPickup && !isTruck) {
      parts.push(
        makeStrut(
          new THREE.Vector3(spec.rearGlassBotX, beltY - 0.02, side * halfBeltZ),
          new THREE.Vector3(spec.rearGlassTopX, roofY - roofThick * 0.5, side * halfRoofZ),
          spec.bodyStyle === 'coupe' ? 0.18 : 0.14,
          0.076,
        ),
      );
    }
    // Pickup/truck solid rear cab corner bulkhead strip
    if (isPickup || isTruck) {
      const strip = new THREE.BoxGeometry(0.11, roofY - beltY - 0.04, spec.width * 0.16);
      strip.translate(spec.rearGlassBotX, (roofY + beltY) * 0.5, side * (halfBeltZ - spec.width * 0.09));
      parts.push(strip);
    }
  }

  // Painted roof spoiler / sport aero wing
  if (spec.hasRoofSpoiler) {
    const sp = new THREE.BoxGeometry(0.28, 0.055, halfRoofZ * 1.96);
    sp.rotateZ(0.16);
    sp.translate(spec.rearGlassTopX - 0.10, roofY + 0.02, 0);
    parts.push(sp);
  }
  if (spec.hasAeroWing) {
    const wing = new THREE.BoxGeometry(0.32, 0.045, spec.width * 0.88);
    wing.rotateZ(0.12);
    wing.translate(-spec.len * 0.5 + 0.24, spec.beltY + 0.19, 0);
    parts.push(wing);
    for (const side of [-1, 1]) {
      const pylon = new THREE.BoxGeometry(0.22, 0.22, 0.045);
      pylon.translate(-spec.len * 0.5 + 0.24, spec.beltY + 0.08, side * 0.52);
      parts.push(pylon);
      // Wing endplates
      const plate = new THREE.BoxGeometry(0.38, 0.13, 0.03);
      plate.translate(-spec.len * 0.5 + 0.24, spec.beltY + 0.20, side * (spec.width * 0.44));
      parts.push(plate);
    }
  }

  return mergeNormalized(parts);
}

/**
 * Builds front/rear glass planes & separate windshield plane (for crack overlay).
 */
function buildGlassGeometries(spec: VehicleSpec): {
  glassSideRear: THREE.BufferGeometry;
  windshieldGlass: THREE.BufferGeometry;
  windshieldCrackPlane: THREE.BufferGeometry;
} {
  const halfBeltZ = spec.width * 0.5 - 0.085;
  const halfRoofZ = halfBeltZ - spec.tumblehome;
  const beltY = spec.beltY + 0.01;
  const roofY = spec.roofY - 0.06;

  // Front windshield facing outward (+X, +Y)
  const wBL = new THREE.Vector3(spec.windshieldBotX - 0.01, beltY, -halfBeltZ + 0.02);
  const wBR = new THREE.Vector3(spec.windshieldBotX - 0.01, beltY, halfBeltZ - 0.02);
  const wTR = new THREE.Vector3(spec.windshieldTopX - 0.01, roofY, halfRoofZ - 0.02);
  const wTL = new THREE.Vector3(spec.windshieldTopX - 0.01, roofY, -halfRoofZ + 0.02);
  const windshieldGlass = makeQuad(wBL, wBR, wTR, wTL);

  // Exterior spiderweb crack overlay offset slightly forward of glass normal
  const nOffset = new THREE.Vector3(0.018, 0.014, 0);
  const windshieldCrackPlane = makeQuad(
    wBL.clone().add(nOffset),
    wBR.clone().add(nOffset),
    wTR.clone().add(nOffset),
    wTL.clone().add(nOffset),
  );

  const sideRearParts: THREE.BufferGeometry[] = [];
  // Rear window
  const rBL = new THREE.Vector3(spec.rearGlassBotX + 0.01, beltY, halfBeltZ - 0.04);
  const rBR = new THREE.Vector3(spec.rearGlassBotX + 0.01, beltY, -halfBeltZ + 0.04);
  const rTR = new THREE.Vector3(spec.rearGlassTopX + 0.01, roofY, -halfRoofZ + 0.04);
  const rTL = new THREE.Vector3(spec.rearGlassTopX + 0.01, roofY, halfRoofZ - 0.04);
  sideRearParts.push(makeQuad(rBL, rBR, rTR, rTL));

  // Side windows (for van, side glass covers ONLY front cab doors)
  const sideBackBot = spec.bodyStyle === 'van' ? 0.09 : spec.rearGlassBotX + 0.04;
  const sideBackTop = spec.bodyStyle === 'van' ? 0.09 : spec.rearGlassTopX + 0.04;
  for (const side of [-1, 1]) {
    const sFBot = new THREE.Vector3(spec.windshieldBotX - 0.02, beltY, side * (halfBeltZ - 0.01));
    const sBBot = new THREE.Vector3(sideBackBot, beltY, side * (halfBeltZ - 0.01));
    const sBTop = new THREE.Vector3(sideBackTop, roofY, side * (halfRoofZ - 0.01));
    const sFTop = new THREE.Vector3(spec.windshieldTopX - 0.02, roofY, side * (halfRoofZ - 0.01));
    sideRearParts.push(side === 1 ? makeQuad(sFBot, sBBot, sBTop, sFTop) : makeQuad(sBBot, sFBot, sFTop, sBTop));
  }

  // Optional sunroof glass panel
  if (spec.hasSunroof) {
    const sun = new THREE.PlaneGeometry(0.76, (halfRoofZ - 0.14) * 2);
    sun.rotateX(-Math.PI / 2);
    sun.translate((spec.windshieldTopX + spec.rearGlassTopX) * 0.45, spec.roofY + 0.036, 0);
    sideRearParts.push(sun);
  }

  return {
    glassSideRear: mergeNormalized(sideRearParts),
    windshieldGlass,
    windshieldCrackPlane,
  };
}

/**
 * Builds dark satin trim, recessed wheel-well arch liners, underbody pan, grille slats,
 * wipers, door handle recesses, rocker skirts, roof rails, bedliner floor, and panel seams.
 */
function buildTrimAndChrome(spec: VehicleSpec): {
  trim: THREE.BufferGeometry;
  chrome: THREE.BufferGeometry;
  leftMirror: THREE.BufferGeometry;
  rightMirror: THREE.BufferGeometry;
} {
  const trimParts: THREE.BufferGeometry[] = [];
  const chromeParts: THREE.BufferGeometry[] = [];
  const halfL = spec.len * 0.5;
  const halfW = spec.width * 0.5;
  const archR = spec.wheelRadius + 0.068;
  const isPickup = spec.bodyStyle === 'pickup';
  const isTruck = spec.bodyStyle === 'truck';
  const isVan = spec.bodyStyle === 'van';

  // Full dark underbody chassis floorpan
  const pan = new THREE.BoxGeometry(spec.len - 0.36, 0.08, spec.width - 0.24);
  pan.translate(0, spec.rideHeight + 0.04, 0);
  trimParts.push(pan);

  // Rocker side skirts between axles
  const skirtLen = Math.max(0.8, spec.frontAxleX - spec.rearAxleX - archR * 1.9);
  for (const side of [-1, 1]) {
    const skirt = new THREE.BoxGeometry(skirtLen, 0.09, 0.12);
    skirt.translate((spec.frontAxleX + spec.rearAxleX) * 0.5, spec.rideHeight + 0.04, side * (halfW - 0.04));
    trimParts.push(skirt);
  }

  // Front aero splitter on sport coupe
  if (spec.hasSplitter) {
    const spl = new THREE.BoxGeometry(0.24, 0.045, spec.width + 0.04);
    spl.translate(halfL - 0.02, spec.rideHeight + 0.02, 0);
    trimParts.push(spl);
  }

  // Recessed dark wheel-well arch liners so daylight never leaks behind wheels!
  for (const ax of [spec.frontAxleX, spec.rearAxleX]) {
    for (const side of [-1, 1]) {
      const liner = new THREE.CylinderGeometry(
        archR,
        archR,
        spec.tireWidth + 0.16,
        14,
        1,
        true,
        Math.PI * 0.5,
        Math.PI,
      );
      liner.rotateX(Math.PI / 2);
      liner.translate(ax, spec.wheelRadius, side * (halfW - spec.tireWidth * 0.56 - 0.04));
      // Add inner backing disc inside wheel well
      const backDisc = new THREE.CircleGeometry(archR, 12, 0, Math.PI);
      backDisc.translate(ax, spec.wheelRadius, side * (halfW - spec.tireWidth - 0.12));
      trimParts.push(liner, backDisc);
    }
  }

  // Recessed dark front grille cavity + horizontal slats + chrome surround
  const grilleW = spec.width * (isPickup || isTruck ? 0.58 : 0.48);
  const grilleH = isPickup || isTruck ? 0.34 : 0.20;
  const grilleY = spec.noseY - grilleH * 0.62;
  const grilleBack = new THREE.BoxGeometry(0.08, grilleH, grilleW);
  grilleBack.translate(halfL - 0.015, grilleY, 0);
  trimParts.push(grilleBack);

  const slatCount = isPickup || isTruck ? 4 : 3;
  for (let i = 0; i < slatCount; i += 1) {
    const sy = grilleY - grilleH * 0.35 + (i / Math.max(1, slatCount - 1)) * grilleH * 0.7;
    const slat = new THREE.BoxGeometry(0.09, 0.022, grilleW - 0.04);
    slat.translate(halfL - 0.004, sy, 0);
    if (spec.bodyStyle === 'executive' || isPickup) {
      chromeParts.push(slat);
    } else {
      trimParts.push(slat);
    }
  }

  // Chrome grille surround frame + center emblem badge
  const gTop = new THREE.BoxGeometry(0.095, 0.024, grilleW + 0.04);
  gTop.translate(halfL - 0.005, grilleY + grilleH * 0.5, 0);
  const gBot = gTop.clone();
  gBot.translate(0, -grilleH, 0);
  const gSideL = new THREE.BoxGeometry(0.095, grilleH + 0.024, 0.026);
  gSideL.translate(halfL - 0.005, grilleY, -grilleW * 0.5 - 0.01);
  const gSideR = gSideL.clone();
  gSideR.translate(0, 0, grilleW + 0.02);
  const emblem = new THREE.CylinderGeometry(0.042, 0.042, 0.03, 12);
  emblem.rotateZ(Math.PI / 2);
  emblem.translate(halfL + 0.038, grilleY + (isTruck ? 0.02 : 0.01), 0);
  chromeParts.push(gTop, gBot, gSideL, gSideR, emblem);

  // Hood seam border dark strip (makes engine bay dark under popped hood!)
  if (!isTruck) {
    const bay = new THREE.BoxGeometry(
      Math.max(0.45, halfL - spec.windshieldBotX - 0.14),
      0.06,
      spec.width * 0.68,
    );
    bay.translate((halfL + spec.windshieldBotX) * 0.5 - 0.04, spec.noseY - 0.01, 0);
    trimParts.push(bay);
  }

  // Windshield wiper blades along cowl
  for (const zOff of [-0.30, 0.24]) {
    const wiper = new THREE.BoxGeometry(0.028, 0.022, 0.44);
    wiper.rotateY(0.18);
    wiper.translate(spec.windshieldBotX + 0.035, spec.beltY + 0.015, zOff);
    trimParts.push(wiper);
  }

  // Flush door handles & subtle side panel crease line + window weatherstrip
  const handleXs =
    isTruck || isVan || isPickup || spec.bodyStyle === 'coupe'
      ? [spec.driverSeatX - 0.05]
      : [spec.driverSeatX - 0.05, spec.driverSeatX - 0.96];
  for (const side of [-1, 1]) {
    for (const hx of handleXs) {
      const recess = new THREE.BoxGeometry(0.16, 0.055, 0.02);
      recess.translate(hx, spec.beltY - 0.13, side * (halfW + 0.002));
      trimParts.push(recess);
      const handle = new THREE.BoxGeometry(0.13, 0.026, 0.032);
      handle.translate(hx, spec.beltY - 0.13, side * (halfW + 0.014));
      if (spec.bodyStyle === 'executive' || spec.hasChromeBeltline) {
        chromeParts.push(handle);
      } else {
        trimParts.push(handle);
      }
    }
    if (spec.hasChromeBeltline) {
      const beltLen = spec.windshieldBotX - spec.rearGlassBotX;
      const strip = new THREE.BoxGeometry(beltLen, 0.024, 0.025);
      strip.translate((spec.windshieldBotX + spec.rearGlassBotX) * 0.5, spec.beltY - 0.01, side * (halfW - 0.03));
      chromeParts.push(strip);
    }
    if (isVan) {
      // Sliding door horizontal track rail on flank
      const rail = new THREE.BoxGeometry(1.45, 0.035, 0.028);
      rail.translate(-0.78, spec.beltY - 0.04, side * (halfW + 0.008));
      trimParts.push(rail);
    }
    // Subtle vertical front/rear door seam lines & rear quarter fuel filler cap
    const seamH = Math.max(0.32, spec.beltY - spec.rideHeight - 0.16);
    const seamY = (spec.beltY + spec.rideHeight + 0.08) * 0.5;
    const seamXs =
      isTruck || isVan || isPickup || spec.bodyStyle === 'coupe'
        ? [spec.windshieldBotX - 0.06, spec.driverSeatX - 0.24]
        : [spec.windshieldBotX - 0.06, spec.driverSeatX - 0.24, spec.driverSeatX - 1.12];
    for (const sx of seamXs) {
      const seam = new THREE.BoxGeometry(0.012, seamH, 0.014);
      seam.translate(sx, seamY, side * (halfW + 0.001));
      trimParts.push(seam);
    }
    // Side protective rub strip / lower body crease molding
    if (!isTruck) {
      const stripLen = Math.max(1.2, spec.frontAxleX - spec.rearAxleX - spec.wheelRadius * 2.15);
      const crease = new THREE.BoxGeometry(stripLen, 0.032, 0.018);
      crease.translate((spec.frontAxleX + spec.rearAxleX) * 0.5, spec.rideHeight + 0.28, side * (halfW + 0.003));
      trimParts.push(crease);
    }
  }
  // Fuel filler cap recess on driver-side rear quarter panel
  if (!isTruck) {
    const cap = new THREE.BoxGeometry(0.16, 0.13, 0.014);
    cap.translate(spec.rearAxleX - 0.18, spec.beltY - 0.20, -(halfW + 0.002));
    trimParts.push(cap);
  }

  // Shark-fin roof antenna for modern cars
  if (!isTruck && !isVan && !isPickup) {
    const fin = new THREE.BoxGeometry(0.18, 0.075, 0.04);
    fin.rotateZ(-0.28);
    fin.translate(spec.rearGlassTopX + 0.18, spec.roofY + 0.055, 0);
    trimParts.push(fin);
  }

  // Roof rails (hatch, van)
  if (spec.hasRoofRails) {
    const rLen = Math.max(0.8, spec.windshieldTopX - spec.rearGlassTopX - 0.35);
    const rMid = (spec.windshieldTopX + spec.rearGlassTopX) * 0.5;
    const rZ = halfW - spec.tumblehome - 0.18;
    for (const side of [-1, 1]) {
      const bar = new THREE.BoxGeometry(rLen, 0.038, 0.042);
      bar.translate(rMid, spec.roofY + 0.075, side * rZ);
      trimParts.push(bar);
      for (const fx of [rMid - rLen * 0.42, rMid + rLen * 0.42]) {
        const foot = new THREE.BoxGeometry(0.08, 0.06, 0.045);
        foot.translate(fx, spec.roofY + 0.038, side * rZ);
        trimParts.push(foot);
      }
    }
  }

  // Pickup bedliner floor + inner wheel tubs + bed rail caps + step bars + sport roll bar
  if (isPickup) {
    const bedFloor = new THREE.BoxGeometry(1.98, 0.08, spec.width - 0.28);
    bedFloor.translate(-1.32, spec.rideHeight + 0.34, 0);
    trimParts.push(bedFloor);
    for (const side of [-1, 1]) {
      // Inner wheel tub bumps inside cargo bed
      const tub = new THREE.BoxGeometry(0.92, 0.28, 0.30);
      tub.translate(spec.rearAxleX, spec.rideHeight + 0.48, side * (halfW - 0.28));
      trimParts.push(tub);
      // Black bed rail top caps
      const cap = new THREE.BoxGeometry(2.04, 0.04, 0.15);
      cap.translate(-1.34, spec.beltY - 0.04, side * (halfW - 0.075));
      trimParts.push(cap);
    }
    if (spec.hasStepBars) {
      for (const side of [-1, 1]) {
        const bar = new THREE.CylinderGeometry(0.042, 0.042, 1.56, 8);
        bar.rotateZ(Math.PI / 2);
        bar.translate(0.28, spec.rideHeight - 0.01, side * (halfW + 0.065));
        chromeParts.push(bar);
      }
    }
    if (spec.hasRollBar) {
      const hoop = new THREE.CylinderGeometry(0.042, 0.042, spec.width - 0.38, 8);
      hoop.rotateX(Math.PI / 2);
      hoop.translate(-0.56, spec.roofY - 0.06, 0);
      chromeParts.push(hoop);
      for (const side of [-1, 1]) {
        chromeParts.push(
          makeStrut(
            new THREE.Vector3(-0.56, spec.beltY - 0.04, side * (halfW - 0.19)),
            new THREE.Vector3(-0.56, spec.roofY - 0.06, side * (halfW - 0.24)),
            0.072,
            0.072,
          ),
          makeStrut(
            new THREE.Vector3(-1.35, spec.beltY - 0.04, side * (halfW - 0.19)),
            new THREE.Vector3(-0.56, spec.roofY - 0.06, side * (halfW - 0.24)),
            0.062,
            0.062,
          ),
        );
      }
    }
  }

  // Delivery truck aerodynamic wind deflector fairing & rear mudflaps
  if (isTruck) {
    const fairingPts = [
      new THREE.Vector2(1.22, spec.roofY - 0.04),
      new THREE.Vector2(2.14, spec.roofY - 0.04),
      new THREE.Vector2(1.66, spec.roofY + 0.56),
      new THREE.Vector2(1.22, spec.roofY + 0.62),
    ];
    trimParts.push(buildExtrudedProfile(fairingPts, spec.width - 0.24, 0.04, 0.02, 2));
    for (const side of [-1, 1]) {
      const flap = new THREE.BoxGeometry(0.04, 0.38, 0.36);
      flap.translate(spec.rearAxleX - spec.wheelRadius - 0.14, 0.28, side * (halfW - 0.22));
      trimParts.push(flap);
    }
  }

  // Exhaust tip(s) & rear diffuser
  const diff = new THREE.BoxGeometry(0.16, 0.10, spec.width * 0.66);
  diff.translate(-halfL + 0.02, spec.rideHeight + 0.09, 0);
  trimParts.push(diff);
  const addTip = (z: number, rect = false) => {
    const tip = rect
      ? new THREE.BoxGeometry(0.18, 0.065, 0.13)
      : new THREE.CylinderGeometry(0.042, 0.046, 0.20, 10).rotateZ(Math.PI / 2);
    tip.translate(-halfL - 0.04, spec.rideHeight + 0.10, z);
    chromeParts.push(tip);
  };
  if (spec.exhaustStyle === 'twin') {
    addTip(-0.56);
    addTip(0.56);
  } else if (spec.exhaustStyle === 'dual_rect') {
    addTip(-0.60, true);
    addTip(0.60, true);
  } else {
    addTip(0.52);
  }

  // Side wing mirrors (separate per side so left/right damage droops them!)
  const makeMirror = (side: -1 | 1): THREE.BufferGeometry => {
    const stalk = makeStrut(
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(-0.04, 0.04, side * 0.14),
      0.045,
      0.04,
    );
    const housing = new THREE.BoxGeometry(0.12, 0.095, 0.17);
    housing.translate(-0.05, 0.05, side * 0.19);
    return mergeNormalized([stalk, housing]);
  };

  return {
    trim: mergeNormalized(trimParts),
    chrome: mergeNormalized(chromeParts),
    leftMirror: makeMirror(-1),
    rightMirror: makeMirror(1),
  };
}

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

/**
 * Visible interior tub, dashboard, steering column/wheel, bucket seats + headrests, rear bench.
 */
function buildInteriorGeometry(spec: VehicleSpec): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const halfW = spec.width * 0.5 - 0.14;
  const floorY = spec.rideHeight + 0.12;
  const seatBaseY = spec.rideHeight + 0.34;
  const seatX = spec.driverSeatX;
  const seatZ = Math.abs(spec.driverSeatZ);

  // Interior floor tub
  const tubLen = Math.max(0.95, spec.windshieldBotX - Math.min(spec.rearGlassBotX, seatX - 0.28));
  const tubMidX = (spec.windshieldBotX + Math.min(spec.rearGlassBotX, seatX - 0.28)) * 0.5;
  const floor = new THREE.BoxGeometry(tubLen, 0.08, halfW * 2);
  floor.translate(tubMidX, floorY, 0);
  parts.push(floor);

  // Sculpted dashboard cowl
  const dash = new THREE.BoxGeometry(0.42, 0.32, halfW * 2 - 0.04);
  dash.translate(spec.windshieldBotX - 0.22, spec.beltY - 0.12, 0);
  parts.push(dash);

  // Center console
  const con = new THREE.BoxGeometry(0.75, 0.24, 0.24);
  con.translate(seatX + 0.32, floorY + 0.18, 0);
  parts.push(con);

  // Steering wheel rim + column inside exterior view
  const wheelX = seatX + 0.36;
  const wheelY = spec.driverSeatY - 0.10;
  const sw = new THREE.TorusGeometry(0.155, 0.018, 6, 16);
  sw.rotateY(Math.PI / 2);
  sw.rotateZ(0.24);
  sw.translate(wheelX, wheelY, -seatZ);
  parts.push(sw);

  // Solid opaque cargo bulkhead / rear cab partition on vans so open cab side windows
  // never look straight through an empty hollow back-face-culled cargo shell.
  if (spec.bodyStyle === 'van') {
    const bulkH = Math.max(0.85, spec.roofY - floorY - 0.08);
    const bulk = new THREE.BoxGeometry(0.10, bulkH, halfW * 2 + 0.04);
    bulk.translate(0.06, floorY + bulkH * 0.5, 0);
    parts.push(bulk);
  }

  // 2 sculpted front bucket seats + angled backrests + slimmed headrests (clear 3P driver sightline)
  for (const side of [-1, 1]) {
    const cz = side * seatZ;
    const cushion = new THREE.BoxGeometry(0.48, 0.14, 0.44);
    cushion.translate(seatX + 0.04, seatBaseY, cz);
    const back = new THREE.BoxGeometry(0.13, VEHICLE_SEAT_LAYOUT.frontBackHeight, 0.42);
    back.rotateZ(0.18);
    back.translate(seatX - 0.18, seatBaseY + VEHICLE_SEAT_LAYOUT.frontBackCenterOffsetY, cz);
    const headrest = new THREE.CylinderGeometry(
      VEHICLE_SEAT_LAYOUT.frontHeadrestRadiusTop,
      VEHICLE_SEAT_LAYOUT.frontHeadrestRadiusBottom,
      VEHICLE_SEAT_LAYOUT.frontHeadrestWidth,
      10,
    );
    headrest.rotateX(Math.PI / 2);
    headrest.scale(0.85, 1.0, 1.0);
    headrest.translate(
      seatX + VEHICLE_SEAT_LAYOUT.frontHeadrestOffsetX,
      seatBaseY + VEHICLE_SEAT_LAYOUT.frontHeadrestOffsetY,
      cz,
    );
    parts.push(cushion, back, headrest);
  }

  // Rear bench seat & slimmed headrests on 4-door sedans/hatch/executive/taxi
  if (
    spec.bodyStyle === 'sedan' ||
    spec.bodyStyle === 'hatch' ||
    spec.bodyStyle === 'executive' ||
    spec.bodyStyle === 'taxi'
  ) {
    const rx = seatX - 0.78;
    const rCush = new THREE.BoxGeometry(0.46, 0.15, halfW * 1.72);
    rCush.translate(rx, seatBaseY + 0.02, 0);
    const rBack = new THREE.BoxGeometry(0.14, VEHICLE_SEAT_LAYOUT.rearBackHeight, halfW * 1.72);
    rBack.rotateZ(0.18);
    rBack.translate(rx - 0.20, seatBaseY + VEHICLE_SEAT_LAYOUT.rearBackCenterOffsetY, 0);
    parts.push(rCush, rBack);
    for (const z of [-0.42, 0.42]) {
      const rHead = new THREE.CylinderGeometry(
        VEHICLE_SEAT_LAYOUT.rearHeadrestRadiusTop,
        VEHICLE_SEAT_LAYOUT.rearHeadrestRadiusBottom,
        VEHICLE_SEAT_LAYOUT.rearHeadrestWidth,
        10,
      );
      rHead.rotateX(Math.PI / 2);
      rHead.scale(0.82, 0.95, 1.0);
      rHead.translate(
        rx + VEHICLE_SEAT_LAYOUT.rearHeadrestOffsetX,
        seatBaseY + VEHICLE_SEAT_LAYOUT.rearHeadrestOffsetY,
        z,
      );
      parts.push(rHead);
    }
  }

  return mergeNormalized(parts);
}

/**
 * Profiled lathed rubber tire + sculpted deep-dish multi-spoke alloy rim + brake disc/caliper.
 */
function buildWheelGeometries(spec: VehicleSpec): {
  tireGeo: THREE.BufferGeometry;
  rimGeo: THREE.BufferGeometry;
  brakeDiscGeo: THREE.BufferGeometry;
  brakeCaliperGeo: THREE.BufferGeometry;
} {
  const R = spec.wheelRadius;
  const W = spec.tireWidth;
  const hw = W * 0.5;
  const rimR = R * 0.62;

  // Lathed rubber tire cross-section (curved sidewall bulge + rounded shoulder + flat tread)
  const tirePts: THREE.Vector2[] = [
    new THREE.Vector2(rimR - 0.01, -hw + 0.02),
    new THREE.Vector2(rimR + (R - rimR) * 0.45, -hw - 0.012),
    new THREE.Vector2(R - 0.025, -hw + 0.01),
    new THREE.Vector2(R, -hw * 0.72),
    new THREE.Vector2(R, hw * 0.72),
    new THREE.Vector2(R - 0.025, hw - 0.01),
    new THREE.Vector2(rimR + (R - rimR) * 0.45, hw + 0.012),
    new THREE.Vector2(rimR - 0.01, hw - 0.02),
    new THREE.Vector2(rimR - 0.01, -hw + 0.02),
  ];
  const tireGeo = new THREE.LatheGeometry(tirePts, 24);
  tireGeo.rotateX(Math.PI / 2); // Align axle along Z

  // Multi-spoke deep-dish alloy rim
  const rimParts: THREE.BufferGeometry[] = [];
  const barrel = new THREE.CylinderGeometry(rimR, rimR, W * 0.88, 20, 1, true);
  barrel.rotateX(Math.PI / 2);
  rimParts.push(barrel);

  const lip = new THREE.TorusGeometry(rimR - 0.008, 0.018, 6, 20);
  lip.translate(0, 0, hw * 0.43);
  const lipBack = lip.clone();
  lipBack.translate(0, 0, -hw * 0.86);
  rimParts.push(lip, lipBack);

  const hub = new THREE.CylinderGeometry(rimR * 0.28, rimR * 0.30, W * 0.72, 12);
  hub.rotateX(Math.PI / 2);
  rimParts.push(hub);

  const spokeThick = spec.spokeCount >= 10 ? 0.024 : 0.044;
  for (let i = 0; i < spec.spokeCount; i += 1) {
    const a = (i / spec.spokeCount) * Math.PI * 2;
    const s2 = new THREE.BoxGeometry(rimR * 0.82, spokeThick, 0.036);
    s2.translate(rimR * 0.52, 0, hw * 0.24);
    s2.rotateZ(a);
    rimParts.push(s2);
  }
  // Center lug cap & subtle lug bosses
  const cap = new THREE.CylinderGeometry(rimR * 0.16, rimR * 0.16, 0.04, 10);
  cap.rotateX(Math.PI / 2);
  cap.translate(0, 0, hw * 0.36);
  rimParts.push(cap);

  for (let i = 0; i < 5; i += 1) {
    const a = (i / 5) * Math.PI * 2;
    const lug = new THREE.CylinderGeometry(0.011, 0.011, 0.025, 6);
    lug.rotateX(Math.PI / 2);
    lug.translate(Math.cos(a) * rimR * 0.21, Math.sin(a) * rimR * 0.21, hw * 0.34);
    rimParts.push(lug);
  }
  const rimGeo = mergeNormalized(rimParts);

  const brakeDiscGeo = new THREE.CylinderGeometry(rimR * 0.68, rimR * 0.68, 0.035, 16);
  brakeDiscGeo.rotateX(Math.PI / 2);
  const brakeCaliperGeo = new THREE.BoxGeometry(rimR * 0.28, rimR * 0.42, 0.09);
  brakeCaliperGeo.translate(rimR * 0.52, rimR * 0.22, hw * 0.04);

  return { tireGeo, rimGeo, brakeDiscGeo, brakeCaliperGeo };
}

function buildPrototype(spec: VehicleSpec): VehiclePrototypeGeos {
  const halfL = spec.len * 0.5;
  const halfW = spec.width * 0.5;
  const isTruck = spec.bodyStyle === 'truck';
  const isVan = spec.bodyStyle === 'van';

  const { lowerShell, hoodGeo, hoodPivotPos } = buildLowerShellGeometry(spec);
  const roofPillars = buildRoofAndPillars(spec);
  const { trim, chrome, leftMirror, rightMirror } = buildTrimAndChrome(spec);
  const interior = buildInteriorGeometry(spec);
  const { glassSideRear, windshieldGlass, windshieldCrackPlane } = buildGlassGeometries(spec);
  const { tireGeo, rimGeo, brakeDiscGeo, brakeCaliperGeo } = buildWheelGeometries(spec);

  // Contoured subdivided front & rear bumpers (separate for damage crumple, sag/tilt & detach!)
  const bumpW = spec.width + 0.05;
  const frontBumper = new THREE.BoxGeometry(0.28, 0.21, bumpW, 2, 2, 6);
  {
    const bp = frontBumper.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < bp.count; i += 1) {
      const zNorm = Math.abs(bp.getZ(i)) / (bumpW * 0.5);
      const wrapBack = zNorm * zNorm * 0.085;
      const yNorm = Math.abs(bp.getY(i)) / 0.105;
      bp.setX(i, bp.getX(i) - wrapBack - yNorm * 0.018);
    }
    frontBumper.computeVertexNormals();
  }

  const rearBumper = new THREE.BoxGeometry(0.28, 0.21, bumpW, 2, 2, 6);
  {
    const bp = rearBumper.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < bp.count; i += 1) {
      const zNorm = Math.abs(bp.getZ(i)) / (bumpW * 0.5);
      const wrapFwd = zNorm * zNorm * 0.085;
      const yNorm = Math.abs(bp.getY(i)) / 0.105;
      bp.setX(i, bp.getX(i) + wrapFwd + yNorm * 0.018);
    }
    rearBumper.computeVertexNormals();
  }

  // Hinged rear trunk lid (or pickup tailgate) pivoted so rear collisions pop it visibly ajar!
  let trunkGeo: THREE.BufferGeometry | null = null;
  let trunkPivotPos: THREE.Vector3 | null = null;
  let trunkIsTailgate = false;
  if (spec.bodyStyle === 'pickup') {
    trunkIsTailgate = true;
    const tgH = Math.max(0.38, spec.beltY - spec.rideHeight - 0.26);
    trunkPivotPos = new THREE.Vector3(-halfL + 0.08, spec.rideHeight + 0.30, 0);
    trunkGeo = new THREE.BoxGeometry(0.09, tgH, spec.width - 0.30, 1, 3, 5);
    trunkGeo.translate(0, tgH * 0.5, 0);
  } else if (!isTruck && !isVan) {
    const trunkLen = Math.max(0.42, spec.rearGlassBotX - (-halfL + 0.08));
    const trunkW = spec.width * 0.78;
    const deckH = spec.bodyStyle === 'hatch' ? 0.05 : 0.06;
    if (spec.bodyStyle === 'hatch') {
      trunkPivotPos = new THREE.Vector3(spec.rearGlassTopX + 0.04, spec.roofY - 0.06, 0);
      trunkGeo = new THREE.BoxGeometry(0.36, 0.06, trunkW, 3, 1, 4);
      trunkGeo.translate(-0.18, -0.02, 0);
    } else {
      trunkPivotPos = new THREE.Vector3(spec.rearGlassBotX + 0.02, spec.beltY + 0.008, 0);
      trunkGeo = new THREE.BoxGeometry(trunkLen, deckH, trunkW, 4, 1, 4);
      const tp = trunkGeo.getAttribute('position') as THREE.BufferAttribute;
      for (let i = 0; i < tp.count; i += 1) {
        const u = Math.max(0, Math.min(1, (-tp.getX(i) + trunkLen * 0.5) / trunkLen));
        tp.setX(i, -u * trunkLen);
        tp.setY(i, tp.getY(i) - u * 0.065 + Math.sin(u * Math.PI) * 0.018);
      }
      trunkGeo.computeVertexNormals();
    }
  }

  // Plates (front & rear) — centered on bumper face (attached to bumper pivots in vehicleBuilder3d!)
  const plateFront = new THREE.PlaneGeometry(0.48, 0.17);
  plateFront.rotateY(Math.PI / 2);
  plateFront.translate(0.148, 0.005, 0);
  const plateRear = new THREE.PlaneGeometry(0.48, 0.17);
  plateRear.rotateY(-Math.PI / 2);
  plateRear.translate(-0.148, 0.005, 0);

  // Molded headlight housings + split L/R turn signal amber corners (front & rear!)
  const hlY = spec.noseY - 0.12;
  const hlZ = halfW - 0.28;
  const hlPts = [
    new THREE.Vector2(-0.03, -0.045),
    new THREE.Vector2(0.03, -0.035),
    new THREE.Vector2(0.035, 0.035),
    new THREE.Vector2(-0.03, 0.045),
  ];
  const headlightLeft = buildExtrudedProfile(hlPts, 0.34, 0.022, 0.018, 2);
  headlightLeft.translate(halfL - 0.005, hlY, -hlZ);
  const headlightRight = buildExtrudedProfile(hlPts, 0.34, 0.022, 0.018, 2);
  headlightRight.translate(halfL - 0.005, hlY, hlZ);

  const turnSignalFrontLeft = buildExtrudedProfile(hlPts, 0.11, 0.018, 0.014, 1);
  turnSignalFrontLeft.translate(halfL - 0.018, hlY, -hlZ - 0.21);
  const turnSignalFrontRight = buildExtrudedProfile(hlPts, 0.11, 0.018, 0.014, 1);
  turnSignalFrontRight.translate(halfL - 0.018, hlY, hlZ + 0.21);
  const turnSignalFront = mergeNormalized([turnSignalFrontLeft, turnSignalFrontRight], false);

  // Sculpted chamfered wrap-around taillight clusters + integrated reverse lamps + rear amber blinkers
  const tlY = isTruck ? 0.62 : isVan ? spec.beltY - 0.12 : spec.beltY - 0.19;
  const tlZ = halfW - 0.27;
  const tlPts = [
    new THREE.Vector2(-0.03, -0.035),
    new THREE.Vector2(0.03, -0.04),
    new THREE.Vector2(0.03, 0.04),
    new THREE.Vector2(-0.03, 0.035),
  ];
  const taillightLeft = buildExtrudedProfile(tlPts, 0.38, 0.024, 0.018, 2);
  taillightLeft.translate(-halfL + 0.002, tlY, -tlZ);
  const taillightRight = buildExtrudedProfile(tlPts, 0.38, 0.024, 0.018, 2);
  taillightRight.translate(-halfL + 0.002, tlY, tlZ);

  const turnSignalRearLeft = new THREE.BoxGeometry(0.09, 0.068, 0.13);
  turnSignalRearLeft.translate(-halfL - 0.006, tlY - 0.065, -tlZ - 0.14);
  const turnSignalRearRight = new THREE.BoxGeometry(0.09, 0.068, 0.13);
  turnSignalRearRight.translate(-halfL - 0.006, tlY - 0.065, tlZ + 0.14);

  const reverseLeft = new THREE.BoxGeometry(0.08, 0.052, 0.14);
  reverseLeft.translate(-halfL - 0.004, tlY - 0.08, -tlZ + 0.08);
  const reverseRight = new THREE.BoxGeometry(0.08, 0.052, 0.14);
  reverseRight.translate(-halfL - 0.004, tlY - 0.08, tlZ - 0.08);

  // Scuff / bare-metal scratch decal planes covering ALL exterior sides (rear is crucial for 3P chase cam!)
  const scuffLen = Math.min(2.1, spec.len * 0.48);
  const scuffH = 0.48;
  const scuffLeft = new THREE.PlaneGeometry(scuffLen, scuffH);
  scuffLeft.rotateY(Math.PI);
  scuffLeft.translate(0, spec.beltY - 0.30, -(halfW + 0.018));
  const scuffRight = new THREE.PlaneGeometry(scuffLen, scuffH);
  scuffRight.translate(0, spec.beltY - 0.30, halfW + 0.018);

  const scuffFront = new THREE.PlaneGeometry(spec.width * 0.86, 0.42);
  scuffFront.rotateY(Math.PI / 2);
  scuffFront.translate(halfL + 0.024, spec.noseY - 0.24, 0);

  const scuffRear = new THREE.PlaneGeometry(spec.width * 0.88, 0.46);
  scuffRear.rotateY(-Math.PI / 2);
  scuffRear.translate(-halfL - 0.028, spec.beltY - 0.25, 0);

  const scuffHoodLen = Math.max(0.55, halfL - spec.windshieldBotX - 0.15);
  const scuffHood = new THREE.PlaneGeometry(scuffHoodLen, spec.width * 0.68);
  scuffHood.rotateX(-Math.PI / 2);
  scuffHood.rotateZ((spec.noseY - spec.beltY) / Math.max(0.5, scuffHoodLen));
  scuffHood.translate(spec.windshieldBotX + scuffHoodLen * 0.5, (spec.noseY + spec.beltY) * 0.5 + 0.048, 0);

  const scuffRoof = new THREE.PlaneGeometry(Math.max(0.7, spec.windshieldTopX - spec.rearGlassTopX) * 0.8, (halfW - spec.tumblehome) * 1.45);
  scuffRoof.rotateX(-Math.PI / 2);
  scuffRoof.translate((spec.windshieldTopX + spec.rearGlassTopX) * 0.5, spec.roofY + 0.042, 0);

  // Wheel centers grounded so tire bottom is strictly at y = 0.000
  const trackZ = halfW - spec.tireWidth * 0.50;
  const wheelPositions = [
    { x: spec.frontAxleX, y: spec.wheelRadius, z: -trackZ, isFront: true, isLeft: true },
    { x: spec.frontAxleX, y: spec.wheelRadius, z: trackZ, isFront: true, isLeft: false },
    { x: spec.rearAxleX, y: spec.wheelRadius, z: -trackZ, isFront: false, isLeft: true },
    { x: spec.rearAxleX, y: spec.wheelRadius, z: trackZ, isFront: false, isLeft: false },
  ];

  const proto: VehiclePrototypeGeos = {
    lowerShell,
    hoodGeo,
    hoodPivotPos,
    trunkGeo,
    trunkPivotPos,
    trunkIsTailgate,
    roofPillars,
    trim,
    chrome,
    interior,
    glassSideRear,
    windshieldGlass,
    windshieldCrackPlane,
    frontBumper,
    rearBumper,
    leftMirror,
    rightMirror,
    plateFront,
    plateRear,
    headlightLeft,
    headlightRight,
    turnSignalFront,
    turnSignalFrontLeft,
    turnSignalFrontRight,
    turnSignalRearLeft,
    turnSignalRearRight,
    taillightLeft,
    taillightRight,
    reverseLeft,
    reverseRight,
    scuffLeft,
    scuffRight,
    scuffFront,
    scuffRear,
    scuffHood,
    scuffRoof,
    tireGeo,
    rimGeo,
    brakeDiscGeo,
    brakeCaliperGeo,
    wheelPositions,
    lod1: {
      bodyPaint: new THREE.BufferGeometry(),
      glass: new THREE.BufferGeometry(),
      dark: new THREE.BufferGeometry(),
      chrome: new THREE.BufferGeometry(),
      lights: new THREE.BufferGeometry(),
    },
  };

  // Delivery truck corrugated cargo box + rear roll-up door + side DOT reflectors
  if (isTruck) {
    const cLen = 3.82;
    const cH = 2.18;
    const cW = spec.width - 0.04;
    const cX = -0.92;
    const cY = 0.72 + cH * 0.5;
    const cargoBox = new THREE.BoxGeometry(cLen, cH, cW);
    cargoBox.translate(cX, cY, 0);
    proto.cargoBox = cargoBox;

    // Aluminum corner extrusion frame rails
    const cTrim: THREE.BufferGeometry[] = [];
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const post = new THREE.BoxGeometry(0.08, cH + 0.04, 0.08);
        post.translate(cX + sx * (cLen * 0.5 - 0.02), cY, sz * (cW * 0.5 - 0.02));
        cTrim.push(post);
      }
    }
    for (const sy of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const rail = new THREE.BoxGeometry(cLen + 0.04, 0.08, 0.08);
        rail.translate(cX, cY + sy * (cH * 0.5 - 0.02), sz * (cW * 0.5 - 0.02));
        cTrim.push(rail);
      }
    }
    proto.cargoTrim = mergeNormalized(cTrim);

    // Rear roll-up shutter door with latch bar
    const sParts: THREE.BufferGeometry[] = [];
    const door = new THREE.BoxGeometry(0.06, cH - 0.24, cW - 0.28);
    door.translate(cX - cLen * 0.5 - 0.01, cY, 0);
    sParts.push(door);
    const latch = new THREE.BoxGeometry(0.08, 0.05, 0.42);
    latch.translate(cX - cLen * 0.5 - 0.04, cY - cH * 0.34, 0);
    sParts.push(latch);
    proto.cargoShutter = mergeNormalized(sParts);

    // Side amber marker reflectors
    const refParts: THREE.BufferGeometry[] = [];
    for (const rx of [-2.4, -0.9, 0.6]) {
      for (const side of [-1, 1]) {
        const r = new THREE.BoxGeometry(0.14, 0.055, 0.03);
        r.translate(rx, 0.78, side * (cW * 0.5 + 0.015));
        refParts.push(r);
      }
    }
    proto.cargoReflectors = mergeNormalized(refParts);
  }

  // Taxi illuminated roof sign (aerodynamic trapezoidal beveled housing) & checkered door stripe
  if (spec.hasTaxiSign) {
    const signX = (spec.windshieldTopX + spec.rearGlassTopX) * 0.45;
    const signY = spec.roofY + 0.115;
    const sPts = [
      new THREE.Vector2(-0.11, -0.075),
      new THREE.Vector2(0.11, -0.075),
      new THREE.Vector2(0.075, 0.075),
      new THREE.Vector2(-0.075, 0.075),
    ];
    const signBox = buildExtrudedProfile(sPts, 0.62, 0.03, 0.015, 2);
    signBox.translate(signX, signY, 0);
    proto.taxiSignBox = signBox;

    const frontFace = new THREE.PlaneGeometry(0.54, 0.13);
    frontFace.rotateY(Math.PI / 2);
    frontFace.rotateZ(0.22);
    frontFace.translate(signX + 0.112, signY, 0);
    const backFace = new THREE.PlaneGeometry(0.54, 0.13);
    backFace.rotateY(-Math.PI / 2);
    backFace.rotateZ(-0.22);
    backFace.translate(signX - 0.112, signY, 0);
    proto.taxiSignFace = mergeNormalized([frontFace, backFace]);
  }
  if (spec.hasCheckerStripe) {
    const sLen = 2.05;
    const sL = new THREE.PlaneGeometry(sLen, 0.13);
    sL.rotateY(Math.PI);
    sL.translate(-0.08, spec.beltY - 0.24, -(halfW + 0.008));
    const sR = new THREE.PlaneGeometry(sLen, 0.13);
    sR.translate(-0.08, spec.beltY - 0.24, halfW + 0.008);
    proto.taxiChecker = mergeNormalized([sL, sR]);
  }

  // Build cached LOD1 merged-geometry proxy (5-6 draw calls preserving exact silhouette, colors & rims)
  const cloneAt = (
    src: THREE.BufferGeometry,
    tx = 0,
    ty = 0,
    tz = 0,
    rotY = 0,
  ): THREE.BufferGeometry => {
    const g = src.index ? src.toNonIndexed() : src.clone();
    if (!g.getAttribute('normal')) g.computeVertexNormals();
    if (!g.getAttribute('uv')) {
      const cnt = g.getAttribute('position').count;
      g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(cnt * 2), 2));
    }
    if (rotY !== 0) g.rotateY(rotY);
    if (tx !== 0 || ty !== 0 || tz !== 0) g.translate(tx, ty, tz);
    return g;
  };
  const mergeColoredLights = (
    parts: Array<{ geo: THREE.BufferGeometry; hex: number }>,
  ): THREE.BufferGeometry => {
    const colored: THREE.BufferGeometry[] = [];
    const tmpColor = new THREE.Color();
    for (const p of parts) {
      const g = p.geo.index ? p.geo.toNonIndexed() : p.geo.clone();
      if (!g.getAttribute('normal')) g.computeVertexNormals();
      const cnt = g.getAttribute('position').count;
      if (!g.getAttribute('uv')) {
        g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(cnt * 2), 2));
      }
      tmpColor.setHex(p.hex);
      const colors = new Float32Array(cnt * 3);
      for (let i = 0; i < cnt; i += 1) {
        colors[i * 3] = tmpColor.r;
        colors[i * 3 + 1] = tmpColor.g;
        colors[i * 3 + 2] = tmpColor.b;
      }
      for (const key of Object.keys(g.attributes)) {
        if (key !== 'position' && key !== 'normal' && key !== 'uv') {
          g.deleteAttribute(key);
        }
      }
      g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
      colored.push(g);
    }
    let totalVerts = 0;
    for (const g of colored) totalVerts += g.getAttribute('position').count;
    const pos = new Float32Array(totalVerts * 3);
    const nrm = new Float32Array(totalVerts * 3);
    const uv = new Float32Array(totalVerts * 2);
    const col = new Float32Array(totalVerts * 3);
    let offset = 0;
    for (const g of colored) {
      const pAttr = g.getAttribute('position') as THREE.BufferAttribute;
      const nAttr = g.getAttribute('normal') as THREE.BufferAttribute;
      const uAttr = g.getAttribute('uv') as THREE.BufferAttribute;
      const cAttr = g.getAttribute('color') as THREE.BufferAttribute;
      pos.set(pAttr.array as Float32Array, offset * 3);
      nrm.set(nAttr.array as Float32Array, offset * 3);
      uv.set(uAttr.array as Float32Array, offset * 2);
      col.set(cAttr.array as Float32Array, offset * 3);
      offset += pAttr.count;
      g.dispose();
    }
    const merged = new THREE.BufferGeometry();
    merged.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    merged.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
    merged.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    merged.setAttribute('color', new THREE.BufferAttribute(col, 3));
    merged.computeBoundingSphere();
    return merged;
  };

  const isPassenger =
    spec.bodyStyle !== 'truck' && spec.bodyStyle !== 'van' && spec.bodyStyle !== 'pickup';
  const fBumpY = spec.rideHeight + 0.14;
  const rBumpY = isTruck ? 0.56 : spec.rideHeight + 0.15;
  const mirrorX = spec.windshieldBotX - (isTruck ? 0.14 : 0.24);
  const mirrorY = isTruck ? spec.beltY + 0.04 : spec.beltY - 0.035;
  const mirrorZ = halfW - 0.04;

  const bodyParts: THREE.BufferGeometry[] = [
    cloneAt(lowerShell),
    cloneAt(hoodGeo, hoodPivotPos.x, hoodPivotPos.y, hoodPivotPos.z),
    cloneAt(roofPillars),
  ];
  if (trunkGeo && trunkPivotPos) {
    bodyParts.push(cloneAt(trunkGeo, trunkPivotPos.x, trunkPivotPos.y, trunkPivotPos.z));
  }
  const darkParts: THREE.BufferGeometry[] = [
    cloneAt(interior),
    cloneAt(trim),
    cloneAt(leftMirror, mirrorX, mirrorY, -mirrorZ),
    cloneAt(rightMirror, mirrorX, mirrorY, mirrorZ),
  ];
  if (isPassenger) {
    bodyParts.push(cloneAt(frontBumper, halfL, fBumpY, 0));
    bodyParts.push(cloneAt(rearBumper, -halfL, rBumpY, 0));
  } else {
    darkParts.push(cloneAt(frontBumper, halfL, fBumpY, 0));
    darkParts.push(cloneAt(rearBumper, -halfL, rBumpY, 0));
  }
  const chromeParts: THREE.BufferGeometry[] = [cloneAt(chrome)];
  for (const wp of wheelPositions) {
    darkParts.push(cloneAt(tireGeo, wp.x, wp.y, wp.z));
    chromeParts.push(cloneAt(rimGeo, wp.x, wp.y, wp.z, wp.isLeft ? Math.PI : 0));
    chromeParts.push(cloneAt(brakeDiscGeo, wp.x, wp.y, wp.z));
  }
  if (proto.cargoTrim) chromeParts.push(cloneAt(proto.cargoTrim));
  if (proto.cargoShutter) chromeParts.push(cloneAt(proto.cargoShutter));

  const lightParts: Array<{ geo: THREE.BufferGeometry; hex: number }> = [
    { geo: headlightLeft, hex: 0xf1f5f9 },
    { geo: headlightRight, hex: 0xf1f5f9 },
    { geo: taillightLeft, hex: 0x8a0c12 },
    { geo: taillightRight, hex: 0x8a0c12 },
    { geo: turnSignalFrontLeft, hex: 0xd97706 },
    { geo: turnSignalFrontRight, hex: 0xd97706 },
    { geo: turnSignalRearLeft, hex: 0xd97706 },
    { geo: turnSignalRearRight, hex: 0xd97706 },
    { geo: reverseLeft, hex: 0xd1d5db },
    { geo: reverseRight, hex: 0xd1d5db },
  ];
  if (proto.taxiSignBox) {
    lightParts.push({ geo: proto.taxiSignBox, hex: 0xfbbf24 });
  }
  if (proto.cargoReflectors) {
    lightParts.push({ geo: proto.cargoReflectors, hex: 0xf59e0b });
  }

  proto.lod1.bodyPaint.dispose();
  proto.lod1.glass.dispose();
  proto.lod1.dark.dispose();
  proto.lod1.chrome.dispose();
  proto.lod1.lights.dispose();
  proto.lod1 = {
    bodyPaint: mergeNormalized(bodyParts),
    glass: mergeNormalized([cloneAt(glassSideRear), cloneAt(windshieldGlass)]),
    dark: mergeNormalized(darkParts),
    chrome: mergeNormalized(chromeParts),
    lights: mergeColoredLights(lightParts),
    ...(proto.cargoBox ? { cargo: proto.cargoBox } : {}),
  };

  // Tag every geometry in prototype (including LOD1 merged buffers) as shared
  for (const val of Object.values(proto)) {
    if (val instanceof THREE.BufferGeometry) {
      tagShared(val);
    }
  }
  for (const val of Object.values(proto.lod1)) {
    if (val instanceof THREE.BufferGeometry) {
      tagShared(val);
    }
  }
  return proto;
}

/**
 * Shared GPU buffer & PBR material library for ALL sculpted 3D vehicles
 * (5 player VehicleTierIds + 5 ParkedVehicleKinds).
 * All shared geometries, materials, and textures carry `userData.shared = true`.
 */
export class VehicleAssetLibrary3D {
  private readonly protos = new Map<VehicleModelId, VehiclePrototypeGeos>();
  private readonly sharedGeos: THREE.BufferGeometry[] = [];
  private readonly sharedMats: THREE.Material[] = [];
  private readonly sharedTexs: THREE.Texture[] = [];

  public readonly tireMat: THREE.MeshStandardMaterial;
  public readonly trimMat: THREE.MeshStandardMaterial;
  public readonly chromeMat: THREE.MeshStandardMaterial;
  public readonly interiorMat: THREE.MeshStandardMaterial;
  public readonly glassMat: THREE.MeshPhysicalMaterial;
  public readonly lod1DarkMat: THREE.MeshStandardMaterial;
  public readonly lod1LightsMat: THREE.MeshStandardMaterial;
  public readonly brakeDiscMat: THREE.MeshStandardMaterial;
  public readonly turnSignalMat: THREE.MeshStandardMaterial;
  public readonly cargoMat: THREE.MeshStandardMaterial;
  public readonly cargoTrimMat: THREE.MeshStandardMaterial;
  public readonly cargoShutterMat: THREE.MeshStandardMaterial;
  public readonly reflectorMat: THREE.MeshStandardMaterial;
  public readonly taxiSignBoxMat: THREE.MeshStandardMaterial;
  public readonly taxiSignFaceMat: THREE.MeshStandardMaterial;
  public readonly taxiCheckerMat: THREE.MeshStandardMaterial;
  public readonly crackTex: THREE.CanvasTexture | null;
  public readonly scuffTex: THREE.CanvasTexture | null;
  public readonly brokenLensTex: THREE.CanvasTexture | null;
  public readonly taillightLensTex: THREE.CanvasTexture | null;
  public readonly headlightBeamGeo: THREE.BufferGeometry;
  public readonly headlightBeamMat: THREE.ShaderMaterial;
  public readonly headlightPoolGeo: THREE.BufferGeometry;
  public readonly headlightPoolMat: THREE.ShaderMaterial;

  private readonly rimMats = new Map<number, THREE.MeshStandardMaterial>();
  private readonly caliperMats = new Map<number, THREE.MeshStandardMaterial>();
  private readonly sharedBodyPaintMats = new Map<string, THREE.MeshPhysicalMaterial>();
  private readonly plateMats: THREE.MeshStandardMaterial[] = [];
  private disposed = false;

  constructor() {
    const tireTex = makeTireTreadTextures();
    if (tireTex) this.sharedTexs.push(tireTex.map, tireTex.normal);
    this.tireMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: tireTex ? 0xffffff : 0x1b1d22,
        map: tireTex?.map ?? null,
        normalMap: tireTex?.normal ?? null,
        normalScale: new THREE.Vector2(0.85, 0.85),
        roughness: 0.91,
        metalness: 0.04,
      }),
    );

    this.trimMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x1f242b,
        roughness: 0.68,
        metalness: 0.22,
        side: THREE.DoubleSide,
      }),
    );

    this.chromeMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xe2e8f0,
        roughness: 0.20,
        metalness: 0.85,
        envMapIntensity: 1.5,
      }),
    );

    this.interiorMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x262b33,
        roughness: 0.86,
        metalness: 0.06,
        side: THREE.DoubleSide,
      }),
    );

    // Real PMREM sky/city reflections on tinted curved automotive glass (clear enough to reveal seated driver)
    this.glassMat = this.trackMat(
      new THREE.MeshPhysicalMaterial({
        color: 0x3b5c78,
        emissive: 0x183047,
        emissiveIntensity: 0.02,
        roughness: 0.28,
        metalness: 0.14,
        clearcoat: 0.35,
        clearcoatRoughness: 0.38,
        envMapIntensity: 0.58,
        transparent: true,
        opacity: 0.34,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );

    this.lod1DarkMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x1f242b,
        roughness: 0.78,
        metalness: 0.14,
        side: THREE.DoubleSide,
      }),
    );

    this.lod1LightsMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xffffff,
        vertexColors: true,
        roughness: 0.22,
        metalness: 0.12,
      }),
    );

    this.brakeDiscMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x9ca3af,
        roughness: 0.38,
        metalness: 0.78,
      }),
    );

    this.turnSignalMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xd97706,
        emissive: 0xf59e0b,
        emissiveIntensity: 0.14,
        roughness: 0.24,
      }),
    );

    const cargoTex = makeCargoRibTextures();
    if (cargoTex) this.sharedTexs.push(cargoTex.map, cargoTex.normal);
    this.cargoMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: cargoTex ? 0xffffff : 0xeef2f6,
        map: cargoTex?.map ?? null,
        normalMap: cargoTex?.normal ?? null,
        normalScale: new THREE.Vector2(0.95, 0.95),
        roughness: 0.46,
        metalness: 0.18,
      }),
    );

    this.cargoTrimMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xcbd5e1,
        roughness: 0.36,
        metalness: 0.65,
      }),
    );

    this.cargoShutterMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xdfe4ea,
        normalMap: cargoTex?.normal ?? null,
        normalScale: new THREE.Vector2(0.5, 0.5),
        roughness: 0.52,
        metalness: 0.35,
      }),
    );

    this.reflectorMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xf59e0b,
        emissive: 0xd97706,
        emissiveIntensity: 0.35,
        roughness: 0.3,
      }),
    );

    const taxiSignTex = makeTaxiSignTexture();
    if (taxiSignTex) this.sharedTexs.push(taxiSignTex);
    this.taxiSignBoxMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xfbbf24,
        emissive: 0xf59e0b,
        emissiveIntensity: 0.12,
        roughness: 0.32,
      }),
    );
    this.taxiSignFaceMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xffffff,
        map: taxiSignTex ?? null,
        emissive: 0xfef08a,
        emissiveMap: taxiSignTex ?? null,
        emissiveIntensity: 0.12,
        roughness: 0.3,
      }),
    );

    const checkerTex = makeTaxiCheckerTexture();
    if (checkerTex) this.sharedTexs.push(checkerTex);
    this.taxiCheckerMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xffffff,
        map: checkerTex ?? null,
        roughness: 0.42,
        metalness: 0.1,
        polygonOffset: true,
        polygonOffsetFactor: -1,
      }),
    );

    this.crackTex = typeof document !== 'undefined' ? makeWindshieldCrackTexture() : null;
    if (this.crackTex) {
      tagShared(this.crackTex);
      this.sharedTexs.push(this.crackTex);
    }

    this.scuffTex = makeScuffScratchTexture();
    if (this.scuffTex) {
      tagShared(this.scuffTex);
      this.sharedTexs.push(this.scuffTex);
    }

    this.brokenLensTex = makeBrokenLensTexture();
    if (this.brokenLensTex) {
      tagShared(this.brokenLensTex);
      this.sharedTexs.push(this.brokenLensTex);
    }

    // Shared ribbed ruby-red taillight lens map (horizontal Fresnel flutes + smoked crimson depth)
    this.taillightLensTex = (() => {
      if (typeof document === 'undefined') return null;
      const w = 128;
      const h = 64;
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) return null;
      const bg = ctx.createLinearGradient(0, 0, 0, h);
      bg.addColorStop(0.0, '#4f0408');
      bg.addColorStop(0.22, '#9e060b');
      bg.addColorStop(0.5, '#d1080f');
      bg.addColorStop(0.78, '#94050a');
      bg.addColorStop(1.0, '#470307');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, w, h);
      // Horizontal automotive optical ribs
      for (let y = 0; y < h; y += 6) {
        ctx.fillStyle = 'rgba(255, 70, 50, 0.22)';
        ctx.fillRect(0, y, w, 2);
        ctx.fillStyle = 'rgba(24, 2, 4, 0.42)';
        ctx.fillRect(0, y + 3, w, 2);
      }
      // Subtle vertical Fresnel micro-flutes breaking up flat color blocks
      for (let x = 0; x < w; x += 8) {
        ctx.fillStyle = x % 16 === 0 ? 'rgba(255, 45, 35, 0.14)' : 'rgba(30, 0, 4, 0.22)';
        ctx.fillRect(x, 0, 3, h);
      }
      const tex = new THREE.CanvasTexture(canvas);
      tex.wrapS = THREE.RepeatWrapping;
      tex.wrapT = THREE.RepeatWrapping;
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.needsUpdate = true;
      return tex;
    })();
    if (this.taillightLensTex) {
      tagShared(this.taillightLensTex);
      this.sharedTexs.push(this.taillightLensTex);
    }

    // Shared feathered volumetric headlight cone (apex at origin pointing +X, pitched down gently)
    const beamLen = 13.5;
    const beamGeo = new THREE.CylinderGeometry(0.11, 1.65, beamLen, 16, 1, true);
    beamGeo.translate(0, -beamLen * 0.5, 0);
    beamGeo.rotateZ(Math.PI / 2); // local -Y -> +X
    beamGeo.rotateZ(-0.048); // hug asphalt smoothly
    tagShared(beamGeo);
    this.headlightBeamGeo = beamGeo;
    this.sharedGeos.push(beamGeo);

    this.headlightBeamMat = this.trackMat(
      new THREE.ShaderMaterial({
        uniforms: {
          uColor: { value: new THREE.Color(0xffecc0) },
          uIntensity: { value: 0.32 },
        },
        vertexShader: /* glsl */ `
          varying vec2 vUv;
          varying vec3 vNormalView;
          varying vec3 vViewDir;
          varying float vDistCam;
          void main() {
            vUv = uv;
            vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
            vNormalView = normalize(normalMatrix * normal);
            vViewDir = normalize(-mvPos.xyz);
            vDistCam = length(mvPos.xyz);
            gl_Position = projectionMatrix * mvPos;
          }
        `,
        fragmentShader: /* glsl */ `
          uniform vec3 uColor;
          uniform float uIntensity;
          varying vec2 vUv;
          varying vec3 vNormalView;
          varying vec3 vViewDir;
          varying float vDistCam;
          void main() {
            float along = 1.0 - vUv.y;
            float longFade = pow(max(1.0 - along, 0.0), 1.45) * smoothstep(0.0, 0.06, along);
            // Lower Fresnel power so cones remain legible from rear chase & isometric angles
            float fresnel = pow(abs(dot(normalize(vNormalView), normalize(vViewDir))), 1.35);
            float camFade = smoothstep(0.6, 2.2, vDistCam);
            float a = longFade * fresnel * camFade * uIntensity;
            if (a < 0.004) discard;
            gl_FragColor = vec4(uColor * a, a);
          }
        `,
        transparent: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
      }),
    );

    // Shared twin-lobe ground light-pool projected ahead of vehicles with headlights on
    const poolGeo = new THREE.PlaneGeometry(14.0, 5.8);
    poolGeo.rotateX(-Math.PI / 2);
    poolGeo.translate(7.6, 0.045, 0);
    tagShared(poolGeo);
    this.headlightPoolGeo = poolGeo;
    this.sharedGeos.push(poolGeo);

    this.headlightPoolMat = this.trackMat(
      new THREE.ShaderMaterial({
        uniforms: {
          uColor: { value: new THREE.Color(0xffeab2) },
          uIntensity: { value: 0.44 },
        },
        vertexShader: /* glsl */ `
          varying vec2 vUv;
          void main() {
            vUv = uv;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: /* glsl */ `
          uniform vec3 uColor;
          uniform float uIntensity;
          varying vec2 vUv;
          void main() {
            vec2 p = vec2(vUv.x, (vUv.y - 0.5) * 2.0);
            float spread = 0.20 + p.x * 0.28;
            float lobeL = exp(-pow((p.y + spread) / (0.34 + p.x * 0.16), 2.0));
            float lobeR = exp(-pow((p.y - spread) / (0.34 + p.x * 0.16), 2.0));
            float beamProfile = max(lobeL, lobeR) * 0.85 + (lobeL + lobeR) * 0.22;
            float edgeClamp = smoothstep(1.0, 0.62, abs(p.y));
            float fwdFade = smoothstep(0.0, 0.10, p.x) * pow(max(1.0 - p.x, 0.0), 1.38);
            float a = clamp(beamProfile * edgeClamp * fwdFade * uIntensity, 0.0, 0.62);
            if (a < 0.004) discard;
            gl_FragColor = vec4(uColor * a, a);
          }
        `,
        transparent: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -4,
      }),
    );

    for (const plate of LICENSE_PLATE_POOL) {
      const tex = makeLicensePlateTexture(plate);
      if (tex) this.sharedTexs.push(tex);
      this.plateMats.push(
        this.trackMat(
          new THREE.MeshStandardMaterial({
            color: tex ? 0xffffff : 0xe2e8f0,
            map: tex ?? null,
            roughness: 0.38,
            metalness: 0.18,
          }),
        ),
      );
    }
  }

  public setNightGlow(factor: number): void {
    const f = Math.max(0, Math.min(1, factor));
    this.taxiSignBoxMat.emissiveIntensity = 0.12 + f * 1.06; // -> 1.18 HDR night
    this.taxiSignFaceMat.emissiveIntensity = 0.12 + f * 1.3; // -> 1.42 HDR night
  }

  private trackMat<T extends THREE.Material>(mat: T): T {
    tagShared(mat);
    this.sharedMats.push(mat);
    return mat;
  }

  public getPrototype(id: VehicleModelId): VehiclePrototypeGeos {
    const hit = this.protos.get(id);
    if (hit) return hit;
    const built = buildPrototype(VEHICLE_SPECS[id]);
    for (const val of Object.values(built)) {
      if (val instanceof THREE.BufferGeometry) {
        this.sharedGeos.push(val);
      }
    }
    for (const val of Object.values(built.lod1)) {
      if (val instanceof THREE.BufferGeometry && !this.sharedGeos.includes(val)) {
        this.sharedGeos.push(val);
      }
    }
    this.protos.set(id, built);
    return built;
  }

  /** Pre-warms every VehicleModelId prototype & LOD1 merged proxy upfront (off mid-drive path). */
  public prewarmAll(): void {
    const keys = Object.keys(VEHICLE_SPECS) as VehicleModelId[];
    for (let i = 0; i < keys.length; i += 1) {
      this.getPrototype(keys[i]!);
    }
  }

  /** Shared body paint material for undamaged static parked cars (zero per-car material clone churn). */
  public getSharedBodyPaintMat(
    colorHex: number,
    bodyStyle: VehicleSpec['bodyStyle'],
  ): THREE.MeshPhysicalMaterial {
    const isCommercial = bodyStyle === 'truck' || bodyStyle === 'van';
    const isLuxuryOrSport = bodyStyle === 'coupe' || bodyStyle === 'executive';
    const bucket = isCommercial ? 'C' : isLuxuryOrSport ? 'L' : 'S';
    const key = `${bucket}:${colorHex}`;
    const hit = this.sharedBodyPaintMats.get(key);
    if (hit) return hit;
    const mat = this.trackMat(
      new THREE.MeshPhysicalMaterial({
        color: colorHex,
        roughness: isCommercial ? 0.5 : isLuxuryOrSport ? 0.36 : 0.44,
        metalness: isCommercial ? 0.2 : isLuxuryOrSport ? 0.36 : 0.28,
        clearcoat: isCommercial ? 0.18 : isLuxuryOrSport ? 0.48 : 0.38,
        clearcoatRoughness: isCommercial ? 0.52 : isLuxuryOrSport ? 0.36 : 0.42,
        envMapIntensity: 0.72,
      }),
    );
    this.sharedBodyPaintMats.set(key, mat);
    return mat;
  }

  public getRimMat(colorHex: number): THREE.MeshStandardMaterial {
    const hit = this.rimMats.get(colorHex);
    if (hit) return hit;
    const mat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: colorHex,
        roughness: 0.25,
        metalness: 0.80,
      }),
    );
    this.rimMats.set(colorHex, mat);
    return mat;
  }

  public getCaliperMat(colorHex: number): THREE.MeshStandardMaterial {
    const hit = this.caliperMats.get(colorHex);
    if (hit) return hit;
    const mat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: colorHex,
        roughness: 0.42,
        metalness: 0.45,
      }),
    );
    this.caliperMats.set(colorHex, mat);
    return mat;
  }

  private readonly plateMatByText = new Map<string, THREE.MeshStandardMaterial>();
  private readonly maxDynamicPlates = 24;

  public getPlateMat(seed = 0): THREE.MeshStandardMaterial {
    if (seed === 0) {
      return this.getPlateMatForVehicle('player', { isPlayer: true });
    }
    return this.getPlateMatForVehicle(seed);
  }

  public getPlateMatForVehicle(
    vehicleKey: string | number,
    options?: { isPlayer?: boolean; cityPrefix?: MercosulCityPrefix },
  ): THREE.MeshStandardMaterial {
    const plate = formatMercosulPlate(vehicleKey, options);
    const cached = this.plateMatByText.get(plate);
    if (cached) return cached;
    if (this.plateMatByText.size >= this.maxDynamicPlates) {
      const idx = hashPlateKey(plate) % this.plateMats.length;
      return this.plateMats[idx]!;
    }
    const tex = makeLicensePlateTexture(plate);
    if (tex) this.sharedTexs.push(tex);
    const mat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: tex ? 0xffffff : 0xe2e8f0,
        map: tex ?? null,
        roughness: 0.38,
        metalness: 0.18,
      }),
    );
    this.plateMatByText.set(plate, mat);
    return mat;
  }

  public isDisposed(): boolean {
    return this.disposed;
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const g of this.sharedGeos) g.dispose();
    for (const m of this.sharedMats) m.dispose();
    for (const t of this.sharedTexs) t.dispose();
    this.sharedGeos.length = 0;
    this.sharedMats.length = 0;
    this.sharedTexs.length = 0;
    this.protos.clear();
    this.rimMats.clear();
    this.caliperMats.clear();
    this.sharedBodyPaintMats.clear();
    this.plateMatByText.clear();
  }
}

export function createVehicleAssetLibrary3D(): VehicleAssetLibrary3D {
  return new VehicleAssetLibrary3D();
}
