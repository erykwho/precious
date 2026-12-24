import * as THREE from 'three';
import { createCanvas2D, createLcgRng } from './mathUtils';

export const makeRng = createLcgRng;

export function makeSandTextures(): { map: THREE.CanvasTexture; bumpMap: THREE.CanvasTexture } | null {
  const s = createCanvas2D(256, 256);
  const bs = createCanvas2D(256, 256);
  if (!s || !bs) return null;
  const { canvas: c, ctx } = s;
  const { canvas: b, ctx: bCtx } = bs;

  const rng = makeRng(31201);
  ctx.fillStyle = '#e7d9bc';
  ctx.fillRect(0, 0, 256, 256);
  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, 256, 256);

  // Subtle wind-swept sand ripples
  for (let y = 0; y < 256; y += 2) {
    const wave = Math.sin((y / 256) * Math.PI * 14) * 0.5 + 0.5;
    const tone = Math.round(220 + wave * 18);
    ctx.fillStyle = `rgba(${tone}, ${tone - 15}, ${tone - 42}, 0.22)`;
    ctx.fillRect(0, y, 256, 2);
    const bt = Math.round(108 + wave * 40);
    bCtx.fillStyle = `rgba(${bt}, ${bt}, ${bt}, 0.35)`;
    bCtx.fillRect(0, y, 256, 2);
  }

  // Fine mineral grain & crushed shell flecks
  for (let i = 0; i < 6500; i += 1) {
    const x = rng() * 256;
    const y = rng() * 256;
    const r = rng();
    if (r < 0.08) {
      ctx.fillStyle = 'rgba(252, 246, 232, 0.55)';
      ctx.fillRect(x, y, 1.8, 1.4);
    } else if (r < 0.45) {
      ctx.fillStyle = 'rgba(182, 160, 128, 0.24)';
      ctx.fillRect(x, y, 1.5, 1.5);
    } else {
      ctx.fillStyle = 'rgba(210, 192, 160, 0.20)';
      ctx.fillRect(x, y, 1.2, 1.2);
    }
    const g = Math.round(90 + rng() * 80);
    bCtx.fillStyle = `rgba(${g},${g},${g},0.35)`;
    bCtx.fillRect(x, y, 1.5, 1.5);
  }

  const map = new THREE.CanvasTexture(c);
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.colorSpace = THREE.SRGBColorSpace;
  const bumpMap = new THREE.CanvasTexture(b);
  bumpMap.wrapS = THREE.RepeatWrapping;
  bumpMap.wrapT = THREE.RepeatWrapping;
  return { map, bumpMap };
}

export function makePierPlankTextures(): { map: THREE.CanvasTexture; bumpMap: THREE.CanvasTexture } | null {
  const s = createCanvas2D(256, 256);
  const bs = createCanvas2D(256, 256);
  if (!s || !bs) return null;
  const { canvas: c, ctx } = s;
  const { canvas: b, ctx: bCtx } = bs;

  const rng = makeRng(82411);
  const plankCount = 8;
  const ph = 256 / plankCount;
  ctx.fillStyle = '#3f3227';
  ctx.fillRect(0, 0, 256, 256);
  bCtx.fillStyle = '#303030';
  bCtx.fillRect(0, 0, 256, 256);

  for (let i = 0; i < plankCount; i += 1) {
    const y0 = i * ph + 2;
    const h = ph - 4;
    const salt = (rng() - 0.5) * 18;
    const baseR = Math.round(138 + salt);
    const baseG = Math.round(115 + salt * 0.9);
    const baseB = Math.round(90 + salt * 0.8);
    ctx.fillStyle = `rgb(${baseR},${baseG},${baseB})`;
    ctx.fillRect(0, y0, 256, h);
    bCtx.fillStyle = '#b4b4b4';
    bCtx.fillRect(0, y0, 256, h);

    // Subtle salt-bleached wood grain lines
    for (let s = 0; s < 16; s += 1) {
      const sy = y0 + rng() * h;
      const dark = rng() > 0.4;
      ctx.fillStyle = dark ? 'rgba(65, 50, 38, 0.16)' : 'rgba(205, 192, 174, 0.14)';
      ctx.fillRect(0, sy, 256, 1 + rng() * 1.6);
      bCtx.fillStyle = dark ? 'rgba(70,70,70,0.3)' : 'rgba(220,220,220,0.2)';
      bCtx.fillRect(0, sy, 256, 1.2);
    }

    // Nail heads along cross-stringer columns
    for (const nx of [28, 128, 228]) {
      ctx.fillStyle = 'rgba(42, 36, 32, 0.72)';
      ctx.fillRect(nx - 1.5, y0 + 5, 3, 3);
      ctx.fillRect(nx - 1.5, y0 + h - 8, 3, 3);
    }
  }

  const map = new THREE.CanvasTexture(c);
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.colorSpace = THREE.SRGBColorSpace;
  const bumpMap = new THREE.CanvasTexture(b);
  bumpMap.wrapS = THREE.RepeatWrapping;
  bumpMap.wrapT = THREE.RepeatWrapping;
  return { map, bumpMap };
}

