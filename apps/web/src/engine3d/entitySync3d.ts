import * as THREE from 'three';
import {
  CHUNK_SIZE,
  type Chunk,
  type GameSnapshot,
  type ParkedVehicleKind,
  type PlayerAppearance,
  type PlayerPosture,
  type TileKind,
  type VehicleSurface,
  type VehicleTierId,
  chunkKey,
  deriveNpcCharacterAppearance,
  getCityAtTile,
  getVehicleTierDef,
} from '@precious/core';
import {
  type BuiltBuilding3D,
  type InteriorLightAnchor,
  isUnderExteriorCanopy,
} from './buildingBuilder';
import type { AssetLoader3D } from './assetLoader3d';
import type { CharacterAssetLibrary3D } from './characterAssets';
import {
  type CharacterRig3D,
  createCharacterRig3D,
  disposeCharacterRig3D,
  getAppearanceKey,
  setCharacterRigLod,
  updateCharacterRig3D,
} from './characterBuilder3d';
import type { CachedChunk3D } from './chunkStreamPool3d';
import type { CoastalOcean3D } from './coastalOcean3d';
import type { LightingAtmosphere3D } from './lightingAtmosphere3d';
import {
  PARKED_CAR_SHADOW_DIST_SQ,
  RIG_CULL_DIST_SQ,
  resolveVehicleLod,
  shouldCullCoastalOcean,
} from './perfScheduler';
import type { BuiltRoadSystem } from './roadRibbonBuilder3d';
import type { SkyMood } from './skyDome3d';
import {
  type SkidMarkRibbonPool,
  getSkidRibbonGroundY,
  getSkidSurfaceFromTile,
} from './skidMarks3d';
import type { BuiltChunkStreetscape } from './streetscapeBuilder3d';
import {
  VEHICLE_SPECS,
  type VehicleAssetLibrary3D,
  cityIdToPlatePrefix,
} from './vehicleAssets3d';
import {
  type CarCockpitRig3D,
  type VehicleRig3D,
  createVehicleRig3D,
  disposeVehicleRig3D,
  setVehicleDriverAppearance,
  setVehicleRigLod,
  setVehicleShadowCasting,
} from './vehicleBuilder3d';
import { updateVehicleRig3D } from './vehicleBuilder3d';
import { tileToWorld3D, world3DToTile } from './worldCoords';

const MAX_APPEARANCE_CACHE_SIZE = 256;
/** Distance hysteresis for hiding tiny micro-accessories (glasses/trim) ONLY — NEVER freezes skeletal limb animation! */
export const NPC_DETAIL_FULL_ENTER_M = 28.0;
export const NPC_DETAIL_COMPACT_ENTER_M = 34.0;

export interface NpcAppearanceCacheEntry {
  age: number;
  skinHex: number;
  hairHex: number;
  shirtHex: number;
  pantsHex: number;
  accentHex: number;
  app: PlayerAppearance;
  key: string;
}

export function getCachedNpcAppearance(
  cache: Map<string, NpcAppearanceCacheEntry>,
  personaId: string,
  base: {
    skinHex: number;
    hairHex: number;
    shirtHex: number;
    pantsHex: number;
    accentHex: number;
  },
  age: number,
): { app: PlayerAppearance; key: string } {
  const cached = cache.get(personaId);
  if (
    cached &&
    cached.age === age &&
    cached.skinHex === base.skinHex &&
    cached.hairHex === base.hairHex &&
    cached.shirtHex === base.shirtHex &&
    cached.pantsHex === base.pantsHex &&
    cached.accentHex === base.accentHex
  ) {
    return cached;
  }
  const app = deriveNpcCharacterAppearance(personaId, base, age);
  const key = getAppearanceKey(app);
  const entry: NpcAppearanceCacheEntry = {
    age,
    skinHex: base.skinHex,
    hairHex: base.hairHex,
    shirtHex: base.shirtHex,
    pantsHex: base.pantsHex,
    accentHex: base.accentHex,
    app,
    key,
  };
  if (!cached && cache.size >= MAX_APPEARANCE_CACHE_SIZE) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) {
      cache.delete(oldest);
    }
  }
  cache.set(personaId, entry);
  return entry;
}

