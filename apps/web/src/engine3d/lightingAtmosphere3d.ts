import * as THREE from 'three';
import type { Chunk, WeatherKind } from '@precious/core';
import {
  ImpactBurstOptions,
  ParticleKind,
  ParticleSpawnOptions,
  Particles3D,
} from './particles3d';
import { SkyDome3D, SkyMood } from './skyDome3d';
import { WetWeather3D } from './wetWeather3d';
import type { WorldMaterialLibrary3D } from './worldMaterials';

export type { ImpactBurstOptions, ParticleKind, ParticleSpawnOptions } from './particles3d';

export interface ParticleSlot {
  active: boolean;
  life: number;
  maxLife: number;
  vx: number;
  vy: number;
  vz: number;
  size: number;
  kind: ParticleKind;
}

/**
 * Evaluates a dramatic double-strike lightning envelope over [0, 0.48s]
 * returning flash intensity in [0, 1].
 */
export function evaluateLightningEnvelope(phase: number): number {
  if (phase < 0 || phase > 0.48) return 0;
  // Primary sharp flash peak around 0.02s
  const strike1 = Math.exp(-Math.pow((phase - 0.025) / 0.042, 2)) * 1.0;
  // Secondary restrike peak around 0.21s
  const strike2 = Math.exp(-Math.pow((phase - 0.21) / 0.055, 2)) * 0.78;
  // Soft tail glow
  const tail = Math.max(0, 1 - phase / 0.48) * 0.14;
  return Math.min(1, Math.max(strike1, strike2) + tail * Math.max(0, 1 - phase * 2.2));
}

export class LightingAtmosphere3D {
  public readonly sunLight: THREE.DirectionalLight;
  public readonly hemiLight: THREE.HemisphereLight;
  public readonly ambientFloor: THREE.AmbientLight;
  public readonly fog: THREE.FogExp2;
  public readonly skyDome: SkyDome3D;
  public readonly wetWeather: WetWeather3D;
  public readonly particles: Particles3D;

  private readonly headlightLeft: THREE.SpotLight;
  private readonly headlightLeftTarget: THREE.Object3D;
  private readonly headlightRight: THREE.SpotLight;
  private readonly headlightRightTarget: THREE.Object3D;

  private readonly streetLightPool: THREE.PointLight[] = [];
  private readonly interiorLightPool: THREE.PointLight[] = [];
  private lastSunShadowKey = '';
  private lastSunKeyX = NaN;
  private lastSunKeyY = NaN;
  private lastSunKeyZ = NaN;
  private lastSunTargetX = NaN;
  private lastSunTargetZ = NaN;
  private lightningFlash = 0;
  private lightningPhase = -1;
  private lightningTimer = 6.5;
  private randSeed = 4242;
  private sceneRef: THREE.Scene;

