import * as THREE from 'three';
import type { TileKind, VehicleSurface } from '@precious/core';
import { getTileTopY } from './terrainBuilder';

export interface SkidStyle {
  colorHex: number;
  baseOpacity: number;
  widthScale: number;
}

export interface SkidWheelContact {
  x: number;
  y: number;
  z: number;
  /** Right vector perpendicular to travel direction (XZ plane, unit length) */
  rx: number;
  rz: number;
  /** Width in meters */
  width: number;
  /** RGB tint [0..1] */
  r: number;
  g: number;
  b: number;
  /** Alpha [0..1] */
  alpha: number;
}

interface PrevWheelNode {
  x: number;
  y: number;
  z: number;
  rx: number;
  rz: number;
  width: number;
  r: number;
  g: number;
  b: number;
  alpha: number;
  active: boolean;
}

interface RibbonSegmentMeta {
  active: boolean;
  age: number;
  maxAge: number;
  baseAlpha0: number;
  baseAlpha1: number;
}

/**
 * Allows continuous skid emission even under clamped 0.25s software-rendered frames at top speed
 * (~22.8 m/s * 0.25s = 5.7m) while still cleanly breaking ribbons on city-wide teleports.
 */
export const MAX_SKID_JUMP_DIST_M = 8.5;
const MIN_STEP_DIST_M = 0.08;
export const SEGMENT_MAX_AGE_S = 90.0;

const _tmpColor = new THREE.Color();

/**
 * Returns a ground elevation strictly above the rendered crown of each surface:
 * - road: above ASPHALT_CENTER_Y (0.032m) -> 0.056m
 * - bridge: above BRIDGE_DECK_Y + arch crown (~0.160m) -> 0.168m
 * - grass/park/forest: above GRASS_VERGE_Y (0.061m) & GRAVEL_SHOULDER_Y (0.068m) -> >= 0.092m
 * - sidewalk: above sidewalk top (0.14m) -> 0.168m
 */
export function getSkidRibbonGroundY(tileKind: TileKind | undefined): number {
  if (tileKind === 'road' || tileKind === undefined) return 0.056;
  if (tileKind === 'bridge') return 0.168;
  if (tileKind === 'sidewalk') return 0.168;
  return Math.max(0.092, getTileTopY(tileKind) + 0.032);
}

/**
 * Resolves the surface skid style from the wheel's exact tile when available.
 */
export function getSkidSurfaceFromTile(
  tileKind: TileKind | undefined,
  fallback: VehicleSurface,
): VehicleSurface {
  if (tileKind === 'grass' || tileKind === 'park' || tileKind === 'forest') return 'grass';
  if (tileKind === 'sidewalk') return 'sidewalk';
  if (tileKind === 'road' || tileKind === 'bridge') return 'road';
  return fallback;
}

/**
 * Pure surface-aware skid mark color/opacity resolver.
 * - Dry asphalt/road/bridge: deep matte black rubber with strong contrast
 * - Wet asphalt (roadWetness > 0.3): dark water-displacement streak
 * - Grass/park/forest: rich muddy brown tire ruts
 * - Sidewalk/gravel: crisp charcoal scuff
 */
export function resolveSkidSurfaceStyle(
  surface: VehicleSurface,
  roadWetness: number,
  skidIntensity: number,
): SkidStyle {
  const s = Math.max(0, Math.min(1, Number.isFinite(skidIntensity) ? skidIntensity : 0));
  const w = Math.max(0, Math.min(1, Number.isFinite(roadWetness) ? roadWetness : 0));

  if (surface === 'grass' || surface === 'park') {
    return {
      colorHex: 0x2e1f11,
      baseOpacity: Math.min(0.84, 0.36 + s * 0.48),
      widthScale: 1.28,
    };
  }
  if (surface === 'sidewalk') {
    return {
      colorHex: 0x181614,
      baseOpacity: Math.min(0.68, 0.26 + s * 0.42),
      widthScale: 1.12,
    };
  }
  if (w > 0.3) {
    const wetBlend = Math.min(1, (w - 0.3) / 0.5);
    return {
      colorHex: wetBlend > 0.5 ? 0x0b1018 : 0x090c12,
      baseOpacity: Math.min(0.55, (0.24 + s * 0.30) * (1 - wetBlend * 0.18)),
      widthScale: 1.18,
    };
  }
  return {
    colorHex: 0x050608,
    baseOpacity: Math.min(0.86, 0.38 + s * 0.48),
    widthScale: 1.12,
  };
}

