import * as THREE from 'three';
import type {
  CarDamageZones,
  PlayerAppearance,
} from '@precious/core';
import type { AssetLoader3D } from './assetLoader3d';
import type { CharacterAnimator3D } from './characterAnimator3d';
import type { CharacterAssetLibrary3D } from './characterAssets';
import { buildDriverBust3D, getAppearanceKey } from './characterBuilder3d';
import {
  MercosulCityPrefix,
  VEHICLE_SPECS,
  VehicleAssetLibrary3D,
  VehicleModelId,
  createVehicleAssetLibrary3D,
  resolveExteriorPaintFinish,
} from './vehicleAssets3d';
import {
  DamageableMeshRefs,
  VehicleDamageDentState,
  applyVehicleVertexDents,
  createVehicleDamageDentState,
  disposeClonedDamageGeos,
} from './vehicleDamage3d';
import { coreHeadingToYaw3D, tileToWorld3D } from './worldCoords';

export interface VehicleRig3D {
  root: THREE.Group;
  body: THREE.Group;
  lod0Group: THREE.Group;
  lod1Group: THREE.Group;
  lod: 0 | 1;
  isStaticParked: boolean;
  modelId: VehicleModelId;
  wheels: THREE.Group[]; // [FL, FR, RL, RR] spin pivots
  frontSteerPivots: THREE.Group[]; // [FL, FR] steer pivots
  wheelSteerPivots: THREE.Group[]; // [FL, FR, RL, RR] root wheel pivots (for flat-tire camber)
  tireMeshes: THREE.Mesh[]; // [FL, FR, RL, RR] tire meshes (for flat-tire squash)
  headlightMats: THREE.MeshStandardMaterial[];
  taillightMats: THREE.MeshStandardMaterial[];
  reverseMats: THREE.MeshStandardMaterial[];
  turnSignalLeftMat: THREE.MeshStandardMaterial;
  turnSignalRightMat: THREE.MeshStandardMaterial;
  headlightMeshes: THREE.Mesh[];
  taillightMeshes: THREE.Mesh[];
  turnSignalLeftMeshes: THREE.Mesh[];
  turnSignalRightMeshes: THREE.Mesh[];
  lod1TurnLeftMesh?: THREE.Mesh;
  lod1TurnRightMesh?: THREE.Mesh;
  driverGroup: THREE.Group;
  driverAppearanceKey: string;
  roofMesh: THREE.Object3D;
  chassisMesh: THREE.Object3D;
  hoodPivot: THREE.Group;
  trunkPivot: THREE.Group | null;
  trunkIsTailgate: boolean;
  frontBumperPivot: THREE.Group;
  rearBumperPivot: THREE.Group;
  plateFrontMesh: THREE.Mesh;
  plateRearMesh: THREE.Mesh;
  leftMirrorPivot: THREE.Group;
  rightMirrorPivot: THREE.Group;
  bodyPaintMat: THREE.MeshStandardMaterial;
  frontBumperMat: THREE.MeshStandardMaterial;
  rearBumperMat: THREE.MeshStandardMaterial;
  scuffLeftMat: THREE.MeshStandardMaterial;
  scuffRightMat: THREE.MeshStandardMaterial;
  scuffFrontMat: THREE.MeshStandardMaterial;
  scuffRearMat: THREE.MeshStandardMaterial;
  scuffHoodMat: THREE.MeshStandardMaterial;
  scuffRoofMat: THREE.MeshStandardMaterial;
  scuffLeftMesh: THREE.Mesh;
  scuffRightMesh: THREE.Mesh;
  scuffFrontMesh: THREE.Mesh;
  scuffRearMesh: THREE.Mesh;
  scuffHoodMesh: THREE.Mesh;
  scuffRoofMesh: THREE.Mesh;
  crackMesh: THREE.Mesh;
  windshieldCrackMat: THREE.MeshBasicMaterial;
  headlightBeamGroup: THREE.Group;
  headlightBeamLeft: THREE.Mesh;
  headlightBeamRight: THREE.Mesh;
  headlightPoolMesh: THREE.Mesh;
  beamLeftMat: THREE.ShaderMaterial;
  beamRightMat: THREE.ShaderMaterial;
  beamPoolMat: THREE.ShaderMaterial;
  hoodWorldAnchor: THREE.Vector3;
  damageRefs: DamageableMeshRefs;
  damageDentState: VehicleDamageDentState;
  shadowCasterMeshes: THREE.Object3D[];
  shadowCastingEnabled: boolean;
  dampedPitch?: number;
  dampedRoll?: number;
  ownedVehicleAssets?: VehicleAssetLibrary3D;
}

export interface CreateVehicleRigOptions {
  plateSeed?: number;
  plateKey?: string | number;
  isPlayer?: boolean;
  cityPrefix?: MercosulCityPrefix;
  /** Undamaged static parked car: uses shared bodyPaintMat + merged LOD1 proxy (5-6 draw calls, 0 beam/scuff/crack/driver clones). */
  staticParked?: boolean;
  /** Dynamic NPC traffic car: shares immutable bodyPaint/bumper/reverse-off mats (clones bumper lazily on dent). */
  isTraffic?: boolean;
}

function buildLod1Group(
  proto: ReturnType<VehicleAssetLibrary3D['getPrototype']>,
  bodyPaintMat: THREE.Material,
  assets: VehicleAssetLibrary3D,
  includeTurnSignals = false,
): {
  group: THREE.Group;
  turnLeftMesh?: THREE.Mesh;
  turnRightMesh?: THREE.Mesh;
} {
  const lod1Group = new THREE.Group();
  lod1Group.name = 'VehicleLOD1';

  const paintMesh = new THREE.Mesh(proto.lod1.bodyPaint, bodyPaintMat);
  paintMesh.castShadow = true;
  paintMesh.receiveShadow = true;
  lod1Group.add(paintMesh);

  const glassMesh = new THREE.Mesh(proto.lod1.glass, assets.lod1GlassMat);
  lod1Group.add(glassMesh);

  const darkMesh = new THREE.Mesh(proto.lod1.dark, assets.lod1DarkMat);
  darkMesh.castShadow = true;
  darkMesh.receiveShadow = true;
  lod1Group.add(darkMesh);

  const chromeMesh = new THREE.Mesh(proto.lod1.chrome, assets.chromeMat);
  lod1Group.add(chromeMesh);

  const lightsMesh = new THREE.Mesh(proto.lod1.lights, assets.lod1LightsMat);
  lod1Group.add(lightsMesh);

  if (proto.lod1.cargo) {
    const cargoMesh = new THREE.Mesh(proto.lod1.cargo, assets.cargoMat);
    cargoMesh.castShadow = true;
    cargoMesh.receiveShadow = true;
    lod1Group.add(cargoMesh);
  }

  let turnLeftMesh: THREE.Mesh | undefined;
  let turnRightMesh: THREE.Mesh | undefined;
  if (includeTurnSignals) {
    if (proto.lod1.turnSignalLeft) {
      turnLeftMesh = new THREE.Mesh(proto.lod1.turnSignalLeft, assets.sharedTurnSignalOnMat);
      turnLeftMesh.name = 'VehicleLOD1TurnLeft';
      turnLeftMesh.visible = false;
      lod1Group.add(turnLeftMesh);
    }
    if (proto.lod1.turnSignalRight) {
      turnRightMesh = new THREE.Mesh(proto.lod1.turnSignalRight, assets.sharedTurnSignalOnMat);
      turnRightMesh.name = 'VehicleLOD1TurnRight';
      turnRightMesh.visible = false;
      lod1Group.add(turnRightMesh);
    }
  }

  return { group: lod1Group, turnLeftMesh, turnRightMesh };
}

/**
 * Builds a commercial sculpted 3D vehicle aligned along local +X forward, +Y up, +Z right.
 * All 4 rubber tires rest strictly flush at local y = 0.000.
 * Shared GPU buffers/textures come from `sharedAssets` (tagged `userData.shared = true`).
 * Undamaged pooled instances keep 100% shared geometries; dents clone lazily on first hit.
 */
