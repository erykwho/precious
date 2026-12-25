import type {
  Chunk,
  CityId,
  TileKind,
  VehicleTierId,
  WeatherKind,
} from '@precious/core';
import type { AudioVolumes } from '../storage/uiPrefsStorage';

export type FootstepSurface =
  | 'asphalt'
  | 'concrete'
  | 'grass'
  | 'wood'
  | 'tile'
  | 'carpet'
  | 'gravel';

export type AcousticSpace = 'outdoor' | 'cabin_3p' | 'cabin_1p' | 'indoor';

export type AudioCameraMode = 'isometric' | 'third_person' | 'first_person';

export interface AudioSceneContext {
  lightningFlash?: number;
  wetness?: number;
  cameraMode?: AudioCameraMode;
  cameraForward?: { x: number; y: number };
  /** Exact wiper blade direction (-1 | 0 | 1) from computeWiperSweepState in 1P Cockpit rain/storm */
  wiperDirection?: number;
}

export interface AudioSyncContext {
  isPaused?: boolean;
  menuOpen?: boolean;
  transitionActive?: boolean;
  visibleChunks?: ReadonlyArray<Chunk>;
  sceneContext?: AudioSceneContext;
  surfaceTile?: TileKind | null;
  radioEnabled?: boolean;
}

export interface NoiseBuffers {
  white: AudioBuffer;
  pink: AudioBuffer;
  brown: AudioBuffer;
}

export interface OcclusionPreset {
  ambienceCutoffHz: number;
  reverbWet: number;
  exteriorGain: number;
  vehicleCutoffHz: number;
}

export interface VehicleAudioProfile {
  tierId: VehicleTierId;
  idleHz: number;
  redlineHz: number;
  harm3Ratio: number;
  drive: number;
  exhaustBaseHz: number;
  exhaustSpanHz: number;
  cabinCutoffHz: number;
  hornLowHz: number;
  hornHighHz: number;
}

export interface ResolvedSurfaceContext {
  surface: FootstepSurface;
  isForest: boolean;
  isHighwayShoulder: boolean;
  isNearPuddle: boolean;
  nearestWaterDistTiles: number;
  nearestHydrantDistTiles: number;
}

export interface AudioDebugCounters {
  footsteps: number;
  wetFootsteps: number;
  collisions: number;
  glassShatters: number;
  curbBumps: number;
  horns: number;
  turnTicks: number;
  wiperSwishes: number;
  thunderStrikes: number;
  passingTraffic: number;
  doorEvents: number;
  uiClicks: number;
  uiOpens: number;
  uiCloses: number;
  pageTurns: number;
  purchases: number;
  incomes?: number;
  levelUps?: number;
  cargoRattles?: number;
  hospitalChimes?: number;
  heartbeats: number;
}

export interface VehicleEngineMetrics {
  running: boolean;
  vehicleTierId: VehicleTierId;
  rpm: number;
  rpmNormalized: number;
  gearIndex: number;
  engineLoad: number;
  fundamentalHz: number;
  exhaustCutoffHz: number;
  gainTarget: number;
  sputtering: boolean;
  misfireActive: boolean;
  shiftingCutActive: boolean;
  turnSignalActive: boolean;
  hazardActive: boolean;
}

export interface VehicleSkidMetrics {
  dryGainTarget: number;
  wetGainTarget: number;
  gravelGainTarget: number;
  maxSkidIntensity: number;
  roadWetness: number;
}

export interface AmbienceMetrics {
  cityId: CityId | null;
  weatherKind: WeatherKind;
  rainOutdoorGain: number;
  rainCabinGain: number;
  rainIndoorGain: number;
  rainCutoffHz: number;
  breezeGain: number;
  surfGain: number;
  waterGain: number;
  hydrantGain: number;
  thunderPending: boolean;
  lastThunderDelaySec: number | null;
}

export interface AudioSignalMetrics {
  contextState: AudioContextState | 'uninitialized';
  masterRms: number;
  masterPeak: number;
  activeLoops: string[];
}

export interface AudioEngineMetrics {
  initialized: boolean;
  contextState: AudioContextState | 'uninitialized';
  enabled: boolean;
  isPaused: boolean;
  acousticSpace: AcousticSpace;
  lifeSeed: string | null;
  volumes: AudioVolumes;
  masterGainTarget: number;
  pauseGateGainTarget: number;
  occlusionCutoffHz: number;
  vehicleOcclusionCutoffHz: number;
  reverbWetTarget: number;
  activeOneShotCount: number;
  totalPersistentNodes: number;
  engine: VehicleEngineMetrics;
  skids: VehicleSkidMetrics;
  ambience: AmbienceMetrics;
  radio?: {
    enabled: boolean;
    active: boolean;
    gainTarget: number;
    chordIndex: number;
    chordsPlayed: number;
  };
  signal: AudioSignalMetrics;
  events: AudioDebugCounters;
  cooldowns: {
    crashCooldownRemaining: number;
    hornActive: boolean;
    highestSeenCollisionId: number;
    activeCollisionIdCount: number;
  };
}

export type CarActionSoundKind = 'refuel' | 'repair' | 'trunk';

export function createEmptyAudioCounters(): AudioDebugCounters {
  return {
    footsteps: 0,
    wetFootsteps: 0,
    collisions: 0,
    glassShatters: 0,
    curbBumps: 0,
    horns: 0,
    turnTicks: 0,
    wiperSwishes: 0,
    thunderStrikes: 0,
    passingTraffic: 0,
    doorEvents: 0,
    uiClicks: 0,
    uiOpens: 0,
    uiCloses: 0,
    pageTurns: 0,
    purchases: 0,
    incomes: 0,
    levelUps: 0,
    cargoRattles: 0,
    hospitalChimes: 0,
    heartbeats: 0,
  };
}
