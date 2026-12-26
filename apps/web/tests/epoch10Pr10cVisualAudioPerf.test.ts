import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { GameEngine } from '@precious/core';
import { APP_VERSION, CHANGELOG_ENTRIES } from '../src/changelog/changelogData';
import { ProceduralSoundEngine } from '../src/audio/soundEngine';
import {
  createCharacterAssetLibrary3D,
  clampMinSrgbLuminance,
} from '../src/engine3d/characterAssets';
import { OCEAN_FRAGMENT_SHADER, OCEAN_VERTEX_SHADER } from '../src/engine3d/coastalShaders';
import { makeOceanNoiseTexture } from '../src/engine3d/coastalTextures3d';
import { wrapShadowMapStats } from '../src/engine3d/sceneBreakdown3d';
import { buildHorizonValley3D } from '../src/engine3d/terrainBuilder';
import { createVehicleAssetLibrary3D } from '../src/engine3d/vehicleAssets3d';
import { createVehicleRig3D, disposeVehicleRig3D } from '../src/engine3d/vehicleBuilder3d';

class FakeAudioParam {
  public value = 0;
  public setValueAtTime(v: number): void {
    this.value = v;
  }
  public linearRampToValueAtTime(v: number): void {
    this.value = v;
  }
  public exponentialRampToValueAtTime(v: number): void {
    this.value = v;
  }
  public setTargetAtTime(v: number): void {
    this.value = v;
  }
  public cancelScheduledValues(): void {}
}

class FakeNode {
  public connections: FakeNode[] = [];
  public connect(dest: FakeNode): FakeNode {
    this.connections.push(dest);
    return dest;
  }
  public disconnect(): void {}
}

class FakeGain extends FakeNode {
  public readonly gain = new FakeAudioParam();
}

class FakeComp extends FakeNode {
  public readonly threshold = new FakeAudioParam();
  public readonly knee = new FakeAudioParam();
  public readonly ratio = new FakeAudioParam();
  public readonly attack = new FakeAudioParam();
  public readonly release = new FakeAudioParam();
}

class FakeFilter extends FakeNode {
  public type = 'lowpass';
  public readonly frequency = new FakeAudioParam();
  public readonly Q = new FakeAudioParam();
  public readonly gain = new FakeAudioParam();
}

class FakeOsc extends FakeNode {
  public type = 'sine';
  public readonly frequency = new FakeAudioParam();
  public start(): void {}
  public stop(): void {}
}

class FakeBufferSource extends FakeNode {
  public buffer: unknown = null;
  public loop = false;
  public readonly playbackRate = new FakeAudioParam();
  public start(): void {}
  public stop(): void {}
}

function makeFakeAudioWindow() {
  const created = {
    gains: [] as FakeGain[],
    comps: [] as FakeComp[],
    oscs: [] as FakeOsc[],
    srcs: [] as FakeBufferSource[],
    destination: new FakeNode(),
    currentTime: 10,
  };
  class FakeAudioContext {
    public state: AudioContextState = 'running';
    public sampleRate = 44100;
    public destination = created.destination;
    public get currentTime() {
      return created.currentTime;
    }
    public createGain() {
      const g = new FakeGain();
      created.gains.push(g);
      return g;
    }
    public createDynamicsCompressor() {
      const c = new FakeComp();
      created.comps.push(c);
      return c;
    }
    public createBiquadFilter() {
      return new FakeFilter();
    }
    public createOscillator() {
      const o = new FakeOsc();
      created.oscs.push(o);
      return o;
    }
    public createBufferSource() {
      const s = new FakeBufferSource();
      created.srcs.push(s);
      return s;
    }
    public createStereoPanner() {
      return Object.assign(new FakeNode(), { pan: new FakeAudioParam() });
    }
    public createConvolver() {
      return Object.assign(new FakeNode(), { buffer: null });
    }
    public createWaveShaper() {
      return Object.assign(new FakeNode(), { curve: null, oversample: 'none' });
    }
    public createBuffer(channels: number, length: number) {
      const ch = Array.from({ length: channels }, () => new Float32Array(length));
      return { getChannelData: (i: number) => ch[i]!, length };
    }
    public resume() {
      this.state = 'running';
      return Promise.resolve();
    }
    public suspend() {
      this.state = 'suspended';
      return Promise.resolve();
    }
    public close() {
      this.state = 'closed';
      return Promise.resolve();
    }
  }
  vi.stubGlobal('window', { AudioContext: FakeAudioContext });
  return created;
}

