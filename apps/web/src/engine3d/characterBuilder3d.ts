import * as THREE from 'three';
import {
  FoodItemId,
  NpcSocialCue,
  PlayerAppearance,
  PlayerPosture,
} from '@precious/core';
import { coreHeadingToYaw3D, tileToWorld3D } from './worldCoords';

export interface CharacterRig3D {
  root: THREE.Group;
  bodyPivot: THREE.Group;
  pelvis: THREE.Group;
  torso: THREE.Group;
  head: THREE.Group;
  leftShoulder: THREE.Group;
  leftElbow: THREE.Group;
  rightShoulder: THREE.Group;
  rightElbow: THREE.Group;
  leftHip: THREE.Group;
  leftKnee: THREE.Group;
  rightHip: THREE.Group;
  rightKnee: THREE.Group;
  umbrella: THREE.Group;
  weaponMesh: THREE.Group;
  shadowDisc: THREE.Mesh;
  appearanceKey: string;
}

export interface CharacterPoseUpdate {
  x: number;
  y: number;
  facingAngle: number;
  lookAngle: number;
  stridePhase: number;
  strideAmplitude: number;
  bodyLean: number;
  lateralLean: number;
  posture: PlayerPosture;
  limpFactor?: number;
  hasUmbrella?: boolean;
  equippedWeaponId?: FoodItemId | null;
  attackSwingTimer?: number;
  socialCue?: NpcSocialCue;
  simTime: number;
  hiddenForFirstPerson?: boolean;
}

function makeMat(hex: number, roughness = 0.72, metalness = 0.04): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ color: hex, roughness, metalness });
}

function buildWeaponGeometry(weaponId: FoodItemId | null | undefined): THREE.Group {
  const g = new THREE.Group();
  if (!weaponId) return g;

  if (weaponId === 'baseball_bat') {
    const bat = new THREE.Mesh(
      new THREE.CylinderGeometry(0.036, 0.02, 0.82, 8),
      makeMat(0xb58350, 0.65),
    );
    bat.position.set(0, 0.36, 0.14);
    bat.rotation.x = Math.PI * 0.25;
    bat.castShadow = true;
    g.add(bat);
  } else if (weaponId === 'iron_pipe') {
    const pipe = new THREE.Mesh(
      new THREE.CylinderGeometry(0.024, 0.024, 0.72, 8),
      makeMat(0x64748b, 0.35, 0.8),
    );
    pipe.position.set(0, 0.3, 0.12);
    pipe.rotation.x = Math.PI * 0.25;
    pipe.castShadow = true;
    g.add(pipe);
  } else {
    // pocket_knife / kitchen_knife
    const bladeLen = weaponId === 'kitchen_knife' ? 0.28 : 0.18;
    const handle = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.045, 0.12), makeMat(0x27272a, 0.7));
    handle.position.set(0, 0.0, 0.04);
    const blade = new THREE.Mesh(
      new THREE.BoxGeometry(0.012, 0.038, bladeLen),
      makeMat(0xd1d5db, 0.2, 0.9),
    );
    blade.position.set(0, 0.005, 0.1 + bladeLen * 0.5);
    g.add(handle, blade);
  }
  return g;
}

/**
 * Builds an anatomically proportional 1:7.5 3D human (~1.74m tall at heightScale=1.0).
 * Local forward axis is +X (matching coreHeadingToYaw3D).
 */
