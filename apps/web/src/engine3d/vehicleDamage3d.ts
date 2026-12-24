import * as THREE from 'three';
import type { CarDamageZones } from '@precious/core';

export interface DamageableMeshRefs {
  lowerShellMesh: THREE.Mesh;
  hoodMesh: THREE.Mesh;
  trunkMesh: THREE.Mesh | null;
  frontBumperMesh: THREE.Mesh;
  rearBumperMesh: THREE.Mesh;
}

export interface VehicleDamageDentState {
  clonedForDamage: boolean;
  lastQuantizedKey: string;
  sharedGeos: {
    lowerShell: THREE.BufferGeometry;
    hood: THREE.BufferGeometry;
    trunk: THREE.BufferGeometry | null;
    frontBumper: THREE.BufferGeometry;
    rearBumper: THREE.BufferGeometry;
  };
}

export interface QuantizedDamageZones {
  front: number;
  rear: number;
  left: number;
  right: number;
  engine: number;
  windshield: number;
  key: string;
}

export function createVehicleDamageDentState(refs: DamageableMeshRefs): VehicleDamageDentState {
  return {
    clonedForDamage: false,
    lastQuantizedKey: '',
    sharedGeos: {
      lowerShell: refs.lowerShellMesh.geometry,
      hood: refs.hoodMesh.geometry,
      trunk: refs.trunkMesh?.geometry ?? null,
      frontBumper: refs.frontBumperMesh.geometry,
      rearBumper: refs.rearBumperMesh.geometry,
    },
  };
}

/** Quantizes each damage zone into 5% buckets so dent kernels run only on dirty steps. */
export function quantizeDamageZones(zones: CarDamageZones): QuantizedDamageZones {
  const q = (v: number) => Math.max(0, Math.min(100, Math.round((Number.isFinite(v) ? v : 100) / 5) * 5));
  const front = q(zones.front);
  const rear = q(zones.rear);
  const left = q(zones.left);
  const right = q(zones.right);
  const engine = q(zones.engine);
  const windshield = q(zones.windshield);
  return {
    front,
    rear,
    left,
    right,
    engine,
    windshield,
    key: `${front}:${rear}:${left}:${right}:${engine}:${windshield}`,
  };
}

/** Returns true only when structural panel deformation should activate (< 92% HP). */
export function hasAnyDentDamage(zones: CarDamageZones): boolean {
  return (
    zones.front < 92 ||
    zones.rear < 92 ||
    zones.left < 92 ||
    zones.right < 92 ||
    zones.engine < 92
  );
}

/** Deterministic pseudo-noise in [-1, 1] for organic sheet-metal crumple creases. */
function creaseHash(x: number, y: number, z: number): number {
  const v = Math.sin(x * 19.37 + y * 31.71 + z * 23.19) * 43758.5453;
  return (v - Math.floor(v)) * 2 - 1;
}

function cloneWithBasePositions(sharedGeo: THREE.BufferGeometry): THREE.BufferGeometry {
  const cloned = sharedGeo.clone();
  cloned.userData = { ...sharedGeo.userData, shared: false };
  const posAttr = cloned.getAttribute('position') as THREE.BufferAttribute;
  cloned.userData.basePositions = new Float32Array(posAttr.array as Float32Array);
  return cloned;
}

/**
 * Lazily clones shared vehicle panel geometries ONLY when a vehicle first takes damage.
 * Undamaged pooled parked/traffic cars keep 100% shared GPU buffers!
 */
export function ensureClonedDamageGeos(
  state: VehicleDamageDentState,
  refs: DamageableMeshRefs,
): void {
  if (state.clonedForDamage) return;
  refs.lowerShellMesh.geometry = cloneWithBasePositions(state.sharedGeos.lowerShell);
  refs.hoodMesh.geometry = cloneWithBasePositions(state.sharedGeos.hood);
  if (refs.trunkMesh && state.sharedGeos.trunk) {
    refs.trunkMesh.geometry = cloneWithBasePositions(state.sharedGeos.trunk);
  }
  refs.frontBumperMesh.geometry = cloneWithBasePositions(state.sharedGeos.frontBumper);
  refs.rearBumperMesh.geometry = cloneWithBasePositions(state.sharedGeos.rearBumper);
  state.clonedForDamage = true;
}

