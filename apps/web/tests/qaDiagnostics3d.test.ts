import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import {
  GameEngine,
  type TrafficSliceTelemetrySample,
  getCanonicalCrosswalks,
  getFixedWorld,
  isInteriorFloorTile,
} from '@precious/core';
import { ProceduralSoundEngine } from '../src/audio/soundEngine';
import {
  type CharacterRig3D,
  createCharacterRig3D,
  createFirstPersonHandsRig,
  disposeCharacterRig3D,
  setCharacterRigLod,
  updateCharacterRig3D,
} from '../src/engine3d/characterBuilder3d';
import { createCharacterAssetLibrary3D } from '../src/engine3d/characterAssets';
import { syncActiveNpcs3D } from '../src/engine3d/entitySync3d';
import {
  QaTelemetryTracker,
  buildQaDebugSnapshot,
  computeCrosswalkAlignmentMaxErrM,
  countCutawayFloatingExteriorMeshes,
  hasSkinnedMesh,
  readCharacterLimbSample,
} from '../src/engine3d/qaDiagnostics3d';
import { getFallbackCharacterRig } from '../src/engine3d/assetLoader3d';
import { buildRoadRibbons3D } from '../src/engine3d/roadRibbonBuilder3d';
import { createWorldMaterialLibrary3D } from '../src/engine3d/worldMaterials';
import { buildChunkBuildings3D, updateBuildingsState } from '../src/engine3d/buildingBuilder';
import { tileToWorld3D } from '../src/engine3d/worldCoords';

