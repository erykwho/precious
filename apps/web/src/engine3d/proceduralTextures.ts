import * as THREE from 'three';

function makeRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function makeCanvas(size = 256): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  return { canvas, ctx };
}

function finishTexture(
  canvas: HTMLCanvasElement,
  repeatX = 1,
  repeatY = 1,
  isColor = true,
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = 4;
  if (isColor) {
    tex.colorSpace = THREE.SRGBColorSpace;
  }
  tex.needsUpdate = true;
  return tex;
}

export interface MaterialLibrary3D {
  // Ground materials
  grass: THREE.MeshStandardMaterial;
  park: THREE.MeshStandardMaterial;
  forest: THREE.MeshStandardMaterial;
  road: THREE.MeshStandardMaterial;
  bridge: THREE.MeshStandardMaterial;
  sidewalk: THREE.MeshStandardMaterial;
  water: THREE.MeshStandardMaterial;
  // Interior floor materials
  floorWood: THREE.MeshStandardMaterial;
  floorParquet: THREE.MeshStandardMaterial;
  floorTile: THREE.MeshStandardMaterial;
  floorCheckered: THREE.MeshStandardMaterial;
  floorCarpet: THREE.MeshStandardMaterial;
  floorConcrete: THREE.MeshStandardMaterial;
  // Exterior materials (textures for tinting per building)
  stuccoMap: THREE.CanvasTexture;
  brickMap: THREE.CanvasTexture;
  roofTileMap: THREE.CanvasTexture;
  shingleMap: THREE.CanvasTexture;
  asphaltMap: THREE.CanvasTexture;
  // Overlays for windshield
  windshieldCrackTex: THREE.CanvasTexture;
  windshieldRainTex: THREE.CanvasTexture;
  // Disposable tracking
  textures: THREE.Texture[];
  materials: THREE.Material[];
  dispose: () => void;
}

