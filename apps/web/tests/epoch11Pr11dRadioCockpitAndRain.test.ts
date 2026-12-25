import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { GameEngine, createDefaultCarState } from '@precious/core';
import { RadioAuroraSynth } from '../src/audio/radioSynth';
import { ProceduralSoundEngine } from '../src/audio/soundEngine';
import { createCarCockpitRig3D } from '../src/engine3d/cockpitRig3d';
import {
  RAIN_MIN_CAM_DIST_DEFAULT,
  RAIN_MIN_CAM_DIST_FP_CAR,
  WetWeather3D,
} from '../src/engine3d/wetWeather3d';
import { createSkyMood } from '../src/engine3d/skyDome3d';
import {
  loadRadioEnabled,
  saveRadioEnabled,
  type StorageLike,
} from '../src/storage/uiPrefsStorage';

function createMemoryStorage(): StorageLike {
  const map = new Map<string, string>();
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => {
      map.set(k, v);
    },
    removeItem: (k) => {
      map.delete(k);
    },
  };
}

function createFakeAudioContext() {
  const mockParam = () => ({
    value: 0,
    setValueAtTime: vi.fn(),
    linearRampToValueAtTime: vi.fn(),
    exponentialRampToValueAtTime: vi.fn(),
    setTargetAtTime: vi.fn(),
  });
  const makeNode = () => ({
    connect: vi.fn(),
    disconnect: vi.fn(),
    gain: mockParam(),
    frequency: mockParam(),
    Q: mockParam(),
    threshold: mockParam(),
    knee: mockParam(),
    ratio: mockParam(),
    attack: mockParam(),
    release: mockParam(),
    type: 'sine',
    curve: null,
    buffer: null,
    loop: false,
    start: vi.fn(),
    stop: vi.fn(),
  });
  const makeBuffer = (channels: number, length: number) => {
    const channelData = Array.from({ length: channels }, () => new Float32Array(length));
    return {
      numberOfChannels: channels,
      length,
      getChannelData: (ch: number) => channelData[ch]!,
    };
  };
  return {
    state: 'running' as AudioContextState,
    currentTime: 10,
    sampleRate: 48000,
    destination: makeNode(),
    createGain: vi.fn(() => makeNode()),
    createBiquadFilter: vi.fn(() => makeNode()),
    createDynamicsCompressor: vi.fn(() => makeNode()),
    createOscillator: vi.fn(() => makeNode()),
    createBufferSource: vi.fn(() => makeNode()),
    createWaveShaper: vi.fn(() => makeNode()),
    createConvolver: vi.fn(() => makeNode()),
    createStereoPanner: vi.fn(() => makeNode()),
    createBuffer: vi.fn((ch: number, len: number) => makeBuffer(ch, len)),
    resume: vi.fn(async () => {}),
    suspend: vi.fn(async () => {}),
    close: vi.fn(async () => {}),
  };
}

