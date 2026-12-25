import * as THREE from 'three';
import type {
  BodyBuild,
  FacialHairStyle,
  FoodItemId,
  GlassesStyle,
  HairStyle,
} from '@precious/core';
import {
  BUILD_HEAD_SCALE,
  BUILD_WIDTH_SCALE,
  CharacterLod,
  RIG_DIMS,
  SHOULDER_OFFSET_Z,
  WeaponGeometryParts,
  buildBareWristGeometry,
  buildBeltGeometry,
  buildDriverTorsoGeometry,
  buildEyeballGeometry,
  buildEyebrowsGeometry,
  buildEyelidGeometry,
  buildFacialHairGeometry,
  buildFirstPersonForearmParts,
  buildForearmGeometry,
  buildGlassesGeometries,
  buildHairGeometry,
  buildHandGeometry,
  buildJacketTorsoGeometry,
  buildLipsGeometry,
  buildNeckGeometry,
  buildPelvisGeometry,
  buildSculptedHeadGeometry,
  buildShirtCuffPeekGeometry,
  buildShirtTorsoGeometry,
  buildShoeGeometries,
  buildShortSleeveUpperArmParts,
  buildThighGeometry,
  buildTorsoAccentGeometry,
  buildUmbrellaGeometries,
  buildUpperArmGeometry,
  buildWeaponGeometryParts,
  buildShinGeometry,
  getEyePositions,
  mergeNormalizedGeometries,
} from './characterGeometry';
import { CharacterTextures, createCharacterTextures } from './characterTextures';

export type WeaponItemId = Exclude<
  FoodItemId,
  'banana' | 'apple' | 'cereal_bar' | 'chips' | 'sandwich'
>;

export function isWeaponItemId(id: FoodItemId | null | undefined): id is WeaponItemId {
  return (
    id === 'pocket_knife' ||
    id === 'kitchen_knife' ||
    id === 'iron_pipe' ||
    id === 'baseball_bat'
  );
}

function tagSharedGeo<T extends THREE.BufferGeometry>(geo: T): T {
  geo.userData.shared = true;
  return geo;
}

function tagSharedMat<T extends THREE.Material>(mat: T): T {
  mat.userData.shared = true;
  return mat;
}

function quantizeHex(hex: number, step = 8): number {
  const safe = Math.max(0, Math.min(0xffffff, Math.floor(hex)));
  const r = Math.min(255, Math.round(((safe >> 16) & 0xff) / step) * step);
  const g = Math.min(255, Math.round(((safe >> 8) & 0xff) / step) * step);
  const b = Math.min(255, Math.round((safe & 0xff) / step) * step);
  return (r << 16) | (g << 8) | b;
}

function darkenHex(hex: number, mul: number): number {
  const r = Math.max(0, Math.min(255, Math.round(((hex >> 16) & 0xff) * mul)));
  const g = Math.max(0, Math.min(255, Math.round(((hex >> 8) & 0xff) * mul)));
  const b = Math.max(0, Math.min(255, Math.round((hex & 0xff) * mul)));
  return (r << 16) | (g << 8) | b;
}

function lerpHex(hexA: number, hexB: number, t: number): number {
  const k = Math.max(0, Math.min(1, t));
  const r1 = (hexA >> 16) & 0xff;
  const g1 = (hexA >> 8) & 0xff;
  const b1 = hexA & 0xff;
  const r2 = (hexB >> 16) & 0xff;
  const g2 = (hexB >> 8) & 0xff;
  const b2 = hexB & 0xff;
  const r = Math.round(r1 + (r2 - r1) * k);
  const g = Math.round(g1 + (g2 - g1) * k);
  const b = Math.round(b1 + (b2 - b1) * k);
  return (r << 16) | (g << 8) | b;
}

/**
 * Ensures dark clothing swatches never crush to pure black at night (luminance >= 0.14 sRGB).
 */
export function clampMinSrgbLuminance(hex: number, minLum = 0.14): number {
  const safe = Math.max(0, Math.min(0xffffff, Math.floor(hex)));
  const r = ((safe >> 16) & 0xff) / 255;
  const g = ((safe >> 8) & 0xff) / 255;
  const b = (safe & 0xff) / 255;
  const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  if (lum >= minLum) return safe;
  if (lum <= 0.001) {
    const v = Math.round(minLum * 255);
    return (v << 16) | (v << 8) | v;
  }
  const scale = minLum / lum;
  const nr = Math.min(255, Math.round(r * scale * 255));
  const ng = Math.min(255, Math.round(g * scale * 255));
  const nb = Math.min(255, Math.round(b * scale * 255));
  return (nr << 16) | (ng << 8) | nb;
}

/**
 * Shared geometry, texture, and PBR material pool for all 3D characters, NPCs,
 * vehicle drivers, umbrellas, weapons, and 1P hands.
 *
 * Every cached geometry & material carries `userData.shared = true` so
 * `disposeGroup()` never disposes shared assets prematurely on rig eviction.
 */