export function createMaterialLibrary3D(): MaterialLibrary3D {
  const textures: THREE.Texture[] = [];
  const materials: THREE.Material[] = [];

  const trackTex = (t: THREE.CanvasTexture) => {
    textures.push(t);
    return t;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    m.userData.shared = true;
    materials.push(m);
    return m;
  };

  // --- Asphalt ---
  const asphaltTex = (() => {
    const { canvas, ctx } = makeCanvas(256);
    const rng = makeRng(101);
    ctx.fillStyle = '#333840';
    ctx.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 4200; i += 1) {
      const v = 42 + Math.floor(rng() * 34);
      ctx.fillStyle = `rgb(${v},${v + 2},${v + 6})`;
      ctx.fillRect(rng() * 256, rng() * 256, 1 + rng() * 2, 1 + rng() * 2);
    }
    // Subtle aggregate variation bands
    for (let i = 0; i < 18; i += 1) {
      ctx.fillStyle = rng() > 0.5 ? 'rgba(255,255,255,0.025)' : 'rgba(0,0,0,0.04)';
      ctx.fillRect(0, rng() * 256, 256, 6 + rng() * 14);
    }
    return trackTex(finishTexture(canvas, 1, 1));
  })();

  // --- Concrete sidewalk ---
  const sidewalkTex = (() => {
    const { canvas, ctx } = makeCanvas(256);
    const rng = makeRng(202);
    ctx.fillStyle = '#b9bcc0';
    ctx.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 2800; i += 1) {
      const v = 165 + Math.floor(rng() * 36);
      ctx.fillStyle = `rgb(${v},${v - 1},${v - 3})`;
      ctx.fillRect(rng() * 256, rng() * 256, 2, 2);
    }
    ctx.strokeStyle = 'rgba(70,74,80,0.42)';
    ctx.lineWidth = 3;
    ctx.strokeRect(2, 2, 252, 252);
    ctx.beginPath();
    ctx.moveTo(128, 0);
    ctx.lineTo(128, 256);
    ctx.moveTo(0, 128);
    ctx.lineTo(256, 128);
    ctx.stroke();
    return trackTex(finishTexture(canvas, 1, 1));
  })();

  // --- Lush natural grass ---
  const makeGrassTex = (seed: number, base: string, colors: string[]) => {
    const { canvas, ctx } = makeCanvas(256);
    const rng = makeRng(seed);
    ctx.fillStyle = base;
    ctx.fillRect(0, 0, 256, 256);
    // Soft organic mottling
    for (let i = 0; i < 42; i += 1) {
      const g = ctx.createRadialGradient(
        rng() * 256,
        rng() * 256,
        4,
        rng() * 256,
        rng() * 256,
        36 + rng() * 32,
      );
      g.addColorStop(0, rng() > 0.45 ? 'rgba(98,142,68,0.16)' : 'rgba(54,84,38,0.18)');
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, 256, 256);
    }
    // Fine grass blades
    for (let i = 0; i < 1900; i += 1) {
      ctx.strokeStyle = colors[Math.floor(rng() * colors.length)]!;
      ctx.lineWidth = 1;
      const x = rng() * 256;
      const y = rng() * 256;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + (rng() - 0.5) * 4, y - 3 - rng() * 5);
      ctx.stroke();
    }
    return trackTex(finishTexture(canvas, 1, 1));
  };

  const grassTex = makeGrassTex(303, '#4f7a3d', ['#5d8c45', '#466e34', '#69974e', '#3d612d']);
  const parkTex = makeGrassTex(304, '#568a44', ['#68a152', '#4c7b3b', '#76ae5b', '#497438']);
  const forestTex = makeGrassTex(305, '#3b5b31', ['#446638', '#314c28', '#52683a', '#5c4b37']);

  // --- Stucco facade ---
  const stuccoMap = (() => {
    const { canvas, ctx } = makeCanvas(256);
    const rng = makeRng(404);
    ctx.fillStyle = '#ebe6dd';
    ctx.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 2400; i += 1) {
      const v = 218 + Math.floor(rng() * 34);
      ctx.fillStyle = `rgb(${v},${v - 2},${v - 6})`;
      ctx.fillRect(rng() * 256, rng() * 256, 2 + rng() * 3, 2 + rng() * 3);
    }
    return trackTex(finishTexture(canvas, 2, 1));
  })();

  // --- Brick facade ---
  const brickMap = (() => {
    const { canvas, ctx } = makeCanvas(256);
    const rng = makeRng(405);
    ctx.fillStyle = '#d3cdc2'; // mortar
    ctx.fillRect(0, 0, 256, 256);
    const rows = 12;
    const cols = 6;
    const bh = 256 / rows;
    const bw = 256 / cols;
    for (let r = 0; r < rows; r += 1) {
      const offset = r % 2 === 0 ? 0 : bw * 0.5;
      for (let c = -1; c <= cols; c += 1) {
        const shade = 200 + Math.floor(rng() * 45);
        ctx.fillStyle = `rgb(${shade},${shade - 6},${shade - 10})`;
        ctx.fillRect(c * bw + offset + 2, r * bh + 2, bw - 4, bh - 4);
      }
    }
    return trackTex(finishTexture(canvas, 2, 1));
  })();

  // --- Terracotta Roof Tiles ---
  const roofTileMap = (() => {
    const { canvas, ctx } = makeCanvas(256);
    const rng = makeRng(505);
    ctx.fillStyle = '#d8d0c8';
    ctx.fillRect(0, 0, 256, 256);
    const rows = 10;
    const cols = 8;
    const th = 256 / rows;
    const tw = 256 / cols;
    for (let r = 0; r < rows; r += 1) {
      for (let c = 0; c < cols; c += 1) {
        const v = 195 + Math.floor(rng() * 45);
        ctx.fillStyle = `rgb(${v},${v - 4},${v - 8})`;
        ctx.fillRect(c * tw + 1, r * th + 1, tw - 2, th - 3);
        ctx.fillStyle = 'rgba(0,0,0,0.18)';
        ctx.fillRect(c * tw, r * th + th - 3, tw, 3);
      }
    }
    return trackTex(finishTexture(canvas, 3, 2));
  })();

  // --- Slate Shingles ---
  const shingleMap = (() => {
    const { canvas, ctx } = makeCanvas(256);
    const rng = makeRng(506);
    ctx.fillStyle = '#cfd4da';
    ctx.fillRect(0, 0, 256, 256);
    const rows = 12;
    const cols = 8;
    const th = 256 / rows;
    const tw = 256 / cols;
    for (let r = 0; r < rows; r += 1) {
      const off = r % 2 === 0 ? 0 : tw * 0.5;
      for (let c = -1; c <= cols; c += 1) {
        const v = 185 + Math.floor(rng() * 52);
        ctx.fillStyle = `rgb(${v},${v + 2},${v + 5})`;
        ctx.fillRect(c * tw + off + 1, r * th + 1, tw - 2, th - 2);
      }
    }
    return trackTex(finishTexture(canvas, 3, 2));
  })();

  // --- Interior Wood Planks ---
  const makeWoodTex = (seed: number, tones: string[]) => {
    const { canvas, ctx } = makeCanvas(256);
    const rng = makeRng(seed);
    const rows = 8;
    const rh = 256 / rows;
    for (let r = 0; r < rows; r += 1) {
      ctx.fillStyle = tones[Math.floor(rng() * tones.length)]!;
      ctx.fillRect(0, r * rh, 256, rh);
      ctx.strokeStyle = 'rgba(42,24,10,0.28)';
      ctx.lineWidth = 2;
      ctx.strokeRect(0, r * rh, 256, rh);
      const joint = Math.floor(rng() * 220) + 18;
      ctx.beginPath();
      ctx.moveTo(joint, r * rh);
      ctx.lineTo(joint, (r + 1) * rh);
      ctx.stroke();
    }
    return trackTex(finishTexture(canvas, 1, 1));
  };

  const woodTex = makeWoodTex(601, ['#9c6f44', '#a87a4e', '#8e633b', '#b08256']);
  const parquetTex = makeWoodTex(602, ['#b68a5c', '#a77b4d', '#c19668', '#9c7045']);

  // --- Ceramic tile ---
  const tileTex = (() => {
    const { canvas, ctx } = makeCanvas(256);
    ctx.fillStyle = '#d8dde2';
    ctx.fillRect(0, 0, 256, 256);
    ctx.strokeStyle = '#9aa3ad';
    ctx.lineWidth = 4;
    for (let i = 0; i <= 4; i += 1) {
      const p = i * 64;
      ctx.beginPath();
      ctx.moveTo(p, 0);
      ctx.lineTo(p, 256);
      ctx.moveTo(0, p);
      ctx.lineTo(256, p);
      ctx.stroke();
    }
    return trackTex(finishTexture(canvas, 1, 1));
  })();

  // --- Checkered kitchen floor ---
  const checkeredTex = (() => {
    const { canvas, ctx } = makeCanvas(256);
    for (let y = 0; y < 4; y += 1) {
      for (let x = 0; x < 4; x += 1) {
        ctx.fillStyle = (x + y) % 2 === 0 ? '#e6e1d8' : '#3a424c';
        ctx.fillRect(x * 64, y * 64, 64, 64);
      }
    }
    return trackTex(finishTexture(canvas, 1, 1));
  })();

  // --- Carpet ---
  const carpetTex = (() => {
    const { canvas, ctx } = makeCanvas(256);
    const rng = makeRng(606);
    ctx.fillStyle = '#6d7889';
    ctx.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 3600; i += 1) {
      const v = 95 + Math.floor(rng() * 34);
      ctx.fillStyle = `rgb(${v},${v + 8},${v + 20})`;
      ctx.fillRect(rng() * 256, rng() * 256, 2, 2);
    }
    return trackTex(finishTexture(canvas, 1, 1));
  })();

  // --- Water ---
  const waterTex = (() => {
    const { canvas, ctx } = makeCanvas(256);
    const rng = makeRng(701);
    ctx.fillStyle = '#246b8e';
    ctx.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 90; i += 1) {
      ctx.fillStyle = rng() > 0.45 ? 'rgba(130,210,245,0.16)' : 'rgba(15,60,92,0.2)';
      ctx.beginPath();
      ctx.ellipse(rng() * 256, rng() * 256, 16 + rng() * 28, 3 + rng() * 5, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    return trackTex(finishTexture(canvas, 1, 1));
  })();

  // --- Windshield Crack Overlay ---
  const windshieldCrackTex = (() => {
    const { canvas, ctx } = makeCanvas(512);
    ctx.clearRect(0, 0, 512, 512);
    const cx = 330;
    const cy = 220;
    const rng = makeRng(808);
    ctx.strokeStyle = 'rgba(235,245,255,0.82)';
    ctx.lineWidth = 2.1;
    const rays = 14;
    for (let r = 0; r < rays; r += 1) {
      const angle = (r / rays) * Math.PI * 2 + (rng() - 0.5) * 0.25;
      const len = 80 + rng() * 190;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      let px = cx;
      let py = cy;
      const segs = 5;
      for (let s = 1; s <= segs; s += 1) {
        const d = (len * s) / segs;
        const j = (rng() - 0.5) * 18;
        px = cx + Math.cos(angle) * d + Math.cos(angle + Math.PI / 2) * j;
        py = cy + Math.sin(angle) * d + Math.sin(angle + Math.PI / 2) * j;
        ctx.lineTo(px, py);
      }
      ctx.stroke();
    }
    // Concentric rings
    ctx.lineWidth = 1.4;
    for (const rad of [24, 52, 92, 136]) {
      ctx.beginPath();
      for (let a = 0; a <= 12; a += 1) {
        const ang = (a / 12) * Math.PI * 2;
        const rr = rad + (rng() - 0.5) * 12;
        const x = cx + Math.cos(ang) * rr;
        const y = cy + Math.sin(ang) * rr;
        if (a === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    return trackTex(tex);
  })();

  // --- Windshield Rain Drops Overlay ---
  const windshieldRainTex = (() => {
    const { canvas, ctx } = makeCanvas(512);
    ctx.clearRect(0, 0, 512, 512);
    const rng = makeRng(809);
    for (let i = 0; i < 140; i += 1) {
      const x = rng() * 512;
      const y = rng() * 512;
      const r = 1.5 + rng() * 3.8;
      ctx.fillStyle = 'rgba(205,230,255,0.45)';
      ctx.beginPath();
      ctx.ellipse(x, y, r * 0.72, r * 1.45, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.65)';
      ctx.beginPath();
      ctx.arc(x - r * 0.2, y - r * 0.4, r * 0.28, 0, Math.PI * 2);
      ctx.fill();
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.colorSpace = THREE.SRGBColorSpace;
    return trackTex(tex);
  })();

  return {
    grass: trackMat(
      new THREE.MeshStandardMaterial({ map: grassTex, roughness: 0.96, metalness: 0.0 }),
    ),
    park: trackMat(
      new THREE.MeshStandardMaterial({ map: parkTex, roughness: 0.94, metalness: 0.0 }),
    ),
    forest: trackMat(
      new THREE.MeshStandardMaterial({ map: forestTex, roughness: 0.98, metalness: 0.0 }),
    ),
    road: trackMat(
      new THREE.MeshStandardMaterial({ map: asphaltTex, roughness: 0.88, metalness: 0.04 }),
    ),
    bridge: trackMat(
      new THREE.MeshStandardMaterial({
        map: asphaltTex,
        color: 0xbec5cc,
        roughness: 0.82,
        metalness: 0.08,
      }),
    ),
    sidewalk: trackMat(
      new THREE.MeshStandardMaterial({ map: sidewalkTex, roughness: 0.9, metalness: 0.02 }),
    ),
    water: trackMat(
      new THREE.MeshStandardMaterial({
        map: waterTex,
        color: 0x3b8fb8,
        roughness: 0.16,
        metalness: 0.35,
        transparent: true,
        opacity: 0.88,
      }),
    ),
    floorWood: trackMat(
      new THREE.MeshStandardMaterial({ map: woodTex, roughness: 0.72, metalness: 0.02 }),
    ),
    floorParquet: trackMat(
      new THREE.MeshStandardMaterial({ map: parquetTex, roughness: 0.68, metalness: 0.03 }),
    ),
    floorTile: trackMat(
      new THREE.MeshStandardMaterial({ map: tileTex, roughness: 0.45, metalness: 0.06 }),
    ),
    floorCheckered: trackMat(
      new THREE.MeshStandardMaterial({ map: checkeredTex, roughness: 0.5, metalness: 0.05 }),
    ),
    floorCarpet: trackMat(
      new THREE.MeshStandardMaterial({ map: carpetTex, roughness: 0.95, metalness: 0.0 }),
    ),
    floorConcrete: trackMat(
      new THREE.MeshStandardMaterial({ map: sidewalkTex, color: 0x9aa0a6, roughness: 0.88 }),
    ),
    stuccoMap,
    brickMap,
    roofTileMap,
    shingleMap,
    asphaltMap: asphaltTex,
    windshieldCrackTex,
    windshieldRainTex,
    textures,
    materials,
    dispose() {
      for (const t of textures) t.dispose();
      for (const m of materials) m.dispose();
    },
  };
}