describe('Epoch 11 PR 11D: rain clip, cockpit polish, radio synth & audio hooks', () => {
  it('adds uMinCamDist near-camera fade/collapse to RAIN_VERT and toggles 2.1m in 1P cockpit vs 1.05m outside', () => {
    const scene = new THREE.Scene();
    const wet = new WetWeather3D(scene, false);
    try {
      const vert = wet.getRainVertexShader();
      expect(vert).toContain('uniform float uMinCamDist;');
      expect(vert).toContain('length(cameraPosition - center)');
      expect(vert).toContain('smoothstep(uMinCamDist, uMinCamDist + 0.9, camDist)');
      expect(vert).toContain('vAlphaSeed =');
      expect(vert).toContain('nearFade < 0.005');
      expect(vert).toContain('vec4(2.0, 2.0, 2.0, 1.0)');

      const skyMood = createSkyMood();
      wet.update({
        weatherKind: 'storm',
        weatherIntensity: 1,
        simTime: 1,
        dt: 0.016,
        paused: false,
        isIndoors: false,
        isFpCar: false,
        focusX: 0,
        focusZ: 0,
        skyMood,
        lightningFlash: 0,
      });
      expect(wet.getRainMinCamDist()).toBeCloseTo(RAIN_MIN_CAM_DIST_DEFAULT, 4);
      expect(RAIN_MIN_CAM_DIST_DEFAULT).toBeCloseTo(1.05, 4);

      wet.update({
        weatherKind: 'storm',
        weatherIntensity: 1,
        simTime: 1.1,
        dt: 0.016,
        paused: false,
        isIndoors: false,
        isFpCar: true,
        focusX: 0,
        focusZ: 0,
        skyMood,
        lightningFlash: 0,
      });
      expect(wet.getRainMinCamDist()).toBeCloseTo(RAIN_MIN_CAM_DIST_FP_CAR, 4);
      expect(RAIN_MIN_CAM_DIST_FP_CAR).toBeCloseTo(2.1, 4);
    } finally {
      wet.dispose(scene);
    }
  });

  it('tightens watch strap/wrist facets, syncs portrait right cuff scale, and quantizes FM 98.7 equalizer on simTime', () => {
    const rig = createCarCockpitRig3D();
    try {
      const car = createDefaultCarState(10, 12, 0, true, 'road');
      rig.update(car, 80, 90, 'clear', 1.0, true, { isPortrait: true });
      const arm = rig.getArmContinuityState();
      expect(arm.watchStrapRadius).toBeCloseTo(0.0214, 4);
      expect(arm.wristRadialSegments).toBe(16);
      expect(arm.rightCuffScaleX).toBeCloseTo(0.035 / 0.041, 4);
      expect(arm.leftGapM).toBeLessThan(0.005);
      expect(arm.rightGapM).toBeLessThan(0.005);

      // Equalizer off vs quantized 6Hz steps strictly driven by simTime
      expect(rig.getInfotainmentState().lastInfoKey.endsWith('-off')).toBe(true);
      rig.setRadioPlaying(true);
      rig.update(car, 80, 90, 'clear', 1.0, true, { isPortrait: false });
      expect(rig.getInfotainmentState().radioPlaying).toBe(true);
      expect(rig.getInfotainmentState().lastInfoKey.endsWith('-6')).toBe(true);
      // Same simTime freezes key (INV-SIM-01)
      rig.update(car, 80, 90, 'clear', 1.05, true, { isPortrait: false });
      expect(rig.getInfotainmentState().lastInfoKey.endsWith('-6')).toBe(true);
      // Next 1/6s step advances equalizer key
      rig.update(car, 80, 90, 'clear', 1.2, true, { isPortrait: false });
      expect(rig.getInfotainmentState().lastInfoKey.endsWith('-7')).toBe(true);
    } finally {
      rig.dispose();
    }
  });

  it('defaults precious:radioEnabled strictly to false and parses raw === "true"', () => {
    const store = createMemoryStorage();
    expect(loadRadioEnabled(store)).toBe(false);
    store.setItem('precious:radioEnabled', '1');
    expect(loadRadioEnabled(store)).toBe(false);
    store.setItem('precious:radioEnabled', 'yes');
    expect(loadRadioEnabled(store)).toBe(false);
    expect(saveRadioEnabled(true, store)).toBe(true);
    expect(loadRadioEnabled(store)).toBe(true);
    expect(saveRadioEnabled(false, store)).toBe(true);
    expect(loadRadioEnabled(store)).toBe(false);
  });

  it('mutes RadioAuroraSynth promptly when paused and fires hospital chime, curbBumpSeq, and cargoRattle hooks', () => {
    const fakeCtx = createFakeAudioContext();
    const outGain = fakeCtx.createGain();
    const noises = {
      white: fakeCtx.createBuffer(1, 1024),
      pink: fakeCtx.createBuffer(1, 1024),
      brown: fakeCtx.createBuffer(1, 1024),
    };
    const radio = new RadioAuroraSynth(
      fakeCtx as unknown as AudioContext,
      noises as unknown as { white: AudioBuffer; pink: AudioBuffer; brown: AudioBuffer },
      outGain as unknown as AudioNode,
    );
    radio.sync(0.016, true, true, false);
    expect(radio.getMetrics().active).toBe(true);
    expect(radio.getMetrics().chordsPlayed).toBe(1);
    radio.sync(0.016, true, true, true);
    expect(radio.getMetrics().active).toBe(false);
    expect(radio.getMetrics().gainTarget).toBe(0);
    radio.destroy();

    const prevWindow = (globalThis as { window?: unknown }).window;
    (globalThis as { window?: unknown }).window = {
      AudioContext: function MockAudioContext() {
        return fakeCtx;
      },
    };
    const sound = new ProceduralSoundEngine();
    try {
      sound.unlock();
      const engine = new GameEngine({ seed: 'pr11d-audio-hooks', enableRandomEvents: false });
      const snap1 = engine.getSnapshot();
      snap1.car.inCar = true;
      snap1.player.consciousness = 'awake';
      sound.sync(snap1, 0.016, 'road', { radioEnabled: true });
      expect(sound.getAudioDebugMetrics().radio?.active).toBe(true);

      // Curb bump via curbBumpSeq + cargo rattle via lastCargoJolt.seq
      const snap2 = engine.getSnapshot();
      snap2.car.inCar = true;
      snap2.car.curbBumpSeq = 1;
      snap2.car.curbBumpSpeed = 5.4;
      snap2.lastCargoJolt = { loss: 1.5, integrity: 98.5, seq: 1 };
      sound.sync(snap2, 0.05, 'sidewalk', { radioEnabled: true });
      expect(sound.getAudioDebugMetrics().events.curbBumps).toBe(1);
      expect(sound.getAudioDebugMetrics().events.cargoRattles).toBe(1);

      // Hospital recovery transition triggers chime even while activeDialogue pauses the frame!
      const snapHospital = engine.getSnapshot();
      snapHospital.player.consciousness = 'hospital_recovery';
      snapHospital.activeDialogue = {
        npcId: 'doctor',
        personaId: 'doctor',
        npcName: 'Dr. Mendes',
        npcOccupation: 'Médico',
        npcProfile: 'pragmatico',
        npcProfileLabel: 'Pragmático',
        npcAge: 42,
        npcText: 'Você desmaiou e já está estável.',
        turn: 1,
        options: [],
      };
      sound.sync(snapHospital, 0.016, 'floor_tile', { radioEnabled: true });
      expect(sound.getAudioDebugMetrics().events.hospitalChimes).toBe(1);
      expect(sound.getAudioDebugMetrics().radio?.active).toBe(false);
    } finally {
      sound.destroy();
      (globalThis as { window?: unknown }).window = prevWindow;
    }
  });
});