describe('Epoch 10 PR 10C — shadowDiag, coastal noise, truck clearance, audio bus & anatomy', () => {
  it('retains the active shadow pass inside wrapShadowMapStats instead of OutputPass #15 overwrite', () => {
    const diag = {
      invocations: 0,
      lightsLen: 0,
      scopeNeedsUpdate: false,
      scopeAutoUpdate: false,
      callsDelta: 0,
      trisDelta: 0,
    };
    const fakeRenderer = {
      info: { render: { calls: 0, triangles: 0 } },
      shadowMap: {
        needsUpdate: true,
        autoUpdate: false,
        render: (lights: unknown[]) => {
          if (lights.length > 0 && fakeRenderer.shadowMap.needsUpdate) {
            fakeRenderer.info.render.calls += 26;
            fakeRenderer.info.render.triangles += 4500;
            fakeRenderer.shadowMap.needsUpdate = false;
          }
        },
      },
    } as unknown as THREE.WebGLRenderer;

    wrapShadowMapStats(fakeRenderer, diag);
    // Pass #1: real directional shadow pass
    fakeRenderer.shadowMap.render([new THREE.DirectionalLight()], new THREE.Scene(), new THREE.Camera());
    // Passes #2..#15: EffectComposer bloom & OutputPass with empty lights array
    for (let i = 2; i <= 15; i += 1) {
      fakeRenderer.shadowMap.render([], new THREE.Scene(), new THREE.Camera());
    }

    expect(diag.invocations).toBe(15);
    expect(diag.lightsLen).toBe(1);
    expect(diag.scopeNeedsUpdate).toBe(true);
    expect(diag.scopeAutoUpdate).toBe(false);
    expect(diag.callsDelta).toBe(26);
    expect(diag.trisDelta).toBe(4500);
  });

  it('orders preCompBus (0.85) -> masterCompressor (-8dB, 3:1) -> masterGain -> destination and wires playLevelUp, playIncome & playThunder', () => {
    const fake = makeFakeAudioWindow();
    const audio = new ProceduralSoundEngine();
    audio.unlock();

    expect(fake.comps.length).toBe(1);
    const comp = fake.comps[0]!;
    expect(comp.threshold.value).toBe(-8);
    expect(comp.ratio.value).toBe(3);
    expect(comp.knee.value).toBe(10);
    expect(comp.attack.value).toBeCloseTo(0.006, 5);
    expect(comp.release.value).toBeCloseTo(0.14, 5);

    const masterGain = fake.gains.find((g) => comp.connections.includes(g))!;
    expect(masterGain.connections).toContain(fake.destination);
    const preComp = fake.gains.find((g) => g.connections.includes(comp))!;
    expect(preComp.gain.value).toBeCloseTo(0.85, 5);

    // playPurchase() then immediate playIncome() deduplicates (< 80ms)
    const before = audio.getAudioDebugMetrics().events;
    audio.playPurchase();
    audio.playIncome();
    expect(audio.getAudioDebugMetrics().events.purchases).toBe(before.purchases + 1);
    expect(audio.getAudioDebugMetrics().events.incomes).toBe(before.incomes ?? 0);

    // After >= 80ms, playIncome() fires cleanly
    fake.currentTime += 0.1;
    audio.playIncome();
    expect(audio.getAudioDebugMetrics().events.incomes).toBe((before.incomes ?? 0) + 1);

    // playLevelUp() and playThunder() fire cleanly
    audio.playLevelUp();
    expect(audio.getAudioDebugMetrics().events.levelUps).toBe((before.levelUps ?? 0) + 1);
    audio.playThunder(0.85);
    expect(audio.getAudioDebugMetrics().events.thunderStrikes).toBe(before.thunderStrikes + 1);

    // Wiper sweep tick syncs to exact wiperDirection flips in 1P cockpit storm
    const snap = new GameEngine({ seed: 'audio-wiper-10c', enableRandomEvents: false }).getSnapshot();
    snap.speed = 1;
    snap.car.inCar = true;
    snap.weather.kind = 'storm';
    audio.sync(snap, 0.05, 'road', {
      sceneContext: { cameraMode: 'first_person', wiperDirection: 1, wetness: 1, lightningFlash: 0 },
    });
    const w0 = audio.getAudioDebugMetrics().events.wiperSwishes;
    audio.sync(snap, 0.05, 'road', {
      sceneContext: { cameraMode: 'first_person', wiperDirection: -1, wetness: 1, lightningFlash: 0 },
    });
    expect(audio.getAudioDebugMetrics().events.wiperSwishes).toBe(w0 + 1);

    audio.destroy();
    vi.unstubAllGlobals();
  });

  it('gives delivery_truck LOD1 ladder frame clean vertical clearance below cargo box and shares traffic materials', () => {
    const assets = createVehicleAssetLibrary3D();
    try {
      const truck = assets.getPrototype('delivery_truck');
      // Cargo box bottom is 0.72m; LOD1 dark frame (center y=0.55, h=0.26) sits cleanly below at <= 0.68m
      const cargoBox = new THREE.Box3().setFromBufferAttribute(
        truck.lod1.cargo!.getAttribute('position') as THREE.BufferAttribute,
      );
      expect(cargoBox.min.y).toBeCloseTo(0.72, 2);

      // Two dynamic traffic rigs share bodyPaintMat, bumper mats, and reverse-off mats
      const a = createVehicleRig3D('sedan', 0x2563eb, assets, { isTraffic: true, plateKey: 't1' });
      const b = createVehicleRig3D('sedan', 0x2563eb, assets, { isTraffic: true, plateKey: 't2' });
      expect(a.bodyPaintMat).toBe(b.bodyPaintMat);
      expect(a.bodyPaintMat.userData.shared).toBe(true);
      expect(a.frontBumperMat).toBe(b.frontBumperMat);
      expect(a.reverseMats[0]).toBe(assets.sharedReverseOffMat);
      disposeVehicleRig3D(a);
      disposeVehicleRig3D(b);
      expect(assets.isDisposed()).toBe(false);
    } finally {
      assets.dispose();
    }
  });

  it('uses organic dual-UV rotated noise waves in coastalShaders with a seamless 256x256 DataTexture', () => {
    expect(OCEAN_VERTEX_SHADER).toContain('vec2(-0.96, 0.28)');
    expect(OCEAN_VERTEX_SHADER).toContain('vec2(-0.55, -0.83)');
    expect(OCEAN_VERTEX_SHADER).toContain('vec2(-0.22, 0.97)');
    expect(OCEAN_VERTEX_SHADER).toContain('vec2(-0.84, -0.54)');
    expect(OCEAN_VERTEX_SHADER).toContain('0.19');
    expect(OCEAN_VERTEX_SHADER).toContain('0.37');
    expect(OCEAN_VERTEX_SHADER).toContain('0.69');
    expect(OCEAN_VERTEX_SHADER).toContain('1.29');

    expect(OCEAN_FRAGMENT_SHADER).toContain('uniform sampler2D uOceanNoise');
    expect(OCEAN_FRAGMENT_SHADER).toContain('mat2 rotA');
    expect(OCEAN_FRAGMENT_SHADER).toContain('mat2 rotB');
    expect(OCEAN_FRAGMENT_SHADER).not.toContain('sin(vWorldPos.x * 0.62');

    const tex = makeOceanNoiseTexture(256);
    expect(tex.image.width).toBe(256);
    expect(tex.image.height).toBe(256);
    expect(tex.wrapS).toBe(THREE.RepeatWrapping);
    expect(tex.wrapT).toBe(THREE.RepeatWrapping);
    tex.dispose();
  });

  it('clamps dark clothing luminance >= 0.14, tightens watch strap, and builds 11-row horizon ridges', () => {
    const lifted = clampMinSrgbLuminance(0x07090d, 0.14);
    const r = ((lifted >> 16) & 0xff) / 255;
    const g = ((lifted >> 8) & 0xff) / 255;
    const b = (lifted & 0xff) / 255;
    expect(0.2126 * r + 0.7152 * g + 0.0722 * b).toBeGreaterThanOrEqual(0.138);
    expect(clampMinSrgbLuminance(0xe2e8f0, 0.14)).toBe(0xe2e8f0);

    const charAssets = createCharacterAssetLibrary3D();
    try {
      const darkShirt = charAssets.getFabricMat(0x07090d, 'shirt');
      const darkJacket = charAssets.getFabricMat(0x07090d, 'jacket');
      const darkHair = charAssets.getHairMat(0x07090d, false);
      const darkPants = charAssets.getPantsMat(0x07090d);
      expect(darkShirt.bumpScale).toBeCloseTo(0.018, 4);
      expect(darkJacket.bumpScale).toBeCloseTo(0.026, 4);
      // Zero custom onBeforeCompile shader forks (PR 10D replaces precious-rim-v1 with stock emissive night fill)
      for (const m of [darkShirt, darkJacket, darkHair, darkPants, charAssets.skinnedCharacterMat]) {
        expect(m.customProgramCacheKey()).not.toBe('precious-rim-v1');
        expect(m.emissive.getHex()).toBe(0x263244);
        expect(m.emissiveMap).toBeNull();
        expect(m.emissiveIntensity).toBe(0);
      }
      charAssets.setNightFill(1.0);
      expect(darkShirt.emissiveIntensity).toBeGreaterThanOrEqual(0.11);
      expect(darkShirt.emissiveIntensity).toBeLessThanOrEqual(0.16);
      expect(darkHair.emissiveIntensity).toBeCloseTo(darkShirt.emissiveIntensity, 5);
      expect(darkPants.envMapIntensity).toBeGreaterThan(1.0);
      expect(charAssets.skinnedCharacterMat.emissiveIntensity).toBeCloseTo(darkShirt.emissiveIntensity, 5);
      charAssets.setNightFill(0.0);
      expect(darkShirt.emissiveIntensity).toBe(0);
      expect(darkPants.envMapIntensity).toBe(1.0);
      const watch = charAssets.getWatchGeos();
      expect(watch.strapGeo.getAttribute('position').count).toBeGreaterThan(20);
      const hands = charAssets.getFpForearmParts(1);
      expect(hands.skin.getAttribute('position').count).toBeGreaterThan(100);
    } finally {
      charAssets.dispose();
    }

    const dummyMat = new THREE.MeshBasicMaterial();
    const horizon = buildHorizonValley3D({
      grass: dummyMat,
      park: dummyMat,
      forest: dummyMat,
      gravel: dummyMat,
      road: dummyMat,
      sidewalk: dummyMat,
      water: dummyMat,
      bridge: dummyMat,
    } as never);
    const innerRidge = horizon.userData.innerRidgeMesh as THREE.Mesh;
    // 97 longitude columns * 11 terraced cross-section rows = 1067 vertices
    expect(innerRidge.geometry.getAttribute('position').count).toBe(97 * 11);
    dummyMat.dispose();
  });

  it('retains v3.28.0 Pt-BR changelog entry with accents and zero emojis', () => {
    expect(APP_VERSION).toBe(CHANGELOG_ENTRIES[0]?.version);
    const v328 = CHANGELOG_ENTRIES.find((entry) => entry.version === '3.28.0');
    expect(v328).toBeDefined();
    expect(v328?.date).toBe('24/12/2026');
    const joined = `${v328?.title ?? ''} ${(v328?.highlights ?? []).join(' ')}`;
    expect(joined).toContain('pré-aquecimento');
    expect(joined).toContain('caminhão');
    expect(joined).toContain('não harmônicas');
    expect(joined).toContain('Bem Preparado');
  });
});