export class CharacterAssetLibrary3D {
  public readonly textures: CharacterTextures;

  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly materials: THREE.Material[] = [];
  private readonly geoCache = new Map<string, THREE.BufferGeometry>();
  private readonly matCache = new Map<string, THREE.MeshStandardMaterial>();
  private readonly umbrellaCanopyMats: THREE.MeshStandardMaterial[] = [];
  private readonly nightFillMats: THREE.MeshStandardMaterial[] = [];

  private readonly pairCache = new Map<string, Record<string, THREE.BufferGeometry>>();
  private readonly weaponCache = new Map<WeaponItemId, WeaponGeometryParts>();
  private umbrellaWet = false;
  private nightFillFactor = 0;
  private disposed = false;

  // Shared static materials
  public readonly eyeMat: THREE.MeshStandardMaterial;
  public readonly beltLeatherMat: THREE.MeshStandardMaterial;
  public readonly buckleMetalMat: THREE.MeshStandardMaterial;
  public readonly shoeSoleMat: THREE.MeshStandardMaterial;
  public readonly umbrellaMetalMat: THREE.MeshStandardMaterial;
  public readonly umbrellaHandleMat: THREE.MeshStandardMaterial;
  public readonly glassesFrameMat: THREE.MeshStandardMaterial;
  public readonly glassesLensMat: THREE.MeshStandardMaterial;
  public readonly weaponWoodMat: THREE.MeshStandardMaterial;
  public readonly weaponSteelMat: THREE.MeshStandardMaterial;
  public readonly weaponGripMat: THREE.MeshStandardMaterial;
  public readonly watchCaseMat: THREE.MeshStandardMaterial;
  public readonly watchDialMat: THREE.MeshStandardMaterial;
  public readonly watchStrapMat: THREE.MeshStandardMaterial;
  public readonly shadowDiscMat: THREE.MeshBasicMaterial;
  public readonly lod2BodyMat: THREE.MeshStandardMaterial;