function makeFeatheredSkidTexture(): THREE.Texture {
  if (typeof document === 'undefined') {
    const tex = new THREE.DataTexture(new Uint8Array([255, 255, 255, 220]), 1, 1);
    tex.needsUpdate = true;
    tex.userData.shared = true;
    return tex;
  }
  const w = 64;
  const h = 32;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    const tex = new THREE.DataTexture(new Uint8Array([255, 255, 255, 220]), 1, 1);
    tex.needsUpdate = true;
    tex.userData.shared = true;
    return tex;
  }
  // Dual subtle tread channels with feathered outer edges (U = width, V = along ribbon)
  const img = ctx.createImageData(w, h);
  const data = img.data;
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const u = x / (w - 1);
      const edgeFade = Math.sin(u * Math.PI);
      const edgeSoft = Math.pow(Math.max(0, edgeFade), 0.42);
      const groove =
        Math.abs(u - 0.34) < 0.055 || Math.abs(u - 0.66) < 0.055 ? 0.65 : 1.0;
      const grain = 0.90 + 0.10 * Math.sin(x * 12.9898 + y * 78.233);
      const alpha = Math.round(Math.max(0, Math.min(1, edgeSoft * groove * grain)) * 255);
      const idx = (y * w + x) * 4;
      data[idx] = 255;
      data[idx + 1] = 255;
      data[idx + 2] = 255;
      data[idx + 3] = alpha;
    }
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.userData.shared = true;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Continuous oriented tire skid-mark ribbon ring buffer rendered in **1 single draw call**.
 * Replaces disconnected dashed instanced squares. Strictly respects INV-SIM-01 pause freeze.
 */
export class SkidMarkRibbonPool {
  public readonly mesh: THREE.Mesh;
  public readonly maxSegments: number;

  private readonly geometry: THREE.BufferGeometry;
  private readonly material: THREE.MeshBasicMaterial;
  private readonly texture: THREE.Texture;

  private readonly positions: Float32Array;
  private readonly normals: Float32Array;
  private readonly uvs: Float32Array;
  private readonly colors: Float32Array; // RGBA per vertex (4 floats)
  private readonly posAttr: THREE.BufferAttribute;
  private readonly colorAttr: THREE.BufferAttribute;

  private readonly segMeta: RibbonSegmentMeta[] = [];
  private readonly prevByKey = new Map<string, PrevWheelNode>();
  private cursor = 0;
  private totalEmitted = 0;
  private fadeAccumulator = 0;

  constructor(scene: THREE.Scene | null, isMobile: boolean) {
    this.maxSegments = isMobile ? 220 : 400;
    const vertCount = this.maxSegments * 4;
    const idxCount = this.maxSegments * 6;

    this.positions = new Float32Array(vertCount * 3);
    this.normals = new Float32Array(vertCount * 3);
    this.uvs = new Float32Array(vertCount * 2);
    this.colors = new Float32Array(vertCount * 4);
    const indices = new Uint16Array(idxCount);

    for (let s = 0; s < this.maxSegments; s += 1) {
      const vb = s * 4;
      const ib = s * 6;
      indices[ib] = vb;
      indices[ib + 1] = vb + 1;
      indices[ib + 2] = vb + 3;
      indices[ib + 3] = vb;
      indices[ib + 4] = vb + 3;
      indices[ib + 5] = vb + 2;

      // Default normals pointing straight up +Y
      for (let k = 0; k < 4; k += 1) {
        const o3 = (vb + k) * 3;
        this.positions[o3 + 1] = -100;
        this.normals[o3 + 1] = 1;
      }

      const o2 = vb * 2;
      this.uvs[o2] = 0;
      this.uvs[o2 + 1] = 0;
      this.uvs[o2 + 2] = 1;
      this.uvs[o2 + 3] = 0;
      this.uvs[o2 + 4] = 0;
      this.uvs[o2 + 5] = 1;
      this.uvs[o2 + 6] = 1;
      this.uvs[o2 + 7] = 1;

      this.segMeta.push({
        active: false,
        age: 0,
        maxAge: SEGMENT_MAX_AGE_S,
        baseAlpha0: 0,
        baseAlpha1: 0,
      });
    }

    this.geometry = new THREE.BufferGeometry();
    this.posAttr = new THREE.BufferAttribute(this.positions, 3);
    this.posAttr.setUsage(THREE.DynamicDrawUsage);
    this.colorAttr = new THREE.BufferAttribute(this.colors, 4);
    this.colorAttr.setUsage(THREE.DynamicDrawUsage);

    this.geometry.setAttribute('position', this.posAttr);
    this.geometry.setAttribute('normal', new THREE.BufferAttribute(this.normals, 3));
    this.geometry.setAttribute('uv', new THREE.BufferAttribute(this.uvs, 2));
    this.geometry.setAttribute('color', this.colorAttr);
    this.geometry.setIndex(new THREE.BufferAttribute(indices, 1));

    this.texture = makeFeatheredSkidTexture();
    this.material = new THREE.MeshBasicMaterial({
      map: this.texture,
      vertexColors: true,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -4,
      polygonOffsetUnits: -4,
      side: THREE.DoubleSide,
    });

    this.mesh = new THREE.Mesh(this.geometry, this.material);
    this.mesh.name = 'PreciousSkidRibbons';
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 4;
    if (scene) scene.add(this.mesh);
  }

