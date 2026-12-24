import * as THREE from 'three';
import type { CityId } from '@precious/core';
import { heightToNormalCanvas } from './worldTextures';

export const PLAYER_LICENSE_PLATE = 'AUR-1042';
export type MercosulCityPrefix = 'AUR' | 'PSL' | 'SVR';
const MERCOSUL_PREFIXES: ReadonlyArray<MercosulCityPrefix> = ['AUR', 'PSL', 'SVR'];
const MERCOSUL_LETTERS = 'ABCDEFGHJKLMNPRSTUVWXYZ';

function tagShared<T extends { userData: Record<string, unknown> }>(obj: T): T {
  obj.userData.shared = true;
  return obj;
}

export function cityIdToPlatePrefix(cityId: CityId): MercosulCityPrefix {
  if (cityId === 'porto_sol') return 'PSL';
  if (cityId === 'serra_verde') return 'SVR';
  return 'AUR';
}

export function hashPlateKey(key: string | number): number {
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

export function makeTireTreadTextures(): { map: THREE.CanvasTexture; normal: THREE.CanvasTexture } | null {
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

export function makeCargoRibTextures(): { map: THREE.CanvasTexture; normal: THREE.CanvasTexture } | null {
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

export function makeTaxiSignTexture(): THREE.CanvasTexture | null {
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

export function makeTaxiCheckerTexture(): THREE.CanvasTexture | null {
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

export function makeLicensePlateTexture(plateText: string): THREE.CanvasTexture | null {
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