/** Disposes ONLY lazily-cloned per-instance geometries, never touching shared buffers. */
export function disposeClonedDamageGeos(
  state: VehicleDamageDentState,
  refs: DamageableMeshRefs,
): void {
  if (!state.clonedForDamage) return;
  const disposeOne = (mesh: THREE.Mesh | null, shared: THREE.BufferGeometry | null) => {
    if (!mesh || !shared) return;
    if (mesh.geometry && mesh.geometry !== shared && mesh.geometry.userData?.shared !== true) {
      mesh.geometry.dispose();
    }
    mesh.geometry = shared;
  };
  disposeOne(refs.lowerShellMesh, state.sharedGeos.lowerShell);
  disposeOne(refs.hoodMesh, state.sharedGeos.hood);
  disposeOne(refs.trunkMesh, state.sharedGeos.trunk);
  disposeOne(refs.frontBumperMesh, state.sharedGeos.frontBumper);
  disposeOne(refs.rearBumperMesh, state.sharedGeos.rearBumper);
  state.clonedForDamage = false;
  state.lastQuantizedKey = '';
}

function restoreBase(geo: THREE.BufferGeometry): THREE.BufferAttribute | null {
  const base = geo.userData?.basePositions as Float32Array | undefined;
  const pos = geo.getAttribute('position') as THREE.BufferAttribute | undefined;
  if (!base || !pos) return null;
  (pos.array as Float32Array).set(base);
  return pos;
}

/**
 * Deterministic 5%-quantized vertex dent kernel for lowerShell, hood, trunk, front & rear bumpers.
 * Returns `true` if vertices were recalculated on this call (useful for unit tests).
 */