export function collectActiveSceneLightsAndLists(params: {
  chunkCache: Map<string, CachedChunk3D>;
  loadedChunksByKey: Map<string, Chunk>;
  snapshot: GameSnapshot;
  isShowcase: boolean;
  focusX: number;
  focusZ: number;
  streetLightCandidates: Array<{ x: number; y: number; z: number; dSq: number }>;
  interiorLightCandidates: Array<{ anchor: InteriorLightAnchor; dSq: number }>;
  allBuildings: BuiltBuilding3D[];
  allStreetscapes: BuiltChunkStreetscape[];
  activeInteriorLights: Array<{ x: number; y: number; z: number; distance: number; intensity: number }>;
}): { activeBuildingId: string | null; isNearPark: boolean } {
  const {
    chunkCache,
    loadedChunksByKey,
    snapshot,
    isShowcase,
    focusX,
    focusZ,
    streetLightCandidates,
    interiorLightCandidates,
    allBuildings,
    allStreetscapes,
    activeInteriorLights,
  } = params;

  streetLightCandidates.length = 0;
  interiorLightCandidates.length = 0;
  allBuildings.length = 0;
  allStreetscapes.length = 0;
  const activeBuildingId = isShowcase ? null : snapshot.player.currentBuildingId;

  for (const c of chunkCache.values()) {
    if (!c.inActiveWindow) continue;
    for (const b of c.buildings) {
      allBuildings.push(b);
      if (b.interiorLightAnchor && b.interiorLightAnchor.intensity > 0.001) {
        const isPlayerBldg = activeBuildingId === b.id;
        const dSq = isPlayerBldg
          ? -1
          : (b.interiorLightAnchor.x - focusX) ** 2 + (b.interiorLightAnchor.z - focusZ) ** 2;
        if (isPlayerBldg || dSq < 1296) {
          interiorLightCandidates.push({ anchor: b.interiorLightAnchor, dSq });
        }
      }
    }
    allStreetscapes.push(c.streetscape);
    for (const sl of c.streetscape.streetLights) {
      const dSq = (sl.x - focusX) ** 2 + (sl.z - focusZ) ** 2;
      if (dSq < 1800) {
        streetLightCandidates.push({ x: sl.x, y: sl.y, z: sl.z, dSq });
      }
    }
  }
  streetLightCandidates.sort((a, b) => a.dSq - b.dSq);
  interiorLightCandidates.sort((a, b) => a.dSq - b.dSq);
  activeInteriorLights.length = 0;
  const intCount = Math.min(3, interiorLightCandidates.length);
  for (let i = 0; i < intCount; i += 1) {
    const a = interiorLightCandidates[i]!.anchor;
    activeInteriorLights.push({
      x: a.x,
      y: a.y,
      z: a.z,
      distance: a.distance,
      intensity: a.intensity,
    });
  }

  // Check proximity to park/forest tiles for night fireflies
  const fTx = Math.floor((snapshot.car.inCar ? snapshot.car.x : snapshot.player.x) + 0.5);
  const fTy = Math.floor((snapshot.car.inCar ? snapshot.car.y : snapshot.player.y) + 0.5);
  const fCx = Math.floor(fTx / CHUNK_SIZE);
  const fCy = Math.floor(fTy / CHUNK_SIZE);
  const fChunk = loadedChunksByKey.get(chunkKey(fCx, fCy));
  let isNearPark = false;
  if (fChunk) {
    const flx = fTx - fCx * CHUNK_SIZE;
    const fly = fTy - fCy * CHUNK_SIZE;
    const samples = [
      [flx, fly],
      [Math.max(0, flx - 3), fly],
      [Math.min(CHUNK_SIZE - 1, flx + 3), fly],
      [flx, Math.max(0, fly - 3)],
      [flx, Math.min(CHUNK_SIZE - 1, fly + 3)],
    ] as const;
    for (const [sx, sy] of samples) {
      const tk = fChunk.tiles[sy * CHUNK_SIZE + sx];
      if (tk === 'park' || tk === 'forest') {
        isNearPark = true;
        break;
      }
    }
  }
  return { activeBuildingId, isNearPark };
}

export function syncPlayerCarRig3D(params: {
  scene: THREE.Scene;
  snapshot: GameSnapshot;
  playerCarRig: VehicleRig3D;
  carCockpitRig: CarCockpitRig3D | null;
  currentVehicleTierId: VehicleTierId;
  vehicleAssets: VehicleAssetLibrary3D | null;
  charAssets: CharacterAssetLibrary3D | null;
  assetLoader?: AssetLoader3D | null;
  characterAssetGeneration?: number;
  lighting: LightingAtmosphere3D;
  timers: PlayerCarEffectTimers;
  headlightNightFactor: number;
  simTime: number;
  dt: number;
  paused: boolean;
  isFpCar: boolean;
  isRaining: boolean;
  getVehicleGroundY: (tx: number, ty: number) => number;
}): { playerCarRig: VehicleRig3D; currentVehicleTierId: VehicleTierId } {
  const {
    scene,
    snapshot,
    carCockpitRig,
    vehicleAssets,
    charAssets,
    assetLoader = null,
    characterAssetGeneration = 0,
    lighting,
    timers,
    headlightNightFactor,
    simTime,
    dt,
    paused,
    isFpCar,
    isRaining,
    getVehicleGroundY,
  } = params;
  let { playerCarRig, currentVehicleTierId } = params;

  if (snapshot.vehicleTierId && snapshot.vehicleTierId !== currentVehicleTierId) {
    const tier = getVehicleTierDef(snapshot.vehicleTierId);
    if (carCockpitRig) playerCarRig.root.remove(carCockpitRig.root);
    scene.remove(playerCarRig.root);
    disposeVehicleRig3D(playerCarRig);
    const nextRig = createVehicleRig3D(tier.id, tier.colorHex, vehicleAssets ?? undefined, {
      isPlayer: true,
      plateKey: 'player',
    });
    if (carCockpitRig) {
      carCockpitRig.setVehicleTier(tier.id, tier.colorHex);
      nextRig.root.add(carCockpitRig.root);
    }
    scene.add(nextRig.root);
    playerCarRig = nextRig;
    currentVehicleTierId = snapshot.vehicleTierId;
  }

  if (snapshot.car.inCar) {
    setVehicleDriverAppearance(playerCarRig, snapshot.player.appearance, charAssets ?? undefined, {
      assetLoader,
      ageYears: snapshot.clock.ageYears,
      seedHint: snapshot.seed,
      assetGeneration: characterAssetGeneration,
    });
  }
  updateVehicleRig3D(playerCarRig, {
    x: snapshot.car.x,
    y: snapshot.car.y,
    groundY: getVehicleGroundY(snapshot.car.x, snapshot.car.y),
    heading: snapshot.car.heading,
    steeringAngle: snapshot.car.steeringAngle,
    wheelSpinPhase: snapshot.car.wheelSpinPhase,
    pitch: snapshot.car.pitch,
    roll: snapshot.car.roll,
    headlightsOn: snapshot.car.headlightsOn,
    brakeLightsOn: snapshot.car.brakeLightsOn,
    reverseLightsOn: snapshot.car.reverseLightsOn,
    hasDriver: snapshot.car.inCar,
    hideRoofForCockpit: isFpCar,
    headlightNightFactor,
    carHealth: snapshot.carHealth,
    frontHealth: snapshot.car.damageZones?.front,
    damageZones: snapshot.car.damageZones,
    tireHealth: snapshot.car.tireHealth,
    headlightDamaged: snapshot.car.headlightDamaged,
    taillightDamaged: snapshot.car.taillightDamaged,
    hazardLightsOn: snapshot.carHealth <= 20,
    simTime,
    dt,
    paused,
    speed: snapshot.car.speed,
    sharedAssets: vehicleAssets,
  });
  syncPlayerCarEffects3D({
    snapshot,
    playerCarRig,
    lighting,
    timers,
    simTime,
    dt,
    paused,
    isFpCar,
    isRaining,
  });
  setVehicleShadowCasting(playerCarRig, !isFpCar);
  return { playerCarRig, currentVehicleTierId };
}