export function createVehicleRig3D(
  modelId: VehicleModelId,
  colorHex: number,
  sharedAssets?: VehicleAssetLibrary3D,
  options?: CreateVehicleRigOptions,
): VehicleRig3D {
  const assets = sharedAssets ?? createVehicleAssetLibrary3D();
  const ownedVehicleAssets = sharedAssets ? undefined : assets;
  const spec = VEHICLE_SPECS[modelId];
  const proto = assets.getPrototype(modelId);

  const root = new THREE.Group();
  root.userData.modelId = modelId;
  const lod0Group = new THREE.Group();
  lod0Group.name = 'VehicleLOD0';
  const body = new THREE.Group();
  lod0Group.add(body);
  root.add(lod0Group);

  if (options?.staticParked) {
    const sharedPaint = assets.getSharedBodyPaintMat(colorHex, spec.bodyStyle);
    const { group: lod1Group } = buildLod1Group(proto, sharedPaint, assets, false);
    lod0Group.visible = false;
    lod1Group.visible = true;
    root.add(lod1Group);
    const shadowCasterMeshes: THREE.Object3D[] = [];
    lod1Group.traverse((obj) => {
      if (obj.castShadow) shadowCasterMeshes.push(obj);
    });
    const dummyMesh = new THREE.Mesh();
    const dummyMat = assets.lod1DarkMat;
    const dummyBasic = new THREE.MeshBasicMaterial();
    dummyBasic.userData.shared = true;
    const dummyGroup = new THREE.Group();
    const dummyDamageRefs: DamageableMeshRefs = {
      lowerShellMesh: dummyMesh,
      hoodMesh: dummyMesh,
      trunkMesh: null,
      frontBumperMesh: dummyMesh,
      rearBumperMesh: dummyMesh,
    };
    return {
      root,
      body,
      lod0Group,
      lod1Group,
      lod: 1,
      isStaticParked: true,
      modelId,
      wheels: [],
      frontSteerPivots: [],
      wheelSteerPivots: [],
      tireMeshes: [],
      headlightMats: [],
      taillightMats: [],
      reverseMats: [],
      turnSignalLeftMat: dummyMat,
      turnSignalRightMat: dummyMat,
      headlightMeshes: [],
      taillightMeshes: [],
      turnSignalLeftMeshes: [],
      turnSignalRightMeshes: [],
      driverGroup: dummyGroup,
      driverAppearanceKey: '',
      roofMesh: dummyGroup,
      chassisMesh: dummyMesh,
      hoodPivot: dummyGroup,
      trunkPivot: null,
      trunkIsTailgate: proto.trunkIsTailgate,
      frontBumperPivot: dummyGroup,
      rearBumperPivot: dummyGroup,
      plateFrontMesh: dummyMesh,
      plateRearMesh: dummyMesh,
      leftMirrorPivot: dummyGroup,
      rightMirrorPivot: dummyGroup,
      bodyPaintMat: sharedPaint,
      frontBumperMat: dummyMat,
      rearBumperMat: dummyMat,
      scuffLeftMat: dummyMat,
      scuffRightMat: dummyMat,
      scuffFrontMat: dummyMat,
      scuffRearMat: dummyMat,
      scuffHoodMat: dummyMat,
      scuffRoofMat: dummyMat,
      scuffLeftMesh: dummyMesh,
      scuffRightMesh: dummyMesh,
      scuffFrontMesh: dummyMesh,
      scuffRearMesh: dummyMesh,
      scuffHoodMesh: dummyMesh,
      scuffRoofMesh: dummyMesh,
      crackMesh: dummyMesh,
      windshieldCrackMat: dummyBasic,
      headlightBeamGroup: dummyGroup,
      headlightBeamLeft: dummyMesh,
      headlightBeamRight: dummyMesh,
      headlightPoolMesh: dummyMesh,
      beamLeftMat: assets.headlightBeamMat,
      beamRightMat: assets.headlightBeamMat,
      beamPoolMat: assets.headlightPoolMat,
      hoodWorldAnchor: new THREE.Vector3(),
      damageRefs: dummyDamageRefs,
      damageDentState: createVehicleDamageDentState(dummyDamageRefs),
      shadowCasterMeshes,
      shadowCastingEnabled: true,
      ownedVehicleAssets,
    };
  }

  // Share immutable paint & bumper materials across traffic rigs; clone bumper lazily on first sag damage
  const bodyPaintMat = options?.isTraffic
    ? assets.getSharedBodyPaintMat(colorHex, spec.bodyStyle)
    : new THREE.MeshPhysicalMaterial({
        color: colorHex,
        ...resolveExteriorPaintFinish(colorHex, spec.bodyStyle),
      });

  const isPassenger =
    spec.bodyStyle !== 'truck' && spec.bodyStyle !== 'van' && spec.bodyStyle !== 'pickup';
  const baseBumperHex = isPassenger ? colorHex : 0x22262d;
  const frontBumperMat = options?.isTraffic
    ? assets.getSharedBumperMat(baseBumperHex, isPassenger)
    : new THREE.MeshStandardMaterial({
        color: baseBumperHex,
        roughness: isPassenger ? 0.34 : 0.72,
        metalness: isPassenger ? 0.32 : 0.22,
      });
  const rearBumperMat = options?.isTraffic
    ? assets.getSharedBumperMat(baseBumperHex, isPassenger)
    : new THREE.MeshStandardMaterial({
        color: baseBumperHex,
        roughness: isPassenger ? 0.34 : 0.72,
        metalness: isPassenger ? 0.32 : 0.22,
      });
  if (!options?.isTraffic) {
    frontBumperMat.userData.baseColorHex = baseBumperHex;
    rearBumperMat.userData.baseColorHex = baseBumperHex;
  }

  // Lower sculpted body shell with real semicircular wheel-arch cutouts
  const lowerShell = new THREE.Mesh(proto.lowerShell, bodyPaintMat);
  lowerShell.castShadow = true;
  lowerShell.receiveShadow = true;
  body.add(lowerShell);

  // Hinged hood panel pivoted at the cowl (pops upward & buckles on front/engine collision!)
  const hoodPivot = new THREE.Group();
  hoodPivot.position.copy(proto.hoodPivotPos);
  const hoodMesh = new THREE.Mesh(proto.hoodGeo, bodyPaintMat);
  hoodMesh.castShadow = false;
  hoodMesh.receiveShadow = true;
  hoodPivot.add(hoodMesh);
  body.add(hoodPivot);

  // Hinged rear trunk lid / pickup tailgate (pops ajar & crumples on rear impact!)
  let trunkPivot: THREE.Group | null = null;
  let trunkMesh: THREE.Mesh | null = null;
  if (proto.trunkGeo && proto.trunkPivotPos) {
    trunkPivot = new THREE.Group();
    trunkPivot.position.copy(proto.trunkPivotPos);
    trunkMesh = new THREE.Mesh(proto.trunkGeo, bodyPaintMat);
    trunkMesh.castShadow = false;
    trunkMesh.receiveShadow = true;
    trunkPivot.add(trunkMesh);
    body.add(trunkPivot);
  }

  // Tapered cabin roof cap + angled A/B/C pillars + glass + interior
  const roofGroup = new THREE.Group();
  const roofPillars = new THREE.Mesh(proto.roofPillars, bodyPaintMat);
  roofPillars.castShadow = true;
  roofPillars.receiveShadow = true;
  roofGroup.add(roofPillars);

  const glassSideRear = new THREE.Mesh(proto.glassSideRear, assets.glassMat);
  roofGroup.add(glassSideRear);
  const windshield = new THREE.Mesh(proto.windshieldGlass, assets.glassMat);
  roofGroup.add(windshield);

  // Exterior windshield crack overlay (shared hidden mat on undamaged traffic; cloned lazily on crack!)
  const windshieldCrackMat = options?.isTraffic
    ? assets.sharedCrackHiddenMat
    : new THREE.MeshBasicMaterial({
        color: 0xcbd5e1,
        map: assets.crackTex,
        transparent: true,
        opacity: 0.0,
        depthWrite: false,
        side: THREE.DoubleSide,
        polygonOffset: true,
        polygonOffsetFactor: -2,
      });
  const crackMesh = new THREE.Mesh(proto.windshieldCrackPlane, windshieldCrackMat);
  crackMesh.visible = false;
  roofGroup.add(crackMesh);

  // Interior bucket seats + headrests + dash + steering wheel visible through tinted glass
  const interior = new THREE.Mesh(proto.interior, assets.interiorMat);
  roofGroup.add(interior);

  // Taxi illuminated roof sign & checkered side stripe
  if (proto.taxiSignBox && proto.taxiSignFace) {
    roofGroup.add(new THREE.Mesh(proto.taxiSignBox, assets.taxiSignBoxMat));
    roofGroup.add(new THREE.Mesh(proto.taxiSignFace, assets.taxiSignFaceMat));
  }
  if (proto.taxiChecker) {
    body.add(new THREE.Mesh(proto.taxiChecker, assets.taxiCheckerMat));
  }

  // Delivery truck corrugated cargo box + corner rails + roll-up rear shutter + DOT reflectors
  if (proto.cargoBox && proto.cargoTrim && proto.cargoShutter && proto.cargoReflectors) {
    const cargo = new THREE.Mesh(proto.cargoBox, assets.cargoMat);
    cargo.castShadow = true;
    cargo.receiveShadow = true;
    body.add(cargo);
    body.add(new THREE.Mesh(proto.cargoTrim, assets.cargoTrimMat));
    const shutter = new THREE.Mesh(proto.cargoShutter, assets.cargoShutterMat);
    shutter.receiveShadow = true;
    body.add(shutter);
    body.add(new THREE.Mesh(proto.cargoReflectors, assets.reflectorMat));
  }

  body.add(roofGroup);

  // Satin dark trim (wheel-well liners, underbody pan, grille slats, wipers, door handles, mudflaps, bedliner)
  const trim = new THREE.Mesh(proto.trim, assets.trimMat);
  trim.castShadow = false;
  trim.receiveShadow = true;
  body.add(trim);

  // Bright metallic chrome trim (grille surround, emblem, exhaust tip(s), step bars, roll bar)
  body.add(new THREE.Mesh(proto.chrome, assets.chromeMat));

  // Front & rear bumpers on separate pivots for collision crumple, asymmetric sag, drag & detach (<12% HP)
  const plateMat = options?.isPlayer || options?.plateKey !== undefined
    ? assets.getPlateMatForVehicle(options.plateKey ?? 'player', {
        isPlayer: options.isPlayer,
        cityPrefix: options.cityPrefix,
      })
    : assets.getPlateMat(
        options?.plateSeed ?? ((colorHex & 0xff) + Math.round(spec.len * 13)),
      );
  const frontBumperPivot = new THREE.Group();
  frontBumperPivot.position.set(spec.len * 0.5, spec.rideHeight + 0.14, 0);
  const fBumperMesh = new THREE.Mesh(proto.frontBumper, frontBumperMat);
  fBumperMesh.castShadow = false;
  fBumperMesh.receiveShadow = true;
  const plateFrontMesh = new THREE.Mesh(proto.plateFront, plateMat);
  frontBumperPivot.add(fBumperMesh, plateFrontMesh);
  body.add(frontBumperPivot);

  const rearBumperPivot = new THREE.Group();
  rearBumperPivot.position.set(-spec.len * 0.5, spec.bodyStyle === 'truck' ? 0.56 : spec.rideHeight + 0.15, 0);
  const rBumperMesh = new THREE.Mesh(proto.rearBumper, rearBumperMat);
  rBumperMesh.castShadow = false;
  rBumperMesh.receiveShadow = true;
  const plateRearMesh = new THREE.Mesh(proto.plateRear, plateMat);
  rearBumperPivot.add(rBumperMesh, plateRearMesh);
  body.add(rearBumperPivot);

  // Wing side mirrors on door-edge pivots (droop on severe left/right impact!)
  const mirrorX = spec.windshieldBotX - (spec.bodyStyle === 'truck' ? 0.14 : 0.24);
  const mirrorY = spec.bodyStyle === 'truck' ? spec.beltY + 0.04 : spec.beltY - 0.035;
  const mirrorZ = spec.width * 0.5 - 0.04;
  const leftMirrorPivot = new THREE.Group();
  leftMirrorPivot.position.set(mirrorX, mirrorY, -mirrorZ);
  leftMirrorPivot.add(new THREE.Mesh(proto.leftMirror, assets.trimMat));
  body.add(leftMirrorPivot);

  const rightMirrorPivot = new THREE.Group();
  rightMirrorPivot.position.set(mirrorX, mirrorY, mirrorZ);
  rightMirrorPivot.add(new THREE.Mesh(proto.rightMirror, assets.trimMat));
  body.add(rightMirrorPivot);

  // Headlight, taillight, reverse & split L/R blinker clusters (shared on undamaged traffic; cloned lazily on damage!)
  const makeOwnHeadlightMat = () =>
    new THREE.MeshStandardMaterial({
      color: 0xf8fafc,
      emissive: 0xffe8b0,
      emissiveIntensity: 0.14,
      roughness: 0.14,
      metalness: 0.18,
    });
  const makeOwnTaillightMat = () =>
    new THREE.MeshStandardMaterial({
      color: 0x3b0509,
      map: assets.taillightLensTex ?? null,
      emissive: 0xc8040c,
      emissiveMap: assets.taillightLensTex ?? null,
      emissiveIntensity: 0.08,
      roughness: 0.18,
      metalness: 0.08,
    });
  const makeOwnTurnSignalMat = () =>
    new THREE.MeshStandardMaterial({
      color: 0xd97706,
      emissive: 0xf59e0b,
      emissiveIntensity: 0.12,
      roughness: 0.24,
    });
  const hlLeftMat = options?.isTraffic ? assets.sharedHeadlightOffMat : makeOwnHeadlightMat();
  const hlRightMat = options?.isTraffic ? assets.sharedHeadlightOffMat : makeOwnHeadlightMat();
  const tlLeftMat = options?.isTraffic ? assets.sharedTaillightOffMat : makeOwnTaillightMat();
  const tlRightMat = options?.isTraffic ? assets.sharedTaillightOffMat : makeOwnTaillightMat();
  const revLeftMat = options?.isTraffic
    ? assets.sharedReverseOffMat
    : new THREE.MeshStandardMaterial({
        color: 0xd1d5db,
        emissive: 0xffffff,
        emissiveIntensity: 0.0,
        roughness: 0.18,
      });
  const revRightMat = options?.isTraffic
    ? assets.sharedReverseOffMat
    : new THREE.MeshStandardMaterial({
        color: 0xd1d5db,
        emissive: 0xffffff,
        emissiveIntensity: 0.0,
        roughness: 0.18,
      });
  const turnSignalLeftMat = options?.isTraffic ? assets.sharedTurnSignalOffMat : makeOwnTurnSignalMat();
  const turnSignalRightMat = options?.isTraffic ? assets.sharedTurnSignalOffMat : makeOwnTurnSignalMat();

  const hlLeftMesh = new THREE.Mesh(proto.headlightLeft, hlLeftMat);
  const hlRightMesh = new THREE.Mesh(proto.headlightRight, hlRightMat);
  const tsFrontLeftMesh = new THREE.Mesh(proto.turnSignalFrontLeft, turnSignalLeftMat);
  const tsFrontRightMesh = new THREE.Mesh(proto.turnSignalFrontRight, turnSignalRightMat);
  const tsRearLeftMesh = new THREE.Mesh(proto.turnSignalRearLeft, turnSignalLeftMat);
  const tsRearRightMesh = new THREE.Mesh(proto.turnSignalRearRight, turnSignalRightMat);
  const tlLeftMesh = new THREE.Mesh(proto.taillightLeft, tlLeftMat);
  const tlRightMesh = new THREE.Mesh(proto.taillightRight, tlRightMat);
  body.add(
    hlLeftMesh,
    hlRightMesh,
    tsFrontLeftMesh,
    tsFrontRightMesh,
    tsRearLeftMesh,
    tsRearRightMesh,
    tlLeftMesh,
    tlRightMesh,
    new THREE.Mesh(proto.reverseLeft, revLeftMat),
    new THREE.Mesh(proto.reverseRight, revRightMat),
  );

  // PBR scuff / bare-metal scratch / paint-chip decals across ALL zones (shared hidden mat on undamaged traffic)
  const makeScuffMat = () =>
    options?.isTraffic
      ? assets.sharedScuffHiddenMat
      : new THREE.MeshStandardMaterial({
          color: assets.scuffTex ? 0xffffff : 0x181412,
          map: assets.scuffTex ?? null,
          roughness: 0.62,
          metalness: 0.45,
          transparent: true,
          opacity: 0,
          alphaTest: 0.02,
          depthWrite: false,
          polygonOffset: true,
          polygonOffsetFactor: -3,
          side: THREE.DoubleSide,
        });
  const scuffLeftMat = makeScuffMat();
  const scuffRightMat = makeScuffMat();
  const scuffFrontMat = makeScuffMat();
  const scuffRearMat = makeScuffMat();
  const scuffHoodMat = makeScuffMat();
  const scuffRoofMat = makeScuffMat();

  const scuffLeftMesh = new THREE.Mesh(proto.scuffLeft, scuffLeftMat);
  const scuffRightMesh = new THREE.Mesh(proto.scuffRight, scuffRightMat);
  const scuffFrontMesh = new THREE.Mesh(proto.scuffFront, scuffFrontMat);
  const scuffRearMesh = new THREE.Mesh(proto.scuffRear, scuffRearMat);
  const scuffHoodMesh = new THREE.Mesh(proto.scuffHood, scuffHoodMat);
  const scuffRoofMesh = new THREE.Mesh(proto.scuffRoof, scuffRoofMat);
  scuffLeftMesh.visible = false;
  scuffRightMesh.visible = false;
  scuffFrontMesh.visible = false;
  scuffRearMesh.visible = false;
  scuffHoodMesh.visible = false;
  scuffRoofMesh.visible = false;
  body.add(
    scuffLeftMesh,
    scuffRightMesh,
    scuffFrontMesh,
    scuffRearMesh,
    scuffHoodMesh,
    scuffRoofMesh,
  );

  // Seated sculpted driver slot positioned precisely against the bucket seat + steering wheel
  const driverGroup = new THREE.Group();
  driverGroup.position.set(spec.driverSeatX, spec.driverSeatY, spec.driverSeatZ);
  body.add(driverGroup);

  // 4 separate articulated wheels with profiled rubber tire, multi-spoke alloy rim & static brake caliper
  const rimMat = assets.getRimMat(spec.rimHex);
  const caliperMat = assets.getCaliperMat(spec.caliperHex);
  const spinPivots: THREE.Group[] = [];
  const frontSteerPivots: THREE.Group[] = [];
  const wheelSteerPivots: THREE.Group[] = [];
  const tireMeshes: THREE.Mesh[] = [];

  for (const wp of proto.wheelPositions) {
    const steerPivot = new THREE.Group();
    steerPivot.position.set(wp.x, wp.y, wp.z);

    // Non-spinning brake rotor & painted caliper visible through rim spokes
    const brakeDisc = new THREE.Mesh(proto.brakeDiscGeo, assets.brakeDiscMat);
    const caliper = new THREE.Mesh(proto.brakeCaliperGeo, caliperMat);
    if (wp.isLeft) {
      caliper.rotation.y = Math.PI;
    }
    steerPivot.add(brakeDisc, caliper);

    // Spinning tire + alloy rim
    const spin = new THREE.Group();
    const tire = new THREE.Mesh(proto.tireGeo, assets.tireMat);
    tire.castShadow = false;
    const rim = new THREE.Mesh(proto.rimGeo, rimMat);
    if (wp.isLeft) {
      // Orient outer deep-dish face, spokes & lug cap outward on left (-Z) wheels too
      rim.rotation.y = Math.PI;
    }
    spin.add(tire, rim);
    steerPivot.add(spin);
    lod0Group.add(steerPivot);

    spinPivots.push(spin);
    wheelSteerPivots.push(steerPivot);
    tireMeshes.push(tire);
    if (wp.isFront) {
      frontSteerPivots.push(steerPivot);
    }
  }

  // Volumetric feathered headlight cones + soft road spill quad (sibling of body so hull Box3 stays exact!)
  const hlY = spec.noseY - 0.12;
  const hlZ = spec.width * 0.5 - 0.28;
  const beamLeftMat = options?.isTraffic ? assets.headlightBeamMat : assets.headlightBeamMat.clone();
  if (!options?.isTraffic) {
    beamLeftMat.userData = {};
    beamLeftMat.uniforms = {
      uColor: { value: new THREE.Color(0xfff0c8) },
      uIntensity: { value: 0 },
    };
  }
  const beamRightMat = options?.isTraffic ? assets.headlightBeamMat : assets.headlightBeamMat.clone();
  if (!options?.isTraffic) {
    beamRightMat.userData = {};
    beamRightMat.uniforms = {
      uColor: { value: new THREE.Color(0xfff0c8) },
      uIntensity: { value: 0 },
    };
  }
  const beamPoolMat = options?.isTraffic ? assets.headlightPoolMat : assets.headlightPoolMat.clone();
  if (!options?.isTraffic) {
    beamPoolMat.userData = {};
    beamPoolMat.uniforms = {
      uColor: { value: new THREE.Color(0xffeeb8) },
      uIntensity: { value: 0 },
    };
  }

  const headlightBeamGroup = new THREE.Group();
  headlightBeamGroup.visible = false;
  const headlightBeamLeft = new THREE.Mesh(assets.headlightBeamGeo, beamLeftMat);
  headlightBeamLeft.position.set(spec.len * 0.5 + 0.04, hlY, -hlZ);
  headlightBeamLeft.renderOrder = 12;
  const headlightBeamRight = new THREE.Mesh(assets.headlightBeamGeo, beamRightMat);
  headlightBeamRight.position.set(spec.len * 0.5 + 0.04, hlY, hlZ);
  headlightBeamRight.renderOrder = 12;
  const headlightPoolMesh = new THREE.Mesh(assets.headlightPoolGeo, beamPoolMat);
  headlightPoolMesh.position.set(spec.len * 0.5 - 0.25, 0, 0);
  headlightPoolMesh.renderOrder = 4;
  headlightBeamGroup.add(headlightBeamLeft, headlightBeamRight, headlightPoolMesh);
  lod0Group.add(headlightBeamGroup);

  // Cached merged LOD1 proxy sharing this rig's bodyPaintMat + optional amber turn signals (0 extra calls when off!)
  const {
    group: lod1Group,
    turnLeftMesh: lod1TurnLeftMesh,
    turnRightMesh: lod1TurnRightMesh,
  } = buildLod1Group(proto, bodyPaintMat, assets, true);
  lod1Group.visible = false;
  root.add(lod1Group);

  const damageRefs: DamageableMeshRefs = {
    lowerShellMesh: lowerShell,
    hoodMesh,
    trunkMesh,
    frontBumperMesh: fBumperMesh,
    rearBumperMesh: rBumperMesh,
  };
  const damageDentState = createVehicleDamageDentState(damageRefs);
  const shadowCasterMeshes: THREE.Object3D[] = [];
  root.traverse((obj) => {
    if (obj.castShadow) {
      shadowCasterMeshes.push(obj);
    }
  });

  return {
    root,
    body,
    lod0Group,
    lod1Group,
    lod: 0,
    isStaticParked: false,
    modelId,
    wheels: spinPivots,
    frontSteerPivots,
    wheelSteerPivots,
    tireMeshes,
    headlightMats: [hlLeftMat, hlRightMat],
    taillightMats: [tlLeftMat, tlRightMat],
    reverseMats: [revLeftMat, revRightMat],
    turnSignalLeftMat,
    turnSignalRightMat,
    headlightMeshes: [hlLeftMesh, hlRightMesh],
    taillightMeshes: [tlLeftMesh, tlRightMesh],
    turnSignalLeftMeshes: [tsFrontLeftMesh, tsRearLeftMesh],
    turnSignalRightMeshes: [tsFrontRightMesh, tsRearRightMesh],
    lod1TurnLeftMesh,
    lod1TurnRightMesh,
    driverGroup,
    driverAppearanceKey: '',
    roofMesh: roofGroup,
    chassisMesh: lowerShell,
    hoodPivot,
    trunkPivot,
    trunkIsTailgate: proto.trunkIsTailgate,
    frontBumperPivot,
    rearBumperPivot,
    plateFrontMesh,
    plateRearMesh,
    leftMirrorPivot,
    rightMirrorPivot,
    bodyPaintMat,
    frontBumperMat,
    rearBumperMat,
    scuffLeftMat,
    scuffRightMat,
    scuffFrontMat,
    scuffRearMat,
    scuffHoodMat,
    scuffRoofMat,
    scuffLeftMesh,
    scuffRightMesh,
    scuffFrontMesh,
    scuffRearMesh,
    scuffHoodMesh,
    scuffRoofMesh,
    crackMesh,
    windshieldCrackMat,
    headlightBeamGroup,
    headlightBeamLeft,
    headlightBeamRight,
    headlightPoolMesh,
    beamLeftMat,
    beamRightMat,
    beamPoolMat,
    hoodWorldAnchor: new THREE.Vector3(),
    damageRefs,
    damageDentState,
    shadowCasterMeshes,
    shadowCastingEnabled: true,
    ownedVehicleAssets,
  };
}

