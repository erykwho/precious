import * as THREE from 'three';
import type { VehicleSpec } from './vehicleSpecs3d';

export interface VehicleLod1Geos {
  bodyPaint: THREE.BufferGeometry;
  glass: THREE.BufferGeometry;
  dark: THREE.BufferGeometry;
  chrome: THREE.BufferGeometry;
  lights: THREE.BufferGeometry;
  turnSignalLeft?: THREE.BufferGeometry;
  turnSignalRight?: THREE.BufferGeometry;
  cargo?: THREE.BufferGeometry;
}

export interface WheelPositionSpec {
  x: number;
  y: number;
  z: number;
  isFront: boolean;
  isLeft: boolean;
}

/**
 * Remaps +X, -X, +Y (roof), and -Y (bottom) faces (vertices 0..15) of a Three.js BoxGeometry
 * into the spotless white ribbed band v in [0.08, 0.48] (flipY=true puts the navy/yellow
 * stripe at [0.535, 0.64] and grime at [0.74, 1.0]), keeping side faces +Z/-Z (16..23) intact.
 */
export function remapTruckCargoRoofUvs(geo: THREE.BufferGeometry): void {
  const uv = geo.getAttribute('uv');
  if (!uv || uv.count < 16) return;
  for (let vi = 0; vi < 16; vi += 1) {
    uv.setY(vi, 0.08 + uv.getY(vi) * 0.4);
  }
  uv.needsUpdate = true;
}

function makeBoxAt(
  w: number,
  h: number,
  d: number,
  tx: number,
  ty: number,
  tz: number,
  rotZ = 0,
): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(w, h, d);
  if (rotZ !== 0) g.rotateZ(rotZ);
  g.translate(tx, ty, tz);
  return g;
}

function makeExtrudedLow(pts: THREE.Vector2[], depth: number): THREE.BufferGeometry {
  const sh = new THREE.Shape(pts);
  const g = new THREE.ExtrudeGeometry(sh, { depth, bevelEnabled: false, curveSegments: 1 });
  g.translate(0, 0, -depth * 0.5);
  return g;
}

function mergeColoredLights(
  parts: Array<{ geo: THREE.BufferGeometry; hex: number }>,
): THREE.BufferGeometry {
  const colored: THREE.BufferGeometry[] = [];
  const tmpColor = new THREE.Color();
  for (const p of parts) {
    const g = p.geo.index ? p.geo.toNonIndexed() : p.geo.clone();
    if (!g.getAttribute('normal')) g.computeVertexNormals();
    const cnt = g.getAttribute('position').count;
    if (!g.getAttribute('uv')) {
      g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(cnt * 2), 2));
    }
    tmpColor.setHex(p.hex);
    const colors = new Float32Array(cnt * 3);
    for (let i = 0; i < cnt; i += 1) {
      colors[i * 3] = tmpColor.r;
      colors[i * 3 + 1] = tmpColor.g;
      colors[i * 3 + 2] = tmpColor.b;
    }
    for (const key of Object.keys(g.attributes)) {
      if (key !== 'position' && key !== 'normal' && key !== 'uv') {
        g.deleteAttribute(key);
      }
    }
    g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    colored.push(g);
  }
  let totalVerts = 0;
  for (const g of colored) totalVerts += g.getAttribute('position').count;
  const pos = new Float32Array(totalVerts * 3);
  const nrm = new Float32Array(totalVerts * 3);
  const uv = new Float32Array(totalVerts * 2);
  const col = new Float32Array(totalVerts * 3);
  let offset = 0;
  for (const g of colored) {
    const pAttr = g.getAttribute('position') as THREE.BufferAttribute;
    const nAttr = g.getAttribute('normal') as THREE.BufferAttribute;
    const uAttr = g.getAttribute('uv') as THREE.BufferAttribute;
    const cAttr = g.getAttribute('color') as THREE.BufferAttribute;
    pos.set(pAttr.array as Float32Array, offset * 3);
    nrm.set(nAttr.array as Float32Array, offset * 3);
    uv.set(uAttr.array as Float32Array, offset * 2);
    col.set(cAttr.array as Float32Array, offset * 3);
    offset += pAttr.count;
    g.dispose();
  }
  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  merged.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
  merged.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  merged.setAttribute('color', new THREE.BufferAttribute(col, 3));
  merged.computeBoundingSphere();
  return merged;
}

/**
 * Builds genuine low-poly LOD1 vehicle proxy (~650-900 tris vs ~8,400 LOD0 tris, 5-6 draw calls)
 * using a clean 3-slice greenhouse stack (sill -> exposed opaque glass band -> roof cap)
 * so windshields, rear windows, and side panes stay crisp on all 10 vehicle models.
 * Delivery trucks split cab from chassis frame and match LOD0 corrugated cargo box bounds.
 */