export interface PlayerCarEffectTimers {
  smokeTimer: number;
  tireSmokeTimer: number;
  trafficSmokeTimer: number;
  lastCurbBumpSeq: number;
  lastEngineSeverityHp?: number;
}

export interface TireParticleProfile {
  kind: 'dust' | 'smoke' | 'spray';
  colorHex: number;
  baseOpacity: number;
  vy: number;
  sizeScale: number;
  life: number;
}

/**
 * Resolves tire particle appearance using the existing Particles3D puff pool (0 new shaders).
 * - grass/park -> tan dust plumes (darker damp earth when wet)
 * - roadWetness > 0.25 or active rain -> translucent water spray
 * - dry road/sidewalk -> light grey rubber smoke
 */
export function resolveTireParticleProfile(
  surface: VehicleSurface,
  roadWetness: number,
  isRaining: boolean,
): TireParticleProfile {
  const isOffRoad = surface === 'grass' || surface === 'park';
  const isWet = roadWetness > 0.25 || isRaining;
  if (isOffRoad) {
    return {
      kind: 'dust',
      colorHex: isWet ? 0x8b7355 : 0xc2a882,
      baseOpacity: isWet ? 0.28 : 0.34,
      vy: 0.92,
      sizeScale: 0.88,
      life: 0.72,
    };
  }
  if (isWet) {
    return {
      kind: 'spray',
      colorHex: 0xd8ecff,
      baseOpacity: 0.24,
      vy: 1.12,
      sizeScale: 0.68,
      life: 0.44,
    };
  }
  return {
    kind: 'smoke',
    colorHex: 0xd1d5db,
    baseOpacity: 0.22,
    vy: 0.75,
    sizeScale: 0.92,
    life: 0.82,
  };
}

export function syncPlayerCarEffects3D(params: {
  snapshot: GameSnapshot;
  playerCarRig: VehicleRig3D;
  lighting: LightingAtmosphere3D;
  timers: PlayerCarEffectTimers;
  simTime: number;
  dt: number;
  paused: boolean;
  isFpCar: boolean;
  isRaining: boolean;
}): void {
  const { snapshot, playerCarRig, lighting, timers, simTime, dt, paused, isFpCar, isRaining } = params;
  // Soft billowing engine damage smoke (scales darkness/density/embers with health & engine zone!)
  const engineSeverityHp = Math.min(
    snapshot.carHealth,
    snapshot.car.damageZones?.engine ?? snapshot.carHealth,
  );
  if (
    timers.lastEngineSeverityHp !== undefined &&
    timers.lastEngineSeverityHp < 58 &&
    engineSeverityHp >= 95
  ) {
    lighting.clearSmokeNear(
      playerCarRig.hoodWorldAnchor.x,
      playerCarRig.hoodWorldAnchor.z,
      3.0,
    );
    timers.smokeTimer = 0;
  }
  timers.lastEngineSeverityHp = engineSeverityHp;
  if (!paused && engineSeverityHp < 58) {
    timers.smokeTimer -= dt;
    const interval = engineSeverityHp < 22 ? 0.065 : engineSeverityHp < 40 ? 0.095 : 0.18;
    if (timers.smokeTimer <= 0) {
      timers.smokeTimer = interval;
      const a = playerCarRig.hoodWorldAnchor;
      const smokeColor =
        engineSeverityHp < 22 ? 0x222730 : engineSeverityHp < 40 ? 0x5c6675 : 0xcbd5e1;
      const baseOpacity = engineSeverityHp < 22 ? 0.66 : engineSeverityHp < 40 ? 0.58 : 0.36;
      const baseSize = engineSeverityHp < 22 ? 1.6 : engineSeverityHp < 40 ? 1.48 : 1.05;
      const cosH = Math.cos(snapshot.car.heading);
      const sinH = Math.sin(snapshot.car.heading);
      const fpFwd = isFpCar ? 0.35 : 0;
      const smokeOpacity = isFpCar ? baseOpacity * 0.55 : baseOpacity;
      const smokeSize = isFpCar ? baseSize * 0.65 : baseSize;
      lighting.spawnParticle(
        a.x + cosH * fpFwd + Math.sin(simTime * 11) * 0.18,
        a.y - (isFpCar ? 0.08 : 0),
        a.z + sinH * fpFwd + Math.cos(simTime * 13) * 0.18,
        Math.sin(simTime * 7) * 0.25,
        1.15 + (1 - engineSeverityHp / 58) * 0.55,
        Math.cos(simTime * 9) * 0.25,
        smokeSize,
        1.55,
        'smoke',
        { colorHex: smokeColor, opacity: smokeOpacity },
      );
      if (engineSeverityHp < 22 && Math.sin(simTime * 37) > 0.65) {
        lighting.spawnParticle(
          a.x + cosH * fpFwd,
          isFpCar ? a.y - 0.08 : a.y + 0.05,
          a.z + sinH * fpFwd,
          Math.sin(simTime * 43) * 1.4,
          2.6,
          Math.cos(simTime * 41) * 1.4,
          isFpCar ? 0.42 : 0.7,
          0.38,
          'spark',
        );
      }
    }
  }

  // Subtle tailpipe exhaust puffs & tire rain spray / off-road dust when moving
  const carSpeedAbs = Math.abs(snapshot.car.speed);
  if (!paused && snapshot.car.inCar && carSpeedAbs > 0.2) {
    const cosH = Math.cos(snapshot.car.heading);
    const sinH = Math.sin(snapshot.car.heading);
    const rx = -sinH;
    const rz = cosH;
    const cPos = tileToWorld3D(snapshot.car.x, snapshot.car.y, 0.18);
    if (Math.sin(simTime * 16) > 0.88) {
      lighting.spawnParticle(
        cPos.x - cosH * 2.15 + rx * 0.45,
        0.28,
        cPos.z - sinH * 2.15 + rz * 0.45,
        -cosH * 0.5,
        0.35,
        -sinH * 0.5,
        0.48,
        0.75,
        'exhaust',
      );
    }
    const skidVal = Math.max(
      snapshot.car.skidIntensity ?? 0,
      Math.abs(snapshot.car.lateralVelocity) > 1.15
        ? Math.min(1, Math.abs(snapshot.car.lateralVelocity) / 3.5)
        : 0,
      snapshot.car.brakeLightsOn && carSpeedAbs > 2.4 ? 0.55 : 0,
    );
    const roadWet = snapshot.car.roadWetness ?? (isRaining ? 0.75 : 0);
    const tireProfile = resolveTireParticleProfile(snapshot.car.surface, roadWet, isRaining);

    const curbSeq = snapshot.car.curbBumpSeq ?? 0;
    if (curbSeq > timers.lastCurbBumpSeq) {
      timers.lastCurbBumpSeq = curbSeq;
      const bumpStrength = Math.min(1, Math.max(0.25, ((snapshot.car.curbBumpSpeed ?? 2.0) - 1.5) / 6.5));
      for (const side of [-0.74, 0.74]) {
        lighting.spawnParticle(
          cPos.x - cosH * 0.9 + rx * side,
          0.22,
          cPos.z - sinH * 0.9 + rz * side,
          -cosH * 0.8 + rx * side * 0.85,
          0.8 + bumpStrength * 0.5,
          -sinH * 0.8 + rz * side * 0.85,
          tireProfile.sizeScale * (0.72 + bumpStrength * 0.35),
          tireProfile.life * 0.85,
          tireProfile.kind,
          {
            colorHex: tireProfile.colorHex,
            opacity: tireProfile.baseOpacity + bumpStrength * 0.14,
          },
        );
      }
    }

    if (skidVal > 0.22 && carSpeedAbs > 1.2) {
      timers.tireSmokeTimer -= dt;
      if (timers.tireSmokeTimer <= 0) {
        timers.tireSmokeTimer = Math.max(0.035, 0.11 - skidVal * 0.065);
        for (const side of [-0.72, 0.72]) {
          lighting.spawnParticle(
            cPos.x - cosH * 1.32 + rx * side,
            0.22,
            cPos.z - sinH * 1.32 + rz * side,
            -cosH * 1.1 + rx * side * 0.35,
            tireProfile.vy,
            -sinH * 1.1 + rz * side * 0.35,
            tireProfile.sizeScale * (0.65 + skidVal * 0.6),
            tireProfile.life,
            tireProfile.kind,
            {
              colorHex: tireProfile.colorHex,
              opacity: tireProfile.baseOpacity + skidVal * 0.24,
            },
          );
        }
      }
    } else if (carSpeedAbs > 1.8 && Math.sin(simTime * 28) > 0.72) {
      const offRoad = snapshot.car.surface === 'grass' || snapshot.car.surface === 'park';
      const wetRoad = roadWet > 0.25 || isRaining;
      if (wetRoad || offRoad) {
        for (const side of [-0.72, 0.72]) {
          lighting.spawnParticle(
            cPos.x - cosH * 1.35 + rx * side,
            0.22,
            cPos.z - sinH * 1.35 + rz * side,
            -cosH * 1.1 + rx * side * 0.4,
            tireProfile.vy * 0.85,
            -sinH * 1.1 + rz * side * 0.4,
            tireProfile.sizeScale * 0.85,
            tireProfile.life * 0.85,
            tireProfile.kind,
            { colorHex: tireProfile.colorHex, opacity: tireProfile.baseOpacity * 0.9 },
          );
        }
      }
    }
  }
}

