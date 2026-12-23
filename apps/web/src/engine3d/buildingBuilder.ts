import * as THREE from 'three';
import {
  BuildingFootprint,
  Chunk,
  EdgeKind,
  FurnitureKind,
  FurnitureProp,
  edgeKey,
  isResidentialBuildingKind,
  roomKey,
} from '@precious/core';
import type { MaterialLibrary3D } from './proceduralTextures';
import { TILE_WORLD_SIZE, tileToWorld3D } from './worldCoords';

export interface BuiltDoorRef {
  key: string;
  pivot: THREE.Group;
  baseRotY: number;
  isOpen: boolean;
  isLocked: boolean;
  lockBadge?: THREE.Mesh;
}

export interface BuiltBuilding3D {
  id: string;
  footprint: BuildingFootprint;
  root: THREE.Group;
  roofGroup: THREE.Group;
  cutawayWalls: THREE.Mesh[];
  fullWalls: THREE.Mesh[];
  interiorLight: THREE.PointLight | null;
  interiorBulbs: THREE.MeshStandardMaterial[];
  windowGlassMats: THREE.MeshStandardMaterial[];
  doors: BuiltDoorRef[];
  centerWorldX: number;
  centerWorldZ: number;
}

function makeSignTexture(label: string, bgHex: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  const hex = `#${bgHex.toString(16).padStart(6, '0')}`;
  ctx.fillStyle = hex;
  ctx.fillRect(0, 0, 512, 128);
  ctx.strokeStyle = 'rgba(255,255,255,0.65)';
  ctx.lineWidth = 8;
  ctx.strokeRect(8, 8, 496, 112);
  ctx.fillStyle = '#f8fafc';
  ctx.font = 'bold 58px system-ui, -apple-system, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label.toUpperCase().slice(0, 14), 256, 68);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeAwningTexture(colorA: number, colorB: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  const hexA = `#${colorA.toString(16).padStart(6, '0')}`;
  const hexB = `#${colorB.toString(16).padStart(6, '0')}`;
  const stripes = 8;
  const w = 256 / stripes;
  for (let i = 0; i < stripes; i += 1) {
    ctx.fillStyle = i % 2 === 0 ? hexA : hexB;
    ctx.fillRect(i * w, 0, w, 128);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function buildFurnitureMesh(prop: FurnitureProp): THREE.Group {
  const g = new THREE.Group();
  const baseY = 0.17;
  const p = tileToWorld3D(prop.tx, prop.ty, baseY);
  g.position.set(p.x, p.y, p.z);
  const rotY =
    prop.facing === 'E'
      ? Math.PI / 2
      : prop.facing === 'W'
        ? -Math.PI / 2
        : prop.facing === 'N'
          ? Math.PI
          : 0;
  g.rotation.y = rotY;

  const mat = (color: number, roughness = 0.72, metalness = 0.06) =>
    new THREE.MeshStandardMaterial({ color, roughness, metalness });

  const kind: FurnitureKind = prop.kind;
  switch (kind) {
    case 'rug': {
      const rug = new THREE.Mesh(
        new THREE.BoxGeometry(1.75, 0.025, 1.45),
        mat(0x8c3b32, 0.96, 0),
      );
      rug.position.y = 0.015;
      rug.receiveShadow = true;
      g.add(rug);
      return g;
    }
    case 'bed':
    case 'medical_bed': {
      const isMed = kind === 'medical_bed';
      const frame = new THREE.Mesh(
        new THREE.BoxGeometry(1.38, 0.34, 1.78),
        mat(isMed ? 0xdbeafe : 0x5c3e28, 0.65),
      );
      frame.position.y = 0.22;
      frame.castShadow = true;
      g.add(frame);
      const mattress = new THREE.Mesh(
        new THREE.BoxGeometry(1.26, 0.22, 1.66),
        mat(isMed ? 0xf8fafc : 0xe2e8f0, 0.9),
      );
      mattress.position.y = 0.45;
      g.add(mattress);
      const blanket = new THREE.Mesh(
        new THREE.BoxGeometry(1.28, 0.14, 1.0),
        mat(isMed ? 0x3b82f6 : 0x2f5d8a, 0.92),
      );
      blanket.position.set(0, 0.54, 0.28);
      g.add(blanket);
      const pillow = new THREE.Mesh(
        new THREE.BoxGeometry(0.92, 0.14, 0.4),
        mat(0xffffff, 0.95),
      );
      pillow.position.set(0, 0.59, -0.55);
      g.add(pillow);
      return g;
    }
    case 'fridge': {
      const body = new THREE.Mesh(
        new THREE.BoxGeometry(0.88, 1.82, 0.8),
        mat(0xe5e9ee, 0.28, 0.35),
      );
      body.position.y = 0.91;
      body.castShadow = true;
      g.add(body);
      const handle = new THREE.Mesh(
        new THREE.BoxGeometry(0.05, 0.46, 0.08),
        mat(0x64748b, 0.25, 0.7),
      );
      handle.position.set(-0.28, 1.15, 0.43);
      g.add(handle);
      return g;
    }
    case 'stove': {
      const body = new THREE.Mesh(
        new THREE.BoxGeometry(0.95, 0.88, 0.85),
        mat(0x374151, 0.38, 0.55),
      );
      body.position.y = 0.44;
      body.castShadow = true;
      g.add(body);
      for (const [bx, bz] of [
        [-0.22, -0.18],
        [0.22, -0.18],
        [-0.22, 0.18],
        [0.22, 0.18],
      ] as const) {
        const b = new THREE.Mesh(
          new THREE.CylinderGeometry(0.11, 0.11, 0.04, 10),
          mat(0x111827, 0.5),
        );
        b.position.set(bx, 0.9, bz);
        g.add(b);
      }
      return g;
    }
    case 'sofa': {
      const seat = new THREE.Mesh(
        new THREE.BoxGeometry(1.62, 0.42, 0.82),
        mat(0x4b5c6e, 0.92),
      );
      seat.position.y = 0.26;
      seat.castShadow = true;
      g.add(seat);
      const back = new THREE.Mesh(
        new THREE.BoxGeometry(1.62, 0.55, 0.22),
        mat(0x3f4e5e, 0.92),
      );
      back.position.set(0, 0.62, -0.32);
      g.add(back);
      for (const ox of [-0.72, 0.72]) {
        const arm = new THREE.Mesh(
          new THREE.BoxGeometry(0.18, 0.36, 0.82),
          mat(0x3f4e5e, 0.92),
        );
        arm.position.set(ox, 0.5, 0);
        g.add(arm);
      }
      return g;
    }
    case 'table':
    case 'dining_table':
    case 'desk': {
      const top = new THREE.Mesh(
        new THREE.BoxGeometry(1.38, 0.08, 0.95),
        mat(kind === 'desk' ? 0x6b4a30 : 0x855a37, 0.68),
      );
      top.position.y = 0.74;
      top.castShadow = true;
      top.receiveShadow = true;
      g.add(top);
      for (const [lx, lz] of [
        [-0.58, -0.38],
        [0.58, -0.38],
        [-0.58, 0.38],
        [0.58, 0.38],
      ] as const) {
        const leg = new THREE.Mesh(
          new THREE.BoxGeometry(0.08, 0.72, 0.08),
          mat(0x4d331f, 0.78),
        );
        leg.position.set(lx, 0.36, lz);
        g.add(leg);
      }
      return g;
    }
    case 'chair': {
      const seat = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.07, 0.48), mat(0x7c5132));
      seat.position.y = 0.46;
      seat.castShadow = true;
      g.add(seat);
      const back = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.46, 0.07), mat(0x694228));
      back.position.set(0, 0.72, -0.2);
      g.add(back);
      return g;
    }
    case 'bookshelf':
    case 'display_shelf':
    case 'wardrobe':
    case 'cabinet': {
      const h = kind === 'cabinet' ? 1.15 : 1.92;
      const col =
        kind === 'wardrobe'
          ? 0x6b482f
          : kind === 'display_shelf'
            ? 0x475569
            : 0x744c2e;
      const box = new THREE.Mesh(
        new THREE.BoxGeometry(1.18, h, 0.56),
        mat(col, 0.78),
      );
      box.position.y = h * 0.5;
      box.castShadow = true;
      g.add(box);
      if (kind === 'bookshelf') {
        const bookColors = [0x991b1b, 0x1d4ed8, 0x15803d, 0xb45309, 0x6d28d9];
        for (let row = 0; row < 3; row += 1) {
          const bk = new THREE.Mesh(
            new THREE.BoxGeometry(0.96, 0.24, 0.18),
            mat(bookColors[row % bookColors.length]!, 0.85),
          );
          bk.position.set(0, 0.55 + row * 0.45, 0.22);
          g.add(bk);
        }
      }
      return g;
    }
    case 'lamp': {
      const pole = new THREE.Mesh(
        new THREE.CylinderGeometry(0.03, 0.08, 1.45, 8),
        mat(0x475569, 0.4, 0.65),
      );
      pole.position.y = 0.72;
      g.add(pole);
      const shade = new THREE.Mesh(
        new THREE.ConeGeometry(0.28, 0.34, 10, 1, true),
        new THREE.MeshStandardMaterial({
          color: 0xfff3cf,
          emissive: 0xffd07a,
          emissiveIntensity: 0.75,
          side: THREE.DoubleSide,
        }),
      );
      shade.position.y = 1.45;
      g.add(shade);
      return g;
    }
    case 'tv': {
      const stand = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.45, 0.45), mat(0x334155));
      stand.position.y = 0.22;
      g.add(stand);
      const screen = new THREE.Mesh(
        new THREE.BoxGeometry(1.02, 0.62, 0.07),
        new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.15, metalness: 0.6 }),
      );
      screen.position.set(0, 0.82, -0.05);
      g.add(screen);
      return g;
    }
    case 'counter':
    case 'pastry_case': {
      const body = new THREE.Mesh(
        new THREE.BoxGeometry(1.55, 0.94, 0.76),
        mat(kind === 'pastry_case' ? 0xd97706 : 0x5d432e, 0.65),
      );
      body.position.y = 0.47;
      body.castShadow = true;
      g.add(body);
      if (kind === 'pastry_case') {
        const glass = new THREE.Mesh(
          new THREE.BoxGeometry(1.48, 0.42, 0.68),
          new THREE.MeshStandardMaterial({ color: 0xdbeafe, transparent: true, opacity: 0.45 }),
        );
        glass.position.y = 1.15;
        g.add(glass);
      }
      return g;
    }
    case 'cash_register':
    case 'coffee_machine':
    case 'radio': {
      const body = new THREE.Mesh(
        new THREE.BoxGeometry(0.55, 0.42, 0.42),
        mat(kind === 'radio' ? 0x7c2d12 : 0x334155, 0.4, 0.5),
      );
      body.position.y = 0.95;
      g.add(body);
      const base = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.74, 0.65), mat(0x5b422d));
      base.position.y = 0.37;
      g.add(base);
      return g;
    }
    case 'plant_pot': {
      const pot = new THREE.Mesh(
        new THREE.CylinderGeometry(0.22, 0.16, 0.38, 8),
        mat(0x9a4b32, 0.88),
      );
      pot.position.y = 0.19;
      g.add(pot);
      const leaf = new THREE.Mesh(new THREE.DodecahedronGeometry(0.28, 1), mat(0x3f7b37, 0.9));
      leaf.position.y = 0.52;
      g.add(leaf);
      return g;
    }
    case 'sink':
    case 'toilet':
    case 'shower':
    default: {
      const h = kind === 'shower' ? 2.0 : 0.85;
      const box = new THREE.Mesh(
        new THREE.BoxGeometry(0.85, h, 0.85),
        mat(kind === 'shower' ? 0xcbe8ff : 0xf1f5f9, 0.35),
      );
      box.position.y = h * 0.5;
      g.add(box);
      return g;
    }
  }
}