  constructor(scene: THREE.Scene, isMobile: boolean) {
    this.sceneRef = scene;

    // Sky dome + bucketed PMREM IBL baker
    this.skyDome = new SkyDome3D(scene, isMobile);

    // Hemisphere sky/ground bounce (calibrated down to harmonize with PMREM IBL!)
    this.hemiLight = new THREE.HemisphereLight(0xdcedff, 0x4d6641, 0.48);
    scene.add(this.hemiLight);

    // Subtle ambient floor so deep shadows stay moody yet legible
    this.ambientFloor = new THREE.AmbientLight(0x1f2d47, 0.14);
    scene.add(this.ambientFloor);

    // Primary Sun / Moon directional light with soft PCF shadows & texel-snapped frustum
    this.sunLight = new THREE.DirectionalLight(0xfff8ea, 1.9);
    this.sunLight.castShadow = true;
    const shadowSize = isMobile ? 1024 : 2048;
    this.sunLight.shadow.mapSize.set(shadowSize, shadowSize);
    this.sunLight.shadow.camera.near = 2;
    this.sunLight.shadow.camera.far = 140;
    const frustum = 36;
    this.sunLight.shadow.camera.left = -frustum;
    this.sunLight.shadow.camera.right = frustum;
    this.sunLight.shadow.camera.top = frustum;
    this.sunLight.shadow.camera.bottom = -frustum;
    this.sunLight.shadow.camera.updateProjectionMatrix();
    this.sunLight.shadow.bias = -0.0002;
    this.sunLight.shadow.normalBias = isMobile ? 0.032 : 0.022;
    this.sunLight.shadow.radius = isMobile ? 2.4 : 2.8;
    scene.add(this.sunLight);
    scene.add(this.sunLight.target);

    this.fog = new THREE.FogExp2(0x94c6e8, 0.0022);
    scene.fog = this.fog;

    // Two pre-compiled lighting regimes:
    //   Regime A (Daytime clear, no lit interior, headlights off): 0 PointLights, 0 SpotLights
    //   Regime B (Night/Rain/Storm/Lit Interior/Headlights ON): 4 street + 1 interior (2+1 mobile) + 2 SpotLights
    const maxStreetLights = isMobile ? 2 : 4;
    for (let i = 0; i < maxStreetLights; i += 1) {
      const pl = new THREE.PointLight(0xffd9a0, 0, 20, 1.6);
      pl.castShadow = false;
      pl.visible = false;
      scene.add(pl);
      this.streetLightPool.push(pl);
    }

    const il = new THREE.PointLight(0xffd280, 0, 18, 0.95);
    il.castShadow = false;
    il.visible = false;
    scene.add(il);
    this.interiorLightPool.push(il);

    // Dual player car headlight spotlights (toggled together with dynamic lighting regime)
    this.headlightLeft = new THREE.SpotLight(0xfff0cc, 0, 48, Math.PI * 0.23, 0.62, 1.25);
    this.headlightLeftTarget = new THREE.Object3D();
    this.headlightLeft.target = this.headlightLeftTarget;
    this.headlightLeft.visible = false;
    scene.add(this.headlightLeft, this.headlightLeftTarget);

    this.headlightRight = new THREE.SpotLight(0xfff0cc, 0, 48, Math.PI * 0.23, 0.62, 1.25);
    this.headlightRightTarget = new THREE.Object3D();
    this.headlightRight.target = this.headlightRightTarget;
    this.headlightRight.visible = false;
    scene.add(this.headlightRight, this.headlightRightTarget);

    // GPU-driven wet weather (2-layer rain ribbons, puddles w/ ripples, splashes)
    this.wetWeather = new WetWeather3D(scene, isMobile);

    // Soft textured billboard particles, velocity-stretched HDR sparks & ambient motes
    this.particles = new Particles3D(scene, isMobile);
  }

  private nextRand(): number {
    this.randSeed = (Math.imul(this.randSeed, 1664525) + 1013904223) >>> 0;
    return this.randSeed / 4294967296;
  }

  public getLightningFlash(): number {
    return this.lightningFlash;
  }

  public getWetness(): number {
    return this.wetWeather.getWetness();
  }

  public getSkyMood(): SkyMood {
    return this.skyDome.mood;
  }

  public getSunShadowKey(): string {
    return this.lastSunShadowKey;
  }

  public getPmremBakeCount(): number {
    return this.skyDome.getEnvBakeCount();
  }

  public invalidatePmremCache(viewmodelScene?: THREE.Scene | null): void {
    this.skyDome.invalidatePmremCache(this.sceneRef, viewmodelScene);
  }

  public getActivePointLightCount(): number {
    let count = 0;
    for (let i = 0; i < this.streetLightPool.length; i += 1) {
      const pl = this.streetLightPool[i]!;
      if (pl.visible && pl.intensity > 0.001) count += 1;
    }
    for (let i = 0; i < this.interiorLightPool.length; i += 1) {
      const il = this.interiorLightPool[i]!;
      if (il.visible && il.intensity > 0.001) count += 1;
    }
    return count;
  }