export function updateCockpitRigState3D(params: {
  carCockpitRig: CarCockpitRig3D;
  snapshot: GameSnapshot;
  isFpCar: boolean;
  simTime: number;
  lightsOnFactor: number;
  skyMood: SkyMood;
  aspect: number;
  radioPlaying?: boolean;
}): void {
  const { carCockpitRig, snapshot, isFpCar, simTime, lightsOnFactor, skyMood, aspect, radioPlaying } = params;
  if (!isFpCar) {
    carCockpitRig.root.visible = false;
    return;
  }
  let hasTrafficBehind = false;
  if (snapshot.trafficVehicles.length > 0) {
    const bCos = Math.cos(snapshot.car.heading);
    const bSin = Math.sin(snapshot.car.heading);
    for (const tv of snapshot.trafficVehicles) {
      const dx = tv.x - snapshot.car.x;
      const dy = tv.y - snapshot.car.y;
      const behind = -(dx * bCos + dy * bSin);
      const lateral = Math.abs(-dx * bSin + dy * bCos);
      if (behind > 1.8 && behind < 16 && lateral < 2.4) {
        hasTrafficBehind = true;
        break;
      }
    }
  }
  const cityName =
    snapshot.currentContainingCityId === 'vila_aurora'
      ? 'Vila Aurora'
      : snapshot.currentContainingCityId === 'porto_sol'
        ? 'Porto Sol'
        : snapshot.currentContainingCityId === 'serra_verde'
          ? 'Serra Verde'
          : 'Rodovia';
  const clockText = `${String(snapshot.clock.hour).padStart(2, '0')}:${String(snapshot.clock.minute).padStart(2, '0')}`;
  carCockpitRig.update(
    snapshot.car,
    snapshot.carFuel,
    snapshot.carHealth,
    snapshot.weather.kind,
    simTime,
    true,
    {
      appearance: snapshot.player.appearance,
      lightsOnFactor,
      skyZenithHex: skyMood.zenithColor.getHex(),
      skyHorizonHex: skyMood.horizonColor.getHex(),
      cityName,
      clockText,
      hasTrafficBehind,
      isPortrait: (aspect || 1) < 0.85,
      radioPlaying,
    },
  );
}