/** Switches a vehicle rig between full articulated LOD0 and merged 5-6 draw-call LOD1 in-place. */
export function setVehicleRigLod(rig: VehicleRig3D, lod: 0 | 1): void {
  const target: 0 | 1 = rig.isStaticParked ? 1 : lod;
  if (rig.lod === target) return;
  rig.lod = target;
  rig.lod0Group.visible = target === 0;
  rig.lod1Group.visible = target === 1;
}

/** Toggles castShadow on a vehicle rig in O(1) when distant (>48m), preserving crisp nearby shadows. */
export function setVehicleShadowCasting(rig: VehicleRig3D, enabled: boolean): void {
  if (rig.shadowCastingEnabled === enabled) return;
  rig.shadowCastingEnabled = enabled;
  for (let i = 0; i < rig.shadowCasterMeshes.length; i += 1) {
    rig.shadowCasterMeshes[i]!.castShadow = enabled;
  }
}

const disposeIfOwned = (m: THREE.Material | undefined | null): void => {
  if (m && m.userData?.shared !== true) {
    m.dispose();
  }
};

/**
 * Safely disposes per-instance vehicle resources (materials, lazily-cloned damage geos & optional owned pools)
 * without touching shared pool buffers or textures marked `userData.shared = true`.
 */
export function disposeVehicleRig3D(rig: VehicleRig3D): void {
  if (!rig.isStaticParked) {
    disposeClonedDamageGeos(rig.damageDentState, rig.damageRefs);
    while (rig.driverGroup.children.length > 0) {
      const child = rig.driverGroup.children[0]!;
      if (typeof child.userData?.dispose === 'function') {
        (child.userData.dispose as () => void)();
      } else if (child.userData?.ownsAssets && child.userData?.ownedAssets) {
        (child.userData.ownedAssets as CharacterAssetLibrary3D).dispose();
      }
      rig.driverGroup.remove(child);
    }
    disposeIfOwned(rig.bodyPaintMat);
    disposeIfOwned(rig.frontBumperMat);
    disposeIfOwned(rig.rearBumperMat);
    for (const m of rig.headlightMats) disposeIfOwned(m);
    for (const m of rig.taillightMats) disposeIfOwned(m);
    for (const m of rig.reverseMats) disposeIfOwned(m);
    disposeIfOwned(rig.turnSignalLeftMat);
    disposeIfOwned(rig.turnSignalRightMat);
    disposeIfOwned(rig.scuffLeftMat);
    disposeIfOwned(rig.scuffRightMat);
    disposeIfOwned(rig.scuffFrontMat);
    disposeIfOwned(rig.scuffRearMat);
    disposeIfOwned(rig.scuffHoodMat);
    disposeIfOwned(rig.scuffRoofMat);
    disposeIfOwned(rig.windshieldCrackMat);
    disposeIfOwned(rig.beamLeftMat);
    disposeIfOwned(rig.beamRightMat);
    disposeIfOwned(rig.beamPoolMat);
  }
  if (rig.ownedVehicleAssets) {
    rig.ownedVehicleAssets.dispose();
    rig.ownedVehicleAssets = undefined;
  }
}