export function applyVehicleVertexDents(
  state: VehicleDamageDentState,
  refs: DamageableMeshRefs,
  spec: { len: number; width: number; rideHeight: number; beltY: number },
  zones: CarDamageZones,
): boolean {
  const q = quantizeDamageZones(zones);
  if (q.key === state.lastQuantizedKey) {
    return false;
  }
  if (!hasAnyDentDamage(zones) && !state.clonedForDamage) {
    state.lastQuantizedKey = q.key;
    return false;
  }

  ensureClonedDamageGeos(state, refs);
  state.lastQuantizedKey = q.key;

  const halfL = spec.len * 0.5;
  const halfW = spec.width * 0.5;
  const fSev = Math.max(0, Math.min(1, (92 - q.front) / 92));
  const rSev = Math.max(0, Math.min(1, (92 - q.rear) / 92));
  const lSev = Math.max(0, Math.min(1, (92 - q.left) / 92));
  const rtSev = Math.max(0, Math.min(1, (92 - q.right) / 92));
  const engSev = Math.max(0, Math.min(1, (92 - q.engine) / 92));

  // 1) Main body shell: zone-weighted smooth falloff + deterministic crumple crease
  const shellPos = restoreBase(refs.lowerShellMesh.geometry);
  if (shellPos) {
    const arr = shellPos.array as Float32Array;
    for (let i = 0; i < arr.length; i += 3) {
      let x = arr[i]!;
      let y = arr[i + 1]!;
      let z = arr[i + 2]!;
      const n = creaseHash(x, y, z);

      // Front crumple zone (+X)
      if (fSev > 0 && x > halfL * 0.35 && y > spec.rideHeight + 0.03) {
        const t = Math.min(1, (x - halfL * 0.35) / (halfL * 0.65));
        const falloff = t * t;
        const centerFocus = 1 - Math.min(1, Math.abs(z) / (halfW * 1.15)) * 0.38;
        const dent = fSev * falloff * centerFocus;
        x -= dent * (0.28 + n * 0.055);
        y += dent * (0.055 + Math.abs(n) * 0.045);
        z += dent * n * 0.045;
      }

      // Rear crumple zone (-X)
      if (rSev > 0 && x < -halfL * 0.35 && y > spec.rideHeight + 0.03) {
        const t = Math.min(1, (-x - halfL * 0.35) / (halfL * 0.65));
        const falloff = t * t;
        const centerFocus = 1 - Math.min(1, Math.abs(z) / (halfW * 1.15)) * 0.35;
        const dent = rSev * falloff * centerFocus;
        x += dent * (0.26 + n * 0.05);
        y += dent * (0.06 + Math.abs(n) * 0.04);
        z += dent * n * 0.04;
      }

      // Left door/fender dent (-Z -> pushed inward +Z)
      if (lSev > 0 && z < -halfW * 0.5 && y > spec.rideHeight + 0.05) {
        const tZ = Math.min(1, (-z - halfW * 0.5) / (halfW * 0.5));
        const tX = Math.max(0, 1 - Math.abs(x) / (halfL * 0.92));
        const dent = lSev * tZ * Math.pow(tX, 1.25);
        z += dent * (0.22 + n * 0.045);
        y -= dent * Math.abs(n) * 0.025;
      }

      // Right door/fender dent (+Z -> pushed inward -Z)
      if (rtSev > 0 && z > halfW * 0.5 && y > spec.rideHeight + 0.05) {
        const tZ = Math.min(1, (z - halfW * 0.5) / (halfW * 0.5));
        const tX = Math.max(0, 1 - Math.abs(x) / (halfL * 0.92));
        const dent = rtSev * tZ * Math.pow(tX, 1.25);
        z -= dent * (0.22 + n * 0.045);
        y -= dent * Math.abs(n) * 0.025;
      }

      arr[i] = x;
      arr[i + 1] = y;
      arr[i + 2] = z;
    }
    shellPos.needsUpdate = true;
    refs.lowerShellMesh.geometry.computeVertexNormals();
  }

  // 2) Hood buckling crease ridge (+Y upward ridge & nose crush)
  const hoodPos = restoreBase(refs.hoodMesh.geometry);
  if (hoodPos) {
    const hSev = Math.max(fSev, engSev * 0.75);
    const arr = hoodPos.array as Float32Array;
    if (hSev > 0) {
      for (let i = 0; i < arr.length; i += 3) {
        let x = arr[i]!;
        let y = arr[i + 1]!;
        const z = arr[i + 2]!;
        const n = creaseHash(x * 1.4, y, z * 1.2);
        const ridge = Math.sin(Math.max(0, Math.min(1, x / 1.0)) * Math.PI);
        y += hSev * ridge * (0.085 + Math.abs(n) * 0.035);
        if (x > 0.35) {
          x -= hSev * (x - 0.35) * (0.18 + n * 0.04);
        }
        arr[i] = x;
        arr[i + 1] = y;
      }
    }
    hoodPos.needsUpdate = true;
    refs.hoodMesh.geometry.computeVertexNormals();
  }

  // 3) Trunk lid crumple buckle (rearside collision immediately legible from 3P!)
  if (refs.trunkMesh) {
    const trunkPos = restoreBase(refs.trunkMesh.geometry);
    if (trunkPos) {
      const arr = trunkPos.array as Float32Array;
      if (rSev > 0) {
        for (let i = 0; i < arr.length; i += 3) {
          let x = arr[i]!;
          let y = arr[i + 1]!;
          const z = arr[i + 2]!;
          const n = creaseHash(x * 1.5, y, z * 1.3);
          const dist = Math.min(1, Math.abs(x) / 0.72);
          const ridge = Math.sin(dist * Math.PI);
          y += rSev * ridge * (0.08 + Math.abs(n) * 0.03);
          x += rSev * dist * (0.14 + n * 0.035);
          arr[i] = x;
          arr[i + 1] = y;
        }
      }
      trunkPos.needsUpdate = true;
      refs.trunkMesh.geometry.computeVertexNormals();
    }
  }

  // 4) Front bumper twist & dent inward
  const fbPos = restoreBase(refs.frontBumperMesh.geometry);
  if (fbPos) {
    const arr = fbPos.array as Float32Array;
    if (fSev > 0) {
      for (let i = 0; i < arr.length; i += 3) {
        let x = arr[i]!;
        let y = arr[i + 1]!;
        const z = arr[i + 2]!;
        const n = creaseHash(x, y * 1.5, z);
        const center = 1 - Math.min(1, Math.abs(z) / (halfW * 1.05)) * 0.45;
        x -= fSev * center * (0.17 + Math.abs(n) * 0.045);
        y -= fSev * (0.025 + n * 0.02);
        arr[i] = x;
        arr[i + 1] = y;
      }
    }
    fbPos.needsUpdate = true;
    refs.frontBumperMesh.geometry.computeVertexNormals();
  }

  // 5) Rear bumper twist & dent inward (+X)
  const rbPos = restoreBase(refs.rearBumperMesh.geometry);
  if (rbPos) {
    const arr = rbPos.array as Float32Array;
    if (rSev > 0) {
      for (let i = 0; i < arr.length; i += 3) {
        let x = arr[i]!;
        let y = arr[i + 1]!;
        const z = arr[i + 2]!;
        const n = creaseHash(x, y * 1.5, z);
        const center = 1 - Math.min(1, Math.abs(z) / (halfW * 1.05)) * 0.45;
        x += rSev * center * (0.17 + Math.abs(n) * 0.045);
        y -= rSev * (0.028 + n * 0.022);
        arr[i] = x;
        arr[i + 1] = y;
      }
    }
    rbPos.needsUpdate = true;
    refs.rearBumperMesh.geometry.computeVertexNormals();
  }

  return true;
}

/** Deterministic PRNG for procedural damage CanvasTextures (zero Math.random()). */
function makeDamageRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Shared procedural PBR scuff / bare-metal scratch / paint-chip decal texture.
 * Shows dark rubber transfer, matte grey primer, bright exposed silver gouges & subtle rust flecks.
 */