export function createCharacterRig3D(appearance: PlayerAppearance): CharacterRig3D {
  const root = new THREE.Group();
  const hScale = appearance.heightScale ?? 1.0;
  const sScale = appearance.shoulderScale ?? 1.0;

  const skinMat = makeMat(appearance.skinHex, 0.68, 0.02);
  const hairMat = makeMat(appearance.hairHex, 0.82, 0.02);
  const shirtMat = makeMat(appearance.shirtHex, 0.86, 0.0);
  const jacketMat = makeMat(appearance.jacketHex, 0.8, 0.02);
  const pantsMat = makeMat(appearance.pantsHex, 0.88, 0.0);
  const shoeMat = makeMat(appearance.shoeHex, 0.62, 0.08);

  // Soft contact shadow disc on the ground
  const shadowDisc = new THREE.Mesh(
    new THREE.CircleGeometry(0.38, 16),
    new THREE.MeshBasicMaterial({
      color: 0x000000,
      transparent: true,
      opacity: 0.28,
      depthWrite: false,
    }),
  );
  shadowDisc.rotation.x = -Math.PI / 2;
  shadowDisc.position.y = 0.02;
  root.add(shadowDisc);

  const bodyPivot = new THREE.Group();
  bodyPivot.scale.set(hScale, hScale, hScale);
  root.add(bodyPivot);

  // Pelvis at hip height (0.90m)
  const pelvis = new THREE.Group();
  pelvis.position.set(0, 0.9, 0);
  bodyPivot.add(pelvis);

  const hipMesh = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.14, 0.3 * sScale), pantsMat);
  hipMesh.castShadow = true;
  pelvis.add(hipMesh);

  // Torso
  const torso = new THREE.Group();
  torso.position.set(0, 0.07, 0);
  pelvis.add(torso);

  const chest = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.44, 0.36 * sScale), jacketMat);
  chest.position.set(0, 0.23, 0);
  chest.castShadow = true;
  torso.add(chest);

  const shirtFront = new THREE.Mesh(new THREE.BoxGeometry(0.25, 0.38, 0.14), shirtMat);
  shirtFront.position.set(0.01, 0.23, 0);
  torso.add(shirtFront);

  // Neck & Head (proportion ~0.23m head height -> 1:7.5 ratio)
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.062, 0.1, 8), skinMat);
  neck.position.set(0, 0.49, 0);
  torso.add(neck);

  const head = new THREE.Group();
  head.position.set(0, 0.63, 0);
  torso.add(head);

  const skull = new THREE.Mesh(new THREE.SphereGeometry(0.115, 14, 12), skinMat);
  skull.scale.set(1.02, 1.12, 0.94);
  skull.castShadow = true;
  head.add(skull);

  // Subtle nose facing +X so orientation is unmistakable
  const nose = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.04, 0.028), skinMat);
  nose.position.set(0.115, -0.01, 0);
  head.add(nose);

  // Eyes
  const eyeMat = new THREE.MeshBasicMaterial({ color: 0x18181b });
  const eyeGeo = new THREE.SphereGeometry(0.014, 6, 6);
  const eyeL = new THREE.Mesh(eyeGeo, eyeMat);
  eyeL.position.set(0.102, 0.022, -0.038);
  const eyeR = new THREE.Mesh(eyeGeo, eyeMat);
  eyeR.position.set(0.102, 0.022, 0.038);
  head.add(eyeL, eyeR);

  // Hair by style
  if (appearance.hairStyle !== 'bald') {
    const capH = appearance.hairStyle === 'buzz' ? 0.06 : 0.1;
    const cap = new THREE.Mesh(
      new THREE.SphereGeometry(0.122, 12, 10, 0, Math.PI * 2, 0, Math.PI * 0.58),
      hairMat,
    );
    cap.position.set(-0.01, 0.025, 0);
    cap.scale.set(1.03, capH / 0.1 + 0.1, 0.97);
    cap.castShadow = true;
    head.add(cap);

    if (appearance.hairStyle === 'long' || appearance.hairStyle === 'bob') {
      const backHair = new THREE.Mesh(
        new THREE.BoxGeometry(0.09, appearance.hairStyle === 'long' ? 0.34 : 0.2, 0.22),
        hairMat,
      );
      backHair.position.set(-0.09, appearance.hairStyle === 'long' ? -0.1 : -0.04, 0);
      head.add(backHair);
    } else if (appearance.hairStyle === 'bun') {
      const bun = new THREE.Mesh(new THREE.SphereGeometry(0.055, 8, 8), hairMat);
      bun.position.set(-0.13, 0.05, 0);
      head.add(bun);
    }
  }

  // Facial hair
  if (appearance.facialHair === 'beard' || appearance.facialHair === 'stubble') {
    const bh = appearance.facialHair === 'beard' ? 0.095 : 0.05;
    const beard = new THREE.Mesh(new THREE.BoxGeometry(0.11, bh, 0.17), hairMat);
    beard.position.set(0.055, -0.085, 0);
    head.add(beard);
  }
  if (appearance.facialHair === 'mustache') {
    const stache = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.022, 0.09), hairMat);
    stache.position.set(0.112, -0.042, 0);
    head.add(stache);
  }

  // Glasses
  if (appearance.glasses !== 'none') {
    const gMat = new THREE.MeshStandardMaterial({ color: 0x18181b, roughness: 0.2, metalness: 0.8 });
    const bridge = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.014, 0.14), gMat);
    bridge.position.set(0.118, 0.024, 0);
    head.add(bridge);
  }

  // Articulated Arms
  const buildArm = (side: -1 | 1) => {
    const shoulder = new THREE.Group();
    shoulder.position.set(0, 0.41, side * 0.22 * sScale);
    torso.add(shoulder);

    const upper = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.042, 0.3, 8), jacketMat);
    upper.position.y = -0.15;
    upper.castShadow = true;
    shoulder.add(upper);

    const elbow = new THREE.Group();
    elbow.position.set(0, -0.3, 0);
    shoulder.add(elbow);

    const fore = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.034, 0.27, 8), skinMat);
    fore.position.y = -0.135;
    fore.castShadow = true;
    elbow.add(fore);

    const hand = new THREE.Mesh(new THREE.SphereGeometry(0.038, 8, 8), skinMat);
    hand.position.y = -0.28;
    elbow.add(hand);

    return { shoulder, elbow };
  };

  const leftArm = buildArm(-1);
  const rightArm = buildArm(1);

  // Umbrella mounted to right elbow
  const umbrella = new THREE.Group();
  umbrella.position.set(0.02, -0.26, 0);
  const umbShaft = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.95, 6), makeMat(0x27272a, 0.3, 0.8));
  umbShaft.position.y = 0.45;
  const umbCanopy = new THREE.Mesh(
    new THREE.ConeGeometry(0.56, 0.24, 10),
    makeMat(appearance.umbrellaHex, 0.55),
  );
  umbCanopy.position.y = 0.92;
  umbCanopy.castShadow = true;
  umbrella.add(umbShaft, umbCanopy);
  umbrella.visible = false;
  rightArm.elbow.add(umbrella);

  // Weapon slot attached to right hand
  const weaponMesh = new THREE.Group();
  weaponMesh.position.set(0.02, -0.26, 0.02);
  rightArm.elbow.add(weaponMesh);

  // Articulated Legs
  const buildLeg = (side: -1 | 1) => {
    const hip = new THREE.Group();
    hip.position.set(0, -0.06, side * 0.092 * sScale);
    pelvis.add(hip);

    const thigh = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.056, 0.42, 8), pantsMat);
    thigh.position.y = -0.21;
    thigh.castShadow = true;
    hip.add(thigh);

    const knee = new THREE.Group();
    knee.position.set(0, -0.42, 0);
    hip.add(knee);

    const shin = new THREE.Mesh(new THREE.CylinderGeometry(0.054, 0.044, 0.4, 8), pantsMat);
    shin.position.y = -0.2;
    shin.castShadow = true;
    knee.add(shin);

    const shoe = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.08, 0.1), shoeMat);
    shoe.position.set(0.05, -0.41, 0);
    shoe.castShadow = true;
    knee.add(shoe);

    return { hip, knee };
  };

  const leftLeg = buildLeg(-1);
  const rightLeg = buildLeg(1);

  return {
    root,
    bodyPivot,
    pelvis,
    torso,
    head,
    leftShoulder: leftArm.shoulder,
    leftElbow: leftArm.elbow,
    rightShoulder: rightArm.shoulder,
    rightElbow: rightArm.elbow,
    leftHip: leftLeg.hip,
    leftKnee: leftLeg.knee,
    rightHip: rightLeg.hip,
    rightKnee: rightLeg.knee,
    umbrella,
    weaponMesh,
    shadowDisc,
    appearanceKey: `${appearance.skinHex}-${appearance.hairHex}-${appearance.hairStyle}-${appearance.shirtHex}-${appearance.jacketHex}`,
  };
}

