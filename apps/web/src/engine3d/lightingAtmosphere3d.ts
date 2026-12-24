import * as THREE from 'three';
import type { WeatherKind } from '@precious/core';

export interface ParticleSlot {
  active: boolean;
  life: number;
  maxLife: number;
  vx: number;
  vy: number;
  vz: number;
  size: number;
  kind: 'smoke' | 'spark' | 'dust' | 'debris';
}

const MAX_WORLD_PARTICLES = 120;
const RAIN_COUNT = 650;

export class LightingAtmosphere3D {
  public readonly sunLight: THREE.DirectionalLight;
  public readonly hemiLight: THREE.HemisphereLight;
  public readonly ambientFloor: THREE.AmbientLight;
  public readonly fog: THREE.FogExp2;

  private readonly rainLines: THREE.LineSegments;
  private readonly rainPositions: Float32Array;
  private readonly rainSpeeds: Float32Array;

  private readonly particleMesh: THREE.InstancedMesh;
  private readonly particleSlots: ParticleSlot[] = [];
  private readonly particleDummy = new THREE.Object3D();
  private readonly particleColor = new THREE.Color();
  private particleCursor = 0;
  private particleSeed = 4242;

  private readonly headlightLeft: THREE.SpotLight;
  private readonly headlightLeftTarget: THREE.Object3D;
  private readonly headlightRight: THREE.SpotLight;
  private readonly headlightRightTarget: THREE.Object3D;

  private readonly streetLightPool: THREE.PointLight[] = [];
  private lightningFlash = 0;
  private lightningTimer = 7.5;

  private skyClearColor = new THREE.Color(0x8ec5ea);
  private fogTargetColor = new THREE.Color(0xbfd9ea);