  public getCursor(): number {
    return this.cursor;
  }

  public getTotalEmittedSegments(): number {
    return this.totalEmitted;
  }

  public getActiveSegmentCount(): number {
    let n = 0;
    for (const m of this.segMeta) if (m.active) n += 1;
    return n;
  }

  /** Returns true if a wheel currently holds an active ribbon anchor point. */
  public hasActiveWheel(wheelKey: string): boolean {
    return Boolean(this.prevByKey.get(wheelKey)?.active);
  }

  /** Breaks the active ribbon continuity for a wheel key (e.g. slip ended or car teleported). */
  public breakWheel(wheelKey: string): void {
    const prev = this.prevByKey.get(wheelKey);
    if (prev) prev.active = false;
  }

  /** Breaks all wheel ribbons belonging to a given vehicle prefix (e.g. `"traffic:t1:"`). */
  public breakVehicle(vehicleId: string): void {
    const prefix = `${vehicleId}:`;
    for (const [key, prev] of this.prevByKey.entries()) {
      if (key.startsWith(prefix)) {
        prev.active = false;
      }
    }
  }

  /**
   * Emits a continuous oriented quad from the wheel's previous sample to its current contact.
   * Respects `paused` — zero geometry or ring-buffer mutations when paused (`INV-SIM-01`).
   */
  public emitWheelSample(
    wheelKey: string,
    x: number,
    y: number,
    z: number,
    width: number,
    surface: VehicleSurface,
    roadWetness: number,
    skidIntensity: number,
    paused: boolean,
    fallbackHeading?: number,
  ): boolean {
    if (paused) return false;
    if (skidIntensity < 0.15) {
      this.breakWheel(wheelKey);
      return false;
    }

    const style = resolveSkidSurfaceStyle(surface, roadWetness, skidIntensity);
    _tmpColor.setHex(style.colorHex);
    const hwWidth = width * style.widthScale;
    const prev = this.prevByKey.get(wheelKey);

    if (!prev || !prev.active) {
      const rx = fallbackHeading !== undefined ? -Math.sin(fallbackHeading) : 1;
      const rz = fallbackHeading !== undefined ? Math.cos(fallbackHeading) : 0;
      const node: PrevWheelNode = {
        x,
        y,
        z,
        rx,
        rz,
        width: hwWidth,
        r: _tmpColor.r,
        g: _tmpColor.g,
        b: _tmpColor.b,
        alpha: style.baseOpacity,
        active: true,
      };
      this.prevByKey.set(wheelKey, node);
      return false;
    }

    const dx = x - prev.x;
    const dz = z - prev.z;
    const dist = Math.hypot(dx, dz);

    // Teleport guard breaks ribbon cleanly instead of stretching across the city
    if (dist > MAX_SKID_JUMP_DIST_M) {
      prev.x = x;
      prev.y = y;
      prev.z = z;
      prev.width = hwWidth;
      prev.r = _tmpColor.r;
      prev.g = _tmpColor.g;
      prev.b = _tmpColor.b;
      prev.alpha = style.baseOpacity;
      prev.active = true;
      return false;
    }

    if (dist < MIN_STEP_DIST_M) {
      return false;
    }

    const nx = -dz / dist;
    const nz = dx / dist;

    // Write quad connecting previous left/right edge to current left/right edge seamlessly
    const segIdx = this.cursor;
    this.cursor = (this.cursor + 1) % this.maxSegments;
    this.totalEmitted += 1;

    const vb = segIdx * 4;
    const pHalf = prev.width * 0.5;
    const cHalf = hwWidth * 0.5;

    const p0x = prev.x - prev.rx * pHalf;
    const p0z = prev.z - prev.rz * pHalf;
    const p1x = prev.x + prev.rx * pHalf;
    const p1z = prev.z + prev.rz * pHalf;
    const c0x = x - nx * cHalf;
    const c0z = z - nz * cHalf;
    const c1x = x + nx * cHalf;
    const c1z = z + nz * cHalf;

    const pos = this.positions;
    const p3 = vb * 3;
    pos[p3] = p0x;
    pos[p3 + 1] = prev.y;
    pos[p3 + 2] = p0z;
    pos[p3 + 3] = p1x;
    pos[p3 + 4] = prev.y;
    pos[p3 + 5] = p1z;
    pos[p3 + 6] = c0x;
    pos[p3 + 7] = y;
    pos[p3 + 8] = c0z;
    pos[p3 + 9] = c1x;
    pos[p3 + 10] = y;
    pos[p3 + 11] = c1z;

    const col = this.colors;
    const c4 = vb * 4;
    col[c4] = prev.r;
    col[c4 + 1] = prev.g;
    col[c4 + 2] = prev.b;
    col[c4 + 3] = prev.alpha;
    col[c4 + 4] = prev.r;
    col[c4 + 5] = prev.g;
    col[c4 + 6] = prev.b;
    col[c4 + 7] = prev.alpha;
    col[c4 + 8] = _tmpColor.r;
    col[c4 + 9] = _tmpColor.g;
    col[c4 + 10] = _tmpColor.b;
    col[c4 + 11] = style.baseOpacity;
    col[c4 + 12] = _tmpColor.r;
    col[c4 + 13] = _tmpColor.g;
    col[c4 + 14] = _tmpColor.b;
    col[c4 + 15] = style.baseOpacity;

    const meta = this.segMeta[segIdx]!;
    meta.active = true;
    meta.age = 0;
    meta.maxAge = SEGMENT_MAX_AGE_S;
    meta.baseAlpha0 = prev.alpha;
    meta.baseAlpha1 = style.baseOpacity;

    prev.x = x;
    prev.y = y;
    prev.z = z;
    prev.rx = nx;
    prev.rz = nz;
    prev.width = hwWidth;
    prev.r = _tmpColor.r;
    prev.g = _tmpColor.g;
    prev.b = _tmpColor.b;
    prev.alpha = style.baseOpacity;
    prev.active = true;

    this.posAttr.needsUpdate = true;
    this.colorAttr.needsUpdate = true;
    return true;
  }