export function syncActiveNpcs3D(params: {
  scene: THREE.Scene;
  snapshot: GameSnapshot;
  npcRigs: Map<string, CharacterRig3D>;
  npcAppearanceCache: Map<string, NpcAppearanceCacheEntry>;
  charAssets: CharacterAssetLibrary3D | null;
  assetLoader?: AssetLoader3D | null;
  characterAssetGeneration?: number;
  activeBuildingId?: string | null;
  activeNpcIdsScratch: Set<string>;
  rigSphereScratch: THREE.Sphere;
  frustum: THREE.Frustum;
  camPos: THREE.Vector3;
  isShowcase: boolean;
  isRaining: boolean;
  isMobile?: boolean;
  isFpCockpit?: boolean;
  simTime: number;
  dt?: number;
  paused?: boolean;
  getGroundElevation: (
    tx: number,
    ty: number,
    posture: PlayerPosture,
  ) => { groundY: number; seatTopY: number; lyingSurfaceY: number };
}): number {
  const {
    scene,
    snapshot,
    npcRigs,
    npcAppearanceCache,
    charAssets,
    assetLoader = null,
    characterAssetGeneration = 0,
    isShowcase,
    activeBuildingId = isShowcase ? null : snapshot.player.currentBuildingId,
    activeNpcIdsScratch,
    rigSphereScratch,
    frustum,
    camPos,
    isRaining,
    simTime,
    dt = 0.016,
    paused = false,
    getGroundElevation,
  } = params;

  let culledRigs = 0;
  activeNpcIdsScratch.clear();
  for (const npc of snapshot.npcs) {
    const npcBldgId = npc.buildingId ?? null;
    if (isShowcase && (npcBldgId !== null || npc.y > 9.5)) {
      const hiddenRig = npcRigs.get(npc.id);
      if (hiddenRig) {
        hiddenRig.root.visible = false;
      }
      culledRigs += 1;
      continue;
    }
    const existingRig = npcRigs.get(npc.id);
    // Hide NPCs inside closed non-active buildings (0 GPU draw calls & no floating rigs through glass)
    if (npcBldgId !== null && npcBldgId !== activeBuildingId) {
      if (existingRig) {
        existingRig.root.visible = false;
        activeNpcIdsScratch.add(npc.id);
      }
      culledRigs += 1;
      continue;
    }
    activeNpcIdsScratch.add(npc.id);
    const npcWorld = tileToWorld3D(npc.x, npc.y, 0);
    const camDx = npcWorld.x - camPos.x;
    const camDy = npcWorld.y - camPos.y;
    const camDz = npcWorld.z - camPos.z;
    const camDistSq = camDx * camDx + camDy * camDy + camDz * camDz;

    rigSphereScratch.center.set(npcWorld.x, 0.9, npcWorld.z);
    rigSphereScratch.radius = 2.0;
    const inRangeAndFrustum =
      camDistSq <= RIG_CULL_DIST_SQ &&
      (camDistSq < 196 || frustum.intersectsSphere(rigSphereScratch));
    if (!inRangeAndFrustum) {
      if (existingRig) {
        existingRig.root.visible = false;
      }
      culledRigs += 1;
      continue;
    }

    const cachedNpcApp = getCachedNpcAppearance(
      npcAppearanceCache,
      npc.personaId,
      npc.appearance,
      npc.age,
    );
    const npcApp = cachedNpcApp.app;
    const npcKey = cachedNpcApp.key;
    const camDist = Math.sqrt(camDistSq);

    let rig = existingRig;
    // Toggle micro-accessories only at distance; skeletal limbs remain 100% articulated at ALL distances!
    const desiredDetailTier: 1 | 2 = rig
      ? rig.lod === 1 && camDist > NPC_DETAIL_COMPACT_ENTER_M
        ? 2
        : rig.lod === 2 && camDist < NPC_DETAIL_FULL_ENTER_M
          ? 1
          : rig.lod
      : camDist < NPC_DETAIL_COMPACT_ENTER_M
        ? 1
        : 2;

    const needsAssetUpgrade =
      Boolean(rig) &&
      rig!.assetGeneration !== characterAssetGeneration &&
      Boolean(assetLoader?.hasLoadedCharacterAssets());

    if (!rig || rig.appearanceKey !== npcKey || needsAssetUpgrade) {
      const prevClipKey = rig?.animator.getActiveClipName();
      const prevClipTime = rig?.animator.getCurrentTime();
      if (rig) {
        scene.remove(rig.root);
        disposeCharacterRig3D(rig);
      }
      rig = createCharacterRig3D(npcApp, charAssets ?? undefined, desiredDetailTier, {
        assetLoader,
        ageYears: npc.age,
        seedHint: npc.personaId,
        occupation: npc.occupation,
        assetGeneration: characterAssetGeneration,
        initialClipKey: prevClipKey,
        initialClipTime: prevClipTime,
      });
      npcRigs.set(npc.id, rig);
      scene.add(rig.root);
    } else if (rig.lod !== desiredDetailTier) {
      setCharacterRigLod(rig, desiredDetailTier);
    }
    rig.root.visible = true;

    const npcPosture: PlayerPosture =
      npc.combatState === 'incapacitated' || npc.activity === 'sleeping'
        ? 'lying'
        : npc.activity === 'sitting' ||
            npc.activity === 'sitting_table' ||
            (npc.seatFacing !== undefined &&
              (npc.activity === 'working_desk' ||
                npc.activity === 'home_routine' ||
                npc.activity === 'conversing_npc'))
          ? 'seated'
          : 'standing';
    const npcElev = getGroundElevation(npc.x, npc.y, npcPosture);

    // Gentle gaze turn toward nearby player/speaker (never hijack conversing_npc, sleeping, or crosswalk gaze!)
    let npcLookAngle = npc.lookAngle;
    const pDx = snapshot.player.x - npc.x;
    const pDy = snapshot.player.y - npc.y;
    const pDist = Math.hypot(pDx, pDy);
    if (
      npcPosture !== 'lying' &&
      npc.socialCue !== 'avoid' &&
      npc.activity !== 'waiting_crosswalk' &&
      npc.activity !== 'conversing_npc' &&
      npc.activity !== 'sleeping' &&
      (npc.activity === 'talking' || (pDist > 0.25 && pDist <= 6.5))
    ) {
      const toPlayer = Math.atan2(pDy, pDx);
      let rel = toPlayer - npc.facingAngle;
      while (rel > Math.PI) rel -= Math.PI * 2;
      while (rel < -Math.PI) rel += Math.PI * 2;
      if (Math.abs(rel) < 1.15) {
        const clampedRel = Math.max(-0.62, Math.min(0.62, rel));
        const blend = npc.activity === 'talking' ? 0.85 : Math.max(0, 1 - pDist / 6.5) * 0.6;
        npcLookAngle = npc.facingAngle + clampedRel * blend;
      }
    }

    const isNpcIndoors = npcBldgId !== null;
    const resolvedSpeed =
      typeof npc.speedTilesPerSec === 'number' && Number.isFinite(npc.speedTilesPerSec)
        ? npc.speedTilesPerSec
        : npc.speed;
    const resolvedCarriedProp = npc.carriedProp ?? 'none';
    const showNpcUmbrella =
      !isNpcIndoors &&
      npcPosture === 'standing' &&
      npc.activity !== 'talking' &&
      npc.activity !== 'conversing_npc' &&
      !isUnderExteriorCanopy(npcWorld.x, npcWorld.z) &&
      (resolvedCarriedProp === 'umbrella' || (isRaining && resolvedCarriedProp === 'none'));

    updateCharacterRig3D(rig, {
      x: npc.x,
      y: npc.y,
      groundY: npcElev.groundY,
      seatTopY: npcElev.seatTopY,
      lyingSurfaceY: npcElev.lyingSurfaceY,
      facingAngle: npc.facingAngle,
      lookAngle: npcLookAngle,
      stridePhase: npc.stridePhase,
      strideAmplitude: npc.strideAmplitude,
      bodyLean: npc.bodyLean,
      lateralLean: npc.lateralLean,
      posture: npcPosture,
      speed: resolvedSpeed,
      gait: npc.gait,
      angularVelocity: npc.angularVelocity,
      activity: npc.activity,
      roomKind: npc.roomKind ?? null,
      carriedProp: showNpcUmbrella
        ? 'umbrella'
        : isNpcIndoors && resolvedCarriedProp === 'umbrella'
          ? 'none'
          : resolvedCarriedProp,
      ageYears: npc.age,
      hasUmbrella: showNpcUmbrella,
      socialCue: npc.socialCue,
      simTime,
      dt,
      paused,
    });
  }
  for (const [id, rig] of npcRigs.entries()) {
    if (!activeNpcIdsScratch.has(id)) {
      scene.remove(rig.root);
      disposeCharacterRig3D(rig);
      npcRigs.delete(id);
    }
  }
  return culledRigs;
}

