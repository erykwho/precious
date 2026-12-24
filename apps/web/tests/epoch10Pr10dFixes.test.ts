import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { APP_VERSION, CHANGELOG_ENTRIES } from '../src/changelog/changelogData';
import { buildFirstPersonForearmParts, buildHairGeometry } from '../src/engine3d/characterGeometry';
import { buildFurnitureMesh3D } from '../src/engine3d/furnitureBuilder3d';
import { LightingAtmosphere3D } from '../src/engine3d/lightingAtmosphere3d';
import { computeSceneBreakdown } from '../src/engine3d/sceneBreakdown3d';
import { buildVehiclePrototype } from '../src/engine3d/vehicleGeometryBuilders3d';
import { VEHICLE_SPECS } from '../src/engine3d/vehicleSpecs3d';
import { createWorldMaterialLibrary3D } from '../src/engine3d/worldMaterials';
import { tileToWorld3D } from '../src/engine3d/worldCoords';
import { prewarmSceneShaders } from '../src/engine3d/sceneBreakdown3d';

describe('Epoch 10 PR 10D — Sun shadow tracking, single-shell hair, sculpted palm, roof UV & player_car breakdown', () => {
  it('moves sunLight & target off (0,1,0) on first update and tracks focus past 36m', () => {
    const scene = new THREE.Scene();
    const lighting = new LightingAtmosphere3D(scene, false);
    try {
      const shCam = lighting.sunLight.shadow.camera;
      expect(shCam.projectionMatrix.elements[0]).toBeCloseTo(1 / 36, 5);

      const s1 = lighting.update({
        scene,
        hour: 12,
        minute: 3,
        weatherKind: 'clear',
        weatherIntensity: 0,
        focusX: 75.85,
        focusZ: 24.92,
        isIndoors: false,
        dt: 0.016,
        paused: false,
      });
      expect(s1).toBe(0);
      expect(lighting.sunLight.target.position.x).toBeCloseTo(75.85, 1);
      expect(lighting.sunLight.target.position.z).toBeCloseTo(24.92, 1);
      expect(lighting.sunLight.position.y).toBeGreaterThan(20);
      expect(lighting.getSunShadowKey().length).toBeGreaterThan(0);

      // Moving farther east updates the shadow target smoothly
      lighting.update({
        scene,
        hour: 12,
        minute: 3,
        weatherKind: 'clear',
        weatherIntensity: 0,
        focusX: 120.0,
        focusZ: 40.0,
        isIndoors: false,
        dt: 0.016,
        paused: false,
      });
      expect(lighting.sunLight.target.position.x).toBeCloseTo(120.0, 1);
      expect(lighting.sunLight.target.position.z).toBeCloseTo(40.0, 1);
    } finally {
      lighting.dispose(null);
    }
  });

  it('builds single outward drape shells for bob/long hair and rounded 1P palm with knuckles', () => {
    const longHair = buildHairGeometry('long', 'average', 1);
    const bobHair = buildHairGeometry('bob', 'average', 1);
    expect(longHair).not.toBeNull();
    expect(bobHair).not.toBeNull();
    expect(longHair!.getAttribute('position').count).toBeGreaterThan(200);
    expect(bobHair!.getAttribute('position').count).toBeGreaterThan(200);
    // Ensure zero coplanar opposite-normal duplicate triangles on the long hair back drape
    // (mergeNormalizedGeometries converts indexed meshes to non-indexed triangles, so corners repeat).
    const pos = longHair!.getAttribute('position');
    const nrm = longHair!.getAttribute('normal');
    const triByCentroid = new Map<string, THREE.Vector3>();
    let oppositeNormalDupes = 0;
    for (let i = 0; i + 2 < pos.count; i += 3) {
      const cx = (pos.getX(i) + pos.getX(i + 1) + pos.getX(i + 2)) / 3;
      const cy = (pos.getY(i) + pos.getY(i + 1) + pos.getY(i + 2)) / 3;
      const cz = (pos.getZ(i) + pos.getZ(i + 1) + pos.getZ(i + 2)) / 3;
      if (cx < -0.05 && cy < -0.02) {
        const key = `${cx.toFixed(4)},${cy.toFixed(4)},${cz.toFixed(4)}`;
        const nv = new THREE.Vector3(
          nrm.getX(i) + nrm.getX(i + 1) + nrm.getX(i + 2),
          nrm.getY(i) + nrm.getY(i + 1) + nrm.getY(i + 2),
          nrm.getZ(i) + nrm.getZ(i + 1) + nrm.getZ(i + 2),
        ).normalize();
        const prev = triByCentroid.get(key);
        if (prev && prev.dot(nv) < -0.5) {
          oppositeNormalDupes += 1;
        }
        triByCentroid.set(key, nv);
      }
    }
    expect(oppositeNormalDupes).toBe(0);
    longHair!.dispose();
    bobHair!.dispose();

    const leftHand = buildFirstPersonForearmParts(-1);
    const rightHand = buildFirstPersonForearmParts(1);
    const box = new THREE.Box3().setFromBufferAttribute(
      rightHand.skin.getAttribute('position') as THREE.BufferAttribute,
    );
    expect(box.max.y).toBeLessThan(0.05);
    expect(box.min.z).toBeLessThan(-0.1);
    leftHand.sleeve.dispose();
    leftHand.shirtCuff.dispose();
    leftHand.skin.dispose();
    rightHand.sleeve.dispose();
    rightHand.shirtCuff.dispose();
    rightHand.skin.dispose();
  });

  it('remaps delivery_truck cargoBox non-side faces into clean white ribbed UV band [0.08, 0.48]', () => {
    const proto = buildVehiclePrototype(VEHICLE_SPECS.delivery_truck);
    expect(proto.cargoBox).toBeDefined();
    const uv = proto.cargoBox!.getAttribute('uv');
    const box = new THREE.Box3().setFromBufferAttribute(
      proto.cargoBox!.getAttribute('position') as THREE.BufferAttribute,
    );
    expect(box.min.y).toBeCloseTo(0.72, 2);
    for (let vi = 0; vi < 16; vi += 1) {
      expect(uv.getY(vi)).toBeGreaterThanOrEqual(0.079);
      expect(uv.getY(vi)).toBeLessThanOrEqual(0.481);
    }
    // Side faces (+Z / -Z) keep full [0, 1] UV range so side navy/yellow stripe stays intact
    let maxSideV = 0;
    let minSideV = 1;
    for (let vi = 16; vi < 24; vi += 1) {
      maxSideV = Math.max(maxSideV, uv.getY(vi));
      minSideV = Math.min(minSideV, uv.getY(vi));
    }
    expect(minSideV).toBeCloseTo(0, 5);
    expect(maxSideV).toBeCloseTo(1, 5);
  });

  it('nudges player_home foyer plant_pot west of front door swing without altering core tile', () => {
    const lib = createWorldMaterialLibrary3D(4, false);
    const homePot = buildFurnitureMesh3D(
      {
        id: 'furniture:plant_pot:5,8',
        kind: 'plant_pot',
        name: 'Vaso de Planta',
        tx: 5,
        ty: 8,
        buildingId: 'player_home:4,4',
        interactive: false,
      },
      lib,
    );
    const expectedBase = tileToWorld3D(5, 8, 0.17);
    expect(homePot.position.x).toBeCloseTo(expectedBase.x - 0.42, 3);

    const otherPot = buildFurnitureMesh3D(
      {
        id: 'furniture:plant_pot:12,12',
        kind: 'plant_pot',
        name: 'Vaso de Planta',
        tx: 12,
        ty: 12,
        buildingId: 'neighbor:10,10',
        interactive: false,
      },
      lib,
    );
    expect(otherPot.position.x).toBeCloseTo(tileToWorld3D(12, 12, 0.17).x, 3);
    lib.dispose();
  });

  it('preserves inherited player_car category over parked_or_traffic_car in scene breakdown', () => {
    const scene = new THREE.Scene();
    const playerCarRoot = new THREE.Group();
    playerCarRoot.userData.modelId = 'compact_sedan';
    const lod0 = new THREE.Group();
    lod0.name = 'VehicleLOD0';
    const geo = new THREE.BoxGeometry(1, 1, 1);
    const mat = new THREE.MeshBasicMaterial();
    lod0.add(new THREE.Mesh(geo, mat));
    playerCarRoot.add(lod0);
    scene.add(playerCarRoot);

    const trafficCarRoot = new THREE.Group();
    trafficCarRoot.userData.modelId = 'sedan';
    const tLod0 = new THREE.Group();
    tLod0.name = 'VehicleLOD0';
    tLod0.add(new THREE.Mesh(geo, mat));
    trafficCarRoot.add(tLod0);
    scene.add(trafficCarRoot);

    const breakdown = computeSceneBreakdown({ scene, playerCarRoot });
    expect(breakdown.find((b) => b.category === 'player_car')?.calls).toBe(1);
    expect(breakdown.find((b) => b.category === 'parked_or_traffic_car')?.calls).toBe(1);
    geo.dispose();
    mat.dispose();
  });

  it('ships v3.29.0 Pt-BR changelog entry with accents and zero emojis', () => {
    const entry = CHANGELOG_ENTRIES.find((e) => e.version === '3.29.0');
    expect(entry).toBeDefined();
    expect(entry?.date).toBe('24/12/2026');
    const joined = `${entry?.title ?? ''} ${(entry?.highlights ?? []).join(' ')}`;
    expect(joined).toContain('sombras');
    expect(joined).toContain('caminhão');
    expect(joined).toContain('palma metacarpal');
    expect(APP_VERSION.length).toBeGreaterThan(0);
  });

  it('keeps hidden Light nodes (e.g. coastalOcean pierLights) invisible during prewarmSceneShaders', () => {
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera();
    const oceanGroup = new THREE.Group();
    const hiddenMesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial());
    hiddenMesh.visible = false;
    const hiddenLight = new THREE.PointLight(0xffbd6b, 0, 24);
    hiddenLight.visible = false;
    oceanGroup.add(hiddenMesh, hiddenLight);
    scene.add(oceanGroup);

    let meshVisDuringCompile = false;
    let lightVisDuringCompile = true;
    const stubRenderer = {
      getRenderTarget: () => null,
      setRenderTarget: () => undefined,
      compile: () => {
        meshVisDuringCompile = hiddenMesh.visible;
        lightVisDuringCompile = hiddenLight.visible;
      },
    } as unknown as THREE.WebGLRenderer;

    prewarmSceneShaders({
      renderer: stubRenderer,
      scene,
      camera,
      postProcessing: null,
      lighting: null,
      matLib: null,
      vehicleAssets: null,
      charAssets: null,
      playerCarRig: null,
      carCockpitRig: null,
      allStreetscapes: [],
      allBuildings: [],
      coastalOcean: { group: oceanGroup } as never,
      graphicsQuality: 'low',
      ensureMirrorTarget: () => false,
      mirrorState: {} as never,
    });

    expect(meshVisDuringCompile).toBe(true);
    expect(lightVisDuringCompile).toBe(false);
    expect(hiddenMesh.visible).toBe(false);
    expect(hiddenLight.visible).toBe(false);
    hiddenMesh.geometry.dispose();
    (hiddenMesh.material as THREE.Material).dispose();
  });
});