export function buildChunkBuildings3D(
  chunk: Chunk,
  lib: MaterialLibrary3D,
): BuiltBuilding3D[] {
  const results: BuiltBuilding3D[] = [];
  const wallH_res = 3.2;
  const wallH_com = 3.85;
  const wallThick = 0.18;

  for (const fp of chunk.buildings) {
    const isRes = isResidentialBuildingKind(fp.kind);
    const wallH = isRes ? wallH_res : wallH_com;
    const root = new THREE.Group();
    const roofGroup = new THREE.Group();
    const cutawayWalls: THREE.Mesh[] = [];
    const fullWalls: THREE.Mesh[] = [];
    const interiorBulbs: THREE.MeshStandardMaterial[] = [];
    const windowGlassMats: THREE.MeshStandardMaterial[] = [];
    const doors: BuiltDoorRef[] = [];

    const facadeColor =
      fp.style?.facadeColor ??
      (fp.palette === 'slate' ? 0xcbd5e1 : fp.palette === 'brick' ? 0xd8a88d : 0xebe0cd);
    const roofColor =
      fp.style?.roofColor ??
      (fp.palette === 'slate' ? 0x3b4859 : fp.palette === 'brick' ? 0x7c3e32 : 0xb35536);

    const extWallMat = new THREE.MeshStandardMaterial({
      color: facadeColor,
      map: fp.palette === 'brick' ? lib.brickMap : lib.stuccoMap,
      roughness: 0.86,
      metalness: 0.02,
    });
    const intWallMat = new THREE.MeshStandardMaterial({
      color: 0xe9e4db,
      roughness: 0.9,
      metalness: 0.0,
    });
    const trimMat = new THREE.MeshStandardMaterial({ color: 0xf4f1eb, roughness: 0.72 });
    const frameMat = new THREE.MeshStandardMaterial({ color: 0x4b3626, roughness: 0.68 });
    const doorMat = new THREE.MeshStandardMaterial({
      color: fp.style?.doorStyle === 'painted' ? 0x2b506e : 0x6f4729,
      roughness: 0.62,
    });

    const minX = (fp.minTx - 0.5) * TILE_WORLD_SIZE;
    const maxX = (fp.maxTx + 0.5) * TILE_WORLD_SIZE;
    const minZ = (fp.minTy - 0.5) * TILE_WORLD_SIZE;
    const maxZ = (fp.maxTy + 0.5) * TILE_WORLD_SIZE;
    const widthM = maxX - minX;
    const depthM = maxZ - minZ;
    const centerWorldX = (minX + maxX) * 0.5;
    const centerWorldZ = (minZ + maxZ) * 0.5;

    const addEdgeWall = (
      tx: number,
      ty: number,
      side: 'north' | 'west',
      edge: EdgeKind,
      isExteriorSouthOrEast: boolean,
    ) => {
      if (edge === 'none') return;
      const eKey = edgeKey(tx, ty, side);
      const isNorth = side === 'north';
      const ex = isNorth ? tx * TILE_WORLD_SIZE : (tx - 0.5) * TILE_WORLD_SIZE;
      const ez = isNorth ? (ty - 0.5) * TILE_WORLD_SIZE : ty * TILE_WORLD_SIZE;
      const baseRotY = isNorth ? 0 : Math.PI / 2;

      const mat =
        tx === fp.minTx || tx === fp.maxTx || ty === fp.minTy || ty === fp.maxTy
          ? extWallMat
          : intWallMat;

      if (edge === 'wall') {
        const w = new THREE.Mesh(
          new THREE.BoxGeometry(TILE_WORLD_SIZE + wallThick * 0.4, wallH, wallThick),
          mat,
        );
        w.position.set(ex, 0.17 + wallH * 0.5, ez);
        w.rotation.y = baseRotY;
        w.castShadow = true;
        w.receiveShadow = true;
        root.add(w);
        fullWalls.push(w);
        if (isExteriorSouthOrEast) cutawayWalls.push(w);
      } else if (edge === 'window') {
        const sill = new THREE.Mesh(new THREE.BoxGeometry(TILE_WORLD_SIZE, 0.95, wallThick), mat);
        sill.position.set(ex, 0.17 + 0.475, ez);
        sill.rotation.y = baseRotY;
        sill.castShadow = true;
        root.add(sill);
        fullWalls.push(sill);

        const header = new THREE.Mesh(new THREE.BoxGeometry(TILE_WORLD_SIZE, wallH - 2.15, wallThick), mat);
        header.position.set(ex, 0.17 + 2.15 + (wallH - 2.15) * 0.5, ez);
        header.rotation.y = baseRotY;
        root.add(header);
        if (isExteriorSouthOrEast) cutawayWalls.push(header);

        const pillarGeo = new THREE.BoxGeometry(0.42, 1.2, wallThick);
        for (const sideOff of [-0.79, 0.79]) {
          const p = new THREE.Mesh(pillarGeo, mat);
          const ox = isNorth ? sideOff : 0;
          const oz = isNorth ? 0 : sideOff;
          p.position.set(ex + ox, 0.17 + 1.55, ez + oz);
          p.rotation.y = baseRotY;
          root.add(p);
          if (isExteriorSouthOrEast) cutawayWalls.push(p);
        }

        const glassMat = new THREE.MeshStandardMaterial({
          color: 0xaad4f5,
          emissive: 0xffd280,
          emissiveIntensity: 0.08,
          roughness: 0.1,
          metalness: 0.25,
          transparent: true,
          opacity: 0.62,
        });
        windowGlassMats.push(glassMat);
        const glass = new THREE.Mesh(new THREE.BoxGeometry(1.16, 1.2, 0.05), glassMat);
        glass.position.set(ex, 0.17 + 1.55, ez);
        glass.rotation.y = baseRotY;
        root.add(glass);

        const mullion = new THREE.Mesh(new THREE.BoxGeometry(1.22, 0.07, 0.08), trimMat);
        mullion.position.set(ex, 0.17 + 1.55, ez);
        mullion.rotation.y = baseRotY;
        root.add(mullion);
      } else if (edge === 'door_closed' || edge === 'door_open' || edge === 'door_locked') {
        const doorW = 1.08;
        const doorH = 2.18;
        const sideW = (TILE_WORLD_SIZE - doorW) * 0.5;
        for (const dir of [-1, 1]) {
          const pier = new THREE.Mesh(new THREE.BoxGeometry(sideW, wallH, wallThick), mat);
          const shift = dir * (doorW * 0.5 + sideW * 0.5);
          pier.position.set(
            ex + (isNorth ? shift : 0),
            0.17 + wallH * 0.5,
            ez + (isNorth ? 0 : shift),
          );
          pier.rotation.y = baseRotY;
          pier.castShadow = true;
          root.add(pier);
          if (isExteriorSouthOrEast) cutawayWalls.push(pier);
        }
        const transom = new THREE.Mesh(
          new THREE.BoxGeometry(doorW, wallH - doorH, wallThick),
          mat,
        );
        transom.position.set(ex, 0.17 + doorH + (wallH - doorH) * 0.5, ez);
        transom.rotation.y = baseRotY;
        root.add(transom);
        if (isExteriorSouthOrEast) cutawayWalls.push(transom);

        // Hinged door pivot at left edge
        const pivot = new THREE.Group();
        pivot.position.set(
          ex + (isNorth ? -doorW * 0.5 : 0),
          0.17,
          ez + (isNorth ? 0 : -doorW * 0.5),
        );
        pivot.rotation.y = baseRotY;
        const leaf = new THREE.Mesh(new THREE.BoxGeometry(doorW, doorH, 0.08), doorMat);
        leaf.position.set(doorW * 0.5, doorH * 0.5, 0);
        leaf.castShadow = true;
        pivot.add(leaf);
        const knob = new THREE.Mesh(
          new THREE.SphereGeometry(0.05, 8, 8),
          new THREE.MeshStandardMaterial({ color: 0xe5b84b, metalness: 0.85, roughness: 0.2 }),
        );
        knob.position.set(doorW - 0.14, 1.02, 0.07);
        pivot.add(knob);
        const frameTop = new THREE.Mesh(new THREE.BoxGeometry(doorW + 0.16, 0.1, 0.22), frameMat);
        frameTop.position.set(ex, 0.17 + doorH + 0.02, ez);
        frameTop.rotation.y = baseRotY;
        root.add(frameTop);

        let lockBadge: THREE.Mesh | undefined;
        if (edge === 'door_locked') {
          lockBadge = new THREE.Mesh(
            new THREE.BoxGeometry(0.18, 0.22, 0.14),
            new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.35 }),
          );
          lockBadge.position.set(doorW - 0.14, 1.15, 0.08);
          pivot.add(lockBadge);
        }

        root.add(pivot);
        doors.push({
          key: eKey,
          pivot,
          baseRotY,
          isOpen: edge === 'door_open',
          isLocked: edge === 'door_locked',
          lockBadge,
        });
      }
    };

    // Walk building tile bounds plus +1 south/east edge boundary
    for (let ty = fp.minTy; ty <= fp.maxTy + 1; ty += 1) {
      for (let tx = fp.minTx; tx <= fp.maxTx + 1; tx += 1) {
        const edge = chunk.edges[`${tx},${ty}`];
        if (!edge) continue;
        if (tx <= fp.maxTx) {
          addEdgeWall(tx, ty, 'north', edge.north, ty === fp.maxTy + 1);
        }
        if (ty <= fp.maxTy) {
          addEdgeWall(tx, ty, 'west', edge.west, tx === fp.maxTx + 1);
        }
      }
    }

    // Add furniture belonging to this building
    for (const furn of chunk.furniture) {
      if (furn.buildingId === fp.id) {
        root.add(buildFurnitureMesh(furn));
      }
    }

    // Ceiling & interior light fixture
    const ceilMat = new THREE.MeshStandardMaterial({ color: 0xf1eee9, roughness: 0.92, side: THREE.DoubleSide });
    const ceiling = new THREE.Mesh(new THREE.PlaneGeometry(widthM - 0.1, depthM - 0.1), ceilMat);
    ceiling.rotation.x = Math.PI / 2;
    ceiling.position.set(centerWorldX, 0.17 + wallH - 0.04, centerWorldZ);
    roofGroup.add(ceiling);

    // Warm interior ceiling lamp bulb (visible in 1P/3P & casts light when lit)
    const bulbMat = new THREE.MeshStandardMaterial({
      color: 0xfff8dc,
      emissive: 0xffd17a,
      emissiveIntensity: 0.2,
      roughness: 0.3,
    });
    interiorBulbs.push(bulbMat);
    const bulb = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.34, 0.12, 12), bulbMat);
    bulb.position.set(centerWorldX, 0.17 + wallH - 0.12, centerWorldZ);
    roofGroup.add(bulb);

    let interiorLight: THREE.PointLight | null = null;
    if (fp.kind === 'player_home' || fp.kind === 'market_building' || fp.kind === 'work_building' || fp.kind === 'cafe' || fp.kind === 'clinic' || fp.kind === 'bakery') {
      interiorLight = new THREE.PointLight(0xffe1a8, 0, Math.max(widthM, depthM) * 1.45, 1.3);
      interiorLight.position.set(centerWorldX, 0.17 + wallH - 0.55, centerWorldZ);
      interiorLight.castShadow = false;
      root.add(interiorLight);
    }

    // Roof geometry
    if (isRes) {
      const overhang = 0.55;
      const rw = widthM + overhang * 2;
      const rd = depthM + overhang * 2;
      const roofH = Math.min(2.8, Math.max(1.65, Math.min(widthM, depthM) * 0.26));
      const roofMat = new THREE.MeshStandardMaterial({
        color: roofColor,
        map: fp.palette === 'slate' ? lib.shingleMap : lib.roofTileMap,
        roughness: 0.84,
      });
      // Hip roof built as 4-sided pyramid stretched to building aspect ratio
      const roofGeo = new THREE.ConeGeometry(Math.SQRT1_2, 1, 4);
      roofGeo.rotateY(Math.PI / 4);
      const roofMesh = new THREE.Mesh(roofGeo, roofMat);
      roofMesh.scale.set(rw, roofH, rd);
      roofMesh.position.set(centerWorldX, 0.17 + wallH + roofH * 0.5 - 0.08, centerWorldZ);
      roofMesh.castShadow = true;
      roofMesh.receiveShadow = true;
      roofGroup.add(roofMesh);

      if (fp.exterior?.rooftopFeatures?.includes('chimney') || fp.kind === 'player_home') {
        const chim = new THREE.Mesh(
          new THREE.BoxGeometry(0.68, 1.45, 0.68),
          new THREE.MeshStandardMaterial({ color: 0x8b4536, roughness: 0.9 }),
        );
        chim.position.set(
          centerWorldX + widthM * 0.24,
          0.17 + wallH + roofH * 0.68,
          centerWorldZ - depthM * 0.18,
        );
        chim.castShadow = true;
        roofGroup.add(chim);
      }
    } else {
      // Commercial flat roof with crisp parapet rim
      const flatMat = new THREE.MeshStandardMaterial({
        color: 0x4b5563,
        roughness: 0.94,
      });
      const deck = new THREE.Mesh(new THREE.BoxGeometry(widthM + 0.3, 0.24, depthM + 0.3), flatMat);
      deck.position.set(centerWorldX, 0.17 + wallH + 0.1, centerWorldZ);
      deck.castShadow = true;
      deck.receiveShadow = true;
      roofGroup.add(deck);

      // Low parapet wall
      const pH = 0.42;
      const pGeoEW = new THREE.BoxGeometry(widthM + 0.36, pH, 0.22);
      const pGeoNS = new THREE.BoxGeometry(0.22, pH, depthM + 0.36);
      const pNorth = new THREE.Mesh(pGeoEW, trimMat);
      pNorth.position.set(centerWorldX, 0.17 + wallH + 0.4, minZ - 0.08);
      const pSouth = new THREE.Mesh(pGeoEW, trimMat);
      pSouth.position.set(centerWorldX, 0.17 + wallH + 0.4, maxZ + 0.08);
      const pWest = new THREE.Mesh(pGeoNS, trimMat);
      pWest.position.set(minX - 0.08, 0.17 + wallH + 0.4, centerWorldZ);
      const pEast = new THREE.Mesh(pGeoNS, trimMat);
      pEast.position.set(maxX + 0.08, 0.17 + wallH + 0.4, centerWorldZ);
      roofGroup.add(pNorth, pSouth, pWest, pEast);

      // Rooftop AC unit detail
      const ac = new THREE.Mesh(
        new THREE.BoxGeometry(1.1, 0.65, 0.95),
        new THREE.MeshStandardMaterial({ color: 0xcbd5e1, roughness: 0.55, metalness: 0.45 }),
      );
      ac.position.set(centerWorldX - widthM * 0.2, 0.17 + wallH + 0.55, centerWorldZ - depthM * 0.15);
      ac.castShadow = true;
      roofGroup.add(ac);

      // Commercial striped awning mounted cleanly at y = 2.45m on south facade
      const awningColor = fp.exterior?.awningColor ?? 0x059669;
      const awningStripe = fp.exterior?.awningStripeColor ?? 0xf8fafc;
      const awningTex = makeAwningTexture(awningColor, awningStripe);
      const awning = new THREE.Mesh(
        new THREE.BoxGeometry(Math.min(widthM - 0.6, 5.2), 0.16, 1.35),
        new THREE.MeshStandardMaterial({ map: awningTex, roughness: 0.78 }),
      );
      awning.position.set(centerWorldX, 0.17 + 2.42, maxZ + 0.65);
      awning.rotation.x = 0.26;
      awning.castShadow = true;
      root.add(awning);

      // Crisp 3D signboard mounted CLEANLY ABOVE awning (y = 3.45m) so it NEVER clips!
      const signLabel = fp.exterior?.signText ?? fp.name;
      const signBg = fp.exterior?.signColor ?? awningColor;
      const signTex = makeSignTexture(signLabel, signBg);
      const signBoard = new THREE.Mesh(
        new THREE.BoxGeometry(Math.min(widthM - 0.4, 4.4), 0.85, 0.18),
        new THREE.MeshStandardMaterial({ map: signTex, roughness: 0.42 }),
      );
      signBoard.position.set(centerWorldX, 0.17 + wallH + 0.12, maxZ + 0.22);
      signBoard.castShadow = true;
      root.add(signBoard);
    }

    // Subtle glowing roof sign for player_home only when in isometric or distant? No, keep architecture clean!
    if (fp.kind === 'player_home') {
      const doorX = fp.doorTile.tx * TILE_WORLD_SIZE;
      const porch = new THREE.Mesh(
        new THREE.BoxGeometry(2.1, 0.16, 0.9),
        new THREE.MeshStandardMaterial({ color: 0xc2b9ae, roughness: 0.88 }),
      );
      porch.position.set(doorX, 0.14, maxZ + 0.42);
      root.add(porch);
    }

    root.add(roofGroup);

    // Silence unused import warning
    void roomKey;

    results.push({
      id: fp.id,
      footprint: fp,
      root,
      roofGroup,
      cutawayWalls,
      fullWalls,
      interiorLight,
      interiorBulbs,
      windowGlassMats,
      doors,
      centerWorldX,
      centerWorldZ,
    });
  }

  return results;
}

