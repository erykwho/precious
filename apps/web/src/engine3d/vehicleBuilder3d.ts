import * as THREE from 'three';
import type {
  CarDamageZones,
  PlayerAppearance,
} from '@precious/core';
import type { CharacterAssetLibrary3D } from './characterAssets';
import { buildDriverBust3D, getAppearanceKey } from './characterBuilder3d';
import {
  VEHICLE_SPECS,
  VehicleAssetLibrary3D,
  VehicleModelId,
  createVehicleAssetLibrary3D,
} from './vehicleAssets3d';
import { coreHeadingToYaw3D, tileToWorld3D } from './worldCoords';

export interface VehicleRig3D {
  root: THREE.Group;
  body: THREE.Group;
  modelId: VehicleModelId;
  wheels: THREE.Group[]; // [FL, FR, RL, RR] spin pivots
  frontSteerPivots: THREE.Group[]; // [FL, FR] steer pivots
  headlightMats: THREE.MeshStandardMaterial[];
  taillightMats: THREE.MeshStandardMaterial[];
  reverseMats: THREE.MeshStandardMaterial[];
  driverGroup: THREE.Group;
  driverAppearanceKey: string;
  roofMesh: THREE.Object3D;
  chassisMesh: THREE.Object3D;
  hoodPivot: THREE.Group;
  frontBumperPivot: THREE.Group;
  rearBumperPivot: THREE.Group;
  leftMirrorPivot: THREE.Group;
  rightMirrorPivot: THREE.Group;
  bodyPaintMat: THREE.MeshStandardMaterial;
  frontBumperMat: THREE.MeshStandardMaterial;
  rearBumperMat: THREE.MeshStandardMaterial;
  scuffLeftMat: THREE.MeshBasicMaterial;
  scuffRightMat: THREE.MeshBasicMaterial;
  windshieldCrackMat: THREE.MeshBasicMaterial;
  headlightBeamGroup: THREE.Group;
  headlightBeamLeft: THREE.Mesh;
  headlightBeamRight: THREE.Mesh;
  headlightPoolMesh: THREE.Mesh;
  beamLeftMat: THREE.ShaderMaterial;
  beamRightMat: THREE.ShaderMaterial;
  beamPoolMat: THREE.ShaderMaterial;
  hoodWorldAnchor: THREE.Vector3;
  ownedVehicleAssets?: VehicleAssetLibrary3D;
}

export interface CreateVehicleRigOptions {
  plateSeed?: number;
}

