import * as THREE from 'three';
import {
  BrokenPropRecord,
  CardinalFacing,
  Chunk,
  StreetProp,
  TrafficLightAxis,
  getStreetPropCollider,
  getTrafficLightPhase,
} from '@precious/core';
import type { LightingAtmosphere3D } from './lightingAtmosphere3d';
import {
  FloraInstanceTransform,
  FloraSpecies,
  appendInstancedFlora,
  isFloraSpecies,
  pickFloraColor,
} from './treeBuilder3d';
import { MaterialGeometryBatcher, composeBoxMatrix } from './geometryBatch';
import { DETAIL_RENDER_LAYER } from './perfScheduler';
import type { WorldMaterialLibrary3D } from './worldMaterials';
import { TILE_WORLD_SIZE, tileToWorld3D } from './worldCoords';

export function facingToYaw(facing: CardinalFacing): number {
  switch (facing) {
    case 'E':
      return 0;
    case 'S':
      return -Math.PI / 2;
    case 'W':
      return Math.PI;
    case 'N':
    default:
      return Math.PI / 2;
  }
}

export function isPerimeterPropKind(kind: StreetProp['kind']): boolean {
  return (
    kind === 'hedge' ||
    kind === 'brick_wall' ||
    kind === 'iron_fence' ||
    kind === 'wood_fence'
  );
}

/**
 * X-aligned perimeter meshes (hedge, brick_wall, iron_fence, wood_fence) run along the
 * lot edge perpendicular to their outward cardinal facing (N: π, S: 0, E: π/2, W: -π/2).
 */
export function perimeterFacingToYaw(facing: CardinalFacing): number {
  const yaw = facingToYaw(facing) + Math.PI / 2;
  return yaw > Math.PI ? yaw - Math.PI * 2 : yaw;
}

export interface TrafficLightEntry {
  axis: TrafficLightAxis;
  redMat: THREE.MeshStandardMaterial;
  yellowMat: THREE.MeshStandardMaterial;
  greenMat: THREE.MeshStandardMaterial;
}

export interface StreetLightAnchor {
  x: number;
  y: number;
  z: number;
  bulbMat: THREE.MeshStandardMaterial;
  spillMat?: THREE.MeshBasicMaterial;
  spillMesh?: THREE.Object3D;
}

export interface EmissiveSignEntry {
  mat: THREE.MeshStandardMaterial;
  dayIntensity: number;
  nightIntensity: number;
}

export interface BuiltChunkStreetscape {
  group: THREE.Group;
  streetLights: StreetLightAnchor[];
  streetLightBulbMat: THREE.MeshStandardMaterial | null;
  streetLightSpillMat: THREE.MeshBasicMaterial | null;
  streetLightSpillMeshes: THREE.Object3D[];
  trafficLights: TrafficLightEntry[];
  emissiveSigns: EmissiveSignEntry[];
  waterJets: THREE.Mesh[];
  propMeshMap: Map<string, THREE.Object3D>;
}

let sharedStreetSpillGeo: THREE.PlaneGeometry | null = null;
let sharedStreetSpillTex: THREE.Texture | null = null;
function getStreetSpillAssets(): { geo: THREE.PlaneGeometry; tex: THREE.Texture } {
  if (!sharedStreetSpillGeo) {
    sharedStreetSpillGeo = new THREE.PlaneGeometry(5.6, 5.6);
    sharedStreetSpillGeo.rotateX(-Math.PI / 2);
    sharedStreetSpillGeo.userData.shared = true;
  }
  if (!sharedStreetSpillTex) {
    if (typeof document !== 'undefined') {
      const c = document.createElement('canvas');
      c.width = 128;
      c.height = 128;
      const ctx = c.getContext('2d')!;
      const g = ctx.createRadialGradient(64, 64, 4, 64, 64, 62);
      g.addColorStop(0, 'rgba(255,210,138,0.55)');
      g.addColorStop(0.38, 'rgba(255,196,118,0.26)');
      g.addColorStop(0.75, 'rgba(255,172,92,0.08)');
      g.addColorStop(1, 'rgba(255,172,92,0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, 128, 128);
      const t = new THREE.CanvasTexture(c);
      t.colorSpace = THREE.SRGBColorSpace;
      t.userData.shared = true;
      sharedStreetSpillTex = t;
    } else {
      const dt = new THREE.DataTexture(new Uint8Array([255, 210, 138, 120]), 1, 1);
      dt.needsUpdate = true;
      dt.userData.shared = true;
      sharedStreetSpillTex = dt;
    }
  }
  return { geo: sharedStreetSpillGeo, tex: sharedStreetSpillTex };
}

const geoPool = new Map<string, THREE.BufferGeometry>();
let sharedHydrantCoreGeo: THREE.LatheGeometry | null = null;
let sharedFountainJetMat: THREE.MeshBasicMaterial | null = null;

/** Shared translucent water-jet material reused across all park fountains (prewarmed once). */
export function getSharedFountainJetMaterial(): THREE.MeshBasicMaterial {
  if (!sharedFountainJetMat) {
    sharedFountainJetMat = new THREE.MeshBasicMaterial({
      color: 0xe0f2fe,
      transparent: true,
      opacity: 0.68,
    });
    sharedFountainJetMat.userData.shared = true;
  }
  return sharedFountainJetMat;
}

/** Disposes shared streetscape pooled geometries and spill assets (lazily rebuilt on next use). */
export function disposeStreetscapeSharedCaches(): void {
  for (const g of geoPool.values()) {
    g.dispose();
  }
  geoPool.clear();
  if (sharedHydrantCoreGeo) {
    sharedHydrantCoreGeo.dispose();
    sharedHydrantCoreGeo = null;
  }
  if (sharedFountainJetMat) {
    sharedFountainJetMat.dispose();
    sharedFountainJetMat = null;
  }
  if (sharedStreetSpillGeo) {
    sharedStreetSpillGeo.dispose();
    sharedStreetSpillGeo = null;
  }
  if (sharedStreetSpillTex) {
    sharedStreetSpillTex.dispose();
    sharedStreetSpillTex = null;
  }
}

function pBox(w: number, h: number, d: number): THREE.BoxGeometry {
  const k = `b:${w.toFixed(3)}:${h.toFixed(3)}:${d.toFixed(3)}`;
  let g = geoPool.get(k) as THREE.BoxGeometry | undefined;
  if (!g) {
    g = new THREE.BoxGeometry(w, h, d);
    g.userData.shared = true;
    geoPool.set(k, g);
  }
  return g;
}
function pCyl(rt: number, rb: number, h: number, seg = 8): THREE.CylinderGeometry {
  const k = `c:${rt.toFixed(3)}:${rb.toFixed(3)}:${h.toFixed(3)}:${seg}`;
  let g = geoPool.get(k) as THREE.CylinderGeometry | undefined;
  if (!g) {
    g = new THREE.CylinderGeometry(rt, rb, h, seg);
    g.userData.shared = true;
    geoPool.set(k, g);
  }
  return g;
}
function pCone(r: number, h: number, seg = 8): THREE.ConeGeometry {
  const k = `cn:${r.toFixed(3)}:${h.toFixed(3)}:${seg}`;
  let g = geoPool.get(k) as THREE.ConeGeometry | undefined;
  if (!g) {
    g = new THREE.ConeGeometry(r, h, seg);
    g.userData.shared = true;
    geoPool.set(k, g);
  }
  return g;
}
function pSphere(
  r: number,
  ws = 8,
  hs = 6,
  phiLen = Math.PI * 2,
  thetaLen = Math.PI,
): THREE.SphereGeometry {
  const k = `s:${r.toFixed(3)}:${ws}:${hs}:${phiLen.toFixed(2)}:${thetaLen.toFixed(2)}`;
  let g = geoPool.get(k) as THREE.SphereGeometry | undefined;
  if (!g) {
    g = new THREE.SphereGeometry(r, ws, hs, 0, phiLen, 0, thetaLen);
    g.userData.shared = true;
    geoPool.set(k, g);
  }
  return g;
}
function pIco(r: number, detail = 0): THREE.IcosahedronGeometry {
  const k = `i:${r.toFixed(3)}:${detail}`;
  let g = geoPool.get(k) as THREE.IcosahedronGeometry | undefined;
  if (!g) {
    g = new THREE.IcosahedronGeometry(r, detail);
    g.userData.shared = true;
    geoPool.set(k, g);
  }
  return g;
}
function pBushMound(r: number, detail = 1): THREE.IcosahedronGeometry {
  const k = `bm:${r.toFixed(3)}:${detail}`;
  let g = geoPool.get(k) as THREE.IcosahedronGeometry | undefined;
  if (!g) {
    g = new THREE.IcosahedronGeometry(r, detail);
    const pos = g.getAttribute('position') as THREE.BufferAttribute;
    // Spatial-keyed jitter breaks smooth dome silhouette while keeping coincident corners watertight
    for (let i = 0; i < pos.count; i += 1) {
      const vx = pos.getX(i);
      const vy = pos.getY(i);
      const vz = pos.getZ(i);
      const jitter =
        1 +
        0.13 * Math.sin(vx * 23.1 + vz * 17.7) * Math.cos(vy * 19.3 - vx * 11.9) +
        0.07 * Math.cos(vz * 31.4 - vy * 21.1);
      pos.setXYZ(i, vx * jitter * 1.18, vy * jitter * 0.76, vz * jitter * 1.06);
    }
    g.computeVertexNormals();
    const minY = -r * 0.84;
    const spanY = Math.max(0.01, r * 1.68);
    const bot = new THREE.Color(0x2b4d2a);
    const top = new THREE.Color(0x557b45);
    const tmp = new THREE.Color();
    const cols = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i += 1) {
      const t = Math.max(0, Math.min(1, (pos.getY(i) - minY) / spanY));
      const dither = 0.94 + 0.06 * Math.sin(pos.getX(i) * 37.2 + pos.getZ(i) * 29.8);
      tmp.copy(bot).lerp(top, t).multiplyScalar(dither);
      cols[i * 3] = tmp.r;
      cols[i * 3 + 1] = tmp.g;
      cols[i * 3 + 2] = tmp.b;
    }
    g.setAttribute('color', new THREE.BufferAttribute(cols, 3));
    g.userData.shared = true;
    geoPool.set(k, g);
  }
  return g;
}
function pBlossomBud(r = 0.024): THREE.SphereGeometry {
  const k = `bb:${r.toFixed(3)}`;
  let g = geoPool.get(k) as THREE.SphereGeometry | undefined;
  if (!g) {
    g = new THREE.SphereGeometry(r, 5, 4);
    g.scale(1.25, 0.65, 1.25);
    g.userData.shared = true;
    geoPool.set(k, g);
  }
  return g;
}
function pPlane(w: number, h: number): THREE.PlaneGeometry {
  const k = `p:${w.toFixed(3)}:${h.toFixed(3)}`;
  let g = geoPool.get(k) as THREE.PlaneGeometry | undefined;
  if (!g) {
    g = new THREE.PlaneGeometry(w, h);
    g.userData.shared = true;
    geoPool.set(k, g);
  }
  return g;
}
function pRing(innerR: number, outerR: number, seg = 24): THREE.RingGeometry {
  const k = `rg:${innerR.toFixed(3)}:${outerR.toFixed(3)}:${seg}`;
  let g = geoPool.get(k) as THREE.RingGeometry | undefined;
  if (!g) {
    g = new THREE.RingGeometry(innerR, outerR, seg);
    g.userData.shared = true;
    geoPool.set(k, g);
  }
  return g;
}
function pCircle(r: number, seg = 18): THREE.CircleGeometry {
  const k = `cr:${r.toFixed(3)}:${seg}`;
  let g = geoPool.get(k) as THREE.CircleGeometry | undefined;
  if (!g) {
    g = new THREE.CircleGeometry(r, seg);
    g.userData.shared = true;
    geoPool.set(k, g);
  }
  return g;
}

interface InstancedPartSpec {
  geo: THREE.BufferGeometry;
  mat: THREE.Material;
  localMatrix: THREE.Matrix4;
  castShadow?: boolean;
  receiveShadow?: boolean;
  visible?: boolean;
  renderOrder?: number;
}

function mkLocalMat(x: number, y: number, z: number, rx = 0, ry = 0, rz = 0): THREE.Matrix4 {
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz, 'XYZ'));
  return new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), q, new THREE.Vector3(1, 1, 1));
}