/**
 * Syncs the vehicle cabin driver rig to the exact player or NPC traffic appearance.
 */
export function setVehicleDriverAppearance(
  rig: VehicleRig3D,
  appearance: PlayerAppearance,
  sharedAssets?: CharacterAssetLibrary3D,
  options?: { assetLoader?: AssetLoader3D | null; ageYears?: number; seedHint?: string; assetGeneration?: number },
): void {
  const gen = options?.assetGeneration ?? 0;
  const key = getAppearanceKey(appearance);
  if (
    rig.driverAppearanceKey === key &&
    rig.driverGroup.userData.assetGeneration === gen &&
    rig.driverGroup.children.length > 0
  ) {
    return;
  }
  while (rig.driverGroup.children.length > 0) {
    const child = rig.driverGroup.children[0]!;
    if (typeof child.userData?.dispose === 'function') {
      (child.userData.dispose as () => void)();
    } else if (child.userData?.ownsAssets && child.userData?.ownedAssets) {
      (child.userData.ownedAssets as CharacterAssetLibrary3D).dispose();
    }
    rig.driverGroup.remove(child);
  }
  const bust = buildDriverBust3D(appearance, sharedAssets, {
    assetLoader: options?.assetLoader,
    ageYears: options?.ageYears,
    seedHint: options?.seedHint,
  });
  rig.driverGroup.add(bust);
  rig.driverGroup.userData.assetGeneration = gen;
  rig.driverAppearanceKey = key;
}

