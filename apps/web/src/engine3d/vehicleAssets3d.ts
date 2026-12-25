import * as THREE from 'three';
import { makeWindshieldCrackTexture } from './worldTextures';
import { makeBrokenLensTexture, makeScuffScratchTexture } from './vehicleDamage3d';
import {
  MercosulCityPrefix,
  PLAYER_LICENSE_PLATE,
  cityIdToPlatePrefix,
  formatMercosulPlate,
  hashPlateKey,
  makeCargoRibTextures,
  makeLicensePlateTexture,
  makeTaxiCheckerTexture,
  makeTaxiSignTexture,
  makeTireTreadTextures,
} from './vehicleTextures3d';
import {
  ALL_VEHICLE_MODEL_IDS,
  LICENSE_PLATE_POOL,
  VEHICLE_SEAT_LAYOUT,
  VEHICLE_SPECS,
  type VehicleBodyStyle,
  type VehicleModelId,
  type VehicleSpec,
  computeThirdPersonDriverSightline,
} from './vehicleSpecs3d';
import {
  type VehiclePrototypeGeos,
  buildVehiclePrototype,
  tagShared,
} from './vehicleGeometryBuilders3d';
import type { VehicleLod1Geos } from './vehicleLodProxy3d';

export {
  ALL_VEHICLE_MODEL_IDS,
  LICENSE_PLATE_POOL,
  PLAYER_LICENSE_PLATE,
  VEHICLE_SEAT_LAYOUT,
  VEHICLE_SPECS,
  cityIdToPlatePrefix,
  computeThirdPersonDriverSightline,
  formatMercosulPlate,
};
export type {
  MercosulCityPrefix,
  VehicleBodyStyle,
  VehicleLod1Geos,
  VehicleModelId,
  VehiclePrototypeGeos,
  VehicleSpec,
};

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
  public readonly lod1GlassMat: THREE.MeshStandardMaterial;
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

  public readonly sharedReverseOffMat: THREE.MeshStandardMaterial;
  public readonly sharedScuffHiddenMat: THREE.MeshStandardMaterial;
  public readonly sharedCrackHiddenMat: THREE.MeshBasicMaterial;
  public readonly sharedHeadlightOffMat: THREE.MeshStandardMaterial;
  public readonly sharedHeadlightOnMat: THREE.MeshStandardMaterial;
  public readonly sharedTaillightOffMat: THREE.MeshStandardMaterial;
  public readonly sharedTaillightOnMat: THREE.MeshStandardMaterial;
  public readonly sharedTaillightBrakeMat: THREE.MeshStandardMaterial;
  public readonly sharedTurnSignalOffMat: THREE.MeshStandardMaterial;
  public readonly sharedTurnSignalOnMat: THREE.MeshStandardMaterial;
  private readonly rimMats = new Map<number, THREE.MeshStandardMaterial>();
  private readonly caliperMats = new Map<number, THREE.MeshStandardMaterial>();
  private readonly sharedBodyPaintMats = new Map<string, THREE.MeshPhysicalMaterial>();
  private readonly sharedBumperMats = new Map<string, THREE.MeshStandardMaterial>();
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
        color: 0x94a3b8,
        roughness: 0.56,
        metalness: 0.58,
        envMapIntensity: 0.42,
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
        clearcoat: 0.20,
        clearcoatRoughness: 0.52,
        envMapIntensity: 0.58,
        transparent: true,
        opacity: 0.36,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );

    // Opaque reflective satin glass for LOD1 proxies (clear readability on dark sedans/vans, below bloom threshold)
    this.lod1GlassMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x35536e,
        roughness: 0.18,
        metalness: 0.36,
        envMapIntensity: 0.72,
        transparent: false,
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

    this.sharedReverseOffMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xd1d5db,
        emissive: 0xffffff,
        emissiveIntensity: 0.0,
        roughness: 0.18,
      }),
    );

    this.scuffTex = makeScuffScratchTexture();
    if (this.scuffTex) {
      tagShared(this.scuffTex);
      this.sharedTexs.push(this.scuffTex);
    }

    this.sharedScuffHiddenMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: this.scuffTex ? 0xffffff : 0x181412,
        map: this.scuffTex ?? null,
        roughness: 0.62,
        metalness: 0.45,
        transparent: true,
        opacity: 0,
        alphaTest: 0.02,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -3,
        side: THREE.DoubleSide,
      }),
    );

    this.crackTex = typeof document !== 'undefined' ? makeWindshieldCrackTexture() : null;
    if (this.crackTex) {
      tagShared(this.crackTex);
      this.sharedTexs.push(this.crackTex);
    }

    this.sharedCrackHiddenMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: 0xcbd5e1,
        map: this.crackTex,
        transparent: true,
        opacity: 0.0,
        depthWrite: false,
        side: THREE.DoubleSide,
        polygonOffset: true,
        polygonOffsetFactor: -2,
      }),
    );

    this.sharedHeadlightOffMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xf8fafc,
        emissive: 0xffe8b0,
        emissiveIntensity: 0.12,
        roughness: 0.14,
        metalness: 0.18,
      }),
    );
    this.sharedHeadlightOnMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xf8fafc,
        emissive: 0xffe8b0,
        emissiveIntensity: 2.05,
        roughness: 0.14,
        metalness: 0.18,
      }),
    );
    this.sharedTurnSignalOffMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x78350f,
        emissive: 0xf59e0b,
        emissiveIntensity: 0.08,
        roughness: 0.24,
      }),
    );
    this.sharedTurnSignalOnMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xfbbf24,
        emissive: 0xf59e0b,
        emissiveIntensity: 2.4,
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

    this.sharedTaillightOffMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x3b0509,
        map: this.taillightLensTex ?? null,
        emissive: 0xc8040c,
        emissiveMap: this.taillightLensTex ?? null,
        emissiveIntensity: 0.06,
        roughness: 0.18,
        metalness: 0.08,
      }),
    );
    this.sharedTaillightOnMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x3b0509,
        map: this.taillightLensTex ?? null,
        emissive: 0xc8040c,
        emissiveMap: this.taillightLensTex ?? null,
        emissiveIntensity: 1.45,
        roughness: 0.18,
        metalness: 0.08,
      }),
    );
    this.sharedTaillightBrakeMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x3b0509,
        map: this.taillightLensTex ?? null,
        emissive: 0xc8040c,
        emissiveMap: this.taillightLensTex ?? null,
        emissiveIntensity: 2.15,
        roughness: 0.18,
        metalness: 0.08,
      }),
    );

    // Shared feathered volumetric headlight cone (apex at origin pointing +X, pitched down gently)
    const beamLen = 13.5;
    const beamGeo = new THREE.CylinderGeometry(0.11, 1.65, beamLen, 32, 1, true);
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
          uIntensity: { value: 0.34 },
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
            // Smoothstep Fresnel roll-off eliminates grazing polygon seam bands while staying luminous
            float fresnel = smoothstep(0.08, 0.92, abs(dot(normalize(vNormalView), normalize(vViewDir))));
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

  /** Updates shared undamaged traffic headlight beam/pool shader uniforms ONCE per frame. */
  public setTrafficBeamNightFactor(headlightNightFactor: number): void {
    const beamNight = Math.max(0, Math.min(1, headlightNightFactor));
    this.headlightBeamMat.uniforms.uIntensity!.value = 0.07 + beamNight * 0.33;
    this.headlightPoolMat.uniforms.uIntensity!.value = 0.10 + beamNight * 0.42;
  }

  private trackMat<T extends THREE.Material>(mat: T): T {
    tagShared(mat);
    this.sharedMats.push(mat);
    return mat;
  }

  public getPrototype(id: VehicleModelId): VehiclePrototypeGeos {
    const hit = this.protos.get(id);
    if (hit) return hit;
    const built = buildVehiclePrototype(VEHICLE_SPECS[id]);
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
    const finish = resolveExteriorPaintFinish(colorHex, bodyStyle);
    const mat = this.trackMat(
      new THREE.MeshPhysicalMaterial({
        color: colorHex,
        ...finish,
      }),
    );
    this.sharedBodyPaintMats.set(key, mat);
    return mat;
  }

  /** Shared base bumper material for undamaged vehicles (cloned lazily only when sag > 0). */
  public getSharedBumperMat(colorHex: number, isPassenger: boolean): THREE.MeshStandardMaterial {
    const key = `${isPassenger ? 'P' : 'C'}:${colorHex}`;
    const hit = this.sharedBumperMats.get(key);
    if (hit) return hit;
    const mat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: colorHex,
        roughness: isPassenger ? 0.34 : 0.72,
        metalness: isPassenger ? 0.32 : 0.22,
      }),
    );
    mat.userData.baseColorHex = colorHex;
    this.sharedBumperMats.set(key, mat);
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
    this.sharedBumperMats.clear();
    this.plateMatByText.clear();
  }
}