  /**
   * Temporarily flips all pooled dynamic lights ON or OFF for boot shader pre-compilation
   * across both pre-compiled lighting regimes (Day 0/0 vs Night N/2), returning restore fn.
   */
  public setPrewarmLightingRegime(nightRegime: boolean): () => void {
    const prevVis: Array<{ light: THREE.Light; vis: boolean }> = [];
    const allLights: THREE.Light[] = [
      ...this.streetLightPool,
      ...this.interiorLightPool,
      this.headlightLeft,
      this.headlightRight,
    ];
    for (const l of allLights) {
      prevVis.push({ light: l, vis: l.visible });
      l.visible = nightRegime;
    }
    return () => {
      for (const p of prevVis) p.light.visible = p.vis;
    };
  }

  public syncChunkPuddles(chunks: ReadonlyArray<Chunk>): void {
    this.wetWeather.syncChunks(chunks);
  }

  public spawnParticle(
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    size: number,
    maxLife: number,
    kind: ParticleKind,
    opts?: ParticleSpawnOptions,
  ): void {
    this.particles.spawn(x, y, z, vx, vy, vz, size, maxLife, kind, opts);
  }

  public spawnImpactBurst(
    x: number,
    y: number,
    z: number,
    intensity: number,
    opts?: ImpactBurstOptions,
  ): void {
    this.particles.spawnImpactBurst(x, y, z, intensity, opts);
  }

  public clearParticles(): void {
    this.particles.clear();
  }

  public clearSmokeNear(x: number, z: number, radiusM = 3.0): void {
    this.particles.clearSmokeNear(x, z, radiusM);
  }