export function makePierSignTexture(): THREE.CanvasTexture | null {
  const s = createCanvas2D(512, 128);
  if (!s) return null;
  const { canvas: c, ctx } = s;

  ctx.fillStyle = '#1d3247';
  ctx.fillRect(0, 0, 512, 128);
  ctx.strokeStyle = '#e8c486';
  ctx.lineWidth = 6;
  ctx.strokeRect(10, 10, 492, 108);
  ctx.strokeStyle = 'rgba(232, 196, 134, 0.4)';
  ctx.lineWidth = 2;
  ctx.strokeRect(20, 20, 472, 88);

  ctx.fillStyle = '#f6ebd5';
  ctx.font = '700 36px Georgia, "Times New Roman", serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('PIER DE PORTO SOL', 256, 56);

  ctx.fillStyle = '#d9b574';
  ctx.font = '600 18px system-ui, sans-serif';
  ctx.fillText('ORLA LESTE  •  PORTO DE PESCA', 256, 92);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function makeLighthouseStripeTexture(): THREE.CanvasTexture | null {
  const s = createCanvas2D(128, 256);
  if (!s) return null;
  const { canvas: c, ctx } = s;

  const stripes = 5;
  const sh = 256 / stripes;
  for (let i = 0; i < stripes; i += 1) {
    ctx.fillStyle = i % 2 === 0 ? '#a92c27' : '#ece7dc';
    ctx.fillRect(0, i * sh, 128, sh + 1);
  }
  const rng = makeRng(44109);
  for (let i = 0; i < 900; i += 1) {
    ctx.fillStyle = rng() > 0.5 ? 'rgba(255,255,255,0.06)' : 'rgba(28,24,22,0.07)';
    ctx.fillRect(rng() * 128, rng() * 256, 3, 2);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function makeUmbrellaStripeTexture(hexA: string, hexB: string): THREE.CanvasTexture | null {
  const s = createCanvas2D(256, 64);
  if (!s) return null;
  const { canvas: c, ctx } = s;
  const segs = 8;
  const sw = 256 / segs;
  for (let i = 0; i < segs; i += 1) {
    ctx.fillStyle = i % 2 === 0 ? hexA : hexB;
    ctx.fillRect(i * sw, 0, sw + 1, 64);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Generates a seamless tileable 256x256 RGBA DataTexture for Porto Sol ocean waves:
 * - R, G: tangent-space periodic wave normal X/Z packed in [0, 255]
 * - B: secondary rotated fBM ripple detail
 * - A: tileable lacy foam mask
 * Pure typed-array math (works identically in WebGL and headless Node/Vitest).
 */
export function makeOceanNoiseTexture(size = 256): THREE.DataTexture {
  const n = Math.max(32, Math.min(512, Math.floor(size)));
  const grid = 16;
  const rng = makeRng(90437);
  const lattice = new Float32Array(grid * grid);
  for (let i = 0; i < lattice.length; i += 1) {
    lattice[i] = rng();
  }
  const samplePeriodic = (u: number, v: number, freq: number): number => {
    const g = grid;
    const x = ((u * freq) % g + g) % g;
    const y = ((v * freq) % g + g) % g;
    const x0 = Math.floor(x) % g;
    const y0 = Math.floor(y) % g;
    const x1 = (x0 + 1) % g;
    const y1 = (y0 + 1) % g;
    const fx = x - Math.floor(x);
    const fy = y - Math.floor(y);
    const sx = fx * fx * (3 - 2 * fx);
    const sy = fy * fy * (3 - 2 * fy);
    const a = lattice[y0 * g + x0]!;
    const b = lattice[y0 * g + x1]!;
    const c = lattice[y1 * g + x0]!;
    const d = lattice[y1 * g + x1]!;
    return (a * (1 - sx) + b * sx) * (1 - sy) + (c * (1 - sx) + d * sx) * sy;
  };

  const heights = new Float32Array(n * n);
  const foam = new Float32Array(n * n);
  const detail = new Float32Array(n * n);
  for (let y = 0; y < n; y += 1) {
    const v = y / n;
    for (let x = 0; x < n; x += 1) {
      const u = x / n;
      const o1 = samplePeriodic(u, v, 4);
      const o2 = samplePeriodic(u + 0.37, v + 0.19, 8);
      const o3 = samplePeriodic(u + 0.13, v + 0.71, 16);
      const h = o1 * 0.56 + o2 * 0.3 + o3 * 0.14;
      const idx = y * n + x;
      heights[idx] = h;
      detail[idx] = samplePeriodic(u + 0.51, v + 0.29, 8) * 0.65 + o3 * 0.35;
      // Sharp lacy ridge pattern for broken shore foam arcs
      const ridge = 1 - Math.abs(o2 * 2 - 1);
      foam[idx] = Math.min(1, Math.max(0, o1 * 0.45 + ridge * ridge * 0.55));
    }
  }

  const data = new Uint8Array(n * n * 4);
  const invN = 1 / n;
  const slopeGain = 2.8;
  for (let y = 0; y < n; y += 1) {
    const yPrev = (y - 1 + n) % n;
    const yNext = (y + 1) % n;
    for (let x = 0; x < n; x += 1) {
      const xPrev = (x - 1 + n) % n;
      const xNext = (x + 1) % n;
      const dhx = (heights[y * n + xNext]! - heights[y * n + xPrev]!) * (slopeGain / (invN * 2));
      const dhz = (heights[yNext * n + x]! - heights[yPrev * n + x]!) * (slopeGain / (invN * 2));
      const len = Math.hypot(dhx * 0.08, 1, dhz * 0.08) || 1;
      const nx = (-dhx * 0.08) / len;
      const nz = (-dhz * 0.08) / len;
      const idx = y * n + x;
      const o = idx * 4;
      data[o] = Math.max(0, Math.min(255, Math.round((nx * 0.5 + 0.5) * 255)));
      data[o + 1] = Math.max(0, Math.min(255, Math.round((nz * 0.5 + 0.5) * 255)));
      data[o + 2] = Math.max(0, Math.min(255, Math.round(detail[idx]! * 255)));
      data[o + 3] = Math.max(0, Math.min(255, Math.round(foam[idx]! * 255)));
    }
  }

  const tex = new THREE.DataTexture(data, n, n, THREE.RGBAFormat);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.colorSpace = THREE.NoColorSpace;
  tex.userData.shared = true;
  tex.needsUpdate = true;
  return tex;
}