export function updateCharacterRig3D(rig: CharacterRig3D, pose: CharacterPoseUpdate): void {
  const world = tileToWorld3D(pose.x, pose.y, pose.posture === 'lying' ? 0.25 : 0.14);
  rig.root.position.set(world.x, world.y, world.z);
  rig.root.rotation.y = coreHeadingToYaw3D(pose.facingAngle);

  rig.bodyPivot.visible = !pose.hiddenForFirstPerson;
  rig.shadowDisc.visible = pose.posture !== 'lying';

  const amp = Math.max(0, Math.min(1, pose.strideAmplitude));
  const phase = pose.stridePhase;
  const limp = pose.limpFactor ?? 0;

  if (pose.posture === 'lying') {
    rig.bodyPivot.rotation.set(0, 0, Math.PI * 0.5);
    rig.pelvis.position.y = 0.22;
    rig.leftHip.rotation.z = 0;
    rig.rightHip.rotation.z = 0;
    rig.leftKnee.rotation.z = 0;
    rig.rightKnee.rotation.z = 0;
    rig.leftShoulder.rotation.z = 0.1;
    rig.rightShoulder.rotation.z = -0.1;
    return;
  }

  rig.bodyPivot.rotation.set(0, 0, 0);

  if (pose.posture === 'seated') {
    rig.pelvis.position.y = 0.54;
    rig.leftHip.rotation.z = 1.48;
    rig.rightHip.rotation.z = 1.48;
    rig.leftKnee.rotation.z = -1.45;
    rig.rightKnee.rotation.z = -1.45;
    rig.torso.rotation.z = -0.05;
    rig.leftShoulder.rotation.z = 0.55;
    rig.rightShoulder.rotation.z = 0.55;
    rig.leftElbow.rotation.z = 0.65;
    rig.rightElbow.rotation.z = 0.65;
    return;
  }

  // Standing / walking / running biomechanical cycle
  const legSwing = Math.sin(phase) * 0.62 * amp;
  const bob = Math.abs(Math.sin(phase)) * 0.045 * amp + Math.sin(pose.simTime * 2.2) * 0.008;
  rig.pelvis.position.y = 0.9 + bob;

  rig.leftHip.rotation.z = legSwing;
  rig.rightHip.rotation.z = -legSwing * (1 - limp * 0.45);
  rig.leftKnee.rotation.z = -Math.max(0, -Math.sin(phase + 0.4)) * 0.72 * amp;
  rig.rightKnee.rotation.z = -Math.max(0, Math.sin(phase + 0.4)) * 0.72 * amp;

  rig.torso.rotation.z = -pose.bodyLean * 0.18 - limp * 0.08;
  rig.torso.rotation.x = pose.lateralLean * 0.12;
  rig.torso.rotation.y = Math.sin(phase) * 0.08 * amp;

  // Head look clamped relative to body
  let relLook = pose.lookAngle - pose.facingAngle;
  while (relLook > Math.PI) relLook -= Math.PI * 2;
  while (relLook < -Math.PI) relLook += Math.PI * 2;
  relLook = Math.max(-1.05, Math.min(1.05, relLook));
  rig.head.rotation.y = -relLook;

  // Arm swings
  const swingAttack = (pose.attackSwingTimer ?? 0) > 0;
  rig.leftShoulder.rotation.z = -legSwing * 0.75;
  rig.leftElbow.rotation.z = 0.18 + Math.max(0, legSwing) * 0.35;

  if (swingAttack) {
    rig.rightShoulder.rotation.z = 1.7;
    rig.rightElbow.rotation.z = 0.35;
  } else if (pose.socialCue === 'wave') {
    rig.rightShoulder.rotation.z = 2.6;
    rig.rightElbow.rotation.z = 0.35 + Math.sin(pose.simTime * 11) * 0.35;
  } else if (pose.hasUmbrella) {
    rig.rightShoulder.rotation.z = 1.15;
    rig.rightElbow.rotation.z = 0.9;
  } else {
    rig.rightShoulder.rotation.z = legSwing * 0.75;
    rig.rightElbow.rotation.z = 0.18 + Math.max(0, -legSwing) * 0.35;
  }

  rig.umbrella.visible = Boolean(pose.hasUmbrella);

  const curWep = rig.weaponMesh.userData.weaponId as FoodItemId | null | undefined;
  const nextWep = pose.equippedWeaponId ?? null;
  if (curWep !== nextWep) {
    while (rig.weaponMesh.children.length > 0) {
      rig.weaponMesh.remove(rig.weaponMesh.children[0]!);
    }
    rig.weaponMesh.add(buildWeaponGeometry(nextWep));
    rig.weaponMesh.userData.weaponId = nextWep;
  }
}