/**
 * Builds a commercial sculpted 3D vehicle aligned along local +X forward, +Y up, +Z right.
 * All 4 rubber tires rest strictly flush at local y = 0.000.
 * Shared GPU buffers/textures come from `sharedAssets` (tagged `userData.shared = true`).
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
  const body = new THREE.Group();
  root.add(body);

  // Per-instance paint material (satin clearcoat prevents blinding overhead streetlamp ovals at night)
  const isCommercial = spec.bodyStyle === 'truck' || spec.bodyStyle === 'van';
  const isLuxuryOrSport = spec.bodyStyle === 'coupe' || spec.bodyStyle === 'executive';
  const bodyPaintMat = new THREE.MeshPhysicalMaterial({
    color: colorHex,
    roughness: isCommercial ? 0.50 : isLuxuryOrSport ? 0.36 : 0.44,
    metalness: isCommercial ? 0.20 : isLuxuryOrSport ? 0.36 : 0.28,
    clearcoat: isCommercial ? 0.18 : isLuxuryOrSport ? 0.48 : 0.38,
    clearcoatRoughness: isCommercial ? 0.52 : isLuxuryOrSport ? 0.36 : 0.42,
    envMapIntensity: 0.72,
  });

  const isPassenger =
    spec.bodyStyle !== 'truck' && spec.bodyStyle !== 'van' && spec.bodyStyle !== 'pickup';
  const baseBumperHex = isPassenger ? colorHex : 0x22262d;
  const frontBumperMat = new THREE.MeshStandardMaterial({
    color: baseBumperHex,
    roughness: isPassenger ? 0.34 : 0.72,
    metalness: isPassenger ? 0.32 : 0.22,
  });
  const rearBumperMat = new THREE.MeshStandardMaterial({
    color: baseBumperHex,
    roughness: isPassenger ? 0.34 : 0.72,
    metalness: isPassenger ? 0.32 : 0.22,
  });
  frontBumperMat.userData.baseColorHex = baseBumperHex;
  rearBumperMat.userData.baseColorHex = baseBumperHex;

  // Lower sculpted body shell with real semicircular wheel-arch cutouts
  const lowerShell = new THREE.Mesh(proto.lowerShell, bodyPaintMat);
  lowerShell.castShadow = true;
  lowerShell.receiveShadow = true;
  body.add(lowerShell);

  // Hinged hood panel pivoted at the cowl (pops upward on front/engine collision damage!)
  const hoodPivot = new THREE.Group();
  hoodPivot.position.copy(proto.hoodPivotPos);
  const hoodMesh = new THREE.Mesh(proto.hoodGeo, bodyPaintMat);
  hoodMesh.castShadow = true;
  hoodMesh.receiveShadow = true;
  hoodPivot.add(hoodMesh);
  body.add(hoodPivot);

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

  // Exterior windshield crack overlay (visible when damageZones.windshield drops)
  const windshieldCrackMat = new THREE.MeshBasicMaterial({
    color: 0xe2e8f0,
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
  trim.castShadow = true;
  trim.receiveShadow = true;
  body.add(trim);

  // Bright metallic chrome trim (grille surround, emblem, exhaust tip(s), step bars, roll bar)
  body.add(new THREE.Mesh(proto.chrome, assets.chromeMat));

  // Front & rear license plates (Mercosul-inspired shared CanvasTexture pool)
  const plateMat = assets.getPlateMat(
    options?.plateSeed ?? ((colorHex & 0xff) + Math.round(spec.len * 13)),
  );
  const fPlate = new THREE.Mesh(proto.plateFront, plateMat);
  const rPlate = new THREE.Mesh(proto.plateRear, plateMat);
  body.add(fPlate, rPlate);

  // Contoured front & rear bumpers on separate pivots for realistic collision sag/tilt
  const frontBumperPivot = new THREE.Group();
  frontBumperPivot.position.set(spec.len * 0.5, spec.rideHeight + 0.14, 0);
  const fBumperMesh = new THREE.Mesh(proto.frontBumper, frontBumperMat);
  fBumperMesh.castShadow = true;
  frontBumperPivot.add(fBumperMesh);
  body.add(frontBumperPivot);

  const rearBumperPivot = new THREE.Group();
  rearBumperPivot.position.set(-spec.len * 0.5, spec.bodyStyle === 'truck' ? 0.56 : spec.rideHeight + 0.15, 0);
  const rBumperMesh = new THREE.Mesh(proto.rearBumper, rearBumperMat);
  rBumperMesh.castShadow = true;
  rearBumperPivot.add(rBumperMesh);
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

  // Headlight, taillight, and reverse lamp clusters (per-side materials enable single-lamp damage!)
  const hlLeftMat = new THREE.MeshStandardMaterial({
    color: 0xf8fafc,
    emissive: 0xffe8b0,
    emissiveIntensity: 0.14,
    roughness: 0.14,
    metalness: 0.18,
  });
  const hlRightMat = new THREE.MeshStandardMaterial({
    color: 0xf8fafc,
    emissive: 0xffe8b0,
    emissiveIntensity: 0.14,
    roughness: 0.14,
    metalness: 0.18,
  });
  // Deep ruby crimson with g/b near 0 avoids ACES Filmic salmon/coral-pink hue shift!
  const tlLeftMat = new THREE.MeshStandardMaterial({
    color: 0x3b0509,
    map: assets.taillightLensTex ?? null,
    emissive: 0xc8040c,
    emissiveMap: assets.taillightLensTex ?? null,
    emissiveIntensity: 0.08,
    roughness: 0.18,
    metalness: 0.08,
  });
  const tlRightMat = new THREE.MeshStandardMaterial({
    color: 0x3b0509,
    map: assets.taillightLensTex ?? null,
    emissive: 0xc8040c,
    emissiveMap: assets.taillightLensTex ?? null,
    emissiveIntensity: 0.08,
    roughness: 0.18,
    metalness: 0.08,
  });
  const revLeftMat = new THREE.MeshStandardMaterial({
    color: 0xd1d5db,
    emissive: 0xffffff,
    emissiveIntensity: 0.0,
    roughness: 0.18,
  });
  const revRightMat = new THREE.MeshStandardMaterial({
    color: 0xd1d5db,
    emissive: 0xffffff,
    emissiveIntensity: 0.0,
    roughness: 0.18,
  });

  body.add(
    new THREE.Mesh(proto.headlightLeft, hlLeftMat),
    new THREE.Mesh(proto.headlightRight, hlRightMat),
    new THREE.Mesh(proto.turnSignalFront, assets.turnSignalMat),
    new THREE.Mesh(proto.taillightLeft, tlLeftMat),
    new THREE.Mesh(proto.taillightRight, tlRightMat),
    new THREE.Mesh(proto.reverseLeft, revLeftMat),
    new THREE.Mesh(proto.reverseRight, revRightMat),
  );

  // Subtle dark scuff/dent overlay decals on left & right doors (fade in on lateral collision!)
  const scuffLeftMat = new THREE.MeshBasicMaterial({
    color: 0x181412,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    side: THREE.DoubleSide,
  });
  const scuffRightMat = new THREE.MeshBasicMaterial({
    color: 0x181412,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    side: THREE.DoubleSide,
  });
  const scuffLeftMesh = new THREE.Mesh(proto.scuffLeft, scuffLeftMat);
  const scuffRightMesh = new THREE.Mesh(proto.scuffRight, scuffRightMat);
  scuffLeftMesh.visible = false;
  scuffRightMesh.visible = false;
  body.add(scuffLeftMesh, scuffRightMesh);

  // Seated sculpted driver slot positioned precisely against the bucket seat + steering wheel
  const driverGroup = new THREE.Group();
  driverGroup.position.set(spec.driverSeatX, spec.driverSeatY, spec.driverSeatZ);
  body.add(driverGroup);

  // 4 separate articulated wheels with profiled rubber tire, multi-spoke alloy rim & static brake caliper
  const rimMat = assets.getRimMat(spec.rimHex);
  const caliperMat = assets.getCaliperMat(spec.caliperHex);
  const spinPivots: THREE.Group[] = [];
  const frontSteerPivots: THREE.Group[] = [];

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
    tire.castShadow = true;
    const rim = new THREE.Mesh(proto.rimGeo, rimMat);
    if (wp.isLeft) {
      // Orient outer deep-dish face, spokes & lug cap outward on left (-Z) wheels too
      rim.rotation.y = Math.PI;
    }
    spin.add(tire, rim);
    steerPivot.add(spin);
    root.add(steerPivot);

    spinPivots.push(spin);
    if (wp.isFront) {
      frontSteerPivots.push(steerPivot);
    }
  }

  // Volumetric feathered headlight cones + soft road spill quad (sibling of body so hull Box3 stays exact!)
  const hlY = spec.noseY - 0.12;
  const hlZ = spec.width * 0.5 - 0.28;
  const beamLeftMat = assets.headlightBeamMat.clone();
  beamLeftMat.uniforms = {
    uColor: { value: new THREE.Color(0xfff0c8) },
    uIntensity: { value: 0 },
  };
  const beamRightMat = assets.headlightBeamMat.clone();
  beamRightMat.uniforms = {
    uColor: { value: new THREE.Color(0xfff0c8) },
    uIntensity: { value: 0 },
  };
  const beamPoolMat = assets.headlightPoolMat.clone();
  beamPoolMat.uniforms = {
    uColor: { value: new THREE.Color(0xffeeb8) },
    uIntensity: { value: 0 },
  };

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
  root.add(headlightBeamGroup);

  return {
    root,
    body,
    modelId,
    wheels: spinPivots,
    frontSteerPivots,
    headlightMats: [hlLeftMat, hlRightMat],
    taillightMats: [tlLeftMat, tlRightMat],
    reverseMats: [revLeftMat, revRightMat],
    driverGroup,
    driverAppearanceKey: '',
    roofMesh: roofGroup,
    chassisMesh: lowerShell,
    hoodPivot,
    frontBumperPivot,
    rearBumperPivot,
    leftMirrorPivot,
    rightMirrorPivot,
    bodyPaintMat,
    frontBumperMat,
    rearBumperMat,
    scuffLeftMat,
    scuffRightMat,
    windshieldCrackMat,
    headlightBeamGroup,
    headlightBeamLeft,
    headlightBeamRight,
    headlightPoolMesh,
    beamLeftMat,
    beamRightMat,
    beamPoolMat,
    hoodWorldAnchor: new THREE.Vector3(),
    ownedVehicleAssets,
  };
}

/**
 * Safely disposes per-instance vehicle resources (materials & optional owned driver/vehicle pool)
 * without touching shared pool buffers or textures marked `userData.shared = true`.
 */
