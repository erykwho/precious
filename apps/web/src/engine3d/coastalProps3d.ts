import * as THREE from 'three';
import {
  LIGHTHOUSE_POS_X,
  LIGHTHOUSE_POS_Z,
  PORTO_SOL_PIER_CENTER_Z,
  PORTO_SOL_PIER_DECK_Y,
  PORTO_SOL_PIER_END_X,
  PORTO_SOL_PIER_START_X,
  PORTO_SOL_PIER_WIDTH,
  PORTO_SOL_WATER_Y,
  RIO_SERRA_MOUTH_Z,
  coastLineX,
} from './coastalMath';
import { makeUmbrellaStripeTexture } from './coastalTextures3d';
import { MaterialGeometryBatcher, composeBoxMatrix } from './geometryBatch';
import { createLcgRng } from './mathUtils';
import { DETAIL_RENDER_LAYER } from './perfScheduler';

export interface PierLightAnchor {
  x: number;
  y: number;
  z: number;
}

/**
 * Scales box UVs proportionally to physical plank spans so ramp, walkway, and T-head
 * share uniform timber board grain with zero stretched striping.
 */
export function scalePlankUvs(
  geo: THREE.BufferGeometry,
  lenX: number,
  lenZ: number,
  tileMeters = 3.2,
): THREE.BufferGeometry {
  const uv = geo.getAttribute('uv') as THREE.BufferAttribute | undefined;
  if (!uv) return geo;
  const sx = lenX / tileMeters;
  const sz = lenZ / tileMeters;
  for (let i = 0; i < uv.count; i += 1) {
    uv.setXY(i, uv.getX(i) * sx, uv.getY(i) * sz);
  }
  uv.needsUpdate = true;
  return geo;
}

export interface MooredBoatRig {
  group: THREE.Group;
  baseY: number;
  baseYaw: number;
  phaseOffset: number;
  cabinLightMat?: THREE.MeshStandardMaterial;
}

export interface CoastalPropTracker {
  trackGeo<T extends THREE.BufferGeometry>(g: T): T;
  trackMat<T extends THREE.Material>(m: T): T;
  trackInst(mesh: THREE.InstancedMesh): THREE.InstancedMesh;
  trackTex(t: THREE.Texture): void;
}

