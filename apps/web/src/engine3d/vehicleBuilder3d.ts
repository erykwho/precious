import * as THREE from 'three';
import type { CarState, ParkedVehicleKind, PlayerAppearance, WeatherKind } from '@precious/core';
import type { CharacterAssetLibrary3D } from './characterAssets';
import { buildDriverBust3D, getAppearanceKey } from './characterBuilder3d';
import type { MaterialLibrary3D } from './proceduralTextures';
import { coreHeadingToYaw3D, tileToWorld3D } from './worldCoords';

export interface VehicleRig3D {
  root: THREE.Group;
  body: THREE.Group;
  wheels: THREE.Group[]; // [FL, FR, RL, RR]
  frontSteerPivots: THREE.Group[]; // [FL, FR]
  headlightMats: THREE.MeshStandardMaterial[];
  taillightMats: THREE.MeshStandardMaterial[];
  reverseMats: THREE.MeshStandardMaterial[];
  driverGroup: THREE.Group;
  driverAppearanceKey: string;
  roofMesh: THREE.Object3D;
  chassisMesh: THREE.Object3D;
  bodyPaintMat: THREE.MeshStandardMaterial;
  frontBumperMat: THREE.MeshStandardMaterial;
  hoodWorldAnchor: THREE.Vector3;
}

const VEHICLE_DIMS: Record<
  ParkedVehicleKind,
  { len: number; width: number; bodyH: number; cabH: number; cabLen: number; cabBack: number }
> = {
  sedan: { len: 4.3, width: 1.88, bodyH: 0.62, cabH: 0.56, cabLen: 2.15, cabBack: -0.28 },
  taxi: { len: 4.35, width: 1.88, bodyH: 0.62, cabH: 0.58, cabLen: 2.15, cabBack: -0.28 },
  pickup: { len: 4.75, width: 1.98, bodyH: 0.72, cabH: 0.62, cabLen: 1.65, cabBack: 0.35 },
  van: { len: 4.65, width: 2.02, bodyH: 0.85, cabH: 0.92, cabLen: 3.45, cabBack: -0.35 },
  delivery_truck: { len: 5.5, width: 2.16, bodyH: 0.85, cabH: 1.48, cabLen: 1.55, cabBack: 1.55 },
};

function makeWheel(): { pivot: THREE.Group; spin: THREE.Group } {
  const pivot = new THREE.Group();
  const spin = new THREE.Group();
  pivot.add(spin);

  const tire = new THREE.Mesh(
    new THREE.CylinderGeometry(0.34, 0.34, 0.24, 14),
    new THREE.MeshStandardMaterial({ color: 0x1e2024, roughness: 0.9, metalness: 0.05 }),
  );
  tire.rotation.x = Math.PI / 2;
  tire.castShadow = true;
  spin.add(tire);

  const rim = new THREE.Mesh(
    new THREE.CylinderGeometry(0.21, 0.21, 0.26, 8),
    new THREE.MeshStandardMaterial({ color: 0xcbd5e1, roughness: 0.28, metalness: 0.82 }),
  );
  rim.rotation.x = Math.PI / 2;
  spin.add(rim);

  const spoke = new THREE.Mesh(
    new THREE.BoxGeometry(0.38, 0.06, 0.27),
    new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.4, metalness: 0.75 }),
  );
  spin.add(spoke);

  return { pivot, spin };
}

/**
 * Builds a multi-part realistic 3D vehicle aligned along local +X forward.
 */