  public update(params: {
    scene: THREE.Scene;
    viewmodelScene?: THREE.Scene | null;
    renderer?: THREE.WebGLRenderer | null;
    cameraPosition?: THREE.Vector3 | null;
    matLib?: WorldMaterialLibrary3D | null;
    hour: number;
    minute: number;
    weatherKind: WeatherKind;
    weatherIntensity: number;
    focusX: number;
    focusZ: number;
    isIndoors: boolean;
    isFpCar?: boolean;
    isNearPark?: boolean;
    simTime?: number;
    dt: number;
    paused: boolean;
    carHeadlights?: { x: number; y: number; z: number; heading: number; on: boolean };
    nearestStreetLights?: ReadonlyArray<{ x: number; y: number; z: number }>;
    activeInteriorLights?: ReadonlyArray<{ x: number; y: number; z: number; distance: number; intensity: number }>;
  }): number {
    const {
      scene,
      hour,
      minute,
      weatherKind,
      weatherIntensity,
      focusX,
      focusZ,
      isIndoors,
      dt,
      paused,
    } = params;
    const simTime = params.simTime ?? 0;

    // Storm double-strike lightning envelope (strictly frozen when paused)
    if (weatherKind === 'storm' && !paused) {
      if (this.lightningPhase >= 0) {
        this.lightningPhase += dt;
        this.lightningFlash = evaluateLightningEnvelope(this.lightningPhase);
        if (this.lightningPhase > 0.48) {
          this.lightningPhase = -1;
          this.lightningFlash = 0;
        }
      } else {
        this.lightningTimer -= dt;
        if (this.lightningTimer <= 0) {
          this.lightningPhase = 0;
          this.lightningFlash = evaluateLightningEnvelope(0);
          this.lightningTimer = 5.5 + this.nextRand() * 8.0;
        }
      }
    } else if (weatherKind !== 'storm') {
      this.lightningPhase = -1;
      this.lightningFlash = 0;
    }

    // Dynamic procedural sky dome + bucketed PMREM IBL
    const mood = this.skyDome.update({
      scene,
      viewmodelScene: params.viewmodelScene,
      renderer: params.renderer,
      cameraPosition: params.cameraPosition,
      hour,
      minute,
      weatherKind,
      weatherIntensity,
      simTime,
      lightningFlash: this.lightningFlash,
    });

    // Apply atmospheric mood to lights & fog (synced directly to sky horizon!)
    this.sunLight.color.copy(mood.sunLightColor);
    this.sunLight.intensity = mood.sunLightIntensity;
    this.hemiLight.color.copy(mood.hemiSkyColor);
    this.hemiLight.groundColor.copy(mood.hemiGroundColor);
    this.hemiLight.intensity = mood.hemiIntensity;
    this.ambientFloor.intensity = mood.ambientIntensity;

    scene.background = mood.horizonColor;
    this.fog.color.copy(mood.fogColor);
    this.fog.density = mood.fogDensity;

    // Position sun/moon snapped to exact shadow texel grid around focus to eliminate shimmering & acne
    const isNight = mood.nightFactor > 0.55;
    const sunArc = ((mood.tHour - 6) / 12) * Math.PI;
    const elev = isNight ? 0.55 : Math.max(0.28, Math.sin(sunArc) * 1.15);
    const sx = isNight ? -18 : Math.cos(sunArc) * 34;
    const sz = isNight ? -22 : 22;
    const texelSize = (36 * 2) / Math.max(1, this.sunLight.shadow.mapSize.x);
    const fx = Math.round(focusX / texelSize) * texelSize;
    const fz = Math.round(focusZ / texelSize) * texelSize;
    const sunX = fx + sx;
    const sunY = elev * 42;
    const sunZ = fz + sz;
    if (
      !Number.isFinite(this.lastSunKeyX) ||
      !Number.isFinite(this.lastSunKeyY) ||
      !Number.isFinite(this.lastSunKeyZ) ||
      !Number.isFinite(this.lastSunTargetX) ||
      !Number.isFinite(this.lastSunTargetZ) ||
      Math.abs(sunX - this.lastSunKeyX) > 0.001 ||
      Math.abs(sunY - this.lastSunKeyY) > 0.001 ||
      Math.abs(sunZ - this.lastSunKeyZ) > 0.001 ||
      Math.abs(fx - this.lastSunTargetX) > 0.001 ||
      Math.abs(fz - this.lastSunTargetZ) > 0.001
    ) {
      this.sunLight.position.set(sunX, sunY, sunZ);
      this.sunLight.target.position.set(fx, 0, fz);
      this.sunLight.target.updateMatrixWorld();
      this.sunLight.updateMatrixWorld();
      this.lastSunKeyX = sunX;
      this.lastSunKeyY = sunY;
      this.lastSunKeyZ = sunZ;
      this.lastSunTargetX = fx;
      this.lastSunTargetZ = fz;
      this.lastSunShadowKey = `${fx.toFixed(2)}:${fz.toFixed(2)}:${Math.round(sunX * 2)}:${Math.round(sunY * 2)}:${Math.round(sunZ * 2)}`;
    }

    // Resolve binary lighting regime: Day clear = 0/0 (zero unrolled PBR light loops!),
    // Night/Rain/Storm/LitInterior/Headlights = capped N+1 PointLights + 2 SpotLights.
    const hl = params.carHeadlights;
    const lightsOn =
      mood.nightFactor > 0.25 ||
      mood.duskFactor > 0.25 ||
      mood.dawnFactor > 0.35 ||
      weatherKind === 'storm' ||
      weatherKind === 'rain';
    const interiorCandidates = params.activeInteriorLights ?? [];
    const hasLitInterior = interiorCandidates.some((c) => c.intensity > 0.001);
    const dynamicRegime = lightsOn || hasLitInterior || Boolean(hl?.on);

    // Update player car headlight spotlights
    if (hl && hl.on) {
      const cosH = Math.cos(hl.heading);
      const sinH = Math.sin(hl.heading);
      const rx = -sinH;
      const rz = cosH;
      const nightBoost =
        mood.nightFactor > 0.3 || mood.duskFactor > 0.25 || weatherKind === 'storm'
          ? 9.5
          : weatherKind === 'rain'
            ? 5.2
            : 2.2;
      const hlY = hl.y || 0.72;
      this.headlightLeft.visible = true;
      this.headlightRight.visible = true;
      this.headlightLeft.intensity = nightBoost;
      this.headlightRight.intensity = nightBoost;
      this.headlightLeft.position.set(hl.x + cosH * 2.02 - rx * 0.62, hlY, hl.z + sinH * 2.02 - rz * 0.62);
      this.headlightRight.position.set(hl.x + cosH * 2.02 + rx * 0.62, hlY, hl.z + sinH * 2.02 + rz * 0.62);
      this.headlightLeftTarget.position.set(hl.x + cosH * 15 - rx * 0.55, 0.0, hl.z + sinH * 15 - rz * 0.55);
      this.headlightRightTarget.position.set(hl.x + cosH * 15 + rx * 0.55, 0.0, hl.z + sinH * 15 + rz * 0.55);
      this.headlightLeftTarget.updateMatrixWorld();
      this.headlightRightTarget.updateMatrixWorld();
    } else {
      this.headlightLeft.visible = dynamicRegime;
      this.headlightRight.visible = dynamicRegime;
      this.headlightLeft.intensity = 0;
      this.headlightRight.intensity = 0;
    }

    // Update pooled warm streetlights
    const candidates = params.nearestStreetLights ?? [];
    for (let i = 0; i < this.streetLightPool.length; i += 1) {
      const pl = this.streetLightPool[i]!;
      const c = candidates[i];
      pl.visible = dynamicRegime;
      if (lightsOn && c) {
        pl.position.set(c.x, c.y, c.z);
        pl.intensity = mood.nightFactor > 0.45 ? 4.2 : weatherKind === 'storm' ? 3.8 : 3.0;
      } else {
        pl.intensity = 0;
      }
    }

    // Update capped pool of interior PointLights (1 active)
    for (let i = 0; i < this.interiorLightPool.length; i += 1) {
      const il = this.interiorLightPool[i]!;
      const c = interiorCandidates[i];
      il.visible = dynamicRegime;
      if (c && c.intensity > 0.001) {
        il.position.set(c.x, c.y, c.z);
        il.distance = c.distance;
        il.intensity = c.intensity;
      } else {
        il.intensity = 0;
      }
    }

    // Update GPU rain ribbons, puddle reflections/ripples, splashes & wet PBR surfaces
    const wetness = this.wetWeather.update({
      weatherKind,
      weatherIntensity,
      simTime,
      dt,
      paused,
      isIndoors,
      isFpCar: params.isFpCar,
      focusX,
      focusZ,
      skyMood: mood,
      lightningFlash: this.lightningFlash,
      streetLights: candidates,
      carHeadlights: hl,
    });
    params.matLib?.setWetness(wetness);

    // Update soft textured billboard particles, velocity-stretched HDR sparks & ambient motes
    this.particles.update({
      dt,
      simTime,
      paused,
      hour,
      minute,
      weatherKind,
      isIndoors,
      isNearPark: params.isNearPark,
      focusX,
      focusZ,
    });

    if (lightsOn) {
      return Math.max(
        mood.nightFactor,
        mood.duskFactor * 0.9,
        mood.dawnFactor * 0.75,
        weatherKind === 'storm' ? 0.92 : weatherKind === 'rain' ? 0.65 : 0,
      );
    }
    return 0;
  }

  public dispose(viewmodelScene?: THREE.Scene | null): void {
    this.skyDome.dispose(this.sceneRef, viewmodelScene);
    this.wetWeather.dispose(this.sceneRef);
    this.particles.dispose(this.sceneRef);
  }
}