export function updateBuildingsState(
  buildings: BuiltBuilding3D[],
  params: {
    activeBuildingId: string | null;
    isIsometric: boolean;
    openDoors: ReadonlySet<string>;
    lockedDoors: ReadonlySet<string>;
    litRooms: ReadonlySet<string>;
    lightsOnFactor: number;
    dt: number;
  },
): void {
  const { activeBuildingId, isIsometric, openDoors, lockedDoors, litRooms, lightsOnFactor, dt } =
    params;

  for (const b of buildings) {
    // Cutaway ONLY in isometric when player is inside this building;
    // in 1st person & 3rd person, KEEP real roofs, ceilings, and walls!
    const cutaway = isIsometric && activeBuildingId === b.id;
    b.roofGroup.visible = !cutaway;
    for (const w of b.cutawayWalls) {
      w.visible = !cutaway;
    }

    // Interior warm lighting driven by litRooms prefix match (`buildingId:roomKind`)
    let anyRoomLit = false;
    const prefix = `${b.id}:`;
    for (const rk of litRooms) {
      if (rk.startsWith(prefix)) {
        anyRoomLit = true;
        break;
      }
    }
    const isPlayerInside = activeBuildingId === b.id;
    const targetLightIntensity =
      anyRoomLit ? 22 : isPlayerInside ? 12 : lightsOnFactor > 0.5 ? 6 : 0;

    if (b.interiorLight) {
      b.interiorLight.intensity += (targetLightIntensity - b.interiorLight.intensity) * Math.min(1, dt * 8);
    }
    for (const bm of b.interiorBulbs) {
      bm.emissiveIntensity = anyRoomLit ? 2.2 : isPlayerInside ? 1.1 : 0.15;
    }
    for (const gm of b.windowGlassMats) {
      gm.emissiveIntensity = lightsOnFactor > 0.5 || anyRoomLit ? 0.65 : 0.06;
    }

    // Animate hinged doors swinging smoothly
    for (const d of b.doors) {
      const openNow = openDoors.has(d.key);
      const lockedNow = lockedDoors.has(d.key);
      d.isOpen = openNow;
      d.isLocked = lockedNow;
      const targetRot = d.baseRotY + (openNow ? Math.PI * 0.48 : 0);
      d.pivot.rotation.y += (targetRot - d.pivot.rotation.y) * Math.min(1, dt * 10);
      if (d.lockBadge) {
        d.lockBadge.visible = lockedNow;
      }
    }
  }
}
