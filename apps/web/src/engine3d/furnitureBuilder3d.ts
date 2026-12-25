import * as THREE from 'three';
import { FurnitureKind, FurnitureProp } from '@precious/core';
import type { WorldMaterialLibrary3D } from './worldMaterials';
import { tileToWorld3D } from './worldCoords';

const geoCache = new Map<string, THREE.BufferGeometry>();

interface CachedFurnitureMaterials {
  rug: THREE.MeshStandardMaterial;
  pastryGlass: THREE.MeshStandardMaterial;
  showerGlass: THREE.MeshStandardMaterial;
  lampShade: THREE.MeshStandardMaterial;
  posScreen: THREE.MeshStandardMaterial;
  radioDial: THREE.MeshStandardMaterial;
}

const libMaterialCache = new WeakMap<WorldMaterialLibrary3D, CachedFurnitureMaterials>();

export function getSharedFurnitureMaterials(lib: WorldMaterialLibrary3D): CachedFurnitureMaterials {
  let cached = libMaterialCache.get(lib);
  if (!cached) {
    const mk = (m: THREE.MeshStandardMaterial) => {
      m.userData.shared = true;
      return m;
    };
    cached = {
      rug: mk(
        new THREE.MeshStandardMaterial({
          map: lib.getRugTexture(0x8c3b32, 0xe7d2a8),
          roughness: 0.96,
          metalness: 0.0,
        }),
      ),
      pastryGlass: mk(
        new THREE.MeshStandardMaterial({
          color: 0xdbeafe,
          transparent: true,
          opacity: 0.42,
          roughness: 0.08,
          metalness: 0.2,
        }),
      ),
      showerGlass: mk(
        new THREE.MeshStandardMaterial({
          color: 0xcbe8ff,
          transparent: true,
          opacity: 0.34,
          roughness: 0.08,
          metalness: 0.25,
        }),
      ),
      lampShade: mk(
        new THREE.MeshStandardMaterial({
          color: 0xfff3d1,
          emissive: 0xffc864,
          emissiveIntensity: 0.65,
          roughness: 0.85,
          side: THREE.DoubleSide,
        }),
      ),
      posScreen: mk(
        new THREE.MeshStandardMaterial({
          map: lib.getPosScreenTexture(),
          emissive: 0x38bdf8,
          emissiveIntensity: 0.25,
          roughness: 0.2,
        }),
      ),
      radioDial: mk(
        new THREE.MeshStandardMaterial({
          color: 0xfef08a,
          emissive: 0xf59e0b,
          emissiveIntensity: 0.45,
        }),
      ),
    };
    libMaterialCache.set(lib, cached);
  }
  return cached;
}

/** Disposes cached shared furniture geometries (lazily rebuilt on next use). */
export function disposeFurnitureSharedGeos(): void {
  for (const g of geoCache.values()) {
    g.dispose();
  }
  geoCache.clear();
}

function cachedCone(rt: number, h: number, seg = 12, openEnded = true): THREE.ConeGeometry {
  const k = `cone:${rt.toFixed(3)}:${h.toFixed(3)}:${seg}:${openEnded ? 1 : 0}`;
  let g = geoCache.get(k) as THREE.ConeGeometry | undefined;
  if (!g) {
    g = new THREE.ConeGeometry(rt, h, seg, 1, openEnded);
    g.userData.shared = true;
    geoCache.set(k, g);
  }
  return g;
}

function cachedBox(w: number, h: number, d: number): THREE.BoxGeometry {
  const k = `box:${w.toFixed(3)}:${h.toFixed(3)}:${d.toFixed(3)}`;
  let g = geoCache.get(k) as THREE.BoxGeometry | undefined;
  if (!g) {
    g = new THREE.BoxGeometry(w, h, d);
    g.userData.shared = true;
    geoCache.set(k, g);
  }
  return g;
}

function cachedCyl(rt: number, rb: number, h: number, seg = 10): THREE.CylinderGeometry {
  const k = `cyl:${rt.toFixed(3)}:${rb.toFixed(3)}:${h.toFixed(3)}:${seg}`;
  let g = geoCache.get(k) as THREE.CylinderGeometry | undefined;
  if (!g) {
    g = new THREE.CylinderGeometry(rt, rb, h, seg);
    g.userData.shared = true;
    geoCache.set(k, g);
  }
  return g;
}

