import * as THREE from 'three';
import type { WeatherKind } from '@precious/core';
import type { SkyMood } from './skyDome3d';
import {
  makeLighthouseStripeTexture,
  makeOceanNoiseTexture,
  makePierPlankTextures,
  makePierSignTexture,
  makeSandTextures,
} from './coastalTextures3d';
import {
  OCEAN_MAX_X,
  OCEAN_MAX_Z,
  OCEAN_MIN_X,
  OCEAN_MIN_Z,
  PORTO_SOL_WATER_Y,
  RIO_SERRA_MOUTH_Z,
  coastLineX,
  resolveOceanChop,
} from './coastalMath';
import {
  BEAM_FRAGMENT_SHADER,
  BEAM_VERTEX_SHADER,
  OCEAN_FRAGMENT_SHADER,
  OCEAN_VERTEX_SHADER,
} from './coastalShaders';
import {
  CoastalPropTracker,
  MooredBoatRig,
  PierLightAnchor,
  buildFishingBoat,
  buildHeadlandBouldersAndProps,
  buildLighthouse,
  buildSailboat,
  buildWoodenPier,
} from './coastalProps3d';
import { clamp01, smoothstep } from './mathUtils';

export {
  LIGHTHOUSE_POS_X,
  LIGHTHOUSE_POS_Z,
  OCEAN_MAX_X,
  OCEAN_MAX_Z,
  OCEAN_MIN_X,
  OCEAN_MIN_Z,
  PORTO_SOL_PIER_CENTER_Z,
  PORTO_SOL_PIER_DECK_Y,
  PORTO_SOL_PIER_END_X,
  PORTO_SOL_PIER_START_X,
  PORTO_SOL_PIER_WIDTH,
  PORTO_SOL_WATER_Y,
  RIO_SERRA_MOUTH_Z,
  WEST_HIGHWAY_CENTER_Z,
  WEST_HIGHWAY_HALF_CLEARANCE_Z,
  buildValleyEastSkirtBounds,
  coastLineX,
  coastalBayMask,
  isInsideWestHighwayCorridor,
  resolveOceanChop,
  shouldSkipBayTree,
} from './coastalMath';

export class CoastalOcean3D {
  public readonly group: THREE.Group;

  private oceanTime = 0;
  private oceanMaterial: THREE.ShaderMaterial;
  private beamMaterial: THREE.ShaderMaterial;
  private lanternGlassMat: THREE.MeshStandardMaterial;
  private pierSignMat: THREE.MeshStandardMaterial | null = null;
  private lighthouseCoreMat: THREE.MeshStandardMaterial;
  private lighthouseWindowMat: THREE.MeshStandardMaterial;
  private beamPivot: THREE.Group;
  private pierLightAnchors: PierLightAnchor[] = [];
  private pierSpillMesh: THREE.InstancedMesh | null = null;
  private boats: MooredBoatRig[] = [];

  private trackedGeos: THREE.BufferGeometry[] = [];
  private trackedMats: THREE.Material[] = [];
  private trackedTexs: THREE.Texture[] = [];
  private trackedInstanced: THREE.InstancedMesh[] = [];