export function createVehicleRig3D(kind: ParkedVehicleKind, colorHex: number): VehicleRig3D {
  const d = VEHICLE_DIMS[kind];
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);

  const bodyPaintMat = new THREE.MeshStandardMaterial({
    color: colorHex,
    roughness: 0.32,
    metalness: 0.58,
  });
  const frontBumperMat = new THREE.MeshStandardMaterial({
    color: 0x22262d,
    roughness: 0.72,
    metalness: 0.25,
  });
  const glassMat = new THREE.MeshStandardMaterial({
    color: 0x1d2d3d,
    roughness: 0.08,
    metalness: 0.65,
    transparent: true,
    opacity: 0.72,
  });

  // Lower chassis body
  const chassis = new THREE.Mesh(new THREE.BoxGeometry(d.len, d.bodyH, d.width), bodyPaintMat);
  chassis.position.y = 0.36 + d.bodyH * 0.5;
  chassis.castShadow = true;
  chassis.receiveShadow = true;
  body.add(chassis);

  // Subtle hood slope / front bumper / rear bumper
  const fBumper = new THREE.Mesh(
    new THREE.BoxGeometry(0.24, 0.28, d.width + 0.04),
    frontBumperMat,
  );
  fBumper.position.set(d.len * 0.5 + 0.02, 0.42, 0);
  body.add(fBumper);

  const rBumper = new THREE.Mesh(
    new THREE.BoxGeometry(0.22, 0.28, d.width + 0.04),
    new THREE.MeshStandardMaterial({ color: 0x22262d, roughness: 0.72 }),
  );
  rBumper.position.set(-d.len * 0.5 - 0.01, 0.42, 0);
  body.add(rBumper);

  // Cabin greenhouse
  const cabGroup = new THREE.Group();
  const cabY = 0.36 + d.bodyH + d.cabH * 0.5 - 0.03;
  const cab = new THREE.Mesh(
    new THREE.BoxGeometry(d.cabLen, d.cabH, d.width * 0.88),
    glassMat,
  );
  cab.position.set(d.cabBack, cabY, 0);
  cab.castShadow = true;
  cabGroup.add(cab);

  // Roof cap
  const roof = new THREE.Mesh(
    new THREE.BoxGeometry(d.cabLen * 0.94, 0.1, d.width * 0.88),
    bodyPaintMat,
  );
  roof.position.set(d.cabBack, cabY + d.cabH * 0.5, 0);
  roof.castShadow = true;
  cabGroup.add(roof);
  body.add(cabGroup);

  if (kind === 'delivery_truck') {
    const cargo = new THREE.Mesh(
      new THREE.BoxGeometry(3.4, 2.0, d.width * 0.98),
      new THREE.MeshStandardMaterial({ color: 0xebeef2, roughness: 0.65 }),
    );
    cargo.position.set(-0.95, 1.85, 0);
    cargo.castShadow = true;
    body.add(cargo);
  }
  if (kind === 'taxi') {
    const sign = new THREE.Mesh(
      new THREE.BoxGeometry(0.45, 0.18, 0.6),
      new THREE.MeshStandardMaterial({ color: 0xfacc15, emissive: 0xeab308, emissiveIntensity: 0.35 }),
    );
    sign.position.set(d.cabBack, cabY + d.cabH * 0.5 + 0.14, 0);
    cabGroup.add(sign);
  }

  // Grille & crisp realistic headlights (front = +X)
  const grille = new THREE.Mesh(
    new THREE.BoxGeometry(0.06, 0.24, d.width * 0.48),
    new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.5, metalness: 0.6 }),
  );
  grille.position.set(d.len * 0.5 + 0.02, 0.68, 0);
  body.add(grille);

  const headlightMats: THREE.MeshStandardMaterial[] = [];
  const taillightMats: THREE.MeshStandardMaterial[] = [];
  const reverseMats: THREE.MeshStandardMaterial[] = [];

  for (const side of [-1, 1]) {
    const hlMat = new THREE.MeshStandardMaterial({
      color: 0xfffbeb,
      emissive: 0xffefc2,
      emissiveIntensity: 0.2,
      roughness: 0.15,
    });
    headlightMats.push(hlMat);
    const hl = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.14, 0.32), hlMat);
    hl.position.set(d.len * 0.5 + 0.02, 0.72, side * d.width * 0.34);
    body.add(hl);

    // Crisp slim horizontal red taillight bars (no giant pink blobs!)
    const tlMat = new THREE.MeshStandardMaterial({
      color: 0x5c1111,
      emissive: 0xdc2626,
      emissiveIntensity: 0.18,
      roughness: 0.22,
    });
    taillightMats.push(tlMat);
    const tl = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.11, 0.38), tlMat);
    tl.position.set(-d.len * 0.5 - 0.02, 0.72, side * d.width * 0.32);
    body.add(tl);

    const revMat = new THREE.MeshStandardMaterial({
      color: 0xd1d5db,
      emissive: 0xffffff,
      emissiveIntensity: 0.0,
      roughness: 0.2,
    });
    reverseMats.push(revMat);
    const rev = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.08, 0.14), revMat);
    rev.position.set(-d.len * 0.5 - 0.02, 0.62, side * d.width * 0.2);
    body.add(rev);
  }

  // Sculpted seated driver slot inside cabin (populated via setVehicleDriverAppearance)
  const driverGroup = new THREE.Group();
  driverGroup.position.set(d.cabBack + 0.14, cabY - 0.09, -0.34);
  body.add(driverGroup);

  // 4 separate articulated wheels
  const axleX = d.len * 0.31;
  const trackZ = d.width * 0.48;
  const fl = makeWheel();
  const fr = makeWheel();
  const rl = makeWheel();
  const rr = makeWheel();
  fl.pivot.position.set(axleX, 0.34, -trackZ);
  fr.pivot.position.set(axleX, 0.34, trackZ);
  rl.pivot.position.set(-axleX, 0.34, -trackZ);
  rr.pivot.position.set(-axleX, 0.34, trackZ);
  root.add(fl.pivot, fr.pivot, rl.pivot, rr.pivot);

  return {
    root,
    body,
    wheels: [fl.spin, fr.spin, rl.spin, rr.spin],
    frontSteerPivots: [fl.pivot, fr.pivot],
    headlightMats,
    taillightMats,
    reverseMats,
    driverGroup,
    driverAppearanceKey: '',
    roofMesh: cabGroup,
    chassisMesh: chassis,
    bodyPaintMat,
    frontBumperMat,
    hoodWorldAnchor: new THREE.Vector3(),
  };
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

