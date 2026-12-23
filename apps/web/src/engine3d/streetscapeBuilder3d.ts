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
import { TILE_WORLD_SIZE, tileToWorld3D } from './worldCoords';

function facingToYaw(facing: CardinalFacing): number {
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
}

export interface BuiltChunkStreetscape {
  group: THREE.Group;
  swayTrees: THREE.Object3D[];
  streetLights: StreetLightAnchor[];
  trafficLights: TrafficLightEntry[];
  waterJets: THREE.Mesh[];
  propMeshMap: Map<string, THREE.Object3D>;
}

function makeStandardMat(color: number, roughness = 0.78, metalness = 0.05): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ color, roughness, metalness });
}

export function buildChunkStreetscape3D(chunk: Chunk): BuiltChunkStreetscape {
  const group = new THREE.Group();
  const swayTrees: THREE.Object3D[] = [];
  const streetLights: StreetLightAnchor[] = [];
  const trafficLights: TrafficLightEntry[] = [];
  const waterJets: THREE.Mesh[] = [];
  const propMeshMap = new Map<string, THREE.Object3D>();

  for (const prop of chunk.streetProps) {
    const built = buildPropMesh(prop, swayTrees, streetLights, trafficLights, waterJets);
    if (built) {
      built.userData.propId = prop.id;
      built.userData.propKind = prop.kind;
      propMeshMap.set(prop.id, built);
      group.add(built);
    }
  }

  return { group, swayTrees, streetLights, trafficLights, waterJets, propMeshMap };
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
    for (const s of streetscapes) {
      const mesh = s.propMeshMap.get(bp.id);
      if (mesh && !mesh.userData.knockedDown) {
        mesh.userData.knockedDown = true;
        mesh.rotation.z = bp.dirX >= 0 ? -1.25 : 1.25;
        mesh.rotation.x = bp.dirY >= 0 ? 0.5 : -0.5;
        mesh.position.y = 0.22;
      }
    }
    // Animated blue/white water geyser bursting from broken fire hydrant
    if (!paused && bp.kind === 'fire_hydrant') {
      const p = tileToWorld3D(bp.tx, bp.ty, 0.45);
      lighting.spawnParticle(
        p.x + Math.sin(simTime * 19) * 0.12,
        p.y,
        p.z + Math.cos(simTime * 23) * 0.12,
        Math.sin(simTime * 31) * 1.1,
        4.6 + Math.abs(Math.sin(simTime * 13)) * 1.8,
        Math.cos(simTime * 27) * 1.1,
        0.75,
        0.65,
        'dust',
      );
    }
  }
}