function emitInstancedParts(
  group: THREE.Group,
  bases: ReadonlyArray<THREE.Matrix4>,
  parts: ReadonlyArray<InstancedPartSpec>,
  untexturedVertexColorMat?: THREE.MeshStandardMaterial,
  foldShadows = false,
): THREE.InstancedMesh[] {
  if (bases.length === 0) return [];
  const created: THREE.InstancedMesh[] = [];
  const forceCast = foldShadows && parts.some((p) => p.visible !== false && p.castShadow === true);

  // Merge parts sharing identical render-state bucket (castShadow, receiveShadow, visible, renderOrder)
  const buckets = new Map<
    string,
    {
      batcher: MaterialGeometryBatcher;
      castShadow: boolean;
      receiveShadow: boolean;
      visible?: boolean;
      renderOrder?: number;
    }
  >();
  for (const part of parts) {
    const partAlphaTest =
      !Array.isArray(part.mat) && typeof (part.mat as { alphaTest?: number }).alphaTest === 'number'
        ? (part.mat as { alphaTest: number }).alphaTest
        : 0;
    const cast =
      forceCast && part.visible !== false && partAlphaTest <= 0 ? true : (part.castShadow ?? false);
    const recv = part.receiveShadow ?? true;
    const visKey = part.visible === undefined ? 'd' : part.visible ? '1' : '0';
    const roKey = part.renderOrder ?? 0;
    const key = `${cast ? 1 : 0}:${recv ? 1 : 0}:${visKey}:${roKey}`;
    let b = buckets.get(key);
    if (!b) {
      const batcher = new MaterialGeometryBatcher();
      if (untexturedVertexColorMat) {
        batcher.enableUntexturedVertexColorBatching(untexturedVertexColorMat);
      }
      b = { batcher, castShadow: cast, receiveShadow: recv, visible: part.visible, renderOrder: part.renderOrder };
      buckets.set(key, b);
    }
    b.batcher.appendGeometry({
      geometry: part.geo,
      material: part.mat,
      matrix: part.localMatrix,
      cutaway: false,
      castShadow: cast,
      receiveShadow: recv,
    });
  }

  for (const b of buckets.values()) {
    for (const fl of b.batcher.flush()) {
      const geo = fl.mesh.geometry;
      const inst = new THREE.InstancedMesh(geo, fl.mesh.material, bases.length);
      for (let i = 0; i < bases.length; i += 1) {
        inst.setMatrixAt(i, bases[i]!);
      }
      inst.castShadow = b.castShadow;
      inst.receiveShadow = b.receiveShadow;
      if (b.visible !== undefined) inst.visible = b.visible;
      if (b.renderOrder !== undefined) inst.renderOrder = b.renderOrder;
      inst.instanceMatrix.needsUpdate = true;
      group.add(inst);
      created.push(inst);
    }
  }
  return created;
}

function appendRigidPropsToBatcher(
  batcher: MaterialGeometryBatcher,
  bases: ReadonlyArray<THREE.Matrix4>,
  parts: ReadonlyArray<InstancedPartSpec>,
): void {
  if (bases.length === 0) return;
  const combined = new THREE.Matrix4();
  for (let i = 0; i < bases.length; i += 1) {
    const base = bases[i]!;
    for (let p = 0; p < parts.length; p += 1) {
      const part = parts[p]!;
      if (part.visible === false) continue;
      combined.multiplyMatrices(base, part.localMatrix);
      batcher.appendGeometry({
        geometry: part.geo,
        material: part.mat,
        matrix: combined,
        cutaway: false,
        castShadow: part.castShadow ?? false,
        receiveShadow: part.receiveShadow ?? true,
      });
    }
  }
}

function addM(
  parent: THREE.Object3D,
  geo: THREE.BufferGeometry,
  mat: THREE.Material,
  x: number,
  y: number,
  z: number,
  cast = false,
): THREE.Mesh {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  m.castShadow = cast;
  m.receiveShadow = true;
  parent.add(m);
  return m;
}

function makePropRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