export function updateVehicleRig3D(
  rig: VehicleRig3D,
  params: {
    x: number;
    y: number;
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
    carHealth?: number;
    frontHealth?: number;
  },
): void {
  const pos = tileToWorld3D(params.x, params.y, 0.02);
  rig.root.position.set(pos.x, pos.y, pos.z);
  rig.root.rotation.y = coreHeadingToYaw3D(params.heading);

  // Suspension pitch/roll
  rig.body.rotation.z = params.pitch * 0.04;
  rig.body.rotation.x = params.roll * 0.055;

  // Steering & wheel spin
  for (const pivot of rig.frontSteerPivots) {
    pivot.rotation.y = -params.steeringAngle;
  }
  for (const spin of rig.wheels) {
    spin.rotation.z = -params.wheelSpinPhase;
  }

  const frontHp = params.frontHealth ?? params.carHealth ?? 100;
  const hlFlicker =
    params.headlightsOn && frontHp < 50
      ? Math.sin(performance.now() * 0.024) * Math.sin(performance.now() * 0.007) > 0.35
        ? 0.25
        : 1.0
      : 1.0;
  for (const m of rig.headlightMats) {
    m.emissiveIntensity = params.headlightsOn ? 2.6 * hlFlicker : 0.12;
  }
  for (const m of rig.taillightMats) {
    m.emissiveIntensity = params.brakeLightsOn ? 2.4 : params.headlightsOn ? 0.9 : 0.15;
  }
  for (const m of rig.reverseMats) {
    m.emissiveIntensity = params.reverseLightsOn ? 2.2 : 0.0;
  }

  rig.driverGroup.visible = params.hasDriver && !params.hideRoofForCockpit;
  rig.roofMesh.visible = !params.hideRoofForCockpit;
  rig.chassisMesh.visible = !params.hideRoofForCockpit;

  // Visual scuff/darkening on bumper when damaged
  if (params.carHealth !== undefined) {
    const dmg = Math.max(0, Math.min(1, 1 - params.carHealth / 100));
    rig.frontBumperMat.color.setHex(dmg > 0.45 ? 0x161412 : 0x22262d);
  }

  // World-space hood anchor for smoke emission
  const cosH = Math.cos(params.heading);
  const sinH = Math.sin(params.heading);
  rig.hoodWorldAnchor.set(pos.x + cosH * 1.45, 0.95, pos.z + sinH * 1.45);
}

