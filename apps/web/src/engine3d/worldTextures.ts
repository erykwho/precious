import * as THREE from 'three';
import { createCanvas2D, createLcgRng as makeRng, smoothstep01 as smoothstep } from './mathUtils';

function hash2D(ix: number, iy: number, seed: number): number {
  let h = (Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + Math.imul(seed, 1442695041)) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/**
 * Periodically wrapped value noise with exact integer period `period`.
 * Guarantees seamless tiling across [0, 1) x [0, 1).
 */
function sampleToroidalNoise(
  u: number,
  v: number,
  period: number,
  seed: number,
): number {
  const x = u * period;
  const y = v * period;
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const fx = smoothstep(x - x0);
  const fy = smoothstep(y - y0);
  const wx0 = ((x0 % period) + period) % period;
  const wx1 = (wx0 + 1) % period;
  const wy0 = ((y0 % period) + period) % period;
  const wy1 = (wy0 + 1) % period;
  const n00 = hash2D(wx0, wy0, seed);
  const n10 = hash2D(wx1, wy0, seed);
  const n01 = hash2D(wx0, wy1, seed);
  const n11 = hash2D(wx1, wy1, seed);
  const nx0 = n00 + (n10 - n00) * fx;
  const nx1 = n01 + (n11 - n01) * fx;
  return nx0 + (nx1 - nx0) * fy;
}

function sampleToroidalFbm(
  u: number,
  v: number,
  basePeriod: number,
  octaves: number,
  seed: number,
): number {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  let p = basePeriod;
  for (let i = 0; i < octaves; i += 1) {
    sum += sampleToroidalNoise(u, v, p, seed + i * 97) * amp;
    norm += amp;
    amp *= 0.5;
    p *= 2;
  }
  return sum / Math.max(1e-6, norm);
}

function clampByte(n: number): number {
  return n < 0 ? 0 : n > 255 ? 255 : n | 0;
}

function makeCanvas(w: number, h = w): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } {
  const created = createCanvas2D(w, h);
  if (created) return created;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  return { canvas, ctx };
}

function drawWrapped(
  size: number,
  fn: (ox: number, oy: number) => void,
): void {
  for (let dy = -1; dy <= 1; dy += 1) {
    for (let dx = -1; dx <= 1; dx += 1) {
      fn(dx * size, dy * size);
    }
  }
}