function cachedSphere(r: number, ws = 10, hs = 8): THREE.SphereGeometry {
  const k = `sph:${r.toFixed(3)}:${ws}:${hs}`;
  let g = geoCache.get(k) as THREE.SphereGeometry | undefined;
  if (!g) {
    g = new THREE.SphereGeometry(r, ws, hs);
    g.userData.shared = true;
    geoCache.set(k, g);
  }
  return g;
}

function addMesh(
  parent: THREE.Object3D,
  geo: THREE.BufferGeometry,
  mat: THREE.Material,
  x: number,
  y: number,
  z: number,
  castShadow = false,
  receiveShadow = false,
): THREE.Mesh {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  m.castShadow = castShadow;
  m.receiveShadow = receiveShadow;
  parent.add(m);
  return m;
}

/**
 * Builds sculpted multi-part 3D interiors for all 25 FurnitureKinds using shared cached
 * geometries and PBR materials (zero per-prop GPU material allocation leaks).
 */
export function buildFurnitureMesh3D(
  prop: FurnitureProp,
  lib: WorldMaterialLibrary3D,
): THREE.Group {
  const g = new THREE.Group();
  const baseY = 0.17;
  const p = tileToWorld3D(prop.tx, prop.ty, baseY);
  // Nudge player_home foyer plant_pot slightly west inside tile (5, 8) so the front door swing clears it
  const xOffset =
    prop.kind === 'plant_pot' &&
    prop.tx === 5 &&
    prop.ty === 8 &&
    prop.buildingId === 'player_home:4,4'
      ? -0.42
      : 0;
  g.position.set(p.x + xOffset, p.y, p.z);
  const rotY =
    prop.facing === 'E'
      ? Math.PI / 2
      : prop.facing === 'W'
        ? -Math.PI / 2
        : prop.facing === 'N'
          ? Math.PI
          : 0;
  g.rotation.y = rotY;

  const mat = (hex: number, r = 0.72, m = 0.04) => lib.getColorMaterial(hex, r, m);
  const woodDark = mat(0x523622, 0.74);
  const woodMid = mat(0x7c5334, 0.68);
  const woodLight = mat(0xa87c52, 0.66);
  const brass = mat(0xd4a84f, 0.28, 0.85);
  const chrome = lib.brushedMetal;
  const iron = lib.ironDark;
  const ceramic = mat(0xf1f5f9, 0.22, 0.05);

  const sharedMats = getSharedFurnitureMaterials(lib);

  const kind: FurnitureKind = prop.kind;
  switch (kind) {
    case 'rug': {
      const rug = addMesh(g, cachedBox(1.76, 0.024, 1.44), sharedMats.rug, 0, 0.012, 0, false, true);
      // Tiny cream fringe strips on both ends
      addMesh(g, cachedBox(0.08, 0.012, 1.38), mat(0xe6dcc8, 0.96), -0.92, 0.008, 0);
      addMesh(g, cachedBox(0.08, 0.012, 1.38), mat(0xe6dcc8, 0.96), 0.92, 0.008, 0);
      void rug;
      return g;
    }

    case 'bed':
    case 'medical_bed': {
      const isMed = kind === 'medical_bed';
      const frameColor = isMed ? 0xcbd5e1 : 0x5c3c24;
      const frameMat = mat(frameColor, isMed ? 0.35 : 0.7, isMed ? 0.6 : 0.04);
      // Legs
      for (const [lx, lz] of [
        [-0.64, -0.84],
        [0.64, -0.84],
        [-0.64, 0.84],
        [0.64, 0.84],
      ] as const) {
        addMesh(g, cachedBox(0.09, 0.28, 0.09), frameMat, lx, 0.14, lz, false);
      }
      // Side rails & frame
      addMesh(g, cachedBox(1.38, 0.18, 1.82), frameMat, 0, 0.28, 0, true, true);
      // Slatted headboard
      addMesh(g, cachedBox(1.42, 0.76, 0.09), frameMat, 0, 0.62, -0.89, true);
      if (!isMed) {
        for (const sx of [-0.46, -0.23, 0, 0.23, 0.46]) {
          addMesh(g, cachedBox(0.08, 0.56, 0.04), woodLight, sx, 0.62, -0.84);
        }
        // Footboard trim
        addMesh(g, cachedBox(1.42, 0.34, 0.07), frameMat, 0, 0.4, 0.9, true);
      } else {
        // Stainless side safety rails + IV pole stand
        for (const sx of [-0.68, 0.68]) {
          addMesh(g, cachedCyl(0.02, 0.02, 0.96, 6), chrome, sx, 0.66, -0.1).rotation.x = Math.PI / 2;
        }
        addMesh(g, cachedCyl(0.018, 0.024, 1.75, 8), chrome, 0.78, 0.88, -0.78);
        addMesh(g, cachedBox(0.28, 0.03, 0.28), iron, 0.78, 0.02, -0.78);
      }
      // Fitted mattress
      addMesh(g, cachedBox(1.28, 0.22, 1.72), mat(0xf4f6f8, 0.92), 0, 0.46, 0, true, true);
      // Draped folded duvet with side overhang
      const duvetMat = mat(isMed ? 0x3b82f6 : 0x355c7d, 0.92);
      const foldMat = mat(isMed ? 0xe0f2fe : 0xe9e2d4, 0.92);
      addMesh(g, cachedBox(1.36, 0.14, 1.08), duvetMat, 0, 0.56, 0.31, true, true);
      addMesh(g, cachedBox(1.38, 0.11, 0.24), foldMat, 0, 0.61, -0.16);
      // 2 plumped pillows
      for (const px of [-0.31, 0.31]) {
        const pil = addMesh(g, cachedSphere(0.22, 10, 8), mat(0xffffff, 0.95), px, 0.62, -0.58, false);
        pil.scale.set(1.22, 0.48, 0.82);
      }
      return g;
    }

    case 'fridge': {
      // Rounded tall cabinet body
      addMesh(g, cachedBox(0.86, 1.84, 0.78), chrome, 0, 0.92, 0, true, true);
      // Freezer / fridge doors slightly proud with visible split seam
      const doorMat = mat(0xeaf0f5, 0.24, 0.25);
      addMesh(g, cachedBox(0.84, 0.58, 0.06), doorMat, 0, 1.5, 0.41, false);
      addMesh(g, cachedBox(0.84, 1.12, 0.06), doorMat, 0, 0.62, 0.41, false);
      // Recessed seam shadow
      addMesh(g, cachedBox(0.84, 0.025, 0.065), iron, 0, 1.195, 0.41);
      // Toe kick vent grille
      addMesh(g, cachedBox(0.8, 0.08, 0.05), mat(0x334155, 0.6, 0.5), 0, 0.04, 0.4);
      // Dual vertical brushed handles
      addMesh(g, cachedCyl(0.018, 0.018, 0.32, 8), mat(0x94a3b8, 0.22, 0.85), -0.32, 1.44, 0.475);
      addMesh(g, cachedCyl(0.018, 0.018, 0.52, 8), mat(0x94a3b8, 0.22, 0.85), -0.32, 0.82, 0.475);
      // Sticky note + tiny magnets
      addMesh(g, cachedBox(0.11, 0.11, 0.008), mat(0xfef08a, 0.85), 0.14, 1.52, 0.445);
      addMesh(g, cachedBox(0.03, 0.03, 0.01), mat(0xdc2626, 0.5), 0.14, 1.56, 0.45);
      addMesh(g, cachedBox(0.04, 0.04, 0.01), mat(0x2563eb, 0.5), 0.25, 1.4, 0.446);
      return g;
    }

    case 'stove': {
      // Main enameled / stainless chassis
      addMesh(g, cachedBox(0.94, 0.86, 0.82), mat(0x374151, 0.36, 0.52), 0, 0.43, 0, true, true);
      // Brushed stainless front rim & cooktop pan
      addMesh(g, cachedBox(0.95, 0.04, 0.84), chrome, 0, 0.87, 0);
      addMesh(g, cachedBox(0.86, 0.025, 0.72), mat(0x111827, 0.42, 0.45), 0, 0.895, 0.02);
      // Recessed dark oven door & glass window
      addMesh(g, cachedBox(0.82, 0.52, 0.05), chrome, 0, 0.46, 0.415);
      addMesh(g, cachedBox(0.62, 0.34, 0.03), mat(0x0b1220, 0.12, 0.45), 0, 0.46, 0.435);
      // Horizontal aluminum oven handle
      const handle = addMesh(g, cachedCyl(0.018, 0.018, 0.68, 8), mat(0xe2e8f0, 0.2, 0.9), 0, 0.67, 0.475);
      handle.rotation.z = Math.PI / 2;
      // Bottom warming drawer seam
      addMesh(g, cachedBox(0.82, 0.14, 0.04), mat(0x4b5563, 0.38, 0.55), 0, 0.11, 0.415);
      addMesh(g, cachedBox(0.76, 0.018, 0.05), iron, 0, 0.19, 0.418);
      // Rear control backguard with 5 rotary burner knobs
      addMesh(g, cachedBox(0.94, 0.26, 0.1), chrome, 0, 1.0, -0.36, false);
      for (let i = -2; i <= 2; i += 1) {
        const knob = addMesh(g, cachedCyl(0.03, 0.032, 0.045, 10), iron, i * 0.16, 1.0, -0.3);
        knob.rotation.x = Math.PI / 2;
      }
      // 4 recessed burners with crossed cast-iron grates
      for (const [bx, bz] of [
        [-0.22, -0.14],
        [0.22, -0.14],
        [-0.22, 0.18],
        [0.22, 0.18],
      ] as const) {
        addMesh(g, cachedCyl(0.11, 0.11, 0.018, 12), mat(0x1f2937, 0.55, 0.5), bx, 0.912, bz);
        addMesh(g, cachedCyl(0.045, 0.045, 0.025, 10), mat(0x475569, 0.4, 0.7), bx, 0.916, bz);
        addMesh(g, cachedBox(0.28, 0.022, 0.025), iron, bx, 0.932, bz);
        addMesh(g, cachedBox(0.025, 0.022, 0.28), iron, bx, 0.932, bz);
      }
      return g;
    }

    case 'sofa': {
      const fabric = mat(0x4b5f72, 0.92);
      const fabricDark = mat(0x3a4a5a, 0.94);
      const pillowAccent = mat(0xc28a4f, 0.92);
      // Tapered wood legs
      for (const [lx, lz] of [
        [-0.72, -0.32],
        [0.72, -0.32],
        [-0.72, 0.32],
        [0.72, 0.32],
      ] as const) {
        addMesh(g, cachedCyl(0.032, 0.022, 0.12, 8), woodDark, lx, 0.06, lz);
      }
      // Base plinth
      addMesh(g, cachedBox(1.66, 0.18, 0.84), fabricDark, 0, 0.2, 0, true, true);
      // 3 sculpted rounded seat cushions
      for (const cx of [-0.46, 0, 0.46]) {
        addMesh(g, cachedBox(0.45, 0.15, 0.68), fabric, cx, 0.36, 0.05, true, true);
      }
      // Angled backrest cushions
      addMesh(g, cachedBox(1.66, 0.56, 0.18), fabricDark, 0, 0.56, -0.33, true);
      for (const cx of [-0.46, 0, 0.46]) {
        const backC = addMesh(g, cachedBox(0.44, 0.42, 0.14), fabric, cx, 0.62, -0.2, true);
        backC.rotation.x = -0.14;
      }
      // Rolled armrests
      for (const ox of [-0.74, 0.74]) {
        addMesh(g, cachedBox(0.18, 0.36, 0.84), fabricDark, ox, 0.46, 0, true);
        const roll = addMesh(g, cachedCyl(0.09, 0.09, 0.84, 10), fabric, ox, 0.64, 0, false);
        roll.rotation.x = Math.PI / 2;
      }
      // 2 throw pillows
      const tp1 = addMesh(g, cachedBox(0.28, 0.26, 0.09), pillowAccent, -0.56, 0.55, -0.06, false);
      tp1.rotation.set(-0.2, 0.38, 0.15);
      const tp2 = addMesh(g, cachedBox(0.28, 0.26, 0.09), mat(0x9a4c42, 0.92), 0.56, 0.55, -0.06, false);
      tp2.rotation.set(-0.2, -0.35, -0.12);
      return g;
    }

    case 'table':
    case 'dining_table':
    case 'desk': {
      const topMat = kind === 'desk' ? woodDark : woodMid;
      // Beveled tabletop + apron rails
      addMesh(g, cachedBox(1.44, 0.065, 0.96), topMat, 0, 0.75, 0, true, true);
      addMesh(g, cachedBox(1.24, 0.09, 0.76), woodDark, 0, 0.68, 0);
      for (const [lx, lz] of [
        [-0.58, -0.36],
        [0.58, -0.36],
        [-0.58, 0.36],
        [0.58, 0.36],
      ] as const) {
        addMesh(g, cachedCyl(0.036, 0.026, 0.72, 8), woodDark, lx, 0.36, lz, false);
      }
      if (kind === 'desk') {
        // Side drawer pedestal + brass pulls
        addMesh(g, cachedBox(0.42, 0.6, 0.72), woodMid, 0.44, 0.38, 0, true);
        addMesh(g, cachedBox(0.36, 0.015, 0.02), woodDark, 0.44, 0.52, 0.36);
        addMesh(g, cachedBox(0.12, 0.02, 0.03), brass, 0.44, 0.59, 0.375);
        addMesh(g, cachedBox(0.12, 0.02, 0.03), brass, 0.44, 0.4, 0.375);
        // Monitor stand + slim screen + keyboard + ceramic mug
        addMesh(g, cachedBox(0.18, 0.02, 0.14), iron, -0.1, 0.79, -0.2);
        addMesh(g, cachedBox(0.05, 0.18, 0.04), iron, -0.1, 0.88, -0.22);
        addMesh(g, cachedBox(0.56, 0.34, 0.035), iron, -0.1, 1.04, -0.2, false);
        addMesh(g, cachedBox(0.51, 0.29, 0.012), mat(0x1e3a5f, 0.2, 0.4), -0.1, 1.04, -0.178);
        addMesh(g, cachedBox(0.42, 0.018, 0.15), mat(0x334155, 0.5), -0.1, 0.79, 0.12);
        addMesh(g, cachedCyl(0.042, 0.038, 0.09, 10), mat(0xe2e8f0, 0.3), -0.5, 0.825, 0.1);
      }
      return g;
    }

    case 'chair': {
      // 4 real tapered legs + cross stretchers
      for (const [lx, lz] of [
        [-0.2, -0.2],
        [0.2, -0.2],
        [-0.2, 0.2],
        [0.2, 0.2],
      ] as const) {
        addMesh(g, cachedCyl(0.024, 0.018, 0.45, 7), woodDark, lx, 0.225, lz, false);
      }
      addMesh(g, cachedBox(0.38, 0.024, 0.024), woodDark, 0, 0.16, 0.19);
      addMesh(g, cachedBox(0.38, 0.024, 0.024), woodDark, 0, 0.16, -0.19);
      // Wood seat frame + soft cushion
      addMesh(g, cachedBox(0.48, 0.045, 0.48), woodMid, 0, 0.455, 0, true, true);
      addMesh(g, cachedBox(0.43, 0.045, 0.43), mat(0xb8a388, 0.9), 0, 0.49, 0);
      // Slatted angled backrest
      for (const sx of [-0.2, 0.2]) {
        const post = addMesh(g, cachedBox(0.04, 0.48, 0.04), woodDark, sx, 0.7, -0.21, false);
        post.rotation.x = -0.08;
      }
      addMesh(g, cachedBox(0.44, 0.08, 0.035), woodMid, 0, 0.92, -0.228, false);
      for (const sx of [-0.11, 0, 0.11]) {
        addMesh(g, cachedBox(0.04, 0.34, 0.026), woodLight, sx, 0.72, -0.22);
      }
      return g;
    }

    case 'bookshelf':
    case 'display_shelf': {
      const isBooks = kind === 'bookshelf';
      const caseMat = isBooks ? woodDark : mat(0x334155, 0.52, 0.35);
      // Back panel + side walls + crown cap
      addMesh(g, cachedBox(1.22, 1.94, 0.06), caseMat, 0, 0.97, -0.24, true, true);
      addMesh(g, cachedBox(0.07, 1.94, 0.52), caseMat, -0.575, 0.97, 0, true);
      addMesh(g, cachedBox(0.07, 1.94, 0.52), caseMat, 0.575, 0.97, 0, true);
      addMesh(g, cachedBox(1.28, 0.08, 0.56), caseMat, 0, 1.94, 0, true);
      const bookCols = [0x991b1b, 0x1d4ed8, 0x15803d, 0xb45309, 0x6d28d9, 0x0f766e, 0xdbeafe];
      for (let row = 0; row < 4; row += 1) {
        const sy = 0.22 + row * 0.44;
        addMesh(g, cachedBox(1.12, 0.045, 0.48), caseMat, 0, sy, 0, false, true);
        if (isBooks) {
          let cursor = -0.46;
          for (let i = 0; i < 8; i += 1) {
            const bw = 0.065 + ((row * 3 + i * 7) % 3) * 0.018;
            const bh = 0.24 + ((row * 5 + i * 3) % 4) * 0.028;
            const bk = addMesh(
              g,
              cachedBox(bw, bh, 0.22),
              mat(bookCols[(row * 3 + i) % bookCols.length]!, 0.85),
              cursor + bw * 0.5,
              sy + 0.022 + bh * 0.5,
              0.08,
            );
            if (i === 7 && row % 2 === 0) bk.rotation.z = -0.2;
            cursor += bw + 0.016;
            if (cursor > 0.44) break;
          }
        } else {
          // Merchandise boxes & jars
          for (let i = -2; i <= 2; i += 1) {
            const isJar = (row + i) % 2 === 0;
            addMesh(
              g,
              isJar ? cachedCyl(0.06, 0.06, 0.22, 8) : cachedBox(0.16, 0.24, 0.16),
              mat(bookCols[(row * 2 + i + 6) % bookCols.length]!, isJar ? 0.25 : 0.72),
              i * 0.21,
              sy + 0.14,
              0.08,
            );
          }
        }
      }
      return g;
    }

    case 'wardrobe': {
      addMesh(g, cachedBox(1.24, 1.98, 0.6), woodDark, 0, 0.99, 0, true, true);
      addMesh(g, cachedBox(1.3, 0.08, 0.65), woodDark, 0, 2.0, 0, true);
      // Twin shaker doors
      for (const ox of [-0.29, 0.29]) {
        addMesh(g, cachedBox(0.55, 1.72, 0.04), woodMid, ox, 1.0, 0.31);
        addMesh(g, cachedBox(0.38, 1.48, 0.02), woodLight, ox, 1.0, 0.33);
        addMesh(g, cachedCyl(0.014, 0.014, 0.28, 6), brass, ox > 0 ? 0.08 : -0.08, 1.06, 0.355);
      }
      return g;
    }

    case 'cabinet':
    case 'counter':
    case 'pastry_case': {
      const isCounter = kind !== 'cabinet';
      const w = isCounter ? 1.56 : 1.18;
      const h = isCounter ? 0.9 : 0.94;
      const d = isCounter ? 0.74 : 0.6;
      const bodyMat = kind === 'pastry_case' ? mat(0x9a5b2c, 0.6) : woodMid;
      // Toe-kick recessed base
      addMesh(g, cachedBox(w - 0.06, 0.1, d - 0.08), mat(0x1f2937, 0.8), 0, 0.05, -0.03);
      addMesh(g, cachedBox(w, h - 0.1, d), bodyMat, 0, 0.1 + (h - 0.1) * 0.5, 0, true, true);
      // Overhanging granite/butcher-block countertop
      addMesh(g, cachedBox(w + 0.08, 0.055, d + 0.08), mat(0xd6d3cc, 0.32, 0.08), 0, h + 0.028, 0, true, true);
      // Shaker doors + brass pulls
      const doors = isCounter ? 3 : 2;
      const dw = (w - 0.16) / doors;
      for (let i = 0; i < doors; i += 1) {
        const dx = -w * 0.5 + 0.08 + dw * (i + 0.5);
        addMesh(g, cachedBox(dw - 0.04, h - 0.24, 0.03), woodLight, dx, 0.5, d * 0.5 + 0.01);
        addMesh(g, cachedBox(0.08, 0.022, 0.035), brass, dx, 0.72, d * 0.5 + 0.035);
      }
      if (kind === 'pastry_case') {
        addMesh(g, cachedBox(1.48, 0.44, 0.62), sharedMats.pastryGlass, 0, h + 0.28, 0);
        // Pastry trays with golden croissants & cakes
        addMesh(g, cachedBox(1.36, 0.025, 0.52), chrome, 0, h + 0.12, 0);
        addMesh(g, cachedBox(1.36, 0.025, 0.52), chrome, 0, h + 0.3, 0);
        for (let i = -2; i <= 2; i += 1) {
          addMesh(g, cachedSphere(0.065, 8, 6), mat(i % 2 === 0 ? 0xd97706 : 0xf472b6, 0.7), i * 0.25, h + 0.19, 0.04);
          addMesh(g, cachedCyl(0.07, 0.08, 0.07, 8), mat(i % 2 === 0 ? 0xfef3c7 : 0x7c2d12, 0.75), i * 0.25, h + 0.35, 0.02);
        }
      }
      return g;
    }

    case 'sink': {
      // Vanity cabinet + recessed basin + curved chrome gooseneck faucet + mirror
      addMesh(g, cachedBox(0.86, 0.8, 0.62), woodMid, 0, 0.4, 0, true, true);
      addMesh(g, cachedBox(0.92, 0.06, 0.68), ceramic, 0, 0.83, 0, true, true);
      // Basin rim + dark drain recess
      addMesh(g, cachedBox(0.56, 0.04, 0.4), mat(0xcbd5e1, 0.2, 0.6), 0, 0.865, 0.02);
      addMesh(g, cachedCyl(0.035, 0.035, 0.02, 8), iron, 0, 0.88, 0.02);
      // Gooseneck faucet
      addMesh(g, cachedCyl(0.02, 0.024, 0.28, 8), chrome, 0, 1.0, -0.2);
      addMesh(g, cachedBox(0.036, 0.036, 0.18), chrome, 0, 1.12, -0.12);
      addMesh(g, cachedCyl(0.016, 0.016, 0.06, 6), chrome, -0.12, 0.9, -0.2);
      addMesh(g, cachedCyl(0.016, 0.016, 0.06, 6), chrome, 0.12, 0.9, -0.2);
      // Wall mirror frame
      addMesh(g, cachedBox(0.7, 0.82, 0.04), woodDark, 0, 1.56, -0.29);
      addMesh(g, cachedBox(0.6, 0.72, 0.02), mat(0xbcd4e6, 0.08, 0.85), 0, 1.56, -0.265);
      return g;
    }

    case 'toilet': {
      // Pedestal + sculpted bowl + hinged lid + rear tank w/ flush button
      addMesh(g, cachedCyl(0.18, 0.14, 0.34, 12), ceramic, 0, 0.17, 0.08, true);
      const bowl = addMesh(g, cachedSphere(0.24, 12, 8), ceramic, 0, 0.38, 0.12, true);
      bowl.scale.set(0.92, 0.56, 1.15);
      addMesh(g, cachedCyl(0.22, 0.22, 0.04, 12), ceramic, 0, 0.45, 0.12);
      addMesh(g, cachedBox(0.44, 0.48, 0.22), ceramic, 0, 0.64, -0.18, true);
      addMesh(g, cachedBox(0.48, 0.05, 0.25), ceramic, 0, 0.9, -0.18);
      addMesh(g, cachedCyl(0.03, 0.03, 0.025, 8), chrome, 0, 0.935, -0.18);
      return g;
    }

    case 'shower': {
      // Tiled curb pan + chrome frame + glass panels + showerhead column + drain
      addMesh(g, cachedBox(0.96, 0.12, 0.96), ceramic, 0, 0.06, 0, true, true);
      addMesh(g, cachedCyl(0.04, 0.04, 0.02, 8), iron, 0, 0.125, 0);
      addMesh(g, cachedBox(0.94, 1.92, 0.04), sharedMats.showerGlass, 0, 1.06, 0.44);
      addMesh(g, cachedBox(0.04, 1.92, 0.94), sharedMats.showerGlass, 0.44, 1.06, 0);
      // Chrome corner rail & top frame
      addMesh(g, cachedBox(0.96, 0.04, 0.04), chrome, 0, 2.02, 0.44);
      addMesh(g, cachedBox(0.04, 0.04, 0.96), chrome, 0.44, 2.02, 0);
      // Vertical riser & showerhead
      addMesh(g, cachedCyl(0.022, 0.022, 1.78, 8), chrome, -0.34, 1.05, -0.34);
      addMesh(g, cachedCyl(0.085, 0.04, 0.06, 10), chrome, -0.2, 1.9, -0.22);
      return g;
    }

    case 'lamp': {
      addMesh(g, cachedCyl(0.18, 0.21, 0.06, 12), brass, 0, 0.03, 0, false);
      addMesh(g, cachedCyl(0.025, 0.032, 1.38, 8), brass, 0, 0.72, 0, false);
      const shade = new THREE.Mesh(cachedCone(0.28, 0.34, 12, true), sharedMats.lampShade);
      shade.position.y = 1.48;
      g.add(shade);
      return g;
    }

    case 'tv': {
      // Low slatted wood credenza + V-stand + thin flat-panel TV
      addMesh(g, cachedBox(1.26, 0.44, 0.44), woodMid, 0, 0.24, 0, true, true);
      addMesh(g, cachedBox(1.16, 0.28, 0.03), woodDark, 0, 0.24, 0.22);
      addMesh(g, cachedBox(0.06, 0.08, 0.24), iron, -0.34, 0.49, -0.02);
      addMesh(g, cachedBox(0.06, 0.08, 0.24), iron, 0.34, 0.49, -0.02);
      addMesh(g, cachedBox(1.14, 0.68, 0.05), iron, 0, 0.86, -0.04, true);
      addMesh(g, cachedBox(1.06, 0.6, 0.015), mat(0x0b1220, 0.1, 0.55), 0, 0.86, -0.01);
      return g;
    }

    case 'cash_register': {
      addMesh(g, cachedBox(1.02, 0.84, 0.68), woodMid, 0, 0.42, 0, true, true);
      addMesh(g, cachedBox(1.08, 0.05, 0.74), mat(0xd6d3cc, 0.35), 0, 0.86, 0);
      // Cash drawer
      addMesh(g, cachedBox(0.52, 0.14, 0.44), iron, 0, 0.95, 0);
      addMesh(g, cachedBox(0.14, 0.03, 0.02), chrome, 0, 0.95, 0.23);
      // Angled POS touchscreen
      const scr = addMesh(g, cachedBox(0.38, 0.26, 0.04), sharedMats.posScreen, 0, 1.15, -0.05);
      scr.rotation.x = -0.35;
      // Receipt roll
      addMesh(g, cachedCyl(0.04, 0.04, 0.08, 8), mat(0xf8fafc, 0.9), 0.22, 1.05, 0.12).rotation.z = Math.PI / 2;
      return g;
    }

    case 'coffee_machine': {
      addMesh(g, cachedBox(1.0, 0.84, 0.64), woodMid, 0, 0.42, 0, true, true);
      addMesh(g, cachedBox(1.06, 0.05, 0.7), mat(0xd6d3cc, 0.35), 0, 0.86, 0);
      // Brushed espresso body + drip tray + portafilter + steam wand + 2 cups
      addMesh(g, cachedBox(0.56, 0.48, 0.38), chrome, 0, 1.12, -0.04, true);
      addMesh(g, cachedBox(0.54, 0.06, 0.18), iron, 0, 0.91, 0.18);
      addMesh(g, cachedBox(0.18, 0.08, 0.1), iron, -0.1, 1.1, 0.16);
      const pf = addMesh(g, cachedCyl(0.015, 0.015, 0.16, 6), woodDark, -0.1, 1.06, 0.25);
      pf.rotation.x = Math.PI / 2;
      addMesh(g, cachedCyl(0.008, 0.008, 0.18, 6), chrome, 0.18, 1.02, 0.18).rotation.x = 0.25;
      for (const cx of [-0.14, 0.04]) {
        addMesh(g, cachedCyl(0.036, 0.028, 0.065, 8), ceramic, cx, 0.97, 0.2);
      }
      return g;
    }

    case 'radio': {
      addMesh(g, cachedBox(0.95, 0.76, 0.62), woodMid, 0, 0.38, 0, true, true);
      // Vintage walnut radio cabinet + speaker grill + lit analog dial + antenna
      addMesh(g, cachedBox(0.48, 0.26, 0.24), mat(0x6c3d22, 0.58), 0, 0.89, 0, true);
      addMesh(g, cachedBox(0.24, 0.18, 0.02), mat(0xcbb89d, 0.92), -0.09, 0.89, 0.125);
      addMesh(
        g,
        cachedBox(0.16, 0.06, 0.02),
        sharedMats.radioDial,
        0.13,
        0.95,
        0.125,
      );
      for (const kx of [0.09, 0.18]) {
        addMesh(g, cachedCyl(0.022, 0.022, 0.03, 8), brass, kx, 0.84, 0.13).rotation.x = Math.PI / 2;
      }
      const ant = addMesh(g, cachedCyl(0.006, 0.008, 0.42, 6), chrome, -0.18, 1.18, -0.06);
      ant.rotation.z = -0.3;
      return g;
    }

    case 'plant_pot': {
      addMesh(g, cachedCyl(0.24, 0.16, 0.4, 10), lib.terracottaPot, 0, 0.2, 0, true);
      addMesh(g, cachedCyl(0.26, 0.24, 0.06, 10), lib.terracottaPot, 0, 0.41, 0);
      addMesh(g, cachedCyl(0.22, 0.22, 0.03, 10), mat(0x3e2d1e, 0.96), 0, 0.425, 0);
      // Arching fan leaves
      const leafMat = mat(0x3a7a38, 0.82);
      for (let i = 0; i < 6; i += 1) {
        const a = (i / 6) * Math.PI * 2;
        const leaf = addMesh(g, cachedSphere(0.16, 7, 6), leafMat, Math.cos(a) * 0.14, 0.58 + (i % 2) * 0.08, Math.sin(a) * 0.14, false);
        leaf.scale.set(0.65, 1.45, 0.4);
        leaf.rotation.set(Math.sin(a) * 0.45, -a, Math.cos(a) * -0.45);
      }
      return g;
    }

    default: {
      addMesh(g, cachedBox(0.8, 0.8, 0.8), woodMid, 0, 0.4, 0, true);
      return g;
    }
  }
}