export function buildWoodenPier(
  parent: THREE.Group,
  tracker: CoastalPropTracker,
  lanternGlassMat: THREE.MeshStandardMaterial,
  plankTex: { map: THREE.CanvasTexture; bumpMap: THREE.CanvasTexture } | null,
  signTex: THREE.CanvasTexture | null,
  untexturedVertexColorMat?: THREE.MeshStandardMaterial | null,
  pierSpillMat?: THREE.MeshBasicMaterial | null,
): {
  pierSignMat: THREE.MeshStandardMaterial | null;
  pierLightAnchors: PierLightAnchor[];
  pierSpillMesh: THREE.InstancedMesh | null;
} {
  const pierGroup = new THREE.Group();
  pierGroup.name = 'PortoSolPier';
  const cz = PORTO_SOL_PIER_CENTER_Z;
  const deckY = PORTO_SOL_PIER_DECK_Y;
  const w = PORTO_SOL_PIER_WIDTH;
  const rampStart = PORTO_SOL_PIER_START_X;
  const rampEnd = rampStart + 3.4;
  const mainEnd = PORTO_SOL_PIER_END_X;
  const tHeadStart = mainEnd - 8.2;
  const tHeadW = 12.2;
  let pierSignMat: THREE.MeshStandardMaterial | null = null;
  const pierLightAnchors: PierLightAnchor[] = [];
  let pierSpillMesh: THREE.InstancedMesh | null = null;
  const pierBatcher = new MaterialGeometryBatcher();
  if (untexturedVertexColorMat) {
    pierBatcher.enableUntexturedVertexColorBatching(untexturedVertexColorMat);
  }
  const m = new THREE.Matrix4();
  const mSub = new THREE.Matrix4();
  const mComb = new THREE.Matrix4();

  const plankMat = tracker.trackMat(
    new THREE.MeshStandardMaterial({
      color: plankTex ? 0xffffff : 0x9b7e5e,
      map: plankTex?.map ?? null,
      bumpMap: plankTex?.bumpMap ?? null,
      bumpScale: 0.045,
      roughness: 0.84,
      metalness: 0.02,
    }),
  );
  const pilingMat = tracker.trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x524234,
      roughness: 0.92,
      metalness: 0.02,
    }),
  );
  const beamMat = tracker.trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x695440,
      roughness: 0.88,
    }),
  );
  const ropeMat = tracker.trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xc2ab82,
      roughness: 0.96,
    }),
  );
  const ironMat = tracker.trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x262c34,
      roughness: 0.45,
      metalness: 0.72,
    }),
  );
  const buoyRedMat = tracker.trackMat(
    new THREE.MeshStandardMaterial({ color: 0xc8372d, roughness: 0.52 }),
  );
  const buoyWhiteMat = tracker.trackMat(
    new THREE.MeshStandardMaterial({ color: 0xf4f0e8, roughness: 0.58 }),
  );

  // Timber approach ramp bridging highway_north_aurora_porto end up to pier deck seamlessly
  const rampLen = rampEnd - rampStart;
  const rampAngle = Math.atan2(deckY - 0.04, rampLen);
  const rampHyp = Math.hypot(rampLen, deckY - 0.04);
  const rampGeo = new THREE.BoxGeometry(rampHyp, 0.16, w + 0.5);
  if (plankTex) {
    scalePlankUvs(rampGeo, rampHyp, w + 0.5);
  }
  composeBoxMatrix(m, rampStart + rampLen * 0.5, (deckY + 0.04) * 0.5 - 0.04, cz, 0, 0, rampAngle);
  pierBatcher.appendGeometry({
    geometry: rampGeo,
    material: plankMat,
    matrix: m,
    cutaway: false,
    castShadow: true,
    receiveShadow: true,
    disposeSource: true,
  });

  // Bolted iron road-to-ramp threshold strip
  const threshGeo = new THREE.BoxGeometry(0.36, 0.045, w + 0.56);
  composeBoxMatrix(m, rampStart + 0.08, 0.055, cz);
  pierBatcher.appendGeometry({
    geometry: threshGeo,
    material: ironMat,
    matrix: m,
    cutaway: false,
    castShadow: false,
    receiveShadow: true,
    disposeSource: true,
  });
  const boltGeo = new THREE.CylinderGeometry(0.032, 0.032, 0.03, 6);
  for (let bz = -w * 0.44; bz <= w * 0.44 + 0.01; bz += 0.92) {
    composeBoxMatrix(m, rampStart + 0.08, 0.085, cz + bz);
    pierBatcher.appendGeometry({
      geometry: boltGeo,
      material: ironMat,
      matrix: m,
      cutaway: false,
      castShadow: false,
      receiveShadow: false,
      disposeSource: false,
    });
  }
  boltGeo.dispose();

  // Main pier walkway deck
  const mainLen = tHeadStart - rampEnd;
  const mainGeo = new THREE.BoxGeometry(mainLen, 0.18, w);
  if (plankTex) {
    scalePlankUvs(mainGeo, mainLen, w);
  }
  composeBoxMatrix(m, rampEnd + mainLen * 0.5, deckY - 0.09, cz);
  pierBatcher.appendGeometry({
    geometry: mainGeo,
    material: plankMat,
    matrix: m,
    cutaway: false,
    castShadow: true,
    receiveShadow: true,
    disposeSource: true,
  });

  // Widened T-head fishing/harbor platform
  const tLen = mainEnd - tHeadStart;
  const tGeo = new THREE.BoxGeometry(tLen, 0.2, tHeadW);
  if (plankTex) {
    scalePlankUvs(tGeo, tLen, tHeadW);
  }
  composeBoxMatrix(m, tHeadStart + tLen * 0.5, deckY - 0.1, cz);
  pierBatcher.appendGeometry({
    geometry: tGeo,
    material: plankMat,
    matrix: m,
    cutaway: false,
    castShadow: true,
    receiveShadow: true,
    disposeSource: true,
  });

  // Side edge stringers & curb rails
  const curbGeo = new THREE.BoxGeometry(mainLen + 0.2, 0.14, 0.22);
  for (const side of [-1, 1] as const) {
    composeBoxMatrix(m, rampEnd + mainLen * 0.5, deckY + 0.05, cz + side * (w * 0.5 - 0.14));
    pierBatcher.appendGeometry({
      geometry: curbGeo,
      material: beamMat,
      matrix: m,
      cutaway: false,
      castShadow: false,
      receiveShadow: true,
      disposeSource: false,
    });
  }
  curbGeo.dispose();

  // Barnacled timber pilings (InstancedMesh)
  const pilingPositions: Array<{ x: number; z: number; h: number }> = [];
  for (let x = rampEnd + 0.6; x <= tHeadStart; x += 4.6) {
    pilingPositions.push({ x, z: cz - w * 0.46, h: 3.05 });
    pilingPositions.push({ x, z: cz + w * 0.46, h: 3.05 });
  }
  for (let x = tHeadStart + 1.0; x <= mainEnd - 0.4; x += 3.4) {
    pilingPositions.push({ x, z: cz - tHeadW * 0.47, h: 3.05 });
    pilingPositions.push({ x, z: cz + tHeadW * 0.47, h: 3.05 });
  }
  // Outer end rail posts on T-head
  pilingPositions.push({ x: mainEnd - 0.4, z: cz - 2.2, h: 3.05 });
  pilingPositions.push({ x: mainEnd - 0.4, z: cz + 2.2, h: 3.05 });

  const pilingGeo = tracker.trackGeo(new THREE.CylinderGeometry(0.18, 0.21, 1.0, 9));
  const pilingInst = tracker.trackInst(
    new THREE.InstancedMesh(pilingGeo, pilingMat, pilingPositions.length),
  );
  pilingInst.castShadow = true;
  pilingInst.receiveShadow = true;
  const dummy = new THREE.Object3D();
  for (let i = 0; i < pilingPositions.length; i += 1) {
    const p = pilingPositions[i]!;
    dummy.position.set(p.x, -1.85 + p.h * 0.5, p.z);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, p.h, 1);
    dummy.updateMatrix();
    pilingInst.setMatrixAt(i, dummy.matrix);
  }
  pilingInst.instanceMatrix.needsUpdate = true;
  pierGroup.add(pilingInst);

  // Timber cross-beams beneath deck
  const crossGeo = tracker.trackGeo(new THREE.BoxGeometry(0.28, 0.26, w + 0.3));
  const crossCount = Math.floor((tHeadStart - rampEnd) / 4.6) + 1;
  const crossInst = tracker.trackInst(new THREE.InstancedMesh(crossGeo, beamMat, crossCount));
  for (let i = 0; i < crossCount; i += 1) {
    dummy.position.set(rampEnd + 0.6 + i * 4.6, deckY - 0.3, cz);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    crossInst.setMatrixAt(i, dummy.matrix);
  }
  crossInst.instanceMatrix.needsUpdate = true;
  pierGroup.add(crossInst);

  // Draped manila rope rails between adjacent side posts
  const ropePts: Array<[THREE.Vector3, THREE.Vector3]> = [];
  for (let x = rampEnd + 0.6; x + 4.6 <= tHeadStart + 0.2; x += 4.6) {
    for (const side of [-1, 1] as const) {
      const z = cz + side * w * 0.46;
      ropePts.push([new THREE.Vector3(x, deckY + 0.66, z), new THREE.Vector3(x + 4.6, deckY + 0.66, z)]);
    }
  }
  for (const [a, b] of ropePts) {
    const mid = a.clone().lerp(b, 0.5);
    mid.y -= 0.16;
    const curve = new THREE.QuadraticBezierCurve3(a, mid, b);
    const rGeo = new THREE.TubeGeometry(curve, 8, 0.032, 6, false);
    pierBatcher.appendGeometry({
      geometry: rGeo,
      material: ropeMat,
      cutaway: false,
      castShadow: false,
      receiveShadow: false,
      disposeSource: true,
    });
  }

  // Pier entrance arch sign ("PIER DE PORTO SOL")
  const archX = rampEnd + 0.4;
  const archPostGeo = new THREE.CylinderGeometry(0.14, 0.17, 3.8, 8);
  for (const side of [-1, 1] as const) {
    composeBoxMatrix(m, archX, deckY + 1.9, cz + side * (w * 0.5 - 0.12));
    pierBatcher.appendGeometry({
      geometry: archPostGeo,
      material: beamMat,
      matrix: m,
      cutaway: false,
      castShadow: true,
      receiveShadow: false,
      disposeSource: false,
    });
  }
  archPostGeo.dispose();
  const headerGeo = tracker.trackGeo(new THREE.BoxGeometry(0.32, 1.0, w + 0.2));
  const headerMat = signTex
    ? tracker.trackMat(
        new THREE.MeshStandardMaterial({
          map: signTex,
          emissive: new THREE.Color(0xffe4b8),
          emissiveMap: signTex,
          emissiveIntensity: 0.08,
          roughness: 0.55,
        }),
      )
    : beamMat;
  if (signTex) {
    pierSignMat = headerMat;
  }
  const headerMesh = new THREE.Mesh(headerGeo, headerMat);
  headerMesh.position.set(archX, deckY + 3.55, cz);
  headerMesh.castShadow = true;
  pierGroup.add(headerMesh);

  // Warm arch beam downlight hoods highlighting the pier sign at night
  const hoodGeo = new THREE.BoxGeometry(0.24, 0.08, 0.34);
  const hoodLensGeo = new THREE.PlaneGeometry(0.18, 0.26);
  for (const side of [-1, 1] as const) {
    const hz = cz + side * (w * 0.28);
    composeBoxMatrix(m, archX - 0.22, deckY + 4.08, hz);
    pierBatcher.appendGeometry({
      geometry: hoodGeo,
      material: ironMat,
      matrix: m,
      cutaway: false,
      castShadow: false,
      receiveShadow: false,
      disposeSource: false,
    });
    composeBoxMatrix(m, archX - 0.22, deckY + 4.038, hz, Math.PI / 2, 0, 0);
    pierBatcher.appendGeometry({
      geometry: hoodLensGeo,
      material: lanternGlassMat,
      matrix: m,
      cutaway: false,
      castShadow: false,
      receiveShadow: false,
      disposeSource: false,
    });
  }
  hoodGeo.dispose();
  hoodLensGeo.dispose();

  // Warm amber nautical harbor lantern posts
  const lanternPostGeo = new THREE.CylinderGeometry(0.06, 0.085, 2.35, 7);
  const lanternCapGeo = new THREE.ConeGeometry(0.24, 0.18, 6);
  const lanternBulbGeo = new THREE.CylinderGeometry(0.12, 0.1, 0.24, 6);
  const lanternXs = [rampEnd + 5.2, rampEnd + 14.4, rampEnd + 23.6, rampEnd + 32.8, mainEnd - 1.2];
  for (let i = 0; i < lanternXs.length; i += 1) {
    const lx = lanternXs[i]!;
    const zOff = i === lanternXs.length - 1 ? tHeadW * 0.47 : w * 0.46;
    for (const side of [-1, 1] as const) {
      const lz = cz + side * zOff;
      composeBoxMatrix(m, lx, deckY + 1.95, lz);
      pierBatcher.appendGeometry({
        geometry: lanternPostGeo,
        material: ironMat,
        matrix: m,
        cutaway: false,
        castShadow: true,
        receiveShadow: false,
        disposeSource: false,
      });
      composeBoxMatrix(m, lx, deckY + 3.22, lz);
      pierBatcher.appendGeometry({
        geometry: lanternBulbGeo,
        material: lanternGlassMat,
        matrix: m,
        cutaway: false,
        castShadow: false,
        receiveShadow: false,
        disposeSource: false,
      });
      composeBoxMatrix(m, lx, deckY + 3.4, lz);
      pierBatcher.appendGeometry({
        geometry: lanternCapGeo,
        material: ironMat,
        matrix: m,
        cutaway: false,
        castShadow: false,
        receiveShadow: false,
        disposeSource: false,
      });
    }
  }
  lanternPostGeo.dispose();
  lanternCapGeo.dispose();
  lanternBulbGeo.dispose();

  // Batched warm spill strip under pier lanterns reusing shared streetLightSpill (0 extra PointLights/shaders!)
  if (pierSpillMat && lanternXs.length > 0) {
    const spillGeo = tracker.trackGeo(new THREE.CircleGeometry(3.8, 20));
    spillGeo.rotateX(-Math.PI / 2);
    const spillInst = tracker.trackInst(
      new THREE.InstancedMesh(spillGeo, pierSpillMat, lanternXs.length),
    );
    const sm = new THREE.Matrix4();
    for (let i = 0; i < lanternXs.length; i += 1) {
      sm.makeTranslation(lanternXs[i]!, deckY + 0.025, cz);
      spillInst.setMatrixAt(i, sm);
    }
    spillInst.instanceMatrix.needsUpdate = true;
    spillInst.visible = false;
    spillInst.receiveShadow = false;
    spillInst.renderOrder = 2;
    spillInst.layers.set(DETAIL_RENDER_LAYER);
    pierGroup.add(spillInst);
    pierSpillMesh = spillInst;
  }

  // Feed pier lamp coordinates into the existing prewarmed streetLightPool (ZERO extra PointLights!)
  for (const px of [rampEnd + 16.0, mainEnd - 6.0]) {
    pierLightAnchors.push({ x: px, y: deckY + 3.1, z: cz });
  }

  // 4 slatted pier benches (batched into pierBatcher)
  const benchSeatGeo = new THREE.BoxGeometry(1.7, 0.08, 0.52);
  const benchBackGeo = new THREE.BoxGeometry(1.7, 0.42, 0.07);
  const benchLegGeo = new THREE.BoxGeometry(0.08, 0.45, 0.48);
  const benchCoords: Array<[number, number, number]> = [
    [rampEnd + 10.0, cz - 2.35, 0],
    [rampEnd + 22.0, cz + 2.35, Math.PI],
    [tHeadStart + 4.1, cz - 4.6, 0],
    [tHeadStart + 4.1, cz + 4.6, Math.PI],
  ];
  for (const [bx, bz, ry] of benchCoords) {
    composeBoxMatrix(m, bx, deckY, bz, 0, ry, 0);
    composeBoxMatrix(mSub, 0, 0.45, 0);
    mComb.multiplyMatrices(m, mSub);
    pierBatcher.appendGeometry({ geometry: benchSeatGeo, material: plankMat, matrix: mComb, cutaway: false, castShadow: false, receiveShadow: true, disposeSource: false });
    composeBoxMatrix(mSub, 0, 0.72, -0.22);
    mComb.multiplyMatrices(m, mSub);
    pierBatcher.appendGeometry({ geometry: benchBackGeo, material: plankMat, matrix: mComb, cutaway: false, castShadow: false, receiveShadow: true, disposeSource: false });
    for (const lx of [-0.68, 0.68] as const) {
      composeBoxMatrix(mSub, lx, 0.22, 0);
      mComb.multiplyMatrices(m, mSub);
      pierBatcher.appendGeometry({ geometry: benchLegGeo, material: ironMat, matrix: mComb, cutaway: false, castShadow: false, receiveShadow: true, disposeSource: false });
    }
  }
  benchSeatGeo.dispose();
  benchBackGeo.dispose();
  benchLegGeo.dispose();

  // Red-and-white lifebuoy rings mounted near pier mid & T-head (batched into pierBatcher)
  const buoyGeo = new THREE.TorusGeometry(0.32, 0.09, 8, 18);
  const stripeGeo = new THREE.TorusGeometry(0.32, 0.094, 8, 5, 0.75);
  for (const [bx, bz, ry] of [
    [rampEnd + 18.8, cz - w * 0.49, 0],
    [mainEnd - 0.6, cz + tHeadW * 0.47 - 0.24, Math.PI * 0.5],
  ] as const) {
    composeBoxMatrix(m, bx, deckY + 0.92, bz, 0, ry, 0);
    pierBatcher.appendGeometry({ geometry: buoyGeo, material: buoyWhiteMat, matrix: m, cutaway: false, castShadow: false, receiveShadow: false, disposeSource: false });
    for (let k = 0; k < 4; k += 1) {
      composeBoxMatrix(mSub, 0, 0, 0, 0, 0, k * Math.PI * 0.5);
      mComb.multiplyMatrices(m, mSub);
      pierBatcher.appendGeometry({ geometry: stripeGeo, material: buoyRedMat, matrix: mComb, cutaway: false, castShadow: false, receiveShadow: false, disposeSource: false });
    }
  }
  buoyGeo.dispose();
  stripeGeo.dispose();

  // Dock cleats & stacked wooden crates near T-head (batched into pierBatcher)
  const cleatGeo = new THREE.BoxGeometry(0.55, 0.14, 0.12);
  for (const [cx, sz] of [
    [600.0, -1],
    [606.5, 1],
    [618.0, -1],
  ] as const) {
    composeBoxMatrix(m, cx, deckY + 0.08, cz + sz * (w * 0.44));
    pierBatcher.appendGeometry({ geometry: cleatGeo, material: ironMat, matrix: m, cutaway: false, castShadow: false, receiveShadow: true, disposeSource: false });
  }
  cleatGeo.dispose();

  const crateGeo = new THREE.BoxGeometry(0.85, 0.68, 0.85);
  composeBoxMatrix(m, mainEnd - 2.6, deckY + 0.34, cz - 4.0, 0, 0.22, 0);
  pierBatcher.appendGeometry({ geometry: crateGeo, material: beamMat, matrix: m, cutaway: false, castShadow: true, receiveShadow: true, disposeSource: false });
  composeBoxMatrix(m, mainEnd - 1.75, deckY + 0.25, cz - 3.6, 0, -0.35, 0, 0.75, 0.75, 0.75);
  pierBatcher.appendGeometry({ geometry: crateGeo, material: plankMat, matrix: m, cutaway: false, castShadow: false, receiveShadow: true, disposeSource: false });
  crateGeo.dispose();

  for (const fl of pierBatcher.flush()) {
    tracker.trackGeo(fl.mesh.geometry);
    pierGroup.add(fl.mesh);
  }

  parent.add(pierGroup);
  return { pierSignMat, pierLightAnchors, pierSpillMesh };
}