export interface ExteriorPaintFinish {
  roughness: number;
  metalness: number;
  clearcoat: number;
  clearcoatRoughness: number;
  envMapIntensity: number;
}

/**
 * Resolves exterior body paint PBR parameters while softening specular clearcoat glare on bright
 * paints (sRGB luminance >= 0.55) to curb daylight bloom washout with zero new shader variants.
 */
export function resolveExteriorPaintFinish(
  colorHex: number,
  bodyStyle: VehicleSpec['bodyStyle'],
): ExteriorPaintFinish {
  const isCommercial = bodyStyle === 'truck' || bodyStyle === 'van';
  const isLuxuryOrSport = bodyStyle === 'coupe' || bodyStyle === 'executive';
  const baseRoughness = isCommercial ? 0.5 : isLuxuryOrSport ? 0.36 : 0.44;
  const metalness = isCommercial ? 0.2 : isLuxuryOrSport ? 0.36 : 0.28;
  const baseClearcoat = isCommercial ? 0.18 : isLuxuryOrSport ? 0.48 : 0.38;
  const baseClearcoatRoughness = isCommercial ? 0.52 : isLuxuryOrSport ? 0.36 : 0.42;
  const r = (colorHex >> 16) & 0xff;
  const g = (colorHex >> 8) & 0xff;
  const b = colorHex & 0xff;
  const lum = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
  if (lum >= 0.55) {
    return {
      roughness: baseRoughness + 0.08,
      metalness,
      clearcoat: baseClearcoat * 0.6,
      clearcoatRoughness: Math.max(baseClearcoatRoughness, 0.54),
      envMapIntensity: 0.5,
    };
  }
  return {
    roughness: baseRoughness,
    metalness,
    clearcoat: baseClearcoat,
    clearcoatRoughness: baseClearcoatRoughness,
    envMapIntensity: 0.72,
  };
}

export function createVehicleAssetLibrary3D(): VehicleAssetLibrary3D {
  return new VehicleAssetLibrary3D();
}
