import * as THREE from 'three';

export interface GeometryBucketEntry {
  material: THREE.Material;
  cutaway: boolean;
  castShadow: boolean;
  receiveShadow: boolean;
  positions: number[];
  normals: number[];
  uvs: number[];
  uv1s: number[];
  indices: number[];
}

export class MaterialGeometryBatcher {
  private readonly buckets = new Map<string, GeometryBucketEntry>();
  private readonly matIds = new WeakMap<THREE.Material, number>();
  private nextMatId = 1;
  private nonCutawayTarget: MaterialGeometryBatcher | null = null;

  public setNonCutawayTarget(target: MaterialGeometryBatcher | null): void {
    this.nonCutawayTarget = target === this ? null : target;
  }

  private readonly tmpPos = new THREE.Vector3();
  private readonly tmpNrm = new THREE.Vector3();
  private readonly tmpNormalMat = new THREE.Matrix3();

  private getBucket(
    material: THREE.Material,
    cutaway: boolean,
    castShadow: boolean,
    receiveShadow: boolean,
  ): GeometryBucketEntry {
    let mid = this.matIds.get(material);
    if (mid === undefined) {
      mid = this.nextMatId++;
      this.matIds.set(material, mid);
    }
    const key = `${mid}:${cutaway ? 1 : 0}:${castShadow ? 1 : 0}:${receiveShadow ? 1 : 0}`;
    let entry = this.buckets.get(key);
    if (!entry) {
      entry = {
        material,
        cutaway,
        castShadow,
        receiveShadow,
        positions: [],
        normals: [],
        uvs: [],
        uv1s: [],
        indices: [],
      };
      this.buckets.set(key, entry);
    }
    return entry;
  }