function buildPropMesh(
  prop: StreetProp,
  swayTrees: THREE.Object3D[],
  streetLights: StreetLightAnchor[],
  trafficLights: TrafficLightEntry[],
  waterJets: THREE.Mesh[],
): THREE.Object3D | null {
  const col = getStreetPropCollider(prop);
  const tx = col && col.shape === 'circle' ? col.cx : prop.tx;
  const ty = col && col.shape === 'circle' ? col.cy : prop.ty;
  const pos = tileToWorld3D(tx, ty, 0.14);

  const g = new THREE.Group();
  g.position.set(pos.x, pos.y, pos.z);
  g.rotation.y = facingToYaw(prop.facing);

  switch (prop.kind) {
    case 'park_tree':
    case 'oak_tree':
    case 'flowering_tree':
    case 'birch_tree': {
      const trunkColor = prop.kind === 'birch_tree' ? 0xd9d3c8 : 0x5c3e28;
      const trunk = new THREE.Mesh(
        new THREE.CylinderGeometry(0.14, 0.24, 2.5, 7),
        makeStandardMat(trunkColor, 0.92),
      );
      trunk.position.y = 1.25;
      trunk.castShadow = true;
      trunk.receiveShadow = true;
      g.add(trunk);

      const crown = new THREE.Group();
      crown.position.y = 2.65;
      const leafHex =
        prop.kind === 'flowering_tree'
          ? 0xf4a8c1
          : prop.kind === 'oak_tree'
            ? 0x2f6331
            : prop.kind === 'birch_tree'
              ? 0x6ea248
              : 0x3d7b38;
      const leafMat = makeStandardMat(leafHex, 0.88);
      const offsets: Array<[number, number, number, number]> = [
        [0, 0.7, 0, 1.15],
        [-0.55, 0.25, 0.35, 0.8],
        [0.52, 0.3, -0.32, 0.82],
        [0.2, 0.95, 0.4, 0.68],
      ];
      for (const [ox, oy, oz, rad] of offsets) {
        const s = new THREE.Mesh(new THREE.DodecahedronGeometry(rad, 1), leafMat);
        s.position.set(ox, oy, oz);
        s.castShadow = true;
        crown.add(s);
      }
      g.add(crown);
      swayTrees.push(crown);
      return g;
    }
    case 'pine_tree': {
      const trunk = new THREE.Mesh(
        new THREE.CylinderGeometry(0.12, 0.2, 1.8, 6),
        makeStandardMat(0x523623, 0.92),
      );
      trunk.position.y = 0.9;
      trunk.castShadow = true;
      g.add(trunk);
      const pine = new THREE.Group();
      const mat = makeStandardMat(0x274d30, 0.9);
      for (let i = 0; i < 3; i += 1) {
        const c = new THREE.Mesh(new THREE.ConeGeometry(1.18 - i * 0.26, 1.6, 7), mat);
        c.position.y = 2.0 + i * 0.95;
        c.castShadow = true;
        pine.add(c);
      }
      g.add(pine);
      swayTrees.push(pine);
      return g;
    }
    case 'bush_cluster': {
      const mat = makeStandardMat(0x3f7334, 0.92);
      for (const [ox, oz, r] of [
        [0, 0, 0.46],
        [0.32, 0.2, 0.32],
        [-0.28, 0.16, 0.3],
      ] as const) {
        const m = new THREE.Mesh(new THREE.DodecahedronGeometry(r, 1), mat);
        m.position.set(ox, r * 0.55, oz);
        m.castShadow = true;
        g.add(m);
      }
      return g;
    }
    case 'streetlamp':
    case 'lantern_post': {
      const pole = new THREE.Mesh(
        new THREE.CylinderGeometry(0.06, 0.09, 4.1, 7),
        makeStandardMat(0x374151, 0.48, 0.65),
      );
      pole.position.y = 2.05;
      pole.castShadow = true;
      g.add(pole);

      const arm = new THREE.Mesh(
        new THREE.BoxGeometry(0.65, 0.08, 0.08),
        makeStandardMat(0x374151, 0.48, 0.65),
      );
      arm.position.set(0.28, 4.05, 0);
      g.add(arm);

      const bulbMat = new THREE.MeshStandardMaterial({
        color: 0xfef3c7,
        emissive: 0xffd27d,
        emissiveIntensity: 0.25,
        roughness: 0.25,
      });
      const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.18, 8, 8), bulbMat);
      lamp.position.set(0.54, 3.92, 0);
      g.add(lamp);

      streetLights.push({ x: pos.x, y: pos.y + 3.85, z: pos.z, bulbMat });
      return g;
    }
    case 'traffic_light': {
      const pole = new THREE.Mesh(
        new THREE.CylinderGeometry(0.06, 0.08, 3.8, 7),
        makeStandardMat(0x334155, 0.45, 0.7),
      );
      pole.position.y = 1.9;
      pole.castShadow = true;
      g.add(pole);
      const box = new THREE.Mesh(
        new THREE.BoxGeometry(0.26, 0.78, 0.26),
        makeStandardMat(0x1f2937, 0.5, 0.5),
      );
      box.position.y = 3.55;
      g.add(box);
      const redMat = new THREE.MeshStandardMaterial({ color: 0x3b0d0d, emissive: 0xef4444, emissiveIntensity: 0 });
      const yellowMat = new THREE.MeshStandardMaterial({ color: 0x3b2f0b, emissive: 0xf59e0b, emissiveIntensity: 0 });
      const greenMat = new THREE.MeshStandardMaterial({ color: 0x0b3b1e, emissive: 0x22c55e, emissiveIntensity: 0 });
      const lGeo = new THREE.SphereGeometry(0.08, 8, 8);
      for (const [oy, mat] of [
        [3.78, redMat],
        [3.55, yellowMat],
        [3.32, greenMat],
      ] as const) {
        const lens = new THREE.Mesh(lGeo, mat);
        lens.position.set(0.14, oy, 0);
        g.add(lens);
      }
      const axis: TrafficLightAxis = prop.metadata?.axis === 'ew' ? 'ew' : 'ns';
      trafficLights.push({ axis, redMat, yellowMat, greenMat });
      return g;
    }
    case 'fire_hydrant': {
      const body = new THREE.Mesh(
        new THREE.CylinderGeometry(0.14, 0.16, 0.62, 8),
        makeStandardMat(0xc82333, 0.45, 0.35),
      );
      body.position.y = 0.31;
      body.castShadow = true;
      g.add(body);
      const cap = new THREE.Mesh(
        new THREE.SphereGeometry(0.14, 8, 6),
        makeStandardMat(0xdc3545, 0.4, 0.4),
      );
      cap.position.y = 0.62;
      g.add(cap);
      return g;
    }
    case 'mailbox': {
      const post = new THREE.Mesh(
        new THREE.BoxGeometry(0.1, 0.85, 0.1),
        makeStandardMat(0x523623, 0.88),
      );
      post.position.y = 0.42;
      g.add(post);
      const box = new THREE.Mesh(
        new THREE.BoxGeometry(0.42, 0.28, 0.28),
        makeStandardMat(0x1d4ed8, 0.48, 0.35),
      );
      box.position.y = 0.92;
      box.castShadow = true;
      g.add(box);
      return g;
    }
    case 'trash_bin':
    case 'dumpster': {
      const isDump = prop.kind === 'dumpster';
      const mesh = new THREE.Mesh(
        isDump
          ? new THREE.BoxGeometry(1.4, 1.05, 0.95)
          : new THREE.CylinderGeometry(0.24, 0.2, 0.72, 8),
        makeStandardMat(isDump ? 0x2f5d3f : 0x4b5563, 0.7, 0.3),
      );
      mesh.position.y = isDump ? 0.52 : 0.36;
      mesh.castShadow = true;
      g.add(mesh);
      return g;
    }
    case 'bench': {
      const seat = new THREE.Mesh(
        new THREE.BoxGeometry(1.45, 0.1, 0.52),
        makeStandardMat(0x7c4a26, 0.82),
      );
      seat.position.y = 0.46;
      seat.castShadow = true;
      g.add(seat);
      const back = new THREE.Mesh(
        new THREE.BoxGeometry(1.45, 0.42, 0.08),
        makeStandardMat(0x6e4120, 0.82),
      );
      back.position.set(0, 0.72, -0.22);
      g.add(back);
      for (const ox of [-0.58, 0.58]) {
        const leg = new THREE.Mesh(
          new THREE.BoxGeometry(0.08, 0.46, 0.46),
          makeStandardMat(0x374151, 0.5, 0.6),
        );
        leg.position.set(ox, 0.23, 0);
        g.add(leg);
      }
      return g;
    }
    case 'bus_stop': {
      const roof = new THREE.Mesh(
        new THREE.BoxGeometry(1.9, 0.14, 1.2),
        makeStandardMat(0x1d4ed8, 0.4, 0.35),
      );
      roof.position.y = 2.35;
      roof.castShadow = true;
      g.add(roof);
      const glass = new THREE.Mesh(
        new THREE.BoxGeometry(1.8, 1.9, 0.06),
        new THREE.MeshStandardMaterial({
          color: 0xcbe8ff,
          transparent: true,
          opacity: 0.45,
          roughness: 0.1,
        }),
      );
      glass.position.set(0, 1.25, -0.52);
      g.add(glass);
      for (const ox of [-0.82, 0.82]) {
        const p = new THREE.Mesh(
          new THREE.BoxGeometry(0.1, 2.35, 0.1),
          makeStandardMat(0x334155, 0.45, 0.6),
        );
        p.position.set(ox, 1.18, -0.5);
        g.add(p);
      }
      return g;
    }
    case 'fountain': {
      const basin = new THREE.Mesh(
        new THREE.CylinderGeometry(1.3, 1.4, 0.5, 16),
        makeStandardMat(0xcbd5e1, 0.7),
      );
      basin.position.y = 0.25;
      basin.castShadow = true;
      g.add(basin);
      const water = new THREE.Mesh(
        new THREE.CylinderGeometry(1.12, 1.12, 0.08, 16),
        new THREE.MeshStandardMaterial({
          color: 0x38bdf8,
          roughness: 0.12,
          metalness: 0.25,
          transparent: true,
          opacity: 0.85,
        }),
      );
      water.position.y = 0.48;
      g.add(water);
      const jet = new THREE.Mesh(
        new THREE.ConeGeometry(0.24, 1.1, 8),
        new THREE.MeshBasicMaterial({ color: 0xe0f2fe, transparent: true, opacity: 0.72 }),
      );
      jet.position.y = 0.95;
      g.add(jet);
      waterJets.push(jet);
      return g;
    }
    case 'fuel_pump': {
      const base = new THREE.Mesh(
        new THREE.BoxGeometry(0.8, 1.55, 0.52),
        makeStandardMat(0xdc2626, 0.42, 0.25),
      );
      base.position.y = 0.78;
      base.castShadow = true;
      g.add(base);
      const screen = new THREE.Mesh(
        new THREE.BoxGeometry(0.56, 0.35, 0.54),
        new THREE.MeshStandardMaterial({ color: 0x0f172a, emissive: 0x38bdf8, emissiveIntensity: 0.4 }),
      );
      screen.position.y = 1.15;
      g.add(screen);
      return g;
    }
    case 'vending_machine':
    case 'atm': {
      const isAtm = prop.kind === 'atm';
      const body = new THREE.Mesh(
        new THREE.BoxGeometry(0.92, 1.75, 0.64),
        makeStandardMat(isAtm ? 0x1e3a5f : 0x991b1b, 0.42, 0.3),
      );
      body.position.y = 0.88;
      body.castShadow = true;
      g.add(body);
      const glow = new THREE.Mesh(
        new THREE.BoxGeometry(0.66, 0.52, 0.66),
        new THREE.MeshStandardMaterial({
          color: isAtm ? 0x93c5fd : 0xfef3c7,
          emissive: isAtm ? 0x3b82f6 : 0xfbbf24,
          emissiveIntensity: 0.55,
        }),
      );
      glow.position.y = 1.12;
      g.add(glow);
      return g;
    }
    case 'wood_fence':
    case 'iron_fence':
    case 'brick_wall':
    case 'hedge': {
      const color =
        prop.kind === 'hedge'
          ? 0x36682f
          : prop.kind === 'brick_wall'
            ? 0x8f5242
            : prop.kind === 'iron_fence'
              ? 0x262c34
              : 0x8a5d3b;
      const height = prop.kind === 'hedge' ? 0.92 : 1.05;
      const wall = new THREE.Mesh(
        new THREE.BoxGeometry(TILE_WORLD_SIZE * 0.96, height, 0.24),
        makeStandardMat(color, 0.88),
      );
      wall.position.y = height * 0.5;
      wall.castShadow = true;
      wall.receiveShadow = true;
      g.add(wall);
      return g;
    }
    case 'planter': {
      const box = new THREE.Mesh(
        new THREE.BoxGeometry(0.9, 0.52, 0.9),
        makeStandardMat(0x9a8f82, 0.85),
      );
      box.position.y = 0.26;
      box.castShadow = true;
      g.add(box);
      const bush = new THREE.Mesh(
        new THREE.DodecahedronGeometry(0.42, 1),
        makeStandardMat(0x478038, 0.9),
      );
      bush.position.y = 0.65;
      g.add(bush);
      return g;
    }
    case 'street_sign':
    case 'welcome_sign':
    case 'notice_board':
    case 'traffic_sign':
    case 'power_pole':
    case 'bike_rack':
    case 'bollard':
    case 'water_fountain': {
      if (prop.kind === 'power_pole') {
        const pole = new THREE.Mesh(
          new THREE.CylinderGeometry(0.08, 0.12, 5.8, 7),
          makeStandardMat(0x5b4230, 0.9),
        );
        pole.position.y = 2.9;
        pole.castShadow = true;
        g.add(pole);
        const cross = new THREE.Mesh(
          new THREE.BoxGeometry(0.12, 0.12, 1.8),
          makeStandardMat(0x4b3526, 0.88),
        );
        cross.position.set(0, 5.3, 0);
        g.add(cross);
        for (const oz of [-0.72, 0, 0.72]) {
          const ins = new THREE.Mesh(
            new THREE.CylinderGeometry(0.05, 0.06, 0.16, 6),
            makeStandardMat(0xd1d5db, 0.35, 0.3),
          );
          ins.position.set(0, 5.44, oz);
          g.add(ins);
        }
        return g;
      }
      if (prop.kind === 'street_sign') {
        const pole = new THREE.Mesh(
          new THREE.CylinderGeometry(0.04, 0.045, 2.7, 6),
          makeStandardMat(0x64748b, 0.4, 0.7),
        );
        pole.position.y = 1.35;
        pole.castShadow = true;
        g.add(pole);
        const blade1 = new THREE.Mesh(
          new THREE.BoxGeometry(0.86, 0.2, 0.05),
          makeStandardMat(0x15803d, 0.45),
        );
        blade1.position.set(0, 2.6, 0);
        const blade2 = new THREE.Mesh(
          new THREE.BoxGeometry(0.05, 0.2, 0.86),
          makeStandardMat(0x15803d, 0.45),
        );
        blade2.position.set(0, 2.42, 0);
        g.add(blade1, blade2);
        return g;
      }
      if (prop.kind === 'traffic_sign') {
        const pole = new THREE.Mesh(
          new THREE.CylinderGeometry(0.035, 0.04, 2.3, 6),
          makeStandardMat(0x64748b, 0.4, 0.7),
        );
        pole.position.y = 1.15;
        g.add(pole);
        const plate = new THREE.Mesh(
          new THREE.CylinderGeometry(0.28, 0.28, 0.05, 8),
          makeStandardMat(0xdc2626, 0.45),
        );
        plate.rotation.z = Math.PI / 2;
        plate.position.set(0, 2.3, 0);
        g.add(plate);
        return g;
      }
      if (prop.kind === 'welcome_sign' || prop.kind === 'notice_board') {
        for (const oz of [-0.45, 0.45]) {
          const p = new THREE.Mesh(
            new THREE.BoxGeometry(0.1, 1.85, 0.1),
            makeStandardMat(0x5c3e28, 0.88),
          );
          p.position.set(0, 0.92, oz);
          g.add(p);
        }
        const board = new THREE.Mesh(
          new THREE.BoxGeometry(0.12, 0.78, 1.25),
          makeStandardMat(prop.kind === 'welcome_sign' ? 0x1e3a5f : 0x7c5332, 0.65),
        );
        board.position.set(0, 1.48, 0);
        board.castShadow = true;
        g.add(board);
        return g;
      }
      const mesh = new THREE.Mesh(
        new THREE.BoxGeometry(0.28, prop.kind === 'bollard' ? 0.65 : 0.95, 0.24),
        makeStandardMat(
          prop.kind === 'bollard'
            ? 0x475569
            : prop.kind === 'water_fountain'
              ? 0x94a3b8
              : 0x334155,
          0.62,
          0.35,
        ),
      );
      mesh.position.y = prop.kind === 'bollard' ? 0.32 : 0.48;
      mesh.castShadow = true;
      g.add(mesh);
      return g;
    }
    case 'gazebo': {
      const floor = new THREE.Mesh(
        new THREE.CylinderGeometry(1.75, 1.85, 0.28, 8),
        makeStandardMat(0xd6cfc5, 0.85),
      );
      floor.position.y = 0.14;
      g.add(floor);
      const roof = new THREE.Mesh(
        new THREE.ConeGeometry(1.95, 1.2, 8),
        makeStandardMat(0x8c4a32, 0.78),
      );
      roof.position.y = 3.1;
      roof.castShadow = true;
      g.add(roof);
      for (let i = 0; i < 6; i += 1) {
        const a = (i / 6) * Math.PI * 2;
        const p = new THREE.Mesh(
          new THREE.CylinderGeometry(0.08, 0.08, 2.5, 6),
          makeStandardMat(0xf1ece3, 0.75),
        );
        p.position.set(Math.cos(a) * 1.45, 1.45, Math.sin(a) * 1.45);
        g.add(p);
      }
      return g;
    }
    case 'pond': {
      const pond = new THREE.Mesh(
        new THREE.CylinderGeometry(1.5, 1.5, 0.12, 16),
        new THREE.MeshStandardMaterial({
          color: 0x2a7ea8,
          roughness: 0.14,
          metalness: 0.3,
        }),
      );
      pond.position.y = 0.02;
      g.add(pond);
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
  for (const b of built) {
    for (let i = 0; i < b.swayTrees.length; i += 1) {
      const t = b.swayTrees[i]!;
      t.rotation.z = Math.sin(simTime * 1.15 + i * 0.9) * 0.035;
      t.rotation.x = Math.cos(simTime * 0.85 + i * 1.3) * 0.02;
    }
    for (const sl of b.streetLights) {
      sl.bulbMat.emissiveIntensity = lightsOnFactor > 0.5 ? 2.4 : 0.12;
    }
    for (const tl of b.trafficLights) {
      const phase = getTrafficLightPhase(elapsedMinutes, tl.axis);
      tl.redMat.emissiveIntensity = phase === 'red' ? 2.2 : 0.05;
      tl.yellowMat.emissiveIntensity = phase === 'yellow' ? 2.2 : 0.05;
      tl.greenMat.emissiveIntensity = phase === 'green' ? 2.2 : 0.05;
    }
    for (let i = 0; i < b.waterJets.length; i += 1) {
      const j = b.waterJets[i]!;
      const pulse = 0.88 + Math.sin(simTime * 6.0 + i) * 0.14;
      j.scale.set(pulse, pulse, pulse);
    }
  }
}