export function buildFishingBoat(
  parent: THREE.Group,
  tracker: CoastalPropTracker,
  lanternGlassMat: THREE.MeshStandardMaterial,
  x: number,
  z: number,
  yaw: number,
  phaseOffset: number,
): MooredBoatRig {
  const boat = new THREE.Group();
  boat.position.set(x, PORTO_SOL_WATER_Y + 0.14, z);
  boat.rotation.y = yaw;

  const hullWhite = tracker.trackMat(
    new THREE.MeshStandardMaterial({ color: 0xeee9dd, roughness: 0.56 }),
  );
  const navyTrim = tracker.trackMat(
    new THREE.MeshStandardMaterial({ color: 0x1e4066, roughness: 0.52 }),
  );
  const woodMat = tracker.trackMat(
    new THREE.MeshStandardMaterial({ color: 0x8b6240, roughness: 0.78 }),
  );
  const cabinLightMat = tracker.trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x7ea0ba,
      emissive: 0xffc670,
      emissiveIntensity: 0.06,
      roughness: 0.2,
      metalness: 0.35,
    }),
  );

  // Flared boat hull prism
  const hullShape = new THREE.Shape();
  hullShape.moveTo(0, 3.6);
  hullShape.quadraticCurveTo(1.45, 2.0, 1.32, -2.5);
  hullShape.lineTo(1.05, -3.2);
  hullShape.lineTo(-1.05, -3.2);
  hullShape.lineTo(-1.32, -2.5);
  hullShape.quadraticCurveTo(-1.45, 2.0, 0, 3.6);

  const hullGeo = tracker.trackGeo(
    new THREE.ExtrudeGeometry(hullShape, {
      depth: 0.96,
      bevelEnabled: true,
      bevelThickness: 0.12,
      bevelSize: 0.08,
      bevelSegments: 2,
    }),
  );
  hullGeo.rotateX(Math.PI / 2);
  hullGeo.translate(0, 0.52, 0);
  const hull = new THREE.Mesh(hullGeo, hullWhite);
  hull.castShadow = true;
  hull.receiveShadow = true;
  boat.add(hull);

  // Navy waterline gunwale stripe
  const stripeGeo = tracker.trackGeo(
    new THREE.ExtrudeGeometry(hullShape, { depth: 0.2, bevelEnabled: false }),
  );
  stripeGeo.rotateX(Math.PI / 2);
  stripeGeo.scale(1.025, 1, 1.015);
  stripeGeo.translate(0, 0.38, 0);
  boat.add(new THREE.Mesh(stripeGeo, navyTrim));

  // Wheelhouse cabin + roof overhang + glowing windows
  const cabin = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(1.55, 1.48, 2.0)), hullWhite);
  cabin.position.set(0, 1.24, -0.35);
  cabin.castShadow = true;
  boat.add(cabin);

  const roof = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(1.75, 0.12, 2.25)), navyTrim);
  roof.position.set(0, 2.0, -0.32);
  boat.add(roof);

  const win = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(1.6, 0.44, 1.3)), cabinLightMat);
  win.position.set(0, 1.48, -0.05);
  boat.add(win);

  // Wooden aft mast & cross-boom
  const mast = new THREE.Mesh(tracker.trackGeo(new THREE.CylinderGeometry(0.05, 0.075, 3.8, 7)), woodMat);
  mast.position.set(0, 2.45, -1.55);
  boat.add(mast);
  const lamp = new THREE.Mesh(tracker.trackGeo(new THREE.SphereGeometry(0.11, 8, 8)), lanternGlassMat);
  lamp.position.set(0, 4.35, -1.55);
  boat.add(lamp);

  parent.add(boat);
  return { group: boat, baseY: boat.position.y, baseYaw: yaw, phaseOffset, cabinLightMat };
}