  constructor(scene: THREE.Scene, isMobile: boolean) {
    // Hemisphere sky/ground bounce
    this.hemiLight = new THREE.HemisphereLight(0xdceeff, 0x4b6043, 0.72);
    scene.add(this.hemiLight);

    // Low ambient floor so nights remain moody yet readable
    this.ambientFloor = new THREE.AmbientLight(0x1f2d47, 0.28);
    scene.add(this.ambientFloor);

    // Primary Sun / Moon directional light with soft shadows
    this.sunLight = new THREE.DirectionalLight(0xfff5e0, 1.85);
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
    this.sunLight.shadow.bias = -0.0002;
    this.sunLight.shadow.normalBias = isMobile ? 0.032 : 0.022;
    this.sunLight.shadow.radius = 2.2;
    scene.add(this.sunLight);
    scene.add(this.sunLight.target);

    this.fog = new THREE.FogExp2(0xbfd9ea, 0.0024);
    scene.fog = this.fog;

    // Pooled warm streetlights (6 nearest active lights at dusk/night)
    for (let i = 0; i < 6; i += 1) {
      const pl = new THREE.PointLight(0xffcb82, 0, 18, 1.6);
      pl.castShadow = false;
      pl.visible = false;
      scene.add(pl);
      this.streetLightPool.push(pl);
    }

    // Dual player car headlight spotlights
    this.headlightLeft = new THREE.SpotLight(0xfff4d6, 0, 42, Math.PI * 0.22, 0.55, 1.4);
    this.headlightLeftTarget = new THREE.Object3D();
    this.headlightLeft.target = this.headlightLeftTarget;
    this.headlightLeft.visible = false;
    scene.add(this.headlightLeft);
    scene.add(this.headlightLeftTarget);

    this.headlightRight = new THREE.SpotLight(0xfff4d6, 0, 42, Math.PI * 0.22, 0.55, 1.4);
    this.headlightRightTarget = new THREE.Object3D();
    this.headlightRight.target = this.headlightRightTarget;
    this.headlightRight.visible = false;
    scene.add(this.headlightRight);
    scene.add(this.headlightRightTarget);

    // Pooled 3D rain streaks around camera
    this.rainPositions = new Float32Array(RAIN_COUNT * 2 * 3);
    this.rainSpeeds = new Float32Array(RAIN_COUNT);
    for (let i = 0; i < RAIN_COUNT; i += 1) {
      const x = (this.nextRand() - 0.5) * 44;
      const y = this.nextRand() * 20;
      const z = (this.nextRand() - 0.5) * 44;
      this.rainSpeeds[i] = 16 + this.nextRand() * 8;
      const base = i * 6;
      this.rainPositions[base] = x;
      this.rainPositions[base + 1] = y;
      this.rainPositions[base + 2] = z;
      this.rainPositions[base + 3] = x - 0.08;
      this.rainPositions[base + 4] = y - 0.85;
      this.rainPositions[base + 5] = z;
    }
    const rainGeo = new THREE.BufferGeometry();
    rainGeo.setAttribute('position', new THREE.BufferAttribute(this.rainPositions, 3));
    const rainMat = new THREE.LineBasicMaterial({
      color: 0xc2dfff,
      transparent: true,
      opacity: 0.48,
      depthWrite: false,
    });
    this.rainLines = new THREE.LineSegments(rainGeo, rainMat);
    this.rainLines.visible = false;
    this.rainLines.frustumCulled = false;
    scene.add(this.rainLines);

    // Pooled 3D world particles (smoke, sparks, dust, debris)
    const pGeo = new THREE.SphereGeometry(0.14, 6, 5);
    const pMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.44,
    });
    this.particleMesh = new THREE.InstancedMesh(pGeo, pMat, MAX_WORLD_PARTICLES);
    this.particleMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.particleMesh.frustumCulled = false;
    for (let i = 0; i < MAX_WORLD_PARTICLES; i += 1) {
      this.particleSlots.push({
        active: false,
        life: 0,
        maxLife: 1,
        vx: 0,
        vy: 0,
        vz: 0,
        size: 0,
        kind: 'smoke',
      });
      this.particleDummy.position.set(0, -100, 0);
      this.particleDummy.scale.set(0, 0, 0);
      this.particleDummy.updateMatrix();
      this.particleMesh.setMatrixAt(i, this.particleDummy.matrix);
      this.particleMesh.setColorAt(i, new THREE.Color(0xaaaaaa));
    }
    this.particleMesh.instanceMatrix.needsUpdate = true;
    scene.add(this.particleMesh);
  }

  private nextRand(): number {
    this.particleSeed = (Math.imul(this.particleSeed, 1664525) + 1013904223) >>> 0;
    return this.particleSeed / 4294967296;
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
    kind: ParticleSlot['kind'],
  ): void {
    const idx = this.particleCursor;
    this.particleCursor = (this.particleCursor + 1) % MAX_WORLD_PARTICLES;
    const slot = this.particleSlots[idx]!;
    slot.active = true;
    slot.life = 0;
    slot.maxLife = maxLife;
    slot.vx = vx;
    slot.vy = vy;
    slot.vz = vz;
    slot.size = size;
    slot.kind = kind;

    this.particleDummy.position.set(x, y, z);
    this.particleDummy.scale.set(size, size, size);
    this.particleDummy.updateMatrix();
    this.particleMesh.setMatrixAt(idx, this.particleDummy.matrix);

    if (kind === 'spark') this.particleColor.setHex(0xffc947);
    else if (kind === 'smoke') this.particleColor.setHex(0x6b7280);
    else if (kind === 'debris') this.particleColor.setHex(0x8c7b6b);
    else this.particleColor.setHex(0xc4b59d);
    this.particleMesh.setColorAt(idx, this.particleColor);
    this.particleMesh.instanceMatrix.needsUpdate = true;
    if (this.particleMesh.instanceColor) this.particleMesh.instanceColor.needsUpdate = true;
  }

  public spawnImpactBurst(x: number, y: number, z: number, intensity: number): void {
    const count = Math.min(20, Math.max(6, Math.round(intensity * 14)));
    for (let i = 0; i < count; i += 1) {
      const a = this.nextRand() * Math.PI * 2;
      const spd = 2.0 + this.nextRand() * 5.0 * intensity;
      const isSpark = i % 2 === 0;
      this.spawnParticle(
        x,
        y,
        z,
        Math.cos(a) * spd,
        2.2 + this.nextRand() * 4.5 * intensity,
        Math.sin(a) * spd,
        isSpark ? 0.55 : 0.85,
        isSpark ? 0.45 + this.nextRand() * 0.25 : 0.65 + this.nextRand() * 0.4,
        isSpark ? 'spark' : 'debris',
      );
    }
  }

  public update(params: {
    scene: THREE.Scene;
    hour: number;
    minute: number;
    weatherKind: WeatherKind;
    weatherIntensity: number;
    focusX: number;
    focusZ: number;
    isIndoors: boolean;
    dt: number;
    paused: boolean;
    carHeadlights?: { x: number; y: number; z: number; heading: number; on: boolean };
    nearestStreetLights?: ReadonlyArray<{ x: number; y: number; z: number }>;
  }): number {
    const { hour, minute, weatherKind, weatherIntensity, focusX, focusZ, isIndoors, dt, paused } =
      params;
    const tHour = hour + minute / 60;

    // Smooth day/night elevation & color curve
    const isNight = tHour < 5.5 || tHour >= 20.0;
    const isDawn = tHour >= 5.5 && tHour < 7.5;
    const isGolden = tHour >= 16.8 && tHour < 18.8;
    const isDusk = tHour >= 18.8 && tHour < 20.0;

    if (isNight) {
      this.skyClearColor.setHex(0x0c1629);
      this.fogTargetColor.setHex(0x101c33);
      this.sunLight.color.setHex(0x8aa8e8);
      this.sunLight.intensity = 0.55;
      this.hemiLight.color.setHex(0x3a4d70);
      this.hemiLight.groundColor.setHex(0x141b26);
      this.hemiLight.intensity = 0.52;
      this.ambientFloor.intensity = 0.36;
    } else if (isDawn) {
      const k = (tHour - 5.5) / 2.0;
      this.skyClearColor.setHex(0x323b5c).lerp(new THREE.Color(0xdfad8a), k);
      this.fogTargetColor.setHex(0x4f4e6d).lerp(new THREE.Color(0xe6be9e), k);
      this.sunLight.color.setHex(0xffc288);
      this.sunLight.intensity = 0.7 + k * 0.9;
      this.hemiLight.color.setHex(0xffdfc4);
      this.hemiLight.groundColor.setHex(0x444c40);
      this.hemiLight.intensity = 0.62;
      this.ambientFloor.intensity = 0.28;
    } else if (isGolden) {
      const k = (tHour - 16.8) / 2.0;
      this.skyClearColor.setHex(0x7fb5df).lerp(new THREE.Color(0xe08d58), k);
      this.fogTargetColor.setHex(0xb9cde0).lerp(new THREE.Color(0xdfa176), k);
      this.sunLight.color.setHex(0xffbe76);
      this.sunLight.intensity = 1.65;
      this.hemiLight.color.setHex(0xffe1bd);
      this.hemiLight.groundColor.setHex(0x564638);
      this.hemiLight.intensity = 0.68;
      this.ambientFloor.intensity = 0.24;
    } else if (isDusk) {
      const k = (tHour - 18.8) / 1.2;
      this.skyClearColor.setHex(0xd47e56).lerp(new THREE.Color(0x121d36), k);
      this.fogTargetColor.setHex(0xaa7362).lerp(new THREE.Color(0x152238), k);
      this.sunLight.color.setHex(0xff9d73).lerp(new THREE.Color(0x88a2dc), k);
      this.sunLight.intensity = 1.15 - k * 0.6;
      this.hemiLight.color.setHex(0x766c91).lerp(new THREE.Color(0x3a4d70), k);
      this.hemiLight.groundColor.setHex(0x1f2530);
      this.hemiLight.intensity = 0.55;
      this.ambientFloor.intensity = 0.34;
    } else {
      this.skyClearColor.setHex(0x87c2ea);
      this.fogTargetColor.setHex(0xbcd9ec);
      this.sunLight.color.setHex(0xfff7e4);
      this.sunLight.intensity = 1.85;
      this.hemiLight.color.setHex(0xdcedff);
      this.hemiLight.groundColor.setHex(0x4b6340);
      this.hemiLight.intensity = 0.78;
      this.ambientFloor.intensity = 0.24;
    }

    // Weather mood modulation
    const weatherDim =
      weatherKind === 'storm'
        ? 0.58
        : weatherKind === 'rain'
          ? 0.74
          : weatherKind === 'overcast'
            ? 0.85
            : 1.0;
    this.sunLight.intensity *= weatherDim;
    if (weatherKind === 'rain' || weatherKind === 'storm' || weatherKind === 'overcast') {
      const stormGray = new THREE.Color(weatherKind === 'storm' ? 0x384352 : 0x7b8b9c);
      this.skyClearColor.lerp(stormGray, weatherKind === 'storm' ? 0.65 : 0.45);
      this.fogTargetColor.lerp(stormGray, weatherKind === 'storm' ? 0.65 : 0.48);
    }

    // Storm lightning flash (frozen when paused)
    if (weatherKind === 'storm' && !paused) {
      this.lightningTimer -= dt;
      if (this.lightningTimer <= 0) {
        this.lightningFlash = 1.0;
        this.lightningTimer = 6.0 + this.nextRand() * 10.0;
      }
      if (this.lightningFlash > 0) {
        this.lightningFlash = Math.max(0, this.lightningFlash - dt * 3.8);
      }
    } else if (weatherKind !== 'storm') {
      this.lightningFlash = 0;
    }

    if (this.lightningFlash > 0) {
      this.skyClearColor.lerp(new THREE.Color(0xeef6ff), this.lightningFlash * 0.65);
      this.sunLight.intensity += this.lightningFlash * 2.2;
    }

    params.scene.background = this.skyClearColor;
    this.fog.color.copy(this.fogTargetColor);
    this.fog.density =
      weatherKind === 'storm'
        ? 0.0095
        : weatherKind === 'rain'
          ? 0.0072
          : isNight
            ? 0.0052
            : 0.0024;

    // Position sun/moon snapped to exact shadow texel grid around player to eliminate shimmering & acne
    const sunArc = ((tHour - 6) / 12) * Math.PI;
    const elev = isNight ? 0.55 : Math.max(0.28, Math.sin(sunArc) * 1.15);
    const sx = isNight ? -18 : Math.cos(sunArc) * 34;
    const sz = isNight ? -22 : 22;
    const texelSize = (36 * 2) / Math.max(1, this.sunLight.shadow.mapSize.x);
    const fx = Math.round(focusX / texelSize) * texelSize;
    const fz = Math.round(focusZ / texelSize) * texelSize;
    this.sunLight.position.set(fx + sx, elev * 42, fz + sz);
    this.sunLight.target.position.set(fx, 0, fz);
    this.sunLight.target.updateMatrixWorld();

    // Update car headlight spotlights
    const hl = params.carHeadlights;
    if (hl && hl.on) {
      const cosH = Math.cos(hl.heading);
      const sinH = Math.sin(hl.heading);
      const rx = -sinH;
      const rz = cosH;
      const nightBoost = isNight || isDusk ? 4.5 : 1.6;
      this.headlightLeft.visible = true;
      this.headlightRight.visible = true;
      this.headlightLeft.intensity = nightBoost;
      this.headlightRight.intensity = nightBoost;
      this.headlightLeft.position.set(hl.x + cosH * 2.05 - rx * 0.65, 0.85, hl.z + sinH * 2.05 - rz * 0.65);
      this.headlightRight.position.set(hl.x + cosH * 2.05 + rx * 0.65, 0.85, hl.z + sinH * 2.05 + rz * 0.65);
      this.headlightLeftTarget.position.set(hl.x + cosH * 14 - rx * 0.5, 0.0, hl.z + sinH * 14 - rz * 0.5);
      this.headlightRightTarget.position.set(hl.x + cosH * 14 + rx * 0.5, 0.0, hl.z + sinH * 14 + rz * 0.5);
      this.headlightLeftTarget.updateMatrixWorld();
      this.headlightRightTarget.updateMatrixWorld();
    } else {
      this.headlightLeft.visible = false;
      this.headlightRight.visible = false;
    }

    // Update pooled streetlights
    const lightsOn = isNight || isDusk || weatherKind === 'storm' || weatherKind === 'rain';
    const candidates = params.nearestStreetLights ?? [];
    for (let i = 0; i < this.streetLightPool.length; i += 1) {
      const pl = this.streetLightPool[i]!;
      const c = candidates[i];
      if (lightsOn && c) {
        pl.visible = true;
        pl.position.set(c.x, c.y, c.z);
        pl.intensity = isNight ? 14 : 6;
      } else {
        pl.visible = false;
      }
    }

    // Rain streaks
    const raining = (weatherKind === 'rain' || weatherKind === 'storm') && !isIndoors;
    this.rainLines.visible = raining;
    if (raining) {
      const stepDt = paused ? 0 : dt;
      const posAttr = this.rainLines.geometry.getAttribute('position') as THREE.BufferAttribute;
      for (let i = 0; i < RAIN_COUNT; i += 1) {
        const base = i * 6;
        let x = this.rainPositions[base]!;
        let y = this.rainPositions[base + 1]!;
        let z = this.rainPositions[base + 2]!;
        y -= this.rainSpeeds[i]! * stepDt * (0.7 + weatherIntensity * 0.6);
        if (y < 0 || Math.abs(x - focusX) > 26 || Math.abs(z - focusZ) > 26) {
          x = focusX + (this.nextRand() - 0.5) * 44;
          y = 14 + this.nextRand() * 8;
          z = focusZ + (this.nextRand() - 0.5) * 44;
        }
        this.rainPositions[base] = x;
        this.rainPositions[base + 1] = y;
        this.rainPositions[base + 2] = z;
        this.rainPositions[base + 3] = x - 0.08;
        this.rainPositions[base + 4] = y - 0.92;
        this.rainPositions[base + 5] = z;
      }
      posAttr.needsUpdate = true;
    }

    // Step world particles
    let dirty = false;
    const matArr = this.particleMesh.instanceMatrix.array as Float32Array;
    for (let i = 0; i < MAX_WORLD_PARTICLES; i += 1) {
      const s = this.particleSlots[i]!;
      if (!s.active) continue;
      if (!paused) {
        s.life += dt;
        if (s.life >= s.maxLife) {
          s.active = false;
          this.particleDummy.position.set(0, -100, 0);
          this.particleDummy.scale.set(0, 0, 0);
          this.particleDummy.updateMatrix();
          this.particleMesh.setMatrixAt(i, this.particleDummy.matrix);
          dirty = true;
          continue;
        }
        const mOff = i * 16;
        let px = matArr[mOff + 12]!;
        let py = matArr[mOff + 13]!;
        let pz = matArr[mOff + 14]!;
        if (s.kind === 'smoke') {
          s.vy += 0.35 * dt;
          s.vx *= Math.exp(-1.5 * dt);
          s.vz *= Math.exp(-1.5 * dt);
        } else {
          s.vy -= 9.5 * dt;
        }
        px += s.vx * dt;
        py = Math.max(0.05, py + s.vy * dt);
        pz += s.vz * dt;
        const frac = s.life / s.maxLife;
        const curSize = s.kind === 'smoke' ? s.size * (1 + frac * 2.2) : s.size * (1 - frac * 0.75);
        this.particleDummy.position.set(px, py, pz);
        this.particleDummy.scale.set(curSize, curSize, curSize);
        this.particleDummy.updateMatrix();
        this.particleMesh.setMatrixAt(i, this.particleDummy.matrix);
        dirty = true;
      }
    }
    if (dirty) {
      this.particleMesh.instanceMatrix.needsUpdate = true;
    }

    return lightsOn ? 1 : 0;
  }

  public dispose(): void {
    this.rainLines.geometry.dispose();
    (this.rainLines.material as THREE.Material).dispose();
    this.particleMesh.geometry.dispose();
    (this.particleMesh.material as THREE.Material).dispose();
  }
}