export function disposeVehicleRig3D(rig: VehicleRig3D): void {
  while (rig.driverGroup.children.length > 0) {
    const child = rig.driverGroup.children[0]!;
    if (child.userData?.ownsAssets && child.userData?.ownedAssets) {
      (child.userData.ownedAssets as CharacterAssetLibrary3D).dispose();
    }
    rig.driverGroup.remove(child);
  }
  rig.bodyPaintMat.dispose();
  rig.frontBumperMat.dispose();
  rig.rearBumperMat.dispose();
  for (const m of rig.headlightMats) m.dispose();
  for (const m of rig.taillightMats) m.dispose();
  for (const m of rig.reverseMats) m.dispose();
  rig.scuffLeftMat.dispose();
  rig.scuffRightMat.dispose();
  rig.windshieldCrackMat.dispose();
  rig.beamLeftMat.dispose();
  rig.beamRightMat.dispose();
  rig.beamPoolMat.dispose();
  if (rig.ownedVehicleAssets) {
    rig.ownedVehicleAssets.dispose();
    rig.ownedVehicleAssets = undefined;
  }
}

/**
 * Syncs the vehicle cabin driver bust to the exact player or NPC traffic appearance.
 */
export function setVehicleDriverAppearance(
  rig: VehicleRig3D,
  appearance: PlayerAppearance,
  sharedAssets?: CharacterAssetLibrary3D,
): void {
  const key = getAppearanceKey(appearance);
  if (rig.driverAppearanceKey === key && rig.driverGroup.children.length > 0) {
    return;
  }
  while (rig.driverGroup.children.length > 0) {
    const child = rig.driverGroup.children[0]!;
    if (child.userData?.ownsAssets && child.userData?.ownedAssets) {
      (child.userData.ownedAssets as CharacterAssetLibrary3D).dispose();
    }
    rig.driverGroup.remove(child);
  }
  const bust = buildDriverBust3D(appearance, sharedAssets);
  rig.driverGroup.add(bust);
  rig.driverAppearanceKey = key;
}