export function buildSailboat(
  parent: THREE.Group,
  tracker: CoastalPropTracker,
  x: number,
  z: number,
  yaw: number,
  phaseOffset: number,
): MooredBoatRig {
  const boat = new THREE.Group();
  boat.position.set(x, PORTO_SOL_WATER_Y + 0.1, z);
  boat.rotation.y = yaw;

  const hullTeal = tracker.trackMat(
    new THREE.MeshStandardMaterial({ color: 0x266575, roughness: 0.48 }),
  );
  const deckCream = tracker.trackMat(
    new THREE.MeshStandardMaterial({ color: 0xf2ece0, roughness: 0.62 }),
  );
  const aluMat = tracker.trackMat(
    new THREE.MeshStandardMaterial({ color: 0xc8d2da, roughness: 0.32, metalness: 0.78 }),
  );
  const sailMat = tracker.trackMat(
    new THREE.MeshStandardMaterial({ color: 0xf7f1e3, roughness: 0.85, side: THREE.DoubleSide }),
  );

  const shape = new THREE.Shape();
  shape.moveTo(0, 3.4);
  shape.quadraticCurveTo(1.22, 1.2, 1.0, -2.5);
  shape.lineTo(0.68, -3.0);
  shape.lineTo(-0.68, -3.0);
  shape.lineTo(-1.0, -2.5);
  shape.quadraticCurveTo(-1.22, 1.2, 0, 3.4);

  const hullGeo = tracker.trackGeo(
    new THREE.ExtrudeGeometry(shape, { depth: 0.76, bevelEnabled: true, bevelThickness: 0.1, bevelSize: 0.06, bevelSegments: 2 }),
  );
  hullGeo.rotateX(Math.PI / 2);
  hullGeo.translate(0, 0.42, 0);
  const hull = new THREE.Mesh(hullGeo, hullTeal);
  hull.castShadow = true;
  boat.add(hull);

  const deck = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(1.38, 0.46, 2.2)), deckCream);
  deck.position.set(0, 0.64, 0.2);
  boat.add(deck);

  // Tall sailboat mast, boom & furled cream mainsail
  const mast = new THREE.Mesh(tracker.trackGeo(new THREE.CylinderGeometry(0.045, 0.065, 6.8, 7)), aluMat);
  mast.position.set(0, 3.75, 0.3);
  mast.castShadow = true;
  boat.add(mast);

  const boom = new THREE.Mesh(tracker.trackGeo(new THREE.CylinderGeometry(0.038, 0.042, 3.1, 6)), aluMat);
  boom.rotation.x = Math.PI * 0.5;
  boom.position.set(0, 1.55, -1.25);
  boat.add(boom);

  const sail = new THREE.Mesh(tracker.trackGeo(new THREE.CylinderGeometry(0.11, 0.16, 2.95, 7)), sailMat);
  sail.rotation.x = Math.PI * 0.5;
  sail.position.set(0, 1.68, -1.25);
  boat.add(sail);

  // Little pennant flag
  const flag = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(0.02, 0.22, 0.55)),
    tracker.trackMat(new THREE.MeshStandardMaterial({ color: 0xd96142, roughness: 0.7 })),
  );
  flag.position.set(0, 7.05, -0.25);
  boat.add(flag);

  parent.add(boat);
  return { group: boat, baseY: boat.position.y, baseYaw: yaw, phaseOffset };
}