  /** Ages active segments and smoothly fades alpha. Strictly frozen when `paused === true`. */
  public update(dt: number, paused: boolean): void {
    if (paused || dt <= 0) return;
    this.fadeAccumulator += dt;
    // Throttle vertex alpha fade refresh to ~10Hz so steady-state CPU cost stays tiny
    if (this.fadeAccumulator < 0.1) return;
    const step = this.fadeAccumulator;
    this.fadeAccumulator = 0;

    let dirty = false;
    const col = this.colors;
    for (let s = 0; s < this.maxSegments; s += 1) {
      const meta = this.segMeta[s]!;
      if (!meta.active) continue;
      meta.age += step;
      const vb = s * 4;
      const c4 = vb * 4;
      if (meta.age >= meta.maxAge) {
        meta.active = false;
        col[c4 + 3] = 0;
        col[c4 + 7] = 0;
        col[c4 + 11] = 0;
        col[c4 + 15] = 0;
        const p3 = vb * 3;
        this.positions[p3 + 1] = -100;
        this.positions[p3 + 4] = -100;
        this.positions[p3 + 7] = -100;
        this.positions[p3 + 10] = -100;
        this.posAttr.needsUpdate = true;
        dirty = true;
        continue;
      }
      const frac = meta.age / meta.maxAge;
      let fade = 1;
      if (frac > 0.7) {
        const tail = Math.min(1, (frac - 0.7) / 0.3);
        fade = (1 - tail) * (1 - tail) * (1 - tail);
      }
      const a0 = meta.baseAlpha0 * fade;
      const a1 = meta.baseAlpha1 * fade;
      col[c4 + 3] = a0;
      col[c4 + 7] = a0;
      col[c4 + 11] = a1;
      col[c4 + 15] = a1;
      dirty = true;
    }
    if (dirty) {
      this.colorAttr.needsUpdate = true;
    }
  }

  public clear(): void {
    this.prevByKey.clear();
    this.cursor = 0;
    this.fadeAccumulator = 0;
    for (let s = 0; s < this.maxSegments; s += 1) {
      const meta = this.segMeta[s]!;
      meta.active = false;
      meta.age = 0;
      meta.baseAlpha0 = 0;
      meta.baseAlpha1 = 0;
      const vb = s * 4;
      const p3 = vb * 3;
      this.positions[p3 + 1] = -100;
      this.positions[p3 + 4] = -100;
      this.positions[p3 + 7] = -100;
      this.positions[p3 + 10] = -100;
      const c4 = vb * 4;
      this.colors[c4 + 3] = 0;
      this.colors[c4 + 7] = 0;
      this.colors[c4 + 11] = 0;
      this.colors[c4 + 15] = 0;
    }
    this.posAttr.needsUpdate = true;
    this.colorAttr.needsUpdate = true;
  }

  public dispose(scene?: THREE.Scene | null): void {
    if (scene) scene.remove(this.mesh);
    this.geometry.dispose();
    this.material.dispose();
    this.texture.dispose();
  }
}