const _tmpBaseColor = new THREE.Color();
const _tmpScuffColor = new THREE.Color(0x161412);
const _tmpFullZones: CarDamageZones = {
  front: 100,
  rear: 100,
  left: 100,
  right: 100,
  engine: 100,
  windshield: 100,
};

/**
 * Computes suspension body roll + permanent damage lean (fixed outward sign!).
 * Turning right (`+roll`) leans the roof outward toward left (`-Z` → negative `rotation.x`).
 */
export function computeVehicleBodyRollRad(roll: number, leftHp: number, rightHp: number): number {
  const dmgTilt = Math.max(-0.042, Math.min(0.042, ((rightHp - leftHp) / 100) * 0.052));
  return -roll * 0.065 - dmgTilt;
}

export function updateVehicleRig3D(
  rig: VehicleRig3D,
  params: {
    x: number;
    y: number;
    groundY?: number;
    heading: number;
    steeringAngle: number;
    wheelSpinPhase: number;
    pitch: number;
    roll: number;
    headlightsOn: boolean;
    brakeLightsOn: boolean;
    reverseLightsOn: boolean;
    hasDriver: boolean;
    hideRoofForCockpit?: boolean;
    headlightNightFactor?: number;
    carHealth?: number;
    frontHealth?: number;
    damageZones?: Partial<CarDamageZones>;
    tireHealth?: [number, number, number, number];
    headlightDamaged?: [boolean, boolean];
    taillightDamaged?: [boolean, boolean];
    hazardLightsOn?: boolean;
    turnSignal?: 'none' | 'left' | 'right';
    isCrashed?: boolean;
    simTime?: number;
    dt?: number;
    paused?: boolean;
    speed?: number;
    sharedAssets?: VehicleAssetLibrary3D | null;
  },
): void {
  const spec = VEHICLE_SPECS[rig.modelId];
  const pos = tileToWorld3D(params.x, params.y, params.groundY ?? 0.026);
  rig.root.position.set(pos.x, pos.y, pos.z);
  rig.root.rotation.y = coreHeadingToYaw3D(params.heading);
  if (rig.isStaticParked) {
    const cosH = Math.cos(params.heading);
    const sinH = Math.sin(params.heading);
    const hoodDist = spec.len * 0.34;
    rig.hoodWorldAnchor.set(pos.x + cosH * hoodDist, pos.y + spec.noseY + 0.18, pos.z + sinH * hoodDist);
    return;
  }

  const zones = params.damageZones;
  const overallHp = params.carHealth ?? 100;
  const frontHp = zones?.front ?? params.frontHealth ?? overallHp;
  const rearHp = zones?.rear ?? overallHp;
  const leftHp = zones?.left ?? overallHp;
  const rightHp = zones?.right ?? overallHp;
  const engineHp = zones?.engine ?? overallHp;
  const windshieldHp = zones?.windshield ?? overallHp;

  _tmpFullZones.front = frontHp;
  _tmpFullZones.rear = rearHp;
  _tmpFullZones.left = leftHp;
  _tmpFullZones.right = rightHp;
  _tmpFullZones.engine = engineHp;
  _tmpFullZones.windshield = windshieldHp;

  // Lazy quantized vertex denting (0 cloning / 0 CPU churn on undamaged cars!)
  applyVehicleVertexDents(rig.damageDentState, rig.damageRefs, spec, _tmpFullZones);

  // Flat-tire squat & camber tilt driven by PR 6A tireHealth[4] ([FL, FR, RL, RR])
  let bodySquatY = 0;
  let tireRollBias = 0;
  let tirePitchBias = 0;
  const tires = params.tireHealth;
  for (let i = 0; i < rig.wheelSteerPivots.length; i += 1) {
    const wp = rig.wheelSteerPivots[i]!;
    const tireMesh = rig.tireMeshes[i];
    const isLeft = i === 0 || i === 2;
    const isFront = i === 0 || i === 1;
    const tHp = tires ? tires[i] ?? 100 : 100;
    const deflate = tHp < 35 ? Math.min(1, (35 - tHp) / 35) : 0;
    wp.rotation.x = deflate > 0 ? (isLeft ? 1 : -1) * deflate * 0.14 : 0;
    if (tireMesh) {
      tireMesh.scale.y = 1 - deflate * 0.18;
    }
    if (deflate > 0) {
      bodySquatY += deflate * 0.022;
      tireRollBias += (isLeft ? -1 : 1) * deflate * 0.018;
      tirePitchBias += (isFront ? -1 : 1) * deflate * 0.012;
    }
  }

  // Fixed outward body roll & damage lean sign (-roll lean outward, damaged side sags down!)
  // Subtle damped brake-dive & curb-hop visual response (zero core physics fork; strictly frozen on pause!)
  const speedAbs = Math.abs(params.speed ?? 0);
  const brakeDiveRad =
    params.brakeLightsOn && speedAbs > 0.45
      ? -Math.min(0.022, (speedAbs / 5.5) * 0.022)
      : 0;
  const targetPitchRad = params.pitch * 0.04 + tirePitchBias + brakeDiveRad;
  const targetRollRad = computeVehicleBodyRollRad(params.roll, leftHp, rightHp) + tireRollBias;
  if (params.dt === undefined) {
    rig.dampedPitch = targetPitchRad;
    rig.dampedRoll = targetRollRad;
  } else if (!params.paused && params.dt > 0) {
    const k = Math.min(1, params.dt * 12);
    rig.dampedPitch = (rig.dampedPitch ?? targetPitchRad) + (targetPitchRad - (rig.dampedPitch ?? targetPitchRad)) * k;
    rig.dampedRoll = (rig.dampedRoll ?? targetRollRad) + (targetRollRad - (rig.dampedRoll ?? targetRollRad)) * k;
  }
  rig.body.position.y = -Math.min(0.068, bodySquatY);
  rig.body.rotation.z = rig.dampedPitch ?? targetPitchRad;
  rig.body.rotation.x = rig.dampedRoll ?? targetRollRad;

  // Steering & wheel spin
  for (const pivot of rig.frontSteerPivots) {
    pivot.rotation.y = -params.steeringAngle;
  }
  for (const spin of rig.wheels) {
    spin.rotation.z = -params.wheelSpinPhase;
  }

  // Deterministic simTime-based blink phase (freezes strictly when paused!)
  const blinkTime = params.simTime ?? 0;
  const blinkOn = Math.floor(blinkTime * 2.4) % 2 === 0;
  const flickerWave = Math.sin(blinkTime * 24.0) * Math.sin(blinkTime * 7.3) > 0.35;

  // Headlight damage state (explicit PR 6A flags or fallback threshold < 55%)
  const hlLeftBroken = params.headlightDamaged ? params.headlightDamaged[0] : frontHp < 32;
  const hlRightBroken = params.headlightDamaged ? params.headlightDamaged[1] : frontHp < 55;
  const brokenTex = params.sharedAssets?.brokenLensTex ?? rig.ownedVehicleAssets?.brokenLensTex ?? null;
  const intactTaillightTex =
    params.sharedAssets?.taillightLensTex ?? rig.ownedVehicleAssets?.taillightLensTex ?? null;

  const sharedAssets = params.sharedAssets ?? rig.ownedVehicleAssets ?? null;
  const hlLeftMult = hlLeftBroken ? 0.12 : frontHp < 65 ? 0.72 : 1.0;
  const hlRightMult = hlRightBroken ? (params.headlightsOn && flickerWave ? 0.16 : 0.35) : 1.0;

  if (rig.headlightMats[0]) {
    const needsCustom = hlLeftBroken || frontHp < 65;
    let m = rig.headlightMats[0];
    if (!needsCustom && m.userData?.shared === true && sharedAssets) {
      m = params.headlightsOn ? sharedAssets.sharedHeadlightOnMat : sharedAssets.sharedHeadlightOffMat;
      rig.headlightMats[0] = m;
      if (rig.headlightMeshes[0]) rig.headlightMeshes[0].material = m;
    } else {
      if (needsCustom && m.userData?.shared === true) {
        m = m.clone();
        m.userData = {};
        rig.headlightMats[0] = m;
        if (rig.headlightMeshes[0]) rig.headlightMeshes[0].material = m;
      }
      if (m.userData?.shared !== true) {
        m.emissiveIntensity = params.headlightsOn ? 2.05 * hlLeftMult : hlLeftBroken ? 0.0 : 0.12;
        m.color.setHex(hlLeftBroken ? 0x262426 : 0xf8fafc);
        if (brokenTex) {
          m.map = hlLeftBroken ? brokenTex : null;
          m.needsUpdate = false;
        }
      }
    }
  }
  if (rig.headlightMats[1]) {
    const needsCustom = hlRightBroken || frontHp < 55;
    let m = rig.headlightMats[1];
    if (!needsCustom && m.userData?.shared === true && sharedAssets) {
      m = params.headlightsOn ? sharedAssets.sharedHeadlightOnMat : sharedAssets.sharedHeadlightOffMat;
      rig.headlightMats[1] = m;
      if (rig.headlightMeshes[1]) rig.headlightMeshes[1].material = m;
    } else {
      if (needsCustom && m.userData?.shared === true) {
        m = m.clone();
        m.userData = {};
        rig.headlightMats[1] = m;
        if (rig.headlightMeshes[1]) rig.headlightMeshes[1].material = m;
      }
      if (m.userData?.shared !== true) {
        const rightLitMult = frontHp < 55 ? (flickerWave ? 0.18 : 1.0) : hlRightMult;
        m.emissiveIntensity = params.headlightsOn ? 2.05 * rightLitMult : hlRightBroken ? 0.0 : 0.12;
        m.color.setHex(hlRightBroken ? 0x4b484a : frontHp < 55 ? 0x9ca3af : 0xf8fafc);
        if (brokenTex) {
          m.map = hlRightBroken ? brokenTex : null;
        }
      }
    }
  }

  // Sync volumetric headlight cones & twin-lobe road spill quad (shared traffic mats updated once/frame in entitySync3d)
  const beamNight = params.headlightNightFactor ?? (params.headlightsOn ? 1.0 : 0);
  const showBeams = params.headlightsOn && !params.hideRoofForCockpit && beamNight > 0.02;
  rig.headlightBeamGroup.visible = showBeams;
  if (showBeams) {
    rig.headlightBeamGroup.rotation.z = rig.body.rotation.z;
    rig.headlightBeamGroup.rotation.x = rig.body.rotation.x;
    const beamBase = 0.06 + beamNight * 0.30;
    const rightBeamMult = frontHp < 55 && flickerWave ? 0.18 : hlRightMult;
    const beamDamaged = hlLeftMult < 0.99 || rightBeamMult < 0.99;
    if (beamDamaged && rig.beamLeftMat.userData?.shared === true) {
      const cloned = rig.beamLeftMat.clone();
      cloned.userData = {};
      cloned.uniforms = {
        uColor: { value: new THREE.Color(0xfff0c8) },
        uIntensity: { value: beamBase * hlLeftMult },
      };
      rig.beamLeftMat = cloned;
      rig.headlightBeamLeft.material = cloned;
    }
    if (beamDamaged && rig.beamRightMat.userData?.shared === true) {
      const cloned = rig.beamRightMat.clone();
      cloned.userData = {};
      cloned.uniforms = {
        uColor: { value: new THREE.Color(0xfff0c8) },
        uIntensity: { value: beamBase * rightBeamMult },
      };
      rig.beamRightMat = cloned;
      rig.headlightBeamRight.material = cloned;
    }
    if (beamDamaged && rig.beamPoolMat.userData?.shared === true) {
      const cloned = rig.beamPoolMat.clone();
      cloned.userData = {};
      cloned.uniforms = {
        uColor: { value: new THREE.Color(0xffeeb8) },
        uIntensity: { value: 0 },
      };
      rig.beamPoolMat = cloned;
      rig.headlightPoolMesh.material = cloned;
    }
    if (rig.beamLeftMat.userData?.shared !== true) {
      rig.beamLeftMat.uniforms.uIntensity!.value = beamBase * hlLeftMult;
    }
    if (rig.beamRightMat.userData?.shared !== true) {
      rig.beamRightMat.uniforms.uIntensity!.value = beamBase * rightBeamMult;
    }
    rig.headlightBeamLeft.visible = hlLeftMult > 0.2;
    rig.headlightBeamRight.visible = rightBeamMult > 0.2;
    const poolStrength = (0.10 + beamNight * 0.42) * Math.max(hlLeftMult, rightBeamMult);
    if (rig.beamPoolMat.userData?.shared !== true) {
      rig.beamPoolMat.uniforms.uIntensity!.value = poolStrength;
    }
  }

  // Taillight clusters — unmistakable smoked dark broken socket while keeping emissiveMap (zero mid-crash shader fork!)
  const tlBase = params.brakeLightsOn ? 2.15 : params.headlightsOn ? 1.45 : 0.06;
  const tlLeftBroken = params.taillightDamaged ? params.taillightDamaged[0] : rearHp < 38;
  const tlRightBroken = params.taillightDamaged ? params.taillightDamaged[1] : rearHp < 28;
  const applyTaillight = (idx: 0 | 1, broken: boolean) => {
    let m = rig.taillightMats[idx];
    if (!m) return;
    if (!broken && m.userData?.shared === true && sharedAssets) {
      m = params.brakeLightsOn
        ? sharedAssets.sharedTaillightBrakeMat
        : params.headlightsOn
          ? sharedAssets.sharedTaillightOnMat
          : sharedAssets.sharedTaillightOffMat;
      rig.taillightMats[idx] = m;
      if (rig.taillightMeshes[idx]) rig.taillightMeshes[idx].material = m;
      return;
    }
    if (broken && m.userData?.shared === true) {
      m = m.clone();
      m.userData = {};
      rig.taillightMats[idx] = m;
      if (rig.taillightMeshes[idx]) rig.taillightMeshes[idx].material = m;
    }
    if (m.userData?.shared === true) return;
    if (broken) {
      m.color.setHex(0x1b1517);
      m.emissiveIntensity = params.brakeLightsOn || params.headlightsOn ? tlBase * 0.18 : 0.0;
      if (brokenTex) {
        m.map = brokenTex;
        if (intactTaillightTex) {
          m.emissiveMap = intactTaillightTex;
        }
      }
    } else {
      m.color.setHex(0x3b0509);
      m.emissiveIntensity = tlBase;
      if (intactTaillightTex) {
        m.map = intactTaillightTex;
        m.emissiveMap = intactTaillightTex;
      }
    }
  };
  applyTaillight(0, tlLeftBroken);
  applyTaillight(1, tlRightBroken);

  // Hazard lights & turn signal amber blinkers (both front & rear!)
  const hazard = Boolean(params.hazardLightsOn || (params.isCrashed && overallHp <= 30));
  const leftBlink = (hazard || params.turnSignal === 'left') && blinkOn;
  const rightBlink = (hazard || params.turnSignal === 'right') && blinkOn;
  if (rig.turnSignalLeftMat.userData?.shared === true && sharedAssets) {
    const target = leftBlink ? sharedAssets.sharedTurnSignalOnMat : sharedAssets.sharedTurnSignalOffMat;
    rig.turnSignalLeftMat = target;
    for (const mesh of rig.turnSignalLeftMeshes) mesh.material = target;
  } else if (rig.turnSignalLeftMat.userData?.shared !== true) {
    rig.turnSignalLeftMat.emissiveIntensity = leftBlink ? 2.4 : 0.08;
    rig.turnSignalLeftMat.color.setHex(leftBlink ? 0xfbbf24 : 0x78350f);
  }
  if (rig.turnSignalRightMat.userData?.shared === true && sharedAssets) {
    const target = rightBlink ? sharedAssets.sharedTurnSignalOnMat : sharedAssets.sharedTurnSignalOffMat;
    rig.turnSignalRightMat = target;
    for (const mesh of rig.turnSignalRightMeshes) mesh.material = target;
  } else if (rig.turnSignalRightMat.userData?.shared !== true) {
    rig.turnSignalRightMat.emissiveIntensity = rightBlink ? 2.4 : 0.08;
    rig.turnSignalRightMat.color.setHex(rightBlink ? 0xfbbf24 : 0x78350f);
  }
  if (rig.lod1TurnLeftMesh) {
    rig.lod1TurnLeftMesh.visible = leftBlink;
  }
  if (rig.lod1TurnRightMesh) {
    rig.lod1TurnRightMesh.visible = rightBlink;
  }

  for (const m of rig.reverseMats) {
    if (m.userData?.shared !== true) {
      m.emissiveIntensity = params.reverseLightsOn ? 2.2 : 0.0;
    }
  }

  // Directional exterior damage hooks (zero allocations!)
  // 1) Hood pops dramatically ajar (< 65%) with subtle twist
  const hoodDmg = Math.max(0, 1 - Math.min(frontHp, engineHp) / 65);
  rig.hoodPivot.rotation.z = hoodDmg > 0 ? Math.min(0.38, hoodDmg * 0.36) : 0;
  rig.hoodPivot.rotation.y = hoodDmg > 0.25 ? Math.min(0.07, (hoodDmg - 0.25) * 0.09) : 0;

  // 2) Trunk lid pops visibly ajar (or pickup tailgate drops open!) below 68% rear HP!
  if (rig.trunkPivot) {
    const trunkDmg = Math.max(0, 1 - rearHp / 68);
    if (rig.trunkIsTailgate) {
      rig.trunkPivot.rotation.z = trunkDmg > 0 ? Math.min(0.55, trunkDmg * 0.52) : 0;
    } else {
      // Extending toward -X: negative Z rotation lifts rear lip UPWARD (+Y)!
      rig.trunkPivot.rotation.z = trunkDmg > 0 ? -Math.min(0.32, trunkDmg * 0.30) : 0;
      rig.trunkPivot.rotation.y = trunkDmg > 0.25 ? -Math.min(0.06, (trunkDmg - 0.25) * 0.08) : 0;
    }
  }

  // 3) Front & rear bumpers asymmetric sag/drag + complete detach below 12% HP!
  _tmpBaseColor.setHex((rig.frontBumperMat.userData.baseColorHex as number | undefined) ?? 0x22262d);
  const fDmg = Math.max(0, Math.min(1, 1 - frontHp / 100));
  const fDetached = frontHp < 12;
  rig.frontBumperPivot.visible = !fDetached;
  if (!fDetached) {
    const sag = fDmg > 0.2 ? fDmg - 0.2 : 0;
    rig.frontBumperPivot.rotation.x = sag > 0 ? sag * 0.22 : 0;
    rig.frontBumperPivot.rotation.y = fDmg > 0.65 ? (fDmg - 0.65) * 0.24 : 0;
    rig.frontBumperPivot.position.y = spec.rideHeight + 0.14 - sag * 0.14;
    rig.frontBumperPivot.position.x = spec.len * 0.5 + sag * 0.06;
    if (sag > 0 && rig.frontBumperMat.userData?.shared === true) {
      const cloned = rig.frontBumperMat.clone();
      cloned.userData = { baseColorHex: rig.frontBumperMat.userData.baseColorHex };
      rig.frontBumperMat = cloned;
      const bm = rig.frontBumperPivot.children[0];
      if (bm instanceof THREE.Mesh) bm.material = cloned;
    }
    if (rig.frontBumperMat.userData?.shared !== true) {
      rig.frontBumperMat.color.copy(_tmpBaseColor).lerp(_tmpScuffColor, Math.min(0.78, sag * 1.15));
    }
    rig.plateFrontMesh.rotation.x = frontHp < 65 ? Math.min(0.26, ((65 - frontHp) / 65) * 0.26) : 0;
  }

  _tmpBaseColor.setHex((rig.rearBumperMat.userData.baseColorHex as number | undefined) ?? 0x22262d);
  const rDmg = Math.max(0, Math.min(1, 1 - rearHp / 100));
  const rDetached = rearHp < 12;
  const baseRearY = spec.bodyStyle === 'truck' ? 0.56 : spec.rideHeight + 0.15;
  rig.rearBumperPivot.visible = !rDetached;
  if (!rDetached) {
    const sag = rDmg > 0.2 ? rDmg - 0.2 : 0;
    rig.rearBumperPivot.rotation.x = sag > 0 ? -sag * 0.22 : 0;
    rig.rearBumperPivot.rotation.y = rDmg > 0.65 ? -(rDmg - 0.65) * 0.22 : 0;
    rig.rearBumperPivot.position.y = baseRearY - sag * 0.14;
    rig.rearBumperPivot.position.x = -spec.len * 0.5 - sag * 0.06;
    if (sag > 0 && rig.rearBumperMat.userData?.shared === true) {
      const cloned = rig.rearBumperMat.clone();
      cloned.userData = { baseColorHex: rig.rearBumperMat.userData.baseColorHex };
      rig.rearBumperMat = cloned;
      const bm = rig.rearBumperPivot.children[0];
      if (bm instanceof THREE.Mesh) bm.material = cloned;
    }
    if (rig.rearBumperMat.userData?.shared !== true) {
      rig.rearBumperMat.color.copy(_tmpBaseColor).lerp(_tmpScuffColor, Math.min(0.78, sag * 1.15));
    }
    rig.plateRearMesh.rotation.x = rearHp < 65 ? -Math.min(0.26, ((65 - rearHp) / 65) * 0.26) : 0;
  }

  // 4) PBR scuff/scratch/exposed-metal overlays on ALL sides (visible starting < 80% HP; lazy clone from shared mat!)
  const applyScuff = (
    mat: THREE.MeshStandardMaterial,
    mesh: THREE.Mesh,
    dmg: number,
  ): THREE.MeshStandardMaterial => {
    const op = dmg > 0.20 ? Math.min(0.92, (dmg - 0.20) * 1.25) : 0;
    if (op > 0.02) {
      let target = mat;
      if (target.userData?.shared === true) {
        target = target.clone();
        target.userData = {};
        mesh.material = target;
      }
      target.opacity = op;
      mesh.visible = true;
      return target;
    }
    if (mat.userData?.shared !== true) {
      mat.opacity = 0;
    }
    mesh.visible = false;
    return mat;
  };
  const lDmg = Math.max(0, Math.min(1, 1 - leftHp / 100));
  const rtDmg = Math.max(0, Math.min(1, 1 - rightHp / 100));
  const hoodScuffDmg = Math.max(fDmg, Math.max(0, Math.min(1, 1 - engineHp / 100)) * 0.85);
  const roofScuffDmg = Math.max(0, Math.min(1, 1 - overallHp / 100)) * 0.65;

  rig.scuffLeftMat = applyScuff(rig.scuffLeftMat, rig.scuffLeftMesh, lDmg);
  rig.scuffRightMat = applyScuff(rig.scuffRightMat, rig.scuffRightMesh, rtDmg);
  rig.scuffFrontMat = applyScuff(rig.scuffFrontMat, rig.scuffFrontMesh, fDmg);
  rig.scuffRearMat = applyScuff(rig.scuffRearMat, rig.scuffRearMesh, rDmg);
  rig.scuffHoodMat = applyScuff(rig.scuffHoodMat, rig.scuffHoodMesh, hoodScuffDmg);
  rig.scuffRoofMat = applyScuff(rig.scuffRoofMat, rig.scuffRoofMesh, roofScuffDmg);

  // Drooping wing mirrors
  rig.leftMirrorPivot.rotation.x = lDmg > 0.4 ? -(lDmg - 0.4) * 0.82 : 0;
  rig.rightMirrorPivot.rotation.x = rtDmg > 0.4 ? (rtDmg - 0.4) * 0.82 : 0;

  // 5) Exterior windshield spiderweb crack overlay (lazy clone from shared hidden mat!)
  const wsDmg = Math.max(0, Math.min(1, 1 - windshieldHp / 100));
  const crackOp = wsDmg > 0.18 ? Math.min(0.86, (wsDmg - 0.15) * 1.05) : 0;
  if (crackOp > 0.01) {
    if (rig.windshieldCrackMat.userData?.shared === true) {
      const cloned = rig.windshieldCrackMat.clone();
      cloned.userData = {};
      rig.windshieldCrackMat = cloned;
      rig.crackMesh.material = cloned;
    }
    rig.windshieldCrackMat.opacity = crackOp;
    rig.crackMesh.visible = true;
  } else {
    if (rig.windshieldCrackMat.userData?.shared !== true) {
      rig.windshieldCrackMat.opacity = 0;
    }
    rig.crackMesh.visible = false;
  }

  // Hide exterior shell cleanly during 1P Cockpit camera so zero exterior triangles clip camera
  rig.body.visible = !params.hideRoofForCockpit;
  rig.driverGroup.visible = params.hasDriver && !params.hideRoofForCockpit;
  if (rig.driverGroup.visible && rig.driverGroup.children.length > 0) {
    const driverAnimator = rig.driverGroup.children[0]?.userData?.animator as CharacterAnimator3D | undefined;
    if (driverAnimator) {
      driverAnimator.update({
        dt: params.paused ? 0 : (params.dt ?? 0.016),
        paused: Boolean(params.paused),
        simTime: params.simTime ?? 0,
        speedMps: 0,
        posture: 'seated',
        activity: 'driving',
        facingAngle: 0,
        lookAngle: 0,
        bodyLean: 0,
        lateralLean: 0,
        strideAmplitude: 0,
        steeringAngle: params.steeringAngle,
        phaseSeed: 0.25,
      });
    }
  }
  rig.roofMesh.visible = !params.hideRoofForCockpit;
  rig.chassisMesh.visible = !params.hideRoofForCockpit;
  if (params.hideRoofForCockpit) {
    rig.lod1Group.visible = false;
  } else {
    rig.lod0Group.visible = rig.lod === 0;
    rig.lod1Group.visible = rig.lod === 1;
  }

  // World-space hood anchor for smoke emission
  const cosH = Math.cos(params.heading);
  const sinH = Math.sin(params.heading);
  const hoodDist = spec.len * 0.34;
  rig.hoodWorldAnchor.set(
    pos.x + cosH * hoodDist,
    pos.y + spec.noseY + 0.18,
    pos.z + sinH * hoodDist,
  );
}

export {
  COCKPIT_DEFAULT_PITCH_RAD,
  COCKPIT_HARD_BRAKE_PITCH_RAD,
  COCKPIT_METRICS,
  type CarCockpitRig3D,
  type CockpitUpdateOptions,
  computeCockpitHoodBounds,
  computeCockpitHoodPopAngle,
  computeCockpitOpticalClearance,
  computeCockpitSeatDeltaY,
  computeWindshieldCrackState,
  createCarCockpitRig3D,
  formatCockpitGearLabel,
} from './cockpitRig3d';