export function buildChunkStreetscape3D(
  chunk: Chunk,
  lib: WorldMaterialLibrary3D,
): BuiltChunkStreetscape {
  const group = new THREE.Group();
  group.name = 'ChunkStreetscape';
  const streetLights: StreetLightAnchor[] = [];
  const trafficLights: TrafficLightEntry[] = [];
  const emissiveSigns: EmissiveSignEntry[] = [];
  const waterJets: THREE.Mesh[] = [];
  const propMeshMap = new Map<string, THREE.Object3D>();
  const floraBuckets = new Map<FloraSpecies, FloraInstanceTransform[]>();

  const brickFenceMats: THREE.Matrix4[] = [];
  const brickWallCoords = new Set<string>();
  const brickWallItems: Array<{ tx: number; ty: number; yaw: number; matrix: THREE.Matrix4 }> = [];
  const ironFenceMats: THREE.Matrix4[] = [];
  const woodFenceEntries: Array<{ id: string; mat: THREE.Matrix4; pos: { x: number; y: number; z: number }; yaw: number }> = [];
  const hydrantEntries: Array<{ id: string; mat: THREE.Matrix4; pos: { x: number; y: number; z: number }; yaw: number }> = [];
  const mailboxEntries: Array<{ id: string; mat: THREE.Matrix4; pos: { x: number; y: number; z: number }; yaw: number }> = [];
  const trashBinEntries: Array<{ id: string; mat: THREE.Matrix4; pos: { x: number; y: number; z: number }; yaw: number }> = [];
  const bollardEntries: Array<{ id: string; mat: THREE.Matrix4; pos: { x: number; y: number; z: number }; yaw: number }> = [];
  const trafficSignStopEntries: Array<{ id: string; mat: THREE.Matrix4; pos: { x: number; y: number; z: number }; yaw: number }> = [];
  const trafficSignOtherEntries: Array<{ id: string; mat: THREE.Matrix4; pos: { x: number; y: number; z: number }; yaw: number }> = [];
  const streetSignPostEntries: Array<{ id: string; mat: THREE.Matrix4; pos: { x: number; y: number; z: number }; yaw: number; targetGroup: THREE.Group }> = [];
  const streetlampBases: Array<{ mat: THREE.Matrix4; tipX: number; tipY: number; tipZ: number; spillMat: THREE.Matrix4 }> = [];
  const lanternBases: Array<{ mat: THREE.Matrix4; tipX: number; tipY: number; tipZ: number; spillMat: THREE.Matrix4 }> = [];
  const benchBases: THREE.Matrix4[] = [];
  const powerPoleBases: THREE.Matrix4[] = [];
  const dumpsterBases: THREE.Matrix4[] = [];
  const bikeRackBases: THREE.Matrix4[] = [];
  const planterBases: THREE.Matrix4[] = [];
  const waterFountainBases: THREE.Matrix4[] = [];
  const busStopBases: THREE.Matrix4[] = [];
  const atmBases: THREE.Matrix4[] = [];
  const vendingBases: THREE.Matrix4[] = [];
  const fuelPumpBases: THREE.Matrix4[] = [];
  const trafficLightBases: THREE.Matrix4[] = [];
  const streetLightSpillMeshes: THREE.Object3D[] = [];
  let streetLightBulbMat: THREE.MeshStandardMaterial | null = null;
  let streetLightSpillMat: THREE.MeshBasicMaterial | null = null;

  const rigidPropBatcher = new MaterialGeometryBatcher();
  rigidPropBatcher.enableUntexturedVertexColorBatching(lib.untexturedVertexColor);

  const ensureChunkStreetLightMats = () => {
    streetLightBulbMat = lib.streetLightBulb;
    streetLightSpillMat = lib.streetLightSpill;
    return { bulbMat: streetLightBulbMat, spillMat: streetLightSpillMat };
  };

  const dummy = new THREE.Object3D();
  const cMat = (hex: number, r = 0.72, m = 0.05) => lib.getColorMaterial(hex, r, m);
  for (const p of chunk.streetProps) {
    if (p.kind === 'brick_wall') {
      brickWallCoords.add(`${p.tx},${p.ty}`);
    }
  }

  for (const prop of chunk.streetProps) {
    const col = getStreetPropCollider(prop);
    const tx = col && col.shape === 'circle' ? col.cx : prop.tx;
    const ty = col && col.shape === 'circle' ? col.cy : prop.ty;
    const pos = tileToWorld3D(tx, ty, prop.kind === 'pond' || prop.kind === 'fountain' || prop.kind === 'gazebo' ? 0.07 : 0.14);

    if (isFloraSpecies(prop.kind)) {
      let arr = floraBuckets.get(prop.kind);
      if (!arr) {
        arr = [];
        floraBuckets.set(prop.kind, arr);
      }
      const rng = makePropRng(prop.tx * 73856093 ^ prop.ty * 19349663);
      arr.push({
        x: pos.x,
        y: prop.kind === 'hedge' ? 0.12 : 0.06,
        z: pos.z,
        yaw: prop.kind === 'hedge' ? perimeterFacingToYaw(prop.facing) : rng() * Math.PI * 2,
        scale: prop.kind === 'hedge' ? 1.0 : 0.85 + rng() * 0.36,
        color: pickFloraColor(prop.kind, prop.tx, prop.ty),
      });
      continue;
    }

    if (prop.kind === 'brick_wall') {
      const yaw = perimeterFacingToYaw(prop.facing);
      dummy.position.set(pos.x, 0.14, pos.z);
      dummy.rotation.set(0, yaw, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      const mat = dummy.matrix.clone();
      brickFenceMats.push(mat);
      brickWallItems.push({ tx: prop.tx, ty: prop.ty, yaw, matrix: mat });
      continue;
    }
    if (prop.kind === 'iron_fence') {
      dummy.position.set(pos.x, 0.14, pos.z);
      dummy.rotation.set(0, perimeterFacingToYaw(prop.facing), 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      ironFenceMats.push(dummy.matrix.clone());
      continue;
    }
    if (prop.kind === 'wood_fence' || prop.kind === 'fire_hydrant' || prop.kind === 'mailbox' || prop.kind === 'trash_bin' || prop.kind === 'bollard' || prop.kind === 'traffic_sign') {
      const yaw =
        prop.kind === 'wood_fence' ? perimeterFacingToYaw(prop.facing) : facingToYaw(prop.facing);
      dummy.position.set(pos.x, pos.y, pos.z);
      dummy.rotation.set(0, yaw, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      const entry = {
        id: prop.id,
        mat: dummy.matrix.clone(),
        pos: { x: pos.x, y: pos.y, z: pos.z },
        yaw,
      };
      if (prop.kind === 'wood_fence') woodFenceEntries.push(entry);
      else if (prop.kind === 'fire_hydrant') hydrantEntries.push(entry);
      else if (prop.kind === 'mailbox') mailboxEntries.push(entry);
      else if (prop.kind === 'trash_bin') trashBinEntries.push(entry);
      else if (prop.kind === 'bollard') bollardEntries.push(entry);
      else if (prop.metadata?.signType === 'stop') trafficSignStopEntries.push(entry);
      else trafficSignOtherEntries.push(entry);
      continue;
    }

    // Batch non-deformable repeating rigid urban props into per-chunk InstancedMeshes!
    if (prop.kind === 'streetlamp' || prop.kind === 'lantern_post') {
      const isLantern = prop.kind === 'lantern_post';
      const yaw = facingToYaw(prop.facing);
      const h = isLantern ? 3.2 : 4.2;
      const reach = isLantern ? 0.0 : 0.62;
      dummy.position.set(pos.x, pos.y, pos.z);
      dummy.rotation.set(0, yaw, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      const base = dummy.matrix.clone();
      const tipX = pos.x + reach * Math.cos(yaw);
      const tipZ = pos.z - reach * Math.sin(yaw);
      const spillMat = new THREE.Matrix4().makeTranslation(tipX, 0.052, tipZ);
      const entry = { mat: base, tipX, tipY: pos.y + h - 0.18, tipZ, spillMat };
      if (isLantern) {
        lanternBases.push(entry);
      } else {
        streetlampBases.push(entry);
      }
      continue;
    }
    if (
      prop.kind === 'bench' ||
      prop.kind === 'power_pole' ||
      prop.kind === 'dumpster' ||
      prop.kind === 'bike_rack' ||
      prop.kind === 'planter' ||
      prop.kind === 'water_fountain' ||
      prop.kind === 'bus_stop' ||
      prop.kind === 'atm' ||
      prop.kind === 'vending_machine' ||
      prop.kind === 'fuel_pump'
    ) {
      const yaw = facingToYaw(prop.facing);
      const curbShift = prop.kind === 'bus_stop' ? 0.18 : 0;
      dummy.position.set(pos.x - Math.cos(yaw) * curbShift, pos.y, pos.z + Math.sin(yaw) * curbShift);
      dummy.rotation.set(0, yaw, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      const base = dummy.matrix.clone();
      if (prop.kind === 'bench') benchBases.push(base);
      else if (prop.kind === 'power_pole') powerPoleBases.push(base);
      else if (prop.kind === 'dumpster') dumpsterBases.push(base);
      else if (prop.kind === 'bike_rack') bikeRackBases.push(base);
      else if (prop.kind === 'planter') planterBases.push(base);
      else if (prop.kind === 'water_fountain') waterFountainBases.push(base);
      else if (prop.kind === 'bus_stop') busStopBases.push(base);
      else if (prop.kind === 'atm') atmBases.push(base);
      else if (prop.kind === 'vending_machine') vendingBases.push(base);
      else fuelPumpBases.push(base);
      continue;
    }

    if (prop.kind === 'street_sign') {
      const yaw = facingToYaw(prop.facing);
      dummy.position.set(pos.x, pos.y, pos.z);
      dummy.rotation.set(0, yaw, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      const g = new THREE.Group();
      g.position.set(pos.x, pos.y, pos.z);
      g.rotation.y = yaw;
      const streetName = String(prop.metadata?.streetName ?? prop.label ?? 'Rua');
      const sTex = lib.getStreetSignTexture(streetName);
      const bladeMat = new THREE.MeshStandardMaterial({ map: sTex, roughness: 0.36, metalness: 0.15 });
      const bBatch = new MaterialGeometryBatcher();
      const bm = new THREE.Matrix4();
      composeBoxMatrix(bm, 0, 2.62, 0);
      bBatch.appendBoxFaces({ w: 0.96, h: 0.24, d: 0.05, matrix: bm, materials: bladeMat, cutaway: false, castShadow: false, receiveShadow: true });
      composeBoxMatrix(bm, 0, 2.38, 0);
      bBatch.appendBoxFaces({ w: 0.05, h: 0.24, d: 0.96, matrix: bm, materials: bladeMat, cutaway: false, castShadow: false, receiveShadow: true });
      for (const fl of bBatch.flush()) g.add(fl.mesh);
      g.userData.propId = prop.id;
      g.userData.propKind = prop.kind;
      propMeshMap.set(prop.id, g);
      group.add(g);
      streetSignPostEntries.push({
        id: prop.id,
        mat: dummy.matrix.clone(),
        pos: { x: pos.x, y: pos.y, z: pos.z },
        yaw,
        targetGroup: g,
      });
      continue;
    }

    if (prop.kind === 'traffic_light') {
      const yaw = facingToYaw(prop.facing);
      dummy.position.set(pos.x, pos.y, pos.z);
      dummy.rotation.set(0, yaw, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      trafficLightBases.push(dummy.matrix.clone());
      const g = new THREE.Group();
      g.position.set(pos.x, pos.y, pos.z);
      g.rotation.y = yaw;
      const axis: TrafficLightAxis = prop.metadata?.axis === 'ew' ? 'ew' : 'ns';
      const { redMat, yellowMat, greenMat } = lib.getTrafficLightMaterials(axis);
      for (const [oy, mat] of [[3.82, redMat], [3.55, yellowMat], [3.28, greenMat]] as const) {
        const lens = new THREE.Mesh(pSphere(0.085, 8, 8), mat);
        lens.position.set(0.46, oy, 0);
        g.add(lens);
      }
      trafficLights.push({ axis, redMat, yellowMat, greenMat });
      g.userData.propId = prop.id;
      g.userData.propKind = prop.kind;
      propMeshMap.set(prop.id, g);
      group.add(g);
      continue;
    }

    const built = buildPropMesh(prop, pos, lib, trafficLights, emissiveSigns, waterJets);
    if (built) {
      built.userData.propId = prop.id;
      built.userData.propKind = prop.kind;
      propMeshMap.set(prop.id, built);
      group.add(built);
    }
  }

  // Emit all chunk flora via shared GPU-wind InstancedMeshes
  const treeGroup = new THREE.Group();
  treeGroup.name = 'ChunkTrees';
  appendInstancedFlora(treeGroup, floraBuckets, lib);
  if (treeGroup.children.length > 0) {
    group.add(treeGroup);
  }

  // Emit instanced streetlamps & lantern posts sharing 1 bulbMat + 1 spillMat per chunk
  if (streetlampBases.length > 0 || lanternBases.length > 0) {
    const { bulbMat, spillMat } = ensureChunkStreetLightMats();
    const spillAssets = getStreetSpillAssets();
    const allSpillMatrices: THREE.Matrix4[] = [];

    const emitLampGroup = (
      entries: typeof streetlampBases,
      isLantern: boolean,
    ) => {
      if (entries.length === 0) return;
      const h = isLantern ? 3.2 : 4.2;
      const reach = isLantern ? 0.0 : 0.62;
      const capY = h + (isLantern ? 0.31 : -0.06);
      const parts: InstancedPartSpec[] = [
        { geo: pCyl(0.11, 0.16, 0.55, 8), mat: lib.ironDark, localMatrix: mkLocalMat(0, 0.275, 0), castShadow: true },
        { geo: pCyl(0.055, 0.085, h, 8), mat: lib.ironDark, localMatrix: mkLocalMat(0, h * 0.5, 0), castShadow: true },
        { geo: pCyl(0.095, 0.075, 0.1, 8), mat: lib.ironDark, localMatrix: mkLocalMat(0, h - 0.1, 0) },
        {
          geo: pCyl(0.14, 0.11, 0.24, 6),
          mat: bulbMat,
          localMatrix: mkLocalMat(reach, h - (isLantern ? -0.14 : 0.22), 0),
          receiveShadow: false,
        },
        { geo: pCone(0.21, 0.16, 6), mat: lib.ironDark, localMatrix: mkLocalMat(reach, capY, 0) },
        { geo: pCyl(0.025, 0.035, 0.1, 6), mat: lib.ironDark, localMatrix: mkLocalMat(reach, capY + 0.1, 0) },
      ];
      if (!isLantern) {
        parts.push(
          { geo: pBox(0.68, 0.06, 0.06), mat: lib.ironDark, localMatrix: mkLocalMat(0.34, h, 0) },
          { geo: pBox(0.54, 0.04, 0.04), mat: lib.ironDark, localMatrix: mkLocalMat(0.24, h - 0.24, 0, 0, 0, 0.72) },
        );
      }
      appendRigidPropsToBatcher(rigidPropBatcher, entries.map((e) => e.mat), parts);
      for (const e of entries) {
        allSpillMatrices.push(e.spillMat);
        streetLights.push({ x: e.tipX, y: e.tipY, z: e.tipZ, bulbMat, spillMat });
      }
    };

    emitLampGroup(streetlampBases, false);
    emitLampGroup(lanternBases, true);

    if (allSpillMatrices.length > 0) {
      const spillInst = new THREE.InstancedMesh(spillAssets.geo, spillMat, allSpillMatrices.length);
      for (let i = 0; i < allSpillMatrices.length; i += 1) {
        spillInst.setMatrixAt(i, allSpillMatrices[i]!);
      }
      spillInst.visible = false;
      spillInst.receiveShadow = false;
      spillInst.renderOrder = 2;
      spillInst.layers.set(DETAIL_RENDER_LAYER);
      spillInst.instanceMatrix.needsUpdate = true;
      group.add(spillInst);
      streetLightSpillMeshes.push(spillInst);
      for (const sl of streetLights) {
        sl.spillMesh = spillInst;
      }
    }
  }

  // Emit batched benches
  if (benchBases.length > 0) {
    const slatMatA = cMat(0x8a5630, 0.8);
    const slatMatB = cMat(0x7c4b27, 0.82);
    const parts: InstancedPartSpec[] = [];
    for (const sz of [-0.62, 0.62]) {
      parts.push(
        { geo: pBox(0.46, 0.06, 0.06), mat: lib.ironDark, localMatrix: mkLocalMat(0, 0.42, sz) },
        { geo: pBox(0.06, 0.42, 0.06), mat: lib.ironDark, localMatrix: mkLocalMat(0.18, 0.21, sz), castShadow: true },
        { geo: pBox(0.06, 0.86, 0.06), mat: lib.ironDark, localMatrix: mkLocalMat(-0.2, 0.43, sz), castShadow: true },
        { geo: pBox(0.44, 0.05, 0.05), mat: lib.ironDark, localMatrix: mkLocalMat(-0.02, 0.64, sz) },
      );
    }
    for (let i = 0; i < 4; i += 1) {
      parts.push({ geo: pBox(0.1, 0.04, 1.48), mat: slatMatA, localMatrix: mkLocalMat(-0.14 + i * 0.115, 0.46, 0), castShadow: true });
    }
    for (let i = 0; i < 3; i += 1) {
      parts.push({ geo: pBox(0.04, 0.11, 1.48), mat: slatMatB, localMatrix: mkLocalMat(-0.22, 0.62 + i * 0.14, 0), castShadow: true });
    }
    appendRigidPropsToBatcher(rigidPropBatcher, benchBases, parts);
  }

  // Emit batched power poles
  if (powerPoleBases.length > 0) {
    const insMat = cMat(0xdbe2ea, 0.42, 0.2);
    const parts: InstancedPartSpec[] = [
      { geo: pCyl(0.08, 0.13, 5.9, 8), mat: cMat(0x5b4230, 0.92), localMatrix: mkLocalMat(0, 2.95, 0), castShadow: true },
      { geo: pBox(0.12, 0.12, 1.9), mat: lib.cedarTimber, localMatrix: mkLocalMat(0, 5.38, 0) },
      { geo: pBox(0.04, 0.04, 0.56), mat: lib.ironDark, localMatrix: mkLocalMat(0, 5.16, -0.42, -0.68, 0, 0) },
      { geo: pBox(0.04, 0.04, 0.56), mat: lib.ironDark, localMatrix: mkLocalMat(0, 5.16, 0.42, 0.68, 0, 0) },
      { geo: pCyl(0.055, 0.065, 0.16, 7), mat: insMat, localMatrix: mkLocalMat(0, 5.52, -0.78) },
      { geo: pCyl(0.055, 0.065, 0.16, 7), mat: insMat, localMatrix: mkLocalMat(0, 5.52, 0) },
      { geo: pCyl(0.055, 0.065, 0.16, 7), mat: insMat, localMatrix: mkLocalMat(0, 5.52, 0.78) },
      { geo: pCyl(0.24, 0.24, 0.62, 10), mat: cMat(0x64748b, 0.55, 0.45), localMatrix: mkLocalMat(0.28, 4.45, 0), castShadow: true },
    ];
    appendRigidPropsToBatcher(rigidPropBatcher, powerPoleBases, parts);
  }

  // Emit batched dumpsters
  if (dumpsterBases.length > 0) {
    const lidMat = cMat(0x1f2937, 0.55);
    const parts: InstancedPartSpec[] = [
      { geo: pBox(0.96, 0.98, 1.48), mat: cMat(0x2d5a3b, 0.68, 0.32), localMatrix: mkLocalMat(0, 0.56, 0), castShadow: true },
      { geo: pBox(1.0, 0.06, 0.7), mat: lidMat, localMatrix: mkLocalMat(0, 1.08, -0.36, 0, 0, -0.06) },
      { geo: pBox(1.0, 0.06, 0.7), mat: lidMat, localMatrix: mkLocalMat(0, 1.08, 0.36, 0, 0, -0.06) },
      { geo: pBox(0.84, 0.12, 0.06), mat: lib.ironDark, localMatrix: mkLocalMat(0, 0.62, -0.75) },
      { geo: pBox(0.84, 0.12, 0.06), mat: lib.ironDark, localMatrix: mkLocalMat(0, 0.62, 0.75) },
    ];
    for (const [cx, cz] of [[-0.36, -0.58], [0.36, -0.58], [-0.36, 0.58], [0.36, 0.58]] as const) {
      parts.push({ geo: pCyl(0.06, 0.06, 0.06, 8), mat: lib.ironDark, localMatrix: mkLocalMat(cx, 0.06, cz, Math.PI / 2, 0, 0) });
    }
    appendRigidPropsToBatcher(rigidPropBatcher, dumpsterBases, parts);
  }

  // Emit batched bike racks
  if (bikeRackBases.length > 0) {
    const parts: InstancedPartSpec[] = [
      { geo: pBox(0.48, 0.04, 1.18), mat: lib.darkTrim, localMatrix: mkLocalMat(0, 0.02, 0) },
    ];
    for (const oz of [-0.38, 0, 0.38]) {
      parts.push(
        { geo: pCyl(0.025, 0.025, 0.68, 7), mat: lib.brushedMetal, localMatrix: mkLocalMat(-0.16, 0.36, oz) },
        { geo: pCyl(0.025, 0.025, 0.68, 7), mat: lib.brushedMetal, localMatrix: mkLocalMat(0.16, 0.36, oz) },
        { geo: pCyl(0.025, 0.025, 0.34, 7), mat: lib.brushedMetal, localMatrix: mkLocalMat(0, 0.7, oz, 0, 0, Math.PI / 2) },
      );
    }
    appendRigidPropsToBatcher(rigidPropBatcher, bikeRackBases, parts);
  }

  // Emit batched planters (3 organic jittered botanical mounds + small muted flattened buds, 0 extra calls)
  if (planterBases.length > 0) {
    const leafMat = cMat(0xffffff, 0.90);
    const flowerColors = [0xf2ead9, 0xc97b68, 0x9c8cb8, 0xd9a84e];
    const parts: InstancedPartSpec[] = [
      { geo: pBox(0.96, 0.48, 0.96), mat: lib.stoneTrim, localMatrix: mkLocalMat(0, 0.24, 0), castShadow: true },
      { geo: pBox(1.04, 0.08, 1.04), mat: lib.stoneTrim, localMatrix: mkLocalMat(0, 0.5, 0) },
      { geo: pBox(0.84, 0.06, 0.84), mat: cMat(0x3e2d1e, 0.96), localMatrix: mkLocalMat(0, 0.52, 0) },
    ];
    for (let i = 0; i < 3; i += 1) {
      const a = (i / 3) * Math.PI * 2 + 0.35;
      const mx = Math.cos(a) * 0.16;
      const mz = Math.sin(a) * 0.16;
      const mRad = i === 0 ? 0.22 : 0.19;
      const mY = i === 0 ? 0.65 : 0.62;
      parts.push({ geo: pBushMound(mRad, 1), mat: leafMat, localMatrix: mkLocalMat(mx, mY, mz, 0, a, 0) });
      const fMat = cMat(flowerColors[i % flowerColors.length]!, 0.84);
      for (const [bx, bz] of [
        [-0.075, 0.038],
        [0.062, -0.048],
        [0.012, 0.064],
      ] as const) {
        const nx = bx / (mRad * 1.18);
        const nz = bz / (mRad * 1.06);
        const surfY = mRad * 0.76 * Math.sqrt(Math.max(0.25, 1 - nx * nx - nz * nz)) - 0.008;
        parts.push({
          geo: pBlossomBud(0.024),
          mat: fMat,
          localMatrix: mkLocalMat(mx + bx, mY + surfY, mz + bz, nz * 0.65, a, -nx * 0.65),
        });
      }
    }
    appendRigidPropsToBatcher(rigidPropBatcher, planterBases, parts);
  }

  // Emit batched water fountains
  if (waterFountainBases.length > 0) {
    const parts: InstancedPartSpec[] = [
      { geo: pCyl(0.16, 0.2, 0.85, 10), mat: lib.stoneTrim, localMatrix: mkLocalMat(0, 0.425, 0), castShadow: true },
      { geo: pCyl(0.24, 0.18, 0.12, 12), mat: lib.brushedMetal, localMatrix: mkLocalMat(0, 0.88, 0) },
      { geo: pCyl(0.02, 0.02, 0.12, 6), mat: lib.brushedMetal, localMatrix: mkLocalMat(0.12, 0.98, 0, 0, 0, -0.5) },
    ];
    appendRigidPropsToBatcher(rigidPropBatcher, waterFountainBases, parts);
  }

  // Emit batched brick walls & iron fences into chunk rigidPropBatcher (with matching end piers on open terminations)
  if (brickFenceMats.length > 0) {
    const wallGeo = pBox(TILE_WORLD_SIZE * 0.98, 1.02, 0.24);
    const copingGeo = pBox(TILE_WORLD_SIZE * 1.0, 0.1, 0.32);
    const pierGeo = pBox(0.32, 1.18, 0.34);
    const m = new THREE.Matrix4();
    const offWall = new THREE.Matrix4().makeTranslation(0, 0.51, 0);
    const offCoping = new THREE.Matrix4().makeTranslation(0, 1.06, 0);
    const offPierLeft = new THREE.Matrix4().makeTranslation(-TILE_WORLD_SIZE * 0.44, 0.59, 0);
    const offPierRight = new THREE.Matrix4().makeTranslation(TILE_WORLD_SIZE * 0.44, 0.59, 0);
    for (let i = 0; i < brickFenceMats.length; i += 1) {
      const bm = brickFenceMats[i]!;
      rigidPropBatcher.appendGeometry({ geometry: wallGeo, material: lib.brickBase, matrix: m.copy(bm).multiply(offWall), cutaway: false, castShadow: true, receiveShadow: true });
      rigidPropBatcher.appendGeometry({ geometry: copingGeo, material: lib.stoneTrim, matrix: m.copy(bm).multiply(offCoping), cutaway: false, castShadow: false, receiveShadow: true });
      rigidPropBatcher.appendGeometry({ geometry: pierGeo, material: lib.brickBase, matrix: m.copy(bm).multiply(offPierLeft), cutaway: false, castShadow: true, receiveShadow: true });
      const item = brickWallItems[i]!;
      const stepX = Math.round(Math.cos(item.yaw));
      const stepY = Math.round(-Math.sin(item.yaw));
      if (!brickWallCoords.has(`${item.tx + stepX},${item.ty + stepY}`)) {
        rigidPropBatcher.appendGeometry({ geometry: pierGeo, material: lib.brickBase, matrix: m.copy(bm).multiply(offPierRight), cutaway: false, castShadow: true, receiveShadow: true });
      }
    }
  }

  if (ironFenceMats.length > 0) {
    const plinthGeo = pBox(TILE_WORLD_SIZE * 0.98, 0.26, 0.2);
    const topRailGeo = pBox(TILE_WORLD_SIZE * 0.98, 0.05, 0.06);
    const botRailGeo = pBox(TILE_WORLD_SIZE * 0.98, 0.04, 0.06);
    const picketGeo = pBox(0.04, 0.86, 0.04);
    const m = new THREE.Matrix4();
    const offP = new THREE.Matrix4().makeTranslation(0, 0.13, 0);
    const offTR = new THREE.Matrix4().makeTranslation(0, 1.08, 0);
    const offBR = new THREE.Matrix4().makeTranslation(0, 0.36, 0);
    const offPicket = new THREE.Matrix4();
    for (let i = 0; i < ironFenceMats.length; i += 1) {
      const bm = ironFenceMats[i]!;
      rigidPropBatcher.appendGeometry({ geometry: plinthGeo, material: lib.stoneTrim, matrix: m.copy(bm).multiply(offP), cutaway: false, castShadow: false, receiveShadow: true });
      rigidPropBatcher.appendGeometry({ geometry: topRailGeo, material: lib.ironDark, matrix: m.copy(bm).multiply(offTR), cutaway: false, castShadow: false, receiveShadow: true });
      rigidPropBatcher.appendGeometry({ geometry: botRailGeo, material: lib.ironDark, matrix: m.copy(bm).multiply(offBR), cutaway: false, castShadow: false, receiveShadow: true });
      for (let b = 0; b < 5; b += 1) {
        const bx = -0.76 + b * 0.38;
        offPicket.makeTranslation(bx, 0.68, 0);
        rigidPropBatcher.appendGeometry({ geometry: picketGeo, material: lib.ironDark, matrix: m.copy(bm).multiply(offPicket), cutaway: false, castShadow: true, receiveShadow: true });
      }
    }
  }

  // Emit instanced knockable props merged by (material, castShadow, receiveShadow) with sentinel handles in propMeshMap
  const registerInstancedKnockables = (
    kind: StreetProp['kind'],
    entries: ReadonlyArray<{ id: string; mat: THREE.Matrix4; pos: { x: number; y: number; z: number }; yaw: number; targetGroup?: THREE.Group }>,
    parts: ReadonlyArray<InstancedPartSpec>,
    extra?: Record<string, unknown>,
  ) => {
    if (entries.length === 0) return;
    const foldSmallShadows =
      kind === 'fire_hydrant' ||
      kind === 'mailbox' ||
      kind === 'trash_bin' ||
      kind === 'bollard' ||
      kind === 'traffic_sign';
    const instMeshes = emitInstancedParts(
      group,
      entries.map((e) => e.mat),
      parts,
      lib.untexturedVertexColor,
      foldSmallShadows,
    );
    for (let i = 0; i < entries.length; i += 1) {
      const e = entries[i]!;
      const handle = e.targetGroup ?? new THREE.Group();
      if (!e.targetGroup) {
        handle.position.set(e.pos.x, e.pos.y, e.pos.z);
        handle.rotation.y = e.yaw;
      }
      handle.userData.propId = e.id;
      handle.userData.propKind = kind;
      handle.userData.instancedProp = {
        kind,
        meshes: instMeshes,
        index: i,
        pos: e.pos,
        yaw: e.yaw,
        hasExistingVisual: Boolean(e.targetGroup),
        ...extra,
      };
      propMeshMap.set(e.id, handle);
    }
  };

  if (woodFenceEntries.length > 0) {
    const picketMat = cMat(0x9a6d45, 0.84);
    const parts: InstancedPartSpec[] = [
      { geo: pBox(0.12, 1.08, 0.12), mat: lib.woodTrim, localMatrix: mkLocalMat(-0.9, 0.54, 0), castShadow: true },
      { geo: pBox(0.12, 1.08, 0.12), mat: lib.woodTrim, localMatrix: mkLocalMat(0.9, 0.54, 0), castShadow: true },
      { geo: pBox(TILE_WORLD_SIZE * 0.96, 0.07, 0.06), mat: lib.woodTrim, localMatrix: mkLocalMat(0, 0.3, 0) },
      { geo: pBox(TILE_WORLD_SIZE * 0.96, 0.07, 0.06), mat: lib.woodTrim, localMatrix: mkLocalMat(0, 0.78, 0) },
    ];
    for (let i = -3; i <= 3; i += 1) {
      parts.push({ geo: pBox(0.14, 0.98, 0.04), mat: picketMat, localMatrix: mkLocalMat(i * 0.24, 0.52, 0.04), castShadow: false });
    }
    registerInstancedKnockables('wood_fence', woodFenceEntries, parts, { picketMat, woodMat: lib.woodTrim });
  }

  if (hydrantEntries.length > 0) {
    const hydrantBodyMat = cMat(0xc82333, 0.42, 0.32);
    registerInstancedKnockables('fire_hydrant', hydrantEntries, [
      { geo: pCyl(0.19, 0.21, 0.08, 8), mat: cMat(0x991b1b, 0.45, 0.3), localMatrix: mkLocalMat(0, 0.04, 0) },
      { geo: pCyl(0.13, 0.15, 0.54, 10), mat: hydrantBodyMat, localMatrix: mkLocalMat(0, 0.32, 0), castShadow: true },
      { geo: pCyl(0.17, 0.17, 0.06, 10), mat: cMat(0xdc2626, 0.4, 0.3), localMatrix: mkLocalMat(0, 0.58, 0) },
      { geo: pSphere(0.135, 10, 8), mat: cMat(0xdc2626, 0.4, 0.3), localMatrix: mkLocalMat(0, 0.62, 0) },
      { geo: pCyl(0.04, 0.04, 0.07, 5), mat: lib.brushedMetal, localMatrix: mkLocalMat(0, 0.76, 0) },
      { geo: pCyl(0.055, 0.055, 0.1, 8), mat: lib.brushedMetal, localMatrix: mkLocalMat(0, 0.42, -0.15, Math.PI / 2, 0, 0) },
      { geo: pCyl(0.055, 0.055, 0.1, 8), mat: lib.brushedMetal, localMatrix: mkLocalMat(0, 0.42, 0.15, Math.PI / 2, 0, 0) },
    ], { bodyMat: hydrantBodyMat });
  }

  if (mailboxEntries.length > 0) {
    registerInstancedKnockables('mailbox', mailboxEntries, [
      { geo: pBox(0.09, 0.88, 0.09), mat: lib.woodTrim, localMatrix: mkLocalMat(0, 0.44, 0), castShadow: true },
      { geo: pBox(0.46, 0.22, 0.28), mat: cMat(0x1d4ed8, 0.42, 0.3), localMatrix: mkLocalMat(0.04, 0.96, 0), castShadow: false },
      { geo: pCyl(0.14, 0.14, 0.46, 10), mat: cMat(0x1d4ed8, 0.42, 0.3), localMatrix: mkLocalMat(0.04, 1.07, 0, 0, 0, Math.PI / 2) },
      { geo: pBox(0.03, 0.18, 0.24), mat: cMat(0x1e40af, 0.4, 0.3), localMatrix: mkLocalMat(0.28, 0.96, 0) },
      { geo: pBox(0.03, 0.18, 0.06), mat: cMat(0xdc2626, 0.45), localMatrix: mkLocalMat(0.12, 1.15, 0.16) },
    ]);
  }

  if (trashBinEntries.length > 0) {
    registerInstancedKnockables('trash_bin', trashBinEntries, [
      { geo: pCyl(0.24, 0.2, 0.62, 10), mat: cMat(0x3f4854, 0.62, 0.32), localMatrix: mkLocalMat(0, 0.31, 0), castShadow: true },
      { geo: pCyl(0.25, 0.25, 0.06, 10), mat: lib.ironDark, localMatrix: mkLocalMat(0, 0.63, 0) },
      { geo: pSphere(0.22, 10, 6, Math.PI * 2, Math.PI * 0.5), mat: cMat(0x4b5563, 0.58, 0.32), localMatrix: mkLocalMat(0, 0.65, 0) },
    ]);
  }

  if (bollardEntries.length > 0) {
    registerInstancedKnockables('bollard', bollardEntries, [
      { geo: pCyl(0.09, 0.11, 0.68, 10), mat: lib.ironDark, localMatrix: mkLocalMat(0, 0.34, 0), castShadow: true },
      { geo: pCyl(0.095, 0.095, 0.08, 10), mat: cMat(0xfacc15, 0.4), localMatrix: mkLocalMat(0, 0.56, 0) },
      { geo: pSphere(0.09, 10, 6), mat: lib.ironDark, localMatrix: mkLocalMat(0, 0.68, 0) },
    ]);
  }

  const emitTrafficSigns = (entries: typeof trafficSignStopEntries, isStop: boolean) => {
    if (entries.length === 0) return;
    const signMat = lib.getTrafficSignMaterial(isStop);
    registerInstancedKnockables('traffic_sign', entries, [
      { geo: pCyl(0.036, 0.045, 2.35, 7), mat: lib.brushedMetal, localMatrix: mkLocalMat(0, 1.175, 0), castShadow: true },
      { geo: pPlane(0.66, 0.66), mat: signMat, localMatrix: mkLocalMat(0.04, 2.35, 0, 0, Math.PI / 2, 0), receiveShadow: false },
      { geo: pPlane(0.66, 0.66), mat: cMat(0xdbe2ea, 0.45, 0.3), localMatrix: mkLocalMat(0.015, 2.35, 0, 0, -Math.PI / 2, 0), receiveShadow: false },
    ], { isStop, signMat });
  };
  emitTrafficSigns(trafficSignStopEntries, true);
  emitTrafficSigns(trafficSignOtherEntries, false);

  if (streetSignPostEntries.length > 0) {
    registerInstancedKnockables('street_sign', streetSignPostEntries, [
      { geo: pCyl(0.04, 0.05, 2.75, 8), mat: lib.brushedMetal, localMatrix: mkLocalMat(0, 1.375, 0), castShadow: true },
    ], { woodMat: lib.brushedMetal });
  }

  if (busStopBases.length > 0) {
    const signMat = lib.getBusStopSignMaterial();
    emissiveSigns.push({ mat: signMat, dayIntensity: 0.12, nightIntensity: 1.18 });
    const windMat = lib.busStopGlass;
    const roofBlue = cMat(0x1d4ed8, 0.4, 0.3);
    const woodSlat = cMat(0x8a5630, 0.78);
    appendRigidPropsToBatcher(rigidPropBatcher, busStopBases, [
      { geo: pBox(1.18, 0.06, 1.98), mat: lib.stoneTrim, localMatrix: mkLocalMat(0, 0.03, 0) },
      { geo: pBox(0.08, 2.34, 0.08), mat: lib.darkTrim, localMatrix: mkLocalMat(-0.48, 1.18, -0.84), castShadow: true },
      { geo: pBox(0.08, 2.34, 0.08), mat: lib.darkTrim, localMatrix: mkLocalMat(-0.48, 1.18, 0.84), castShadow: true },
      { geo: pBox(0.08, 2.34, 0.08), mat: lib.darkTrim, localMatrix: mkLocalMat(0.48, 1.18, -0.84), castShadow: true },
      { geo: pBox(0.08, 2.34, 0.08), mat: lib.darkTrim, localMatrix: mkLocalMat(0.48, 1.18, 0.84), castShadow: true },
      { geo: pBox(0.04, 1.88, 1.64), mat: windMat, localMatrix: mkLocalMat(-0.48, 1.14, 0), receiveShadow: false },
      { geo: pBox(0.92, 1.88, 0.04), mat: windMat, localMatrix: mkLocalMat(0, 1.14, -0.84), receiveShadow: false },
      { geo: pBox(0.92, 1.88, 0.04), mat: windMat, localMatrix: mkLocalMat(0, 1.14, 0.84), receiveShadow: false },
      { geo: pBox(0.36, 0.06, 1.32), mat: woodSlat, localMatrix: mkLocalMat(-0.22, 0.48, 0) },
      { geo: pBox(0.06, 0.44, 0.06), mat: lib.ironDark, localMatrix: mkLocalMat(-0.22, 0.24, -0.52) },
      { geo: pBox(0.06, 0.44, 0.06), mat: lib.ironDark, localMatrix: mkLocalMat(-0.22, 0.24, 0.52) },
      { geo: pBox(1.24, 0.12, 2.08), mat: roofBlue, localMatrix: mkLocalMat(0.02, 2.38, 0, 0, 0, -0.06), castShadow: true },
      { geo: pBox(0.14, 0.36, 0.96), mat: lib.darkTrim, localMatrix: mkLocalMat(0.5, 2.58, 0) },
      { geo: pPlane(0.88, 0.3), mat: signMat, localMatrix: mkLocalMat(0.575, 2.58, 0, 0, Math.PI / 2, 0), receiveShadow: false },
      { geo: pPlane(0.88, 0.3), mat: signMat, localMatrix: mkLocalMat(0.425, 2.58, 0, 0, -Math.PI / 2, 0), receiveShadow: false },
    ]);
  }

  if (atmBases.length > 0) {
    const scrMat = lib.getAtmScreenMaterial();
    emissiveSigns.push({ mat: scrMat, dayIntensity: 0.14, nightIntensity: 1.24 });
    appendRigidPropsToBatcher(rigidPropBatcher, atmBases, [
      { geo: pBox(0.62, 1.82, 0.92), mat: cMat(0x1e3a5f, 0.42, 0.32), localMatrix: mkLocalMat(0, 0.91, 0), castShadow: true },
      { geo: pBox(0.86, 0.12, 0.98), mat: lib.darkTrim, localMatrix: mkLocalMat(0.12, 1.8, 0) },
      { geo: pBox(0.06, 0.96, 0.78), mat: cMat(0x0f172a, 0.6, 0.3), localMatrix: mkLocalMat(0.32, 1.18, 0) },
      { geo: pPlane(0.5, 0.5), mat: scrMat, localMatrix: mkLocalMat(0.355, 1.32, -0.06, 0, Math.PI / 2, 0), receiveShadow: false },
      { geo: pBox(0.18, 0.04, 0.36), mat: lib.brushedMetal, localMatrix: mkLocalMat(0.39, 0.94, -0.06, 0, 0, -0.32) },
      { geo: pBox(0.05, 0.08, 0.1), mat: cMat(0x22c55e, 0.4), localMatrix: mkLocalMat(0.34, 1.24, 0.28) },
      { geo: pBox(0.04, 0.08, 0.34), mat: lib.ironDark, localMatrix: mkLocalMat(0.34, 0.78, -0.04) },
      { geo: pBox(0.04, 0.04, 0.1), mat: lib.ironDark, localMatrix: mkLocalMat(0.34, 1.06, 0.28) },
    ]);
  }

  if (vendingBases.length > 0) {
    const vfMat = lib.getVendingFrontMaterial();
    emissiveSigns.push({ mat: vfMat, dayIntensity: 0.14, nightIntensity: 1.26 });
    appendRigidPropsToBatcher(rigidPropBatcher, vendingBases, [
      { geo: pBox(0.68, 1.88, 0.96), mat: cMat(0x991b1b, 0.4, 0.32), localMatrix: mkLocalMat(0, 0.94, 0), castShadow: true },
      { geo: pBox(0.72, 0.08, 1.0), mat: lib.darkTrim, localMatrix: mkLocalMat(0, 1.9, 0) },
      { geo: pPlane(0.64, 1.18), mat: vfMat, localMatrix: mkLocalMat(0.345, 1.2, -0.09, 0, Math.PI / 2, 0), receiveShadow: false },
      { geo: pBox(0.04, 0.42, 0.16), mat: lib.ironDark, localMatrix: mkLocalMat(0.35, 1.2, 0.35) },
      { geo: pBox(0.06, 0.28, 0.76), mat: lib.ironDark, localMatrix: mkLocalMat(0.35, 0.32, 0) },
    ]);
  }

  if (fuelPumpBases.length > 0) {
    const scrMat = lib.getFuelPumpScreenMaterial();
    emissiveSigns.push({ mat: scrMat, dayIntensity: 0.14, nightIntensity: 1.15 });
    appendRigidPropsToBatcher(rigidPropBatcher, fuelPumpBases, [
      { geo: pBox(0.56, 0.14, 0.96), mat: lib.stoneTrim, localMatrix: mkLocalMat(0, 0.07, 0) },
      { geo: pBox(0.46, 1.48, 0.78), mat: cMat(0xdc2626, 0.4, 0.25), localMatrix: mkLocalMat(0, 0.88, 0), castShadow: true },
      { geo: pBox(0.5, 0.26, 0.82), mat: lib.whiteTrim, localMatrix: mkLocalMat(0, 1.56, 0) },
      { geo: pPlane(0.56, 0.34), mat: scrMat, localMatrix: mkLocalMat(0.236, 1.2, 0, 0, Math.PI / 2, 0), receiveShadow: false },
      { geo: pPlane(0.56, 0.34), mat: scrMat, localMatrix: mkLocalMat(-0.236, 1.2, 0, 0, -Math.PI / 2, 0), receiveShadow: false },
      { geo: pCyl(0.025, 0.025, 0.85, 6), mat: lib.ironDark, localMatrix: mkLocalMat(0, 0.86, 0.44) },
      { geo: pBox(0.08, 0.18, 0.08), mat: lib.ironDark, localMatrix: mkLocalMat(0.12, 1.15, 0.42) },
    ]);
  }

  if (trafficLightBases.length > 0) {
    appendRigidPropsToBatcher(rigidPropBatcher, trafficLightBases, [
      { geo: pCyl(0.06, 0.09, 3.85, 8), mat: lib.darkTrim, localMatrix: mkLocalMat(0, 1.92, 0), castShadow: true },
      { geo: pBox(0.45, 0.08, 0.08), mat: lib.darkTrim, localMatrix: mkLocalMat(0.2, 3.65, 0) },
      { geo: pBox(0.28, 0.88, 0.28), mat: cMat(0xd99b26, 0.45, 0.32), localMatrix: mkLocalMat(0.32, 3.55, 0), castShadow: true },
      { geo: pBox(0.16, 0.03, 0.18), mat: lib.ironDark, localMatrix: mkLocalMat(0.5, 3.9, 0) },
      { geo: pBox(0.16, 0.03, 0.18), mat: lib.ironDark, localMatrix: mkLocalMat(0.5, 3.63, 0) },
      { geo: pBox(0.16, 0.03, 0.18), mat: lib.ironDark, localMatrix: mkLocalMat(0.5, 3.36, 0) },
    ]);
  }

  // Flush chunk-level rigid urban props into 1 mesh per shared material bucket
  for (const fl of rigidPropBatcher.flush()) {
    group.add(fl.mesh);
  }

  return {
    group,
    streetLights,
    streetLightBulbMat,
    streetLightSpillMat,
    streetLightSpillMeshes,
    trafficLights,
    emissiveSigns,
    waterJets,
    propMeshMap,
  };
}

function createHydrantGeyserGroup(x: number, y: number, z: number): THREE.Group {
  const geyser = new THREE.Group();
  geyser.position.set(x, y, z);
  geyser.name = 'BrokenHydrantGeyser';

  // Tapered organic pressurized vertical core jet (LatheGeometry, NOT a primitive cylinder/cone funnel!)
  const corePts: THREE.Vector2[] = [
    new THREE.Vector2(0.055, 0.0),
    new THREE.Vector2(0.088, 0.45),
    new THREE.Vector2(0.072, 1.15),
    new THREE.Vector2(0.095, 1.95),
    new THREE.Vector2(0.145, 2.55),
    new THREE.Vector2(0.04, 2.85),
  ];
  const columnMat = new THREE.MeshStandardMaterial({
    color: 0xe6f6ff,
    emissive: 0x93d5fd,
    emissiveIntensity: 0.34,
    transparent: true,
    opacity: 0.68,
    roughness: 0.16,
    metalness: 0.04,
    depthWrite: false,
  });
  if (!sharedHydrantCoreGeo) {
    sharedHydrantCoreGeo = new THREE.LatheGeometry(corePts, 10);
    sharedHydrantCoreGeo.userData.shared = true;
  }
  const column = new THREE.Mesh(sharedHydrantCoreGeo, columnMat);
  column.renderOrder = 3;
  geyser.add(column);

  // Outer irregular arcing foaming spray jets + billowing peak mist puffs (NO inverted cone!)
  const plume = new THREE.Group();
  plume.name = 'HydrantSprayPlume';
  const jetCount = 6;
  const jetMeshes: THREE.Mesh[] = [];
  const jetMat = new THREE.MeshStandardMaterial({
    color: 0xf0f9ff,
    emissive: 0xbae6fd,
    emissiveIntensity: 0.25,
    transparent: true,
    opacity: 0.56,
    roughness: 0.24,
    metalness: 0.02,
    depthWrite: false,
  });
  for (let i = 0; i < jetCount; i += 1) {
    const az = (i * Math.PI * 2) / jetCount + (i % 2) * 0.24;
    const spread = 0.72 + (i % 3) * 0.26;
    const apexY = 2.45 + ((i * 3) % 4) * 0.22;
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(Math.cos(az) * 0.05, 0.25, Math.sin(az) * 0.05),
      new THREE.Vector3(Math.cos(az) * (spread * 0.22), apexY * 0.78, Math.sin(az) * (spread * 0.22)),
      new THREE.Vector3(Math.cos(az) * (spread * 0.58), apexY, Math.sin(az) * (spread * 0.58)),
      new THREE.Vector3(Math.cos(az) * (spread * 0.92), apexY * 0.62, Math.sin(az) * (spread * 0.92)),
      new THREE.Vector3(Math.cos(az) * (spread * 1.18), 0.12, Math.sin(az) * (spread * 1.18)),
    ]);
    const tubeGeo = new THREE.TubeGeometry(curve, 12, 0.042 + (i % 2) * 0.012, 6, false);
    const jet = new THREE.Mesh(tubeGeo, jetMat.clone());
    jet.renderOrder = 3;
    plume.add(jet);
    jetMeshes.push(jet);
  }

  // Soft billowing foam puffs near peak & impact crown (pooled geometry!)
  const puffGeo = pIco(0.18, 1);
  const puffMat = new THREE.MeshStandardMaterial({
    color: 0xf8fcff,
    emissive: 0xdbeafe,
    emissiveIntensity: 0.22,
    transparent: true,
    opacity: 0.42,
    roughness: 0.65,
    depthWrite: false,
  });
  const puffOffsets: ReadonlyArray<[number, number, number, number]> = [
    [0.0, 2.68, 0.0, 1.35],
    [0.24, 2.45, 0.14, 1.0],
    [-0.22, 2.52, -0.18, 1.08],
    [0.12, 2.28, -0.26, 0.9],
    [-0.18, 2.15, 0.24, 0.85],
    [0.0, 0.34, 0.0, 1.25],
  ];
  const puffs: THREE.Mesh[] = [];
  for (const [px, py, pz, sc] of puffOffsets) {
    const puff = new THREE.Mesh(puffGeo, puffMat);
    puff.position.set(px, py, pz);
    puff.scale.set(sc * 1.1, sc * 0.82, sc);
    puff.renderOrder = 4;
    plume.add(puff);
    puffs.push(puff);
  }
  geyser.add(plume);

  // Dense parabolic water droplet bursts visible even on a single static/paused frame!
  const dropCount = 24;
  const dropGeo = pSphere(0.052, 6, 5);
  const dropMat = new THREE.MeshBasicMaterial({
    color: 0xe0f2fe,
    transparent: true,
    opacity: 0.78,
    depthWrite: false,
  });
  const droplets: THREE.Mesh[] = [];
  const dropletMeta: Array<{ az: number; speed: number; vy: number; phase: number; scale: number }> = [];
  for (let i = 0; i < dropCount; i += 1) {
    const az = (i * 2.39996) % (Math.PI * 2); // golden-angle radial scatter
    const speed = 0.65 + ((i * 7) % 11) * 0.11;
    const vy = 4.6 + ((i * 5) % 9) * 0.32;
    const phase = (i / dropCount);
    const scale = 0.72 + ((i * 3) % 5) * 0.18;
    const m = new THREE.Mesh(dropGeo, dropMat);
    m.renderOrder = 4;
    const t = phase * 0.92;
    m.position.set(
      Math.cos(az) * speed * t,
      Math.max(0.08, 0.35 + vy * t - 4.9 * t * t),
      Math.sin(az) * speed * t,
    );
    m.scale.set(scale * 0.8, scale * 1.35, scale * 0.8);
    geyser.add(m);
    droplets.push(m);
    dropletMeta.push({ az, speed, vy, phase, scale });
  }

  // Dual soft concentric splash puddle ripples (replacing flat opaque circular disc!)
  const ringMat = new THREE.MeshBasicMaterial({
    color: 0xdbeafe,
    transparent: true,
    opacity: 0.48,
    side: THREE.DoubleSide,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -3,
  });
  const ring = new THREE.Mesh(pRing(0.42, 0.56, 24), ringMat);
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.04;
  ring.renderOrder = 2;
  geyser.add(ring);

  const rippleOuterMat = new THREE.MeshBasicMaterial({
    color: 0xbfdbfe,
    transparent: true,
    opacity: 0.32,
    side: THREE.DoubleSide,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -3,
  });
  const rippleOuter = new THREE.Mesh(pRing(0.92, 1.08, 28), rippleOuterMat);
  rippleOuter.rotation.x = -Math.PI / 2;
  rippleOuter.position.y = 0.036;
  rippleOuter.renderOrder = 2;
  geyser.add(rippleOuter);

  const splashFoamMat = new THREE.MeshBasicMaterial({
    color: 0xf0f9ff,
    transparent: true,
    opacity: 0.28,
    side: THREE.DoubleSide,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -3,
  });
  const splashCore = new THREE.Mesh(pCircle(0.36, 18), splashFoamMat);
  splashCore.rotation.x = -Math.PI / 2;
  splashCore.position.y = 0.038;
  splashCore.renderOrder = 2;
  geyser.add(splashCore);

  geyser.userData = { column, plume, ring, rippleOuter, jetMeshes, puffs, droplets, dropletMeta };
  return geyser;
}

export function syncBrokenProps3D(
  streetscapes: BuiltChunkStreetscape[],
  brokenProps: ReadonlyArray<BrokenPropRecord>,
  lighting: LightingAtmosphere3D,
  simTime: number,
  paused: boolean,
): void {
  if (brokenProps.length === 0) return;
  for (const bp of brokenProps) {
    let owner: BuiltChunkStreetscape | undefined;
    for (const s of streetscapes) {
      const mesh = s.propMeshMap.get(bp.id);
      if (mesh) {
        owner = s;
        if (!mesh.userData.knockedDown) {
          mesh.userData.knockedDown = true;
          const instInfo = (mesh.userData.instancedProp ?? mesh.userData.instancedFence) as
            | {
                kind?: StreetProp['kind'];
                meshes: THREE.InstancedMesh[];
                index: number;
                pos: { x: number; y: number; z: number };
                yaw: number;
                hasExistingVisual?: boolean;
                picketMat?: THREE.Material;
                woodMat?: THREE.Material;
                signMat?: THREE.Material;
                bodyMat?: THREE.Material;
              }
            | undefined;
          if (instInfo) {
            // Hide the intact instance in-place and spawn/tilt knocked-down visual
            const zeroMat = new THREE.Matrix4().makeScale(0, 0, 0);
            for (const im of instInfo.meshes) {
              im.setMatrixAt(instInfo.index, zeroMat);
              im.instanceMatrix.needsUpdate = true;
            }
            const kKind = instInfo.kind ?? 'wood_fence';
            if (instInfo.hasExistingVisual) {
              mesh.rotation.z = bp.dirX >= 0 ? -1.25 : 1.25;
              mesh.rotation.x = bp.dirY >= 0 ? 0.5 : -0.5;
              mesh.position.y = 0.22;
            } else {
              const knocked = new THREE.Group();
              knocked.position.set(instInfo.pos.x, 0.22, instInfo.pos.z);
              knocked.rotation.y = instInfo.yaw;
              knocked.rotation.z = bp.dirX >= 0 ? -1.25 : 1.25;
              knocked.rotation.x = bp.dirY >= 0 ? 0.5 : -0.5;
              const pickMat = (im: THREE.InstancedMesh | undefined, fallbackHex: number): THREE.Material => {
                const m = im?.material;
                return m && !Array.isArray(m) ? m : new THREE.MeshBasicMaterial({ color: fallbackHex });
              };
              if (kKind === 'wood_fence' && instInfo.woodMat && instInfo.picketMat) {
                for (const px of [-0.9, 0.9]) addM(knocked, pBox(0.12, 1.08, 0.12), instInfo.woodMat, px, 0.54, 0, true);
                for (const ry of [0.3, 0.78]) addM(knocked, pBox(TILE_WORLD_SIZE * 0.96, 0.07, 0.06), instInfo.woodMat, 0, ry, 0);
                for (let pi = -3; pi <= 3; pi += 1) addM(knocked, pBox(0.14, 0.98, 0.04), instInfo.picketMat, pi * 0.24, 0.52, 0.04);
              } else if (kKind === 'fire_hydrant') {
                addM(knocked, pCyl(0.13, 0.15, 0.58, 8), instInfo.bodyMat ?? pickMat(instInfo.meshes[1], 0xc82333), 0, 0.3, 0);
              } else if (kKind === 'mailbox' || kKind === 'trash_bin' || kKind === 'bollard') {
                addM(knocked, pCyl(0.12, 0.14, 0.65, 8), pickMat(instInfo.meshes[0], 0x3f4854), 0, 0.32, 0);
              } else if (kKind === 'traffic_sign') {
                addM(knocked, pCyl(0.036, 0.045, 2.35, 7), pickMat(instInfo.meshes[0], 0x94a3b8), 0, 1.175, 0);
                if (instInfo.signMat) {
                  const pl = new THREE.Mesh(pPlane(0.66, 0.66), instInfo.signMat);
                  pl.position.set(0.04, 2.35, 0);
                  pl.rotation.y = Math.PI / 2;
                  knocked.add(pl);
                }
              }
              owner.group.add(knocked);
            }
          } else {
            mesh.rotation.z = bp.dirX >= 0 ? -1.25 : 1.25;
            mesh.rotation.x = bp.dirY >= 0 ? 0.5 : -0.5;
            mesh.position.y = 0.22;
          }
        }
      }
    }
    if (bp.kind === 'fire_hydrant') {
      const p = tileToWorld3D(bp.tx, bp.ty, 0.15);
      // Dedicated animated geyser fountain (frozen cleanly when paused === true — INV-SIM-01)
      if (owner) {
        let geysers = owner.group.userData.hydrantGeysers as Map<string, THREE.Group> | undefined;
        if (!geysers) {
          geysers = new Map<string, THREE.Group>();
          owner.group.userData.hydrantGeysers = geysers;
        }
        let geyser = geysers.get(bp.id);
        if (!geyser) {
          geyser = createHydrantGeyserGroup(p.x, p.y, p.z);
          geysers.set(bp.id, geyser);
          owner.group.add(geyser);
        }
        if (!paused) {
          const { column, plume, ring, rippleOuter, jetMeshes, puffs, droplets, dropletMeta } =
            geyser.userData as {
              column: THREE.Mesh;
              plume: THREE.Group;
              ring: THREE.Mesh;
              rippleOuter: THREE.Mesh;
              jetMeshes: THREE.Mesh[];
              puffs: THREE.Mesh[];
              droplets: THREE.Mesh[];
              dropletMeta: Array<{ az: number; speed: number; vy: number; phase: number; scale: number }>;
            };
          const pulse = 1.0 + Math.sin(simTime * 11.0) * 0.14;
          const puff = 1.0 + Math.cos(simTime * 8.5) * 0.12;
          column.scale.set(
            0.92 + Math.sin(simTime * 14.0) * 0.12,
            pulse,
            0.92 + Math.cos(simTime * 13.0) * 0.12,
          );
          plume.scale.set(puff, 0.94 + Math.sin(simTime * 9.5) * 0.1, puff);
          plume.rotation.y = simTime * 1.1;

          for (let i = 0; i < jetMeshes.length; i += 1) {
            const jm = jetMeshes[i]!;
            const jPulse = 0.88 + Math.sin(simTime * 10.5 + i * 1.7) * 0.18;
            jm.scale.set(jPulse, 0.9 + Math.cos(simTime * 9.0 + i * 1.3) * 0.12, jPulse);
            (jm.material as THREE.MeshStandardMaterial).opacity =
              0.42 + Math.sin(simTime * 12.0 + i * 2.1) * 0.16;
          }
          for (let i = 0; i < puffs.length; i += 1) {
            const pm = puffs[i]!;
            const sc = 0.86 + Math.sin(simTime * 7.5 + i * 1.4) * 0.22;
            pm.scale.set(sc * 1.12, sc * 0.82, sc);
          }
          for (let i = 0; i < droplets.length; i += 1) {
            const dm = droplets[i]!;
            const meta = dropletMeta[i]!;
            const t = ((simTime * 1.45 + meta.phase) % 1) * 0.96;
            const dX = Math.cos(meta.az) * meta.speed * t;
            const dZ = Math.sin(meta.az) * meta.speed * t;
            const dY = Math.max(0.08, 0.35 + meta.vy * t - 4.9 * t * t);
            dm.position.set(dX, dY, dZ);
          }

          const phaseA = (simTime * 1.35) % 1;
          const phaseB = (simTime * 1.35 + 0.5) % 1;
          const ringScale = 0.72 + phaseA * 1.25;
          ring.scale.set(ringScale, ringScale, 1);
          (ring.material as THREE.MeshBasicMaterial).opacity = (1 - phaseA) * 0.54;
          const outerScale = 0.65 + phaseB * 1.15;
          rippleOuter.scale.set(outerScale, outerScale, 1);
          (rippleOuter.material as THREE.MeshBasicMaterial).opacity = (1 - phaseB) * 0.38;
        }
      }
      if (!paused) {
        // Emit 3–4 larger arcing falling water droplets every frame so spray reads unmistakably
        for (let k = 0; k < 4; k += 1) {
          const ang = simTime * 9.0 + (k * Math.PI * 2) / 4;
          lighting.spawnParticle(
            p.x + Math.sin(ang) * 0.14,
            p.y + 0.55 + (k % 2) * 0.5,
            p.z + Math.cos(ang) * 0.14,
            Math.sin(ang * 1.3) * 1.55,
            4.8 + Math.abs(Math.sin(simTime * 13 + k)) * 2.2,
            Math.cos(ang * 1.1) * 1.55,
            1.4,
            0.78,
            'spray',
            { colorHex: 0xe0f2fe, opacity: 0.62 },
          );
        }
      }
    }
  }
}

function buildPropMesh(
  prop: StreetProp,
  pos: { x: number; y: number; z: number },
  lib: WorldMaterialLibrary3D,
  trafficLights: TrafficLightEntry[],
  emissiveSigns: EmissiveSignEntry[],
  waterJets: THREE.Mesh[],
): THREE.Object3D | null {
  const g = new THREE.Group();
  const yaw = isPerimeterPropKind(prop.kind)
    ? perimeterFacingToYaw(prop.facing)
    : facingToYaw(prop.facing);
  g.position.set(pos.x, pos.y, pos.z);
  g.rotation.y = yaw;

  const cMat = (hex: number, r = 0.72, m = 0.05) => lib.getColorMaterial(hex, r, m);
  // Note: local +X ALWAYS faces the road/viewer when rotated by facingToYaw(prop.facing)!

  switch (prop.kind) {

    case 'traffic_light': {
      addM(g, pCyl(0.06, 0.09, 3.85, 8), lib.darkTrim, 0, 1.92, 0, true);
      addM(g, pBox(0.45, 0.08, 0.08), lib.darkTrim, 0.2, 3.65, 0);
      addM(g, pBox(0.28, 0.88, 0.28), cMat(0xd99b26, 0.45, 0.35), 0.32, 3.55, 0, true);
      const axis: TrafficLightAxis = prop.metadata?.axis === 'ew' ? 'ew' : 'ns';
      const { redMat, yellowMat, greenMat } = lib.getTrafficLightMaterials(axis);
      for (const [oy, mat] of [
        [3.82, redMat],
        [3.55, yellowMat],
        [3.28, greenMat],
      ] as const) {
        const lens = new THREE.Mesh(pSphere(0.085, 8, 8), mat);
        lens.position.set(0.46, oy, 0);
        g.add(lens);
        // Sun visor hood above lens
        addM(g, pBox(0.16, 0.03, 0.18), lib.ironDark, 0.5, oy + 0.08, 0);
      }
      trafficLights.push({ axis, redMat, yellowMat, greenMat });
      return g;
    }

    case 'fire_hydrant': {
      addM(g, pCyl(0.19, 0.21, 0.08, 8), cMat(0x991b1b, 0.45, 0.45), 0, 0.04, 0);
      addM(g, pCyl(0.13, 0.15, 0.54, 10), cMat(0xc82333, 0.42, 0.35), 0, 0.32, 0, true);
      addM(g, pCyl(0.17, 0.17, 0.06, 10), cMat(0xdc2626, 0.4, 0.4), 0, 0.58, 0);
      const bonnet = new THREE.Mesh(pSphere(0.135, 10, 8), cMat(0xdc2626, 0.38, 0.4));
      bonnet.position.y = 0.62;
      g.add(bonnet);
      addM(g, pCyl(0.04, 0.04, 0.07, 5), lib.brushedMetal, 0, 0.76, 0);
      // Side hose nozzles
      for (const sz of [-0.15, 0.15]) {
        const nz = addM(g, pCyl(0.055, 0.055, 0.1, 8), lib.brushedMetal, 0, 0.42, sz);
        nz.rotation.x = Math.PI / 2;
      }
      return g;
    }

    case 'mailbox': {
      addM(g, pBox(0.09, 0.88, 0.09), lib.woodTrim, 0, 0.44, 0, true);
      addM(g, pBox(0.46, 0.22, 0.28), cMat(0x1d4ed8, 0.42, 0.35), 0.04, 0.96, 0, true);
      const arch = addM(g, pCyl(0.14, 0.14, 0.46, 10), cMat(0x1d4ed8, 0.42, 0.35), 0.04, 1.07, 0, true);
      arch.rotation.z = Math.PI / 2;
      // Hinged front flap (+X) & red signal flag
      addM(g, pBox(0.03, 0.18, 0.24), cMat(0x1e40af, 0.4, 0.4), 0.28, 0.96, 0);
      addM(g, pBox(0.03, 0.18, 0.06), cMat(0xdc2626, 0.45), 0.12, 1.15, 0.16);
      return g;
    }

    case 'trash_bin':
    case 'dumpster': {
      if (prop.kind === 'dumpster') {
        addM(g, pBox(0.96, 0.98, 1.48), cMat(0x2d5a3b, 0.68, 0.32), 0, 0.56, 0, true);
        // Angled plastic flip lids
        for (const sz of [-0.36, 0.36]) {
          const lid = addM(g, pBox(1.0, 0.06, 0.7), cMat(0x1f2937, 0.55), 0, 1.08, sz);
          lid.rotation.z = -0.06;
        }
        // Fork pockets & casters
        for (const sz of [-0.75, 0.75]) {
          addM(g, pBox(0.84, 0.12, 0.06), lib.ironDark, 0, 0.62, sz);
        }
        for (const [cx, cz] of [
          [-0.36, -0.58],
          [0.36, -0.58],
          [-0.36, 0.58],
          [0.36, 0.58],
        ] as const) {
          addM(g, pCyl(0.06, 0.06, 0.06, 8), lib.ironDark, cx, 0.06, cz).rotation.x = Math.PI / 2;
        }
      } else {
        addM(g, pCyl(0.24, 0.2, 0.62, 10), cMat(0x3f4854, 0.62, 0.42), 0, 0.31, 0, true);
        addM(g, pCyl(0.25, 0.25, 0.06, 10), lib.ironDark, 0, 0.63, 0);
        const hood = new THREE.Mesh(pSphere(0.22, 10, 6, Math.PI * 2, Math.PI * 0.5), cMat(0x4b5563, 0.58, 0.42));
        hood.position.y = 0.65;
        g.add(hood);
      }
      return g;
    }

    case 'bench': {
      // Cast-iron side frames & armrests (front faces +X!)
      for (const sz of [-0.62, 0.62]) {
        addM(g, pBox(0.46, 0.06, 0.06), lib.ironDark, 0, 0.42, sz);
        addM(g, pBox(0.06, 0.42, 0.06), lib.ironDark, 0.18, 0.21, sz, true);
        addM(g, pBox(0.06, 0.86, 0.06), lib.ironDark, -0.2, 0.43, sz, true);
        addM(g, pBox(0.44, 0.05, 0.05), lib.ironDark, -0.02, 0.64, sz);
      }
      // 4 spaced beveled wooden seat slats + 3 backrest slats
      for (let i = 0; i < 4; i += 1) {
        addM(g, pBox(0.1, 0.04, 1.48), cMat(0x8a5630, 0.8), -0.14 + i * 0.115, 0.46, 0, true);
      }
      for (let i = 0; i < 3; i += 1) {
        addM(g, pBox(0.04, 0.11, 1.48), cMat(0x7c4b27, 0.82), -0.22, 0.62 + i * 0.14, 0, true);
      }
      return g;
    }

    case 'bus_stop': {
      // Shift shelter 0.18m back from curb (-X local) so passing/parked cars & chase cams never clip the glass edge
      g.position.x -= Math.cos(yaw) * 0.18;
      g.position.z += Math.sin(yaw) * 0.18;
      const batch = new MaterialGeometryBatcher();
      const bm = new THREE.Matrix4();
      const addB = (w: number, h: number, d: number, mat: THREE.Material, x: number, y: number, z: number, cast = false, rz = 0) => {
        composeBoxMatrix(bm, x, y, z, 0, 0, rz);
        batch.appendBoxFaces({ w, h, d, matrix: bm, materials: mat, cutaway: false, castShadow: cast, receiveShadow: true });
      };
      addB(1.18, 0.06, 1.98, lib.stoneTrim, 0, 0.03, 0);
      for (const [px, pz] of [[-0.48, -0.84], [-0.48, 0.84], [0.48, -0.84], [0.48, 0.84]] as const) {
        addB(0.08, 2.34, 0.08, lib.darkTrim, px, 1.18, pz, true);
      }
      const windMat = lib.busStopGlass;
      addB(0.04, 1.88, 1.64, windMat, -0.48, 1.14, 0);
      addB(0.92, 1.88, 0.04, windMat, 0, 1.14, -0.84);
      addB(0.92, 1.88, 0.04, windMat, 0, 1.14, 0.84);
      addB(0.36, 0.06, 1.32, cMat(0x8a5630, 0.78), -0.22, 0.48, 0, true);
      addB(0.06, 0.44, 0.06, lib.ironDark, -0.22, 0.24, -0.52);
      addB(0.06, 0.44, 0.06, lib.ironDark, -0.22, 0.24, 0.52);
      addB(1.24, 0.12, 2.08, cMat(0x1d4ed8, 0.38, 0.35), 0.02, 2.38, 0, true, -0.06);
      addB(0.14, 0.36, 0.96, lib.darkTrim, 0.5, 2.58, 0, true);
      for (const flushed of batch.flush()) {
        g.add(flushed.mesh);
      }
      const signMat = lib.getBusStopSignMaterial();
      emissiveSigns.push({ mat: signMat, dayIntensity: 0.12, nightIntensity: 1.18 });
      const sFront = new THREE.Mesh(pPlane(0.88, 0.3), signMat);
      sFront.position.set(0.575, 2.58, 0);
      sFront.rotation.y = Math.PI / 2;
      const sBack = new THREE.Mesh(pPlane(0.88, 0.3), signMat);
      sBack.position.set(0.425, 2.58, 0);
      sBack.rotation.y = -Math.PI / 2;
      g.add(sFront, sBack);
      return g;
    }

    case 'atm': {
      // Steel kiosk cabinet + dark recessed hood + FRONT-ONLY glowing screen + keypad + card slot + dispenser
      addM(g, pBox(0.62, 1.82, 0.92), cMat(0x1e3a5f, 0.42, 0.38), 0, 0.91, 0, true);
      // Top weather hood overhanging +X
      addM(g, pBox(0.86, 0.12, 0.98), lib.darkTrim, 0.12, 1.8, 0, true);
      // Recessed dark surround bezel on +X face
      addM(g, pBox(0.06, 0.96, 0.78), cMat(0x0f172a, 0.6, 0.3), 0.32, 1.18, 0);
      const scrMat = lib.getAtmScreenMaterial();
      emissiveSigns.push({ mat: scrMat, dayIntensity: 0.14, nightIntensity: 1.24 });
      const scr = new THREE.Mesh(pPlane(0.5, 0.5), scrMat);
      scr.position.set(0.355, 1.32, -0.06);
      scr.rotation.y = Math.PI / 2;
      g.add(scr);
      // Tilted metallic keypad deck
      const kp = addM(g, pBox(0.18, 0.04, 0.36), lib.brushedMetal, 0.39, 0.94, -0.06);
      kp.rotation.z = -0.32;
      // Green card reader slot + cash shutter + receipt slot
      addM(g, pBox(0.05, 0.08, 0.1), cMat(0x22c55e, 0.35), 0.34, 1.24, 0.28);
      addM(g, pBox(0.04, 0.08, 0.34), lib.ironDark, 0.34, 0.78, -0.04);
      addM(g, pBox(0.04, 0.04, 0.1), lib.ironDark, 0.34, 1.06, 0.28);
      return g;
    }

    case 'vending_machine': {
      addM(g, pBox(0.68, 1.88, 0.96), cMat(0x991b1b, 0.38, 0.35), 0, 0.94, 0, true);
      addM(g, pBox(0.72, 0.08, 1.0), lib.darkTrim, 0, 1.9, 0);
      // Lit glass front stocked rows (ONLY on +X front!)
      const vfMat = lib.getVendingFrontMaterial();
      emissiveSigns.push({ mat: vfMat, dayIntensity: 0.14, nightIntensity: 1.26 });
      const frontWin = new THREE.Mesh(pPlane(0.64, 1.18), vfMat);
      frontWin.position.set(0.345, 1.2, -0.09);
      frontWin.rotation.y = Math.PI / 2;
      g.add(frontWin);
      // Coin bezel + digital strip
      addM(g, pBox(0.04, 0.42, 0.16), lib.ironDark, 0.35, 1.2, 0.35);
      // Push-flap pickup bin
      addM(g, pBox(0.06, 0.28, 0.76), lib.ironDark, 0.35, 0.32, 0);
      return g;
    }

    case 'fuel_pump': {
      addM(g, pBox(0.56, 0.14, 0.96), lib.stoneTrim, 0, 0.07, 0);
      addM(g, pBox(0.46, 1.48, 0.78), cMat(0xdc2626, 0.38, 0.25), 0, 0.88, 0, true);
      addM(g, pBox(0.5, 0.26, 0.82), lib.whiteTrim, 0, 1.56, 0);
      const scrMat = lib.getFuelPumpScreenMaterial();
      emissiveSigns.push({ mat: scrMat, dayIntensity: 0.14, nightIntensity: 1.15 });
      for (const sd of [-1, 1]) {
        const s = new THREE.Mesh(pPlane(0.56, 0.34), scrMat);
        s.position.set(sd * 0.236, 1.2, 0);
        s.rotation.y = sd > 0 ? Math.PI / 2 : -Math.PI / 2;
        g.add(s);
      }
      // Coiled hose + nozzle on side
      addM(g, pCyl(0.025, 0.025, 0.85, 6), lib.ironDark, 0, 0.86, 0.44);
      addM(g, pBox(0.08, 0.18, 0.08), lib.ironDark, 0.12, 1.15, 0.42);
      return g;
    }

    case 'street_sign': {
      addM(g, pCyl(0.04, 0.05, 2.75, 8), lib.brushedMetal, 0, 1.375, 0, true);
      const streetName = String(prop.metadata?.streetName ?? prop.label ?? 'Rua');
      const sTex = lib.getStreetSignTexture(streetName);
      const bladeMat = new THREE.MeshStandardMaterial({ map: sTex, roughness: 0.36, metalness: 0.15 });
      const b1 = new THREE.Mesh(pBox(0.96, 0.24, 0.05), bladeMat);
      b1.position.set(0, 2.62, 0);
      const b2 = new THREE.Mesh(pBox(0.05, 0.24, 0.96), bladeMat);
      b2.position.set(0, 2.38, 0);
      g.add(b1, b2);
      return g;
    }

    case 'traffic_sign': {
      const isStop = prop.metadata?.signType === 'stop';
      addM(g, pCyl(0.036, 0.045, 2.35, 7), lib.brushedMetal, 0, 1.175, 0, true);
      const signMat = lib.getTrafficSignMaterial(isStop);
      const plate = new THREE.Mesh(pPlane(0.66, 0.66), signMat);
      plate.position.set(0.04, 2.35, 0);
      plate.rotation.y = Math.PI / 2;
      const backPlate = new THREE.Mesh(pPlane(0.66, 0.66), cMat(0xdbe2ea, 0.4, 0.5));
      backPlate.position.set(0.015, 2.35, 0);
      backPlate.rotation.y = -Math.PI / 2;
      g.add(plate, backPlate);
      return g;
    }

    case 'welcome_sign': {
      const subtitle = String(prop.metadata?.subtitle ?? '');
      const bg = prop.cityId === 'serra_verde' ? 0x2f4d36 : prop.cityId === 'porto_sol' ? 0x1e3a5f : 0x6b3a24;
      const wTex = lib.getWelcomeSignTexture(prop.label, subtitle, bg);
      // Stone flowerbed base + twin timber posts + peaked cap + readable sign
      addM(g, pBox(0.42, 0.24, 1.56), lib.stoneTrim, 0, 0.12, 0);
      for (const oz of [-0.62, 0.62]) {
        addM(g, pBox(0.12, 2.05, 0.12), lib.woodTrim, 0, 1.025, oz, true);
      }
      addM(g, pBox(0.16, 0.84, 1.38), lib.woodTrim, 0, 1.52, 0, true);
      const wMat = new THREE.MeshStandardMaterial({ map: wTex, roughness: 0.42 });
      for (const sd of [-1, 1]) {
        const f = new THREE.Mesh(pPlane(1.28, 0.72), wMat);
        f.position.set(sd * 0.086, 1.52, 0);
        f.rotation.y = sd > 0 ? Math.PI / 2 : -Math.PI / 2;
        f.receiveShadow = true;
        g.add(f);
      }
      const cap = new THREE.Mesh(pCone(0.95, 0.36, 4), lib.cedarTimber);
      cap.scale.set(0.42, 1, 1.25);
      cap.rotation.y = Math.PI / 4;
      cap.position.set(0, 2.16, 0);
      g.add(cap);
      return g;
    }

    case 'notice_board': {
      const title = String(prop.metadata?.title ?? prop.label);
      const notices = [
        String(prop.metadata?.notice1 ?? 'Eventos comunitários'),
        String(prop.metadata?.notice2 ?? 'Horários locais'),
        String(prop.metadata?.notice3 ?? 'Aviso da cidade'),
      ];
      const nTex = lib.getNoticeBoardTexture(title, notices);
      for (const oz of [-0.56, 0.56]) {
        addM(g, pBox(0.1, 2.0, 0.1), lib.woodTrim, 0, 1.0, oz, true);
      }
      addM(g, pBox(0.14, 0.9, 1.28), lib.woodTrim, 0, 1.48, 0, true);
      const nMat = new THREE.MeshStandardMaterial({ map: nTex, roughness: 0.65 });
      const front = new THREE.Mesh(pPlane(1.16, 0.76), nMat);
      front.position.set(0.075, 1.48, 0);
      front.rotation.y = Math.PI / 2;
      front.receiveShadow = true;
      const back = new THREE.Mesh(pPlane(1.16, 0.76), nMat);
      back.position.set(-0.075, 1.48, 0);
      back.rotation.y = -Math.PI / 2;
      back.receiveShadow = true;
      g.add(front, back);
      addM(g, pBox(0.42, 0.1, 1.44), lib.cedarTimber, 0, 2.02, 0, true);
      return g;
    }

    case 'power_pole': {
      addM(g, pCyl(0.08, 0.13, 5.9, 8), cMat(0x5b4230, 0.92), 0, 2.95, 0, true);
      addM(g, pBox(0.12, 0.12, 1.9), lib.cedarTimber, 0, 5.38, 0);
      // Diagonal steel braces
      for (const oz of [-0.42, 0.42]) {
        const br = addM(g, pBox(0.04, 0.04, 0.56), lib.ironDark, 0, 5.16, oz);
        br.rotation.x = oz > 0 ? 0.68 : -0.68;
      }
      // Ceramic bell insulators + cylindrical transformer
      for (const oz of [-0.78, 0, 0.78]) {
        addM(g, pCyl(0.055, 0.065, 0.16, 7), cMat(0xdbe2ea, 0.25, 0.2), 0, 5.52, oz);
      }
      addM(g, pCyl(0.24, 0.24, 0.62, 10), cMat(0x64748b, 0.55, 0.45), 0.28, 4.45, 0, true);
      return g;
    }

    case 'bike_rack': {
      addM(g, pBox(0.48, 0.04, 1.18), lib.darkTrim, 0, 0.02, 0);
      for (const oz of [-0.38, 0, 0.38]) {
        addM(g, pCyl(0.025, 0.025, 0.68, 7), lib.brushedMetal, -0.16, 0.36, oz);
        addM(g, pCyl(0.025, 0.025, 0.68, 7), lib.brushedMetal, 0.16, 0.36, oz);
        const top = addM(g, pCyl(0.025, 0.025, 0.34, 7), lib.brushedMetal, 0, 0.7, oz);
        top.rotation.z = Math.PI / 2;
      }
      return g;
    }

    case 'bollard': {
      addM(g, pCyl(0.09, 0.11, 0.68, 10), lib.ironDark, 0, 0.34, 0, true);
      addM(g, pCyl(0.095, 0.095, 0.08, 10), cMat(0xfacc15, 0.35), 0, 0.56, 0);
      const dome = new THREE.Mesh(pSphere(0.09, 10, 6), lib.ironDark);
      dome.position.y = 0.68;
      g.add(dome);
      return g;
    }

    case 'water_fountain': {
      addM(g, pCyl(0.16, 0.2, 0.85, 10), lib.stoneTrim, 0, 0.425, 0, true);
      addM(g, pCyl(0.24, 0.18, 0.12, 12), lib.brushedMetal, 0, 0.88, 0);
      addM(g, pCyl(0.02, 0.02, 0.12, 6), lib.brushedMetal, 0.12, 0.98, 0).rotation.z = -0.5;
      return g;
    }

    case 'wood_fence': {
      // Multi-part picket fence batched to 2 meshes per panel (remains individually knockable!)
      const batch = new MaterialGeometryBatcher();
      const bm = new THREE.Matrix4();
      const picketMat = cMat(0x9a6d45, 0.84);
      for (const px of [-0.9, 0.9]) {
        composeBoxMatrix(bm, px, 0.54, 0);
        batch.appendBoxFaces({ w: 0.12, h: 1.08, d: 0.12, matrix: bm, materials: lib.woodTrim, cutaway: false, castShadow: true, receiveShadow: true });
      }
      for (const ry of [0.3, 0.78]) {
        composeBoxMatrix(bm, 0, ry, 0);
        batch.appendBoxFaces({ w: TILE_WORLD_SIZE * 0.96, h: 0.07, d: 0.06, matrix: bm, materials: lib.woodTrim, cutaway: false, castShadow: false, receiveShadow: true });
      }
      for (let i = -3; i <= 3; i += 1) {
        composeBoxMatrix(bm, i * 0.24, 0.52, 0.04);
        batch.appendBoxFaces({ w: 0.14, h: 0.98, d: 0.04, matrix: bm, materials: picketMat, cutaway: false, castShadow: true, receiveShadow: true });
      }
      for (const flushed of batch.flush()) {
        g.add(flushed.mesh);
      }
      return g;
    }

    case 'planter': {
      addM(g, pBox(0.96, 0.48, 0.96), lib.stoneTrim, 0, 0.24, 0, true);
      addM(g, pBox(1.04, 0.08, 1.04), lib.stoneTrim, 0, 0.5, 0);
      addM(g, pBox(0.84, 0.06, 0.84), cMat(0x3e2d1e, 0.96), 0, 0.52, 0);
      const leafMat = lib.untexturedVertexColor;
      const flowerColors = [0xf2ead9, 0xc97b68, 0x9c8cb8, 0xd9a84e];
      for (let i = 0; i < 3; i += 1) {
        const a = (i / 3) * Math.PI * 2 + 0.35;
        const mx = Math.cos(a) * 0.16;
        const mz = Math.sin(a) * 0.16;
        const mRad = i === 0 ? 0.22 : 0.19;
        const mY = i === 0 ? 0.65 : 0.62;
        const b = new THREE.Mesh(pBushMound(mRad, 1), leafMat);
        b.position.set(mx, mY, mz);
        b.rotation.y = a;
        g.add(b);
        const fMat = cMat(flowerColors[i % flowerColors.length]!, 0.84);
        for (const [bx, bz] of [
          [-0.075, 0.038],
          [0.062, -0.048],
          [0.012, 0.064],
        ] as const) {
          const nx = bx / (mRad * 1.18);
          const nz = bz / (mRad * 1.06);
          const surfY = mRad * 0.76 * Math.sqrt(Math.max(0.25, 1 - nx * nx - nz * nz)) - 0.008;
          const f = new THREE.Mesh(pBlossomBud(0.024), fMat);
          f.position.set(mx + bx, mY + surfY, mz + bz);
          f.rotation.set(nz * 0.65, a, -nx * 0.65);
          g.add(f);
        }
      }
      return g;
    }

    case 'gazebo': {
      const batch = new MaterialGeometryBatcher();
      batch.appendGeometry({ geometry: pCyl(1.82, 1.9, 0.28, 8), material: lib.woodTrim, matrix: mkLocalMat(0, 0.14, 0), cutaway: false, castShadow: true, receiveShadow: true });
      for (let i = 0; i < 8; i += 1) {
        const a = (i / 8) * Math.PI * 2;
        batch.appendGeometry({ geometry: pCyl(0.07, 0.08, 2.55, 7), material: lib.whiteTrim, matrix: mkLocalMat(Math.cos(a) * 1.54, 1.54, Math.sin(a) * 1.54), cutaway: false, castShadow: true, receiveShadow: true });
        const nextA = ((i + 1) / 8) * Math.PI * 2;
        if (i !== 2) {
          const mx = (Math.cos(a) + Math.cos(nextA)) * 0.77;
          const mz = (Math.sin(a) + Math.sin(nextA)) * 0.77;
          batch.appendBoxFaces({ w: 1.18, h: 0.08, d: 0.08, matrix: mkLocalMat(mx, 0.96, mz, 0, -(a + nextA) * 0.5 + Math.PI / 2, 0), materials: lib.whiteTrim, cutaway: false, castShadow: false, receiveShadow: true });
        }
      }
      batch.appendGeometry({ geometry: pCone(2.12, 1.35, 8), material: lib.getRoofMaterial('terracotta', 0x8c4a32), matrix: mkLocalMat(0, 3.45, 0), cutaway: false, castShadow: true, receiveShadow: true });
      batch.appendGeometry({ geometry: pCyl(0.04, 0.08, 0.38, 6), material: lib.darkTrim, matrix: mkLocalMat(0, 4.24, 0), cutaway: false, castShadow: false, receiveShadow: true });
      for (const fl of batch.flush()) g.add(fl.mesh);
      return g;
    }

    case 'fountain': {
      const batch = new MaterialGeometryBatcher();
      batch.appendGeometry({ geometry: pCyl(1.36, 1.48, 0.52, 16), material: lib.stoneTrim, matrix: mkLocalMat(0, 0.26, 0), cutaway: false, castShadow: true, receiveShadow: true });
      batch.appendGeometry({ geometry: pCyl(1.18, 1.18, 0.08, 16), material: lib.water, matrix: mkLocalMat(0, 0.48, 0), cutaway: false, castShadow: false, receiveShadow: true });
      batch.appendGeometry({ geometry: pCyl(0.28, 0.38, 0.9, 12), material: lib.stoneTrim, matrix: mkLocalMat(0, 0.72, 0), cutaway: false, castShadow: true, receiveShadow: true });
      batch.appendGeometry({ geometry: pCyl(0.68, 0.46, 0.24, 14), material: lib.stoneTrim, matrix: mkLocalMat(0, 1.18, 0), cutaway: false, castShadow: true, receiveShadow: true });
      batch.appendGeometry({ geometry: pCyl(0.58, 0.58, 0.06, 14), material: lib.water, matrix: mkLocalMat(0, 1.28, 0), cutaway: false, castShadow: false, receiveShadow: true });
      for (const fl of batch.flush()) g.add(fl.mesh);
      const jet = new THREE.Mesh(
        pCone(0.22, 0.95, 10),
        getSharedFountainJetMaterial(),
      );
      jet.position.y = 1.65;
      g.add(jet);
      waterJets.push(jet);
      return g;
    }

    case 'pond': {
      const batch = new MaterialGeometryBatcher();
      batch.appendGeometry({ geometry: pCyl(1.62, 1.62, 0.08, 18), material: lib.water, matrix: mkLocalMat(0, 0.02, 0), cutaway: false, castShadow: false, receiveShadow: true });
      const sm = new THREE.Matrix4();
      for (let i = 0; i < 12; i += 1) {
        const a = (i / 12) * Math.PI * 2;
        const r = 1.56 + (i % 2) * 0.14;
        composeBoxMatrix(sm, Math.cos(a) * r, 0.06, Math.sin(a) * r, 0, 0, 0, 1.2, 0.55, 1.0);
        batch.appendGeometry({ geometry: pIco(0.24 + (i % 3) * 0.08, 0), material: lib.stoneTrim, matrix: sm, cutaway: false, castShadow: false, receiveShadow: true });
      }
      const padMat = cMat(0x3f7b38, 0.72);
      for (const [lx, lz] of [[-0.45, 0.32], [0.52, -0.25], [-0.18, -0.68]] as const) {
        batch.appendGeometry({ geometry: pCyl(0.22, 0.22, 0.025, 9), material: padMat, matrix: mkLocalMat(lx, 0.07, lz), cutaway: false, castShadow: false, receiveShadow: true });
      }
      for (const fl of batch.flush()) g.add(fl.mesh);
      return g;
    }

    default:
      return null;
  }
}

export function updateStreetscapeAtmosphere(
  built: BuiltChunkStreetscape[],
  elapsedMinutes: number,
  simTime: number,
  lightsOnFactor: number,
): void {
  const f = Math.max(0, Math.min(1, lightsOnFactor));
  const showSpill = f > 0.02;
  for (const b of built) {
    if (b.streetLightBulbMat) {
      b.streetLightBulbMat.emissiveIntensity = 0.1 + f * 1.48;
    }
    if (b.streetLightSpillMat) {
      b.streetLightSpillMat.opacity = f * 0.16;
    }
    for (const m of b.streetLightSpillMeshes) {
      m.visible = showSpill;
    }
    for (const tl of b.trafficLights) {
      const phase = getTrafficLightPhase(elapsedMinutes, tl.axis);
      tl.redMat.emissiveIntensity = phase === 'red' ? 2.0 : 0.05;
      tl.yellowMat.emissiveIntensity = phase === 'yellow' ? 2.0 : 0.05;
      tl.greenMat.emissiveIntensity = phase === 'green' ? 2.0 : 0.05;
    }
    for (const es of b.emissiveSigns) {
      es.mat.emissiveIntensity = es.dayIntensity + f * (es.nightIntensity - es.dayIntensity);
    }
    for (let i = 0; i < b.waterJets.length; i += 1) {
      const j = b.waterJets[i]!;
      const pulse = 0.88 + Math.sin(simTime * 6.0 + i) * 0.14;
      j.scale.set(pulse, pulse, pulse);
    }
  }
}