export function makeScuffScratchTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const w = 256;
  const h = 128;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.clearRect(0, 0, w, h);

  const rng = makeDamageRng(90421);

  // Soft dark primer / rubber-transfer smudge core
  for (let i = 0; i < 9; i += 1) {
    const cx = 36 + rng() * (w - 72);
    const cy = 24 + rng() * (h - 48);
    const rx = 28 + rng() * 58;
    const ry = 10 + rng() * 24;
    const g = ctx.createRadialGradient(cx, cy, 2, cx, cy, rx);
    g.addColorStop(0, 'rgba(22, 18, 17, 0.72)');
    g.addColorStop(0.55, 'rgba(48, 44, 42, 0.42)');
    g.addColorStop(1, 'rgba(30, 28, 28, 0)');
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(1, ry / rx);
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, 0, rx, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // Streaked paint-chip scrapes & exposed bare-metal silver lines
  for (let i = 0; i < 34; i += 1) {
    const x0 = 14 + rng() * (w * 0.65);
    const y0 = 16 + rng() * (h - 32);
    const len = 34 + rng() * 110;
    const dy = (rng() - 0.5) * 18;
    const isMetal = rng() > 0.36;
    ctx.strokeStyle = isMetal
      ? `rgba(210, 218, 226, ${(0.58 + rng() * 0.32).toFixed(2)})`
      : `rgba(18, 16, 15, ${(0.62 + rng() * 0.28).toFixed(2)})`;
    ctx.lineWidth = isMetal ? 1.1 + rng() * 2.0 : 2.0 + rng() * 3.4;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.quadraticCurveTo(x0 + len * 0.5, y0 + dy * 0.5 + (rng() - 0.5) * 6, x0 + len, y0 + dy);
    ctx.stroke();
  }

  // Subtle oxidized rust / bare primer speckles inside heavy gouges
  for (let i = 0; i < 28; i += 1) {
    const x = 24 + rng() * (w - 48);
    const y = 20 + rng() * (h - 40);
    const r = 1.6 + rng() * 4.2;
    ctx.fillStyle =
      rng() > 0.55 ? 'rgba(116, 62, 34, 0.42)' : 'rgba(148, 156, 166, 0.38)';
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.userData.shared = true;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Shared daytime-visible shattered lamp socket texture: darkened smoked cavity + spiderweb crack
 * + dull metallic reflector & broken filament hint so damaged headlights/taillights stand out at noon.
 */
export function makeBrokenLensTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const w = 128;
  const h = 64;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  // Deep smoked hollow housing cavity
  const bg = ctx.createRadialGradient(w * 0.52, h * 0.5, 4, w * 0.5, h * 0.5, w * 0.56);
  bg.addColorStop(0, '#0a090b');
  bg.addColorStop(0.55, '#191416');
  bg.addColorStop(1, '#2f2729');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  // Tiny exposed dull-silver bulb reflector / broken glass rim
  ctx.strokeStyle = 'rgba(148, 158, 170, 0.48)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(w * 0.5, h * 0.5, 11, 0, Math.PI * 2);
  ctx.stroke();

  ctx.fillStyle = 'rgba(180, 148, 110, 0.42)';
  ctx.beginPath();
  ctx.arc(w * 0.5, h * 0.5, 4.5, 0, Math.PI * 2);
  ctx.fill();

  // Sharp spiderweb lens fractures radiating from shattered center
  const rng = makeDamageRng(30917);
  ctx.strokeStyle = 'rgba(205, 218, 232, 0.65)';
  ctx.lineWidth = 1.4;
  for (let i = 0; i < 10; i += 1) {
    const a = (i / 10) * Math.PI * 2 + (rng() - 0.5) * 0.35;
    const len = 24 + rng() * 38;
    ctx.beginPath();
    ctx.moveTo(w * 0.5, h * 0.5);
    ctx.lineTo(w * 0.5 + Math.cos(a) * len, h * 0.5 + Math.sin(a) * len * 0.72);
    ctx.stroke();
  }

  // Jagged missing-plastic shard edge along rim
  ctx.fillStyle = 'rgba(20, 16, 18, 0.85)';
  ctx.beginPath();
  ctx.moveTo(w * 0.25, 0);
  ctx.lineTo(w * 0.42, 16);
  ctx.lineTo(w * 0.58, 8);
  ctx.lineTo(w * 0.72, 22);
  ctx.lineTo(w * 0.8, 0);
  ctx.closePath();
  ctx.fill();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.userData.shared = true;
  tex.needsUpdate = true;
  return tex;
}