export function syncTrafficVehicles3D(params: {
  scene: THREE.Scene;
  snapshot: GameSnapshot;
  trafficRigs: Map<string, { kind: ParkedVehicleKind; rig: VehicleRig3D }>;
  npcAppearanceCache: Map<string, NpcAppearanceCacheEntry>;
  vehicleAssets: VehicleAssetLibrary3D | null;
  charAssets: CharacterAssetLibrary3D | null;
  assetLoader?: AssetLoader3D | null;
  characterAssetGeneration?: number;
  lighting: LightingAtmosphere3D;
  skidPool: SkidMarkRibbonPool | null;
  timers: PlayerCarEffectTimers;
  activeTrafficIdsScratch: Set<string>;
  rigSphereScratch: THREE.Sphere;
  frustum: THREE.Frustum;
  camPos: THREE.Vector3;
  headlightNightFactor: number;
  isRaining: boolean;
  simTime: number;
  dt: number;
  paused: boolean;
  getVehicleGroundY: (tx: number, ty: number) => number;
  getTileKindAt: (tx: number, ty: number) => TileKind | undefined;
}): number {
  const {
    scene,
    snapshot,
    trafficRigs,
    npcAppearanceCache,
    vehicleAssets,
    charAssets,
    assetLoader = null,
    characterAssetGeneration = 0,
    lighting,
    skidPool,
    timers,
    activeTrafficIdsScratch,
    rigSphereScratch,
    frustum,
    camPos,
    headlightNightFactor,
    isRaining,
    simTime,
    dt,
    paused,
    getVehicleGroundY,
    getTileKindAt,
  } = params;

  let culledRigs = 0;
  let emitTrafficSmokeThisFrame = false;
  if (!paused) {
    timers.trafficSmokeTimer -= dt;
    if (timers.trafficSmokeTimer <= 0) {
      timers.trafficSmokeTimer = 0.22;
      emitTrafficSmokeThisFrame = true;
    }
  }
  vehicleAssets?.setTrafficBeamNightFactor(headlightNightFactor);
  activeTrafficIdsScratch.clear();
  for (const tv of snapshot.trafficVehicles) {
    activeTrafficIdsScratch.add(tv.id);
    const tvWorld = tileToWorld3D(tv.x, tv.y, 0);
    const tvDx = tvWorld.x - camPos.x;
    const tvDz = tvWorld.z - camPos.z;
    const tvDistSq = tvDx * tvDx + tvDz * tvDz;
    let entry = trafficRigs.get(tv.id);

    rigSphereScratch.center.set(tvWorld.x, 1.0, tvWorld.z);
    rigSphereScratch.radius = 3.8;
    const tvInRangeAndFrustum =
      tvDistSq <= RIG_CULL_DIST_SQ &&
      (tvDistSq < 64 || frustum.intersectsSphere(rigSphereScratch));
    if (!tvInRangeAndFrustum) {
      if (entry) {
        entry.rig.root.visible = false;
      }
      if (!paused) {
        skidPool?.breakVehicle(`tv:${tv.id}`);
      }
      culledRigs += 1;
      continue;
    }

    if (!entry || entry.kind !== tv.kind) {
      if (entry) {
        scene.remove(entry.rig.root);
        disposeVehicleRig3D(entry.rig);
      }
      const tvCityPrefix = cityIdToPlatePrefix(getCityAtTile(Math.round(tv.x), Math.round(tv.y)).id);
      const rig = createVehicleRig3D(tv.kind, tv.color, vehicleAssets ?? undefined, {
        plateKey: `traffic:${tv.id}`,
        cityPrefix: tvCityPrefix,
        isTraffic: true,
      });
      entry = { kind: tv.kind, rig };
      trafficRigs.set(tv.id, entry);
      scene.add(rig.root);
    }
    entry.rig.root.visible = true;
    setVehicleRigLod(
      entry.rig,
      resolveVehicleLod(entry.rig.lod, Math.sqrt(tvDistSq), false, tv.health ?? 100),
    );
    setVehicleShadowCasting(entry.rig, tvDistSq <= PARKED_CAR_SHADOW_DIST_SQ);

    const driverApp = getCachedNpcAppearance(
      npcAppearanceCache,
      tv.driverPersonaId,
      {
        skinHex: tv.driverAppearance.skinHex,
        hairHex: tv.driverAppearance.hairHex,
        shirtHex: tv.driverAppearance.shirtHex,
        pantsHex: 0x334155,
        accentHex: 0xe2e8f0,
      },
      30,
    ).app;
    setVehicleDriverAppearance(entry.rig, driverApp, charAssets ?? undefined, {
      assetLoader,
      ageYears: 30,
      seedHint: tv.driverPersonaId,
      assetGeneration: characterAssetGeneration,
    });
    updateVehicleRig3D(entry.rig, {
      x: tv.x,
      y: tv.y,
      groundY: getVehicleGroundY(tv.x, tv.y),
      heading: tv.heading,
      steeringAngle: tv.steeringAngle,
      wheelSpinPhase: tv.wheelSpinPhase,
      pitch: tv.pitch,
      roll: tv.roll,
      headlightsOn: tv.headlightsOn,
      brakeLightsOn: tv.brakeLightsOn,
      reverseLightsOn: false,
      hasDriver: true,
      headlightNightFactor,
      carHealth: tv.health,
      damageZones: tv.damageZones,
      hazardLightsOn: tv.hazardLightsOn,
      turnSignal: tv.turnSignal,
      isCrashed: tv.isCrashed,
      simTime,
      dt,
      paused,
      speed: tv.speed,
      sharedAssets: vehicleAssets,
    });

    // Emit wreck/engine hood smoke from crashed or severely damaged traffic cars (once per frame interval)
    if (emitTrafficSmokeThisFrame && (tv.isCrashed || (tv.health ?? 100) < 48)) {
      const a = entry.rig.hoodWorldAnchor;
      lighting.spawnParticle(
        a.x + Math.sin(simTime * 9 + a.z) * 0.14,
        a.y,
        a.z + Math.cos(simTime * 11 + a.x) * 0.14,
        0.12,
        1.15,
        0.08,
        tv.isCrashed ? 1.4 : 1.05,
        1.4,
        'smoke',
        { colorHex: (tv.health ?? 100) < 25 ? 0x222730 : 0x64748b, opacity: 0.52 },
      );
    }

    // Emit continuous skid ribbons for braking/skidding traffic vehicles
    if (!paused && skidPool) {
      const tvSkid = tv.skidIntensity ?? 0;
      const tvSpec = VEHICLE_SPECS[tv.kind];
      if (tvSkid > 0.15) {
        const tCos = Math.cos(tv.heading);
        const tSin = Math.sin(tv.heading);
        const tRx = -tSin;
        const tRz = tCos;
        const tPos = tileToWorld3D(tv.x, tv.y, 0);
        const tTrack = tvSpec.width * 0.5 - tvSpec.tireWidth * 0.5;
        const tWet = snapshot.car.roadWetness ?? (isRaining ? 0.75 : 0);
        for (const side of [-1, 1] as const) {
          const wx = tPos.x + tCos * tvSpec.rearAxleX + tRx * side * tTrack;
          const wz = tPos.z + tSin * tvSpec.rearAxleX + tRz * side * tTrack;
          const wTilePos = world3DToTile(wx, wz);
          const wTile = getTileKindAt(wTilePos.tx, wTilePos.ty);
          skidPool.emitWheelSample(
            `tv:${tv.id}:${side < 0 ? 'RL' : 'RR'}`,
            wx,
            getSkidRibbonGroundY(wTile),
            wz,
            tvSpec.tireWidth,
            getSkidSurfaceFromTile(wTile, 'road'),
            tWet,
            tvSkid,
            paused,
            tv.heading,
          );
        }
      } else {
        skidPool.breakVehicle(`tv:${tv.id}`);
      }
    }
  }
  for (const [id, entry] of trafficRigs.entries()) {
    if (!activeTrafficIdsScratch.has(id)) {
      skidPool?.breakVehicle(`tv:${id}`);
      scene.remove(entry.rig.root);
      disposeVehicleRig3D(entry.rig);
      trafficRigs.delete(id);
    }
  }
  return culledRigs;
}