export function buildVehicleLod1Proxy(
  spec: VehicleSpec,
  wheelPositions: ReadonlyArray<WheelPositionSpec>,
  mergeNormalized: (inputs: THREE.BufferGeometry[], disposeInputs?: boolean) => THREE.BufferGeometry,
): VehicleLod1Geos {
  const halfL = spec.len * 0.5;
  const halfW = spec.width * 0.5;
  const isTruck = spec.bodyStyle === 'truck';
  const isVan = spec.bodyStyle === 'van';
  const isPickup = spec.bodyStyle === 'pickup';
  const isPassenger = !isTruck && !isVan && !isPickup;

  const fBumpY = spec.rideHeight + 0.14;
  const rBumpY = isTruck ? 0.56 : spec.rideHeight + 0.15;
  const mirrorX = spec.windshieldBotX - (isTruck ? 0.14 : 0.24);
  const mirrorY = isTruck ? spec.beltY + 0.04 : spec.beltY - 0.035;
  const mirrorZ = halfW - 0.02;

  // Lower body shell: cab-over trucks terminate at x = 1.12 before the cargo box & ladder frame
  const cabBackX = 1.12;
  const lowerPts: THREE.Vector2[] = isTruck
    ? [
        new THREE.Vector2(cabBackX, spec.rideHeight + 0.06),
        new THREE.Vector2(halfL - 0.04, spec.rideHeight + 0.06),
        new THREE.Vector2(halfL, spec.rideHeight + 0.2),
        new THREE.Vector2(halfL - 0.04, spec.noseY),
        new THREE.Vector2(spec.windshieldBotX, spec.beltY),
        new THREE.Vector2(cabBackX, spec.beltY),
      ]
    : [
        new THREE.Vector2(-halfL + 0.04, spec.rideHeight),
        new THREE.Vector2(halfL - 0.04, spec.rideHeight),
        new THREE.Vector2(halfL, spec.rideHeight + 0.18),
        new THREE.Vector2(halfL - 0.06, spec.noseY),
        new THREE.Vector2(spec.windshieldBotX, spec.beltY),
        new THREE.Vector2(-halfL + 0.06, spec.beltY),
        new THREE.Vector2(-halfL, spec.beltY - 0.12),
      ];
  const bodyParts: THREE.BufferGeometry[] = [
    makeExtrudedLow(lowerPts, spec.width - 0.04),
  ];

  // Clean 3-slice greenhouse stack (sill -> proudly exposed opaque glass band -> roof cap)
  const cabBottomY = spec.beltY - 0.02;
  const cabTopY = spec.roofY;
  const beltGlassY = spec.beltY + 0.025;
  const roofGlassY = spec.roofY - 0.065;
  const cabSpanY = Math.max(0.01, cabTopY - cabBottomY);
  const lerpX = (xBot: number, xTop: number, y: number): number =>
    xBot + (xTop - xBot) * ((y - cabBottomY) / cabSpanY);

  const rSillTop = lerpX(spec.rearGlassBotX, spec.rearGlassTopX, beltGlassY);
  const fSillTop = lerpX(spec.windshieldBotX, spec.windshieldTopX, beltGlassY);
  const rGlassTop = lerpX(spec.rearGlassBotX, spec.rearGlassTopX, roofGlassY);
  const fGlassTop = lerpX(spec.windshieldBotX, spec.windshieldTopX, roofGlassY);
  const cabWidth = spec.width - spec.tumblehome * 2.1;

  const sillRearBot = isTruck ? cabBackX : spec.rearGlassBotX;
  const sillRearTop = isTruck ? cabBackX : rSillTop;

  // Slice 1: painted beltline sill
  bodyParts.push(
    makeExtrudedLow(
      [
        new THREE.Vector2(sillRearBot, cabBottomY),
        new THREE.Vector2(spec.windshieldBotX, cabBottomY),
        new THREE.Vector2(fSillTop, beltGlassY),
        new THREE.Vector2(sillRearTop, beltGlassY),
      ],
      cabWidth,
    ),
  );

  // Slice 2: exposed opaque reflective glass band (zero body occlusion on front/rear/sides)
  const glassParts: THREE.BufferGeometry[] = [];
  if (isTruck) {
    // Solid painted cab-back slab behind seats (x: 1.12..1.26)
    const cabBackSlabX = cabBackX + 0.14;
    bodyParts.push(
      makeBoxAt(
        0.14,
        roofGlassY - beltGlassY,
        cabWidth,
        cabBackX + 0.07,
        (beltGlassY + roofGlassY) * 0.5,
        0,
      ),
    );
    glassParts.push(
      makeExtrudedLow(
        [
          new THREE.Vector2(cabBackSlabX, beltGlassY),
          new THREE.Vector2(fSillTop, beltGlassY),
          new THREE.Vector2(fGlassTop, roofGlassY),
          new THREE.Vector2(cabBackSlabX, roofGlassY),
        ],
        cabWidth - 0.002,
      ),
    );
  } else if (isVan) {
    // Solid painted rear cargo flank; crisp cab front windshield + front side windows + rear door glass
    const vanSplitX = 0.24;
    bodyParts.push(
      makeExtrudedLow(
        [
          new THREE.Vector2(rSillTop, beltGlassY),
          new THREE.Vector2(vanSplitX, beltGlassY),
          new THREE.Vector2(vanSplitX, roofGlassY),
          new THREE.Vector2(rGlassTop, roofGlassY),
        ],
        cabWidth,
      ),
    );
    glassParts.push(
      makeExtrudedLow(
        [
          new THREE.Vector2(vanSplitX, beltGlassY),
          new THREE.Vector2(fSillTop, beltGlassY),
          new THREE.Vector2(fGlassTop, roofGlassY),
          new THREE.Vector2(vanSplitX, roofGlassY),
        ],
        cabWidth - 0.002,
      ),
    );
    // Proud rear cargo door glass pane aligned to rear slope
    const rWinBotY = beltGlassY + 0.12;
    const rWinTopY = roofGlassY - 0.08;
    const rWinBotX = lerpX(spec.rearGlassBotX, spec.rearGlassTopX, rWinBotY);
    const rWinTopX = lerpX(spec.rearGlassBotX, spec.rearGlassTopX, rWinTopY);
    glassParts.push(
      makeExtrudedLow(
        [
          new THREE.Vector2(rWinBotX - 0.02, rWinBotY),
          new THREE.Vector2(rWinBotX + 0.02, rWinBotY),
          new THREE.Vector2(rWinTopX + 0.02, rWinTopY),
          new THREE.Vector2(rWinTopX - 0.02, rWinTopY),
        ],
        cabWidth * 0.72,
      ),
    );
  } else {
    glassParts.push(
      makeExtrudedLow(
        [
          new THREE.Vector2(rSillTop, beltGlassY),
          new THREE.Vector2(fSillTop, beltGlassY),
          new THREE.Vector2(fGlassTop, roofGlassY),
          new THREE.Vector2(rGlassTop, roofGlassY),
        ],
        cabWidth - 0.002,
      ),
    );
    // Slim center B-pillars on multi-window passenger bodies improve side silhouette readability
    if (isPassenger && spec.bodyStyle !== 'coupe') {
      const bPillarX = (rSillTop + fSillTop) * 0.5 - 0.06;
      const bPillarH = roofGlassY - beltGlassY;
      const bPillarY = (beltGlassY + roofGlassY) * 0.5;
      for (const s of [-1, 1]) {
        bodyParts.push(makeBoxAt(0.06, bPillarH, 0.024, bPillarX, bPillarY, s * (cabWidth * 0.5 - 0.008)));
      }
    }
  }

  // Slice 3: roof cap with slight drip overhang (zero z-fighting)
  const capRearBot = isTruck ? cabBackX : rGlassTop - 0.015;
  const capRearTop = isTruck ? cabBackX : spec.rearGlassTopX - 0.015;
  bodyParts.push(
    makeExtrudedLow(
      [
        new THREE.Vector2(capRearBot, roofGlassY),
        new THREE.Vector2(fGlassTop + 0.015, roofGlassY),
        new THREE.Vector2(spec.windshieldTopX + 0.015, cabTopY),
        new THREE.Vector2(capRearTop, cabTopY),
      ],
      cabWidth + 0.01,
    ),
  );

  // Dark chassis, bumpers, mirrors, and 10-sided tires
  const darkParts: THREE.BufferGeometry[] = [
    makeBoxAt(spec.len - 0.28, 0.14, spec.width - 0.36, 0, spec.rideHeight + 0.02, 0),
    makeBoxAt(0.14, 0.1, 0.18, mirrorX, mirrorY, -mirrorZ),
    makeBoxAt(0.14, 0.1, 0.18, mirrorX, mirrorY, mirrorZ),
  ];
  if (isTruck) {
    // Steel ladder frame supporting the white corrugated cargo box (0.04m vertical clearance below y=0.72)
    darkParts.push(makeBoxAt(3.82, 0.26, spec.width * 0.58, -0.78, 0.55, 0));
  }
  if (isPassenger) {
    bodyParts.push(makeBoxAt(0.18, 0.24, spec.width - 0.08, halfL - 0.02, fBumpY, 0));
    bodyParts.push(makeBoxAt(0.18, 0.24, spec.width - 0.08, -halfL + 0.02, rBumpY, 0));
  } else {
    darkParts.push(makeBoxAt(0.2, 0.26, spec.width - 0.06, halfL - 0.02, fBumpY, 0));
    darkParts.push(makeBoxAt(0.2, 0.26, spec.width - 0.06, -halfL + 0.02, rBumpY, 0));
  }
  const chromeParts: THREE.BufferGeometry[] = [
    makeBoxAt(0.06, 0.22, spec.width * 0.44, halfL - 0.01, spec.rideHeight + 0.34, 0),
  ];
  if (spec.hasRollBar) {
    chromeParts.push(makeBoxAt(0.08, 0.08, spec.width - 0.4, -0.56, spec.roofY - 0.06, 0));
    for (const s of [-1, 1]) {
      chromeParts.push(
        makeBoxAt(
          0.08,
          spec.roofY - spec.beltY + 0.04,
          0.08,
          -0.56,
          (spec.roofY + spec.beltY) * 0.5 - 0.04,
          s * (halfW - 0.22),
        ),
      );
    }
  }

  const lowTireGeo = new THREE.CylinderGeometry(spec.wheelRadius, spec.wheelRadius, spec.tireWidth, 10);
  lowTireGeo.rotateX(Math.PI / 2);
  const lowRimGeo = new THREE.CylinderGeometry(spec.wheelRadius * 0.58, spec.wheelRadius * 0.58, spec.tireWidth + 0.02, 8);
  lowRimGeo.rotateX(Math.PI / 2);
  for (const wp of wheelPositions) {
    const t = lowTireGeo.clone();
    t.translate(wp.x, wp.y, wp.z);
    darkParts.push(t);
    const r = lowRimGeo.clone();
    r.translate(wp.x, wp.y, wp.z);
    chromeParts.push(r);
  }
  lowTireGeo.dispose();
  lowRimGeo.dispose();

  if (isPickup) {
    darkParts.push(makeBoxAt(1.88, 0.06, spec.width - 0.32, -1.3, spec.beltY - 0.06, 0));
  }

  const tailY = isTruck ? rBumpY : spec.beltY - 0.18;
  const lightParts: Array<{ geo: THREE.BufferGeometry; hex: number }> = [
    { geo: makeBoxAt(0.08, 0.14, 0.36, halfL - 0.02, spec.noseY - 0.12, -(halfW - 0.3)), hex: 0xf1f5f9 },
    { geo: makeBoxAt(0.08, 0.14, 0.36, halfL - 0.02, spec.noseY - 0.12, halfW - 0.3), hex: 0xf1f5f9 },
    { geo: makeBoxAt(0.08, 0.16, 0.38, -halfL + 0.02, tailY, -(halfW - 0.28)), hex: 0x8a0c12 },
    { geo: makeBoxAt(0.08, 0.16, 0.38, -halfL + 0.02, tailY, halfW - 0.28), hex: 0x8a0c12 },
  ];
  if (spec.hasTaxiSign) {
    lightParts.push({ geo: makeBoxAt(0.24, 0.14, 0.42, -0.35, spec.roofY + 0.07, 0), hex: 0xfbbf24 });
  }
  const lowLightsMerged = mergeColoredLights(lightParts);
  for (const lp of lightParts) lp.geo.dispose();

  // Merged LOD1 amber turn-signal corner lenses (left = -Z, right = +Z; attached only on dynamic vehicles, hidden when off)
  const frontTsY = spec.noseY - 0.14;
  const rearTsY = isTruck ? rBumpY + 0.04 : tailY + 0.02;
  const tsSideZ = halfW - 0.11;
  const turnSignalLeft = mergeNormalized([
    makeBoxAt(0.14, 0.12, 0.14, halfL - 0.01, frontTsY, -tsSideZ),
    makeBoxAt(0.14, 0.13, 0.14, -halfL + 0.01, rearTsY, -tsSideZ),
  ]);
  const turnSignalRight = mergeNormalized([
    makeBoxAt(0.14, 0.12, 0.14, halfL - 0.01, frontTsY, tsSideZ),
    makeBoxAt(0.14, 0.13, 0.14, -halfL + 0.01, rearTsY, tsSideZ),
  ]);

  // Exact match to LOD0 delivery_truck corrugated cargo box (3.82 x 2.18 x (w-0.04) at x=-0.92, y=1.81)
  let cargoLow: THREE.BufferGeometry | undefined;
  if (isTruck) {
    cargoLow = new THREE.BoxGeometry(3.82, 2.18, spec.width - 0.04);
    remapTruckCargoRoofUvs(cargoLow);
    cargoLow.translate(-0.92, 1.81, 0);
  }

  return {
    bodyPaint: mergeNormalized(bodyParts),
    glass: mergeNormalized(glassParts),
    dark: mergeNormalized(darkParts),
    chrome: mergeNormalized(chromeParts),
    lights: lowLightsMerged,
    turnSignalLeft,
    turnSignalRight,
    ...(cargoLow ? { cargo: cargoLow } : {}),
  };
}