export function buildLighthouse(
  parent: THREE.Group,
  tracker: CoastalPropTracker,
  lighthouseCoreMat: THREE.MeshStandardMaterial,
  lighthouseWindowMat: THREE.MeshStandardMaterial,
  beamMaterial: THREE.ShaderMaterial,
  stripeTex: THREE.CanvasTexture | null,
  untexturedVertexColorMat?: THREE.MeshStandardMaterial | null,
): THREE.Group {
  const lh = new THREE.Group();
  lh.name = 'PortoSolLighthouse';
  lh.position.set(LIGHTHOUSE_POS_X, 0, LIGHTHOUSE_POS_Z);
  const lhBatcher = new MaterialGeometryBatcher();
  if (untexturedVertexColorMat) {
    lhBatcher.enableUntexturedVertexColorBatching(untexturedVertexColorMat);
  }
  const lm = new THREE.Matrix4();

  const rockMat = tracker.trackMat(
    new THREE.MeshStandardMaterial({ color: 0x62666b, roughness: 0.94 }),
  );
  const stoneMat = tracker.trackMat(
    new THREE.MeshStandardMaterial({ color: 0xbcb5a8, roughness: 0.88 }),
  );
  const towerMat = tracker.trackMat(
    new THREE.MeshStandardMaterial({
      color: stripeTex ? 0xffffff : 0xb2322b,
      map: stripeTex,
      roughness: 0.76,
    }),
  );
  const ironMat = tracker.trackMat(
    new THREE.MeshStandardMaterial({ color: 0x222932, roughness: 0.45, metalness: 0.72 }),
  );
  const copperMat = tracker.trackMat(
    new THREE.MeshStandardMaterial({ color: 0x3b6e65, roughness: 0.55, metalness: 0.42 }),
  );

  // Sculpted watertight rocky headland promontory mound rising from sea floor (-1.8m) to +4.2m
  // Displace purely by spatial coordinates so non-indexed Dodecahedron shared corners never rip apart!
  const moundGeo = tracker.trackGeo(new THREE.DodecahedronGeometry(12.5, 1));
  moundGeo.scale(1.25, 0.48, 1.38);
  const mPos = moundGeo.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < mPos.count; i += 1) {
    const vx = mPos.getX(i);
    const vy = mPos.getY(i);
    const vz = mPos.getZ(i);
    const n =
      0.96 +
      Math.sin(vx * 0.31 + vz * 0.27) * 0.065 +
      Math.cos(vy * 0.55 - vx * 0.22 + vz * 0.19) * 0.045;
    mPos.setXYZ(i, vx * n, Math.min(4.2, vy * (vy > 0 ? 0.92 : 1.0) * (0.97 + n * 0.04)), vz * n);
  }
  moundGeo.computeVertexNormals();
  const mound = new THREE.Mesh(moundGeo, rockMat);
  mound.name = 'PortoSolHeadlandMound';
  mound.position.set(-2.0, 0.35, 0);
  mound.receiveShadow = true;
  mound.castShadow = true;
  lh.add(mound);

  // Concrete masonry plinth foundation (batched into lhBatcher)
  const baseY = 4.0;
  composeBoxMatrix(lm, 0, baseY, 0);
  lhBatcher.appendGeometry({
    geometry: new THREE.CylinderGeometry(4.2, 4.7, 1.8, 16),
    material: stoneMat,
    matrix: lm,
    cutaway: false,
    castShadow: true,
    receiveShadow: true,
    disposeSource: true,
  });

  // Tapered red-and-white striped tower
  const towerH = 14.5;
  const tower = new THREE.Mesh(
    tracker.trackGeo(new THREE.CylinderGeometry(2.15, 3.35, towerH, 18)),
    towerMat,
  );
  tower.position.y = baseY + 0.9 + towerH * 0.5;
  tower.castShadow = true;
  tower.receiveShadow = true;
  lh.add(tower);

  // Small glowing porthole windows on tower (batched by dynamic lighthouseWindowMat)
  const portGeo = new THREE.BoxGeometry(0.45, 0.72, 0.25);
  for (const [py, ang] of [
    [baseY + 4.5, 1.2],
    [baseY + 8.5, -0.5],
    [baseY + 12.0, 2.2],
  ] as const) {
    const r = 3.05 - ((py - baseY) / towerH) * 0.95;
    composeBoxMatrix(lm, Math.cos(ang) * r, py, Math.sin(ang) * r, 0, -ang + Math.PI * 0.5, 0);
    lhBatcher.appendGeometry({
      geometry: portGeo,
      material: lighthouseWindowMat,
      matrix: lm,
      cutaway: false,
      castShadow: false,
      receiveShadow: false,
      disposeSource: false,
    });
  }
  portGeo.dispose();

  // Cantilevered gallery deck + perimeter railing
  const topY = baseY + 0.9 + towerH;
  composeBoxMatrix(lm, 0, topY + 0.25, 0);
  lhBatcher.appendGeometry({
    geometry: new THREE.CylinderGeometry(2.85, 2.35, 0.55, 16),
    material: stoneMat,
    matrix: lm,
    cutaway: false,
    castShadow: false,
    receiveShadow: false,
    disposeSource: true,
  });
  composeBoxMatrix(lm, 0, topY + 1.1, 0, Math.PI * 0.5, 0, 0);
  lhBatcher.appendGeometry({
    geometry: new THREE.TorusGeometry(2.72, 0.06, 6, 20),
    material: ironMat,
    matrix: lm,
    cutaway: false,
    castShadow: false,
    receiveShadow: false,
    disposeSource: true,
  });

  // Glazed lantern room + warm Fresnel optic core + copper cupola dome
  const glassMat = tracker.trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xdbeeff,
      transparent: true,
      opacity: 0.42,
      roughness: 0.12,
      metalness: 0.3,
    }),
  );
  const room = new THREE.Mesh(tracker.trackGeo(new THREE.CylinderGeometry(1.75, 1.75, 2.35, 14)), glassMat);
  room.position.y = topY + 1.65;
  lh.add(room);

  const core = new THREE.Mesh(tracker.trackGeo(new THREE.SphereGeometry(0.68, 12, 10)), lighthouseCoreMat);
  core.position.y = topY + 1.72;
  lh.add(core);

  composeBoxMatrix(lm, 0, topY + 2.8, 0);
  lhBatcher.appendGeometry({
    geometry: new THREE.SphereGeometry(1.9, 14, 8, 0, Math.PI * 2, 0, Math.PI * 0.52),
    material: copperMat,
    matrix: lm,
    cutaway: false,
    castShadow: false,
    receiveShadow: false,
    disposeSource: true,
  });
  composeBoxMatrix(lm, 0, topY + 5.1, 0);
  lhBatcher.appendGeometry({
    geometry: new THREE.CylinderGeometry(0.05, 0.14, 1.8, 6),
    material: ironMat,
    matrix: lm,
    cutaway: false,
    castShadow: false,
    receiveShadow: false,
    disposeSource: true,
  });

  for (const fl of lhBatcher.flush()) {
    tracker.trackGeo(fl.mesh.geometry);
    lh.add(fl.mesh);
  }

  // Twin rotating translucent amber light cones (hidden at clear noon, glowing softly at night/storm)
  const beamPivot = new THREE.Group();
  beamPivot.position.y = topY + 1.72;
  const beamLen = 58.0;
  const beamGeo = tracker.trackGeo(new THREE.ConeGeometry(8.5, beamLen, 16, 1, true));
  for (const dir of [-1, 1] as const) {
    const cone = new THREE.Mesh(beamGeo, beamMaterial);
    cone.rotation.z = dir * Math.PI * 0.5;
    cone.position.x = dir * (beamLen * 0.5 + 0.6);
    cone.renderOrder = 6;
    beamPivot.add(cone);
  }
  lh.add(beamPivot);

  parent.add(lh);
  return beamPivot;
}