describe('qaDiagnostics3d — Read-only QA Telemetry & Kill-Switch Verification', () => {
  it('reports real SkinnedMesh rigs with live limb articulation (0 frozen LOD2, KS-A false) at Isometric distance', () => {
    const engine = new GameEngine({ seed: 'qa-diag-skinned' });
    engine.step(0.5);
    const snap = engine.getSnapshot();

    const playerRig = createCharacterRig3D(snap.player.appearance);
    updateCharacterRig3D(playerRig, {
      x: snap.player.x,
      y: snap.player.y,
      facingAngle: 0,
      lookAngle: 0,
      stridePhase: 1.2,
      strideAmplitude: 0.9,
      speed: 1.1,
      gait: 'walk',
      bodyLean: 0,
      lateralLean: 0,
      posture: 'standing',
      simTime: 0.25,
      dt: 0.25,
      paused: false,
    });

    const npcRigs = new Map<string, ReturnType<typeof createCharacterRig3D>>();
    const firstNpc = snap.npcs[0]!;
    const secondNpc = snap.npcs[1]!;

    // Even at detail tier 2 (distant Isometric), NPCs remain GPU-skinned and fully articulated!
    const distantRig = createCharacterRig3D(snap.player.appearance);
    setCharacterRigLod(distantRig, 2);
    updateCharacterRig3D(distantRig, {
      x: firstNpc.x,
      y: firstNpc.y,
      facingAngle: 0,
      lookAngle: 0,
      stridePhase: 1.5,
      strideAmplitude: 0.85,
      speed: 1.05,
      gait: 'walk',
      bodyLean: 0,
      lateralLean: 0,
      posture: 'standing',
      simTime: 0.25,
      dt: 0.25,
      paused: false,
    });
    npcRigs.set(firstNpc.id, distantRig);

    const nearRig = createCharacterRig3D(snap.player.appearance);
    setCharacterRigLod(nearRig, 1);
    updateCharacterRig3D(nearRig, {
      x: secondNpc.x,
      y: secondNpc.y,
      facingAngle: 0,
      lookAngle: 0,
      stridePhase: 1.5,
      strideAmplitude: 0.85,
      speed: 1.05,
      gait: 'walk',
      bodyLean: 0,
      lateralLean: 0,
      posture: 'standing',
      simTime: 0.25,
      dt: 0.25,
      paused: false,
    });
    npcRigs.set(secondNpc.id, nearRig);

    const qa = buildQaDebugSnapshot({
      snapshot: snap,
      simTimeSec: 0.25,
      cameraMode: 'isometric',
      cameraPosition: new THREE.Vector3(35, 24, 35),
      cameraYawRad: Math.PI / 4,
      cameraPitchRad: 0.61,
      playerRig,
      playerFpHands: null,
      npcRigs,
      buildings: [],
      roadSystem: null,
      audioSignal: { contextState: 'uninitialized', masterRms: 0, masterPeak: 0, activeLoops: [] },
    });

    expect(qa.characters.playerSkinned).toBe(true);
    expect(qa.characters.playerActiveClip).toBe('walk');
    expect(Math.abs(qa.characters.playerLimbSampleRad.lHip)).toBeGreaterThan(0.05);
    expect(qa.characters.visibleNpcCount).toBe(2);
    expect(qa.characters.skinnedNpcCount).toBe(2);
    expect(qa.characters.frozenLod2NpcCount).toBe(0);
    expect(qa.killSwitches.ksA_frozenNpcLimbs).toBe(false);

    const distantSample = qa.characters.animatedNpcSamples.find((s) => s.id === firstNpc.id)!;
    const nearSample = qa.characters.animatedNpcSamples.find((s) => s.id === secondNpc.id)!;
    expect(distantSample.clip).toBe('walk');
    expect(Math.abs(distantSample.lHipRad)).toBeGreaterThan(0.05);
    expect(nearSample.clip).toBe('walk');
    expect(Math.abs(nearSample.lHipRad)).toBeGreaterThan(0.05);

    const skinnedFallback = getFallbackCharacterRig();
    expect(hasSkinnedMesh(skinnedFallback.scene)).toBe(true);
    expect(hasSkinnedMesh(playerRig.root)).toBe(true);
  });

  it('still honestly detects synthetic frozen non-skinned LOD2 statue rigs and triggers KS-A', () => {
    const engine = new GameEngine({ seed: 'qa-diag-frozen-detector' });
    engine.step(0.2);
    const snap = engine.getSnapshot();
    const npc = snap.npcs[0]!;

    const syntheticFrozenRoot = new THREE.Group();
    syntheticFrozenRoot.add(new THREE.Mesh(new THREE.BoxGeometry(0.4, 1.7, 0.3), new THREE.MeshBasicMaterial()));
    const syntheticFrozenRig = {
      root: syntheticFrozenRoot,
      lod: 2,
      lod1Group: { visible: false },
      lod2Group: { visible: true },
    } as unknown as ReturnType<typeof createCharacterRig3D>;

    const npcRigs = new Map<string, ReturnType<typeof createCharacterRig3D>>([[npc.id, syntheticFrozenRig]]);
    const qa = buildQaDebugSnapshot({
      snapshot: snap,
      simTimeSec: 0.2,
      cameraMode: 'isometric',
      cameraPosition: new THREE.Vector3(30, 22, 30),
      cameraYawRad: Math.PI / 4,
      cameraPitchRad: 0.61,
      playerRig: null,
      playerFpHands: null,
      npcRigs,
      buildings: [],
      roadSystem: null,
      audioSignal: { contextState: 'uninitialized', masterRms: 0, masterPeak: 0, activeLoops: [] },
    });

    expect(qa.characters.frozenLod2NpcCount).toBe(1);
    expect(qa.killSwitches.ksA_frozenNpcLimbs).toBe(true);
    const sample = qa.characters.animatedNpcSamples[0]!;
    expect(sample.lHipRad).toBe(0);
    expect(sample.rHipRad).toBe(0);
    expect(sample.lShoulderRad).toBe(0);
  });

  it('detects lateral traffic crabbing while stopped and sets KS-B truthfully', () => {
    const engine = new GameEngine({ seed: 'qa-diag-traffic' });
    const baseSnap = engine.getSnapshot();
    const tracker = new QaTelemetryTracker();

    const makeSnapWithCar = (x: number, y: number, speed: number, heading: number) => ({
      ...baseSnap,
      trafficVehicles: [
        {
          id: 'traffic_test_1',
          kind: 'sedan' as const,
          color: 0x336699,
          driverPersonaId: 'npc_0001',
          driverName: 'Tester',
          driverAppearance: {
            skinHex: baseSnap.player.appearance.skinHex,
            hairHex: baseSnap.player.appearance.hairHex,
            shirtHex: baseSnap.player.appearance.shirtHex,
            pantsHex: baseSnap.player.appearance.pantsHex,
            accentHex: baseSnap.player.appearance.accentHex,
          },
          x,
          y,
          heading,
          speed,
          vx: Math.cos(heading) * speed,
          vy: Math.sin(heading) * speed,
          lateralSpeed: 0,
          steeringAngle: 0,
          wheelSpinPhase: 0,
          pitch: 0,
          roll: 0,
          brakeLightsOn: speed < 0.05,
          headlightsOn: false,
          turnSignal: 'none' as const,
          stuckSeconds: 0,
          health: 100,
        },
      ],
    });

    // Heading East (0 rad): moving purely South (+y) while speed === 0 is pure lateral crabbing!
    const snap0 = makeSnapWithCar(20, 12, 0, 0);
    tracker.recordFrame(snap0, 1.0);
    const snap1 = makeSnapWithCar(20, 12.15, 0, 0);
    tracker.recordFrame(snap1, 1.5);

    const qa = buildQaDebugSnapshot({
      snapshot: snap1,
      simTimeSec: 1.5,
      cameraMode: 'isometric',
      cameraPosition: new THREE.Vector3(40, 20, 40),
      cameraYawRad: 0.78,
      cameraPitchRad: 0.61,
      playerRig: null,
      playerFpHands: null,
      npcRigs: new Map(),
      buildings: [],
      roadSystem: null,
      audioSignal: { contextState: 'uninitialized', masterRms: 0, masterPeak: 0, activeLoops: [] },
      tracker,
    });

    expect(qa.traffic.activeCount).toBe(1);
    const v = qa.traffic.vehicles[0]!;
    expect(v.movingSidewaysWhileStopped).toBe(true);
    expect(Math.abs(v.lateralSpeed)).toBeGreaterThan(0.2);
    expect(qa.killSwitches.ksB_trafficCrabbingOrSidewalk).toBe(true);
  });

  it('verifies unified Core vs 3D crosswalk alignment (<0.05m) and detects open empty commercial establishments (KS-C, KS-D)', () => {
    const engine = new GameEngine({ seed: 'qa-diag-crosswalk' });
    engine.devSetTimeOfDay(10, 30); // Business hours
    const snap = engine.getSnapshot();

    const matLib = createWorldMaterialLibrary3D();
    const roadSystem = buildRoadRibbons3D(matLib);
    const errM = computeCrosswalkAlignmentMaxErrM(roadSystem);

    // Unified F8 crosswalks share the exact @precious/core canonical centers (0.00m error)
    expect(errM).toBeLessThan(0.05);
    expect(errM).toBeCloseTo(0, 3);

    const qa = buildQaDebugSnapshot({
      snapshot: snap,
      simTimeSec: 2.0,
      cameraMode: 'isometric',
      cameraPosition: new THREE.Vector3(20, 20, 20),
      cameraYawRad: 0.78,
      cameraPitchRad: 0.61,
      playerRig: null,
      playerFpHands: null,
      npcRigs: new Map(),
      buildings: [],
      roadSystem,
      audioSignal: { contextState: 'uninitialized', masterRms: 0, masterPeak: 0, activeLoops: [] },
    });

    expect(qa.pedestrians.crosswalkAlignmentMaxErrM).toBeCloseTo(errM, 3);
    expect(qa.pedestrians.onRoadOutsideCrosswalk).toBe(0);
    expect(qa.killSwitches.ksC_pedestriansJaywalking).toBe(false);
    // Epoch 3 (M3): all 5 active-city commercial venues are physically staffed during business hours (KS-D RESOLVED!)
    expect(qa.interiors.openCommercialEmptyCount).toBe(0);
    expect(qa.killSwitches.ksD_emptyOpenEstablishments).toBe(false);

    matLib.dispose();
  });

  it('keeps KS-D strictly physical: fires honestly when open commercial venues are empty and passes across all 3 cities & 4 audit hours on live M3 engine', () => {
    const engine = new GameEngine({ seed: 'qa-diag-m3-honesty', enableRandomEvents: false });
    engine.devTeleport('vila_aurora');
    engine.devSetTimeOfDay(10, 30);
    const liveSnap = engine.getSnapshot();

    // 1. Synthetic empty-venue honesty check: stripping physical NPCs MUST trigger KS-D (zero macro-faking!)
    const emptySnap = { ...liveSnap, npcs: [] };
    const qaEmpty = buildQaDebugSnapshot({
      snapshot: emptySnap,
      simTimeSec: 1.0,
      cameraMode: 'isometric',
      cameraPosition: new THREE.Vector3(20, 20, 20),
      cameraYawRad: 0.78,
      cameraPitchRad: 0.61,
      playerRig: null,
      playerFpHands: null,
      npcRigs: new Map(),
      buildings: [],
      roadSystem: null,
      audioSignal: { contextState: 'uninitialized', masterRms: 0, masterPeak: 0, activeLoops: [] },
    });
    expect(qaEmpty.interiors.openCommercialEmptyCount).toBe(5);
    expect(qaEmpty.killSwitches.ksD_emptyOpenEstablishments).toBe(true);

    // 2. Live 3-city business hours audit (08:30 VA, 12:30 PS, 16:00 SV) -> KS-D = false & every active-city venue staffed
    for (const [city, hour, minute] of [
      ['vila_aurora', 8, 30],
      ['porto_sol', 12, 30],
      ['serra_verde', 16, 0],
    ] as const) {
      engine.devTeleport(city);
      engine.devSetTimeOfDay(hour, minute);
      const snap = engine.getSnapshot();
      const qa = buildQaDebugSnapshot({
        snapshot: snap,
        simTimeSec: 2.0,
        cameraMode: 'isometric',
        cameraPosition: new THREE.Vector3(20, 20, 20),
        cameraYawRad: 0.78,
        cameraPitchRad: 0.61,
        playerRig: null,
        playerFpHands: null,
        npcRigs: new Map(),
        buildings: [],
        roadSystem: null,
        audioSignal: { contextState: 'uninitialized', masterRms: 0, masterPeak: 0, activeLoops: [] },
      });
      expect(qa.interiors.openCommercialEmptyCount, `${city} ${hour}:${minute}`).toBe(0);
      expect(qa.killSwitches.ksD_emptyOpenEstablishments, `${city} ${hour}:${minute}`).toBe(false);
    }

    // 3. Nighttime 22:30 residential occupancy audit at home_outside -> physical residents > 0 indoors
    engine.devTeleport('home_outside');
    engine.devSetTimeOfDay(22, 30);
    const nightQa = buildQaDebugSnapshot({
      snapshot: engine.getSnapshot(),
      simTimeSec: 3.0,
      cameraMode: 'isometric',
      cameraPosition: new THREE.Vector3(12, 20, 18),
      cameraYawRad: 0.78,
      cameraPitchRad: 0.61,
      playerRig: null,
      playerFpHands: null,
      npcRigs: new Map(),
      buildings: [],
      roadSystem: null,
      audioSignal: { contextState: 'uninitialized', masterRms: 0, masterPeak: 0, activeLoops: [] },
    });
    const totalResidents = Object.values(nightQa.interiors.byBuilding).reduce(
      (acc, entry) => acc + entry.residents,
      0,
    );
    expect(totalResidents).toBeGreaterThan(0);
  });

  it('tallies residents cooking in neighbor_house under residents (workers === 0) and commercial workers cooking in bakery under workers (residents === 0)', () => {
    const engine = new GameEngine({ seed: 'qa-diag-cook-role', enableRandomEvents: false });
    engine.devTeleport('vila_aurora');
    engine.devSetTimeOfDay(8, 30);
    const baseSnap = engine.getSnapshot();
    const fixed = getFixedWorld();

    const neighborHouse = fixed.buildings.find((b) => b.kind === 'neighbor_house')!;
    const bakery = fixed.buildings.find((b) => b.kind === 'bakery')!;

    const findFloorInside = (b: typeof neighborHouse): { tx: number; ty: number } => {
      for (let ty = b.minTy; ty <= b.maxTy; ty += 1) {
        for (let tx = b.minTx; tx <= b.maxTx; tx += 1) {
          if (isInteriorFloorTile(engine.world.getTile(tx, ty)) && engine.world.getBuildingAt(tx, ty)?.id === b.id) {
            return { tx, ty };
          }
        }
      }
      return { tx: Math.floor((b.minTx + b.maxTx) / 2), ty: Math.floor((b.minTy + b.maxTy) / 2) };
    };

    const houseFloor = findFloorInside(neighborHouse);
    const bakeryFloor = findFloorInside(bakery);
    const templateNpc = baseSnap.npcs[0]!;
    expect(templateNpc).toBeDefined();

    const syntheticSnap = {
      ...baseSnap,
      npcs: [
        {
          ...templateNpc,
          id: 'test_res_cook',
          x: houseFloor.tx,
          y: houseFloor.ty,
          tileX: houseFloor.tx,
          tileY: houseFloor.ty,
          buildingId: neighborHouse.id,
          roleInBuilding: 'resident' as const,
          activity: 'cooking' as const,
        },
        {
          ...templateNpc,
          id: 'test_bakery_cook',
          x: bakeryFloor.tx,
          y: bakeryFloor.ty,
          tileX: bakeryFloor.tx,
          tileY: bakeryFloor.ty,
          buildingId: bakery.id,
          roleInBuilding: 'worker' as const,
          activity: 'cooking' as const,
        },
      ],
    };

    const qa = buildQaDebugSnapshot({
      snapshot: syntheticSnap,
      simTimeSec: 1.5,
      cameraMode: 'isometric',
      cameraPosition: new THREE.Vector3(20, 20, 20),
      cameraYawRad: 0.78,
      cameraPitchRad: 0.61,
      playerRig: null,
      playerFpHands: null,
      npcRigs: new Map(),
      buildings: [],
      roadSystem: null,
      audioSignal: { contextState: 'uninitialized', masterRms: 0, masterPeak: 0, activeLoops: [] },
    });

    expect(qa.interiors.byBuilding[neighborHouse.id]?.residents).toBe(1);
    expect(qa.interiors.byBuilding[neighborHouse.id]?.workers).toBe(0);
    expect(qa.interiors.byBuilding[bakery.id]?.workers).toBe(1);
    expect(qa.interiors.byBuilding[bakery.id]?.residents).toBe(0);
    // 4 remaining open commercial venues in Vila Aurora are genuinely unstaffed -> KS-D fires honestly!
    expect(qa.interiors.openCommercialEmptyCount).toBe(4);
    expect(qa.killSwitches.ksD_emptyOpenEstablishments).toBe(true);
  });

  it('detects 3P interior wall clip (KS-E), 1P empty-handed zombie hands (KS-F), and cutaway floating signs/awnings (KS-G)', () => {
    const engine = new GameEngine({ seed: 'qa-diag-cam' });
    const fixed = getFixedWorld();
    const market = fixed.buildings.find((b) => b.kind === 'market_building')!;
    const cx = Math.floor((market.minTx + market.maxTx) / 2);
    const cy = Math.floor((market.minTy + market.maxTy) / 2);

    const saved = engine.serialize();
    saved.tileX = cx;
    saved.tileY = cy;
    saved.playerX = cx;
    saved.playerY = cy;
    const insideEngine = GameEngine.deserialize(saved)!;
    const insideSnap = insideEngine.getSnapshot();
    expect(insideSnap.player.currentBuildingId).toBe(market.id);

    // 1. KS-E: 3P camera collapsed to 0.25m from player head inside market
    const pWorld = tileToWorld3D(insideSnap.player.x, insideSnap.player.y, 1.55);
    const qa3p = buildQaDebugSnapshot({
      snapshot: insideSnap,
      simTimeSec: 1.0,
      cameraMode: 'third_person',
      cameraPosition: new THREE.Vector3(pWorld.x + 0.25, pWorld.y, pWorld.z),
      cameraYawRad: 0,
      cameraPitchRad: 0,
      playerRig: null,
      playerFpHands: null,
      npcRigs: new Map(),
      buildings: [],
      roadSystem: null,
      audioSignal: { contextState: 'uninitialized', masterRms: 0, masterPeak: 0, activeLoops: [] },
    });
    expect(qa3p.camera.wallClipDetected).toBe(true);
    expect(qa3p.killSwitches.ksE_camera3pInteriorBlocked).toBe(true);

    // 2. KS-F: 1P empty-handed zombie hands visible
    const fpHands = createFirstPersonHandsRig(insideSnap.player.appearance);
    fpHands.update(insideSnap.player.appearance, null, 0, 0, 0, true, 16 / 9);
    const qa1p = buildQaDebugSnapshot({
      snapshot: insideSnap,
      simTimeSec: 1.0,
      cameraMode: 'first_person',
      cameraPosition: new THREE.Vector3(pWorld.x, pWorld.y, pWorld.z),
      cameraYawRad: 0,
      cameraPitchRad: 0,
      playerRig: null,
      playerFpHands: fpHands,
      npcRigs: new Map(),
      buildings: [],
      roadSystem: null,
      audioSignal: { contextState: 'uninitialized', masterRms: 0, masterPeak: 0, activeLoops: [] },
    });
    expect(qa1p.camera.fpHandsVisible).toBe(true);
    expect(qa1p.killSwitches.ksF_fpZombieHands).toBe(true);
    fpHands.dispose();

    // 3. KS-G: Isometric cutaway on commercial market leaves sign/awning floating
    const matLib = createWorldMaterialLibrary3D();
    const chunks = insideEngine.getVisibleChunks(1, cx, cy);
    const allBuildings = chunks.flatMap((ch) => buildChunkBuildings3D(ch, matLib));
    updateBuildingsState(allBuildings, {
      activeBuildingId: market.id,
      isIsometric: true,
      openDoors: new Set(),
      lockedDoors: new Set(),
      litRooms: new Set(),
      lightsOnFactor: 0,
      dt: 0.016,
    });
    const marketBuilt = allBuildings.find((b) => b.id === market.id)!;
    expect(countCutawayFloatingExteriorMeshes(marketBuilt)).toBeGreaterThan(0);

    const qaIso = buildQaDebugSnapshot({
      snapshot: insideSnap,
      simTimeSec: 1.0,
      cameraMode: 'isometric',
      cameraPosition: new THREE.Vector3(pWorld.x + 20, 22, pWorld.z + 20),
      cameraYawRad: Math.PI / 4,
      cameraPitchRad: 0.61,
      playerRig: null,
      playerFpHands: null,
      npcRigs: new Map(),
      buildings: allBuildings,
      roadSystem: null,
      audioSignal: { contextState: 'uninitialized', masterRms: 0, masterPeak: 0, activeLoops: [] },
    });
    expect(qaIso.camera.cutawayBuildingId).toBe(market.id);
    expect(qaIso.camera.cutawayFloatingExteriorMeshes).toBeGreaterThan(0);
    expect(qaIso.killSwitches.ksG_cutawayFloatingSignOrAwning).toBe(true);

    matLib.dispose();
  });

  it('exposes safe headless audio signal telemetry via ProceduralSoundEngine', () => {
    const audio = new ProceduralSoundEngine();
    const signal = audio.getSignalMetrics();
    expect(signal.contextState).toBe('uninitialized');
    expect(signal.masterRms).toBe(0);
    expect(signal.masterPeak).toBe(0);
    expect(signal.activeLoops).toEqual([]);

    const metrics = audio.getAudioDebugMetrics();
    expect(metrics.signal).toEqual(signal);
    expect(readCharacterLimbSample(null)).toEqual({ lHip: 0, rHip: 0, lShoulder: 0, rShoulder: 0 });
    audio.destroy();
  });

  it('validates 3P interior wallClipDetected accurately across west/north/east/south walls without half-tile bias (B1)', () => {
    const engine = new GameEngine({ seed: 'qa-diag-wall-bounds' });
    const fixed = getFixedWorld();
    const home = fixed.buildings.find((b) => b.id === 'player_home')!;
    // player_home spans minTx=4..maxTx=8, minTy=4..maxTy=8 (exterior walls at 7.0m and 17.0m)
    const saved = engine.serialize();
    saved.tileX = 6;
    saved.tileY = 6;
    saved.playerX = 6;
    saved.playerY = 6;
    const insideEngine = GameEngine.deserialize(saved)!;
    const insideSnap = insideEngine.getSnapshot();
    expect(insideSnap.player.currentBuildingId).toBe(home.id);

    const probeWallClip = (x: number, z: number) =>
      buildQaDebugSnapshot({
        snapshot: insideSnap,
        simTimeSec: 1.0,
        cameraMode: 'third_person',
        cameraPosition: new THREE.Vector3(x, 1.8, z),
        cameraYawRad: 0,
        cameraPitchRad: 0,
        playerRig: null,
        playerFpHands: null,
        npcRigs: new Map(),
        buildings: [],
        roadSystem: null,
        audioSignal: { contextState: 'uninitialized', masterRms: 0, masterPeak: 0, activeLoops: [] },
      });

    // Valid interior camera 1.0m strictly inside each wall -> false
    expect(probeWallClip(8.0, 12.0).camera.wallClipDetected).toBe(false); // 1.0m inside west wall (7.0m)
    expect(probeWallClip(16.0, 12.0).camera.wallClipDetected).toBe(false); // 1.0m inside east wall (17.0m)
    expect(probeWallClip(12.0, 8.0).camera.wallClipDetected).toBe(false); // 1.0m inside north wall (7.0m)
    expect(probeWallClip(12.0, 16.0).camera.wallClipDetected).toBe(false); // 1.0m inside south wall (17.0m)

    // Clipped cameras 0.8m outside each wall -> true (KS-E active)
    const eastClip = probeWallClip(17.8, 12.0);
    expect(eastClip.camera.wallClipDetected).toBe(true);
    expect(eastClip.killSwitches.ksE_camera3pInteriorBlocked).toBe(true);
    expect(probeWallClip(6.2, 12.0).camera.wallClipDetected).toBe(true); // 0.8m outside west wall
    expect(probeWallClip(12.0, 6.2).camera.wallClipDetected).toBe(true); // 0.8m outside north wall
    expect(probeWallClip(12.0, 17.8).camera.wallClipDetected).toBe(true); // 0.8m outside south wall
  });

  it('returns 0.0m in computeCrosswalkAlignmentMaxErrM when 3D stripes match getCanonicalCrosswalks() and honestly catches 2.0m drift (B1)', () => {
    const canonical = getCanonicalCrosswalks();
    expect(canonical.length).toBeGreaterThan(0);

    const buildSyntheticRoadSystem = (driftFirstCrosswalkM = 0) => {
      const totalStripes = canonical.length * 6;
      const geom = new THREE.BoxGeometry(0.4, 0.02, 1.2);
      const mat = new THREE.MeshBasicMaterial();
      const inst = new THREE.InstancedMesh(geom, mat, totalStripes);
      inst.name = 'road_white_markings';
      inst.userData.zebraOffset = 0;
      inst.userData.zebraCount = totalStripes;

      const m = new THREE.Matrix4();
      let idx = 0;
      for (let c = 0; c < canonical.length; c += 1) {
        const zone = canonical[c]!;
        const wp = tileToWorld3D(zone.centerX, zone.centerY);
        const drift = c === 0 ? driftFirstCrosswalkM : 0;
        for (let s = -2.5; s <= 2.5; s += 1.0) {
          const off = s * 1.05;
          m.makeTranslation(
            wp.x + zone.normalX * off + zone.tangentX * drift,
            0.03,
            wp.z + zone.normalY * off + zone.tangentY * drift,
          );
          inst.setMatrixAt(idx, m);
          idx += 1;
        }
      }
      inst.instanceMatrix.needsUpdate = true;

      const sectorGroup = new THREE.Group();
      sectorGroup.add(inst);
      return {
        roadSystem: {
          group: sectorGroup,
          sectors: [{ id: 0, sx: 0, sz: 0, group: sectorGroup, bounds: new THREE.Box3() }],
          roadCorridorMask: new Uint8Array(0),
        },
        dispose: () => {
          geom.dispose();
          mat.dispose();
        },
      };
    };

    const aligned = buildSyntheticRoadSystem(0);
    const errM = computeCrosswalkAlignmentMaxErrM(aligned.roadSystem);
    expect(errM).toBeCloseTo(0, 4);

    // Injecting a real 2.0m offset on a single crosswalk cluster MUST be detected honestly!
    const drifted = buildSyntheticRoadSystem(2.0);
    const driftedErrM = computeCrosswalkAlignmentMaxErrM(drifted.roadSystem);
    expect(driftedErrM).toBeGreaterThan(1.9);
    expect(driftedErrM).toBeLessThan(2.1);

    // Also confirm QaTelemetryTracker.reset() clears cached crosswalk error/roadSystem reference
    const tracker = new QaTelemetryTracker();
    expect(tracker.getCrosswalkAlignmentMaxErrM(aligned.roadSystem)).toBe(0);
    expect(tracker.getCrosswalkAlignmentMaxErrM(drifted.roadSystem)).toBeGreaterThan(1.9);
    tracker.reset();
    expect(tracker.getCrosswalkAlignmentMaxErrM(null)).toBe(0);

    aligned.dispose();
    drifted.dispose();
  });

  it('detects movingSidewaysWhileStopped at 60 FPS (dt = 1/60, lateralSpeed = 0.5, deltaLat = 0.0083) and recovers from negative dt (B2)', () => {
    const engine = new GameEngine({ seed: 'qa-diag-60fps-crab' });
    const baseSnap = engine.getSnapshot();
    const tracker = new QaTelemetryTracker();

    const makeSnapWithCar = (x: number, y: number, speed: number, heading: number) => ({
      ...baseSnap,
      trafficVehicles: [
        {
          id: 'traffic_60fps_1',
          kind: 'sedan' as const,
          color: 0x336699,
          driverPersonaId: 'npc_0001',
          driverName: 'Tester',
          driverAppearance: {
            skinHex: baseSnap.player.appearance.skinHex,
            hairHex: baseSnap.player.appearance.hairHex,
            shirtHex: baseSnap.player.appearance.shirtHex,
            pantsHex: baseSnap.player.appearance.pantsHex,
            accentHex: baseSnap.player.appearance.accentHex,
          },
          x,
          y,
          heading,
          speed,
          vx: Math.cos(heading) * speed,
          vy: Math.sin(heading) * speed,
          lateralSpeed: 0,
          steeringAngle: 0,
          wheelSpinPhase: 0,
          pitch: 0,
          roll: 0,
          brakeLightsOn: speed < 0.05,
          headlightsOn: false,
          turnSignal: 'none' as const,
          stuckSeconds: 0,
          health: 100,
        },
      ],
    });

    const dt60 = 1 / 60;
    const lateralSpeed = 0.5; // tiles/s -> deltaLat = 0.00833 < 0.01
    const snap0 = makeSnapWithCar(20, 12, 0, 0);
    tracker.recordFrame(snap0, 10.0);
    const snap1 = makeSnapWithCar(20, 12 + lateralSpeed * dt60, 0, 0);
    tracker.recordFrame(snap1, 10.0 + dt60);

    const qa60 = buildQaDebugSnapshot({
      snapshot: snap1,
      simTimeSec: 10.0 + dt60,
      cameraMode: 'isometric',
      cameraPosition: new THREE.Vector3(40, 20, 40),
      cameraYawRad: 0.78,
      cameraPitchRad: 0.61,
      playerRig: null,
      playerFpHands: null,
      npcRigs: new Map(),
      buildings: [],
      roadSystem: null,
      audioSignal: { contextState: 'uninitialized', masterRms: 0, masterPeak: 0, activeLoops: [] },
      tracker,
    });

    const v60 = qa60.traffic.vehicles[0]!;
    expect(v60.lateralSpeed).toBeCloseTo(0.5, 3);
    expect(v60.movingSidewaysWhileStopped).toBe(true);
    expect(qa60.killSwitches.ksB_trafficCrabbingOrSidewalk).toBe(true);

    // Negative dt (clock/sim reset backward) re-seeds prev cleanly instead of getting stuck
    const snapReset = makeSnapWithCar(20, 12, 0, 0);
    tracker.recordFrame(snapReset, 0.5);
    const snapAfterReset = makeSnapWithCar(20, 12 + lateralSpeed * dt60, 0, 0);
    tracker.recordFrame(snapAfterReset, 0.5 + dt60);

    const qaAfterReset = buildQaDebugSnapshot({
      snapshot: snapAfterReset,
      simTimeSec: 0.5 + dt60,
      cameraMode: 'isometric',
      cameraPosition: new THREE.Vector3(40, 20, 40),
      cameraYawRad: 0.78,
      cameraPitchRad: 0.61,
      playerRig: null,
      playerFpHands: null,
      npcRigs: new Map(),
      buildings: [],
      roadSystem: null,
      audioSignal: { contextState: 'uninitialized', masterRms: 0, masterPeak: 0, activeLoops: [] },
      tracker,
    });
    expect(qaAfterReset.traffic.vehicles[0]!.lateralSpeed).toBeCloseTo(0.5, 3);
    expect(qaAfterReset.traffic.vehicles[0]!.movingSidewaysWhileStopped).toBe(true);
  });

  it('keeps midpoint-heading lateralRatio scale-invariant at 20x speed while still catching genuine moving crabbing', () => {
    const engine = new GameEngine({ seed: 'qa-diag-20x-midpoint' });
    const baseSnap = engine.getSnapshot();
    const tracker = new QaTelemetryTracker();

    const make20xSnap = (
      x: number,
      y: number,
      heading: number,
      speed: number,
      latSpeed = 0,
    ) => ({
      ...baseSnap,
      speed: 20 as const,
      trafficVehicles: [
        {
          id: 'traffic_20x_1',
          kind: 'sedan' as const,
          color: 0x336699,
          driverPersonaId: 'npc_0001',
          driverName: 'Tester',
          driverAppearance: {
            skinHex: baseSnap.player.appearance.skinHex,
            hairHex: baseSnap.player.appearance.hairHex,
            shirtHex: baseSnap.player.appearance.shirtHex,
            pantsHex: baseSnap.player.appearance.pantsHex,
            accentHex: baseSnap.player.appearance.accentHex,
          },
          x,
          y,
          heading,
          speed,
          vx: Math.cos(heading) * speed - Math.sin(heading) * latSpeed,
          vy: Math.sin(heading) * speed + Math.cos(heading) * latSpeed,
          lateralSpeed: latSpeed,
          steeringAngle: 0.35,
          wheelSpinPhase: 0,
          pitch: 0,
          roll: 0,
          brakeLightsOn: false,
          headlightsOn: false,
          turnSignal: 'right' as const,
          stuckSeconds: 0,
          health: 100,
        },
      ],
    });

    // 1. Pure circular Ackermann arc at 20x speed (dTheta = 0.5 rad over 0.05s real = 1.0s sim):
    // chord aligns identically with midpoint heading -> lateralRatio === 0 (zero 20x false positive!)
    const R = 3.0;
    const h0 = 0;
    const h1 = 0.5;
    const cx = 20;
    const cy = 14 + R;
    const x0 = cx + R * Math.sin(h0);
    const y0 = cy - R * Math.cos(h0);
    const x1 = cx + R * Math.sin(h1);
    const y1 = cy - R * Math.cos(h1);

    const s0 = make20xSnap(x0, y0, h0, 4.0, 0);
    const s1 = make20xSnap(x1, y1, h1, 4.0, 0);
    tracker.recordFrame(s0, 1.0);
    tracker.recordFrame(s1, 1.05);

    const qaArc = buildQaDebugSnapshot({
      snapshot: s1,
      simTimeSec: 1.05,
      cameraMode: 'isometric',
      cameraPosition: new THREE.Vector3(40, 20, 40),
      cameraYawRad: 0.78,
      cameraPitchRad: 0.61,
      playerRig: null,
      playerFpHands: null,
      npcRigs: new Map(),
      buildings: [],
      roadSystem: null,
      audioSignal: { contextState: 'uninitialized', masterRms: 0, masterPeak: 0, activeLoops: [] },
      tracker,
    });
    expect(qaArc.traffic.vehicles[0]!.lateralRatio).toBeLessThan(0.01);
    expect(qaArc.killSwitches.ksB_trafficCrabbingOrSidewalk).toBe(false);

    // 1b. Braking to a stop at 20x speed (prevSpeed = 4.0 -> currSpeed = 0 after 2.5 tiles forward with 0.03 residual arc)
    const brake0 = make20xSnap(20, 14, 0, 4.0, 0);
    const brake1 = make20xSnap(22.5, 14.03, 0, 0, 0);
    tracker.recordFrame(brake0, 1.5);
    tracker.recordFrame(brake1, 1.55);
    const qaBrake = buildQaDebugSnapshot({
      snapshot: brake1,
      simTimeSec: 1.55,
      cameraMode: 'isometric',
      cameraPosition: new THREE.Vector3(40, 20, 40),
      cameraYawRad: 0.78,
      cameraPitchRad: 0.61,
      playerRig: null,
      playerFpHands: null,
      npcRigs: new Map(),
      buildings: [],
      roadSystem: null,
      audioSignal: { contextState: 'uninitialized', masterRms: 0, masterPeak: 0, activeLoops: [] },
      tracker,
    });
    expect(qaBrake.traffic.vehicles[0]!.movingSidewaysWhileStopped).toBe(false);
    expect(qaBrake.killSwitches.ksB_trafficCrabbingOrSidewalk).toBe(false);

    // 2. Genuine moving crabbing (heading locked at 0 while sliding diagonally +0.8 in Y and +1.0 in X)
    const crab0 = make20xSnap(20, 14, 0, 4.0, 0);
    const crab1 = make20xSnap(21.0, 14.8, 0, 4.0, 0);
    tracker.recordFrame(crab0, 2.0);
    tracker.recordFrame(crab1, 2.05);

    const qaCrab = buildQaDebugSnapshot({
      snapshot: crab1,
      simTimeSec: 2.05,
      cameraMode: 'isometric',
      cameraPosition: new THREE.Vector3(40, 20, 40),
      cameraYawRad: 0.78,
      cameraPitchRad: 0.61,
      playerRig: null,
      playerFpHands: null,
      npcRigs: new Map(),
      buildings: [],
      roadSystem: null,
      audioSignal: { contextState: 'uninitialized', masterRms: 0, masterPeak: 0, activeLoops: [] },
      tracker,
    });
    expect(qaCrab.traffic.vehicles[0]!.lateralRatio).toBeGreaterThan(0.5);
    expect(qaCrab.killSwitches.ksB_trafficCrabbingOrSidewalk).toBe(true);
  });

  it('enforces strict movingSidewaysWhileStopped at 1x (no 0.35 escape hatch) and limits braking exemption to speedScale>1/prevSpeed>=0.05 with ratio<=0.15', () => {
    const engine = new GameEngine({ seed: 'qa-diag-strict-stopped-guard' });
    const baseSnap = engine.getSnapshot();

    const makeCarSnap = (
      speedScale: 1 | 20,
      id: string,
      x: number,
      y: number,
      heading: number,
      speed: number,
    ) => ({
      ...baseSnap,
      speed: speedScale,
      trafficVehicles: [
        {
          id,
          kind: 'sedan' as const,
          color: 0x336699,
          driverPersonaId: 'npc_0001',
          driverName: 'Tester',
          driverAppearance: {
            skinHex: baseSnap.player.appearance.skinHex,
            hairHex: baseSnap.player.appearance.hairHex,
            shirtHex: baseSnap.player.appearance.shirtHex,
            pantsHex: baseSnap.player.appearance.pantsHex,
            accentHex: baseSnap.player.appearance.accentHex,
          },
          x,
          y,
          heading,
          speed,
          vx: Math.cos(heading) * speed,
          vy: Math.sin(heading) * speed,
          lateralSpeed: 0,
          steeringAngle: 0,
          wheelSpinPhase: 0,
          pitch: 0,
          roll: 0,
          brakeLightsOn: speed < 0.05,
          headlightsOn: false,
          turnSignal: 'none' as const,
          stuckSeconds: 0,
          health: 100,
        },
      ],
    });

    const evalQa = (snapshot: ReturnType<typeof makeCarSnap>, simTimeSec: number, tracker: QaTelemetryTracker) =>
      buildQaDebugSnapshot({
        snapshot,
        simTimeSec,
        cameraMode: 'isometric',
        cameraPosition: new THREE.Vector3(40, 20, 40),
        cameraYawRad: 0.78,
        cameraPitchRad: 0.61,
        playerRig: null,
        playerFpHands: null,
        npcRigs: new Map(),
        buildings: [],
        roadSystem: null,
        audioSignal: { contextState: 'uninitialized', masterRms: 0, masterPeak: 0, activeLoops: [] },
        tracker,
      });

    // 1. Stopped car (prevSpeed = 0, speed = 0) at 1x slid diagonally (dx = 0.20, dy = 0.06,
    //    |deltaLatMid| = 0.06, ratio = 0.2873 <= 0.35): MUST STILL trigger movingSidewaysWhileStopped & KS-B!
    const tracker1 = new QaTelemetryTracker();
    const diag0 = makeCarSnap(1, 'stopped_diag_1x', 20, 14, 0, 0);
    const diag1 = makeCarSnap(1, 'stopped_diag_1x', 20.2, 14.06, 0, 0);
    tracker1.recordFrame(diag0, 1.0);
    tracker1.recordFrame(diag1, 1.5);
    const qaDiag = evalQa(diag1, 1.5, tracker1);
    const vDiag = qaDiag.traffic.vehicles[0]!;
    expect(vDiag.onSidewalk).toBe(false);
    expect(vDiag.lateralRatio).toBeLessThan(0.35);
    expect(vDiag.movingSidewaysWhileStopped).toBe(true);
    expect(qaDiag.killSwitches.ksB_trafficCrabbingOrSidewalk).toBe(true);

    // 1b. Even a shallow stopped diagonal slide at 1x (dx = 0.50, dy = 0.02, ratio = 0.04 <= 0.15)
    //     has ZERO ratio escape hatch when speedScale === 1 && |prevSpeed| < 0.05!
    const tracker1b = new QaTelemetryTracker();
    const shallow0 = makeCarSnap(1, 'stopped_shallow_1x', 20, 14, 0, 0);
    const shallow1 = makeCarSnap(1, 'stopped_shallow_1x', 20.5, 14.02, 0, 0);
    tracker1b.recordFrame(shallow0, 1.0);
    tracker1b.recordFrame(shallow1, 1.5);
    const qaShallow = evalQa(shallow1, 1.5, tracker1b);
    expect(qaShallow.traffic.vehicles[0]!.onSidewalk).toBe(false);
    expect(qaShallow.traffic.vehicles[0]!.lateralRatio).toBeLessThan(0.15);
    expect(qaShallow.traffic.vehicles[0]!.movingSidewaysWhileStopped).toBe(true);
    expect(qaShallow.killSwitches.ksB_trafficCrabbingOrSidewalk).toBe(true);

    // 2. Moving car braking cleanly to 0 at 20x along a smooth Ackermann curve
    //    (dx = 2.5, dy = 0.30, dH = 0.08 -> thetaMid = 0.04, deltaLatMid = 0.1998, ratio = 0.0793 <= 0.15):
    //    MUST NOT false-positive!
    const tracker2 = new QaTelemetryTracker();
    const smoothBrake0 = makeCarSnap(20, 'smooth_brake_20x', 20, 14, 0, 4.0);
    const smoothBrake1 = makeCarSnap(20, 'smooth_brake_20x', 22.5, 14.3, 0.08, 0);
    tracker2.recordFrame(smoothBrake0, 1.0);
    tracker2.recordFrame(smoothBrake1, 1.05);
    const qaSmoothBrake = evalQa(smoothBrake1, 1.05, tracker2);
    const vSmooth = qaSmoothBrake.traffic.vehicles[0]!;
    expect(vSmooth.onSidewalk).toBe(false);
    expect(vSmooth.lateralRatio).toBeGreaterThan(0.05);
    expect(vSmooth.lateralRatio).toBeLessThanOrEqual(0.15);
    expect(vSmooth.movingSidewaysWhileStopped).toBe(false);
    expect(qaSmoothBrake.killSwitches.ksB_trafficCrabbingOrSidewalk).toBe(false);

    // 3. Moving car braking to 0 at 20x while crabbing (dx = 1.0, dy = 0.30, h = 0 -> ratio = 0.2873 > 0.15):
    //    MUST trigger movingSidewaysWhileStopped & KS-B (old 0.35 threshold missed this)!
    const tracker3 = new QaTelemetryTracker();
    const crabBrake0 = makeCarSnap(20, 'crab_brake_20x', 20, 14, 0, 4.0);
    const crabBrake1 = makeCarSnap(20, 'crab_brake_20x', 21.0, 14.3, 0, 0);
    tracker3.recordFrame(crabBrake0, 2.0);
    tracker3.recordFrame(crabBrake1, 2.05);
    const qaCrabBrake = evalQa(crabBrake1, 2.05, tracker3);
    const vCrabBrake = qaCrabBrake.traffic.vehicles[0]!;
    expect(vCrabBrake.onSidewalk).toBe(false);
    expect(vCrabBrake.lateralRatio).toBeGreaterThan(0.15);
    expect(vCrabBrake.lateralRatio).toBeLessThan(0.35);
    expect(vCrabBrake.movingSidewaysWhileStopped).toBe(true);
    expect(qaCrabBrake.killSwitches.ksB_trafficCrabbingOrSidewalk).toBe(true);
  });

  it('uses per-slice traffic telemetry at 20x SwiftShader cadence without false positives while catching every mid-frame crabbing or stopped-sideways violation', () => {
    const engine = new GameEngine({ seed: 'qa-diag-r3-perslice', enableRandomEvents: false });
    engine.devTeleport('vila_aurora');
    engine.devSetTimeOfDay(8, 30);
    engine.setSpeed(20);
    const liveTracker = new QaTelemetryTracker();

    let liveMaxLat = 0;
    let liveSidewaysStopped = 0;
    let liveOnSidewalk = 0;
    let liveKsBCount = 0;
    for (let f = 0; f < 10; f += 1) {
      engine.step(0.25, (vehicles, sliceSimDt, speedScale, sliceIndex) => {
        liveTracker.recordTrafficSlice(vehicles, sliceSimDt, speedScale, sliceIndex);
      });
      const snap = engine.getSnapshot();
      liveTracker.recordFrame(snap, (f + 1) * 0.25);
      const qa = buildQaDebugSnapshot({
        snapshot: snap,
        simTimeSec: (f + 1) * 0.25,
        cameraMode: 'isometric',
        cameraPosition: new THREE.Vector3(36, 20, 36),
        cameraYawRad: 0.78,
        cameraPitchRad: 0.61,
        playerRig: null,
        playerFpHands: null,
        npcRigs: new Map(),
        buildings: [],
        roadSystem: null,
        audioSignal: { contextState: 'uninitialized', masterRms: 0, masterPeak: 0, activeLoops: [] },
        tracker: liveTracker,
      });
      for (const v of qa.traffic.vehicles) {
        if (Math.abs(v.speed) > 0.1) liveMaxLat = Math.max(liveMaxLat, v.lateralRatio);
        if (v.movingSidewaysWhileStopped) liveSidewaysStopped += 1;
        if (v.onSidewalk) liveOnSidewalk += 1;
      }
      if (qa.killSwitches.ksB_trafficCrabbingOrSidewalk) liveKsBCount += 1;
    }
    expect(liveMaxLat).toBeLessThanOrEqual(0.15);
    expect(liveSidewaysStopped).toBe(0);
    expect(liveOnSidewalk).toBe(0);
    expect(liveKsBCount).toBe(0);

    // Helper for synthetic 20-slice batches
    const baseSnap = engine.getSnapshot();
    const makeSnap = (
      id: string,
      x: number,
      y: number,
      heading: number,
      speed: number,
      lateralSpeed = 0,
    ) => ({
      ...baseSnap,
      speed: 20 as const,
      trafficVehicles: [
        {
          id,
          kind: 'sedan' as const,
          color: 0x336699,
          driverPersonaId: 'npc_0001',
          driverName: 'Tester',
          driverAppearance: {
            skinHex: baseSnap.player.appearance.skinHex,
            hairHex: baseSnap.player.appearance.hairHex,
            shirtHex: baseSnap.player.appearance.shirtHex,
            pantsHex: baseSnap.player.appearance.pantsHex,
            accentHex: baseSnap.player.appearance.accentHex,
          },
          x,
          y,
          heading,
          speed,
          vx: Math.cos(heading) * speed,
          vy: Math.sin(heading) * speed,
          lateralSpeed,
          steeringAngle: 0,
          wheelSpinPhase: 0,
          pitch: 0,
          roll: 0,
          brakeLightsOn: speed < 0.05,
          headlightsOn: false,
          turnSignal: 'none' as const,
          stuckSeconds: 0,
          health: 100,
        },
      ],
    });
    const toSlice = (
      id: string,
      x: number,
      y: number,
      heading: number,
      speed: number,
      lateralSpeed = 0,
    ): TrafficSliceTelemetrySample => ({
      id,
      x,
      y,
      heading,
      speed,
      vx: Math.cos(heading) * speed,
      vy: Math.sin(heading) * speed,
      lateralSpeed,
      stuckSeconds: 0,
    });
    const evalBatch = (snap: ReturnType<typeof makeSnap>, simTimeSec: number, tracker: QaTelemetryTracker) =>
      buildQaDebugSnapshot({
        snapshot: snap,
        simTimeSec,
        cameraMode: 'isometric',
        cameraPosition: new THREE.Vector3(40, 20, 40),
        cameraYawRad: 0.78,
        cameraPitchRad: 0.61,
        playerRig: null,
        playerFpHands: null,
        npcRigs: new Map(),
        buildings: [],
        roadSystem: null,
        audioSignal: { contextState: 'uninitialized', masterRms: 0, masterPeak: 0, activeLoops: [] },
        tracker,
      });

    // 1. 20-slice genuine 90-deg L-turn + braking-to-stop (straight 10 slices then pure Ackermann arc 10 slices):
    //    Per-slice telemetry reports honest low lateralRatio <= 0.10 & KS-B = false,
    //    whereas legacy single-call recordFrame over the 5s start->end endpoints false-triggers > 0.30!
    const sliceTracker = new QaTelemetryTracker();
    const legacyTracker = new QaTelemetryTracker();
    let cx = 10.0;
    let cy = 13.5;
    let ch = 0;
    const startSnap = makeSnap('lturn_20x', cx, cy, ch, 1.0);
    sliceTracker.recordTrafficSlice([toSlice('lturn_20x', cx, cy, ch, 1.0)], 0.25, 20, 0);
    sliceTracker.recordFrame(startSnap, 0.25);
    legacyTracker.recordFrame(startSnap, 0.25);

    for (let s = 0; s < 20; s += 1) {
      const spd = s < 10 ? 1.0 : s === 19 ? 0 : Math.max(0.4, 1.2 * (1 - (s - 10) / 10));
      const dTheta = s < 10 ? 0 : (Math.PI * 0.5) / 10;
      const thetaMid = ch + 0.5 * dTheta;
      const stepDist = s < 10 ? 0.25 : 0.22 * Math.max(0.15, 1 - (s - 10) / 12);
      cx += Math.cos(thetaMid) * stepDist;
      cy += Math.sin(thetaMid) * stepDist;
      ch += dTheta;
      sliceTracker.recordTrafficSlice([toSlice('lturn_20x', cx, cy, ch, spd)], 0.25, 20, s);
    }
    const endSnap = makeSnap('lturn_20x', cx, cy, ch, 0);
    sliceTracker.recordFrame(endSnap, 0.5);
    legacyTracker.recordFrame(endSnap, 0.5);

    const qaSliceLTurn = evalBatch(endSnap, 0.5, sliceTracker);
    expect(qaSliceLTurn.traffic.vehicles[0]!.onSidewalk).toBe(false);
    expect(qaSliceLTurn.traffic.vehicles[0]!.lateralRatio).toBeLessThanOrEqual(0.1);
    expect(qaSliceLTurn.traffic.vehicles[0]!.movingSidewaysWhileStopped).toBe(false);
    expect(qaSliceLTurn.killSwitches.ksB_trafficCrabbingOrSidewalk).toBe(false);

    const qaLegacyLTurn = evalBatch(endSnap, 0.5, legacyTracker);
    expect(qaLegacyLTurn.traffic.vehicles[0]!.lateralRatio).toBeGreaterThan(0.3);
    expect(qaLegacyLTurn.killSwitches.ksB_trafficCrabbingOrSidewalk).toBe(true);

    // 2. Real mid-frame moving crabbing on slice 5 at 20x followed by clean slices + stop at slice 19:
    //    MUST be caught and latched into KS-B = true!
    const crabTracker = new QaTelemetryTracker();
    let mx = 20;
    let my = 14;
    crabTracker.recordTrafficSlice([toSlice('mid_crab_20x', mx, my, 0, 4.0)], 0.25, 20, 0);
    crabTracker.recordFrame(makeSnap('mid_crab_20x', mx, my, 0, 4.0), 0.25);
    for (let s = 0; s < 20; s += 1) {
      if (s === 5) {
        mx += 0.5;
        my += 0.4; // lateral ratio = 0.6247 > 0.35!
        crabTracker.recordTrafficSlice([toSlice('mid_crab_20x', mx, my, 0, 4.0)], 0.25, 20, s);
      } else if (s === 19) {
        crabTracker.recordTrafficSlice([toSlice('mid_crab_20x', mx, my, 0, 0)], 0.25, 20, s);
      } else {
        mx += 1.0;
        crabTracker.recordTrafficSlice([toSlice('mid_crab_20x', mx, my, 0, 4.0)], 0.25, 20, s);
      }
    }
    const crabEndSnap = makeSnap('mid_crab_20x', mx, my, 0, 0);
    crabTracker.recordFrame(crabEndSnap, 0.5);
    const qaMidCrab = evalBatch(crabEndSnap, 0.5, crabTracker);
    expect(qaMidCrab.traffic.vehicles[0]!.lateralRatio).toBeGreaterThan(0.5);
    expect(qaMidCrab.killSwitches.ksB_trafficCrabbingOrSidewalk).toBe(true);

    // 3. Real mid-frame stopped-sideways shallow diagonal slide at 20x (prevSpeed = 0 -> speed = 0,
    //    dx = 0.50, dy = 0.02, ratio = 0.04 <= 0.15 -> ZERO ratio escape hatch at 20x!), then motionless:
    //    MUST be caught and latched into movingSidewaysWhileStopped = true & KS-B = true!
    const stopSlideTracker = new QaTelemetryTracker();
    let sx = 20;
    let sy = 14;
    stopSlideTracker.recordTrafficSlice([toSlice('stop_slide_20x', sx, sy, 0, 0)], 0.25, 20, 0);
    stopSlideTracker.recordFrame(makeSnap('stop_slide_20x', sx, sy, 0, 0), 0.25);
    for (let s = 0; s < 20; s += 1) {
      if (s === 5) {
        sx += 0.5;
        sy += 0.02;
      }
      stopSlideTracker.recordTrafficSlice([toSlice('stop_slide_20x', sx, sy, 0, 0)], 0.25, 20, s);
    }
    const stopSlideEnd = makeSnap('stop_slide_20x', sx, sy, 0, 0);
    stopSlideTracker.recordFrame(stopSlideEnd, 0.5);
    const qaStopSlide = evalBatch(stopSlideEnd, 0.5, stopSlideTracker);
    expect(qaStopSlide.traffic.vehicles[0]!.movingSidewaysWhileStopped).toBe(true);
    expect(qaStopSlide.killSwitches.ksB_trafficCrabbingOrSidewalk).toBe(true);

    // 4. Real braking-while-crabbing at 20x (prevSpeed = 4.0 -> speed = 0, ratio = 0.287 > 0.15):
    //    MUST be caught via recordTrafficSlice!
    const brakeCrabTracker = new QaTelemetryTracker();
    brakeCrabTracker.recordTrafficSlice([toSlice('brake_crab_20x', 20, 14, 0, 4.0)], 0.25, 20, 0);
    brakeCrabTracker.recordFrame(makeSnap('brake_crab_20x', 20, 14, 0, 4.0), 0.25);
    brakeCrabTracker.recordTrafficSlice([toSlice('brake_crab_20x', 21.0, 14.3, 0, 0)], 0.25, 20, 0);
    const brakeCrabEnd = makeSnap('brake_crab_20x', 21.0, 14.3, 0, 0);
    brakeCrabTracker.recordFrame(brakeCrabEnd, 0.5);
    const qaBrakeCrab = evalBatch(brakeCrabEnd, 0.5, brakeCrabTracker);
    expect(qaBrakeCrab.traffic.vehicles[0]!.movingSidewaysWhileStopped).toBe(true);
    expect(qaBrakeCrab.killSwitches.ksB_trafficCrabbingOrSidewalk).toBe(true);

    // 5. Clean moving slices (mild curve ratio ~0.05) followed by clean final stop (speed = 0, dx = dy = 0):
    //    MUST expose clean stopped state (T2-F10-01 compatibility)!
    const cleanStopTracker = new QaTelemetryTracker();
    let kx = 10.0;
    let ky = 13.5;
    cleanStopTracker.recordTrafficSlice([toSlice('clean_stop_20x', kx, ky, 0, 1.0)], 0.25, 20, 0);
    cleanStopTracker.recordFrame(makeSnap('clean_stop_20x', kx, ky, 0, 1.0), 0.25);
    for (let s = 0; s < 19; s += 1) {
      kx += 0.15;
      ky += 0.0075;
      cleanStopTracker.recordTrafficSlice([toSlice('clean_stop_20x', kx, ky, 0, 1.0)], 0.25, 20, s);
    }
    cleanStopTracker.recordTrafficSlice([toSlice('clean_stop_20x', kx, ky, 0, 0)], 0.25, 20, 19);
    const cleanStopEnd = makeSnap('clean_stop_20x', kx, ky, 0, 0);
    cleanStopTracker.recordFrame(cleanStopEnd, 0.5);
    const qaCleanStop = evalBatch(cleanStopEnd, 0.5, cleanStopTracker);
    expect(qaCleanStop.traffic.vehicles[0]!.onSidewalk).toBe(false);
    expect(qaCleanStop.traffic.vehicles[0]!.speed).toBe(0);
    expect(Math.abs(qaCleanStop.traffic.vehicles[0]!.lateralSpeed)).toBeLessThanOrEqual(0.05);
    expect(qaCleanStop.traffic.vehicles[0]!.movingSidewaysWhileStopped).toBe(false);
    expect(qaCleanStop.killSwitches.ksB_trafficCrabbingOrSidewalk).toBe(false);
  });

  it('suppresses umbrellas strictly indoors (!npc.buildingId) during rain and culls NPCs inside closed non-active buildings', () => {
    const fixed = getFixedWorld();
    const market = fixed.buildings.find((b) => b.id === 'market_building:16,4')!;
    const base = new GameEngine({ seed: 'm3-indoor-umbrella-test', enableRandomEvents: false });
    base.devSetTimeOfDay(12, 30);
    base.devSetWeather('storm', 0.95);
    const saved = base.serialize();
    saved.tileX = market.doorTile.tx;
    saved.tileY = market.doorTile.ty - 1;
    saved.playerX = market.doorTile.tx;
    saved.playerY = market.doorTile.ty - 1;
    const insideEngine = GameEngine.deserialize(saved, { enableRandomEvents: false });
    const snap = insideEngine.getSnapshot();
    expect(snap.player.currentBuildingId).toBe(market.id);

    const scene = new THREE.Scene();
    const charAssets = createCharacterAssetLibrary3D();
    const npcRigs = new Map<string, CharacterRig3D>();
    const npcAppearanceCache = new Map();
    const cam = new THREE.PerspectiveCamera(50, 16 / 9, 0.1, 200);
    const focusW = tileToWorld3D(snap.player.x, snap.player.y, 0);
    cam.position.set(focusW.x + 6, 12, focusW.z + 6);
    cam.lookAt(focusW.x, 0.9, focusW.z);
    cam.updateMatrixWorld(true);
    const frustum = new THREE.Frustum().setFromProjectionMatrix(
      new THREE.Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse),
    );

    try {
      const culled = syncActiveNpcs3D({
        snapshot: snap,
        scene,
        npcRigs,
        npcAppearanceCache,
        charAssets,
        activeBuildingId: market.id,
        activeNpcIdsScratch: new Set<string>(),
        rigSphereScratch: new THREE.Sphere(),
        frustum,
        camPos: cam.position,
        isShowcase: false,
        isRaining: true,
        simTime: 2.0,
        dt: 0.05,
        paused: false,
        getGroundElevation: () => ({ groundY: 0.17, seatTopY: 0.65, lyingSurfaceY: 0.73 }),
      });

      const marketWorkers = snap.npcs.filter(
        (n) => n.buildingId === market.id && n.roleInBuilding === 'worker',
      );
      expect(marketWorkers.length).toBeGreaterThanOrEqual(1);
      for (const worker of marketWorkers) {
        const rig = npcRigs.get(worker.id);
        expect(rig, `worker rig inside ${market.id}`).toBeDefined();
        expect(rig!.root.visible).toBe(true);
        // Strict outdoor-only umbrella: NEVER open umbrella indoors even during storm!
        expect(rig!.umbrella.visible).toBe(false);
      }

      // NPCs inside closed non-active buildings are culled (0 extra GPU draw calls)
      const otherBuildingNpcs = snap.npcs.filter(
        (n) => n.buildingId !== null && n.buildingId !== market.id,
      );
      expect(otherBuildingNpcs.length).toBeGreaterThan(0);
      expect(culled).toBeGreaterThanOrEqual(otherBuildingNpcs.length);
      for (const other of otherBuildingNpcs) {
        const rig = npcRigs.get(other.id);
        if (rig) {
          expect(rig.root.visible).toBe(false);
        }
      }
    } finally {
      for (const rig of npcRigs.values()) {
        disposeCharacterRig3D(rig);
      }
      charAssets.dispose();
    }
  });
});