/**
 * First-person hands/viewmodel attached to the perspective camera when walking in 1st person.
 */
export interface FirstPersonHandsRig {
  root: THREE.Group;
  rightHand: THREE.Group;
  weaponSlot: THREE.Group;
  update: (
    appearance: PlayerAppearance,
    weaponId: FoodItemId | null,
    stridePhase: number,
    strideAmp: number,
    swingTimer: number,
    visible: boolean,
  ) => void;
}

export function createFirstPersonHandsRig(initialAppearance: PlayerAppearance): FirstPersonHandsRig {
  const root = new THREE.Group();
  const skinMat = makeMat(initialAppearance.skinHex, 0.68);
  const sleeveMat = makeMat(initialAppearance.jacketHex, 0.8);

  const makeForearm = (side: -1 | 1) => {
    const g = new THREE.Group();
    const sleeve = new THREE.Mesh(new THREE.CylinderGeometry(0.038, 0.048, 0.28, 8), sleeveMat);
    sleeve.rotation.x = Math.PI * 0.44;
    sleeve.position.set(0, 0, 0.12);
    const palm = new THREE.Mesh(new THREE.BoxGeometry(0.068, 0.042, 0.088), skinMat);
    palm.position.set(0, 0.012, -0.025);
    const thumb = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.024, 0.05), skinMat);
    thumb.position.set(side * -0.036, 0.018, -0.035);
    g.add(sleeve, palm, thumb);
    g.position.set(side * 0.32, -0.34, -0.46);
    return g;
  };

  const leftHand = makeForearm(-1);
  const rightHand = makeForearm(1);
  const weaponSlot = new THREE.Group();
  weaponSlot.position.set(0, 0.02, -0.06);
  rightHand.add(weaponSlot);
  root.add(leftHand, rightHand);
  root.visible = false;

  let cachedWep: FoodItemId | null = null;
  let cachedSkin = initialAppearance.skinHex;

  return {
    root,
    rightHand,
    weaponSlot,
    update(appearance, weaponId, stridePhase, strideAmp, swingTimer, visible) {
      root.visible = visible;
      if (!visible) return;
      if (appearance.skinHex !== cachedSkin) {
        cachedSkin = appearance.skinHex;
        skinMat.color.setHex(appearance.skinHex);
        sleeveMat.color.setHex(appearance.jacketHex);
      }
      if (weaponId !== cachedWep) {
        cachedWep = weaponId;
        while (weaponSlot.children.length > 0) {
          weaponSlot.remove(weaponSlot.children[0]!);
        }
        weaponSlot.add(buildWeaponGeometry(weaponId));
      }
      const bobY = Math.sin(stridePhase * 2) * 0.014 * strideAmp;
      const bobX = Math.cos(stridePhase) * 0.01 * strideAmp;
      leftHand.position.set(-0.32 + bobX, -0.34 + bobY, -0.46);
      const swingAmt = swingTimer > 0 ? Math.sin(Math.min(1, swingTimer * 4) * Math.PI) : 0;
      rightHand.position.set(
        0.32 + bobX - swingAmt * 0.14,
        -0.34 + bobY + swingAmt * 0.08,
        -0.46 - swingAmt * 0.1,
      );
      rightHand.rotation.x = -swingAmt * 0.9;
    },
  };
}