export function buildHeadlandBouldersAndProps(
  parent: THREE.Group,
  tracker: CoastalPropTracker,
  untexturedVertexColorMat?: THREE.MeshStandardMaterial | null,
): void {
  const rng = createLcgRng(6029);
  const dummy = new THREE.Object3D();

  // 1. Watertight coastal granite boulders framing north/south headlands & estuary delta (InstancedMesh)
  // Pure spatial displacement keeps every non-indexed Icosahedron corner stitched (zero wireframe cracking!)
  const boulderMat = tracker.trackMat(
    new THREE.MeshStandardMaterial({ color: 0x6f7372, roughness: 0.93 }),
  );
  const boulderGeo = tracker.trackGeo(new THREE.IcosahedronGeometry(1.0, 1));
  const bPos = boulderGeo.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < bPos.count; i += 1) {
    const vx = bPos.getX(i);
    const vy = bPos.getY(i);
    const vz = bPos.getZ(i);
    const j =
      0.92 +
      Math.sin(vx * 3.1 + vy * 2.4 + vz * 2.7) * 0.11 +
      Math.cos(vx * 4.7 - vz * 3.9) * 0.06;
    const jy = 0.78 + Math.sin(vx * 2.1 - vz * 2.9 + vy * 3.3) * 0.08;
    bPos.setXYZ(i, vx * j, vy * jy, vz * j);
  }
  boulderGeo.computeVertexNormals();

  const boulderTransforms: Array<{ x: number; y: number; z: number; sx: number; sy: number; sz: number; ry: number }> = [];
  // Northern headland cluster near lighthouse
  for (let i = 0; i < 24; i += 1) {
    const z = -98 + rng() * 98;
    const x = coastLineX(z) - 2 + rng() * 34;
    const sc = 1.4 + rng() * 3.8;
    boulderTransforms.push({ x, y: -0.35 + rng() * 1.1, z, sx: sc * 1.15, sy: sc * 0.65, sz: sc, ry: rng() * Math.PI * 2 });
  }
  // Southern headland cluster
  for (let i = 0; i < 22; i += 1) {
    const z = 320 + rng() * 88;
    const x = coastLineX(z) - 1 + rng() * 32;
    const sc = 1.6 + rng() * 4.2;
    boulderTransforms.push({ x, y: -0.35 + rng() * 1.2, z, sx: sc * 1.1, sy: sc * 0.7, sz: sc * 1.15, ry: rng() * Math.PI * 2 });
  }
  // Scattered shoreline cobbles along estuary spits
  for (let i = 0; i < 8; i += 1) {
    const z = RIO_SERRA_MOUTH_Z + (i % 2 === 0 ? -1 : 1) * (10 + rng() * 16);
    const x = coastLineX(z) - 1.5 + rng() * 6;
    const sc = 0.75 + rng() * 1.25;
    boulderTransforms.push({ x, y: -0.1, z, sx: sc, sy: sc * 0.6, sz: sc, ry: rng() * Math.PI });
  }
  // Stratified bay-flanking cliff rock outcrops folded into the same InstancedMesh (+0 extra draw calls!)
  for (let i = 0; i < 12; i += 1) {
    const z = -96 + i * 7.8;
    const x = coastLineX(z) + 18 + rng() * 24;
    const sc = 4.6 + rng() * 3.8;
    boulderTransforms.push({ x, y: 0.4 + rng() * 2.2, z, sx: sc * 1.45, sy: sc * 0.72, sz: sc * 1.1, ry: rng() * Math.PI * 2 });
  }
  for (let i = 0; i < 12; i += 1) {
    const z = 326 + i * 7.2;
    const x = coastLineX(z) + 16 + rng() * 26;
    const sc = 4.8 + rng() * 4.1;
    boulderTransforms.push({ x, y: 0.45 + rng() * 2.4, z, sx: sc * 1.4, sy: sc * 0.76, sz: sc * 1.15, ry: rng() * Math.PI * 2 });
  }
  // Low shoreline cobbles/pebble clusters along Porto Sol's left beach bays (+0 extra draw calls!)
  for (let i = 0; i < 10; i += 1) {
    const z = 36 + (i / 9) * 30 + (rng() - 0.5) * 1.8;
    const x = coastLineX(z) - 0.8 - rng() * 2.8;
    const sc = 0.25 + rng() * 0.4;
    boulderTransforms.push({ x, y: 0.02 + rng() * 0.06, z, sx: sc * 1.25, sy: sc * 0.55, sz: sc, ry: rng() * Math.PI * 2 });
  }
  for (let i = 0; i < 10; i += 1) {
    const z = 82 + (i / 9) * 32 + (rng() - 0.5) * 1.8;
    const x = coastLineX(z) - 0.8 - rng() * 2.8;
    const sc = 0.25 + rng() * 0.4;
    boulderTransforms.push({ x, y: 0.02 + rng() * 0.06, z, sx: sc * 1.25, sy: sc * 0.55, sz: sc, ry: rng() * Math.PI * 2 });
  }

  const boulderInst = tracker.trackInst(
    new THREE.InstancedMesh(boulderGeo, boulderMat, boulderTransforms.length),
  );
  boulderInst.name = 'PortoSolCoastalBoulders';
  boulderInst.castShadow = true;
  boulderInst.receiveShadow = true;
  for (let i = 0; i < boulderTransforms.length; i += 1) {
    const b = boulderTransforms[i]!;
    dummy.position.set(b.x, b.y, b.z);
    dummy.rotation.set(0, b.ry, 0);
    dummy.scale.set(b.sx, b.sy, b.sz);
    dummy.updateMatrix();
    boulderInst.setMatrixAt(i, dummy.matrix);
  }
  boulderInst.instanceMatrix.needsUpdate = true;
  parent.add(boulderInst);

  // 2. Bleached driftwood logs along high-tide berm
  const driftwoodMat = tracker.trackMat(
    new THREE.MeshStandardMaterial({ color: 0x9b8c79, roughness: 0.94 }),
  );
  const driftGeo = tracker.trackGeo(new THREE.CylinderGeometry(0.11, 0.16, 2.5, 6));
  driftGeo.rotateZ(Math.PI * 0.5);
  const driftZs = [16, 44, 54, 62, 86, 96, 152, 208, 258];
  const driftInst = tracker.trackInst(new THREE.InstancedMesh(driftGeo, driftwoodMat, driftZs.length));
  for (let i = 0; i < driftZs.length; i += 1) {
    const z = driftZs[i]!;
    dummy.position.set(coastLineX(z) - 3.6 + rng() * 1.6, 0.14, z);
    dummy.rotation.set(0.03, rng() * Math.PI, 0.04);
    const sc = 0.8 + rng() * 0.6;
    dummy.scale.set(sc, sc, sc);
    dummy.updateMatrix();
    driftInst.setMatrixAt(i, dummy.matrix);
  }
  driftInst.instanceMatrix.needsUpdate = true;
  parent.add(driftInst);

  // 3. Natural splayed multi-blade coastal dune grass clumps along upper dry berm
  const grassMat = tracker.trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      vertexColors: true,
      roughness: 0.92,
      metalness: 0.0,
      side: THREE.DoubleSide,
    }),
  );
  const bladeCount = 9;
  const segs = 3;
  const verts: number[] = [];
  const colors: number[] = [];
  const rootColor = new THREE.Color(0x4b6836);
  const tipColor = new THREE.Color(0x9fb86b);
  const tmpC = new THREE.Color();
  for (let b = 0; b < bladeCount; b += 1) {
    const az = (b * Math.PI * 2) / bladeCount + (b % 2) * 0.25;
    const cosA = Math.cos(az);
    const sinA = Math.sin(az);
    const perpX = -sinA;
    const perpZ = cosA;
    const h = 0.42 + (b % 3) * 0.14;
    const lean = 0.26 + ((b * 5) % 4) * 0.09;
    const baseOff = 0.04 + (b % 2) * 0.035;
    const baseW = 0.055;
    for (let s = 0; s < segs; s += 1) {
      const t0 = s / segs;
      const t1 = (s + 1) / segs;
      const r0 = baseOff + t0 * t0 * lean;
      const r1 = baseOff + t1 * t1 * lean;
      const y0 = t0 * h * (1 - 0.16 * t0);
      const y1 = t1 * h * (1 - 0.16 * t1);
      const w0 = baseW * (1 - t0 * 0.85);
      const w1 = baseW * (1 - t1 * 0.98);
      const l0x = cosA * r0 + perpX * w0;
      const l0z = sinA * r0 + perpZ * w0;
      const rr0x = cosA * r0 - perpX * w0;
      const rr0z = sinA * r0 - perpZ * w0;
      const l1x = cosA * r1 + perpX * w1;
      const l1z = sinA * r1 + perpZ * w1;
      const rr1x = cosA * r1 - perpX * w1;
      const rr1z = sinA * r1 - perpZ * w1;
      verts.push(
        l0x, y0, l0z,
        rr0x, y0, rr0z,
        l1x, y1, l1z,
        rr0x, y0, rr0z,
        rr1x, y1, rr1z,
        l1x, y1, l1z,
      );
      const c0 = tmpC.copy(rootColor).lerp(tipColor, t0);
      const rC0 = c0.r;
      const gC0 = c0.g;
      const bC0 = c0.b;
      const c1 = tmpC.copy(rootColor).lerp(tipColor, t1);
      const rC1 = c1.r;
      const gC1 = c1.g;
      const bC1 = c1.b;
      colors.push(
        rC0, gC0, bC0,
        rC0, gC0, bC0,
        rC1, gC1, bC1,
        rC0, gC0, bC0,
        rC1, gC1, bC1,
        rC1, gC1, bC1,
      );
    }
  }
  const tuftGeo = tracker.trackGeo(new THREE.BufferGeometry());
  tuftGeo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  tuftGeo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  tuftGeo.computeVertexNormals();
  const tuftZs: number[] = [];
  for (let z = -30; z <= 330; z += 5.0) {
    if (Math.abs(z - PORTO_SOL_PIER_CENTER_Z) < 9) continue;
    if (Math.abs(z - RIO_SERRA_MOUTH_Z) < 14) continue;
    tuftZs.push(z + rng() * 3.5);
  }
  const tuftInst = tracker.trackInst(new THREE.InstancedMesh(tuftGeo, grassMat, tuftZs.length));
  for (let i = 0; i < tuftZs.length; i += 1) {
    const z = tuftZs[i]!;
    dummy.position.set(coastLineX(z) - 7.6 + rng() * 1.6, 0.08, z);
    dummy.rotation.set(0, rng() * Math.PI * 2, 0);
    const sc = 0.85 + rng() * 0.65;
    dummy.scale.set(sc, sc * (0.85 + rng() * 0.45), sc);
    dummy.updateMatrix();
    tuftInst.setMatrixAt(i, dummy.matrix);
  }
  tuftInst.instanceMatrix.needsUpdate = true;
  parent.add(tuftInst);

  // 4. 4 Tasteful colorful beach umbrellas & lounge chairs on wide sand pockets
  const poleMat = tracker.trackMat(
    new THREE.MeshStandardMaterial({ color: 0xe3d8c4, roughness: 0.72 }),
  );
  const chairWoodMat = tracker.trackMat(
    new THREE.MeshStandardMaterial({ color: 0xb79066, roughness: 0.8 }),
  );
  const umbrellaConfigs: ReadonlyArray<{ z: number; hexA: string; hexB: string; cushionHex: number }> = [
    { z: 32, hexA: '#c95342', hexB: '#f4efe6', cushionHex: 0xdf9f88 },
    { z: 49, hexA: '#2c6f8c', hexB: '#f4efe6', cushionHex: 0x89b7cb },
    { z: 102, hexA: '#d49a45', hexB: '#f7f2e8', cushionHex: 0xe8c88c },
    { z: 124, hexA: '#3f7e6c', hexB: '#f4efe6', cushionHex: 0x91bfb0 },
  ];
  const poleGeo = new THREE.CylinderGeometry(0.036, 0.04, 2.15, 7);
  const canopyGeo = tracker.trackGeo(new THREE.ConeGeometry(1.55, 0.48, 8, 1, true));
  const chairFrameGeo = new THREE.BoxGeometry(1.65, 0.08, 0.68);
  const chairBackGeo = new THREE.BoxGeometry(0.62, 0.08, 0.64);
  const chairLegGeo = new THREE.BoxGeometry(0.08, 0.28, 0.62);
  const cushionGeo = new THREE.BoxGeometry(1.52, 0.05, 0.6);

  const propsBatcher = new MaterialGeometryBatcher();
  if (untexturedVertexColorMat) {
    propsBatcher.enableUntexturedVertexColorBatching(untexturedVertexColorMat);
  }
  const mSet = new THREE.Matrix4();
  const mCh = new THREE.Matrix4();
  const mSub = new THREE.Matrix4();
  const mComb = new THREE.Matrix4();

  for (let i = 0; i < umbrellaConfigs.length; i += 1) {
    const cfg = umbrellaConfigs[i]!;
    const ux = coastLineX(cfg.z) - 4.4;
    composeBoxMatrix(mSet, ux, 0.11, cfg.z);

    const uTex = makeUmbrellaStripeTexture(cfg.hexA, cfg.hexB);
    if (uTex) tracker.trackTex(uTex);
    const canopyMat = tracker.trackMat(
      new THREE.MeshStandardMaterial({
        color: uTex ? 0xffffff : cfg.cushionHex,
        map: uTex,
        roughness: 0.78,
        side: THREE.DoubleSide,
        shadowSide: THREE.FrontSide,
      }),
    );

    composeBoxMatrix(mSub, 0, 1.0, 0, 0, 0, 0.08);
    mComb.multiplyMatrices(mSet, mSub);
    propsBatcher.appendGeometry({ geometry: poleGeo, material: poleMat, matrix: mComb, cutaway: false, castShadow: true, receiveShadow: false, disposeSource: false });

    const canopy = new THREE.Mesh(canopyGeo, canopyMat);
    canopy.position.set(ux - 0.08, 0.11 + 2.02, cfg.z);
    canopy.rotation.z = 0.08;
    canopy.castShadow = true;
    parent.add(canopy);

    const cushMat = tracker.trackMat(
      new THREE.MeshStandardMaterial({ color: cfg.cushionHex, roughness: 0.85 }),
    );
    for (const dz of [-0.95, 0.95] as const) {
      composeBoxMatrix(mSub, 0.35, 0.24, dz, 0, dz > 0 ? -0.18 : 0.14, 0);
      mCh.multiplyMatrices(mSet, mSub);

      propsBatcher.appendGeometry({ geometry: chairFrameGeo, material: chairWoodMat, matrix: mCh, cutaway: false, castShadow: false, receiveShadow: true, disposeSource: false });
      composeBoxMatrix(mSub, 0, 0.06, 0);
      mComb.multiplyMatrices(mCh, mSub);
      propsBatcher.appendGeometry({ geometry: cushionGeo, material: cushMat, matrix: mComb, cutaway: false, castShadow: false, receiveShadow: true, disposeSource: false });
      composeBoxMatrix(mSub, -0.78, 0.24, 0, 0, 0, -0.68);
      mComb.multiplyMatrices(mCh, mSub);
      propsBatcher.appendGeometry({ geometry: chairBackGeo, material: cushMat, matrix: mComb, cutaway: false, castShadow: false, receiveShadow: true, disposeSource: false });
      for (const lx of [-0.55, 0.55] as const) {
        composeBoxMatrix(mSub, lx, -0.12, 0);
        mComb.multiplyMatrices(mCh, mSub);
        propsBatcher.appendGeometry({ geometry: chairLegGeo, material: chairWoodMat, matrix: mComb, cutaway: false, castShadow: false, receiveShadow: true, disposeSource: false });
      }
    }
  }
  poleGeo.dispose();
  chairFrameGeo.dispose();
  chairBackGeo.dispose();
  chairLegGeo.dispose();
  cushionGeo.dispose();

  for (const fl of propsBatcher.flush()) {
    tracker.trackGeo(fl.mesh.geometry);
    parent.add(fl.mesh);
  }
}