export function syncPlayerSkidRibbons3D(params: {
  skidPool: SkidMarkRibbonPool;
  snapshot: GameSnapshot;
  currentVehicleTierId: VehicleTierId;
  prevPlayerCarPose: { x: number; y: number; heading: number; active: boolean };
  isRaining: boolean;
  dt: number;
  paused: boolean;
  getTileKindAt: (tx: number, ty: number) => TileKind | undefined;
}): void {
  const {
    skidPool,
    snapshot,
    currentVehicleTierId,
    prevPlayerCarPose,
    isRaining,
    dt,
    paused,
    getTileKindAt,
  } = params;

  if (!paused && snapshot.car.inCar) {
    const pSpec = VEHICLE_SPECS[currentVehicleTierId] ?? VEHICLE_SPECS.compact_sedan;
    const cosH = Math.cos(snapshot.car.heading);
    const sinH = Math.sin(snapshot.car.heading);
    const rx = -sinH;
    const rz = cosH;
    const cPos = tileToWorld3D(snapshot.car.x, snapshot.car.y, 0);
    const trackHalf = pSpec.width * 0.5 - pSpec.tireWidth * 0.5;
    const carSkid = snapshot.car.skidIntensity ?? 0;
    const fallbackSkid = Math.max(
      carSkid,
      snapshot.car.handbrakeActive && Math.abs(snapshot.car.speed) > 0.6
        ? 0.78
        : snapshot.car.brakeLightsOn && Math.abs(snapshot.car.speed) > 1.8
          ? 0.65
          : Math.abs(snapshot.car.lateralVelocity) > 0.95
            ? Math.min(1, Math.abs(snapshot.car.lateralVelocity) / 2.6)
            : 0,
    );
    const globalWet = snapshot.car.roadWetness ?? (isRaining ? 0.75 : 0);
    const wheelsCfg = [
      { key: 'player:FL', ax: pSpec.frontAxleX, side: -1, idx: 0 },
      { key: 'player:FR', ax: pSpec.frontAxleX, side: 1, idx: 1 },
      { key: 'player:RL', ax: pSpec.rearAxleX, side: -1, idx: 2 },
      { key: 'player:RR', ax: pSpec.rearAxleX, side: 1, idx: 3 },
    ] as const;
    for (const wc of wheelsCfg) {
      const wt = snapshot.car.wheels?.[wc.idx];
      // Use max of per-wheel and sub-step car peak so 1-frame handbrake stops never mask skid ribbons
      const wSkid = Math.max(
        wt ? wt.skidIntensity : 0,
        wc.idx >= 2 ? fallbackSkid : fallbackSkid * 0.65,
      );
      const wx = cPos.x + cosH * wc.ax + rx * wc.side * trackHalf;
      const wz = cPos.z + sinH * wc.ax + rz * wc.side * trackHalf;
      const wTilePos = world3DToTile(wx, wz);
      const wTile = getTileKindAt(wTilePos.tx, wTilePos.ty);
      const wY = getSkidRibbonGroundY(wTile);
      const wSurface = getSkidSurfaceFromTile(
        wTile,
        wt ? wt.contactSurface : snapshot.car.surface,
      );
      // Anchor previous car frame when slip spikes abruptly so even a 1-frame brake/handbrake leaves rubber
      if (wSkid >= 0.25 && !skidPool.hasActiveWheel(wc.key) && prevPlayerCarPose.active) {
        const pCos = Math.cos(prevPlayerCarPose.heading);
        const pSin = Math.sin(prevPlayerCarPose.heading);
        const pRx = -pSin;
        const pRz = pCos;
        const prevCenter = tileToWorld3D(prevPlayerCarPose.x, prevPlayerCarPose.y, 0);
        const px = prevCenter.x + pCos * wc.ax + pRx * wc.side * trackHalf;
        const pz = prevCenter.z + pSin * wc.ax + pRz * wc.side * trackHalf;
        const pTilePos = world3DToTile(px, pz);
        const pTile = getTileKindAt(pTilePos.tx, pTilePos.ty);
        skidPool.emitWheelSample(
          wc.key,
          px,
          getSkidRibbonGroundY(pTile),
          pz,
          pSpec.tireWidth,
          getSkidSurfaceFromTile(pTile, wSurface),
          globalWet,
          wSkid,
          paused,
          prevPlayerCarPose.heading,
        );
      }
      skidPool.emitWheelSample(
        wc.key,
        wx,
        wY,
        wz,
        pSpec.tireWidth,
        wSurface,
        globalWet,
        wSkid,
        paused,
        snapshot.car.heading,
      );
    }
    prevPlayerCarPose.x = snapshot.car.x;
    prevPlayerCarPose.y = snapshot.car.y;
    prevPlayerCarPose.heading = snapshot.car.heading;
    prevPlayerCarPose.active = true;
  } else if (!paused) {
    prevPlayerCarPose.active = false;
    skidPool.breakVehicle('player');
  }
  skidPool.update(dt, paused);
}