  /**
   * Appends each face of a BoxGeometry directly into its corresponding single-material
   * bucket, preserving exact Three.js world-space UVs (`uv` and `uv1`), normals, and
   * FrontSide winding without emitting 6-material arrays or draw-element groups.
   */
  public appendBoxFaces(params: {
    w: number;
    h: number;
    d: number;
    uvScale?: number;
    uvOffsetU?: number;
    uvOffsetV?: number;
    matrix: THREE.Matrix4;
    /** Face order: [+X, -X, +Y, -Y, +Z, -Z] */
    materials: ReadonlyArray<THREE.Material> | THREE.Material;
    cutaway: boolean;
    castShadow: boolean;
    receiveShadow: boolean;
  }): void {
    if (!params.cutaway && this.nonCutawayTarget) {
      this.nonCutawayTarget.appendBoxFaces(params);
      return;
    }
    const {
      w,
      h,
      d,
      uvScale = 0.42,
      uvOffsetU = 0,
      uvOffsetV = 0,
      matrix,
      materials,
      cutaway,
      castShadow,
      receiveShadow,
    } = params;

    const hw = w * 0.5;
    const hh = h * 0.5;
    const hd = d * 0.5;

    this.tmpNormalMat.getNormalMatrix(matrix);

    // Each face: 4 CCW corners looking from outside (+normal), face normal, physical UV span (fw, fh)
    const faces: ReadonlyArray<{
      mat: THREE.Material;
      n: [number, number, number];
      verts: ReadonlyArray<[number, number, number, number, number]>;
      fw: number;
      fh: number;
    }> = [
      // +X
      {
        mat: Array.isArray(materials) ? materials[0]! : materials,
        n: [1, 0, 0],
        fw: d,
        fh: h,
        verts: [
          [hw, hh, hd, 0, 1],
          [hw, -hh, hd, 0, 0],
          [hw, -hh, -hd, 1, 0],
          [hw, hh, -hd, 1, 1],
        ],
      },
      // -X
      {
        mat: Array.isArray(materials) ? materials[1]! : materials,
        n: [-1, 0, 0],
        fw: d,
        fh: h,
        verts: [
          [-hw, hh, -hd, 0, 1],
          [-hw, -hh, -hd, 0, 0],
          [-hw, -hh, hd, 1, 0],
          [-hw, hh, hd, 1, 1],
        ],
      },
      // +Y
      {
        mat: Array.isArray(materials) ? materials[2]! : materials,
        n: [0, 1, 0],
        fw: w,
        fh: d,
        verts: [
          [-hw, hh, -hd, 0, 1],
          [-hw, hh, hd, 0, 0],
          [hw, hh, hd, 1, 0],
          [hw, hh, -hd, 1, 1],
        ],
      },
      // -Y
      {
        mat: Array.isArray(materials) ? materials[3]! : materials,
        n: [0, -1, 0],
        fw: w,
        fh: d,
        verts: [
          [-hw, -hh, hd, 0, 1],
          [-hw, -hh, -hd, 0, 0],
          [hw, -hh, -hd, 1, 0],
          [hw, -hh, hd, 1, 1],
        ],
      },
      // +Z
      {
        mat: Array.isArray(materials) ? materials[4]! : materials,
        n: [0, 0, 1],
        fw: w,
        fh: h,
        verts: [
          [-hw, hh, hd, 0, 1],
          [-hw, -hh, hd, 0, 0],
          [hw, -hh, hd, 1, 0],
          [hw, hh, hd, 1, 1],
        ],
      },
      // -Z
      {
        mat: Array.isArray(materials) ? materials[5]! : materials,
        n: [0, 0, -1],
        fw: w,
        fh: h,
        verts: [
          [hw, hh, -hd, 0, 1],
          [hw, -hh, -hd, 0, 0],
          [-hw, -hh, -hd, 1, 0],
          [-hw, hh, -hd, 1, 1],
        ],
      },
    ];

    for (let f = 0; f < 6; f += 1) {
      const face = faces[f]!;
      const bucket = this.getBucket(face.mat, cutaway, castShadow, receiveShadow);
      const baseIndex = bucket.positions.length / 3;

      this.tmpNrm.set(face.n[0], face.n[1], face.n[2]).applyMatrix3(this.tmpNormalMat).normalize();
      for (let v = 0; v < 4; v += 1) {
        const [vx, vy, vz, u0, v0] = face.verts[v]!;
        this.tmpPos.set(vx, vy, vz).applyMatrix4(matrix);
        bucket.positions.push(this.tmpPos.x, this.tmpPos.y, this.tmpPos.z);
        bucket.normals.push(this.tmpNrm.x, this.tmpNrm.y, this.tmpNrm.z);
        const u = u0 * face.fw * uvScale + uvOffsetU;
        const vv = v0 * face.fh * uvScale + uvOffsetV;
        bucket.uvs.push(u, vv);
        bucket.uv1s.push(u, vv);
      }

      bucket.indices.push(
        baseIndex,
        baseIndex + 1,
        baseIndex + 2,
        baseIndex,
        baseIndex + 2,
        baseIndex + 3,
      );
    }
  }

