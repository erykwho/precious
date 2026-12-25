import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { GameEngine, getFixedWorld } from '@precious/core';
import { ProceduralSoundEngine } from '../src/audio/soundEngine';
import {
  createCharacterRig3D,
  createFirstPersonHandsRig,
  setCharacterRigLod,
  updateCharacterRig3D,
} from '../src/engine3d/characterBuilder3d';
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
  it('reports real frozen LOD2 NPCs (0 limb articulation) vs articulated LOD1 and sets KS-A truthfully', () => {
    const engine = new GameEngine({ seed: 'qa-diag-lod2' });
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
      bodyLean: 0,
      lateralLean: 0,
      posture: 'standing',
      simTime: 1.0,
    });

    const npcRigs = new Map<string, ReturnType<typeof createCharacterRig3D>>();
    const firstNpc = snap.npcs[0]!;
    const secondNpc = snap.npcs[1]!;

    const frozenRig = createCharacterRig3D(snap.player.appearance);
    setCharacterRigLod(frozenRig, 2);
    updateCharacterRig3D(frozenRig, {
      x: firstNpc.x,
      y: firstNpc.y,
      facingAngle: 0,
      lookAngle: 0,
      stridePhase: 1.5,
      strideAmplitude: 0.85,
      bodyLean: 0,
      lateralLean: 0,
      posture: 'standing',
      simTime: 1.0,
    });
    npcRigs.set(firstNpc.id, frozenRig);

    const activeRig = createCharacterRig3D(snap.player.appearance);
    setCharacterRigLod(activeRig, 1);
    updateCharacterRig3D(activeRig, {
      x: secondNpc.x,
      y: secondNpc.y,
      facingAngle: 0,
      lookAngle: 0,
      stridePhase: 1.5,
      strideAmplitude: 0.85,
      bodyLean: 0,
      lateralLean: 0,
      posture: 'standing',
      simTime: 1.0,
    });
    npcRigs.set(secondNpc.id, activeRig);

    const qa = buildQaDebugSnapshot({
      snapshot: snap,
      simTimeSec: 1.0,
      cameraMode: 'isometric',
      cameraPosition: new THREE.Vector3(30, 22, 30),
      cameraYawRad: Math.PI / 4,
      cameraPitchRad: 0.61,
      playerRig,
      playerFpHands: null,
      npcRigs,
      buildings: [],
      roadSystem: null,
      audioSignal: { contextState: 'uninitialized', masterRms: 0, masterPeak: 0, activeLoops: [] },
    });

    expect(qa.characters.playerSkinned).toBe(false);
    expect(Math.abs(qa.characters.playerLimbSampleRad.lHip)).toBeGreaterThan(0.1);
    expect(qa.characters.visibleNpcCount).toBe(2);
    expect(qa.characters.frozenLod2NpcCount).toBe(1);
    expect(qa.killSwitches.ksA_frozenNpcLimbs).toBe(true);

    const frozenSample = qa.characters.animatedNpcSamples.find((s) => s.id === firstNpc.id)!;
    const activeSample = qa.characters.animatedNpcSamples.find((s) => s.id === secondNpc.id)!;
    expect(frozenSample.lod).toBe(2);
    expect(frozenSample.lHipRad).toBe(0);
    expect(frozenSample.rHipRad).toBe(0);
    expect(frozenSample.lShoulderRad).toBe(0);
    expect(activeSample.lod).toBe(1);
    expect(Math.abs(activeSample.lHipRad)).toBeGreaterThan(0.1);

    // Also verify hasSkinnedMesh detects genuine THREE.SkinnedMesh rigs
    const skinnedFallback = getFallbackCharacterRig();
    expect(hasSkinnedMesh(skinnedFallback.scene)).toBe(true);
    expect(hasSkinnedMesh(playerRig.root)).toBe(false);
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
          steeringAngle: 0,
          wheelSpinPhase: 0,
          pitch: 0,
          roll: 0,
          brakeLightsOn: speed < 0.05,
          headlightsOn: false,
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

  it('measures real Core vs 3D crosswalk misalignment and open empty commercial establishments (KS-C, KS-D)', () => {
    const engine = new GameEngine({ seed: 'qa-diag-crosswalk' });
    engine.devSetTimeOfDay(10, 30); // Business hours
    const snap = engine.getSnapshot();

    const matLib = createWorldMaterialLibrary3D();
    const roadSystem = buildRoadRibbons3D(matLib);
    const errM = computeCrosswalkAlignmentMaxErrM(roadSystem);

    // At baseline (before Epoch 2 unification), core decals and 3D roadRibbon crosswalks genuinely diverge!
    expect(errM).toBeGreaterThan(1.5);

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
    expect(qa.killSwitches.ksC_pedestriansJaywalking).toBe(true);
    expect(qa.interiors.openCommercialEmptyCount).toBeGreaterThan(0);
    expect(qa.killSwitches.ksD_emptyOpenEstablishments).toBe(true);

    matLib.dispose();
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
});