export function cullChunksSectorsAndOcean3D(params: {
  chunkCache: Map<string, CachedChunk3D>;
  roadSystem: BuiltRoadSystem | null;
  coastalOcean: CoastalOcean3D | null;
  cameraPos: THREE.Vector3;
  frustum: THREE.Frustum;
  rigSphereScratch: THREE.Sphere;
  isShowcase: boolean;
  rawDt: number;
  dt: number;
  paused: boolean;
  skyMood: SkyMood;
  renderWeatherKind: GameSnapshot['weather']['kind'];
  lightningFlash: number;
}): { visibleChunks: number; culledParkedCars: number; oceanCulled: boolean } {
  const {
    chunkCache,
    roadSystem,
    coastalOcean,
    cameraPos,
    frustum,
    rigSphereScratch,
    isShowcase,
    rawDt,
    dt,
    paused,
    skyMood,
    renderWeatherKind,
    lightningFlash,
  } = params;

  let visibleChunks = 0;
  let culledParkedCars = 0;
  const camX = cameraPos.x;
  const camZ = cameraPos.z;
  for (const c of chunkCache.values()) {
    if (!c.inActiveWindow) {
      c.group.visible = false;
      continue;
    }
    const distSqToCenter = (c.centerX - camX) ** 2 + (c.centerZ - camZ) ** 2;
    // Keep nearby behind-camera chunks alive (< 40m) so their roofs/trees cast crisp forward shadows
    const vis = distSqToCenter < 1600 || frustum.intersectsBox(c.bounds);
    c.group.visible = vis;
    if (vis) {
      visibleChunks += 1;
      for (let pi = 0; pi < c.parkedCars.length; pi += 1) {
        const pv = c.parkedCars[pi]!;
        const pdx = pv.root.position.x - camX;
        const pdz = pv.root.position.z - camZ;
        const pDistSq = pdx * pdx + pdz * pdz;
        rigSphereScratch.center.set(pv.root.position.x, 1.0, pv.root.position.z);
        rigSphereScratch.radius = 3.8;
        const pvVisible =
          pDistSq <= RIG_CULL_DIST_SQ &&
          (pDistSq < 324 || frustum.intersectsSphere(rigSphereScratch));
        pv.root.visible = pvVisible;
        if (pvVisible) {
          setVehicleShadowCasting(pv, pDistSq <= PARKED_CAR_SHADOW_DIST_SQ);
        } else {
          culledParkedCars += 1;
        }
      }
    } else {
      culledParkedCars += c.parkedCars.length;
    }
  }

  if (roadSystem) {
    for (let si = 0; si < roadSystem.sectors.length; si += 1) {
      const sector = roadSystem.sectors[si]!;
      sector.group.visible = frustum.intersectsBox(sector.bounds);
    }
  }

  const oceanCulled = shouldCullCoastalOcean(cameraPos, frustum);
  if (coastalOcean) {
    coastalOcean.group.visible = !oceanCulled;
    if (!oceanCulled) {
      coastalOcean.update(
        isShowcase ? Math.min(0.05, Math.max(0.001, rawDt)) : dt,
        isShowcase ? false : paused,
        skyMood,
        renderWeatherKind,
        lightningFlash,
      );
    }
  }

  return { visibleChunks, culledParkedCars, oceanCulled };
}