  /**
   * Appends any indexed or non-indexed BufferGeometry (disposing temporary geo if requested)
   * transformed by `matrix` into its single-material bucket.
   */
  public appendGeometry(params: {
    geometry: THREE.BufferGeometry;
    material: THREE.Material;
    matrix?: THREE.Matrix4;
    cutaway: boolean;
    castShadow: boolean;
    receiveShadow: boolean;
    disposeSource?: boolean;
  }): void {
    if (!params.cutaway && this.nonCutawayTarget) {
      this.nonCutawayTarget.appendGeometry(params);
      return;
    }
    const {
      geometry,
      material,
      matrix,
      cutaway,
      castShadow,
      receiveShadow,
      disposeSource = false,
    } = params;

    const posAttr = geometry.getAttribute('position') as THREE.BufferAttribute | undefined;
    if (!posAttr || posAttr.count === 0) {
      if (disposeSource && geometry.userData?.shared !== true) geometry.dispose();
      return;
    }
    let nrmAttr = geometry.getAttribute('normal') as THREE.BufferAttribute | undefined;
    if (!nrmAttr) {
      geometry.computeVertexNormals();
      nrmAttr = geometry.getAttribute('normal') as THREE.BufferAttribute | undefined;
    }
    const uvAttr = geometry.getAttribute('uv') as THREE.BufferAttribute | undefined;
    const uv1Attr = geometry.getAttribute('uv1') as THREE.BufferAttribute | undefined;
    const idxAttr = geometry.getIndex();

    const bucket = this.getBucket(material, cutaway, castShadow, receiveShadow);
    const baseIndex = bucket.positions.length / 3;

    if (matrix) {
      this.tmpNormalMat.getNormalMatrix(matrix);
    }

    for (let i = 0; i < posAttr.count; i += 1) {
      this.tmpPos.set(posAttr.getX(i), posAttr.getY(i), posAttr.getZ(i));
      if (matrix) this.tmpPos.applyMatrix4(matrix);
      bucket.positions.push(this.tmpPos.x, this.tmpPos.y, this.tmpPos.z);

      if (nrmAttr) {
        this.tmpNrm.set(nrmAttr.getX(i), nrmAttr.getY(i), nrmAttr.getZ(i));
        if (matrix) this.tmpNrm.applyMatrix3(this.tmpNormalMat).normalize();
        bucket.normals.push(this.tmpNrm.x, this.tmpNrm.y, this.tmpNrm.z);
      } else {
        bucket.normals.push(0, 1, 0);
      }

      const u = uvAttr ? uvAttr.getX(i) : 0;
      const v = uvAttr ? uvAttr.getY(i) : 0;
      bucket.uvs.push(u, v);
      bucket.uv1s.push(uv1Attr ? uv1Attr.getX(i) : u, uv1Attr ? uv1Attr.getY(i) : v);
    }

    if (idxAttr) {
      for (let i = 0; i < idxAttr.count; i += 1) {
        bucket.indices.push(baseIndex + idxAttr.getX(i));
      }
    } else {
      for (let i = 0; i < posAttr.count; i += 1) {
        bucket.indices.push(baseIndex + i);
      }
    }

    if (disposeSource && geometry.userData?.shared !== true) {
      geometry.dispose();
    }
  }

  /**
   * Builds one single-material THREE.Mesh per bucket (zero geometry groups!).
   */
  public flush(): Array<{ mesh: THREE.Mesh; cutaway: boolean }> {
    const out: Array<{ mesh: THREE.Mesh; cutaway: boolean }> = [];
    for (const b of this.buckets.values()) {
      if (b.indices.length === 0) continue;
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(b.positions, 3));
      geo.setAttribute('normal', new THREE.Float32BufferAttribute(b.normals, 3));
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(b.uvs, 2));
      geo.setAttribute('uv1', new THREE.Float32BufferAttribute(b.uv1s, 2));
      geo.setIndex(b.indices);
      geo.computeBoundingBox();
      geo.computeBoundingSphere();

      const mesh = new THREE.Mesh(geo, b.material);
      mesh.castShadow = b.castShadow;
      mesh.receiveShadow = b.receiveShadow;
      out.push({ mesh, cutaway: b.cutaway });
    }
    this.buckets.clear();
    return out;
  }
}

const SCRATCH_POS = new THREE.Vector3();
const SCRATCH_QUAT = new THREE.Quaternion();
const SCRATCH_SCALE = new THREE.Vector3(1, 1, 1);
const SCRATCH_EULER = new THREE.Euler(0, 0, 0, 'YXZ');

export function composeBoxMatrix(
  out: THREE.Matrix4,
  x: number,
  y: number,
  z: number,
  rx = 0,
  ry = 0,
  rz = 0,
  sx = 1,
  sy = 1,
  sz = 1,
): THREE.Matrix4 {
  SCRATCH_POS.set(x, y, z);
  SCRATCH_EULER.set(rx, ry, rz, 'YXZ');
  SCRATCH_QUAT.setFromEuler(SCRATCH_EULER);
  SCRATCH_SCALE.set(sx, sy, sz);
  return out.compose(SCRATCH_POS, SCRATCH_QUAT, SCRATCH_SCALE);
}