export function heightToNormalCanvas(
  heights: Float32Array,
  size: number,
  strength: number,
): HTMLCanvasElement {
  const { canvas, ctx } = makeCanvas(size);
  const img = ctx.createImageData(size, size);
  const d = img.data;
  const at = (x: number, y: number) => {
    const wx = ((x % size) + size) % size;
    const wy = ((y % size) + size) % size;
    return heights[wy * size + wx]!;
  };
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const tl = at(x - 1, y - 1);
      const t = at(x, y - 1);
      const tr = at(x + 1, y - 1);
      const l = at(x - 1, y);
      const r = at(x + 1, y);
      const bl = at(x - 1, y + 1);
      const b = at(x, y + 1);
      const br = at(x + 1, y + 1);
      const dx = tr + 2 * r + br - (tl + 2 * l + bl);
      const dy = bl + 2 * b + br - (tl + 2 * t + tr);
      const nx = -dx * strength;
      const ny = dy * strength;
      const nz = 1.0;
      const invLen = 1.0 / Math.hypot(nx, ny, nz);
      const idx = (y * size + x) * 4;
      d[idx] = clampByte((nx * invLen * 0.5 + 0.5) * 255);
      d[idx + 1] = clampByte((ny * invLen * 0.5 + 0.5) * 255);
      d[idx + 2] = clampByte((nz * invLen * 0.5 + 0.5) * 255);
      d[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return canvas;
}

function scalarFieldToCanvas(
  values: Float32Array,
  size: number,
  minOut: number,
  maxOut: number,
): HTMLCanvasElement {
  const { canvas, ctx } = makeCanvas(size);
  const img = ctx.createImageData(size, size);
  const d = img.data;
  const span = maxOut - minOut;
  for (let i = 0; i < size * size; i += 1) {
    const v = clampByte((minOut + values[i]! * span) * 255);
    const idx = i * 4;
    d[idx] = v;
    d[idx + 1] = v;
    d[idx + 2] = v;
    d[idx + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  return canvas;
}

function configureTexture(
  canvas: HTMLCanvasElement,
  isColor: boolean,
  anisotropy: number,
  wrap = true,
  channel = 0,
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = wrap ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  tex.wrapT = wrap ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  tex.anisotropy = anisotropy;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.channel = channel;
  tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.userData.shared = true;
  tex.needsUpdate = true;
  return tex;
}

export interface PbrTextureSet {
  map: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  aoMap?: THREE.CanvasTexture;
}

function buildSetFromField(
  size: number,
  albedoCanvas: HTMLCanvasElement,
  heights: Float32Array,
  normalStrength: number,
  roughMin: number,
  roughMax: number,
  anisotropy: number,
  includeAo = true,
  aoMin = 0.55,
  roughFromInvert = true,
): PbrTextureSet {
  const map = configureTexture(albedoCanvas, true, anisotropy);
  const normalMap = configureTexture(heightToNormalCanvas(heights, size, normalStrength), false, anisotropy);
  const roughField = new Float32Array(size * size);
  for (let i = 0; i < roughField.length; i += 1) {
    roughField[i] = roughFromInvert ? 1 - heights[i]! : heights[i]!;
  }
  const roughnessMap = configureTexture(
    scalarFieldToCanvas(roughField, size, roughMin, roughMax),
    false,
    anisotropy,
  );
  if (!includeAo) {
    return { map, normalMap, roughnessMap };
  }
  const aoMap = configureTexture(
    scalarFieldToCanvas(heights, size, aoMin, 1.0),
    false,
    anisotropy,
    true,
    0,
  );
  return { map, normalMap, roughnessMap, aoMap };
}

function hexToRgb(hex: number): [number, number, number] {
  return [(hex >> 16) & 255, (hex >> 8) & 255, hex & 255];
}

function rgbStr(r: number, g: number, b: number, a = 1): string {
  return a >= 1
    ? `rgb(${clampByte(r)},${clampByte(g)},${clampByte(b)})`
    : `rgba(${clampByte(r)},${clampByte(g)},${clampByte(b)},${a})`;
}

export function generateAsphaltSet(anisotropy: number): PbrTextureSet {
  const size = 256;
  const { canvas, ctx } = makeCanvas(size);
  const heights = new Float32Array(size * size);
  const img = ctx.createImageData(size, size);
  const d = img.data;
  for (let y = 0; y < size; y += 1) {
    const v = y / size;
    for (let x = 0; x < size; x += 1) {
      const u = x / size;
      const macro = sampleToroidalFbm(u, v, 4, 3, 101);
      const med = sampleToroidalFbm(u, v, 16, 2, 109);
      const speck = hash2D(x, y, 127);
      // Fine-grained tarmac aggregate (avoid chunky height waves that look like lava rock)
      const h = 0.5 + (macro - 0.5) * 0.08 + (med - 0.5) * 0.12 + (speck - 0.5) * 0.22;
      heights[y * size + x] = h;
      const base = 82 + (macro - 0.5) * 14 + (med - 0.5) * 8 + (speck - 0.5) * 14;
      const idx = (y * size + x) * 4;
      d[idx] = clampByte(base);
      d[idx + 1] = clampByte(base + 2);
      d[idx + 2] = clampByte(base + 5);
      d[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);

  // Faint micro-weathering hairline cracks (short non-looping segments, wrapped seamlessly)
  const rng = makeRng(1041);
  ctx.strokeStyle = 'rgba(24, 26, 30, 0.09)';
  ctx.lineWidth = 0.7;
  for (let c = 0; c < 3; c += 1) {
    let cx = rng() * size;
    let cy = rng() * size;
    const baseAng = rng() * Math.PI * 2;
    let ang = baseAng;
    const pts: Array<[number, number]> = [[cx, cy]];
    for (let s = 0; s < 4; s += 1) {
      ang = baseAng + Math.max(-0.32, Math.min(0.32, (ang - baseAng) + (rng() - 0.5) * 0.64));
      cx += Math.cos(ang) * (4 + rng() * 4);
      cy += Math.sin(ang) * (4 + rng() * 4);
      pts.push([cx, cy]);
    }
    drawWrapped(size, (ox, oy) => {
      ctx.beginPath();
      for (let i = 0; i < pts.length; i += 1) {
        const p = pts[i]!;
        if (i === 0) ctx.moveTo(p[0] + ox, p[1] + oy);
        else ctx.lineTo(p[0] + ox, p[1] + oy);
      }
      ctx.stroke();
    });
    for (const [px, py] of pts) {
      const ix = ((Math.round(px) % size) + size) % size;
      const iy = ((Math.round(py) % size) + size) % size;
      heights[iy * size + ix] = Math.max(0, heights[iy * size + ix]! - 0.05);
    }
  }

  // Slight worn tire-track oil sheen variation along U=0.25 and U=0.75
  for (const lane of [0.26, 0.74]) {
    const grad = ctx.createLinearGradient((lane - 0.14) * size, 0, (lane + 0.14) * size, 0);
    grad.addColorStop(0, 'rgba(0,0,0,0)');
    grad.addColorStop(0.5, 'rgba(18,20,24,0.12)');
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
  }

  return buildSetFromField(size, canvas, heights, 0.55, 0.8, 0.94, anisotropy, true, 0.78);
}

export function generateSidewalkSet(anisotropy: number): PbrTextureSet {
  const size = 256;
  const { canvas, ctx } = makeCanvas(size);
  const heights = new Float32Array(size * size);
  const img = ctx.createImageData(size, size);
  const d = img.data;
  const slabs = 2;
  const slabSize = size / slabs;
  for (let y = 0; y < size; y += 1) {
    const v = y / size;
    const ly = y % slabSize;
    for (let x = 0; x < size; x += 1) {
      const u = x / size;
      const lx = x % slabSize;
      const sx = Math.floor(x / slabSize);
      const sy = Math.floor(y / slabSize);
      const slabShift = (hash2D(sx, sy, 209) - 0.5) * 14;
      const n = sampleToroidalFbm(u, v, 6, 3, 211);
      const broom = hash2D(x >> 1, y, 223) * 0.08;
      const edgeDist = Math.min(lx, slabSize - 1 - lx, ly, slabSize - 1 - ly);
      const isJoint = edgeDist < 2.2;
      const bevel = edgeDist < 6 ? (edgeDist - 2.2) / 3.8 : 1.0;
      const h = isJoint ? 0.08 : (0.58 + n * 0.24 + broom) * (0.68 + 0.32 * Math.max(0, bevel));
      heights[y * size + x] = h;
      // Subtle weathering/dirt in expansion joints (soft, realistic concrete)
      const moss = isJoint ? 0.78 : edgeDist < 5 ? 0.94 : 1.0;
      const lum = (182 + slabShift + (n - 0.5) * 18 + (broom - 0.04) * 28) * moss;
      const idx = (y * size + x) * 4;
      d[idx] = clampByte(lum);
      d[idx + 1] = clampByte(lum + (isJoint ? 4 : -1));
      d[idx + 2] = clampByte(lum - (isJoint ? 5 : 4));
      d[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return buildSetFromField(size, canvas, heights, 2.2, 0.8, 0.96, anisotropy, true, 0.5);
}

export function generateOrganicGroundSet(
  seed: number,
  baseRgb: [number, number, number],
  bladePalette: ReadonlyArray<string>,
  anisotropy: number,
  addLeaves = false,
): PbrTextureSet {
  const size = 256;
  const { canvas, ctx } = makeCanvas(size);
  const heights = new Float32Array(size * size);
  const img = ctx.createImageData(size, size);
  const d = img.data;
  for (let y = 0; y < size; y += 1) {
    const v = y / size;
    for (let x = 0; x < size; x += 1) {
      const u = x / size;
      const macro = sampleToroidalFbm(u, v, 4, 3, seed);
      const micro = sampleToroidalFbm(u, v, 16, 2, seed + 37);
      const fine = hash2D(x, y, seed + 71);
      const h = macro * 0.42 + micro * 0.34 + fine * 0.24;
      heights[y * size + x] = h;
      const lift = (macro - 0.5) * 24 + (micro - 0.5) * 12 + (fine - 0.5) * 8;
      const idx = (y * size + x) * 4;
      d[idx] = clampByte(baseRgb[0] + lift * 0.9);
      d[idx + 1] = clampByte(baseRgb[1] + lift * 1.05);
      d[idx + 2] = clampByte(baseRgb[2] + lift * 0.7);
      d[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);

  // Seamless toroidal blade tufts & clover clusters
  const rng = makeRng(seed + 503);
  for (let i = 0; i < 900; i += 1) {
    const x = rng() * size;
    const y = rng() * size;
    const dx = (rng() - 0.5) * 5;
    const dy = -(3 + rng() * 6);
    const col = bladePalette[Math.floor(rng() * bladePalette.length)]!;
    ctx.strokeStyle = col;
    ctx.lineWidth = 1.0 + rng() * 0.7;
    drawWrapped(size, (ox, oy) => {
      if (x + ox < -12 || x + ox > size + 12 || y + oy < -12 || y + oy > size + 12) return;
      ctx.beginPath();
      ctx.moveTo(x + ox, y + oy);
      ctx.lineTo(x + ox + dx, y + oy + dy);
      ctx.stroke();
    });
  }

  if (addLeaves) {
    const leafCols = ['rgba(104,76,42,0.72)', 'rgba(84,60,36,0.7)', 'rgba(130,96,46,0.65)'];
    for (let i = 0; i < 120; i += 1) {
      const x = rng() * size;
      const y = rng() * size;
      const rx = 2.2 + rng() * 3.5;
      const ry = 1.2 + rng() * 2.0;
      const rot = rng() * Math.PI;
      ctx.fillStyle = leafCols[i % leafCols.length]!;
      drawWrapped(size, (ox, oy) => {
        if (x + ox < -10 || x + ox > size + 10 || y + oy < -10 || y + oy > size + 10) return;
        ctx.save();
        ctx.translate(x + ox, y + oy);
        ctx.rotate(rot);
        ctx.beginPath();
        ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      });
    }
  } else {
    // Soft low-contrast organic clover & moss flecks (no repeating white polka-dot circles)
    const cloverCols = [
      'rgba(102, 144, 70, 0.24)',
      'rgba(74, 114, 52, 0.24)',
      'rgba(126, 160, 84, 0.18)',
      'rgba(88, 128, 60, 0.22)',
    ];
    for (let i = 0; i < 64; i += 1) {
      const x = rng() * size;
      const y = rng() * size;
      const rx = 1.4 + rng() * 2.2;
      const ry = 0.8 + rng() * 1.4;
      const rot = rng() * Math.PI;
      ctx.fillStyle = cloverCols[i % cloverCols.length]!;
      drawWrapped(size, (ox, oy) => {
        if (x + ox < -8 || x + ox > size + 8 || y + oy < -8 || y + oy > size + 8) return;
        ctx.save();
        ctx.translate(x + ox, y + oy);
        ctx.rotate(rot);
        ctx.beginPath();
        ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      });
    }
  }

  return buildSetFromField(size, canvas, heights, 0.88, 0.88, 0.99, anisotropy, true, 0.78);
}

export function generateGravelSet(anisotropy: number): PbrTextureSet {
  const size = 256;
  const { canvas, ctx } = makeCanvas(size);
  const heights = new Float32Array(size * size);
  const img = ctx.createImageData(size, size);
  const d = img.data;
  for (let y = 0; y < size; y += 1) {
    const v = y / size;
    for (let x = 0; x < size; x += 1) {
      const u = x / size;
      const n = sampleToroidalFbm(u, v, 8, 3, 355);
      const speck = hash2D(x, y, 367);
      heights[y * size + x] = n * 0.65 + speck * 0.35;
      const r = 138 + (n - 0.5) * 44 + (speck - 0.5) * 26;
      const g = 122 + (n - 0.5) * 38 + (speck - 0.5) * 22;
      const b = 98 + (n - 0.5) * 30 + (speck - 0.5) * 18;
      const idx = (y * size + x) * 4;
      d[idx] = clampByte(r);
      d[idx + 1] = clampByte(g);
      d[idx + 2] = clampByte(b);
      d[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);

  const rng = makeRng(399);
  for (let i = 0; i < 420; i += 1) {
    const x = rng() * size;
    const y = rng() * size;
    const rad = 1.6 + rng() * 3.8;
    const lum = 105 + Math.floor(rng() * 82);
    ctx.fillStyle = rgbStr(lum, lum - 6, lum - 16, 0.85);
    drawWrapped(size, (ox, oy) => {
      if (x + ox < -8 || x + ox > size + 8 || y + oy < -8 || y + oy > size + 8) return;
      ctx.beginPath();
      ctx.ellipse(x + ox, y + oy, rad, rad * 0.72, rng() * Math.PI, 0, Math.PI * 2);
      ctx.fill();
    });
    const ix = ((Math.round(x) % size) + size) % size;
    const iy = ((Math.round(y) % size) + size) % size;
    heights[iy * size + ix] = Math.min(1, heights[iy * size + ix]! + 0.25);
  }
  return buildSetFromField(size, canvas, heights, 2.3, 0.9, 0.99, anisotropy, true, 0.62);
}

export function generateBrickSet(anisotropy: number): PbrTextureSet {
  const size = 256;
  const { canvas, ctx } = makeCanvas(size);
  const heights = new Float32Array(size * size);
  const img = ctx.createImageData(size, size);
  const d = img.data;
  const rows = 8;
  const cols = 4;
  const rh = size / rows;
  const cw = size / cols;
  for (let y = 0; y < size; y += 1) {
    const v = y / size;
    const r = Math.floor(y / rh);
    const ly = y - r * rh;
    const offX = (r % 2) * (cw * 0.5);
    for (let x = 0; x < size; x += 1) {
      const u = x / size;
      const sx = (x + offX) % size;
      const c = Math.floor(sx / cw);
      const lx = sx - c * cw;
      const mortar = lx < 3.0 || lx > cw - 3.0 || ly < 2.8 || ly > rh - 2.8;
      const grit = sampleToroidalFbm(u, v, 16, 2, 419);
      const idx = (y * size + x) * 4;
      if (mortar) {
        heights[y * size + x] = 0.28 + grit * 0.1;
        const m = 216 + (grit - 0.5) * 18;
        d[idx] = clampByte(m);
        d[idx + 1] = clampByte(m - 3);
        d[idx + 2] = clampByte(m - 8);
      } else {
        const edgeX = Math.min(lx - 3.0, cw - 3.0 - lx);
        const edgeY = Math.min(ly - 2.8, rh - 2.8 - ly);
        const bevel = Math.min(1, Math.min(edgeX, edgeY) / 3.0);
        heights[y * size + x] = 0.62 + bevel * 0.24 + grit * 0.14;
        // Neutral kiln-shaded brick so building material `color` tints warmly & naturally
        const kiln = hash2D(c, r, 433);
        const base = 218 + (kiln - 0.5) * 32 + (grit - 0.5) * 18;
        d[idx] = clampByte(base + (kiln > 0.65 ? 8 : 0));
        d[idx + 1] = clampByte(base - 4);
        d[idx + 2] = clampByte(base - 10);
      }
      d[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return buildSetFromField(size, canvas, heights, 1.85, 0.84, 0.96, anisotropy, true, 0.7);
}

export function generateStuccoSet(anisotropy: number): PbrTextureSet {
  const size = 256;
  const { canvas, ctx } = makeCanvas(size);
  const heights = new Float32Array(size * size);
  const img = ctx.createImageData(size, size);
  const d = img.data;
  for (let y = 0; y < size; y += 1) {
    const v = y / size;
    for (let x = 0; x < size; x += 1) {
      const u = x / size;
      const macro = sampleToroidalFbm(u, v, 4, 3, 461);
      const fine = sampleToroidalFbm(u, v, 24, 2, 479);
      const h = macro * 0.5 + fine * 0.5;
      heights[y * size + x] = h;
      const lum = 232 + (macro - 0.5) * 20 + (fine - 0.5) * 18;
      const idx = (y * size + x) * 4;
      d[idx] = clampByte(lum);
      d[idx + 1] = clampByte(lum - 2);
      d[idx + 2] = clampByte(lum - 6);
      d[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return buildSetFromField(size, canvas, heights, 1.4, 0.84, 0.96, anisotropy, false);
}

export function generateClapboardSet(anisotropy: number): PbrTextureSet {
  const size = 256;
  const { canvas, ctx } = makeCanvas(size);
  const heights = new Float32Array(size * size);
  const img = ctx.createImageData(size, size);
  const d = img.data;
  const boards = 8;
  const bh = size / boards;
  for (let y = 0; y < size; y += 1) {
    const v = y / size;
    const b = Math.floor(y / bh);
    const ly = y - b * bh;
    const slope = ly / bh; // bottom overlaps top -> higher at bottom
    const bevel = smoothstep(Math.min(1, Math.max(0, ly / 6)));
    const shadowLip = 0.72 + 0.28 * bevel;
    const boardShift = (hash2D(b, 0, 503) - 0.5) * 14;
    for (let x = 0; x < size; x += 1) {
      const u = x / size;
      const grain = sampleToroidalNoise(u * 2, v * 16, 8, 521);
      const boardH = 0.35 + slope * 0.55 + grain * 0.08;
      heights[y * size + x] = 0.28 + (boardH - 0.28) * bevel;
      const lum = (218 + boardShift + (grain - 0.5) * 16) * shadowLip * (0.92 + 0.1 * slope);
      const idx = (y * size + x) * 4;
      d[idx] = clampByte(lum);
      d[idx + 1] = clampByte(lum - 3);
      d[idx + 2] = clampByte(lum - 8);
      d[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return buildSetFromField(size, canvas, heights, 1.25, 0.76, 0.9, anisotropy, true, 0.64);
}

export function generateCoastalSlateSet(anisotropy: number): PbrTextureSet {
  const size = 256;
  const { canvas, ctx } = makeCanvas(size);
  const heights = new Float32Array(size * size);
  const img = ctx.createImageData(size, size);
  const d = img.data;
  const rows = 4;
  const cols = 2;
  const rh = size / rows;
  const cw = size / cols;
  for (let y = 0; y < size; y += 1) {
    const v = y / size;
    const r = Math.floor(y / rh);
    const ly = y - r * rh;
    for (let x = 0; x < size; x += 1) {
      const u = x / size;
      const sx = (x + (r % 2) * (cw * 0.5)) % size;
      const c = Math.floor(sx / cw);
      const lx = sx - c * cw;
      const seam = lx < 2.2 || lx > cw - 2.2 || ly < 2.2 || ly > rh - 2.2;
      const n = sampleToroidalFbm(u, v, 8, 3, 557);
      const shift = (hash2D(c, r, 569) - 0.5) * 20;
      heights[y * size + x] = seam ? 0.14 : 0.68 + n * 0.25;
      const base = seam ? 150 : 210 + shift + (n - 0.5) * 22;
      const idx = (y * size + x) * 4;
      d[idx] = clampByte(base - 6);
      d[idx + 1] = clampByte(base);
      d[idx + 2] = clampByte(base + 8);
      d[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return buildSetFromField(size, canvas, heights, 2.3, 0.64, 0.84, anisotropy, true, 0.56);
}

export function generateAlpineStoneSet(anisotropy: number): PbrTextureSet {
  const size = 256;
  const { canvas, ctx } = makeCanvas(size);
  const heights = new Float32Array(size * size);
  const rng = makeRng(601);
  // Seeded toroidal Voronoi stone centers
  const stones: Array<{ x: number; y: number; shade: number; tint: number }> = [];
  for (let i = 0; i < 42; i += 1) {
    stones.push({
      x: rng() * size,
      y: rng() * size,
      shade: 112 + rng() * 68,
      tint: (rng() - 0.5) * 18,
    });
  }
  const img = ctx.createImageData(size, size);
  const d = img.data;
  for (let y = 0; y < size; y += 1) {
    const v = y / size;
    for (let x = 0; x < size; x += 1) {
      const u = x / size;
      let d1 = 1e9;
      let d2 = 1e9;
      let best = stones[0]!;
      for (let i = 0; i < stones.length; i += 1) {
        const s = stones[i]!;
        let dx = Math.abs(x - s.x);
        let dy = Math.abs(y - s.y) * 1.45; // horizontally stacked river stone aspect
        if (dx > size * 0.5) dx = size - dx;
        if (dy > size * 0.725) dy = size * 1.45 - dy;
        const dist = Math.hypot(dx, dy);
        if (dist < d1) {
          d2 = d1;
          d1 = dist;
          best = s;
        } else if (dist < d2) {
          d2 = dist;
        }
      }
      const edge = d2 - d1;
      const grit = sampleToroidalFbm(u, v, 16, 2, 619);
      const isMortar = edge < 4.2;
      const idx = (y * size + x) * 4;
      if (isMortar) {
        heights[y * size + x] = 0.1 + grit * 0.1;
        const m = 88 + (grit - 0.5) * 18;
        d[idx] = clampByte(m);
        d[idx + 1] = clampByte(m - 2);
        d[idx + 2] = clampByte(m - 5);
      } else {
        const bevel = Math.min(1, (edge - 4.2) / 5.5);
        heights[y * size + x] = 0.45 + bevel * 0.42 + grit * 0.13;
        const lum = best.shade + (grit - 0.5) * 26;
        d[idx] = clampByte(lum + best.tint * 0.6);
        d[idx + 1] = clampByte(lum + best.tint * 0.3);
        d[idx + 2] = clampByte(lum - best.tint * 0.4);
      }
      d[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return buildSetFromField(size, canvas, heights, 3.2, 0.84, 0.98, anisotropy, true, 0.42);
}

export function generateRoofTerracottaSet(anisotropy: number): PbrTextureSet {
  const size = 256;
  const { canvas, ctx } = makeCanvas(size);
  const heights = new Float32Array(size * size);
  const img = ctx.createImageData(size, size);
  const d = img.data;
  const cols = 8;
  const rows = 6;
  const cw = size / cols;
  const rh = size / rows;
  for (let y = 0; y < size; y += 1) {
    const v = y / size;
    const r = Math.floor(y / rh);
    const ly = (y - r * rh) / rh;
    for (let x = 0; x < size; x += 1) {
      const u = x / size;
      const c = Math.floor(x / cw);
      const lx = (x - c * cw) / cw;
      // Barrel tile half-sine cross section + subtle course overlap shade
      const arch = Math.sin(lx * Math.PI);
      const lip = ly < 0.09 ? 0.72 : 1.0;
      const tileVar = (hash2D(c, r, 709) - 0.5) * 24;
      const grit = sampleToroidalFbm(u, v, 16, 2, 719);
      heights[y * size + x] = (0.36 + arch * 0.52 + grit * 0.12) * (ly < 0.09 ? 0.72 : 0.88 + 0.12 * ly);
      // Neutral light clay so per-building roofColor tints richly
      const lum = (206 + tileVar + arch * 22 + (grit - 0.5) * 16) * lip;
      const idx = (y * size + x) * 4;
      d[idx] = clampByte(lum + 10);
      d[idx + 1] = clampByte(lum - 3);
      d[idx + 2] = clampByte(lum - 12);
      d[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return buildSetFromField(size, canvas, heights, 2.0, 0.74, 0.9, anisotropy, true, 0.68);
}

export function generateRoofShingleSet(anisotropy: number): PbrTextureSet {
  const size = 256;
  const { canvas, ctx } = makeCanvas(size);
  const heights = new Float32Array(size * size);
  const img = ctx.createImageData(size, size);
  const d = img.data;
  const rows = 10;
  const cols = 6;
  const rh = size / rows;
  const cw = size / cols;
  for (let y = 0; y < size; y += 1) {
    const v = y / size;
    const r = Math.floor(y / rh);
    const ly = y - r * rh;
    for (let x = 0; x < size; x += 1) {
      const u = x / size;
      const sx = (x + (r % 2) * (cw * 0.5)) % size;
      const c = Math.floor(sx / cw);
      const lx = sx - c * cw;
      const gap = lx < 1.8 || ly < 2.2;
      const granule = hash2D(x, y, 743);
      const weather = sampleToroidalFbm(u, v, 4, 2, 733);
      const tileVar = (hash2D(c, r, 751) - 0.5) * 34;
      heights[y * size + x] = gap ? 0.14 : 0.52 + (ly / rh) * 0.32 + granule * 0.16;
      const base = gap ? 110 : 196 + tileVar + (granule - 0.5) * 26 + (weather - 0.5) * 14;
      const idx = (y * size + x) * 4;
      d[idx] = clampByte(base);
      d[idx + 1] = clampByte(base + 2);
      d[idx + 2] = clampByte(base + 5);
      d[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return buildSetFromField(size, canvas, heights, 2.4, 0.84, 0.96, anisotropy, true, 0.5);
}

export function generateRoofCedarSet(anisotropy: number): PbrTextureSet {
  const size = 256;
  const { canvas, ctx } = makeCanvas(size);
  const heights = new Float32Array(size * size);
  const img = ctx.createImageData(size, size);
  const d = img.data;
  const rows = 8;
  const cols = 8;
  const rh = size / rows;
  const cw = size / cols;
  for (let y = 0; y < size; y += 1) {
    const v = y / size;
    const r = Math.floor(y / rh);
    const ly = y - r * rh;
    for (let x = 0; x < size; x += 1) {
      const u = x / size;
      const sx = (x + (r % 2) * (cw * 0.37)) % size;
      const c = Math.floor(sx / cw);
      const lx = sx - c * cw;
      const gap = lx < 1.8 || ly < 2.6;
      const grain = sampleToroidalNoise(u * 12, v * 2, 16, 773);
      const moss = sampleToroidalFbm(u, v, 4, 2, 787) > 0.78 ? 1 : 0;
      const shift = (hash2D(c, r, 797) - 0.5) * 28;
      heights[y * size + x] = gap ? 0.26 : 0.48 + (ly / rh) * 0.36 + grain * 0.16;
      const lum = gap ? 148 : 196 + shift + (grain - 0.5) * 22;
      const idx = (y * size + x) * 4;
      d[idx] = clampByte(moss ? lum * 0.8 : lum + 8);
      d[idx + 1] = clampByte(moss ? lum * 0.94 : lum - 3);
      d[idx + 2] = clampByte(moss ? lum * 0.74 : lum - 14);
      d[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return buildSetFromField(size, canvas, heights, 1.9, 0.78, 0.94, anisotropy, true, 0.66);
}

export function generateDrywallSet(anisotropy: number): PbrTextureSet {
  const size = 256;
  const { canvas, ctx } = makeCanvas(size);
  const heights = new Float32Array(size * size);
  const img = ctx.createImageData(size, size);
  const d = img.data;
  for (let y = 0; y < size; y += 1) {
    const v = y / size;
    for (let x = 0; x < size; x += 1) {
      const u = x / size;
      const peel = sampleToroidalNoise(u, v, 32, 811);
      const cloud = sampleToroidalFbm(u, v, 4, 2, 821);
      heights[y * size + x] = 0.4 + peel * 0.35 + cloud * 0.25;
      const lum = 236 + (cloud - 0.5) * 10 + (peel - 0.5) * 6;
      const idx = (y * size + x) * 4;
      d[idx] = clampByte(lum);
      d[idx + 1] = clampByte(lum - 3);
      d[idx + 2] = clampByte(lum - 8);
      d[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return buildSetFromField(size, canvas, heights, 0.85, 0.88, 0.96, anisotropy, false);
}

export function generateWoodPlankSet(
  seed: number,
  tonesHex: ReadonlyArray<number>,
  anisotropy: number,
  parquet = false,
): PbrTextureSet {
  const size = 256;
  const { canvas, ctx } = makeCanvas(size);
  const heights = new Float32Array(size * size);
  const img = ctx.createImageData(size, size);
  const d = img.data;
  const rows = parquet ? 8 : 6;
  const rh = size / rows;
  for (let y = 0; y < size; y += 1) {
    const v = y / size;
    for (let x = 0; x < size; x += 1) {
      const u = x / size;
      let cellA = 0;
      let cellB = 0;
      let seam = false;
      let grain = 0;
      if (parquet) {
        const block = 64;
        const bx = Math.floor(x / block);
        const by = Math.floor(y / block);
        const lx = x % block;
        const ly = y % block;
        const horiz = (bx + by) % 2 === 0;
        const strip = Math.floor((horiz ? ly : lx) / 16);
        const sLocal = (horiz ? ly : lx) % 16;
        seam = sLocal < 1 || lx < 1 || ly < 1;
        cellA = bx * 7 + by * 13 + strip;
        cellB = bx + by * 5;
        grain = sampleToroidalNoise(horiz ? u * 2 : u * 18, horiz ? v * 18 : v * 2, 8, seed + 17);
      } else {
        const r = Math.floor(y / rh);
        const ly = y - r * rh;
        const jointOff = Math.floor(hash2D(r, 1, seed + 11) * size);
        const sx = (x + jointOff) % size;
        const pIdx = Math.floor(sx / 128);
        const plx = sx % 128;
        seam = ly < 1.8 || plx < 1.5;
        cellA = r;
        cellB = pIdx;
        grain = sampleToroidalFbm(u * 2, v * 18, 6, 3, seed + 29);
      }
      const tone = tonesHex[Math.floor(hash2D(cellA, cellB, seed) * tonesHex.length)]!;
      const [tr, tg, tb] = hexToRgb(tone);
      heights[y * size + x] = seam ? 0.16 : 0.55 + grain * 0.35;
      const mul = seam ? 0.68 : 0.88 + grain * 0.24;
      const idx = (y * size + x) * 4;
      d[idx] = clampByte(tr * mul);
      d[idx + 1] = clampByte(tg * mul);
      d[idx + 2] = clampByte(tb * mul);
      d[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return buildSetFromField(size, canvas, heights, 1.8, 0.44, 0.66, anisotropy, true, 0.62);
}

export function generateCeramicTileSet(
  seed: number,
  checkered: boolean,
  anisotropy: number,
): PbrTextureSet {
  const size = 256;
  const { canvas, ctx } = makeCanvas(size);
  const heights = new Float32Array(size * size);
  const img = ctx.createImageData(size, size);
  const d = img.data;
  const tiles = 4;
  const ts = size / tiles;
  for (let y = 0; y < size; y += 1) {
    const v = y / size;
    const r = Math.floor(y / ts);
    const ly = y - r * ts;
    for (let x = 0; x < size; x += 1) {
      const u = x / size;
      const c = Math.floor(x / ts);
      const lx = x - c * ts;
      const grout = lx < 2.4 || lx > ts - 2.4 || ly < 2.4 || ly > ts - 2.4;
      const marble = sampleToroidalFbm(u, v, 6, 3, seed);
      const idx = (y * size + x) * 4;
      if (grout) {
        heights[y * size + x] = 0.14;
        const g = 148 + (marble - 0.5) * 18;
        d[idx] = clampByte(g);
        d[idx + 1] = clampByte(g + 2);
        d[idx + 2] = clampByte(g + 5);
      } else {
        heights[y * size + x] = 0.85 + marble * 0.1;
        if (checkered && (r + c) % 2 === 1) {
          const base = 54 + marble * 24;
          d[idx] = clampByte(base);
          d[idx + 1] = clampByte(base + 4);
          d[idx + 2] = clampByte(base + 10);
        } else {
          const base = (checkered ? 228 : 214) + (marble - 0.5) * 20;
          d[idx] = clampByte(base);
          d[idx + 1] = clampByte(base - (checkered ? 4 : -1));
          d[idx + 2] = clampByte(base - (checkered ? 10 : -4));
        }
      }
      d[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return buildSetFromField(size, canvas, heights, 2.2, 0.24, 0.65, anisotropy, true, 0.56);
}

export function generateCarpetSet(anisotropy: number): PbrTextureSet {
  const size = 256;
  const { canvas, ctx } = makeCanvas(size);
  const heights = new Float32Array(size * size);
  const img = ctx.createImageData(size, size);
  const d = img.data;
  for (let y = 0; y < size; y += 1) {
    const v = y / size;
    for (let x = 0; x < size; x += 1) {
      const u = x / size;
      const weave = ((x & 3) < 2 ? 0.15 : -0.15) * ((y & 3) < 2 ? 1 : -1);
      const tuft = hash2D(x, y, 863);
      const cloud = sampleToroidalFbm(u, v, 4, 2, 877);
      heights[y * size + x] = 0.5 + weave + (tuft - 0.5) * 0.28;
      const lum = 112 + (cloud - 0.5) * 14 + (tuft - 0.5) * 22 + weave * 20;
      const idx = (y * size + x) * 4;
      d[idx] = clampByte(lum);
      d[idx + 1] = clampByte(lum + 8);
      d[idx + 2] = clampByte(lum + 20);
      d[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return buildSetFromField(size, canvas, heights, 1.5, 0.93, 1.0, anisotropy, false);
}

export function generateBrushedMetalSet(anisotropy: number): PbrTextureSet {
  const size = 256;
  const { canvas, ctx } = makeCanvas(size);
  const heights = new Float32Array(size * size);
  const img = ctx.createImageData(size, size);
  const d = img.data;
  for (let y = 0; y < size; y += 1) {
    const rowStreak = (hash2D(0, y, 907) - 0.5) * 28;
    for (let x = 0; x < size; x += 1) {
      const fine = (hash2D(x >> 2, y, 919) - 0.5) * 14;
      const h = 0.5 + (rowStreak + fine) / 140;
      heights[y * size + x] = Math.max(0, Math.min(1, h));
      const v = 202 + rowStreak * 0.65 + fine * 0.5;
      const idx = (y * size + x) * 4;
      d[idx] = clampByte(v - 2);
      d[idx + 1] = clampByte(v);
      d[idx + 2] = clampByte(v + 4);
      d[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return buildSetFromField(size, canvas, heights, 0.9, 0.22, 0.4, anisotropy, false);
}

export function generateBarkSet(birch: boolean, anisotropy: number): PbrTextureSet {
  const size = 256;
  const { canvas, ctx } = makeCanvas(size);
  const heights = new Float32Array(size * size);
  const img = ctx.createImageData(size, size);
  const d = img.data;
  for (let y = 0; y < size; y += 1) {
    const v = y / size;
    for (let x = 0; x < size; x += 1) {
      const u = x / size;
      const idx = (y * size + x) * 4;
      if (birch) {
        const paper = sampleToroidalFbm(u * 2, v * 6, 6, 2, 941);
        heights[y * size + x] = 0.72 + paper * 0.22;
        const lum = 224 + (paper - 0.5) * 24;
        d[idx] = clampByte(lum);
        d[idx + 1] = clampByte(lum - 4);
        d[idx + 2] = clampByte(lum - 12);
      } else {
        const ridge = sampleToroidalFbm(u * 6, v * 1.5, 4, 3, 953);
        const crack = Math.pow(ridge, 1.45);
        heights[y * size + x] = crack;
        d[idx] = clampByte(66 + crack * 54);
        d[idx + 1] = clampByte(48 + crack * 38);
        d[idx + 2] = clampByte(34 + crack * 26);
      }
      d[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  if (birch) {
    const rng = makeRng(967);
    for (let i = 0; i < 65; i += 1) {
      const x = rng() * size;
      const y = rng() * size;
      const w = 10 + rng() * 28;
      const h = 1.6 + rng() * 3.4;
      ctx.fillStyle = `rgba(42, 38, 34, ${0.6 + rng() * 0.3})`;
      drawWrapped(size, (ox, oy) => {
        ctx.fillRect(x + ox, y + oy, w, h);
      });
    }
  }
  return buildSetFromField(size, canvas, heights, birch ? 1.6 : 3.1, 0.88, 0.99, anisotropy, true, 0.45);
}

export function generateFoliageSet(anisotropy: number): PbrTextureSet {
  const size = 256;
  const { canvas, ctx } = makeCanvas(size);
  const heights = new Float32Array(size * size);
  ctx.fillStyle = '#9aa894';
  ctx.fillRect(0, 0, size, size);
  const rng = makeRng(991);
  // Neutral grayscale-ish green leaf dapple so instanceColor tints oak/pine/birch/cherry cleanly
  for (let i = 0; i < 720; i += 1) {
    const x = rng() * size;
    const y = rng() * size;
    const rx = 5 + rng() * 10;
    const ry = 3 + rng() * 6;
    const rot = rng() * Math.PI * 2;
    const lum = 158 + Math.floor(rng() * 88);
    ctx.fillStyle = rgbStr(lum - 8, lum + 6, lum - 12, 0.88);
    drawWrapped(size, (ox, oy) => {
      if (x + ox < -18 || x + ox > size + 18 || y + oy < -18 || y + oy > size + 18) return;
      ctx.save();
      ctx.translate(x + ox, y + oy);
      ctx.rotate(rot);
      ctx.beginPath();
      ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    });
    const ix = ((Math.round(x) % size) + size) % size;
    const iy = ((Math.round(y) % size) + size) % size;
    heights[iy * size + ix] = (lum - 120) / 140;
  }
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const n = sampleToroidalFbm(x / size, y / size, 12, 2, 1009);
      heights[y * size + x] = Math.min(1, heights[y * size + x]! * 0.45 + n * 0.55);
    }
  }
  return buildSetFromField(size, canvas, heights, 1.85, 0.76, 0.92, anisotropy, false);
}

/**
 * Bright neutral-white dappled petal albedo (luminance 228..255) paired with foliageSet's
 * normalMap/roughnessMap so flowering trees tint warmly without dusty mauve/green shift.
 */
export function generateBlossomMap(anisotropy: number): THREE.CanvasTexture {
  const size = 256;
  const { canvas, ctx } = makeCanvas(size);
  ctx.fillStyle = '#efefef';
  ctx.fillRect(0, 0, size, size);
  const rng = makeRng(1237);
  for (let i = 0; i < 680; i += 1) {
    const x = rng() * size;
    const y = rng() * size;
    const rx = 5 + rng() * 9;
    const ry = 3.5 + rng() * 6;
    const rot = rng() * Math.PI * 2;
    const lum = 228 + Math.floor(rng() * 28);
    ctx.fillStyle = rgbStr(lum, lum, lum, 0.9);
    drawWrapped(size, (ox, oy) => {
      if (x + ox < -18 || x + ox > size + 18 || y + oy < -18 || y + oy > size + 18) return;
      ctx.save();
      ctx.translate(x + ox, y + oy);
      ctx.rotate(rot);
      ctx.beginPath();
      ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    });
  }
  return configureTexture(canvas, true, anisotropy);
}


export function generateWaterSet(anisotropy: number): PbrTextureSet {
  const size = 256;
  const { canvas, ctx } = makeCanvas(size);
  const heights = new Float32Array(size * size);
  const img = ctx.createImageData(size, size);
  const d = img.data;
  for (let y = 0; y < size; y += 1) {
    const v = y / size;
    for (let x = 0; x < size; x += 1) {
      const u = x / size;
      const w1 = sampleToroidalFbm(u, v, 6, 3, 1031);
      const w2 = Math.sin(u * Math.PI * 8 + w1 * 4.5) * 0.14 + Math.cos(v * Math.PI * 10 - w1 * 3.8) * 0.12;
      const h = Math.max(0, Math.min(1, w1 * 0.7 + 0.15 + w2));
      heights[y * size + x] = h;
      const crest = h > 0.74 ? (h - 0.74) * 3.0 : 0;
      const idx = (y * size + x) * 4;
      d[idx] = clampByte(38 + h * 36 + crest * 120);
      d[idx + 1] = clampByte(116 + h * 48 + crest * 90);
      d[idx + 2] = clampByte(152 + h * 54 + crest * 65);
      d[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return buildSetFromField(size, canvas, heights, 1.8, 0.08, 0.22, anisotropy, false);
}

// =========================================================================
// Signage & Specialty CanvasTextures (always SRGBColorSpace)
// =========================================================================

export function makeShopSignTexture(
  label: string,
  bgHex: number,
  accentHex = 0xfef3c7,
): THREE.CanvasTexture {
  const { canvas, ctx } = makeCanvas(512, 128);
  const bg = `#${bgHex.toString(16).padStart(6, '0')}`;
  const accent = `#${accentHex.toString(16).padStart(6, '0')}`;
  const grad = ctx.createLinearGradient(0, 0, 0, 128);
  grad.addColorStop(0, bg);
  grad.addColorStop(1, '#111827');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 512, 128);
  ctx.fillStyle = 'rgba(0,0,0,0.22)';
  ctx.fillRect(0, 74, 512, 54);
  ctx.strokeStyle = accent;
  ctx.lineWidth = 7;
  ctx.strokeRect(8, 8, 496, 112);
  ctx.lineWidth = 2;
  ctx.strokeStyle = 'rgba(255,255,255,0.45)';
  ctx.strokeRect(18, 18, 476, 92);

  const text = label.toUpperCase().slice(0, 18);
  const fontSize = text.length > 13 ? 42 : text.length > 9 ? 50 : 58;
  ctx.font = `800 ${fontSize}px system-ui, -apple-system, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = 'rgba(0,0,0,0.45)';
  ctx.fillText(text, 259, 69);
  ctx.fillStyle = '#f8fafc';
  ctx.fillText(text, 256, 66);
  return configureTexture(canvas, true, 4, false);
}

export function makeAwningTexture(colorA: number, colorB: number): THREE.CanvasTexture {
  const { canvas, ctx } = makeCanvas(256, 128);
  const hexA = `#${colorA.toString(16).padStart(6, '0')}`;
  const hexB = `#${colorB.toString(16).padStart(6, '0')}`;
  const stripes = 8;
  const w = 256 / stripes;
  for (let i = 0; i < stripes; i += 1) {
    ctx.fillStyle = i % 2 === 0 ? hexA : hexB;
    ctx.fillRect(i * w, 0, w, 128);
  }
  // Subtle woven fabric shading & front edge seam
  const grad = ctx.createLinearGradient(0, 0, 0, 128);
  grad.addColorStop(0, 'rgba(0,0,0,0.22)');
  grad.addColorStop(0.5, 'rgba(255,255,255,0.06)');
  grad.addColorStop(1, 'rgba(0,0,0,0.26)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 128);
  ctx.strokeStyle = 'rgba(0,0,0,0.25)';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(0, 118);
  ctx.lineTo(256, 118);
  ctx.stroke();
  return configureTexture(canvas, true, 4, true);
}

export function makeStreetSignTexture(streetName: string): THREE.CanvasTexture {
  const { canvas, ctx } = makeCanvas(512, 128);
  ctx.fillStyle = '#14532d';
  ctx.fillRect(0, 0, 512, 128);
  ctx.strokeStyle = '#f8fafc';
  ctx.lineWidth = 8;
  ctx.strokeRect(10, 10, 492, 108);
  ctx.fillStyle = '#f8fafc';
  const txt = streetName.slice(0, 22);
  ctx.font = `700 ${txt.length > 16 ? 40 : 48}px system-ui, -apple-system, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(txt, 256, 66);
  return configureTexture(canvas, true, 4, false);
}

export function makeWelcomeSignTexture(
  title: string,
  subtitle: string,
  bgHex = 0x1e3a5f,
): THREE.CanvasTexture {
  const { canvas, ctx } = makeCanvas(512, 256);
  ctx.fillStyle = `#${bgHex.toString(16).padStart(6, '0')}`;
  ctx.fillRect(0, 0, 512, 256);
  ctx.strokeStyle = '#fbbf24';
  ctx.lineWidth = 10;
  ctx.strokeRect(14, 14, 484, 228);
  ctx.strokeStyle = 'rgba(255,255,255,0.4)';
  ctx.lineWidth = 3;
  ctx.strokeRect(28, 28, 456, 200);
  ctx.fillStyle = '#fef3c7';
  ctx.font = '700 30px system-ui, -apple-system, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('BEM-VINDO A', 256, 82);
  ctx.fillStyle = '#ffffff';
  ctx.font = '800 50px system-ui, -apple-system, sans-serif';
  const city = title.replace(/^Bem-vindo a\s+/i, '').slice(0, 18);
  ctx.fillText(city, 256, 146);
  ctx.fillStyle = '#cbd5e1';
  ctx.font = '600 26px system-ui, -apple-system, sans-serif';
  ctx.fillText(subtitle.slice(0, 26), 256, 196);
  return configureTexture(canvas, true, 4, false);
}

export function makeNoticeBoardTexture(
  title: string,
  notices: ReadonlyArray<string>,
): THREE.CanvasTexture {
  const { canvas, ctx } = makeCanvas(512, 320);
  ctx.fillStyle = '#a47551';
  ctx.fillRect(0, 0, 512, 320);
  // Corkboard speckles
  const rng = makeRng(1201);
  for (let i = 0; i < 1200; i += 1) {
    ctx.fillStyle = rng() > 0.5 ? 'rgba(62,38,18,0.22)' : 'rgba(220,185,140,0.2)';
    ctx.fillRect(rng() * 512, rng() * 320, 2, 2);
  }
  ctx.fillStyle = '#1e293b';
  ctx.fillRect(24, 16, 464, 46);
  ctx.fillStyle = '#f8fafc';
  ctx.font = '700 24px system-ui, -apple-system, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(title.slice(0, 32), 256, 47);

  const flyers = [
    { x: 28, y: 78, w: 146, h: 196, col: '#fef9c3', pin: '#dc2626', rot: -0.04 },
    { x: 186, y: 84, w: 144, h: 186, col: '#e0f2fe', pin: '#2563eb', rot: 0.03 },
    { x: 342, y: 76, w: 144, h: 198, col: '#fce7f3', pin: '#16a34a', rot: -0.02 },
  ];
  for (let i = 0; i < flyers.length; i += 1) {
    const f = flyers[i]!;
    ctx.save();
    ctx.translate(f.x + f.w * 0.5, f.y + f.h * 0.5);
    ctx.rotate(f.rot);
    ctx.fillStyle = 'rgba(0,0,0,0.2)';
    ctx.fillRect(-f.w * 0.5 + 4, -f.h * 0.5 + 6, f.w, f.h);
    ctx.fillStyle = f.col;
    ctx.fillRect(-f.w * 0.5, -f.h * 0.5, f.w, f.h);
    ctx.fillStyle = f.pin;
    ctx.beginPath();
    ctx.arc(0, -f.h * 0.5 + 12, 6, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#1f2937';
    ctx.font = '700 13px system-ui, sans-serif';
    ctx.textAlign = 'left';
    const line = notices[i] ?? 'Aviso comunitário';
    const words = line.split(' ');
    let row = 0;
    let cur = '';
    for (const w of words) {
      if ((cur + ' ' + w).length > 17) {
        ctx.fillText(cur.trim(), -f.w * 0.5 + 12, -f.h * 0.5 + 42 + row * 20);
        row += 1;
        cur = w;
        if (row > 5) break;
      } else {
        cur += ` ${w}`;
      }
    }
    if (cur.trim() && row <= 5) {
      ctx.fillText(cur.trim(), -f.w * 0.5 + 12, -f.h * 0.5 + 42 + row * 20);
    }
    ctx.restore();
  }
  return configureTexture(canvas, true, 4, false);
}

export function makeTrafficSignTexture(isStop: boolean): THREE.CanvasTexture {
  const { canvas, ctx } = makeCanvas(256, 256);
  ctx.clearRect(0, 0, 256, 256);
  if (isStop) {
    ctx.fillStyle = '#f8fafc';
    ctx.beginPath();
    for (let i = 0; i < 8; i += 1) {
      const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
      const x = 128 + Math.cos(a) * 120;
      const y = 128 + Math.sin(a) * 120;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#dc2626';
    ctx.beginPath();
    for (let i = 0; i < 8; i += 1) {
      const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
      const x = 128 + Math.cos(a) * 106;
      const y = 128 + Math.sin(a) * 106;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.font = '800 66px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('PARE', 128, 134);
  } else {
    ctx.fillStyle = '#1f2937';
    ctx.beginPath();
    ctx.moveTo(128, 8);
    ctx.lineTo(248, 128);
    ctx.lineTo(128, 248);
    ctx.lineTo(8, 128);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#facc15';
    ctx.beginPath();
    ctx.moveTo(128, 20);
    ctx.lineTo(236, 128);
    ctx.lineTo(128, 236);
    ctx.lineTo(20, 128);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#111827';
    ctx.font = '800 96px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('!', 128, 136);
  }
  return configureTexture(canvas, true, 4, false);
}

export function makeBusStopSignTexture(): THREE.CanvasTexture {
  const { canvas, ctx } = makeCanvas(256, 128);
  ctx.fillStyle = '#1d4ed8';
  ctx.fillRect(0, 0, 256, 128);
  ctx.strokeStyle = '#f8fafc';
  ctx.lineWidth = 6;
  ctx.strokeRect(8, 8, 240, 112);
  ctx.fillStyle = '#fbbf24';
  ctx.fillRect(16, 86, 224, 24);
  ctx.fillStyle = '#ffffff';
  ctx.font = '800 42px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('ÔNIBUS', 128, 52);
  ctx.fillStyle = '#0f172a';
  ctx.font = '700 16px system-ui, sans-serif';
  ctx.fillText('LINHAS 1 • 2 • 3', 128, 98);
  return configureTexture(canvas, true, 4, false);
}

export function makeAtmScreenTexture(): THREE.CanvasTexture {
  const { canvas, ctx } = makeCanvas(256, 256);
  ctx.fillStyle = '#0f2947';
  ctx.fillRect(0, 0, 256, 256);
  ctx.fillStyle = '#1d4ed8';
  ctx.fillRect(0, 0, 256, 48);
  ctx.fillStyle = '#ffffff';
  ctx.font = '800 26px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('CAIXA 24H', 128, 33);
  const btns = ['SALDO', 'MULTAS', 'SAQUE', 'RECIBO'];
  for (let i = 0; i < 4; i += 1) {
    const col = i % 2;
    const row = Math.floor(i / 2);
    const bx = 20 + col * 116;
    const by = 82 + row * 72;
    ctx.fillStyle = i === 1 ? '#d97706' : '#0284c7';
    ctx.fillRect(bx, by, 100, 48);
    ctx.fillStyle = '#ffffff';
    ctx.font = '700 17px system-ui, sans-serif';
    ctx.fillText(btns[i]!, bx + 50, by + 30);
  }
  return configureTexture(canvas, true, 4, false);
}

export function makeVendingFrontTexture(): THREE.CanvasTexture {
  const { canvas, ctx } = makeCanvas(256, 384);
  ctx.fillStyle = '#1e293b';
  ctx.fillRect(0, 0, 256, 384);
  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(10, 10, 236, 364);
  const colors = ['#ef4444', '#3b82f6', '#22c55e', '#f59e0b', '#a855f7', '#06b6d4'];
  for (let r = 0; r < 5; r += 1) {
    const sy = 26 + r * 68;
    ctx.fillStyle = '#334155';
    ctx.fillRect(14, sy + 44, 228, 12);
    for (let c = 0; c < 5; c += 1) {
      const cx = 24 + c * 44;
      ctx.fillStyle = colors[(r + c) % colors.length]!;
      ctx.fillRect(cx, sy + 8, 28, 36);
      ctx.fillStyle = 'rgba(255,255,255,0.45)';
      ctx.fillRect(cx + 4, sy + 14, 8, 22);
      ctx.fillStyle = '#facc15';
      ctx.fillRect(cx + 2, sy + 46, 24, 6);
    }
  }
  return configureTexture(canvas, true, 4, false);
}

export function makeFuelPumpScreenTexture(): THREE.CanvasTexture {
  const { canvas, ctx } = makeCanvas(256, 160);
  ctx.fillStyle = '#0f172a';
  ctx.fillRect(0, 0, 256, 160);
  ctx.strokeStyle = '#64748b';
  ctx.lineWidth = 6;
  ctx.strokeRect(6, 6, 244, 148);
  ctx.fillStyle = '#4ade80';
  ctx.font = '800 44px monospace';
  ctx.textAlign = 'right';
  ctx.fillText('5.89', 228, 66);
  ctx.fillStyle = '#94a3b8';
  ctx.font = '700 20px sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText('$/L', 24, 58);
  ctx.fillStyle = '#38bdf8';
  ctx.font = '800 34px monospace';
  ctx.textAlign = 'right';
  ctx.fillText('00.0', 228, 124);
  ctx.fillStyle = '#94a3b8';
  ctx.font = '700 20px sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText('LITROS', 24, 120);
  return configureTexture(canvas, true, 4, false);
}

export function makePosScreenTexture(): THREE.CanvasTexture {
  const { canvas, ctx } = makeCanvas(256, 160);
  ctx.fillStyle = '#0f172a';
  ctx.fillRect(0, 0, 256, 160);
  ctx.fillStyle = '#10b981';
  ctx.fillRect(14, 14, 228, 42);
  ctx.fillStyle = '#ffffff';
  ctx.font = '800 28px monospace';
  ctx.textAlign = 'right';
  ctx.fillText('$ 24.50', 230, 44);
  for (let r = 0; r < 2; r += 1) {
    for (let c = 0; c < 4; c += 1) {
      ctx.fillStyle = c === 3 ? '#f59e0b' : '#334155';
      ctx.fillRect(14 + c * 58, 70 + r * 40, 50, 32);
    }
  }
  return configureTexture(canvas, true, 4, false);
}

export function makeRugTexture(baseHex = 0x8c3b32, accentHex = 0xe7d2a8): THREE.CanvasTexture {
  const { canvas, ctx } = makeCanvas(256, 256);
  ctx.fillStyle = `#${baseHex.toString(16).padStart(6, '0')}`;
  ctx.fillRect(0, 0, 256, 256);
  ctx.strokeStyle = `#${accentHex.toString(16).padStart(6, '0')}`;
  ctx.lineWidth = 14;
  ctx.strokeRect(20, 20, 216, 216);
  ctx.lineWidth = 4;
  ctx.strokeRect(42, 42, 172, 172);
  ctx.save();
  ctx.translate(128, 128);
  ctx.rotate(Math.PI / 4);
  ctx.strokeStyle = `#${accentHex.toString(16).padStart(6, '0')}`;
  ctx.lineWidth = 6;
  ctx.strokeRect(-44, -44, 88, 88);
  ctx.fillStyle = 'rgba(255,240,210,0.28)';
  ctx.fillRect(-26, -26, 52, 52);
  ctx.restore();
  return configureTexture(canvas, true, 4, false);
}

export function makeWindshieldCrackTexture(): THREE.CanvasTexture {
  const { canvas, ctx } = makeCanvas(512, 512);
  ctx.clearRect(0, 0, 512, 512);
  const cx = 330;
  const cy = 220;
  const rng = makeRng(808);
  const rays = 12;
  for (let r = 0; r < rays; r += 1) {
    const angle = (r / rays) * Math.PI * 2 + (rng() - 0.5) * 0.25;
    const len = 70 + rng() * 170;
    const pts: Array<[number, number]> = [[cx, cy]];
    const segs = 5;
    for (let s = 1; s <= segs; s += 1) {
      const d = (len * s) / segs;
      const j = (rng() - 0.5) * 16;
      pts.push([
        cx + Math.cos(angle) * d + Math.cos(angle + Math.PI / 2) * j,
        cy + Math.sin(angle) * d + Math.sin(angle + Math.PI / 2) * j,
      ]);
    }
    // Subtle dark refraction core
    ctx.strokeStyle = 'rgba(15,23,42,0.34)';
    ctx.lineWidth = 2.0;
    ctx.beginPath();
    ctx.moveTo(pts[0]![0], pts[0]![1]);
    for (let s = 1; s < pts.length; s += 1) ctx.lineTo(pts[s]![0], pts[s]![1]);
    ctx.stroke();

    // Gentle frosted specular rim (never stark pure white)
    ctx.strokeStyle = 'rgba(200,218,236,0.44)';
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.moveTo(pts[0]![0], pts[0]![1]);
    for (let s = 1; s < pts.length; s += 1) ctx.lineTo(pts[s]![0], pts[s]![1]);
    ctx.stroke();
  }
  for (const rad of [22, 48, 86, 128]) {
    const ringPts: Array<[number, number]> = [];
    for (let a = 0; a <= 12; a += 1) {
      const ang = (a / 12) * Math.PI * 2;
      const rr = rad + (rng() - 0.5) * 11;
      ringPts.push([cx + Math.cos(ang) * rr, cy + Math.sin(ang) * rr]);
    }
    ctx.strokeStyle = 'rgba(15,23,42,0.26)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(ringPts[0]![0], ringPts[0]![1]);
    for (let i = 1; i < ringPts.length; i += 1) ctx.lineTo(ringPts[i]![0], ringPts[i]![1]);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(200,218,236,0.36)';
    ctx.lineWidth = 0.85;
    ctx.beginPath();
    ctx.moveTo(ringPts[0]![0], ringPts[0]![1]);
    for (let i = 1; i < ringPts.length; i += 1) ctx.lineTo(ringPts[i]![0], ringPts[i]![1]);
    ctx.stroke();
  }
  return configureTexture(canvas, true, 2, false);
}

export function makeWindshieldRainTexture(): THREE.CanvasTexture {
  const { canvas, ctx } = makeCanvas(512, 512);
  ctx.clearRect(0, 0, 512, 512);
  const rng = makeRng(809);
  for (let i = 0; i < 140; i += 1) {
    const x = rng() * 512;
    const y = rng() * 512;
    const r = 1.4 + rng() * 3.2;
    ctx.fillStyle = 'rgba(205,230,255,0.42)';
    ctx.beginPath();
    ctx.ellipse(x, y, r * 0.65, r * 1.55, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.62)';
    ctx.beginPath();
    ctx.arc(x - r * 0.18, y - r * 0.42, r * 0.25, 0, Math.PI * 2);
    ctx.fill();
  }
  return configureTexture(canvas, true, 2, true);
}

function hash2(ix: number, iy: number, seed: number): number {
  let h = (Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + Math.imul(seed, 1442695041)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function vNoise2(x: number, y: number, seed: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const a = hash2(ix, iy, seed);
  const b = hash2(ix + 1, iy, seed);
  const c = hash2(ix, iy + 1, seed);
  const d = hash2(ix + 1, iy + 1, seed);
  return (a + (b - a) * ux) * (1 - uy) + (c + (d - c) * ux) * uy;
}

function fbm2(x: number, y: number, seed: number): number {
  let sum = 0;
  let amp = 0.52;
  let freq = 1;
  for (let i = 0; i < 4; i += 1) {
    sum += vNoise2(x * freq, y * freq, seed + i * 97) * amp;
    freq *= 2.07;
    amp *= 0.48;
  }
  return sum;
}

export function generatePuddleMaskTexture(): THREE.CanvasTexture {
  const size = 256;
  const { canvas, ctx } = makeCanvas(size, size);
  const img = ctx.createImageData(size, size);
  const data = img.data;

  // Domain-warped organic asymmetric puddle field with wide feathered edge (zero pebble rims!)
  for (let y = 0; y < size; y += 1) {
    const ny = (y / (size - 1)) * 2 - 1;
    for (let x = 0; x < size; x += 1) {
      const nx = (x / (size - 1)) * 2 - 1;
      const wx = fbm2(nx * 2.1 + 3.7, ny * 2.1 + 1.3, 411) - 0.5;
      const wy = fbm2(nx * 2.1 - 2.4, ny * 2.1 + 5.9, 577) - 0.5;
      const rx = (nx + wx * 0.62) * 1.02;
      const ry = (ny + wy * 0.68) * 1.24;
      const dist = Math.hypot(rx, ry);
      const breakNoise = fbm2(nx * 4.3 + 9.2, ny * 4.3 - 4.1, 829) - 0.5;
      const edge = dist + breakNoise * 0.32;
      // Gentle wide feathering from inner wet core (0.28) all the way out to 0.92
      const t = Math.max(0, Math.min(1, (edge - 0.22) / 0.7));
      const feather = 1 - t * t * (3 - 2 * t);
      const radialClamp = Math.max(0, Math.min(1, (0.98 - Math.hypot(nx, ny)) / 0.22));
      const dampVariation = 0.78 + 0.22 * vNoise2(nx * 6.5, ny * 6.5, 919);
      const alpha = Math.round(Math.max(0, Math.min(1, feather * radialClamp * dampVariation)) * 255);
      const idx = (y * size + x) * 4;
      data[idx] = 255;
      data[idx + 1] = 255;
      data[idx + 2] = 255;
      data[idx + 3] = alpha;
    }
  }
  ctx.putImageData(img, 0, 0);
  return configureTexture(canvas, false, 2, false);
}

export function disposePbrSet(set: PbrTextureSet): void {
  set.map.dispose();
  set.normalMap.dispose();
  set.roughnessMap.dispose();
  set.aoMap?.dispose();
}