  constructor(
    untexturedVertexColorMat?: THREE.MeshStandardMaterial | null,
    streetLightSpillMat?: THREE.MeshBasicMaterial | null,
  ) {
    this.group = new THREE.Group();
    this.group.name = 'PortoSolCoastalOcean3D';

    const tracker: CoastalPropTracker = {
      trackGeo: <T extends THREE.BufferGeometry>(g: T): T => this.trackGeo(g),
      trackMat: <T extends THREE.Material>(m: T): T => this.trackMat(m),
      trackInst: (mesh: THREE.InstancedMesh): THREE.InstancedMesh => this.trackInst(mesh),
      trackTex: (t: THREE.Texture): void => {
        this.trackedTexs.push(t);
      },
    };

    // Shared procedural textures (null-safe in headless Vitest Node runs)
    const sandTex = makeSandTextures();
    if (sandTex) {
      this.trackedTexs.push(sandTex.map, sandTex.bumpMap);
    }
    const plankTex = makePierPlankTextures();
    if (plankTex) {
      this.trackedTexs.push(plankTex.map, plankTex.bumpMap);
    }
    const signTex = makePierSignTexture();
    if (signTex) this.trackedTexs.push(signTex);
    const lighthouseTex = makeLighthouseStripeTexture();
    if (lighthouseTex) this.trackedTexs.push(lighthouseTex);
    const oceanNoiseTex = makeOceanNoiseTexture(256);
    this.trackedTexs.push(oceanNoiseTex);

    // 1. Curving Sandy Beach & Rio da Serra Estuary Delta
    this.buildBeachRibbon(sandTex);

    // 2. Animated Coastal Ocean ShaderMaterial
    this.oceanMaterial = this.trackMat(
      new THREE.ShaderMaterial({
        vertexShader: OCEAN_VERTEX_SHADER,
        fragmentShader: OCEAN_FRAGMENT_SHADER,
        transparent: true,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
        uniforms: {
          uOceanTime: { value: 0 },
          uChop: { value: 0.22 },
          uOceanNoise: { value: oceanNoiseTex },
          uSunDir: { value: new THREE.Vector3(0.4, 0.7, 0.5).normalize() },
          uSunColor: { value: new THREE.Color(0xfff1d4) },
          uMoonDir: { value: new THREE.Vector3(-0.3, 0.6, 0.4).normalize() },
          uZenithColor: { value: new THREE.Color(0x4a82bd) },
          uHorizonColor: { value: new THREE.Color(0x9bc8e8) },
          uFogColor: { value: new THREE.Color(0x9bc8e8) },
          uFogDensity: { value: 0.0022 },
          uNightFactor: { value: 0 },
          uLightningFlash: { value: 0 },
          uLanternGlow: { value: 0 },
        },
      }),
    );
    this.buildOceanSurface();

    // 3. Wooden Pier & Harbor ("Píer de Porto Sol")
    this.lanternGlassMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xffd796,
        emissive: 0xffa642,
        emissiveIntensity: 0.08,
        roughness: 0.25,
        metalness: 0.05,
      }),
    );
    const pierResult = buildWoodenPier(
      this.group,
      tracker,
      this.lanternGlassMat,
      plankTex,
      signTex,
      untexturedVertexColorMat,
      streetLightSpillMat,
    );
    this.pierSignMat = pierResult.pierSignMat;
    this.pierLightAnchors = pierResult.pierLightAnchors;
    this.pierSpillMesh = pierResult.pierSpillMesh;

    // 4. Two Gently Bobbing Moored Boats
    this.boats.push(
      buildFishingBoat(this.group, tracker, this.lanternGlassMat, 602.0, 66.0, Math.PI * 0.5 + 0.04, 0.0),
    );
    this.boats.push(
      buildSailboat(this.group, tracker, 606.5, 80.2, -Math.PI * 0.5 + 0.08, 2.3),
    );

    // 5. Coastal Lighthouse on Northern Headland
    this.lighthouseCoreMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xffe4a8,
        emissive: 0xffb347,
        emissiveIntensity: 0.12,
        roughness: 0.2,
      }),
    );
    this.lighthouseWindowMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x6b8299,
        emissive: 0xffbc68,
        emissiveIntensity: 0.06,
        roughness: 0.35,
        metalness: 0.4,
      }),
    );
    this.beamMaterial = this.trackMat(
      new THREE.ShaderMaterial({
        vertexShader: BEAM_VERTEX_SHADER,
        fragmentShader: BEAM_FRAGMENT_SHADER,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        uniforms: {
          uColor: { value: new THREE.Color(0xffcf78) },
          uOpacity: { value: 0.0 },
        },
      }),
    );
    this.beamPivot = buildLighthouse(
      this.group,
      tracker,
      this.lighthouseCoreMat,
      this.lighthouseWindowMat,
      this.beamMaterial,
      lighthouseTex,
      untexturedVertexColorMat,
    );

    // 6. Coastal Boulders, Driftwood, Dune Grass & Beach Umbrellas
    buildHeadlandBouldersAndProps(this.group, tracker, untexturedVertexColorMat);
  }

  private trackGeo<T extends THREE.BufferGeometry>(g: T): T {
    this.trackedGeos.push(g);
    return g;
  }

  private trackMat<T extends THREE.Material>(m: T): T {
    this.trackedMats.push(m);
    return m;
  }

  private trackInst(mesh: THREE.InstancedMesh): THREE.InstancedMesh {
    this.trackedInstanced.push(mesh);
    return mesh;
  }

  private buildBeachRibbon(
    sandTex: { map: THREE.CanvasTexture; bumpMap: THREE.CanvasTexture } | null,
  ): void {
    const zMin = -125;
    const zMax = 395;
    const zSegs = 104;
    const cols = 8;

    const positions: number[] = [];
    const uvs: number[] = [];
    const colors: number[] = [];
    const indices: number[] = [];

    const cDry = new THREE.Color(0xf2e6cc);
    const cDamp = new THREE.Color(0xb29a74);
    const cBed = new THREE.Color(0x3f787d);
    const cGrassEdge = new THREE.Color(0x889965);
    const tmp = new THREE.Color();

    // Normalized offsets relative to coastLineX(z): [offsetX, baseY]
    const profile: ReadonlyArray<[number, number]> = [
      [-10.8, 0.045], // feathered grass tuck
      [-8.2, 0.13], // gentle upper dry berm
      [-4.8, 0.09], // dry wide beach pocket
      [-1.8, -0.05], // upper swash damp band
      [0.0, -0.22], // waterline
      [4.5, -0.45], // turquoise shallows
      [12.0, -0.92], // mid shelf
      [28.5, -1.85], // deep seabed
    ];

    for (let iz = 0; iz <= zSegs; iz += 1) {
      const z = zMin + (iz / zSegs) * (zMax - zMin);
      const coastX = coastLineX(z);
      // Smooth wide estuary depression across Rio da Serra mouth so river meets ocean with ZERO sand dam!
      const estDist = z - RIO_SERRA_MOUTH_Z;
      const estuaryDip = Math.exp(-(estDist * estDist) / (2 * 10.5 * 10.5));

      for (let ix = 0; ix < cols; ix += 1) {
        const [offX, baseY] = profile[ix]!;
        let wx = coastX + offX;
        // Clamp inner berm strictly clear of Porto Sol east sidewalk (571.0m) along pier zone
        if (ix === 0 && z >= 58 && z <= 88) {
          wx = Math.max(571.3, wx);
        }
        let y = baseY - estuaryDip * (ix <= 4 ? 0.62 : 0.35);
        // Subtle headland berm flare near north lighthouse & south bluff
        if (z < -20 && ix <= 2) {
          y += smoothstep(-20, -110, z) * 0.45;
        }
        if (z > 340 && ix <= 2) {
          y += smoothstep(340, 395, z) * 0.45;
        }
        positions.push(wx, y, z);
        uvs.push(wx * 0.12, z * 0.12);

        if (ix === 0) {
          tmp.copy(cGrassEdge).lerp(cDry, 0.35);
        } else if (y > 0.02) {
          tmp.copy(cDry);
        } else if (y > -0.28) {
          tmp.copy(cDamp).lerp(cDry, smoothstep(-0.28, 0.02, y) * 0.55);
        } else {
          tmp.copy(cBed).lerp(cDamp, smoothstep(-1.1, -0.28, y));
        }
        colors.push(tmp.r, tmp.g, tmp.b);
      }
    }

    for (let iz = 0; iz < zSegs; iz += 1) {
      for (let ix = 0; ix < cols - 1; ix += 1) {
        const a = iz * cols + ix;
        const b = a + 1;
        const c = a + cols;
        const d = c + 1;
        indices.push(a, c, d, a, d, b);
      }
    }

    const geo = this.trackGeo(new THREE.BufferGeometry());
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    geo.setIndex(indices);
    geo.computeVertexNormals();

    const mat = this.trackMat(
      new THREE.MeshStandardMaterial({
        vertexColors: true,
        map: sandTex?.map ?? null,
        bumpMap: sandTex?.bumpMap ?? null,
        bumpScale: 0.04,
        roughness: 0.88,
        metalness: 0.0,
      }),
    );

    const mesh = new THREE.Mesh(geo, mat);
    mesh.receiveShadow = true;
    mesh.castShadow = false;
    this.group.add(mesh);
  }

  private buildOceanSurface(): void {
    const xSegs = 52;
    const zSegs = 64;
    const positions: number[] = [];
    const indices: number[] = [];

    // Non-linear X spacing concentrates wave triangles near the beach & pier while reaching 1280m horizon
    for (let iz = 0; iz <= zSegs; iz += 1) {
      const uz = iz / zSegs;
      const z = OCEAN_MIN_Z + uz * (OCEAN_MAX_Z - OCEAN_MIN_Z);
      for (let ix = 0; ix <= xSegs; ix += 1) {
        const ux = Math.pow(ix / xSegs, 1.85);
        const x = OCEAN_MIN_X + ux * (OCEAN_MAX_X - OCEAN_MIN_X);
        positions.push(x, PORTO_SOL_WATER_Y, z);
      }
    }

    const stride = xSegs + 1;
    for (let iz = 0; iz < zSegs; iz += 1) {
      for (let ix = 0; ix < xSegs; ix += 1) {
        const a = iz * stride + ix;
        const b = a + 1;
        const c = a + stride;
        const d = c + 1;
        indices.push(a, c, d, a, d, b);
      }
    }

    const geo = this.trackGeo(new THREE.BufferGeometry());
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setIndex(indices);
    geo.computeVertexNormals();

    const oceanMesh = new THREE.Mesh(geo, this.oceanMaterial);
    oceanMesh.name = 'PortoSolOceanSurface';
    oceanMesh.renderOrder = 2;
    this.group.add(oceanMesh);
  }

  public getOceanTime(): number {
    return this.oceanTime;
  }

  public getLighthouseBeamAngle(): number {
    return this.beamPivot.rotation.y;
  }

  public getBoatTransforms(): ReadonlyArray<{ y: number; pitch: number; roll: number }> {
    return this.boats.map((b) => ({
      y: b.group.position.y,
      pitch: b.group.rotation.x,
      roll: b.group.rotation.z,
    }));
  }

  public getPierLightAnchors(): ReadonlyArray<PierLightAnchor> {
    return this.pierLightAnchors;
  }

  /**
   * Advances ocean waves, moored boats, and lighthouse beam ONLY when `!paused` (`INV-SIM-01`),
   * and synchronizes sky reflections, fog, lantern glow, and storm chop cleanly.
   */
  public update(
    dt: number,
    paused: boolean,
    skyMood: SkyMood,
    weatherKind: WeatherKind,
    lightningFlash: number,
  ): void {
    const safeDt = Math.max(0, Math.min(0.1, dt));
    if (!paused) {
      this.oceanTime += safeDt;
    }

    const chop = resolveOceanChop(weatherKind);
    const u = this.oceanMaterial.uniforms;
    u.uOceanTime!.value = this.oceanTime;
    u.uChop!.value = chop;
    (u.uSunDir!.value as THREE.Vector3).copy(skyMood.sunDir);
    (u.uSunColor!.value as THREE.Color).copy(skyMood.sunLightColor);
    (u.uMoonDir!.value as THREE.Vector3).copy(skyMood.moonDir);
    (u.uZenithColor!.value as THREE.Color).copy(skyMood.zenithColor);
    (u.uHorizonColor!.value as THREE.Color).copy(skyMood.horizonColor);
    (u.uFogColor!.value as THREE.Color).copy(skyMood.fogColor);
    u.uFogDensity!.value = skyMood.fogDensity;
    u.uNightFactor!.value = skyMood.nightFactor;
    u.uLightningFlash!.value = lightningFlash;

    const lanternGlow = clamp01(
      Math.max(
        skyMood.nightFactor,
        skyMood.duskFactor * 0.85,
        skyMood.dawnFactor * 0.55,
        weatherKind === 'storm' ? 0.9 : weatherKind === 'rain' ? 0.45 : 0,
      ),
    );
    u.uLanternGlow!.value = lanternGlow;

    // Warm HDR harbor lanterns, pier sign & lighthouse core (kept well below 1.65 bloom threshold)
    this.lanternGlassMat.emissiveIntensity = 0.08 + lanternGlow * 1.48;
    if (this.pierSignMat) {
      this.pierSignMat.emissiveIntensity = 0.08 + lanternGlow * 1.15;
    }
    if (this.pierSpillMesh) {
      this.pierSpillMesh.visible = lanternGlow > 0.02;
    }

    this.lighthouseCoreMat.emissiveIntensity = 0.14 + lanternGlow * 1.65;
    this.lighthouseWindowMat.emissiveIntensity = 0.04 + lanternGlow * 1.15;
    this.beamPivot.rotation.y = this.oceanTime * 0.48;
    const beamOpacity = lanternGlow > 0.15 ? clamp01((lanternGlow - 0.15) * 0.28) : 0.0;
    this.beamMaterial.uniforms.uOpacity!.value = beamOpacity;

    // Bobbing moored boats driven strictly by oceanTime (frozen on pause!)
    for (const boat of this.boats) {
      const p = this.oceanTime * (1.25 + chop * 0.65) + boat.phaseOffset;
      const heave = Math.sin(p) * (0.045 + chop * 0.1);
      const pitch = Math.sin(p * 0.85 + 0.6) * (0.02 + chop * 0.045);
      const roll = Math.cos(p * 1.1 + 1.4) * (0.03 + chop * 0.065);
      boat.group.position.y = boat.baseY + heave;
      boat.group.rotation.x = pitch;
      boat.group.rotation.z = roll;
      if (boat.cabinLightMat) {
        boat.cabinLightMat.emissiveIntensity = 0.06 + lanternGlow * 1.15;
      }
    }
  }

  public dispose(): void {
    this.group.parent?.remove(this.group);
    for (const inst of this.trackedInstanced) {
      inst.dispose();
    }
    this.trackedInstanced.length = 0;
    for (const g of this.trackedGeos) {
      g.dispose();
    }
    this.trackedGeos.length = 0;
    for (const m of this.trackedMats) {
      m.dispose();
    }
    this.trackedMats.length = 0;
    for (const t of this.trackedTexs) {
      t.dispose();
    }
    this.trackedTexs.length = 0;
    this.pierLightAnchors.length = 0;
    this.boats.length = 0;
  }
}