  constructor() {
    this.textures = createCharacterTextures();

    const stdMat = (params: THREE.MeshStandardMaterialParameters, maps?: {
      map?: THREE.Texture | null;
      bumpMap?: THREE.Texture | null;
      roughnessMap?: THREE.Texture | null;
      alphaMap?: THREE.Texture | null;
    }) => {
      const m = new THREE.MeshStandardMaterial(params);
      if (maps?.map) m.map = maps.map;
      if (maps?.bumpMap) m.bumpMap = maps.bumpMap;
      if (maps?.roughnessMap) m.roughnessMap = maps.roughnessMap;
      if (maps?.alphaMap) m.alphaMap = maps.alphaMap;
      return this.trackMat(m);
    };

    this.eyeMat = stdMat(
      { color: 0xffffff, roughness: 0.14, metalness: 0.04 },
      { map: this.textures.eyeTex },
    );
    this.beltLeatherMat = stdMat(
      { color: 0x261a14, bumpScale: 0.008, roughness: 0.52, metalness: 0.06 },
      { bumpMap: this.textures.leatherBump, roughnessMap: this.textures.leatherRough },
    );
    this.buckleMetalMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0xd4d4d8, roughness: 0.28, metalness: 0.85 }),
    );
    this.shoeSoleMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0xdcdad5, roughness: 0.86, metalness: 0.02 }),
    );
    this.umbrellaMetalMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0x2d333d, roughness: 0.34, metalness: 0.82 }),
    );
    this.umbrellaHandleMat = stdMat(
      { color: 0x5c3620, bumpScale: 0.006, roughness: 0.48, metalness: 0.04 },
      { bumpMap: this.textures.leatherBump },
    );
    this.glassesFrameMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0x1c1c20, roughness: 0.24, metalness: 0.82 }),
    );
    this.glassesLensMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xdbeafe,
        roughness: 0.06,
        metalness: 0.15,
        transparent: true,
        opacity: 0.22,
        depthWrite: false,
        side: THREE.DoubleSide,
      }),
    );
    this.weaponWoodMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0xa97643, roughness: 0.62, metalness: 0.04 }),
    );
    this.weaponSteelMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0xcbd5e1, roughness: 0.24, metalness: 0.88 }),
    );
    this.weaponGripMat = stdMat(
      { color: 0x202226, bumpScale: 0.008, roughness: 0.72, metalness: 0.05 },
      { bumpMap: this.textures.leatherBump },
    );
    this.watchCaseMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0xd1d5db, roughness: 0.2, metalness: 0.9 }),
    );
    this.watchDialMat = stdMat(
      { color: 0xffffff, roughness: 0.16, metalness: 0.1 },
      { map: this.textures.watchDialTex },
    );
    this.watchStrapMat = stdMat(
      { color: 0x2b1d15, bumpScale: 0.008, roughness: 0.56, metalness: 0.04 },
      { bumpMap: this.textures.leatherBump },
    );
    const shadowParams: THREE.MeshBasicMaterialParameters = {
      color: this.textures.contactShadowTex ? 0xffffff : 0x0b101b,
      transparent: true,
      opacity: this.textures.contactShadowTex ? 0.72 : 0.34,
      depthWrite: false,
    };
    if (this.textures.contactShadowTex) {
      shadowParams.map = this.textures.contactShadowTex;
    }
    this.shadowDiscMat = tagSharedMat(new THREE.MeshBasicMaterial(shadowParams));
    this.materials.push(this.shadowDiscMat);
    this.lod2BodyMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xffffff,
        vertexColors: true,
        emissive: 0x263244,
        emissiveIntensity: 0,
        roughness: 0.84,
        metalness: 0.02,
      }),
    );
    this.nightFillMats.push(this.lod2BodyMat);
  }

  private trackGeo<T extends THREE.BufferGeometry>(geo: T): T {
    tagSharedGeo(geo);
    this.geometries.push(geo);
    return geo;
  }

  private trackMat<T extends THREE.MeshStandardMaterial>(mat: T): T {
    tagSharedMat(mat);
    this.materials.push(mat);
    return mat;
  }

  private getOrBuildGeo(key: string, buildFn: () => THREE.BufferGeometry): THREE.BufferGeometry {
    const hit = this.geoCache.get(key);
    if (hit) return hit;
    const g = this.trackGeo(buildFn());
    this.geoCache.set(key, g);
    return g;
  }

  // --- Shared PBR Material Accessors ---

  public getSkinMat(hex: number): THREE.MeshStandardMaterial {
    const exact = Math.max(0, Math.min(0xffffff, Math.floor(hex)));
    const key = `skin:${exact}`;
    const hit = this.matCache.get(key);
    if (hit) return hit;
    const m = new THREE.MeshStandardMaterial({
      color: exact,
      bumpScale: 0.005,
      roughness: 0.8,
      metalness: 0.0,
      envMapIntensity: 0.32,
    });
    if (this.textures.skinColorMul) m.map = this.textures.skinColorMul;
    if (this.textures.skinBump) m.bumpMap = this.textures.skinBump;
    if (this.textures.skinRough) m.roughnessMap = this.textures.skinRough;
    this.trackMat(m);
    this.matCache.set(key, m);
    return m;
  }

  /**
   * Dedicated cranial skin material sharing the exact same shader program flags as `getSkinMat`
   * while adding subtle cheek blush, nose/forehead highlights, and under-chin shading via `faceColorMul`.
   */
  public getHeadSkinMat(hex: number): THREE.MeshStandardMaterial {
    if (!this.textures.faceColorMul) return this.getSkinMat(hex);
    const exact = Math.max(0, Math.min(0xffffff, Math.floor(hex)));
    const key = `headSkin:${exact}`;
    const hit = this.matCache.get(key);
    if (hit) return hit;
    const m = new THREE.MeshStandardMaterial({
      color: exact,
      bumpScale: 0.005,
      roughness: 0.8,
      metalness: 0.0,
      envMapIntensity: 0.32,
    });
    m.map = this.textures.faceColorMul;
    if (this.textures.skinBump) m.bumpMap = this.textures.skinBump;
    if (this.textures.skinRough) m.roughnessMap = this.textures.skinRough;
    this.trackMat(m);
    this.matCache.set(key, m);
    return m;
  }

  public getLipMat(skinHex: number): THREE.MeshStandardMaterial {
    const tint = quantizeHex(lerpHex(skinHex, 0x8f4242, 0.44), 4);
    const key = `lip:${tint}`;
    const hit = this.matCache.get(key);
    if (hit) return hit;
    const m = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: tint,
        roughness: 0.48,
        metalness: 0.03,
      }),
    );
    this.matCache.set(key, m);
    return m;
  }

  public getHairMat(hex: number, isBuzz = false): THREE.MeshStandardMaterial {
    const lifted = clampMinSrgbLuminance(hex, 0.15);
    const q = quantizeHex(lifted, 8);
    const key = `${isBuzz ? 'buzz' : 'hair'}:${q}`;
    const hit = this.matCache.get(key);
    if (hit) return hit;
    const m = new THREE.MeshStandardMaterial({
      color: q,
      bumpScale: 0.008,
      emissive: 0x263244,
      emissiveIntensity: this.nightFillFactor * 0.14,
      envMapIntensity: 1.0 + this.nightFillFactor * 0.18,
      transparent: isBuzz && Boolean(this.textures.buzzAlpha),
      opacity: isBuzz ? 0.88 : 1.0,
      roughness: 0.68,
      metalness: 0.05,
      side: isBuzz ? THREE.FrontSide : THREE.DoubleSide,
    });
    if (this.textures.hairColorMul) m.map = this.textures.hairColorMul;
    if (this.textures.hairBump) m.bumpMap = this.textures.hairBump;
    if (isBuzz && this.textures.buzzAlpha) m.alphaMap = this.textures.buzzAlpha;
    this.trackMat(m);
    this.nightFillMats.push(m);
    this.matCache.set(key, m);
    return m;
  }

  public getBrowMat(hairHex: number): THREE.MeshStandardMaterial {
    const q = quantizeHex(darkenHex(hairHex, 0.72), 8);
    const key = `brow:${q}`;
    const hit = this.matCache.get(key);
    if (hit) return hit;
    const m = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: q,
        roughness: 0.78,
        metalness: 0.02,
      }),
    );
    this.matCache.set(key, m);
    return m;
  }

  public getStubbleMat(hairHex: number): THREE.MeshStandardMaterial {
    const q = quantizeHex(darkenHex(hairHex, 0.8), 8);
    const key = `stubble:${q}`;
    const hit = this.matCache.get(key);
    if (hit) return hit;
    const m = new THREE.MeshStandardMaterial({
      color: q,
      transparent: true,
      opacity: 0.44,
      depthWrite: false,
      roughness: 0.88,
      metalness: 0.0,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    });
    if (this.textures.stubbleAlpha) m.alphaMap = this.textures.stubbleAlpha;
    this.trackMat(m);
    this.matCache.set(key, m);
    return m;
  }

  public getFabricMat(hex: number, kind: 'shirt' | 'jacket' | 'accent'): THREE.MeshStandardMaterial {
    const exact = clampMinSrgbLuminance(hex, 0.15);
    const key = `${kind}:${exact}`;
    const hit = this.matCache.get(key);
    if (hit) return hit;
    const m = new THREE.MeshStandardMaterial({
      color: exact,
      bumpScale: kind === 'jacket' ? 0.026 : 0.018,
      emissive: 0x263244,
      emissiveIntensity: this.nightFillFactor * 0.14,
      envMapIntensity: 1.0 + this.nightFillFactor * 0.18,
      roughness: kind === 'jacket' ? 0.78 : 0.86,
      metalness: kind === 'jacket' ? 0.04 : 0.01,
    });
    if (this.textures.fabricColorMul) m.map = this.textures.fabricColorMul;
    if (this.textures.fabricBump) m.bumpMap = this.textures.fabricBump;
    if (this.textures.fabricRough) m.roughnessMap = this.textures.fabricRough;
    this.trackMat(m);
    this.nightFillMats.push(m);
    this.matCache.set(key, m);
    return m;
  }

  public getPantsMat(hex: number): THREE.MeshStandardMaterial {
    const exact = clampMinSrgbLuminance(hex, 0.15);
    const key = `pants:${exact}`;
    const hit = this.matCache.get(key);
    if (hit) return hit;
    const m = new THREE.MeshStandardMaterial({
      color: exact,
      bumpScale: 0.018,
      emissive: 0x263244,
      emissiveIntensity: this.nightFillFactor * 0.14,
      envMapIntensity: 1.0 + this.nightFillFactor * 0.18,
      roughness: 0.88,
      metalness: 0.01,
    });
    if (this.textures.denimColorMul) m.map = this.textures.denimColorMul;
    if (this.textures.denimBump) m.bumpMap = this.textures.denimBump;
    if (this.textures.denimRough) m.roughnessMap = this.textures.denimRough;
    this.trackMat(m);
    this.nightFillMats.push(m);
    this.matCache.set(key, m);
    return m;
  }

  public getShoeMat(hex: number): THREE.MeshStandardMaterial {
    const exact = Math.max(0, Math.min(0xffffff, Math.floor(hex)));
    const key = `shoe:${exact}`;
    const hit = this.matCache.get(key);
    if (hit) return hit;
    const m = new THREE.MeshStandardMaterial({
      color: exact,
      bumpScale: 0.008,
      roughness: 0.56,
      metalness: 0.08,
    });
    if (this.textures.leatherBump) m.bumpMap = this.textures.leatherBump;
    if (this.textures.leatherRough) m.roughnessMap = this.textures.leatherRough;
    this.trackMat(m);
    this.matCache.set(key, m);
    return m;
  }

  public getUmbrellaCanopyMat(hex: number): THREE.MeshStandardMaterial {
    const exact = Math.max(0, Math.min(0xffffff, Math.floor(hex)));
    const key = `umbCanopy:${exact}`;
    const hit = this.matCache.get(key);
    if (hit) return hit;
    const m = new THREE.MeshStandardMaterial({
      color: exact,
      roughness: this.umbrellaWet ? 0.22 : 0.55,
      metalness: this.umbrellaWet ? 0.16 : 0.04,
      side: THREE.DoubleSide,
    });
    if (this.textures.umbrellaCanopyTex) m.map = this.textures.umbrellaCanopyTex;
    this.trackMat(m);
    this.umbrellaCanopyMats.push(m);
    this.matCache.set(key, m);
    return m;
  }

  public getWeaponMat(kind: 'wood' | 'steel' | 'grip'): THREE.MeshStandardMaterial {
    if (kind === 'wood') return this.weaponWoodMat;
    if (kind === 'steel') return this.weaponSteelMat;
    return this.weaponGripMat;
  }

  /**
   * Toggles rain wetness sheen on all shared umbrella canopy materials (zero allocations).
   */
  public setUmbrellaWetness(isWet: boolean): void {
    if (this.umbrellaWet === isWet) return;
    this.umbrellaWet = isWet;
    for (const m of this.umbrellaCanopyMats) {
      m.roughness = isWet ? 0.22 : 0.55;
      m.metalness = isWet ? 0.16 : 0.04;
    }
  }

  /**
   * Adjusts subtle cool sky-horizon emissive & envMap lift on pooled hair/fabric/pants/LOD2 materials
   * at dusk, night, or storm with zero extra shader variants or allocations.
   */
  public setNightFill(factor: number): void {
    const clamped = Math.max(0, Math.min(1, Number.isFinite(factor) ? factor : 0));
    if (Math.abs(clamped - this.nightFillFactor) <= 0.005) return;
    this.nightFillFactor = clamped;
    const emissiveIntensity = clamped * 0.14;
    const envLift = 1.0 + clamped * 0.18;
    for (let i = 0; i < this.nightFillMats.length; i += 1) {
      const m = this.nightFillMats[i]!;
      m.emissiveIntensity = emissiveIntensity;
      m.envMapIntensity = envLift;
    }
  }

  // --- Shared Prototype Geometry Accessors ---

  public getHeadGeo(build: BodyBuild, lod: CharacterLod): THREE.BufferGeometry {
    return this.getOrBuildGeo(`head:${build}:${lod}`, () => buildSculptedHeadGeometry(build, lod));
  }

  public getEyeballGeo(lod: CharacterLod): THREE.BufferGeometry {
    return this.getOrBuildGeo(`eyeball:${lod}`, () => buildEyeballGeometry(lod));
  }

  public getEyesPairGeo(build: BodyBuild, lod: CharacterLod): THREE.BufferGeometry {
    return this.getOrBuildGeo(`eyepair:${build}:${lod}`, () => {
      const eyePos = getEyePositions(build);
      const base = this.getEyeballGeo(lod);
      const left = base.clone();
      left.translate(eyePos.left.x, eyePos.left.y, eyePos.left.z);
      const right = base.clone();
      right.translate(eyePos.right.x, eyePos.right.y, eyePos.right.z);
      return mergeNormalizedGeometries([left, right]);
    });
  }

  public getEyelidGeo(): THREE.BufferGeometry {
    return this.getOrBuildGeo('eyelid', () => buildEyelidGeometry());
  }

  public getEyebrowsGeo(build: BodyBuild): THREE.BufferGeometry {
    return this.getOrBuildGeo(`brows:${build}`, () => buildEyebrowsGeometry(build));
  }

  public getLipsGeo(build: BodyBuild): THREE.BufferGeometry {
    return this.getOrBuildGeo(`lips:${build}`, () => buildLipsGeometry(build));
  }

  public getHairGeo(
    style: HairStyle,
    build: BodyBuild,
    lod: CharacterLod,
  ): THREE.BufferGeometry | null {
    if (style === 'bald') return null;
    const key = `hair:${style}:${build}:${lod}`;
    const hit = this.geoCache.get(key);
    if (hit) return hit;
    const built = buildHairGeometry(style, build, lod);
    if (!built) return null;
    this.trackGeo(built);
    this.geoCache.set(key, built);
    return built;
  }

  public getFacialHairGeo(
    style: FacialHairStyle,
    build: BodyBuild,
    lod: CharacterLod,
  ): THREE.BufferGeometry | null {
    if (style === 'none') return null;
    const key = `fhair:${style}:${build}:${lod}`;
    const hit = this.geoCache.get(key);
    if (hit) return hit;
    const built = buildFacialHairGeometry(style, build, lod);
    if (!built) return null;
    this.trackGeo(built);
    this.geoCache.set(key, built);
    return built;
  }

  public getGlassesGeos(
    style: GlassesStyle,
    build: BodyBuild,
  ): { frame: THREE.BufferGeometry; lenses: THREE.BufferGeometry } | null {
    if (style === 'none') return null;
    const key = `glasses:${style}:${build}`;
    const hit = this.pairCache.get(key);
    if (hit) return { frame: hit.frame!, lenses: hit.lenses! };
    const built = buildGlassesGeometries(style, build);
    if (!built) return null;
    this.trackGeo(built.frame);
    this.trackGeo(built.lenses);
    this.pairCache.set(key, { frame: built.frame, lenses: built.lenses });
    return built;
  }

  public getShirtTorsoGeo(build: BodyBuild, lod: CharacterLod): THREE.BufferGeometry {
    return this.getOrBuildGeo(`shirtTorso:${build}:${lod}`, () =>
      buildShirtTorsoGeometry(build, lod),
    );
  }

  public getJacketTorsoGeo(build: BodyBuild, lod: CharacterLod): THREE.BufferGeometry {
    return this.getOrBuildGeo(`jacketTorso:${build}:${lod}`, () =>
      buildJacketTorsoGeometry(build, lod),
    );
  }

  public getTorsoAccentGeo(build: BodyBuild, hasJacket: boolean): THREE.BufferGeometry {
    return this.getOrBuildGeo(`torsoAccent:${build}:${hasJacket ? 'j' : 's'}`, () =>
      buildTorsoAccentGeometry(build, hasJacket),
    );
  }

  public getPelvisGeo(build: BodyBuild, lod: CharacterLod): THREE.BufferGeometry {
    return this.getOrBuildGeo(`pelvis:${build}:${lod}`, () => buildPelvisGeometry(build, lod));
  }

  public getBeltGeos(build: BodyBuild): {
    strap: THREE.BufferGeometry;
    buckle: THREE.BufferGeometry;
  } {
    const key = `belt:${build}`;
    const hit = this.pairCache.get(key);
    if (hit) return { strap: hit.strap!, buckle: hit.buckle! };
    const built = buildBeltGeometry(build);
    this.trackGeo(built.strap);
    this.trackGeo(built.buckle);
    this.pairCache.set(key, { strap: built.strap, buckle: built.buckle });
    return built;
  }

  public getNeckGeo(build: BodyBuild, lod: CharacterLod): THREE.BufferGeometry {
    return this.getOrBuildGeo(`neck:${build}:${lod}`, () => buildNeckGeometry(build, lod));
  }

  public getUpperArmLongGeo(build: BodyBuild, lod: CharacterLod): THREE.BufferGeometry {
    return this.getOrBuildGeo(`upperArmLong:${build}:${lod}`, () =>
      buildUpperArmGeometry(build, lod),
    );
  }

  public getUpperArmShortGeos(
    build: BodyBuild,
    lod: CharacterLod,
  ): { sleeve: THREE.BufferGeometry; skin: THREE.BufferGeometry } {
    const key = `upperArmShort:${build}:${lod}`;
    const hit = this.pairCache.get(key);
    if (hit) return { sleeve: hit.sleeve!, skin: hit.skin! };
    const built = buildShortSleeveUpperArmParts(build, lod);
    this.trackGeo(built.sleeve);
    this.trackGeo(built.skin);
    this.pairCache.set(key, { sleeve: built.sleeve, skin: built.skin });
    return built;
  }

  public getForearmGeo(
    build: BodyBuild,
    lod: CharacterLod,
    sleeved: boolean,
  ): THREE.BufferGeometry {
    return this.getOrBuildGeo(`forearm:${build}:${lod}:${sleeved ? 's' : 'b'}`, () =>
      buildForearmGeometry(build, lod, sleeved),
    );
  }

  public getBareWristGeo(build: BodyBuild): THREE.BufferGeometry {
    return this.getOrBuildGeo(`wrist:${build}`, () => buildBareWristGeometry(build));
  }

  public getShirtCuffPeekGeo(build: BodyBuild): THREE.BufferGeometry {
    return this.getOrBuildGeo(`cuffPeek:${build}`, () => buildShirtCuffPeekGeometry(build));
  }

  public getHandGeo(side: -1 | 1, lod: CharacterLod): THREE.BufferGeometry {
    return this.getOrBuildGeo(`hand:${side}:${lod}`, () => buildHandGeometry(side, lod));
  }

  public getThighGeo(build: BodyBuild, lod: CharacterLod): THREE.BufferGeometry {
    return this.getOrBuildGeo(`thigh:${build}:${lod}`, () => buildThighGeometry(build, lod));
  }

  public getShinGeo(build: BodyBuild, lod: CharacterLod): THREE.BufferGeometry {
    return this.getOrBuildGeo(`shin:${build}:${lod}`, () => buildShinGeometry(build, lod));
  }

  public getShoeGeos(lod: CharacterLod): {
    upper: THREE.BufferGeometry;
    sole: THREE.BufferGeometry;
  } {
    const key = `shoe:${lod}`;
    const hit = this.pairCache.get(key);
    if (hit) return { upper: hit.upper!, sole: hit.sole! };
    const built = buildShoeGeometries(lod);
    this.trackGeo(built.upper);
    this.trackGeo(built.sole);
    this.pairCache.set(key, { upper: built.upper, sole: built.sole });
    return built;
  }

  public getUmbrellaGeos(): {
    canopy: THREE.BufferGeometry;
    metal: THREE.BufferGeometry;
    handle: THREE.BufferGeometry;
  } {
    const key = 'umbrella';
    const hit = this.pairCache.get(key);
    if (hit) return { canopy: hit.canopy!, metal: hit.metal!, handle: hit.handle! };
    const built = buildUmbrellaGeometries();
    this.trackGeo(built.canopy);
    this.trackGeo(built.metal);
    this.trackGeo(built.handle);
    this.pairCache.set(key, {
      canopy: built.canopy,
      metal: built.metal,
      handle: built.handle,
    });
    return built;
  }

  public getWeaponParts(weaponId: WeaponItemId): WeaponGeometryParts {
    const hit = this.weaponCache.get(weaponId);
    if (hit) return hit;
    const built = buildWeaponGeometryParts(weaponId);
    this.trackGeo(built.primary);
    if (built.secondary) this.trackGeo(built.secondary);
    this.weaponCache.set(weaponId, built);
    return built;
  }

  public getShadowDiscGeo(): THREE.BufferGeometry {
    return this.getOrBuildGeo('shadowDisc', () => {
      const g = new THREE.PlaneGeometry(0.96, 0.96);
      g.rotateX(-Math.PI / 2);
      return g;
    });
  }

  public getFpForearmParts(side: -1 | 1): {
    sleeve: THREE.BufferGeometry;
    shirtCuff: THREE.BufferGeometry;
    skin: THREE.BufferGeometry;
  } {
    const key = `fpForearm:${side}`;
    const hit = this.pairCache.get(key);
    if (hit) {
      return { sleeve: hit.sleeve!, shirtCuff: hit.shirtCuff!, skin: hit.skin! };
    }
    const built = buildFirstPersonForearmParts(side);
    this.trackGeo(built.sleeve);
    this.trackGeo(built.shirtCuff);
    this.trackGeo(built.skin);
    this.pairCache.set(key, {
      sleeve: built.sleeve,
      shirtCuff: built.shirtCuff,
      skin: built.skin,
    });
    return built;
  }

  public getWatchGeos(): {
    caseGeo: THREE.BufferGeometry;
    dialGeo: THREE.BufferGeometry;
    strapGeo: THREE.BufferGeometry;
  } {
    const key = 'watch';
    const hit = this.pairCache.get(key);
    if (hit) return { caseGeo: hit.caseGeo!, dialGeo: hit.dialGeo!, strapGeo: hit.strapGeo! };
    const strapGeo = new THREE.TorusGeometry(0.0335, 0.0065, 6, 16);
    strapGeo.scale(1.06, 0.80, 1.0);
    const caseGeo = new THREE.CylinderGeometry(0.022, 0.022, 0.011, 16);
    const dialGeo = new THREE.CircleGeometry(0.0185, 16);
    dialGeo.rotateX(-Math.PI / 2);
    dialGeo.translate(0, 0.0062, 0);
    this.trackGeo(strapGeo);
    this.trackGeo(caseGeo);
    this.trackGeo(dialGeo);
    this.pairCache.set(key, { caseGeo, dialGeo, strapGeo });
    return { caseGeo, dialGeo, strapGeo };
  }

  public getDriverTorsoGeo(build: BodyBuild): THREE.BufferGeometry {
    return this.getOrBuildGeo(`driverTorso:${build}`, () => buildDriverTorsoGeometry(build));
  }

  public getLod2SkinGeo(build: BodyBuild): THREE.BufferGeometry {
    return this.getOrBuildGeo(`lod2Skin:${build}`, () => {
      const [sx, sy, sz] = BUILD_HEAD_SCALE[build];
      const shZ = SHOULDER_OFFSET_Z[build];
      const head = new THREE.SphereGeometry(0.115, 8, 6);
      head.scale(0.92 * sx, 1.05 * sy, 0.78 * sz);
      head.translate(0.008, RIG_DIMS.pelvisY + RIG_DIMS.torsoOffsetY + RIG_DIMS.headOffsetY, 0);
      const neck = new THREE.CylinderGeometry(0.052, 0.06, 0.14, 6);
      neck.translate(0, RIG_DIMS.pelvisY + RIG_DIMS.torsoOffsetY + 0.5, 0);
      const handL = new THREE.SphereGeometry(0.044, 5, 4);
      handL.translate(0, RIG_DIMS.pelvisY + RIG_DIMS.torsoOffsetY + RIG_DIMS.shoulderOffsetY - RIG_DIMS.upperArmLen - RIG_DIMS.forearmLen - 0.02, -shZ - 0.015);
      const handR = new THREE.SphereGeometry(0.044, 5, 4);
      handR.translate(0, RIG_DIMS.pelvisY + RIG_DIMS.torsoOffsetY + RIG_DIMS.shoulderOffsetY - RIG_DIMS.upperArmLen - RIG_DIMS.forearmLen - 0.02, shZ + 0.015);
      return mergeNormalizedGeometries([head, neck, handL, handR]);
    });
  }

  public getLod2ClothingGeo(build: BodyBuild, hasJacket: boolean): THREE.BufferGeometry {
    return this.getOrBuildGeo(`lod2Cloth:${build}:${hasJacket ? 'j' : 's'}`, () => {
      const ws = BUILD_WIDTH_SCALE[build];
      const shZ = SHOULDER_OFFSET_Z[build];
      const hipZ = RIG_DIMS.hipOffsetZBase * (hasJacket ? 1.02 : 1.0);
      const tagPart = (geo: THREE.BufferGeometry, slot: number): THREE.BufferGeometry => {
        const g = geo.index ? geo.toNonIndexed() : geo.clone();
        if (!g.getAttribute('normal')) g.computeVertexNormals();
        const cnt = g.getAttribute('position').count;
        if (!g.getAttribute('uv')) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(cnt * 2), 2));
        const slotArr = new Float32Array(cnt);
        slotArr.fill(slot);
        g.setAttribute('lodSlot', new THREE.BufferAttribute(slotArr, 1));
        geo.dispose();
        return g;
      };
      // slot 0 = upper garment (jacket or shirt), 1 = pants, 2 = shoes
      const torso = new THREE.CylinderGeometry(0.165 * ws, 0.135 * ws, 0.48, 8);
      torso.scale(0.68, 1, 1.06);
      torso.translate(0, RIG_DIMS.pelvisY + RIG_DIMS.torsoOffsetY + 0.22, 0);
      const armL = new THREE.CylinderGeometry(0.052, 0.04, 0.51, 6);
      armL.translate(0, RIG_DIMS.pelvisY + RIG_DIMS.torsoOffsetY + RIG_DIMS.shoulderOffsetY - 0.26, -shZ - 0.01);
      const armR = new THREE.CylinderGeometry(0.052, 0.04, 0.51, 6);
      armR.translate(0, RIG_DIMS.pelvisY + RIG_DIMS.torsoOffsetY + RIG_DIMS.shoulderOffsetY - 0.26, shZ + 0.01);
      const pelvis = new THREE.CylinderGeometry(0.135 * ws, 0.125 * ws, 0.18, 7);
      pelvis.scale(0.7, 1, 1.04);
      pelvis.translate(0, RIG_DIMS.pelvisY - 0.02, 0);
      const legL = new THREE.CylinderGeometry(0.072, 0.048, 0.78, 6);
      legL.translate(0, 0.48, -hipZ);
      const legR = new THREE.CylinderGeometry(0.072, 0.048, 0.78, 6);
      legR.translate(0, 0.48, hipZ);
      const shoeL = new THREE.BoxGeometry(0.21, 0.09, 0.095);
      shoeL.translate(0.035, 0.045, -hipZ);
      const shoeR = new THREE.BoxGeometry(0.21, 0.09, 0.095);
      shoeR.translate(0.035, 0.045, hipZ);
      const parts = [
        tagPart(torso, 0),
        tagPart(armL, 0),
        tagPart(armR, 0),
        tagPart(pelvis, 1),
        tagPart(legL, 1),
        tagPart(legR, 1),
        tagPart(shoeL, 2),
        tagPart(shoeR, 2),
      ];
      let totalVerts = 0;
      for (const p of parts) totalVerts += p.getAttribute('position').count;
      const pos = new Float32Array(totalVerts * 3);
      const nrm = new Float32Array(totalVerts * 3);
      const uv = new Float32Array(totalVerts * 2);
      const col = new Float32Array(totalVerts * 3);
      const slots = new Float32Array(totalVerts);
      let off = 0;
      for (const p of parts) {
        const pa = p.getAttribute('position') as THREE.BufferAttribute;
        const na = p.getAttribute('normal') as THREE.BufferAttribute;
        const ua = p.getAttribute('uv') as THREE.BufferAttribute;
        const sa = p.getAttribute('lodSlot') as THREE.BufferAttribute;
        pos.set(pa.array as Float32Array, off * 3);
        nrm.set(na.array as Float32Array, off * 3);
        uv.set(ua.array as Float32Array, off * 2);
        slots.set(sa.array as Float32Array, off);
        off += pa.count;
        p.dispose();
      }
      const out = new THREE.BufferGeometry();
      out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      out.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
      out.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
      out.setAttribute('color', new THREE.BufferAttribute(col, 3));
      out.userData.lodSlots = slots;
      out.computeBoundingSphere();
      return out;
    });
  }

  public isDisposed(): boolean {
    return this.disposed;
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const g of this.geometries) g.dispose();
    for (const m of this.materials) m.dispose();
    this.geometries.length = 0;
    this.materials.length = 0;
    this.geoCache.clear();
    this.matCache.clear();
    this.pairCache.clear();
    this.weaponCache.clear();
    this.umbrellaCanopyMats.length = 0;
    this.textures.dispose();
  }
}

export function createCharacterAssetLibrary3D(): CharacterAssetLibrary3D {
  return new CharacterAssetLibrary3D();
}