const _tmpBaseColor = new THREE.Color();
const _tmpScuffColor = new THREE.Color(0x161412);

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
  },
): void {
  const spec = VEHICLE_SPECS[rig.modelId];
  const pos = tileToWorld3D(params.x, params.y, params.groundY ?? 0.026);
  rig.root.position.set(pos.x, pos.y, pos.z);
  rig.root.rotation.y = coreHeadingToYaw3D(params.heading);

  const zones = params.damageZones;
  const overallHp = params.carHealth ?? 100;
  const frontHp = zones?.front ?? params.frontHealth ?? overallHp;
  const rearHp = zones?.rear ?? overallHp;
  const leftHp = zones?.left ?? overallHp;
  const rightHp = zones?.right ?? overallHp;
  const engineHp = zones?.engine ?? overallHp;
  const windshieldHp = zones?.windshield ?? overallHp;

  // Suspension pitch/roll + slight permanent tilt when left/right chassis severely damaged
  const dmgTilt = Math.max(-0.032, Math.min(0.032, ((rightHp - leftHp) / 100) * 0.04));
  rig.body.rotation.z = params.pitch * 0.04;
  rig.body.rotation.x = params.roll * 0.055 + dmgTilt;

  // Steering & wheel spin
  for (const pivot of rig.frontSteerPivots) {
    pivot.rotation.y = -params.steeringAngle;
  }
  for (const spin of rig.wheels) {
    spin.rotation.z = -params.wheelSpinPhase;
  }

  // Headlight emissives + realistic single-side crack/flicker on frontal impact
  const nowMs = typeof performance !== 'undefined' ? performance.now() : 0;
  const rightFlicker =
    params.headlightsOn && frontHp < 55
      ? Math.sin(nowMs * 0.024) * Math.sin(nowMs * 0.007) > 0.35
        ? 0.18
        : 1.0
      : 1.0;
  const hlLeftMult = frontHp < 32 ? 0.12 : frontHp < 65 ? 0.72 : 1.0;
  if (rig.headlightMats[0]) {
    rig.headlightMats[0].emissiveIntensity = params.headlightsOn ? 2.05 * hlLeftMult : 0.12;
    rig.headlightMats[0].color.setHex(frontHp < 32 ? 0x3b3d42 : 0xf8fafc);
  }
  if (rig.headlightMats[1]) {
    rig.headlightMats[1].emissiveIntensity = params.headlightsOn ? 2.05 * rightFlicker : 0.12;
    rig.headlightMats[1].color.setHex(frontHp < 55 ? 0x9ca3af : 0xf8fafc);
  }

  // Sync volumetric headlight cones & twin-lobe road spill quad (visible on BOTH player & traffic cars!)
  const beamNight = params.headlightNightFactor ?? (params.headlightsOn ? 1.0 : 0);
  const showBeams = params.headlightsOn && !params.hideRoofForCockpit && beamNight > 0.02;
  rig.headlightBeamGroup.visible = showBeams;
  if (showBeams) {
    rig.headlightBeamGroup.rotation.z = rig.body.rotation.z;
    rig.headlightBeamGroup.rotation.x = rig.body.rotation.x;
    const beamBase = 0.06 + beamNight * 0.30; // 0.06 faint overcast -> 0.36 night/storm
    rig.beamLeftMat.uniforms.uIntensity!.value = beamBase * hlLeftMult;
    rig.beamRightMat.uniforms.uIntensity!.value = beamBase * rightFlicker;
    rig.headlightBeamLeft.visible = hlLeftMult > 0.2;
    rig.headlightBeamRight.visible = rightFlicker > 0.2;
    const poolStrength = (0.10 + beamNight * 0.42) * Math.max(hlLeftMult, rightFlicker);
    rig.beamPoolMat.uniforms.uIntensity!.value = poolStrength;
  }

  // Taillight clusters (pure crimson stays deep ruby-red under ACES tone mapping; left cracks on rear hit!)
  const tlBase = params.brakeLightsOn ? 2.15 : params.headlightsOn ? 1.45 : 0.06;
  if (rig.taillightMats[0]) {
    rig.taillightMats[0].emissiveIntensity = rearHp < 38 ? tlBase * 0.25 : tlBase;
  }
  if (rig.taillightMats[1]) {
    rig.taillightMats[1].emissiveIntensity = tlBase;
  }
  for (const m of rig.reverseMats) {
    m.emissiveIntensity = params.reverseLightsOn ? 2.2 : 0.0;
  }

  // Directional exterior damage hooks (zero allocations!)
  // 1) Hood pops ajar when front or engine integrity drops below 60%
  const hoodDmg = Math.max(0, 1 - Math.min(frontHp, engineHp) / 60);
  rig.hoodPivot.rotation.z = hoodDmg > 0 ? Math.min(0.22, hoodDmg * 0.20) : 0;

  // 2) Front & rear bumpers sag/tilt + scuff darken from their base color (zero per-frame allocations)
  _tmpBaseColor.setHex((rig.frontBumperMat.userData.baseColorHex as number | undefined) ?? 0x22262d);
  const fDmg = Math.max(0, Math.min(1, 1 - frontHp / 100));
  rig.frontBumperPivot.rotation.x = fDmg > 0.3 ? (fDmg - 0.3) * 0.14 : 0;
  rig.frontBumperPivot.position.y =
    spec.rideHeight + 0.14 - (fDmg > 0.3 ? (fDmg - 0.3) * 0.08 : 0);
  if (fDmg > 0.3) {
    rig.frontBumperMat.color.copy(_tmpBaseColor).lerp(_tmpScuffColor, Math.min(0.75, (fDmg - 0.3) * 1.1));
  } else {
    rig.frontBumperMat.color.copy(_tmpBaseColor);
  }

  _tmpBaseColor.setHex((rig.rearBumperMat.userData.baseColorHex as number | undefined) ?? 0x22262d);
  const rDmg = Math.max(0, Math.min(1, 1 - rearHp / 100));
  const baseRearY = spec.bodyStyle === 'truck' ? 0.56 : spec.rideHeight + 0.15;
  rig.rearBumperPivot.rotation.x = rDmg > 0.3 ? -(rDmg - 0.3) * 0.12 : 0;
  rig.rearBumperPivot.position.y = baseRearY - (rDmg > 0.3 ? (rDmg - 0.3) * 0.07 : 0);
  if (rDmg > 0.3) {
    rig.rearBumperMat.color.copy(_tmpBaseColor).lerp(_tmpScuffColor, Math.min(0.75, (rDmg - 0.3) * 1.1));
  } else {
    rig.rearBumperMat.color.copy(_tmpBaseColor);
  }

  // 3) Side door scuffs & drooping wing mirrors
  const lDmg = Math.max(0, Math.min(1, 1 - leftHp / 100));
  rig.scuffLeftMat.opacity = lDmg > 0.25 ? Math.min(0.68, (lDmg - 0.25) * 0.9) : 0;
  rig.scuffLeftMat.visible = rig.scuffLeftMat.opacity > 0.01;
  rig.leftMirrorPivot.rotation.x = lDmg > 0.45 ? -(lDmg - 0.45) * 0.72 : 0;
  const leftScuffObj = rig.body.children.find(
    (c) => c instanceof THREE.Mesh && c.material === rig.scuffLeftMat,
  );
  if (leftScuffObj) leftScuffObj.visible = rig.scuffLeftMat.visible;

  const rtDmg = Math.max(0, Math.min(1, 1 - rightHp / 100));
  rig.scuffRightMat.opacity = rtDmg > 0.25 ? Math.min(0.68, (rtDmg - 0.25) * 0.9) : 0;
  rig.scuffRightMat.visible = rig.scuffRightMat.opacity > 0.01;
  rig.rightMirrorPivot.rotation.x = rtDmg > 0.45 ? (rtDmg - 0.45) * 0.72 : 0;
  const rightScuffObj = rig.body.children.find(
    (c) => c instanceof THREE.Mesh && c.material === rig.scuffRightMat,
  );
  if (rightScuffObj) rightScuffObj.visible = rig.scuffRightMat.visible;

  // 4) Exterior windshield spiderweb crack overlay
  const wsDmg = Math.max(0, Math.min(1, 1 - windshieldHp / 100));
  rig.windshieldCrackMat.opacity = wsDmg > 0.18 ? Math.min(0.92, (wsDmg - 0.15) * 1.15) : 0;
  const crackObj = rig.roofMesh.children.find(
    (c) => c instanceof THREE.Mesh && c.material === rig.windshieldCrackMat,
  );
  if (crackObj) crackObj.visible = rig.windshieldCrackMat.opacity > 0.01;

  // Hide exterior shell cleanly during 1P Cockpit camera so zero exterior triangles clip camera
  rig.body.visible = !params.hideRoofForCockpit;
  rig.driverGroup.visible = params.hasDriver && !params.hideRoofForCockpit;
  rig.roofMesh.visible = !params.hideRoofForCockpit;
  rig.chassisMesh.visible = !params.hideRoofForCockpit;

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
} from './cockpitRig3d';