/**
 * Dedicated 3D First-Person Car Cockpit Rig mounted onto the player's car.
 * Visible EXCLUSIVELY when `inCar === true && mode === 'first_person'`.
 */
export interface CarCockpitRig3D {
  root: THREE.Group;
  steeringWheel: THREE.Group;
  update: (
    car: CarState,
    carFuel: number,
    carHealth: number,
    weatherKind: WeatherKind,
    simTime: number,
    visible: boolean,
  ) => void;
  dispose: () => void;
}

export function createCarCockpitRig3D(lib: MaterialLibrary3D): CarCockpitRig3D {
  const root = new THREE.Group();
  root.visible = false;

  const dashMat = new THREE.MeshStandardMaterial({ color: 0x1f252e, roughness: 0.72, metalness: 0.14 });
  const trimMat = new THREE.MeshStandardMaterial({ color: 0x364150, roughness: 0.45, metalness: 0.4 });
  const pillarMat = new THREE.MeshStandardMaterial({ color: 0x161b22, roughness: 0.85 });
  const hoodMat = new THREE.MeshStandardMaterial({ color: 0x2563eb, roughness: 0.32, metalness: 0.58 });

  // Sculpted visible hood extending out past the windshield
  const hood = new THREE.Mesh(new THREE.BoxGeometry(1.45, 0.12, 1.78), hoodMat);
  hood.position.set(1.42, 0.86, 0);
  hood.rotation.z = -0.04;
  root.add(hood);

  // Dark cabin floorwell & door sills so no blue exterior slices through
  const floorWell = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.08, 1.74), pillarMat);
  floorWell.position.set(0.0, 0.38, 0);
  root.add(floorWell);

  // Dashboard body (local +X = forward, -Z = left/driver side)
  const dash = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.36, 1.76), dashMat);
  dash.position.set(0.56, 0.78, 0);
  root.add(dash);

  // Instrument binnacle eyebrow framing the gauge screen cleanly
  const dashHood = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.04, 0.52), dashMat);
  dashHood.position.set(0.42, 1.21, -0.34);
  root.add(dashHood);

  // Center console
  const consoleBox = new THREE.Mesh(new THREE.BoxGeometry(0.85, 0.26, 0.26), trimMat);
  consoleBox.position.set(0.16, 0.56, 0);
  root.add(consoleBox);

  // Live Canvas Dashboard Gauge Cluster — cleanly framed between dashHood (y=1.21) and steering wheel
  const gaugeCanvas = document.createElement('canvas');
  gaugeCanvas.width = 256;
  gaugeCanvas.height = 128;
  const gaugeCtx = gaugeCanvas.getContext('2d')!;
  const gaugeTex = new THREE.CanvasTexture(gaugeCanvas);
  gaugeTex.colorSpace = THREE.SRGBColorSpace;
  const gaugePlane = new THREE.Mesh(
    new THREE.PlaneGeometry(0.44, 0.18),
    new THREE.MeshBasicMaterial({ map: gaugeTex }),
  );
  gaugePlane.position.set(0.32, 1.095, -0.34);
  gaugePlane.rotation.y = -Math.PI / 2;
  root.add(gaugePlane);

  // Sculpted 3D Steering Wheel sitting cleanly below the gauge cluster, zero clipping
  const steeringWheel = new THREE.Group();
  steeringWheel.position.set(0.14, 0.84, -0.34);
  steeringWheel.rotation.z = 0.22;

  const rim = new THREE.Mesh(
    new THREE.TorusGeometry(0.165, 0.018, 10, 28),
    new THREE.MeshStandardMaterial({ color: 0x151920, roughness: 0.58, metalness: 0.25 }),
  );
  rim.rotation.y = Math.PI / 2;
  steeringWheel.add(rim);

  const hub = new THREE.Mesh(
    new THREE.CylinderGeometry(0.052, 0.058, 0.036, 12),
    trimMat,
  );
  hub.rotation.z = Math.PI / 2;
  steeringWheel.add(hub);

  const spokeGeo = new THREE.BoxGeometry(0.018, 0.024, 0.32);
  const spokeH = new THREE.Mesh(spokeGeo, trimMat);
  steeringWheel.add(spokeH);

  const spokeV = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.145, 0.028), trimMat);
  spokeV.position.set(0, -0.072, 0);
  steeringWheel.add(spokeV);

  // Crisp slim racing top marker
  const stripe = new THREE.Mesh(
    new THREE.BoxGeometry(0.028, 0.028, 0.018),
    new THREE.MeshBasicMaterial({ color: 0xef4444 }),
  );
  stripe.position.set(0, 0.165, 0);
  steeringWheel.add(stripe);

  root.add(steeringWheel);

  // Slim A-pillars & top windshield frame + sleek reflective rearview mirror
  for (const side of [-1, 1]) {
    const pillar = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.72, 0.075), pillarMat);
    pillar.position.set(0.62, 1.32, side * 0.84);
    pillar.rotation.z = 0.42;
    root.add(pillar);
  }
  const topBar = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.07, 1.76), pillarMat);
  topBar.position.set(0.45, 1.62, 0);
  root.add(topBar);

  const mirrorStem = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.09, 0.02), pillarMat);
  mirrorStem.position.set(0.47, 1.56, 0);
  root.add(mirrorStem);
  const mirrorFrame = new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.065, 0.22), pillarMat);
  mirrorFrame.position.set(0.46, 1.51, 0);
  root.add(mirrorFrame);
  const mirrorGlass = new THREE.Mesh(
    new THREE.PlaneGeometry(0.2, 0.052),
    new THREE.MeshBasicMaterial({ color: 0x6b8aa6 }),
  );
  mirrorGlass.position.set(0.445, 1.51, 0);
  mirrorGlass.rotation.y = -Math.PI / 2;
  root.add(mirrorGlass);

  // Windshield glass with dynamic raindrops & cracks
  const rainMat = new THREE.MeshBasicMaterial({
    map: lib.windshieldRainTex,
    transparent: true,
    opacity: 0.0,
    depthWrite: false,
  });
  const rainPlane = new THREE.Mesh(new THREE.PlaneGeometry(1.56, 0.66), rainMat);
  rainPlane.position.set(0.66, 1.3, 0);
  rainPlane.rotation.order = 'YXZ';
  rainPlane.rotation.y = -Math.PI / 2;
  rainPlane.rotation.x = 0.42;
  root.add(rainPlane);

  const crackMat = new THREE.MeshBasicMaterial({
    map: lib.windshieldCrackTex,
    transparent: true,
    opacity: 0.0,
    depthWrite: false,
  });
  const crackPlane = new THREE.Mesh(new THREE.PlaneGeometry(1.56, 0.66), crackMat);
  crackPlane.position.set(0.65, 1.3, 0);
  crackPlane.rotation.order = 'YXZ';
  crackPlane.rotation.y = -Math.PI / 2;
  crackPlane.rotation.x = 0.42;
  root.add(crackPlane);

  let lastGaugeUpdate = 0;

  const drawGauges = (car: CarState, fuel: number, health: number) => {
    const ctx = gaugeCtx;
    ctx.fillStyle = '#0b0f17';
    ctx.fillRect(0, 0, 256, 128);
    ctx.strokeStyle = '#1e293b';
    ctx.lineWidth = 4;
    ctx.strokeRect(2, 2, 252, 124);

    const kmh = Math.round(Math.abs(car.speed) * 6.5);
    const gear = car.speed < -0.15 || car.reverseLightsOn ? 'R' : car.speed > 0.15 ? 'D' : 'P';

    // Speed readout
    ctx.fillStyle = '#f8fafc';
    ctx.font = 'bold 48px monospace';
    ctx.textAlign = 'center';
    ctx.fillText(String(kmh), 128, 68);
    ctx.fillStyle = '#94a3b8';
    ctx.font = 'bold 14px sans-serif';
    ctx.fillText('KM/H', 128, 88);

    // Gear indicator
    ctx.fillStyle = gear === 'R' ? '#f97316' : gear === 'D' ? '#22c55e' : '#38bdf8';
    ctx.font = 'bold 26px sans-serif';
    ctx.fillText(gear, 128, 114);

    // Fuel bar (left)
    const fPct = Math.max(0, Math.min(1, fuel / 100));
    ctx.fillStyle = '#334155';
    ctx.fillRect(20, 26, 18, 76);
    ctx.fillStyle = fPct < 0.2 ? '#ef4444' : '#38bdf8';
    ctx.fillRect(20, 26 + 76 * (1 - fPct), 18, 76 * fPct);
    ctx.fillStyle = '#cbd5e1';
    ctx.font = 'bold 13px sans-serif';
    ctx.fillText('F', 29, 118);

    // Engine / Car health bar (right)
    const hPct = Math.max(0, Math.min(1, health / 100));
    ctx.fillStyle = '#334155';
    ctx.fillRect(218, 26, 18, 76);
    ctx.fillStyle = hPct < 0.35 ? '#ef4444' : hPct < 0.6 ? '#f59e0b' : '#22c55e';
    ctx.fillRect(218, 26 + 76 * (1 - hPct), 18, 76 * hPct);
    ctx.fillStyle = '#cbd5e1';
    ctx.font = 'bold 13px sans-serif';
    ctx.fillText('HP', 227, 118);

    // Headlight indicator dot
    ctx.fillStyle = car.headlightsOn ? '#fde047' : '#334155';
    ctx.beginPath();
    ctx.arc(58, 28, 8, 0, Math.PI * 2);
    ctx.fill();

    // Seatbelt warning icon (red when unbuckled, green when fastened)
    ctx.fillStyle = car.seatbeltFastened ? '#22c55e' : '#ef4444';
    ctx.fillRect(184, 18, 24, 14);
    ctx.fillStyle = '#0b0f17';
    ctx.font = 'bold 9px sans-serif';
    ctx.fillText(car.seatbeltFastened ? 'OK' : 'C!', 196, 28);

    // Engine warning lamp when damaged
    if (car.damageZones.engine < 40) {
      ctx.fillStyle = '#f59e0b';
      ctx.fillRect(142, 18, 34, 14);
      ctx.fillStyle = '#0b0f17';
      ctx.fillText('ENG', 159, 28);
    }

    gaugeTex.needsUpdate = true;
  };

  return {
    root,
    steeringWheel,
    update(car, carFuel, carHealth, weatherKind, simTime, visible) {
      root.visible = visible;
      if (!visible) return;
      // Positive rotation.x turns top (+Y) toward driver's right (+Z)
      steeringWheel.rotation.x = car.steeringAngle * 4.4;

      if (lastGaugeUpdate < 0 || simTime - lastGaugeUpdate > 0.05) {
        lastGaugeUpdate = simTime;
        drawGauges(car, carFuel, carHealth);
      }

      const isWet = weatherKind === 'rain' || weatherKind === 'storm';
      rainMat.opacity = isWet ? (weatherKind === 'storm' ? 0.78 : 0.5) : 0.0;
      if (isWet) {
        lib.windshieldRainTex.offset.y = -(simTime * 0.22) % 1;
      }

      // Directional windshield cracks driven by windshield zone integrity
      const wsDmg = Math.max(0, Math.min(1, 1 - (car.damageZones?.windshield ?? carHealth) / 100));
      crackMat.opacity = wsDmg > 0.15 ? Math.min(0.95, (wsDmg - 0.12) * 1.25) : 0.0;
    },
    dispose() {
      gaugeTex.dispose();
    },
  };
}
